import { parseEvent, ProtocolError, runIdSchema, type AgentEvent, type ApprovalIdentity, type Decision, type Phase, type Proposal } from './protocol.js'

export type RunStatus = 'idle' | 'running' | 'awaiting_approval' | 'completed' | 'failed' | 'cancelled'
export type ToolCall = { callId:string; name:string; summary:string; status:'running'|'succeeded'|'failed'; result?:string }
export type Approval = ApprovalIdentity & { decision?:Decision }
export interface RunState {
  runId: string
  status: RunStatus
  task: string
  source: 'demo' | 'live' | null
  phase: Phase | null
  cursor: number
  messages: {messageId:string; text:string}[]
  tools: ToolCall[]
  proposals: Proposal[]
  approvals: Approval[]
  pending: ApprovalIdentity | null
  terminal: {summary:string; code?:string} | null
  trace: AgentEvent[]
  eventBytes: number
}

export function initialRun(runId: string): RunState {
  return {runId:runIdSchema.parse(runId), status:'idle', task:'', source:null, phase:null,cursor:0,messages:[],tools:[],proposals:[],approvals:[],pending:null,terminal:null,trace:[],eventBytes:0}
}

export const isTerminal = (state: RunState) => ['completed','failed','cancelled'].includes(state.status)
const requireState = (ok: unknown, message:string) => { if (!ok) throw new ProtocolError('TRANSITION',message) }
const sameIdentity = (a: ApprovalIdentity, b: ApprovalIdentity) =>
  a.approvalId===b.approvalId && a.proposalId===b.proposalId && a.proposalSha256===b.proposalSha256 && a.revision===b.revision

// 可重复归约：相同事件日志生成相同状态；重复、缺口、乱序冲突都不会推进游标。
export function reduceEvent(state: RunState, raw: unknown): RunState {
  const e = parseEvent(raw)
  if (e.runId !== state.runId) throw new ProtocolError('WRONG_RUN','拒绝其他运行的事件')
  if (e.seq <= state.cursor) {
    if (JSON.stringify(state.trace[e.seq-1]) !== JSON.stringify(e)) throw new ProtocolError('CONFLICT','相同序号的事件内容不同')
    return state
  }
  if (e.seq !== state.cursor+1) throw new ProtocolError('GAP','事件序号缺口：期望 '+(state.cursor+1)+'，收到 '+e.seq)
  requireState(!isTerminal(state),'终态之后不可追加新事件')
  requireState(state.status!=='idle'||e.type==='run.started','第一条事件必须是 run.started')
  const eventBytes = state.eventBytes + new TextEncoder().encode(JSON.stringify(e)).length
  if (eventBytes > 8*1024*1024 || state.trace.length >= 10000) throw new ProtocolError('LIMIT','事件日志超过客户端上限')
  const n:RunState = {...state,cursor:e.seq,trace:[...state.trace,e],eventBytes}
  const running = () => requireState(state.status==='running','当前状态不允许推进任务')
  switch (e.type) {
    case 'run.started':
      requireState(state.status==='idle','运行已启动')
      return {...n,status:'running',task:e.payload.task,source:e.payload.source}
    case 'phase.changed':
      running()
      if(e.payload.phase==='apply') {
        requireState(e.payload.proposalId && state.approvals.some(a=>a.proposalId===e.payload.proposalId&&a.decision==='approve'),'未获得明确提案批准，不能进入应用阶段')
      }
      return {...n,phase:e.payload.phase}
    case 'message.delta': {
      running()
      const existing=state.messages.find(m=>m.messageId===e.payload.messageId)
      const text=(existing?.text??'')+e.payload.text
      if(text.length>500_000) throw new ProtocolError('LIMIT','单条消息超出长度上限')
      return {...n,messages:existing?state.messages.map(m=>m===existing?{...m,text}:m):[...state.messages,{messageId:e.payload.messageId,text}]}
    }
    case 'tool.started':
      running()
      requireState(!state.tools.some(t=>t.callId===e.payload.callId),'工具调用 ID 重复')
      return {...n,tools:[...state.tools,{...e.payload,status:'running'}]}
    case 'tool.finished': {
      running()
      const call=state.tools.find(t=>t.callId===e.payload.callId)
      requireState(call?.status==='running','工具结束事件缺少对应的启动')
      return {...n,tools:state.tools.map(t=>t===call?{...t,status:e.payload.status,result:e.payload.summary}:t)}
    }
    case 'proposal.ready':
      running()
      requireState(!state.proposals.some(p=>p.proposalId===e.payload.proposalId),'提案 ID 重复，修订需新提案')
      return {...n,proposals:[...state.proposals,e.payload]}
    case 'approval.requested': {
      running()
      const proposal=state.proposals.find(p=>p.proposalId===e.payload.proposalId)
      requireState(proposal && proposal.proposalSha256===e.payload.proposalSha256 && proposal.revision===e.payload.revision,'审批身份与提案不一致')
      requireState(!state.approvals.some(a=>a.approvalId===e.payload.approvalId||a.proposalId===e.payload.proposalId),'审批请求重复')
      return {...n,status:'awaiting_approval',pending:e.payload,approvals:[...state.approvals,e.payload]}
    }
    case 'approval.resolved':
      requireState(state.status==='awaiting_approval'&&state.pending&&sameIdentity(state.pending,e.payload),'审批回执不匹配当前提案')
      return {...n,status:'running',pending:null,approvals:state.approvals.map(a=>a.approvalId===e.payload.approvalId?{...a,decision:e.payload.decision}:a)}
    case 'run.completed':
      running()
      requireState(!state.pending&&!state.tools.some(t=>t.status==='running')&&!state.approvals.some(a=>a.decision==='reject'),'存在未完成工具、未决审批或拒绝审批')
      return {...n,status:'completed',terminal:{summary:e.payload.summary}}
    case 'run.failed':
      return {...n,status:'failed',pending:null,terminal:{summary:e.payload.message,code:e.payload.code}}
    case 'run.cancelled':
      return {...n,status:'cancelled',pending:null,terminal:{summary:e.payload.reason}}
  }
}

export function replayRun(runId:string, events:unknown[]):RunState {
  return events.reduce<RunState>((state,event)=>reduceEvent(state,event),initialRun(runId))
}

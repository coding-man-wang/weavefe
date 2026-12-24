// @vitest-environment happy-dom
import {it,expect} from 'vitest'
import {createApp,h,ref,nextTick,effectScope} from 'vue'
import {RunInspector} from '@weavefe/agent-ui'
import {useAgentRun} from '@weavefe/agent-vue'
import {replayRun,type ClientSnapshot,type AgentEvent,type AgentTransport} from '@weavefe/agent-core'

it('运行面板审批、差异、追踪及断连禁用按钮使用真实 Vue 组件',async()=>{
  const revision='a'.repeat(40),proposalSha256='b'.repeat(64),proposalId='p',approvalId='a',timestamp='2026-01-01T00:00:00.000Z'
  const events:AgentEvent[]=[
    {version:1,runId:'r',seq:1,timestamp,type:'run.started',payload:{task:'测试',source:'demo'}},
    {version:1,runId:'r',seq:2,timestamp,type:'proposal.ready',payload:{proposalId,proposalSha256,revision,summary:'提案',files:[{path:'src/a.ts',diff:'-old\n+new'}]}},
    {version:1,runId:'r',seq:3,timestamp,type:'approval.requested',payload:{proposalId,proposalSha256,revision,approvalId}},
  ]
  const state=ref<ClientSnapshot>({run:replayRun('r',events),connection:'connected',command:null,error:null})
  const decisions:string[]=[]
  const root=document.createElement('div');document.body.appendChild(root)
  const app=createApp({render:()=>h(RunInspector,{snapshot:state.value,onDecision:(d:string)=>decisions.push(d)})})
  app.mount(root)
  try{
    expect(root.textContent).toContain('等待人工审批')
    expect(root.textContent).toContain('+new')
    const button=[...root.querySelectorAll('button')].find(b=>b.textContent?.includes('批准此提案'))!
    button.click();expect(decisions).toEqual(['approve'])
    state.value={...state.value,connection:'disconnected'};await nextTick();expect(button.disabled).toBe(true)
    const trace=[...root.querySelectorAll('button')].find(b=>b.textContent?.includes('事件追踪'))!
    trace.click();await nextTick();expect(root.textContent).toContain('approval.requested')
  }finally{app.unmount();root.remove()}
})
it('Vue effectScope 销毁会中止观察连接',async()=>{
  let aborted=false
  const transport:AgentTransport={async start(){return{runId:'r'}},async connect(_id,_after,signal){signal.addEventListener('abort',()=>{aborted=true});return {async *[Symbol.asyncIterator](){await new Promise<void>(r=>signal.addEventListener('abort',()=>r(),{once:true}))}}},async decide(){},async cancel(){}}
  const scope=effectScope()
  const agent=scope.run(()=>useAgentRun(transport))!
  agent.attach('r');await Promise.resolve();await Promise.resolve()
  scope.stop()
  expect(aborted).toBe(true)
})

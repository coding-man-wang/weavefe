import { createHash, randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { startRequestSchema, decisionRequestSchema, cancelRequestSchema, initialRun, reduceEvent, isTerminal, type AgentEvent, type RunState } from '@weavefe/agent-core'

type Body=AgentEvent extends infer E ? E extends AgentEvent ? Pick<E,'type'|'payload'> : never : never
type Subscriber={response:ServerResponse;heartbeat:ReturnType<typeof setInterval>}
type Run={state:RunState;subscribers:Set<Subscriber>;timer:ReturnType<typeof setTimeout>|null;scenario:string;cut:boolean;commands:Map<string,string>}
class DemoError extends Error {constructor(readonly status:number,message:string){super(message)}}
const stringify=(v:unknown)=>JSON.stringify(v)
const sha=(v:unknown)=>createHash('sha256').update(stringify(v)).digest('hex')
const json=(res:ServerResponse,status:number,value:unknown)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(stringify(value))}
const frame=(event:AgentEvent)=>'id: '+event.seq+'\nevent: agent\ndata: '+stringify(event)+'\n\n'
async function body(req:IncomingMessage):Promise<unknown>{
  const parts:Buffer[]=[];let size=0
  for await(const chunk of req){const b=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);size+=b.length;if(size>32768)throw new DemoError(413,'请求体过大');parts.push(b)}
  try{return JSON.parse(Buffer.concat(parts).toString('utf8'))}catch{throw new DemoError(400,'无效 JSON')}
}

export function createDemoMiddleware(options:{stepDelayMs?:number}={}){
  const delay=options.stepDelayMs??150
  const runs=new Map<string,Run>()
  const starts=new Map<string,{runId:string;request:string}>()
  function remove(run:Run,sub:Subscriber){clearInterval(sub.heartbeat);run.subscribers.delete(sub)}
  function closeSubscriber(run:Run,sub:Subscriber){remove(run,sub);sub.response.end()}
  function deliver(run:Run,sub:Subscriber,event:AgentEvent){
    if(sub.response.destroyed||sub.response.writableEnded){remove(run,sub);return false}
    if(!sub.response.write(frame(event))){closeSubscriber(run,sub);return false} // 慢客户端从游标重放
    if(run.scenario==='disconnect'&&!run.cut&&event.seq>=4&&!isTerminal(run.state)){
      run.cut=true;closeSubscriber(run,sub);return false
    }
    return true
  }
  function emit(run:Run,event:Body){
    const next={version:1,runId:run.state.runId,seq:run.state.cursor+1,timestamp:new Date().toISOString(),...event}
    run.state=reduceEvent(run.state,next)
    const accepted=run.state.trace.at(-1)!
    for(const sub of [...run.subscribers])deliver(run,sub,accepted)
    if(isTerminal(run.state)){if(run.timer)clearTimeout(run.timer);run.timer=null;for(const s of [...run.subscribers])closeSubscriber(run,s)}
  }
  function schedule(run:Run,events:Body[]){
    let i=0
    function step(){
      if(isTerminal(run.state)||i>=events.length){run.timer=null;return}
      emit(run,events[i++]!)
      if(!isTerminal(run.state)&&i<events.length)run.timer=setTimeout(step,delay)
      else run.timer=null
    }
    if(run.timer)clearTimeout(run.timer)
    run.timer=setTimeout(step,delay)
  }
  function createRun(task:string,scenario:string){
    if(runs.size>=50)throw new DemoError(429,'演示服务最多保留 50 次运行，请重启本地服务')
    const runId=randomUUID(),run:Run={state:initialRun(runId),subscribers:new Set(),timer:null,scenario,cut:false,commands:new Map()}
    runs.set(runId,run)
    const revision=createHash('sha1').update('weavefe-demo-fixture-revision').digest('hex')
    const files=[{path:'src/features/orders/services/orders.ts',diff:'--- a/src/features/orders/services/orders.ts\n+++ b/src/features/orders/services/orders.ts\n@@ -1,3 +1,4 @@\n-export function filterOrders(orders, query) {\n+export function filterOrders(orders, query, status = "") {\n-  return orders.filter(o => o.name.includes(query))\n+  return orders.filter(o => o.name.includes(query))\n+    .filter(o => !status || o.status === status)\n }'},{path:'src/features/orders/services/orders.test.ts',diff:'--- a/src/features/orders/services/orders.test.ts\n+++ b/src/features/orders/services/orders.test.ts\n@@ -1,2 +1,3 @@\n describe("filterOrders", () => {\n+  it("supports status filtering", () => { /* fixture */ })\n })'}]
    const summary='演示提案：订单筛选与测试修改（非真实仓库补丁）'
    const proposal={proposalId:'proposal-'+randomUUID(),proposalSha256:sha({revision,files,summary}),revision,files,summary}
    const identity={approvalId:'approval-'+randomUUID(),proposalId:proposal.proposalId,proposalSha256:proposal.proposalSha256,revision}
    emit(run,{type:'run.started',payload:{task,source:'demo'}})
    schedule(run,[
      {type:'phase.changed',payload:{phase:'planning'}},
      {type:'message.delta',payload:{messageId:'m1',text:'演示：先明确需求验收条件。'}},
      {type:'phase.changed',payload:{phase:'retrieval'}},
      {type:'tool.started',payload:{callId:'search-1',name:'repository_search',summary:'演示检索订单模块相关源码'}},
      {type:'tool.finished',payload:{callId:'search-1',status:'succeeded',summary:'模拟发现订单服务和测试文件'}},
      {type:'phase.changed',payload:{phase:'investigation'}},
      {type:'message.delta',payload:{messageId:'m1',text:' 已生成固定模拟候选，未实际读取你的仓库。'}},
      {type:'phase.changed',payload:{phase:'surface'}},
      {type:'phase.changed',payload:{phase:'proposal'}},
      {type:'proposal.ready',payload:proposal},
      {type:'approval.requested',payload:identity},
    ])
    return runId
  }
  async function route(req:IncomingMessage,res:ServerResponse,url:URL){
    const path=url.pathname.replace(/^\/api\/agent/,'')
    if(req.method==='POST'&&req.headers.origin&&req.headers.origin!=='http://'+req.headers.host&&req.headers.origin!=='https://'+req.headers.host)throw new DemoError(403,'拒绝跨站控制请求')
    if(req.method==='POST'&&path==='/runs'){
      const input=startRequestSchema.safeParse(await body(req))
      if(!input.success)throw new DemoError(400,'无效启动请求')
      const prior=starts.get(input.data.requestId),request=stringify(input.data)
      if(prior){if(prior.request!==request)throw new DemoError(409,'启动请求 ID 被其他参数使用');json(res,200,{runId:prior.runId});return}
      const scenario=input.data.metadata?.demoScenario??'normal'
      if(!['normal','disconnect','failure'].includes(scenario))throw new DemoError(400,'未知模拟场景')
      const runId=createRun(input.data.task,scenario)
      starts.set(input.data.requestId,{runId,request});json(res,201,{runId});return
    }
    const match=/^\/runs\/([a-zA-Z0-9_-]+)\/(events|decisions|cancel)$/.exec(path)
    if(!match)throw new DemoError(404,'未找到接口')
    const run=runs.get(match[1]!)
    if(!run)throw new DemoError(404,'运行不存在或模拟服务已重启')
    if(req.method==='GET'&&match[2]==='events'){
      const value=url.searchParams.get('after')??'0',after=Number(value)
      if(!/^\d+$/.test(value)||!Number.isSafeInteger(after)||after>run.state.cursor)throw new DemoError(409,'无效重放游标')
      res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-cache, no-transform',Connection:'keep-alive','X-Accel-Buffering':'no'})
      res.flushHeaders()
      const sub:Subscriber={response:res,heartbeat:setInterval(()=>{if(!res.writableEnded)res.write(': heartbeat\n\n')},5000)}
      run.subscribers.add(sub);res.on('close',()=>remove(run,sub))
      for(const e of run.state.trace.slice(after))if(!deliver(run,sub,e))return
      if(isTerminal(run.state))closeSubscriber(run,sub)
      return
    }
    if(req.method==='POST'&&match[2]==='decisions'){
      const parsed=decisionRequestSchema.safeParse(await body(req));if(!parsed.success)throw new DemoError(400,'无效审批请求')
      const d=parsed.data,prior=run.commands.get(d.requestId),key=stringify(d)
      if(prior){if(prior!==key)throw new DemoError(409,'控制请求 ID 冲突');json(res,200,{accepted:true});return}
      const pending=run.state.pending
      if(!pending||run.state.status!=='awaiting_approval'||d.expectedSeq!==run.state.cursor||pending.approvalId!==d.approvalId||pending.proposalId!==d.proposalId||pending.proposalSha256!==d.proposalSha256||pending.revision!==d.revision)throw new DemoError(409,'审批与当前提案、摘要、仓库版本或游标不匹配')
      run.commands.set(d.requestId,key)
      emit(run,{type:'approval.resolved',payload:{...pending,decision:d.decision}})
      if(d.decision==='reject')emit(run,{type:'run.failed',payload:{code:'approval_denied',message:'用户拒绝演示提案，未应用任何补丁。'}})
      else schedule(run,[
        {type:'phase.changed',payload:{phase:'apply',proposalId:d.proposalId}},
        {type:'tool.started',payload:{callId:'apply-1',name:'demo_apply',summary:'模拟补丁应用（不修改文件）'}},
        {type:'tool.finished',payload:{callId:'apply-1',status:'succeeded',summary:'模拟应用结果'}},
        {type:'phase.changed',payload:{phase:'verify'}},
        {type:'tool.started',payload:{callId:'verify-1',name:'demo_validation',summary:'生成固定测试结果，不执行真实项目命令'}},
        {type:'tool.finished',payload:{callId:'verify-1',status:run.scenario==='failure'?'failed':'succeeded',summary:run.scenario==='failure'?'模拟测试失败':'模拟测试通过'}},
        run.scenario==='failure'?{type:'run.failed',payload:{code:'verification_failed',message:'演示验证失败，不宣告任务完成。'}}:{type:'run.completed',payload:{summary:'演示流程结束；审批、事件重放和状态机已实际执行，未修改仓库。'}},
      ])
      json(res,200,{accepted:true});return
    }
    if(req.method==='POST'&&match[2]==='cancel'){
      const parsed=cancelRequestSchema.safeParse(await body(req));if(!parsed.success)throw new DemoError(400,'无效取消请求')
      const key='cancel:'+stringify(parsed.data),prior=run.commands.get(parsed.data.requestId)
      if(prior){if(prior!==key)throw new DemoError(409,'控制请求 ID 冲突');json(res,200,{accepted:true});return}
      if(isTerminal(run.state))throw new DemoError(409,'运行已结束')
      run.commands.set(parsed.data.requestId,key);emit(run,{type:'run.cancelled',payload:{reason:'用户取消演示运行'}});json(res,200,{accepted:true});return
    }
    throw new DemoError(405,'不支持请求方法')
  }
  function handler(req:IncomingMessage,res:ServerResponse,next:()=>void){
    const url=new URL(req.url??'/','http://localhost')
    if(!url.pathname.startsWith('/api/agent/')){next();return}
    void route(req,res,url).catch(e=>{
      if(!res.headersSent)json(res,e instanceof DemoError?e.status:500,{error:e instanceof DemoError?e.message:'演示服务内部错误'})
      else res.end()
    })
  }
  function close(){
    for(const run of runs.values()){if(run.timer)clearTimeout(run.timer);for(const sub of [...run.subscribers])closeSubscriber(run,sub)}
    runs.clear();starts.clear()
  }
  return {handler,close}
}

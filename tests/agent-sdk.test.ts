import {test} from 'node:test'
import assert from 'node:assert/strict'
import {
  AgentClient, initialRun, reduceEvent, replayRun, parseEvent, decodeSse, HttpTransport, HttpError, parseHarnessInspection, ProtocolError,
  type AgentEvent,type AgentTransport,type DecisionRequest,type Proposal,type ApprovalIdentity,
} from '../packages/agent-core/src/index.js'

type Body=AgentEvent extends infer E ? E extends AgentEvent ? Pick<E,'type'|'payload'> : never : never
const stamp='2026-01-01T00:00:00.000Z'
const ev=(seq:number,body:Body,runId='r1'):AgentEvent=>({version:1,runId,seq,timestamp:stamp,...body}) as AgentEvent
const started=ev(1,{type:'run.started',payload:{task:'订单筛选',source:'demo'}})
const proposal:Proposal={proposalId:'p1',proposalSha256:'a'.repeat(64),revision:'b'.repeat(40),summary:'提案',files:[{path:'src/orders.ts',diff:'+status'}]}
const identity:ApprovalIdentity={approvalId:'a1',proposalId:proposal.proposalId,proposalSha256:proposal.proposalSha256,revision:proposal.revision}
const proposed=ev(2,{type:'proposal.ready',payload:proposal})
const pending=ev(3,{type:'approval.requested',payload:identity})
const confirmed=ev(4,{type:'approval.resolved',payload:{...identity,decision:'approve'}})
const applied=ev(5,{type:'phase.changed',payload:{phase:'apply',proposalId:'p1'}})
const complete=ev(6,{type:'run.completed',payload:{summary:'完成'}})
const events=[started,proposed,pending,confirmed,applied,complete]
const wait=async(pred:()=>boolean,timeout=1500)=>{const start=Date.now();while(!pred()){if(Date.now()-start>timeout)throw Error('等待状态超时');await new Promise(r=>setTimeout(r,5))}}
const iterable=(items:AgentEvent[]):AsyncIterable<AgentEvent>=>({async *[Symbol.asyncIterator](){yield* items}})
const state=()=>replayRun('r1',[started,proposed,pending])

test('SDK：确定性归约、重复事件幂等、完整重放一致',()=>{
  const s=replayRun('r1',events)
  assert.equal(s.status,'completed');assert.equal(s.cursor,6);assert.equal(s.approvals[0]?.decision,'approve')
  assert.equal(reduceEvent(s,confirmed),s)
  assert.deepEqual(replayRun('r1',[started,started,...events.slice(1)]),s)
})
test('SDK：拒绝缺口、冲突重复与其他运行事件，不推进游标',()=>{
  const s=reduceEvent(initialRun('r1'),started)
  assert.throws(()=>reduceEvent(s,pending),(e:unknown)=>e instanceof ProtocolError&&e.code==='GAP')
  assert.throws(()=>reduceEvent(s,{...started,payload:{task:'另一任务',source:'demo'}}),/内容不同/)
  assert.throws(()=>reduceEvent(s,{...proposed,runId:'r2'}),/其他运行/)
  assert.equal(s.cursor,1)
})
test('SDK：未知版本、未知事件、非法提案路径或摘要拒绝',()=>{
  for(const invalid of [{...started,version:2},{...started,type:'unrecognized'},{...proposed,payload:{...proposal,files:[{path:'../secret',diff:'x'}]}},{...proposed,payload:{...proposal,proposalSha256:'fake'}}])assert.throws(()=>parseEvent(invalid))
})
test('SDK：审批必须精确绑定身份、摘要与版本',()=>{
  const before=replayRun('r1',[started,proposed])
  assert.throws(()=>reduceEvent(before,{...pending,payload:{...identity,revision:'c'.repeat(40)}}),/不一致/)
  assert.throws(()=>reduceEvent(state(),{...confirmed,payload:{...identity,proposalSha256:'c'.repeat(64),decision:'approve'}}),/不匹配/)
  assert.throws(()=>reduceEvent(before,ev(3,{type:'phase.changed',payload:{phase:'apply',proposalId:'p1'}})),/未获得/)
  assert.throws(()=>reduceEvent(state(),ev(4,{type:'run.completed',payload:{summary:'提前完成'}})),/不允许/)
})
test('SDK：拒绝审批后不允许应用或宣告完成',()=>{
  const s=reduceEvent(state(),{...confirmed,payload:{...identity,decision:'reject'}})
  assert.throws(()=>reduceEvent(s,applied),/未获得/)
  assert.throws(()=>reduceEvent(s,ev(5,{type:'run.completed',payload:{summary:'错误'}})),/拒绝审批/)
  assert.equal(reduceEvent(s,ev(5,{type:'run.failed',payload:{code:'denied',message:'拒绝'}})).status,'failed')
})
test('SDK：终态不可回退，工具调用必须成对',()=>{
  assert.throws(()=>reduceEvent(replayRun('r1',events),ev(7,{type:'phase.changed',payload:{phase:'planning'}})),/终态/)
  const s=reduceEvent(initialRun('r1'),started)
  assert.throws(()=>reduceEvent(s,ev(2,{type:'tool.finished',payload:{callId:'t1',status:'succeeded',summary:'x'}})),/缺少/)
  const t=reduceEvent(s,ev(2,{type:'tool.started',payload:{callId:'t1',name:'read',summary:'x'}}))
  assert.throws(()=>reduceEvent(t,ev(3,{type:'run.completed',payload:{summary:'x'}})),/未完成/)
})
test('SDK：SSE 按字节切片、CRLF、中文、多行 data 与未完成帧',async()=>{
  const raw=JSON.stringify(started).replace(',"runId"',',\r\ndata: "runId"')
  const wire=': heartbeat\r\nid: 1\r\ndata: '+raw+'\r\n\r\n'+'id: 2\ndata: '+JSON.stringify(proposed) // 缺少帧结束空行
  const bytes=new TextEncoder().encode(wire)
  const stream=new ReadableStream<Uint8Array>({start(c){for(const b of bytes)c.enqueue(Uint8Array.of(b));c.close()}})
  const out=[];for await(const e of decodeSse(stream))out.push(e)
  assert.deepEqual(out,[started])
})
test('SDK：SSE id 冲突、无效 JSON 显式失败',async()=>{
  for(const wire of ['id: 2\ndata: '+JSON.stringify(started)+'\n\n','data: invalid\n\n']){
    const stream=new ReadableStream<Uint8Array>({start(c){c.enqueue(new TextEncoder().encode(wire));c.close()}})
    await assert.rejects(async()=>{for await(const e of decodeSse(stream))void e},ProtocolError)
  }
})
test('SDK：HTTP 状态与 SSE Content-Type 校验',async()=>{
  const f:typeof fetch=async()=>new Response('oops',{status:409})
  await assert.rejects(new HttpTransport('http://local',f).connect('r1',0,new AbortController().signal),(e:unknown)=>e instanceof HttpError&&e.status===409)
  const g:typeof fetch=async()=>new Response('oops')
  await assert.rejects(new HttpTransport('http://local',g).connect('r1',0,new AbortController().signal),ProtocolError)
})
test('SDK：断流后从最后游标重连，不重建任务',async()=>{
  const cursors:number[]=[];let starts=0
  const transport:AgentTransport={
    async start(){starts++;return{runId:'r1'}},
    async connect(_id,after){cursors.push(after);return iterable(after===0?events.slice(0,2):[proposed,...events.slice(2)])},
    async decide(){},async cancel(){},
  }
  const client=new AgentClient(transport,{retryDelayMs:1})
  try{await client.start('test');await wait(()=>client.getSnapshot().connection==='closed');assert.equal(starts,1);assert.deepEqual(cursors,[0,2]);assert.deepEqual(client.getSnapshot().run,replayRun('r1',events))}finally{client.dispose()}
})
test('SDK：审批 HTTP ACK 不等于批准，只有服务端事件推进',async()=>{
  let send!:()=>void
  const gate=new Promise<void>(r=>{send=r})
  let request:DecisionRequest|undefined
  const transport:AgentTransport={
    async start(){return{runId:'r1'}},
    async connect(){return {async *[Symbol.asyncIterator](){yield* events.slice(0,3);await gate;yield*events.slice(3)}}},
    async decide(_id,d){request=d},async cancel(){},
  }
  const c=new AgentClient(transport)
  try{c.attach('r1');await wait(()=>!!c.getSnapshot().run?.pending);await c.decide('approve');assert.equal(c.getSnapshot().run?.status,'awaiting_approval');assert.equal(request?.proposalSha256,proposal.proposalSha256);assert.equal(request?.expectedSeq,3);const requestId=request?.requestId;await assert.rejects(c.decide('reject'),/尚未收到/);await c.decide('approve');assert.equal(request?.requestId,requestId);send();await wait(()=>c.getSnapshot().connection==='closed');assert.equal(c.getSnapshot().run?.status,'completed')}finally{send();c.dispose()}
})
test('SDK：异常序号缺口有限重试，未知事件不继续消费',async()=>{
  let calls=0
  const t:AgentTransport={async start(){return{runId:'r1'}},async connect(){calls++;return iterable([pending])},async decide(){},async cancel(){}}
  const c=new AgentClient(t,{maxReconnects:2,retryDelayMs:1})
  try{c.attach('r1');await wait(()=>c.getSnapshot().connection==='error');assert.equal(calls,3);assert.equal(c.getSnapshot().run?.cursor,0)}finally{c.dispose()}
})
test('SDK：旧运行连接迟到事件不会污染新会话',async()=>{
  let release!:()=>void
  const gate=new Promise<void>(r=>{release=r})
  const t:AgentTransport={async start(){return{runId:'r1'}},async connect(id){if(id==='r1')return {async *[Symbol.asyncIterator](){await gate;yield started}};return iterable([ev(1,{type:'run.started',payload:{task:'new',source:'demo'}},'r2'),ev(2,{type:'run.cancelled',payload:{reason:'stop'}},'r2')])},async decide(){},async cancel(){}}
  const c=new AgentClient(t)
  try{c.attach('r1');await wait(()=>c.getSnapshot().connection==='connected');c.attach('r2');release();await wait(()=>c.getSnapshot().connection==='closed');assert.equal(c.getSnapshot().run?.runId,'r2');assert.equal(c.getSnapshot().run?.cursor,2)}finally{release();c.dispose()}
})
test('SDK：断连时禁止审批，订阅者不能篡改内部状态',async()=>{
  let release!:()=>void
  const gate=new Promise<void>(r=>{release=r})
  const t:AgentTransport={async start(){return{runId:'r1'}},async connect(){return{async *[Symbol.asyncIterator](){yield*events.slice(0,3);await gate}}},async decide(){throw Error('不应调用')},async cancel(){}}
  const c=new AgentClient(t)
  try{c.attach('r1');await wait(()=>!!c.getSnapshot().run?.pending);const snap=c.getSnapshot();snap.run!.cursor=100;c.pause();assert.equal(c.getSnapshot().run?.cursor,3);await assert.rejects(c.decide('approve'),/已连接/);assert.equal(c.getSnapshot().run?.status,'awaiting_approval')}finally{release();c.dispose()}
})
test('SDK：启动请求未知结果使用相同幂等 ID 重试',async()=>{
  const ids:string[]=[]
  const t:AgentTransport={async start(d){ids.push(d.requestId);if(ids.length===1)throw Error('网络中断');return{runId:'r1'}},async connect(){return iterable(events)},async decide(){},async cancel(){}}
  const c=new AgentClient(t)
  try{await assert.rejects(c.start('task'));await assert.rejects(c.start('changed'),/相同参数/);await c.start('task');await wait(()=>c.getSnapshot().connection==='closed');assert.equal(ids[0],ids[1])}finally{c.dispose()}
})
test('SDK：依据 FE-Agent inspect 实际字段校验只读工件',()=>{
  const data={session_id:'a'.repeat(32),full_run_id:null,event_count:1,checkpoint_matches_native_record:false,native_status:null,classification:null,summary:null,last_event:'session_created',apply_started:[],commit_observed:[],automatic_workflow_resume:false}
  assert.equal(parseHarnessInspection(data).last_event,'session_created')
  assert.throws(()=>parseHarnessInspection({...data,automatic_workflow_resume:true}))
  assert.throws(()=>parseHarnessInspection({...data,checkpoint_matches_native_record:true}))
})

test('SDK：浏览器 fetch 调用上下文正确，覆盖启动、SSE、审批和取消',async(t)=>{
  const calls:string[]=[]
  // 模拟具有 Window 接收者检查的原生 Web API，Node fetch 本身不会暴露此问题。
  const browserFetch:typeof fetch=async function(this:typeof globalThis,input,init){
    if(this!==globalThis)throw new TypeError("Failed to execute 'fetch' on 'Window': Illegal invocation")
    const url=String(input)
    calls.push((init?.method??'GET')+' '+url)
    if(url.endsWith('/runs'))return Response.json({runId:'r1'})
    if(url.endsWith('/events?after=0'))return new Response('id: 1\ndata: '+JSON.stringify(started)+'\n\n',{headers:{'Content-Type':'text/event-stream'}})
    return Response.json({accepted:true})
  }
  t.mock.method(globalThis,'fetch',browserFetch)
  const signal=new AbortController().signal
  // 默认传输和显式注入未绑定的原生 fetch 都必须可用。
  for(const transport of [new HttpTransport('/api/agent'),new HttpTransport('/api/agent',browserFetch)]){
    assert.deepEqual(await transport.start({task:'订单筛选',requestId:'req1'},signal),{runId:'r1'})
    const received:AgentEvent[]=[]
    for await(const e of await transport.connect('r1',0,signal))received.push(e)
    assert.deepEqual(received,[started])
    await transport.decide('r1',{...identity,requestId:'req2',expectedSeq:3,decision:'approve'},signal)
    await transport.cancel('r1',{requestId:'req3'},signal)
  }
  const expected=['POST /api/agent/runs','GET /api/agent/runs/r1/events?after=0','POST /api/agent/runs/r1/decisions','POST /api/agent/runs/r1/cancel']
  assert.deepEqual(calls,[...expected,...expected])
})


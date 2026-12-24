import {afterEach, expect,it} from 'vitest'
import {createServer, type Server} from 'node:http'
import {AgentClient,HttpTransport,type ClientSnapshot} from '@weavefe/agent-core'
import {createDemoMiddleware} from './demo.js'

let server:Server|undefined,cleanup:(()=>void)|undefined
const clients:AgentClient[]=[]
afterEach(async()=>{
  for(const client of clients.splice(0))client.dispose()
  cleanup?.();cleanup=undefined
  await new Promise<void>(resolve=>{if(!server){resolve();return};server.closeAllConnections();server.close(()=>resolve())});server=undefined
})
async function fixture(){
  const demo=createDemoMiddleware({stepDelayMs:12});cleanup=demo.close
  server=createServer((req,res)=>demo.handler(req,res,()=>{res.writeHead(404);res.end()}))
  await new Promise<void>(resolve=>server!.listen(0,'127.0.0.1',resolve))
  const address=server.address();if(!address||typeof address==='string')throw Error('无地址')
  const base='http://127.0.0.1:'+address.port+'/api/agent'
  const client=new AgentClient(new HttpTransport(base),{retryDelayMs:10});clients.push(client)
  return {client,base}
}
async function waitFor(c:AgentClient,pred:(s:ClientSnapshot)=>boolean){
  await new Promise<void>((resolve,reject)=>{
    const timeout=setTimeout(()=>{stop();reject(Error('状态等待超时：'+JSON.stringify(c.getSnapshot())))},5000)
    let stop=()=>{}
    stop=c.subscribe(s=>{if(pred(s)){clearTimeout(timeout);queueMicrotask(()=>stop());resolve()}})
  })
}
it('真实 HTTP SSE 中断、重连、审批、任务结束及独立重放一致',async()=>{
  const {client,base}=await fixture()
  const connections:string[]=[];const stop=client.subscribe(s=>connections.push(s.connection))
  const runId=await client.start('模拟需求',{demoScenario:'disconnect'})
  await waitFor(client,s=>s.run?.status==='awaiting_approval'&&s.connection==='connected')
  expect(connections).toContain('reconnecting')
  const pending=client.getSnapshot().run!.pending!
  const stale=await fetch(base+'/runs/'+runId+'/decisions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...pending,proposalSha256:'0'.repeat(64),expectedSeq:client.getSnapshot().run!.cursor,decision:'approve',requestId:'stale'})})
  expect(stale.status).toBe(409)
  expect(client.getSnapshot().run?.status).toBe('awaiting_approval')
  await client.decide('approve')
  await waitFor(client,s=>s.connection==='closed')
  const final=client.getSnapshot().run!
  expect(final.status).toBe('completed');expect(final.trace.map(e=>e.seq)).toEqual(Array.from({length:final.cursor},(_,i)=>i+1))
  const replay=new AgentClient(new HttpTransport(base));clients.push(replay);replay.attach(runId)
  await waitFor(replay,s=>s.connection==='closed')
  expect(replay.getSnapshot().run).toEqual(final)
  stop()
})
it('拒绝审批后服务端失败且没有应用补丁事件',async()=>{
  const {client}=await fixture();await client.start('reject')
  await waitFor(client,s=>s.run?.status==='awaiting_approval')
  await client.decide('reject');await waitFor(client,s=>s.connection==='closed')
  expect(client.getSnapshot().run?.terminal?.code).toBe('approval_denied')
  expect(client.getSnapshot().run?.trace.some(e=>e.type==='phase.changed'&&e.payload.phase==='apply')).toBe(false)
})
it('真实服务端取消停止后续事件；模拟验证失败保持失败',async()=>{
  const {client,base}=await fixture();await client.start('cancel');await waitFor(client,s=>s.run?.status==='running');await client.cancel();await waitFor(client,s=>s.connection==='closed');expect(client.getSnapshot().run?.status).toBe('cancelled')
  const another=new AgentClient(new HttpTransport(base));clients.push(another);await another.start('failure',{demoScenario:'failure'})
  await waitFor(another,s=>s.run?.status==='awaiting_approval');await another.decide('approve');await waitFor(another,s=>s.connection==='closed')
  expect(another.getSnapshot().run?.terminal?.code).toBe('verification_failed')
})
it('重复启动请求幂等，冲突参数拒绝',async()=>{
  const {base}=await fixture()
  const post=(task:string)=>fetch(base+'/runs',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({task,requestId:'same-request'})})
  const first=await post('task'),second=await post('task'),conflict=await post('other')
  expect(await second.json()).toEqual(await first.json());expect(conflict.status).toBe(409)
})

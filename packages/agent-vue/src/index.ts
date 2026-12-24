import { computed, getCurrentScope, onScopeDispose, shallowRef } from 'vue'
import { AgentClient, type AgentTransport, type ClientOptions } from '@weavefe/agent-core'

// Vue 层不复制状态机。生命周期只管理订阅、连接与组件卸载。
export function useAgentRun(transport:AgentTransport,options?:ClientOptions){
  const client=new AgentClient(transport,options)
  const snapshot=shallowRef(client.getSnapshot())
  const unsubscribe=client.subscribe(value=>{snapshot.value=value})
  let disposed=false
  const dispose=()=>{if(!disposed){disposed=true;unsubscribe();client.dispose()}}
  if(getCurrentScope())onScopeDispose(dispose)
  return {
    snapshot:computed(()=>snapshot.value),
    start:client.start.bind(client),attach:client.attach.bind(client),pause:client.pause.bind(client),
    resume:client.resume.bind(client),decide:client.decide.bind(client),cancel:client.cancel.bind(client),dispose,
  }
}

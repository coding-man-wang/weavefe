<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { HttpTransport, parseHarnessInspection, type HarnessInspection, type Decision } from '@weavefe/agent-core'
import { useAgentRun } from '@weavefe/agent-vue'
import { RunInspector } from '@weavefe/agent-ui'

// 开发与预览服务默认使用本地模拟后端；实际服务接入时必须遵循同一协议。
const agent=useAgentRun(new HttpTransport('/api/agent'))
const snapshot=agent.snapshot
const tab=ref<'run'|'inspection'>('run')
const task=ref('为订单列表增加状态筛选，并补充相应测试。')
const scenario=ref('normal')
const runId=ref('')
const localError=ref('')
const imported=ref<HarnessInspection|null>(null)
try{runId.value=localStorage.getItem('weavefe-agent-run-id')??''}catch{/* 隐私模式下仍可运行 */}
watch(()=>snapshot.value.run?.runId,id=>{if(id){runId.value=id;try{localStorage.setItem('weavefe-agent-run-id',id)}catch{/* 仅记运行 ID，不落地事件或 Diff */}}})
const canStart=computed(()=>!snapshot.value.command&&(!snapshot.value.run||['completed','failed','cancelled'].includes(snapshot.value.run.status))&&task.value.trim().length>0)
async function start() {localError.value='';try{await agent.start(task.value,{demoScenario:scenario.value})}catch(e){localError.value=e instanceof Error?e.message:'启动失败'}}
function attach(){localError.value='';try{agent.attach(runId.value.trim())}catch(e){localError.value=e instanceof Error?e.message:'恢复失败'}}
async function decision(value:Decision){localError.value='';try{await agent.decide(value)}catch(e){localError.value=e instanceof Error?e.message:'审批失败'}}
async function cancel(){localError.value='';try{await agent.cancel()}catch(e){localError.value=e instanceof Error?e.message:'取消失败'}}
async function importInspection(e:Event) {
  const file=(e.target as HTMLInputElement).files?.[0]
  if(!file)return
  localError.value='';imported.value=null
  try{if(file.size>2*1024*1024)throw new Error('工件超过 2 MB');imported.value=parseHarnessInspection(JSON.parse((await file.text()).replace(/^\uFEFF/,'')))}
  catch(error){localError.value='无法读取 Harness inspect 工件：'+(error instanceof Error?error.message:'无效 JSON')}
}
</script>

<template>
  <div class="shell">
    <aside><div class="brand"><span class="mark">W</span><div><strong>WeaveFE</strong><small>Agent SDK / 0.3</small></div></div>
      <div class="nav-label">智能体工作区</div>
      <button :class="{active:tab==='run'}" @click="tab='run';localError=''">运行控制台</button>
      <button :class="{active:tab==='inspection'}" @click="tab='inspection';localError=''">FE-Agent 工件检查</button>
      <div class="side-info"><span>运行模式</span><strong>协议演示</strong><p>默认服务仅模拟预设流程，不调用模型或执行实际文件修改。</p></div>
    </aside>
    <main>
      <header class="topbar"><span>WeaveFE / {{tab==='run'?'运行控制台':'工件检查'}}</span><span class="local-tag">本地演示</span></header>
      <div class="content">
        <div class="heading"><div><h1>{{tab==='run'?'Agent 运行控制台':'FE-Agent Harness 检查'}}</h1><p>{{tab==='run'?'从服务端事件重建运行状态、审查提案并观察任务恢复。':'导入真实 Harness inspect JSON，以只读方式查看检查点与运行事实。'}}</p></div></div>
        <div v-if="localError" class="error" role="alert">{{localError}}</div>
        <template v-if="tab==='run'">
          <section class="setup">
            <div class="request"><label for="task">研发任务（演示输入）</label><textarea id="task" v-model="task" rows="2" maxlength="3000" placeholder="描述需求" /><div class="setup-row">
              <label for="scenario">模拟场景</label><select id="scenario" v-model="scenario"><option value="normal">人工审批后完成</option><option value="disconnect">流中断后自动重连</option><option value="failure">验证失败</option></select><button class="primary" :disabled="!canStart" @click="start">启动运行</button></div>
              <p class="hint">服务端只执行固定演示数据，输入内容不会触发真实 Coding Agent。</p>
            </div>
            <div class="recovery"><label for="run-id">恢复既有运行</label><input id="run-id" v-model="runId" placeholder="输入运行 ID" /><button :disabled="!runId.trim()||!!snapshot.command" @click="attach">重放并连接</button><p class="hint">从服务端事件日志恢复；不重新执行任务。模拟服务重启后日志将丢失。</p></div>
          </section>
          <RunInspector :snapshot="snapshot" @decision="decision" @pause="agent.pause" @resume="agent.resume" @cancel="cancel" />
        </template>
        <template v-else>
          <section class="import-card"><h2>导入 inspect 输出</h2><p>在 FE-Agent 仓库执行</p><pre>uv run python -m apps.agent_cli.harness_v1_7 inspect --session-id &lt;SESSION_ID&gt;</pre><p>保存完整 JSON 后选择文件。本地解析，不上传，不创建或恢复后端任务。</p><input type="file" accept=".json,application/json" @change="importInspection" /></section>
          <section v-if="imported" class="import-card"><h2>只读工件事实</h2><div class="inspect-grid">
            <div><small>事件数量</small><strong>{{imported.event_count}}</strong></div><div><small>检查点匹配（工件声明）</small><strong>{{imported.checkpoint_matches_native_record?'是':'否'}}</strong></div><div><small>补丁应用事件</small><strong>{{imported.apply_started.length}}</strong></div><div><small>提交观察事件</small><strong>{{imported.commit_observed.length}}</strong></div></div>
            <dl class="inspection-data"><dt>Session ID</dt><dd>{{imported.session_id}}</dd><dt>Full Run ID</dt><dd>{{imported.full_run_id||'无'}}</dd><dt>Last Event</dt><dd>{{imported.last_event}}</dd><dt>Native Status</dt><dd>{{imported.native_status||'无'}}</dd><dt>Verdict</dt><dd>{{imported.summary?.verdict.category||imported.classification?.category||'无'}}</dd><dt>Revision</dt><dd>{{imported.summary?.revision||'无'}}</dd><dt>自动工作流恢复</dt><dd>不支持</dd></dl>
            <p class="hint">仅校验结构和会话身份，不独立证明来源、哈希链或历史运行真实性。审批与恢复仍须由 FE-Agent 后端执行。</p>
          </section>
        </template>
      </div>
    </main>
  </div>
</template>

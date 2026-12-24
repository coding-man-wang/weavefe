<script setup lang="ts">
import { computed, ref } from 'vue'
import type { ClientSnapshot, Decision, Phase, Proposal, RunStatus } from '@weavefe/agent-core'

const props = defineProps<{ snapshot: ClientSnapshot }>()
const emit = defineEmits<{ decision: [value: Decision]; pause: []; resume: []; cancel: [] }>()
const statusLabels: Record<RunStatus, string> = {
  idle: '等待启动事件',
  running: '执行中',
  awaiting_approval: '等待人工审批',
  completed: '已完成',
  failed: '失败 / 阻塞',
  cancelled: '已取消',
}
const phases: { id: Phase; label: string }[] = [
  { id: 'planning', label: '需求规划' },
  { id: 'retrieval', label: '检索' },
  { id: 'investigation', label: '代码调查' },
  { id: 'surface', label: '修改面' },
  { id: 'proposal', label: '修改提案' },
  { id: 'apply', label: '应用补丁' },
  { id: 'verify', label: '验证' },
]
const connections: Record<ClientSnapshot['connection'], string> = {
  idle: '未连接',
  connecting: '连接中',
  connected: 'SSE 已连接',
  reconnecting: '正在重连',
  disconnected: '观察已暂停',
  closed: '流已结束',
  error: '连接异常',
}
const tab = ref<'review' | 'trace'>('review')
const filePath = ref('')
const run = computed(() => props.snapshot.run)
const proposal = computed<Proposal | undefined>(
  () =>
    run.value?.proposals.find((p) => p.proposalId === run.value?.pending?.proposalId) ??
    run.value?.proposals.at(-1),
)
const file = computed(
  () => proposal.value?.files.find((f) => f.path === filePath.value) ?? proposal.value?.files[0],
)
const lines = computed(() => file.value?.diff.split('\n') ?? [])
const terminal = computed(
  () => !!run.value && ['completed', 'failed', 'cancelled'].includes(run.value.status),
)
const canDecide = computed(
  () =>
    !!run.value?.pending && props.snapshot.connection === 'connected' && !props.snapshot.command,
)
const visited = computed(
  () =>
    new Set(run.value?.trace.filter((e) => e.type === 'phase.changed').map((e) => e.payload.phase)),
)
function diffClass(line: string) {
  return line.startsWith('+++') || line.startsWith('---')
    ? 'file-header'
    : line.startsWith('+')
      ? 'added'
      : line.startsWith('-')
        ? 'removed'
        : line.startsWith('@@')
          ? 'hunk'
          : ''
}
</script>

<template>
  <div class="wf-agent">
    <div class="run-bar">
      <div>
        <span class="run-label">运行状态</span
        ><strong>{{ run ? statusLabels[run.status] : '尚未创建运行' }}</strong>
      </div>
      <div class="run-meta">
        <span class="connection" :data-state="snapshot.connection"
          ><i></i>{{ connections[snapshot.connection] }}</span
        ><span v-if="run" class="cursor">序号 {{ run.cursor }}</span>
      </div>
      <div v-if="run && !terminal" class="run-actions">
        <button
          v-if="
            snapshot.connection === 'connected' ||
            snapshot.connection === 'reconnecting' ||
            snapshot.connection === 'connecting'
          "
          @click="emit('pause')"
        >
          暂停观察
        </button>
        <button v-else @click="emit('resume')">恢复连接</button>
        <button
          class="danger"
          :disabled="!!snapshot.command || run.status === 'idle'"
          @click="emit('cancel')"
        >
          取消运行
        </button>
      </div>
    </div>
    <div v-if="snapshot.error" class="notice" role="alert">
      {{ snapshot.error }}。连接错误不等于后端任务失败。
    </div>
    <div v-if="run" class="phase-grid" aria-label="已观测执行阶段">
      <div
        v-for="p in phases"
        :key="p.id"
        :class="['phase', { visited: visited.has(p.id), current: run.phase === p.id }]"
      >
        <span class="phase-dot">{{ visited.has(p.id) ? '✓' : '·' }}</span
        ><span>{{ p.label }}</span>
      </div>
    </div>
    <div v-if="!run" class="empty">
      <div class="empty-mark">⌁</div>
      <h3>等待运行任务</h3>
      <p>创建新运行或输入运行 ID 恢复观察，事件将出现在此处。</p>
    </div>
    <div v-else class="columns">
      <section class="activity">
        <header class="section-header">
          <h2>执行活动</h2>
          <span>{{ run.trace.length }} 条事件</span>
        </header>
        <p class="task">{{ run.task || '正在等待启动事件' }}</p>
        <article v-for="m in run.messages" :key="m.messageId" class="message">
          <span class="speaker">Agent</span>
          <p>{{ m.text }}</p>
        </article>
        <article v-for="tool in run.tools" :key="tool.callId" class="tool">
          <div>
            <code>{{ tool.name }}</code
            ><span class="tool-status" :data-status="tool.status">{{
              tool.status === 'running' ? '运行中' : tool.status === 'succeeded' ? '成功' : '失败'
            }}</span>
          </div>
          <p>{{ tool.summary }}</p>
          <p v-if="tool.result" class="result">{{ tool.result }}</p>
        </article>
        <div v-if="run.terminal" class="terminal" :data-status="run.status">
          <strong>{{ statusLabels[run.status] }}</strong>
          <p>{{ run.terminal.summary }}</p>
          <code v-if="run.terminal.code">{{ run.terminal.code }}</code>
        </div>
      </section>
      <section class="review">
        <header class="section-header tabs">
          <button :class="{ active: tab === 'review' }" @click="tab = 'review'">修改与审批</button>
          <button :class="{ active: tab === 'trace' }" @click="tab = 'trace'">事件追踪</button>
        </header>
        <template v-if="tab === 'review'">
          <div v-if="!proposal" class="review-empty">
            尚无修改提案。等待服务端提供已明确标识的提案及代码差异。
          </div>
          <div v-else class="proposal">
            <h3>{{ proposal.summary }}</h3>
            <dl class="identity">
              <dt>Proposal</dt>
              <dd>{{ proposal.proposalId }}</dd>
              <dt>Revision</dt>
              <dd>{{ proposal.revision }}</dd>
              <dt>SHA-256</dt>
              <dd>{{ proposal.proposalSha256 }}</dd>
            </dl>
            <div class="files">
              <button
                v-for="f in proposal.files"
                :key="f.path"
                :class="{ chosen: file?.path === f.path }"
                @click="filePath = f.path"
              >
                {{ f.path }}
              </button>
            </div>
            <div class="diff" aria-label="提案差异">
              <div v-for="(line, i) in lines" :key="i" :class="diffClass(line)">
                <span>{{ i + 1 }}</span
                ><code>{{ line || ' ' }}</code>
              </div>
            </div>
          </div>
          <div v-if="run.pending" class="approval">
            <strong>等待审批 · {{ run.pending.approvalId }}</strong>
            <p>
              审批仅绑定上方提案摘要、仓库版本及具体提案 ID。等待服务器回执，不会由前端执行补丁。
            </p>
            <div>
              <button class="approve" :disabled="!canDecide" @click="emit('decision', 'approve')">
                批准此提案</button
              ><button class="danger" :disabled="!canDecide" @click="emit('decision', 'reject')">
                拒绝
              </button>
            </div>
            <small v-if="!canDecide">连接恢复或控制请求结束后才能操作。</small>
          </div>
          <div v-else-if="run.approvals.length" class="approval-result">
            <div v-for="a in run.approvals" :key="a.approvalId">
              <code>{{ a.approvalId }}</code> —
              {{
                a.decision === 'approve'
                  ? '服务端已确认批准'
                  : a.decision === 'reject'
                    ? '服务端已确认拒绝'
                    : '未收到决策回执'
              }}
            </div>
          </div>
        </template>
        <div v-else class="trace">
          <div class="trace-title">
            <span>SEQ</span><span>事件类型</span><span>时间（UTC）</span>
          </div>
          <div v-for="e in run.trace" :key="e.seq" class="trace-row">
            <code>{{ e.seq }}</code
            ><code>{{ e.type }}</code
            ><small>{{ e.timestamp.slice(11, 23) }}</small>
          </div>
          <p v-if="!run.trace.length">等待第一条事件。</p>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.wf-agent {
  --ink: #1c3443;
  --muted: #637887;
  --border: #dce5e9;
  color: var(--ink);
  font-size: 14px;
}
.run-bar {
  display: flex;
  align-items: center;
  gap: 16px;
  flex-wrap: wrap;
  padding: 17px 20px;
  background: white;
  border: 1px solid var(--border);
  border-radius: 12px;
}
.run-label,
.run-bar strong {
  display: block;
}
.run-label {
  font-size: 11px;
  color: var(--muted);
}
.run-bar strong {
  font-size: 18px;
  margin-top: 2px;
}
.run-meta {
  display: flex;
  gap: 12px;
  align-items: center;
  margin-left: auto;
  font-size: 12px;
}
.connection {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: #516879;
}
.connection i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #94a3b8;
}
.connection[data-state='connected'] i {
  background: #0d9488;
}
.connection[data-state='error'] i {
  background: #dc2626;
}
.connection[data-state='reconnecting'] i {
  background: #d97706;
}
.cursor {
  background: #eef4f6;
  padding: 4px 8px;
  border-radius: 5px;
  font-variant-numeric: tabular-nums;
}
.run-actions,
.approval > div {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.wf-agent button {
  font: inherit;
  cursor: pointer;
  border: 1px solid #c4d1d9;
  padding: 8px 11px;
  background: white;
  color: var(--ink);
  border-radius: 7px;
  font-size: 12px;
}
.wf-agent button:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}
.wf-agent button:focus-visible {
  outline: 2px solid #0d9488;
  outline-offset: 2px;
}
.wf-agent .danger {
  color: #a33b34;
  border-color: #e4c6c2;
}
.notice {
  padding: 12px 16px;
  margin: 10px 0;
  background: #fff5e7;
  color: #855012;
  border: 1px solid #f4d6ae;
  border-radius: 8px;
}
.phase-grid {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 6px;
  margin: 14px 0;
}
.phase {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  color: #657986;
  border: 1px solid var(--border);
  background: #f8fafb;
  padding: 9px 7px;
  border-radius: 7px;
}
.phase-dot {
  width: 18px;
  height: 18px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: #e3eaef;
}
.phase.visited {
  background: #e5f4ef;
  color: #22695a;
  border-color: #c5e4da;
}
.phase.current {
  border-color: #0d9488;
}
.phase.visited .phase-dot {
  background: #c4ecdf;
}
.columns {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.25fr);
  gap: 14px;
  align-items: start;
}
.activity,
.review,
.empty {
  background: white;
  border: 1px solid var(--border);
  border-radius: 12px;
  overflow: hidden;
  min-width: 0;
}
.section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 13px 17px;
  border-bottom: 1px solid var(--border);
  gap: 8px;
}
.section-header h2 {
  font-size: 14px;
  margin: 0;
}
.section-header > span {
  font-size: 11px;
  color: var(--muted);
}
.task {
  margin: 16px 16px 7px;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.message,
.tool {
  padding: 12px 14px;
  margin: 10px 16px;
  background: #f5f8fa;
  border: 1px solid #e6edf1;
  border-radius: 8px;
}
.speaker {
  color: #0f766e;
  font-weight: 650;
  font-size: 11px;
}
.message p,
.tool p,
.terminal p {
  margin: 6px 0 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  line-height: 1.55;
  font-size: 13px;
}
.tool > div {
  display: flex;
  justify-content: space-between;
  gap: 8px;
}
.tool code,
.identity dd,
.files button,
.trace code {
  font-family: ui-monospace, Consolas, monospace;
  font-size: 12px;
  overflow-wrap: anywhere;
}
.tool-status {
  font-size: 11px;
  color: #64748b;
  white-space: nowrap;
}
.tool-status[data-status='succeeded'] {
  color: #15803d;
}
.tool-status[data-status='failed'] {
  color: #b91c1c;
}
.result {
  color: #527182;
}
.terminal {
  margin: 12px 16px;
  padding: 13px;
  border: 1px solid #c5e4da;
  background: #e9f7f1;
  color: #17664b;
  border-radius: 9px;
}
.terminal[data-status='failed'] {
  background: #fff1ed;
  border-color: #f3c6bf;
  color: #9a3b31;
}
.terminal[data-status='cancelled'] {
  background: #f2f4f6;
  border-color: #dce5e9;
  color: #526878;
}
.tabs {
  justify-content: start;
  padding: 8px 12px;
}
.tabs button {
  border-color: transparent;
  background: transparent;
}
.tabs button.active {
  background: #e7f4ef;
  color: #11695b;
}
.review-empty,
.empty {
  color: var(--muted);
  padding: 35px 20px;
  text-align: center;
}
.empty {
  margin-top: 14px;
  padding: 52px 16px;
}
.empty-mark {
  display: grid;
  place-items: center;
  width: 50px;
  height: 50px;
  color: #0d766f;
  background: #ecf6f3;
  border-radius: 15px;
  font-size: 30px;
  margin: auto;
}
.empty h3 {
  color: var(--ink);
  margin: 14px 0 6px;
}
.empty p {
  margin: 0;
}
.proposal {
  padding: 15px;
}
.proposal h3 {
  font-size: 15px;
  margin: 0 0 10px;
}
.identity {
  display: grid;
  grid-template-columns: 72px minmax(0, 1fr);
  gap: 5px;
  font-size: 12px;
  color: var(--muted);
}
.identity dd {
  margin: 0;
  color: #304b5c;
}
.files {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin: 14px 0 8px;
}
.files button {
  padding: 6px 8px;
  text-align: left;
  word-break: break-all;
}
.files button.chosen {
  background: #e5f4ef;
  border-color: #a8d7c9;
}
.diff {
  border: 1px solid var(--border);
  background: #f8fafc;
  max-height: 330px;
  overflow: auto;
  border-radius: 7px;
  font-size: 12px;
  line-height: 1.7;
}
.diff > div {
  display: flex;
  min-width: max-content;
  padding-right: 10px;
}
.diff > div > span {
  width: 38px;
  text-align: right;
  padding-right: 9px;
  user-select: none;
  color: #7a8c97;
  border-right: 1px solid #e1e7ec;
  margin-right: 10px;
}
.diff code {
  white-space: pre;
  font-family: ui-monospace, Consolas, monospace;
}
.diff .added {
  background: #dcfce7;
  color: #166534;
}
.diff .removed {
  background: #fee2e2;
  color: #991b1b;
}
.diff .hunk {
  background: #e4edf8;
  color: #285a8d;
}
.diff .file-header {
  color: #526477;
}
.approval,
.approval-result {
  padding: 15px;
  background: #fff8e8;
  border-top: 1px solid #eadbb9;
  color: #855012;
}
.approval p {
  font-size: 12px;
  line-height: 1.6;
}
.approval button.approve {
  background: #116d61;
  color: white;
  border-color: #116d61;
}
.approval small {
  display: block;
  margin-top: 8px;
}
.approval-result {
  background: #f5f8fa;
  border-color: var(--border);
  color: #40596a;
  overflow-wrap: anywhere;
}
.trace {
  padding: 10px 14px;
  max-height: 560px;
  overflow: auto;
}
.trace-title,
.trace-row {
  display: grid;
  grid-template-columns: 36px minmax(0, 1fr) 100px;
  gap: 8px;
  align-items: center;
  padding: 9px 0;
  border-bottom: 1px solid #e6edf1;
}
.trace-title {
  font-size: 10px;
  color: var(--muted);
  font-weight: 600;
}
.trace-row code {
  color: #0f766e;
}
.trace-row small {
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
@media (max-width: 900px) {
  .columns {
    grid-template-columns: 1fr;
  }
  .phase-grid {
    grid-template-columns: repeat(auto-fit, minmax(92px, 1fr));
  }
  .run-meta {
    margin-left: 0;
  }
}
</style>

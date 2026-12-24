<script setup lang="ts">
import { computed, ref, watch, type Component } from 'vue'
import * as uiExports from '@__PROJECT_NAME__/ui'
import { PageHeader, StatusBadge, MetricCard, FilterBar, EmptyState, componentCatalog } from '@__PROJECT_NAME__/ui'

type Value = string | number | boolean | string[]
type Contract = {
  id: string; exportName: string; source: string; category: string; description: string
  tags: string[]; scenarios: string[]
  props: { name: string; type: string; required: boolean; description: string }[]
  events: { name: string; payload: string; description: string }[]
  preview: Record<string, Value | undefined>
}
const catalog: Contract[] = componentCatalog.components
const renderers = uiExports as unknown as Record<string, Component | undefined>
const active = ref(catalog[0]!.id)
const term = ref('')
const category = ref('全部')
const panel = ref<'preview' | 'composition'>('preview')
const selected = computed(() => catalog.find(c => c.id === active.value)!)
const matching = computed(() => catalog.filter(c =>
  (category.value === '全部' || c.category === category.value) &&
  term.value.trim().toLowerCase().split(/\s+/).every(t =>
    [c.id,c.exportName,c.description,...c.tags,...c.scenarios].join(' ').toLowerCase().includes(t))))
const values = ref<Record<string, Value>>({})
const events = ref<{ name: string; payload: string }[]>([])
const copied = ref('')
function reset() {
  values.value = JSON.parse(JSON.stringify(selected.value.preview))
  events.value = []
  copied.value = ''
}
watch(selected, reset, { immediate: true })
watch(matching, list => { if (list.length && !list.some(c => c.id === active.value)) active.value = list[0]!.id })
function select(id: string) {
  active.value = id
  panel.value = 'preview'
}
function updateValue(name: string, type: string, e: Event) {
  const target = e.target as HTMLInputElement | HTMLTextAreaElement
  if (type === 'boolean') values.value[name] = (target as HTMLInputElement).checked
  else if (type === 'number') values.value[name] = Number(target.value)
  else if (type === 'string[]') values.value[name] = target.value.split('\n').filter(Boolean)
  else values.value[name] = target.value
}
const listeners = computed(() => Object.fromEntries(selected.value.events.map(e => [
  e.name, (value?: string) => {
    if (e.name.startsWith('update:') && typeof value === 'string') values.value[e.name.slice(7)] = value
    events.value = [{name:e.name,payload:value === undefined ? '无参数' : JSON.stringify(value)}, ...events.value].slice(0, 8)
  },
])))
const usage = computed(() => "import { " + selected.value.exportName + " } from '@__PROJECT_NAME__/ui'\n\n" +
  "const previewProps = " + JSON.stringify(values.value, null, 2) + "\n\n" +
  '<' + selected.value.exportName + ' v-bind="previewProps"' + (selected.value.events.length ? ' v-on="handlers"' : '') + ' />' +
  (selected.value.events.length ? '\n// handlers：根据下方事件契约绑定业务处理函数。' : ''))
async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); copied.value = '已复制' }
  catch { copied.value = '请手动选择并复制' }
}
const demoQuery = ref('')
const demoStatus = ref('')
const demoOrders = [
  { id: 'ORD-001', customer: '林晓', status:'已完成', tone:'success' },
  { id: 'ORD-002', customer: '陈晨', status:'处理中', tone:'info' },
  { id: 'ORD-003', customer: '王宁', status:'待支付', tone:'warning' },
]
const demoRows = computed(() => demoOrders.filter(o => (!demoStatus.value || o.status === demoStatus.value) && (o.id + ' ' + o.customer).toLowerCase().includes(demoQuery.value.trim().toLowerCase())))
</script>

<template>
  <div class="studio">
    <aside class="rail">
      <div class="brand"><span class="mark">W</span><div><strong>WeaveFE</strong><small>Component Workbench</small></div></div>
      <div class="side-section">
        <button class="side-link" :class="{current:panel==='preview'}" @click="panel='preview'">组件库 <span>{{ catalog.length }}</span></button>
        <button class="side-link" :class="{current:panel==='composition'}" @click="panel='composition'">组合示例</button>
      </div>
      <div class="side-section">
        <label for="search" class="small-label">组件发现</label>
        <input id="search" v-model="term" class="search" placeholder="搜索名称、场景或标签" />
        <div class="filters">
          <button v-for="c in ['全部','基础','复合']" :key="c" :class="{chosen:category===c}" @click="category=c">{{ c }}</button>
        </div>
        <button v-for="item in matching" :key="item.id" class="component-link" :class="{selected:item.id===active && panel==='preview'}" @click="select(item.id)">
          <span><strong>{{ item.exportName }}</strong><small>{{ item.tags.slice(0,2).join(' / ') }}</small></span><span class="chevron">›</span>
        </button>
        <p v-if="!matching.length" class="muted">没有匹配组件</p>
      </div>
      <footer>Vue 3 · TypeScript · V0.2</footer>
    </aside>

    <main class="main">
      <header class="top"><span>共享组件 / {{ panel==='preview' ? selected.exportName : '业务组合' }}</span><span class="local">本地工作区</span></header>
      <div v-if="panel==='preview'" class="content">
        <div class="heading">
          <div><div class="eyebrow">{{ selected.category }}组件</div><h1>{{ selected.exportName }}</h1><p>{{ selected.description }}</p></div>
          <button class="secondary" @click="reset">重置预览</button>
        </div>
        <div class="work-grid">
          <section class="surface preview">
            <header class="section-head"><h2>实时预览</h2><span>真实 Vue 组件</span></header>
            <div class="preview-canvas"><component v-if="renderers[selected.exportName]" :is="renderers[selected.exportName]" v-bind="values" v-on="listeners" /><EmptyState v-else title="无法预览组件" description="请检查组件公开入口与注册清单。" /></div>
            <div class="event-area">
              <h3>交互事件 <small>{{ selected.events.length }} 个契约事件</small></h3>
              <p v-if="!selected.events.length" class="muted">此组件不声明事件。</p>
              <p v-else-if="!events.length" class="muted">操作上方预览可查看实际触发的事件。</p>
              <div v-for="(event, i) in events" :key="i" class="event"><code>{{ event.name }}</code><span>{{ event.payload }}</span></div>
            </div>
          </section>
          <section class="surface controls">
            <header class="section-head"><h2>属性控制</h2><span>{{ selected.props.length }} 项</span></header>
            <div v-for="p in selected.props" :key="p.name" class="control">
              <label :for="'prop-'+p.name"><code>{{ p.name }}</code><span class="required" v-if="p.required">必填</span></label>
              <small>{{ p.description }} · {{ p.type }}</small>
              <textarea v-if="p.type==='string[]'" :id="'prop-'+p.name" :value="(values[p.name] as string[] | undefined)?.join('\n') || ''" rows="3" @input="updateValue(p.name,p.type,$event)" />
              <input v-else-if="p.type==='boolean'" :id="'prop-'+p.name" type="checkbox" :checked="Boolean(values[p.name])" @change="updateValue(p.name,p.type,$event)" />
              <input v-else :id="'prop-'+p.name" :type="p.type==='number' ? 'number' : 'text'" :value="values[p.name] ?? ''" @input="updateValue(p.name,p.type,$event)" />
            </div>
          </section>
        </div>
        <section class="surface docs">
          <header class="section-head"><h2>使用契约</h2><button class="secondary compact" @click="copy(usage)">{{ copied || '复制示例' }}</button></header>
          <div class="docs-grid">
            <div><h3>公开入口与使用片段</h3><pre>{{ usage }}</pre></div>
            <div><h3>适用场景</h3><ul><li v-for="s in selected.scenarios" :key="s">{{ s }}</li></ul>
              <h3>事件定义</h3><p v-if="!selected.events.length" class="muted">无事件</p>
              <p v-for="e in selected.events" :key="e.name" class="event-contract"><code>{{ e.name }}</code> <small>{{ e.payload }}</small><br />{{ e.description }}</p>
              <h3>源码位置</h3><code class="source">packages/ui/{{ selected.source }}</code>
            </div>
          </div>
        </section>
      </div>
      <div v-else class="content">
        <PageHeader title="业务组合示例" description="同一套共享组件同时服务业务后台和工作台。此处为独立的本地模拟订单演示。" />
        <div class="demo-metrics"><MetricCard label="当前订单" :value="String(demoRows.length)" /><MetricCard label="已完成" :value="String(demoRows.filter(o=>o.status==='已完成').length)" /><MetricCard label="共享组件" :value="String(catalog.length)" /></div>
        <section class="surface demo-panel">
          <FilterBar v-model:query="demoQuery" v-model:selected="demoStatus" :options="['已完成','处理中','待支付']" placeholder="客户或订单编号" />
          <table v-if="demoRows.length"><thead><tr><th>订单</th><th>客户</th><th>状态</th></tr></thead><tbody>
            <tr v-for="o in demoRows" :key="o.id"><td>{{ o.id }}</td><td>{{ o.customer }}</td><td><StatusBadge :label="o.status" :tone="o.tone" /></td></tr>
          </tbody></table><EmptyState v-else title="未找到订单" description="请调整搜索条件。" />
        </section>
      </div>
    </main>
  </div>
</template>

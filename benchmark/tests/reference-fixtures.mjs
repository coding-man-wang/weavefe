// 仅供评估器自验（手工编写参考答案、非外部 AI 结果）。不要让被测 Agent 访问此目录。
import fs from 'node:fs'
import path from 'node:path'
const read=(r,p)=>fs.readFileSync(path.join(r,p),'utf8')
const write=(r,p,s)=>{const f=path.join(r,p);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,s)}
export function applyReference(root,id){
  if(id==='CASE-001'){
    write(root,'apps/admin/src/features/customers/index.ts',"export { default as CustomerList } from './CustomerList.vue'\n")
    write(root,'apps/admin/src/features/customers/CustomerList.vue',`<script setup lang="ts">
import { computed, ref } from 'vue'
import { FilterBar, StatusBadge, EmptyState } from '@weavefe-studio/ui'
const query = ref('')
const status = ref('')
const customers = [
  {id:'C-001',name:'林晓',status:'启用'},
  {id:'C-002',name:'陈晨',status:'停用'},
  {id:'C-003',name:'林悦',status:'停用'},
]
const rows = computed(()=>customers.filter(c=>c.name.includes(query.value.trim())&&(!status.value||c.status===status.value)))
</script>
<template>
<section>
  <FilterBar v-model:query="query" v-model:selected="status" :options="['启用','停用']" />
  <table><thead><tr><th>编号</th><th>姓名</th><th>状态</th></tr></thead><tbody>
    <tr v-for="c in rows" :key="c.id" data-testid="customer-row"><td>{{c.id}}</td><td>{{c.name}}</td><td><StatusBadge :label="c.status" :tone="c.status==='启用'?'success':'warning'" /></td></tr>
  </tbody></table>
  <EmptyState v-if="!rows.length" title="没有匹配的客户" />
</section>
</template>
`)
    write(root,'apps/admin/src/pages/CustomersPage.vue',`<script setup lang="ts">
import { CustomerList } from '@/features/customers'
</script><template><section data-testid="customer-page"><h1>客户管理</h1><CustomerList /></section></template>
`)
    const p='apps/admin/src/app/App.vue'
    write(root,p,read(root,p).replace("import OrdersPage from '@/pages/OrdersPage.vue'","import OrdersPage from '@/pages/OrdersPage.vue'\nimport CustomersPage from '@/pages/CustomersPage.vue'\nimport { ref } from 'vue'\nconst active=ref('orders')").replace('<div class="nav-item">订单管理</div>','<button type="button" data-testid="nav-orders" @click="active=\'orders\'">订单管理</button>\n      <button type="button" data-testid="nav-customers" @click="active=\'customers\'">客户管理</button>').replace('<OrdersPage />','<OrdersPage v-if="active===\'orders\'" /><CustomersPage v-else />'))
  }else if(id==='CASE-002'){
    const p='apps/admin/src/features/orders/components/OrderList.vue';write(root,p,read(root,p).replace('<template>','<template>\n  <section data-testid="order-overview" class="metric-grid" aria-label="全局订单概览">\n    <MetricCard label="全部订单" :value="String(orders.length)" />\n    <MetricCard label="待支付订单" :value="String(orders.filter(o=>o.status===\'待支付\').length)" />\n    <MetricCard label="处理中订单" :value="String(orders.filter(o=>o.status===\'处理中\').length)" />\n  </section>'))
  }else if(id==='CASE-003'){
    const p='apps/admin/src/features/orders/components/OrderList.vue'
    const old=read(root,p)
    write(root,p,old.replace('FilterBar, StatusBadge','StatusBadge').replace("const status = ref('')","const statuses = ref<OrderStatus[]>([])\nconst min = ref<string|number>('')\nconst max = ref<string|number>('')\nfunction reset(){keyword.value='';statuses.value=[];min.value='';max.value=''}").replace("const rows = computed(() => filterOrders(orders, keyword.value, (status.value || '全部') as OrderStatus | '全部'))","const rows = computed(() => filterOrders(orders, keyword.value, '全部').filter(o=>(!statuses.value.length||statuses.value.includes(o.status))&&(min.value===''||o.amount>=Number(min.value))&&(max.value===''||o.amount<=Number(max.value))))").replace(/<FilterBar[^>]+\/>/,'<div class="filters">\n      <label>搜索 <input data-testid="order-search" v-model="keyword" /></label>\n      <label><input data-testid="status-completed" type="checkbox" v-model="statuses" value="已完成" />已完成</label>\n      <label><input data-testid="status-processing" type="checkbox" v-model="statuses" value="处理中" />处理中</label>\n      <label><input data-testid="status-pending" type="checkbox" v-model="statuses" value="待支付" />待支付</label>\n      <label>金额下限<input data-testid="amount-min" type="number" v-model="min" /></label>\n      <label>金额上限<input data-testid="amount-max" type="number" v-model="max" /></label>\n      <button type="button" @click="reset">重置</button>\n    </div>'))
  }else throw Error('unknown fixture '+id)
}

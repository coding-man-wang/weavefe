<script setup lang="ts">
import { computed, ref } from 'vue'
import { FilterBar, StatusBadge, EmptyState, MetricCard } from '@__PROJECT_NAME__/ui'
import { filterOrders, orders } from '../services/orders'
import type { OrderStatus } from '../types'

const keyword = ref('')
const status = ref('')
const rows = computed(() => filterOrders(orders, keyword.value, (status.value || '全部') as OrderStatus | '全部'))
const amount = computed(() => rows.value.reduce((sum, order) => sum + order.amount, 0).toFixed(2))
const tones: Record<OrderStatus, string> = { 已完成: 'success', 处理中: 'info', 待支付: 'warning' }
</script>

<template>
  <div class="metric-grid">
    <MetricCard label="当前订单" :value="String(rows.length)" note="按筛选条件统计" />
    <MetricCard label="订单金额" :value="'¥' + amount" note="按筛选条件汇总" />
    <MetricCard label="已完成" :value="String(rows.filter(row => row.status === '已完成').length)" note="当前筛选范围" />
  </div>
  <section class="panel" aria-label="订单列表">
    <FilterBar v-model:query="keyword" v-model:selected="status" :options="['已完成','处理中','待支付']" placeholder="订单编号 / 客户" />
    <div class="table-wrap">
      <table>
        <thead><tr><th>订单编号</th><th>客户</th><th>金额</th><th>订单状态</th></tr></thead>
        <tbody>
          <tr v-for="order in rows" :key="order.id">
            <td>{{ order.id }}</td><td>{{ order.customer }}</td><td>¥{{ order.amount.toFixed(2) }}</td>
            <td><StatusBadge :label="order.status" :tone="tones[order.status]" /></td>
          </tr>
          <tr v-if="rows.length === 0"><td colspan="4"><EmptyState title="没有匹配的订单" description="修改搜索条件或重置筛选。" /></td></tr>
        </tbody>
      </table>
    </div>
    <div class="summary" aria-live="polite">共 {{ rows.length }} 条订单 · 本地模拟数据</div>
  </section>
</template>

<style scoped>
.metric-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:14px;margin-top:24px}
.table-wrap{margin-top:24px}
</style>

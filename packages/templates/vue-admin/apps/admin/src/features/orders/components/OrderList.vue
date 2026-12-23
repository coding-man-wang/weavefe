<script setup lang="ts">
import { computed, ref } from 'vue'
import { filterOrders, orders } from '../services/orders'
import type { OrderStatus } from '../types'
const keyword = ref('')
const status = ref<OrderStatus | '全部'>('全部')
const rows = computed(() => filterOrders(orders, keyword.value, status.value))
</script>
<template>
  <section class="panel" aria-label="订单列表">
    <div class="toolbar">
      <label for="keyword">搜索</label
      ><input id="keyword" v-model="keyword" placeholder="订单编号 / 客户" />
      <label for="status">状态</label
      ><select id="status" v-model="status">
        <option>全部</option>
        <option>已完成</option>
        <option>处理中</option>
        <option>待支付</option>
      </select>
    </div>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>订单编号</th>
            <th>客户</th>
            <th>金额</th>
            <th>订单状态</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="order in rows" :key="order.id">
            <td>{{ order.id }}</td>
            <td>{{ order.customer }}</td>
            <td>¥{{ order.amount.toFixed(2) }}</td>
            <td>
              <span class="tag" :data-status="order.status">{{ order.status }}</span>
            </td>
          </tr>
          <tr v-if="rows.length === 0">
            <td colspan="4">没有匹配的订单。</td>
          </tr>
        </tbody>
      </table>
    </div>
    <div class="summary" aria-live="polite">共 {{ rows.length }} 条订单 · 本地模拟数据</div>
  </section>
</template>

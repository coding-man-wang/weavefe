<script setup lang="ts">
import OrdersPage from '@/pages/OrdersPage.vue'
</script>
<template>
  <div class="shell">
    <aside class="sidebar">
      <div class="brand"><span class="brand-mark">W</span><span>工作台</span></div>
      <div class="nav-label">业务管理</div>
      <div class="nav-item">订单管理</div>
    </aside>
    <main class="main">
      <header class="topbar">管理控制台 <span>示例工作区</span></header>
      <OrdersPage />
    </main>
  </div>
</template>

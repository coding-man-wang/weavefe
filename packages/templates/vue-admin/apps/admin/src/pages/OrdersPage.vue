<script setup lang="ts">
import { PageHeader } from '@__PROJECT_NAME__/ui'
import { OrderList } from '@/features/orders'
</script>
<template>
  <section class="page">
    <PageHeader title="订单管理" description="查看订单、按状态筛选并快速定位客户记录。" />
    <OrderList />
  </section>
</template>

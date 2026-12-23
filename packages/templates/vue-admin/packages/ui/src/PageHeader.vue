<script setup lang="ts">
defineProps<{ title: string; description?: string }>()
</script>
<template>
  <header class="page-title">
    <h1>{{ title }}</h1>
    <p v-if="description">{{ description }}</p>
  </header>
</template>
<style scoped>
.page-title h1 {
  font-size: 26px;
  font-weight: 700;
  margin: 0 0 8px;
  color: #182939;
}
.page-title p {
  font-size: 14px;
  color: #637789;
  margin: 0;
  line-height: 1.5;
}
</style>

<script setup lang="ts">
defineProps<{ title: string; description?: string }>()
</script>

<template>
  <div class="wf-empty" role="status">
    <div class="wf-empty-icon" aria-hidden="true">—</div>
    <strong>{{ title }}</strong>
    <p v-if="description">{{ description }}</p>
  </div>
</template>

<style scoped>
.wf-empty{text-align:center;color:#475569;padding:32px 16px;white-space:normal}
.wf-empty-icon{display:grid;place-items:center;margin:0 auto 12px;border:1px solid #cbd5e1;width:36px;height:36px;color:#64748b;border-radius:12px;background:#f8fafc}
.wf-empty strong{font-weight:600;color:#334155}
.wf-empty p{margin:8px 0 0;font-size:13px;color:#64748b}
</style>

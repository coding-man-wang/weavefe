<script setup lang="ts">
defineProps<{ label: string; value: string; note?: string }>()
</script>

<template>
  <article class="wf-metric">
    <p>{{ label }}</p>
    <strong>{{ value }}</strong>
    <small v-if="note">{{ note }}</small>
  </article>
</template>

<style scoped>
.wf-metric{min-width:0;border:1px solid #dce4eb;border-radius:12px;background:white;padding:20px}
.wf-metric p{margin:0;color:#64748b;font-size:13px}
.wf-metric strong{display:block;color:#152c3c;font-size:28px;line-height:1.35;margin:8px 0 4px;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.wf-metric small{font-size:12px;color:#526477}
</style>

<script setup lang="ts">
defineProps<{ label: string; tone?: string }>()
</script>

<template>
  <span class="wf-status" :data-tone="tone">
    <span class="wf-dot" aria-hidden="true"></span>{{ label }}
  </span>
</template>

<style scoped>
.wf-status{display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border-radius:30px;font-size:12px;line-height:1.4;background:#eef1f5;color:#475569;white-space:nowrap}
.wf-dot{width:6px;height:6px;background:currentColor;border-radius:50%}
.wf-status[data-tone="success"]{color:#166534;background:#dcfce7}
.wf-status[data-tone="warning"]{color:#92400e;background:#fef3c7}
.wf-status[data-tone="info"]{color:#1e40af;background:#dbeafe}
.wf-status[data-tone="danger"]{color:#991b1b;background:#fee2e2}
</style>

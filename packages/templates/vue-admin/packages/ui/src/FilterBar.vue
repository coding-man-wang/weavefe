<script setup lang="ts">
defineProps<{ query: string; selected: string; options: string[]; placeholder?: string }>()
const emit = defineEmits<{
  'update:query': [value: string]
  'update:selected': [value: string]
  reset: []
}>()
function reset() {
  emit('update:query', '')
  emit('update:selected', '')
  emit('reset')
}
</script>

<template>
  <div class="wf-filter">
    <label class="wf-field wf-grow">
      <span>搜索</span>
      <input :value="query" :placeholder="placeholder || '输入关键词'" @input="emit('update:query', ($event.target as HTMLInputElement).value)" />
    </label>
    <label class="wf-field">
      <span>筛选</span>
      <select :value="selected" @change="emit('update:selected', ($event.target as HTMLSelectElement).value)">
        <option value="">全部</option>
        <option v-for="option in options" :key="option" :value="option">{{ option }}</option>
      </select>
    </label>
    <button type="button" class="wf-reset" @click="reset">重置</button>
  </div>
</template>

<style scoped>
.wf-filter{display:flex;align-items:end;gap:12px;flex-wrap:wrap;width:100%;font-size:14px}
.wf-field{display:grid;gap:6px;min-width:130px;color:#475569}
.wf-grow{flex:1;min-width:180px}
.wf-field span{font-size:12px;font-weight:600}
.wf-field input,.wf-field select,.wf-reset{border:1px solid #cbd5e1;border-radius:8px;background:white;color:#1e293b;font:inherit;height:40px;padding:0 12px;min-width:0;width:100%;box-sizing:border-box}
.wf-reset{width:auto;cursor:pointer}
.wf-reset:hover{background:#f1f5f9}
.wf-field input:focus-visible,.wf-field select:focus-visible,.wf-reset:focus-visible{outline:2px solid #0f766e;outline-offset:2px}
</style>

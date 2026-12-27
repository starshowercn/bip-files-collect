<script setup lang="ts">
import { computed } from 'vue'
import type { Dictionaries } from '../api/types'
import { groupDepartments } from '../utils/departments'

const props = defineProps<{ modelValue?: string; dicts: Dictionaries | null; placeholder?: string }>()
const emit = defineEmits<{
  (e: 'update:modelValue', v: string): void
  (e: 'change', v: string): void
}>()
const groups = computed(() => groupDepartments(props.dicts?.departments))
function onChange (e: Event) {
  const v = (e.target as HTMLSelectElement).value
  emit('update:modelValue', v)
  emit('change', v)
}
</script>

<template>
  <select class="select" :value="modelValue || ''" @change="onChange">
    <option value="">{{ placeholder || '全部部门' }}</option>
    <optgroup v-for="g in groups" :key="g.code" :label="g.name">
      <option v-if="g.code !== '__orphan__'" :value="g.code">
        {{ g.children.length ? g.name + '（本级）' : g.name }}
      </option>
      <option v-for="c in g.children" :key="c.code" :value="c.code">└ {{ c.name }}</option>
    </optgroup>
  </select>
</template>

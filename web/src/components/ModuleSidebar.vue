<script setup lang="ts">
import type { Dictionaries, FileFilters } from '../api/types'

defineProps<{ dicts: Dictionaries | null; filters: FileFilters; totalFiles: number }>()
const emit = defineEmits<{
  (e: 'pick', patch: Partial<FileFilters>): void
}>()
</script>

<template>
  <aside class="sidebar">
    <div class="side-title">初始化模块</div>
    <button class="side-item" :class="{ active: !filters.moduleCode }" @click="emit('pick', { moduleCode: '', page: 1 })">
      <span class="dot"></span>全部模块 <span class="count">{{ totalFiles }}</span>
    </button>
    <button v-for="d in dicts?.modules.filter(x => x.enabled) || []" :key="d.code" class="side-item"
      :class="{ active: filters.moduleCode === d.code }" @click="emit('pick', { moduleCode: d.code, page: 1 })">
      <span class="dot"></span>{{ d.name }}
      <span class="count">{{ dicts?.counts.module[d.code] || 0 }}</span>
    </button>

    <div class="side-divider"></div>
    <div class="side-title">初始化阶段</div>
    <button class="side-item" :class="{ active: !filters.phaseCode }" @click="emit('pick', { phaseCode: '', page: 1 })">
      <span class="dot"></span>全部阶段
    </button>
    <button v-for="d in dicts?.phases.filter(x => x.enabled) || []" :key="d.code" class="side-item"
      :class="{ active: filters.phaseCode === d.code }" @click="emit('pick', { phaseCode: d.code, page: 1 })">
      <span class="dot"></span>{{ d.name }}
      <span class="count">{{ dicts?.counts.phase[d.code] || 0 }}</span>
    </button>

    <div class="side-divider"></div>
    <div class="side-hint">同名判定范围：模块 + 阶段 + 数据提供部门 + 文件名。命中即生成新版本，历史版本保留。</div>
  </aside>
</template>

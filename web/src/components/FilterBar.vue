<script setup lang="ts">
import { reactive, ref, watch } from 'vue'
import type { Dictionaries, FileFilters } from '../api/types'
import DepartmentSelect from './DepartmentSelect.vue'

const props = defineProps<{ filters: FileFilters; dicts: Dictionaries | null; loading: boolean }>()
const emit = defineEmits<{
  (e: 'change', patch: Partial<FileFilters>): void
  (e: 'reset'): void
  (e: 'upload'): void
}>()

const draft = reactive({ ...props.filters })
watch(() => props.filters, (v) => Object.assign(draft, v), { deep: true })

const keyword = ref(props.filters.keyword || '')
let timer: ReturnType<typeof setTimeout> | undefined
function onKeyword () {
  clearTimeout(timer)
  timer = setTimeout(() => emit('change', { keyword: keyword.value.trim(), page: 1 }), 320)
}
function patch (key: keyof FileFilters, value: string) {
  emit('change', { [key]: value, page: 1 })
}
function reset () {
  keyword.value = ''
  emit('reset')
}
const active = (list?: { code: string; name: string; enabled: boolean }[]) => list?.filter(d => d.enabled) || []
</script>

<template>
  <div class="card filters">
    <div class="field">
      <label>关键词</label>
      <div class="search">
        <input class="input" v-model="keyword" @input="onKeyword" placeholder="文件名 / 描述 / 更新说明 / 上传人" />
      </div>
    </div>
    <div class="field">
      <label>初始化阶段</label>
      <select class="select" :value="draft.phaseCode || ''" @change="patch('phaseCode', ($event.target as HTMLSelectElement).value)">
        <option value="">全部阶段</option>
        <option v-for="d in active(dicts?.phases)" :key="d.code" :value="d.code">{{ d.name }}</option>
      </select>
    </div>
    <div class="field">
      <label>数据提供部门</label>
      <DepartmentSelect :model-value="draft.departmentCode || ''" :dicts="dicts"
        placeholder="全部部门（含下级）" @change="patch('departmentCode', $event)" />
    </div>
    <div class="field">
      <label>审核状态</label>
      <select class="select" :value="draft.reviewStatus || ''" @change="patch('reviewStatus', ($event.target as HTMLSelectElement).value)">
        <option value="">全部状态</option>
        <option value="pending">待审核</option>
        <option value="approved">审核通过</option>
        <option value="rejected">审核不通过</option>
      </select>
    </div>
    <div class="field">
      <label>上传人</label>
      <input class="input" style="width:110px" :value="draft.uploadedBy || ''" placeholder="按上传人"
        @change="patch('uploadedBy', ($event.target as HTMLInputElement).value.trim())" />
    </div>
    <div class="field">
      <label>更新起始</label>
      <input class="input date-input" type="date" :value="draft.updatedFrom || ''" @change="patch('updatedFrom', ($event.target as HTMLInputElement).value)" />
    </div>
    <div class="field">
      <label>更新截止</label>
      <input class="input date-input" type="date" :value="draft.updatedTo || ''" @change="patch('updatedTo', ($event.target as HTMLInputElement).value)" />
    </div>
    <div class="field">
      <label>&nbsp;</label>
      <button class="btn" @click="reset">重置</button>
    </div>
    <div class="field" style="margin-left:auto">
      <label>&nbsp;</label>
      <button class="btn primary" :disabled="loading" @click="emit('upload')">＋ 上传资料</button>
    </div>
  </div>
</template>

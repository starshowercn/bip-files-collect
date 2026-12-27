<script setup lang="ts">
import { reactive, ref } from 'vue'
import { api } from '../api/files'
import type { Dictionaries, FileItem } from '../api/types'
import DepartmentSelect from './DepartmentSelect.vue'

const props = defineProps<{ file: FileItem; dicts: Dictionaries | null }>()
const emit = defineEmits<{
  (e: 'close'): void
  (e: 'saved'): void
  (e: 'error', err: unknown): void
}>()
const form = reactive({
  description: props.file.description,
  moduleCode: props.file.moduleCode,
  phaseCode: props.file.phaseCode,
  departmentCode: props.file.departmentCode
})
const busy = ref(false)
const active = (list?: { code: string; name: string; enabled: boolean }[]) => list?.filter(d => d.enabled) || []

async function save () {
  busy.value = true
  try {
    await api.patchFile(props.file.id, { ...form })
    emit('saved')
  } catch (err) {
    emit('error', err)
  } finally { busy.value = false }
}
</script>

<template>
  <div class="overlay" @click.self="emit('close')">
    <div class="modal">
      <div class="modal-head"><h2>编辑文件元数据</h2><button class="x" @click="emit('close')">×</button></div>
      <div class="modal-body">
        <div class="notice info">档案：<strong>{{ file.name }}</strong>（v{{ file.currentVersion }}）。修改模块 / 阶段 / 部门会重新校验同名域，冲突时不允许保存。</div>
        <div class="form-row">
          <label>文件描述</label>
          <textarea class="input" rows="4" v-model="form.description" placeholder="简要说明资料内容与用途"></textarea>
        </div>
        <div class="form-grid">
          <div class="form-row">
            <label>初始化模块</label>
            <select class="select" v-model="form.moduleCode">
              <option v-for="d in active(dicts?.modules)" :key="d.code" :value="d.code">{{ d.name }}</option>
            </select>
          </div>
          <div class="form-row">
            <label>初始化阶段</label>
            <select class="select" v-model="form.phaseCode">
              <option v-for="d in active(dicts?.phases)" :key="d.code" :value="d.code">{{ d.name }}</option>
            </select>
          </div>
          <div class="form-row span2">
            <label>数据提供部门</label>
            <DepartmentSelect v-model="form.departmentCode" :dicts="dicts" placeholder="请选择" />
          </div>
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn" @click="emit('close')">取消</button>
        <button class="btn primary" :disabled="busy" @click="save">{{ busy ? '保存中…' : '保存' }}</button>
      </div>
    </div>
  </div>
</template>

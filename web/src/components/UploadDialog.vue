<script setup lang="ts">
import { reactive, ref, computed, onMounted } from 'vue'
import { api } from '../api/files'
import type { Dictionaries, FileItem, UploadResult } from '../api/types'
import DepartmentSelect from './DepartmentSelect.vue'

const props = defineProps<{ dicts: Dictionaries | null; appendTarget?: FileItem | null }>()
const emit = defineEmits<{
  (e: 'close'): void
  (e: 'submitted', r: UploadResult): void
  (e: 'error', err: unknown): void
}>()

const form = reactive({
  moduleCode: '', phaseCode: '', departmentCode: '', description: '', updateNote: ''
})
const picked = ref<File | null>(null)
const over = ref(false)
const busy = ref(false)
const fileInput = ref<HTMLInputElement | null>(null)
const isAppend = computed(() => !!props.appendTarget)
const active = (list?: { code: string; name: string; enabled: boolean }[]) => list?.filter(d => d.enabled) || []

onMounted(() => {
  if (props.appendTarget) {
    form.moduleCode = props.appendTarget.moduleCode
    form.phaseCode = props.appendTarget.phaseCode
    form.departmentCode = props.appendTarget.departmentCode
  }
})

function onDrop (e: DragEvent) {
  over.value = false
  const f = e.dataTransfer?.files?.[0]
  if (f) picked.value = f
}
function onPick (e: Event) {
  const f = (e.target as HTMLInputElement).files?.[0]
  if (f) picked.value = f
}
async function submit () {
  if (!picked.value) return emit('error', new Error('请先选择文件'))
  if (!isAppend.value && (!form.moduleCode || !form.phaseCode || !form.departmentCode)) {
    return emit('error', new Error('请选择初始化模块、阶段与数据提供部门'))
  }
  const fd = new FormData()
  fd.append('file', picked.value)
  if (!isAppend.value) {
    fd.append('moduleCode', form.moduleCode)
    fd.append('phaseCode', form.phaseCode)
    fd.append('departmentCode', form.departmentCode)
    fd.append('description', form.description)
  }
  fd.append('updateNote', form.updateNote)
  busy.value = true
  try {
    const r = isAppend.value
      ? await api.appendVersion(props.appendTarget!.id, fd)
      : await api.upload(fd)
    emit('submitted', r)
  } catch (err) {
    emit('error', err)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="overlay" @click.self="emit('close')">
    <div class="modal">
      <div class="modal-head">
        <h2>{{ isAppend ? '上传新版本' : '上传初始化资料' }}</h2>
        <button class="x" @click="emit('close')">×</button>
      </div>
      <div class="modal-body">
        <div v-if="isAppend" class="notice info">
          档案：<strong>{{ appendTarget?.name }}</strong>，当前 v{{ appendTarget?.currentVersion }}。
          上传后将自动生成 <strong>v{{ (appendTarget?.currentVersion || 0) + 1 }}</strong>，历史版本完整保留。
        </div>
        <div class="drop" :class="{ over }" @click="fileInput?.click()"
          @dragover.prevent="over = true" @dragleave.prevent="over = false" @drop.prevent="onDrop"
          v-if="!picked">
          <div class="big">{{ isAppend ? '选择新版本文件' : '点击选择或拖拽文件到此处' }}</div>
          <div class="small">单个文件，最大 50MB；同名文件按「模块 + 阶段 + 部门 + 文件名」自动判定版本</div>
        </div>
        <div v-else class="picked">
          <span class="ext xls">FILE</span>
          <div class="grow"><div style="font-weight:500">{{ picked.name }}</div><div class="muted" style="font-size:11px">{{ (picked.size / 1024).toFixed(1) }} KB</div></div>
          <button class="btn sm" @click="picked = null">更换</button>
        </div>
        <input ref="fileInput" type="file" hidden @change="onPick" /> 

        <div class="form-grid" style="margin-top:18px" v-if="!isAppend">
          <div class="form-row">
            <label>初始化模块 <span class="req">*</span></label>
            <select class="select" v-model="form.moduleCode">
              <option value="">请选择</option>
              <option v-for="d in active(dicts?.modules)" :key="d.code" :value="d.code">{{ d.name }}</option>
            </select>
          </div>
          <div class="form-row">
            <label>初始化阶段 <span class="req">*</span></label>
            <select class="select" v-model="form.phaseCode">
              <option value="">请选择</option>
              <option v-for="d in active(dicts?.phases)" :key="d.code" :value="d.code">{{ d.name }}</option>
            </select>
          </div>
          <div class="form-row">
            <label>数据提供部门 <span class="req">*</span></label>
            <DepartmentSelect v-model="form.departmentCode" :dicts="dicts" placeholder="请选择" />
            <span class="hint">部门分两级：一级部门可直接挂资料，也可选择其下的二级部门</span>
          </div>
          <div class="form-row">
            <label>文件描述</label>
            <input class="input" v-model="form.description" placeholder="简要说明资料内容与用途" />
          </div>
        </div>
        <div class="form-row" style="margin-top:14px;margin-bottom:0">
          <label>{{ isAppend ? '本次更新说明' : '首版更新说明' }}</label>
          <textarea class="input" rows="3" v-model="form.updateNote" placeholder="例如：按蓝图评审意见补充字段、修正税号格式"></textarea>
          <span class="hint">将记录到版本历史，包含上传人、部门与上传时间。</span>
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn" @click="emit('close')">取消</button>
        <button class="btn primary" :disabled="busy" @click="submit">{{ busy ? '上传中…' : (isAppend ? '生成新版本' : '确认上传') }}</button>
      </div>
    </div>
  </div>
</template>

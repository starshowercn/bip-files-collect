<script setup lang="ts">
import { computed, ref } from 'vue'
import { api } from '../api/files'
import type { FileItem, PurgeResult } from '../api/types'
import { formatSize, formatTime } from '../utils/format'

const props = defineProps<{ file: FileItem }>()
const emit = defineEmits<{
  (e: 'close'): void
  (e: 'done', r: PurgeResult): void
  (e: 'error', err: unknown): void
}>()

const typed = ref('')
const agreed = ref(false)
const busy = ref(false)
const matched = computed(() => typed.value.trim() === props.file.name)
const canSubmit = computed(() => matched.value && agreed.value && !busy.value)

async function submit () {
  if (!canSubmit.value) return
  busy.value = true
  try {
    emit('done', await api.purgeFile(props.file.id))
  } catch (e) {
    emit('error', e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="overlay" @click.self="emit('close')">
    <div class="modal">
      <div class="modal-head">
        <h2>彻底删除归档文件</h2>
        <button class="x" @click="emit('close')">×</button>
      </div>
      <div class="modal-body">
        <div class="notice danger">
          <strong>此操作非常危险，可能导致不可逆的数据丢失！</strong><br />
          将删除该档案的全部版本记录与磁盘文件，归档箱内不再可见。磁盘文件会先移入服务器回收站保留宽限期，
          如需找回请联系管理员依据删除记录恢复。
        </div>
        <dl class="meta-grid" style="margin-bottom:16px">
          <dt>文件名</dt><dd style="word-break:break-all">{{ file.name }}</dd>
          <dt>模块 / 阶段</dt><dd>{{ file.moduleName }} / {{ file.phaseName }}</dd>
          <dt>数据提供部门</dt><dd>{{ file.departmentName }}</dd>
          <dt>版本 / 大小</dt><dd>v{{ file.currentVersion }}（{{ file.versionCount || 1 }} 个版本） · {{ formatSize(file.sizeBytes) }}</dd>
          <dt>归档人 / 时间</dt><dd>{{ file.updatedBy || '—' }} · {{ formatTime(file.updatedAt) }}</dd>
        </dl>
        <div class="form-row">
          <label>请输入完整文件名以确认删除</label>
          <input class="input" v-model="typed" :placeholder="file.name" autocomplete="off" spellcheck="false" />
          <div class="hint" :style="{ color: typed && !matched ? 'var(--danger)' : '' }">
            {{ typed ? (matched ? '文件名一致' : '与文件名不一致，请完整复制输入') : '需与上方文件名完全一致（含扩展名）' }}
          </div>
        </div>
        <label class="check-row">
          <input type="checkbox" v-model="agreed" />
          我已核对该文件确属无效 / 重复资料，并确认执行彻底删除
        </label>
      </div>
      <div class="modal-foot">
        <button class="btn" @click="emit('close')">取消</button>
        <button class="btn danger" :disabled="!canSubmit" @click="submit">
          {{ busy ? '正在删除…' : '确认彻底删除' }}
        </button>
      </div>
    </div>
  </div>
</template>

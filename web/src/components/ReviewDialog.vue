<script setup lang="ts">
import { computed, ref } from 'vue'
import { api } from '../api/files'
import type { FileItem, ReviewResult } from '../api/types'
import { reviewMeta } from '../utils/review'
import { formatSize, formatTime } from '../utils/format'

const props = defineProps<{ file: FileItem }>()
const emit = defineEmits<{
  (e: 'close'): void
  (e: 'done', r: ReviewResult): void
  (e: 'download', f: FileItem): void
  (e: 'history', f: FileItem): void
  (e: 'error', err: unknown): void
}>()

type Result = 'approved' | 'rejected' | 'pending'
const options: { value: Result; label: string; desc: string; cls: string }[] = [
  { value: 'approved', label: '审核通过', desc: '线下数据核对无误，确认该版本可用', cls: 'ok' },
  { value: 'rejected', label: '审核不通过', desc: '需说明不通过原因与修改要求', cls: 'bad' },
  { value: 'pending', label: '重置为待审核', desc: '撤回结论，等待重新线下审核', cls: 'wait' }
]

const result = ref<Result>('approved')
const reason = ref('')
const requirement = ref('')
const busy = ref(false)
const error = ref('')

const meta = computed(() => reviewMeta(props.file.reviewStatus))
const canSubmit = computed(() => {
  if (busy.value) return false
  if (result.value !== 'rejected') return true
  return !!reason.value.trim() && !!requirement.value.trim()
})
const labelOf = computed(() => options.find(o => o.value === result.value)?.label || '')

function choose (v: Result) { result.value = v; error.value = '' }

async function submit () {
  if (!canSubmit.value) return
  busy.value = true
  error.value = ''
  try {
    emit('done', await api.reviewFile(props.file.id, {
      result: result.value,
      reason: result.value === 'rejected' ? reason.value.trim() : '',
      requirement: result.value === 'rejected' ? requirement.value.trim() : ''
    }))
  } catch (e) {
    error.value = e instanceof Error ? e.message : '提交审核结论失败'
    emit('error', e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="overlay" @click.self="emit('close')">
    <div class="modal" style="width:600px">
      <div class="modal-head">
        <h2>文件审核 · 登记线下审核结论</h2>
        <button class="x" @click="emit('close')">×</button>
      </div>
      <div class="modal-body">
        <div class="notice info" style="margin-top:0">
          流程：先「下载当前版本」线下审核 → 按项目组数据审核确认结果，在线选择结论并提交。
          审核不通过必须写明<strong>不通过原因</strong>与<strong>修改要求说明</strong>，数据提供部门可在审核记录中查看；
          追加新版本后会自动回到「待审核」，需重新审核。
        </div>
        <dl class="meta-grid">
          <dt>文件名</dt><dd style="word-break:break-all">{{ file.name }}</dd>
          <dt>模块 / 阶段</dt><dd>{{ file.moduleName }} / {{ file.phaseName }}</dd>
          <dt>数据提供部门</dt><dd>{{ file.departmentName }}</dd>
          <dt>当前版本</dt><dd>v{{ file.currentVersion }} · {{ formatSize(file.sizeBytes) }} · 上传人 {{ file.uploadedBy || file.createdBy }}</dd>
          <dt>当前审核状态</dt>
          <dd><span class="rv-tag" :class="meta.cls">{{ meta.label }}</span>
            <span v-if="file.reviewedBy" class="muted" style="font-size:11px;margin-left:8px">
              {{ file.reviewedBy }} · {{ formatTime(file.reviewedAt) }} · 针对 v{{ file.reviewedVersion }}
            </span>
          </dd>
        </dl>

        <div v-if="file.reviewStatus === 'rejected' && (file.reviewReason || file.reviewRequirement)" class="notice" style="margin-top:0">
          <strong>上一次审核意见</strong><br />
          不通过原因：{{ file.reviewReason || '—' }}<br />
          修改要求：{{ file.reviewRequirement || '—' }}
        </div>

        <div class="review-download">
          <div>
            <strong style="font-size:13px">第一步 · 下载线下审核</strong>
            <div class="muted" style="font-size:11px">下载当前最新版本 v{{ file.currentVersion }}，按项目组口径核对数据</div>
          </div>
          <button class="btn sm primary" style="margin-left:auto" @click="emit('download', file)">↓ 下载当前版本</button>
          <button class="btn sm" @click="emit('history', file)">审核记录</button>
        </div>

        <div style="font-size:12px;font-weight:600;margin:16px 0 8px">第二步 · 选择审核结论 <span class="req" style="color:var(--danger)">*</span></div>
        <div class="review-options">
          <button v-for="o in options" :key="o.value" class="review-opt" :class="[o.cls, { active: result === o.value }]"
            @click="choose(o.value)">
            <span class="rv-tag" :class="o.value === 'approved' ? 'rv-approved' : o.value === 'rejected' ? 'rv-rejected' : 'rv-pending'">
              {{ o.label }}
            </span>
            <span class="muted" style="font-size:11px;display:block;margin-top:5px">{{ o.desc }}</span>
          </button>
        </div>

        <template v-if="result === 'rejected'">
          <div class="form-row" style="margin-top:14px">
            <label>不通过原因 <span class="req">*</span></label>
            <textarea class="input" v-model="reason" rows="3" maxlength="1000"
              placeholder="请具体说明线下审核发现的问题，例如：缺少必填字段、编码与字典不一致、期初余额与总账不符等" />
            <div class="hint">必填 · {{ reason.length }} / 1000 字</div>
          </div>
          <div class="form-row" style="margin-bottom:0">
            <label>修改要求说明 <span class="req">*</span></label>
            <textarea class="input" v-model="requirement" rows="3" maxlength="1000"
              placeholder="请写明数据提供部门应如何修改、修改范围与重新提交要求，便于对方按意见整改后上传新版本" />
            <div class="hint">必填 · {{ requirement.length }} / 1000 字</div>
          </div>
        </template>
        <div v-else class="hint" style="margin-top:12px">
          将把该档案 v{{ file.currentVersion }} 标记为「{{ labelOf }}」，并写入审核记录。
        </div>
        <div v-if="error" class="hint" style="color:var(--danger);margin-top:8px">{{ error }}</div>
      </div>
      <div class="modal-foot">
        <button class="btn" @click="emit('close')">取消</button>
        <button class="btn primary" :disabled="!canSubmit" @click="submit">
          {{ busy ? '正在提交…' : '提交审核结论' }}
        </button>
      </div>
    </div>
  </div>
</template>

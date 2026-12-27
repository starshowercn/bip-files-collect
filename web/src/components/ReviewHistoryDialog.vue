<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { api } from '../api/files'
import type { FileItem, ReviewHistory, ReviewLog } from '../api/types'
import { REVIEW_ACTION_LABEL, reviewMeta } from '../utils/review'
import { formatTime } from '../utils/format'

const props = defineProps<{ file: FileItem }>()
const emit = defineEmits<{
  (e: 'close'): void
  (e: 'error', err: unknown): void
}>()

const data = ref<ReviewHistory | null>(null)
const loading = ref(true)
const clsOf = (s?: string) => reviewMeta(s).cls
const labelOf = (s?: string) => reviewMeta(s).label
const actionOf = (l: ReviewLog) => REVIEW_ACTION_LABEL[l.action] || l.action

onMounted(async () => {
  try { data.value = await api.reviewHistory(props.file.id) } catch (e) { emit('error', e) } finally { loading.value = false }
})
</script>

<template>
  <div class="overlay" @click.self="emit('close')">
    <div class="modal" style="width:600px">
      <div class="modal-head">
        <h2>审核记录 · {{ file.name }}</h2>
        <button class="x" @click="emit('close')">×</button>
      </div>
      <div class="modal-body">
        <div class="review-current">
          <div><span class="muted" style="font-size:11px">当前审核状态</span>
            <div><span class="rv-tag" :class="clsOf(data?.currentStatus)">{{ labelOf(data?.currentStatus) }}</span></div>
          </div>
          <div><span class="muted" style="font-size:11px">当前版本</span><div style="font-weight:600">v{{ data?.currentVersion || file.currentVersion }}</div></div>
          <div><span class="muted" style="font-size:11px">审核记录数</span><div style="font-weight:600">{{ data?.list.length || 0 }}</div></div>
        </div>
        <div v-if="file.reviewStatus === 'rejected'" class="notice" style="line-height:1.9">
          <strong>当前不通过原因</strong>：{{ file.reviewReason || '—' }}<br />
          <strong>修改要求说明</strong>：{{ file.reviewRequirement || '—' }}<br />
          <span class="muted" style="font-size:11px">数据提供部门按上述要求整改后上传新版本，新版本会自动回到「待审核」。</span>
        </div>
        <div v-if="loading" class="empty" style="padding:28px">正在加载审核记录…</div>
        <div v-else-if="!data?.list.length" class="empty" style="padding:28px">
          <div class="icon">✓</div><div>暂无审核记录</div>
          <div style="font-size:11px;margin-top:6px">该档案当前为「待审核」，等待审核员下载线下审核</div>
        </div>
        <div v-else class="timeline" style="margin-top:4px">
          <div v-for="l in data.list" :key="l.id" class="tl-item">
            <div class="tl-head">
              <span class="rv-tag" :class="clsOf(l.toStatus)">{{ actionOf(l) }}</span>
              <span class="badge">{{ l.versionLabel }}</span>
              <span class="muted" style="font-size:11px;margin-left:auto">{{ formatTime(l.createdAt) }}</span>
            </div>
            <div class="tl-meta">
              <span>操作人：{{ l.operatedBy }}</span>
              <span v-if="l.fromStatus">原状态：{{ labelOf(l.fromStatus) }}</span>
              <span>→ {{ labelOf(l.toStatus) }}</span>
            </div>
            <div v-if="l.reason" class="tl-note"><span class="muted">不通过原因 / 说明：</span>{{ l.reason }}</div>
            <div v-if="l.requirement" class="tl-note"><span class="muted">修改要求：</span>{{ l.requirement }}</div>
          </div>
        </div>
      </div>
      <div class="modal-foot"><button class="btn" @click="emit('close')">关闭</button></div>
    </div>
  </div>
</template>

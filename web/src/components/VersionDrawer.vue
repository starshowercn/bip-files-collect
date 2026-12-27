<script setup lang="ts">
import { ref, watch, onMounted } from 'vue'
import { api } from '../api/files'
import type { FileItem, VersionItem } from '../api/types'
import { formatSize, formatTime } from '../utils/format'

const props = defineProps<{ file: FileItem }>()
const emit = defineEmits<{
  (e: 'close'): void
  (e: 'download', no: number): void
  (e: 'append'): void
  (e: 'error', err: unknown): void
}>()

const versions = ref<VersionItem[]>([])
const loading = ref(true)
async function load () {
  loading.value = true
  try { versions.value = await api.versions(props.file.id) } catch (e) { emit('error', e) } finally { loading.value = false }
}
onMounted(load)
watch(() => props.file.id, load)
</script>

<template>
  <div>
    <div class="drawer-overlay" @click="emit('close')"></div>
    <aside class="drawer">
      <div class="drawer-head">
        <div>
          <h2>版本历史 · {{ file.name }}</h2>
          <div class="muted" style="font-size:12px">共 {{ versions.length }} 个版本，当前 v{{ file.currentVersion }}</div>
        </div>
        <button class="x" @click="emit('close')">×</button>
      </div>
      <div class="drawer-body">
        <dl class="meta-grid">
          <dt>所属模块</dt><dd>{{ file.moduleName }}</dd>
          <dt>初始化阶段</dt><dd>{{ file.phaseName }}</dd>
          <dt>数据提供部门</dt><dd>{{ file.departmentName }}</dd>
          <dt>文件描述</dt><dd>{{ file.description || '—' }}</dd>
          <dt>创建人 / 时间</dt><dd>{{ file.createdBy }} · {{ formatTime(file.createdAt) }}</dd>
          <dt>最近更新</dt><dd>{{ formatTime(file.updatedAt) }}</dd>
        </dl>
        <div style="display:flex;align-items:center;margin-bottom:14px">
          <strong style="font-size:13px">版本链</strong>
          <button v-if="file.status === 'active'" class="btn sm primary" style="margin-left:auto" @click="emit('append')">＋ 上传新版本</button>
          <span v-else class="badge" style="margin-left:auto">归档档案 · 只读</span>
        </div>
        <div v-if="loading" class="empty">正在加载版本…</div>
        <div v-else class="timeline">
          <div v-for="v in versions" :key="v.id" class="tl-item" :class="{ latest: v.isLatest }">
            <div class="tl-head">
              <span class="v">{{ v.label }}</span>
              <span v-if="v.isLatest" class="badge latest">最新版本</span>
              <span class="badge">{{ formatSize(v.sizeBytes) }}</span>
              <span style="margin-left:auto"><button class="btn sm" @click="emit('download', v.versionNo)">下载此版本</button></span>
            </div>
            <div class="tl-meta">
              <span>上传人：{{ v.uploadedBy }}</span>
              <span>部门：{{ v.departmentName }}</span>
              <span>时间：{{ formatTime(v.createdAt) }}</span>
            </div>
            <div class="tl-note"><span class="muted">更新说明：</span>{{ v.updateNote || '（未填写）' }}</div>
            <div class="muted" style="font-size:10px;word-break:break-all">SHA-256: {{ v.checksum }}</div>
          </div>
          <div v-if="!versions.length" class="empty">暂无版本记录</div>
        </div>
      </div>
    </aside>
  </div>
</template>

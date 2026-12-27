<script setup lang="ts">
import { reactive, ref, onMounted, onUnmounted } from 'vue'
import { api } from './api/files'
import { downloadFile, ApiError, getUserName, setUserName, setAdminToken, clearAdminToken, setReviewerToken, clearReviewerToken } from './api/client'
import type { AdminSession, Dictionaries, FileFilters, FileItem, PurgeResult, ReviewerSession, ReviewResult, UploadResult } from './api/types'
import FilterBar from './components/FilterBar.vue'
import ModuleSidebar from './components/ModuleSidebar.vue'
import FileTable from './components/FileTable.vue'
import UploadDialog from './components/UploadDialog.vue'
import VersionDrawer from './components/VersionDrawer.vue'
import EditDescriptionDialog from './components/EditDescriptionDialog.vue'
import DictionaryManager from './components/DictionaryManager.vue'
import ArchiveView from './components/ArchiveView.vue'
import DepartmentView from './components/DepartmentView.vue'
import PurgeDialog from './components/PurgeDialog.vue'
import IdentityDialog from './components/IdentityDialog.vue'
import AdminLoginDialog from './components/AdminLoginDialog.vue'
import ReviewerLoginDialog from './components/ReviewerLoginDialog.vue'
import ReviewDialog from './components/ReviewDialog.vue'
import ReviewHistoryDialog from './components/ReviewHistoryDialog.vue'

const page = ref<'files' | 'archive' | 'dept' | 'dict'>('files')
const archiveKey = ref(0)
const deptKey = ref(0)
const userName = ref(getUserName())
const isAdmin = ref(false)
const isReviewer = ref(false)
const canReview = ref(false)
const identityOpen = ref(!userName.value)
const adminLoginOpen = ref(false)
const reviewerLoginOpen = ref(false)
const dicts = ref<Dictionaries | null>(null)
const list = ref<FileItem[]>([])
const loading = ref(false)
const pagination = reactive({ page: 1, pageSize: 20, total: 0, totalPages: 1 })
const summary = reactive({ filtered: 0, totalFiles: 0, totalVersions: 0, archived: 0, reviewPending: 0, reviewApproved: 0, reviewRejected: 0 })
const filters = reactive<FileFilters>({
  keyword: '', moduleCode: '', phaseCode: '', departmentCode: '', uploadedBy: '',
  updatedFrom: '', updatedTo: '', reviewStatus: '', sortBy: 'updatedAt', order: 'desc', page: 1, pageSize: 20
})

const uploadOpen = ref(false)
const appendTarget = ref<FileItem | null>(null)
const versionFile = ref<FileItem | null>(null)
const versionKey = ref(0)
const editFile = ref<FileItem | null>(null)
const purgeFile = ref<FileItem | null>(null)
const reviewFile = ref<FileItem | null>(null)
const historyFile = ref<FileItem | null>(null)
type Toast = { id: number; type: 'success' | 'error'; title: string; detail: string; action?: { label: string; fn: () => void } }
const toasts = ref<Toast[]>([])
let tid = 0

function toast (type: 'success' | 'error', title: string, detail = '', action?: Toast['action']) {
  const id = ++tid
  toasts.value.push({ id, type, title, detail, action })
  setTimeout(() => { toasts.value = toasts.value.filter(t => t.id !== id) }, action ? 8000 : 4200)
}
function runToastAction (t: Toast) {
  toasts.value = toasts.value.filter(x => x.id !== t.id)
  t.action?.fn()
}
function onError (err: unknown) {
  if (err instanceof ApiError) toast('error', err.message, `错误码 ${err.code} · 请求ID ${err.requestId || '-'}`)
  else toast('error', err instanceof Error ? err.message : '操作失败', '')
}

/* ===== 数据变更自动刷新：轮询 /api/meta/revision，变化即刷新并弹出提示 ===== */
const autoRefresh = ref(true)
const lastRevision = ref('')
let lastReviewKey = ''
let pollTimer: ReturnType<typeof setInterval> | undefined
let polling = false

async function syncRevision () {
  try { lastRevision.value = (await api.revision()).revision } catch { /* 轮询类请求静默 */ }
}
async function syncReviewKey () {
  try { lastReviewKey = JSON.stringify(await api.reviewSummary()) } catch { /* 轮询类请求静默 */ }
}
async function checkRevision (notify = true) {
  if (polling || !userName.value || !autoRefresh.value || document.hidden) return
  polling = true
  try {
    const cur = (await api.revision()).revision
    if (!lastRevision.value) { lastRevision.value = cur; return }
    if (cur === lastRevision.value) return
    const before = summary.totalFiles
    lastRevision.value = cur
    let reviewChanged = false
    let rs = { pending: 0, approved: 0, rejected: 0 }
    try {
      rs = await api.reviewSummary()
      const key = JSON.stringify(rs)
      reviewChanged = key !== lastReviewKey && !!lastReviewKey
      lastReviewKey = key
    } catch { /* 统计失败不影响刷新 */ }
    await Promise.all([loadDicts(), loadFiles()])
    archiveKey.value++
    deptKey.value++
    if (notify) {
      const delta = summary.totalFiles - before
      if (delta > 0) toast('success', `发现 ${delta} 份新上传资料`, '页面已自动刷新，无需手动操作')
      else if (reviewChanged) toast('success', '审核状态有更新',
        `待审核 ${rs.pending} · 通过 ${rs.approved} · 不通过 ${rs.rejected}，页面已自动刷新`)
      else toast('success', '数据已更新', '其他成员提交了变更，页面已自动刷新')
    }
  } catch { /* 网络抖动不打扰用户 */ } finally { polling = false }
}
function toggleAuto () {
  autoRefresh.value = !autoRefresh.value
  if (autoRefresh.value) { syncRevision(); syncReviewKey(); checkRevision(false) }
  toast('success', autoRefresh.value ? '自动刷新已开启' : '自动刷新已暂停',
    autoRefresh.value ? '每 10 秒检测一次新资料' : '可点击右上角手动刷新数据')
}
function onVisible () { if (!document.hidden) checkRevision() }
function onDictChanged () { syncRevision(); loadDicts(); deptKey.value++ }

async function loadDicts () {
  try { dicts.value = await api.dictionaries() } catch (e) { onError(e) }
}
async function loadFiles () {
  loading.value = true
  try {
    const d = await api.files(filters)
    list.value = d.list
    Object.assign(pagination, d.pagination)
    Object.assign(summary, d.summary)
  } catch (e) { onError(e) } finally { loading.value = false }
}
function applyFilter (patch: Partial<FileFilters>) {
  Object.assign(filters, patch)
  loadFiles()
}
function resetFilters () {
  Object.assign(filters, {
    keyword: '', moduleCode: '', phaseCode: '', departmentCode: '', uploadedBy: '',
    updatedFrom: '', updatedTo: '', reviewStatus: '', page: 1
  })
  loadFiles()
}
function sort (key: string) {
  if (filters.sortBy === key) filters.order = filters.order === 'desc' ? 'asc' : 'desc'
  else { filters.sortBy = key; filters.order = 'asc' }
  filters.page = 1
  loadFiles()
}
function goto (p: number) {
  filters.page = Math.min(Math.max(1, p), pagination.totalPages)
  loadFiles()
}

async function doDownload (url: string) {
  try { const name = await downloadFile(url); toast('success', '下载已开始', name) } catch (e) { onError(e) }
}
function download (f: FileItem) { doDownload(api.downloadLatest(f.id)) }
function downloadVersion (no: number) {
  if (versionFile.value) doDownload(api.downloadVersion(versionFile.value.id, no))
}
async function archive (f: FileItem) {
  if (!isAdmin.value) return toast('error', '需要管理员权限', '请先登录管理员后再归档')
  if (!window.confirm(`确认归档「${f.name}」？\n\n归档后不再出现在资料台账，但文件与所有历史版本仍完整保留，可随时在【归档箱】恢复。`)) return
  try {
    await api.archiveFile(f.id)
    toast('success', '已归档，可在归档箱恢复', `${f.name} · 历史版本保留`, { label: '撤销', fn: () => restore(f) })
    if (versionFile.value?.id === f.id) versionFile.value = null
    await Promise.all([loadDicts(), loadFiles()])
    syncRevision()
    archiveKey.value++
    deptKey.value++
  } catch (e) { onError(e) }
}
async function restore (f: FileItem) {
  if (!isAdmin.value) return toast('error', '需要管理员权限', '请先登录管理员后再恢复')
  try {
    await api.restoreFile(f.id)
    toast('success', '档案已恢复到资料台账', f.name)
    await Promise.all([loadDicts(), loadFiles()])
    syncRevision()
    archiveKey.value++
    deptKey.value++
  } catch (e) { onError(e) }
}
function onPurged (r: PurgeResult) {
  purgeFile.value = null
  toast('success', '已彻底删除归档文件',
    `${r.name} · ${r.versionCount} 个版本 · 磁盘文件已移入服务器回收站${r.storageWarning ? '（' + r.storageWarning + '）' : ''}`)
  Promise.all([loadDicts(), loadFiles()])
  syncRevision()
  archiveKey.value++
  deptKey.value++
  if (versionFile.value?.id === r.id) versionFile.value = null
}
function onUploaded (r: UploadResult) {
  uploadOpen.value = false
  appendTarget.value = null
  toast('success', r.isNewFile ? '上传成功，已创建 v1' : `上传成功，已生成 ${r.version.label}`,
    `${r.file.name} · ${r.file.moduleName} / ${r.file.phaseName}`)
  Promise.all([loadDicts(), loadFiles()])
  syncRevision()
  deptKey.value++
  if (versionFile.value && versionFile.value.id === r.file.id) {
    versionKey.value++   // 强制重挂载抽屉，重新拉取版本链
  }
}
function openAppend () {
  if (!versionFile.value) return
  appendTarget.value = versionFile.value
  uploadOpen.value = true
}
function onSaved () {
  editFile.value = null
  toast('success', '元数据已更新')
  Promise.all([loadDicts(), loadFiles()])
  syncRevision()
  deptKey.value++
}
function onReviewed (r: ReviewResult) {
  reviewFile.value = null
  const label = { approved: '审核通过', rejected: '审核不通过', pending: '已重置为待审核' }[r.review.status]
  toast('success', `${label} · 结论已登记`,
    r.review.status === 'rejected'
      ? `${r.file.name} · 不通过原因与修改要求已写入审核记录，数据提供部门可查看`
      : `${r.file.name} · v${r.review.reviewedVersion} · 审核记录共 ${r.historyCount} 条`)
  Promise.all([loadDicts(), loadFiles()])
  syncRevision()
  syncReviewKey()
  archiveKey.value++
  deptKey.value++
}
async function loadMe () {
  try {
    const me = await api.authMe()
    isAdmin.value = me.isAdmin
    isReviewer.value = me.isReviewer
    canReview.value = me.permissions.review
    if (!me.isAdmin) clearAdminToken()
    if (!me.isReviewer) clearReviewerToken()
  } catch (e) {
    isAdmin.value = false; isReviewer.value = false; canReview.value = false
    clearAdminToken(); clearReviewerToken(); onError(e)
  }
}
function confirmIdentity (name: string) {
  if (userName.value !== name) {
    clearAdminToken(); clearReviewerToken()
    isAdmin.value = false; isReviewer.value = false; canReview.value = false
  }
  setUserName(name)
  userName.value = name
  identityOpen.value = false
  Promise.all([loadMe(), loadDicts(), loadFiles(), syncRevision(), syncReviewKey()])
  archiveKey.value++
  deptKey.value++
}
function onAdminLogin (s: AdminSession) {
  setAdminToken(s.token, s.expiresAt)
  isAdmin.value = true
  adminLoginOpen.value = false
  toast('success', '管理员登录成功', `${s.user} · 有效期至 ${new Date(s.expiresAt).toLocaleString('zh-CN')}`)
  loadDicts()
  archiveKey.value++
  deptKey.value++
}
function onReviewerLogin (s: ReviewerSession) {
  setReviewerToken(s.token, s.expiresAt)
  isReviewer.value = true
  canReview.value = true
  reviewerLoginOpen.value = false
  toast('success', '审核员登录成功', `${s.user} · 有效期至 ${new Date(s.expiresAt).toLocaleString('zh-CN')}`)
  loadDicts()
  archiveKey.value++
  deptKey.value++
}
async function logoutAdmin () {
  try { await api.adminLogout() } catch { /* 令牌无状态，本地清理即可 */ }
  clearAdminToken()
  await loadMe()
  if (page.value === 'dict') page.value = 'files'
  archiveKey.value++
  deptKey.value++
  toast('success', '已退出管理员模式', isReviewer.value ? '当前为审核员：可下载线下审核并登记结论' : '当前为普通人员：可查看与上传资料')
}
async function logoutReviewer () {
  try { await api.reviewerLogout() } catch { /* 令牌无状态，本地清理即可 */ }
  clearReviewerToken()
  await loadMe()
  archiveKey.value++
  deptKey.value++
  toast('success', '已退出审核员模式', '当前为普通人员：可查看与上传资料')
}
function showPending () {
  page.value = 'files'
  applyFilter({ reviewStatus: 'pending', page: 1 })
}

onMounted(() => {
  if (userName.value) Promise.all([loadMe(), loadDicts(), loadFiles(), syncRevision(), syncReviewKey()])
  pollTimer = setInterval(() => checkRevision(), 10000)
  document.addEventListener('visibilitychange', onVisible)
})
onUnmounted(() => {
  if (pollTimer) clearInterval(pollTimer)
  document.removeEventListener('visibilitychange', onVisible)
})
</script>

<template>
  <div class="app-shell">
    <header class="topbar">
      <div class="brand">
        <span class="brand-mark">BIP</span>
        <span>初始化资料收集平台</span>
        <span class="brand-sub">用友 BIP 项目交付 · 资料与版本管理</span>
      </div>
      <nav class="nav">
        <button :class="{ active: page === 'files' }" @click="page = 'files'">资料管理</button>
        <button :class="{ active: page === 'dept' }" @click="page = 'dept'; deptKey++">部门资料</button>
        <button :class="{ active: page === 'archive' }" @click="page = 'archive'; archiveKey++">
          归档箱 <span v-if="summary.archived" class="badge" style="margin-left:2px">{{ summary.archived }}</span>
        </button>
        <button v-if="canReview" :class="{ active: filters.reviewStatus === 'pending' && page === 'files' }" @click="showPending">
          审核待办 <span v-if="summary.reviewPending" class="badge" style="margin-left:2px">{{ summary.reviewPending }}</span>
        </button>
        <button v-if="isAdmin" :class="{ active: page === 'dict' }" @click="page = 'dict'">分类字典维护</button>
      </nav>
      <div class="user-box">
        <button class="btn sm auto-toggle" :class="{ off: !autoRefresh }" @click="toggleAuto"
          :title="autoRefresh ? '每 10 秒检测一次新资料，点击暂停' : '已暂停自动刷新，点击开启'">
          <span class="live-dot"></span>自动刷新 {{ autoRefresh ? '开' : '关' }}
        </button>
        <button class="btn sm" title="点击切换上传人" @click="identityOpen = true">上传人：{{ userName || '未填写' }}</button>
        <template v-if="!canReview">
          <button class="btn sm" @click="reviewerLoginOpen = true">审核员登录</button>
          <button class="btn sm primary" @click="adminLoginOpen = true">管理员登录</button>
        </template>
        <template v-else-if="isAdmin">
          <span class="switch">管理员</span>
          <button class="btn sm" @click="logoutAdmin">退出</button>
        </template>
        <template v-else>
          <span class="switch">审核员</span>
          <button class="btn sm" @click="logoutReviewer">退出</button>
        </template>
      </div>
    </header>

    <div class="layout">
      <ModuleSidebar v-if="page === 'files'" :dicts="dicts" :filters="filters" :total-files="summary.totalFiles"
        @pick="applyFilter" />
      <main class="main">
        <template v-if="page === 'files'">
          <div class="page-head">
            <div>
              <h1>初始化资料台账</h1>
              <p>按模块 / 阶段 / 数据提供部门归集，同名文件自动升版，历史版本可追溯与下载。</p>
            </div>
          </div>
          <div class="stat-row" style="grid-template-columns:repeat(3,1fr)">
            <div class="stat"><div class="k">筛选结果</div><div class="v">{{ summary.filtered }}<small>份档案</small></div></div>
            <div class="stat"><div class="k">在档档案总数</div><div class="v">{{ summary.totalFiles }}<small>份</small></div></div>
            <div class="stat"><div class="k">待审核</div><div class="v" style="color:var(--warning)">{{ summary.reviewPending }}<small>份</small></div></div>
            <div class="stat"><div class="k">审核不通过</div><div class="v" style="color:var(--danger)">{{ summary.reviewRejected }}<small>份</small></div></div>
            <div class="stat"><div class="k">版本记录总数</div><div class="v">{{ summary.totalVersions }}<small>个版本</small></div></div>
            <div class="stat"><div class="k">当前分类</div><div class="v" style="font-size:15px;padding-top:5px">
              {{ dicts?.modules.find(m => m.code === filters.moduleCode)?.name || '全部模块' }}
              <small>/ {{ dicts?.phases.find(p => p.code === filters.phaseCode)?.name || '全部阶段' }}</small>
            </div></div>
          </div>

          <FilterBar :filters="filters" :dicts="dicts" :loading="loading"
            @change="applyFilter" @reset="resetFilters" @upload="uploadOpen = true" />
          <FileTable :list="list" :loading="loading" :can-manage="isAdmin" :can-review="canReview"
            :sort-by="filters.sortBy || ''" :order="filters.order || 'desc'"
            @sort="sort" @download="download" @versions="versionFile = $event"
            @edit="editFile = $event" @archive="archive" @review="reviewFile = $event" @history="historyFile = $event" />
          <div class="card" style="margin-top:14px" v-if="pagination.totalPages >= 0">
            <div class="pager">
              <span>共 {{ pagination.total }} 条 · 每页 {{ pagination.pageSize }} 条</span>
              <span class="spacer"></span>
              <button class="btn sm" :disabled="pagination.page <= 1" @click="goto(pagination.page - 1)">上一页</button>
              <span>第 {{ pagination.page }} / {{ pagination.totalPages }} 页</span>
              <button class="btn sm" :disabled="pagination.page >= pagination.totalPages" @click="goto(pagination.page + 1)">下一页</button>
            </div>
          </div>
        </template>

        <ArchiveView v-else-if="page === 'archive'" :key="archiveKey" :dicts="dicts" :can-manage="isAdmin"
          @error="onError" @restore="restore" @versions="versionFile = $event" @download="download"
          @purge="purgeFile = $event" @history="historyFile = $event" />
        <DepartmentView v-else-if="page === 'dept'" :key="deptKey" :dicts="dicts" :can-manage="isAdmin"
          @error="onError" @restore="restore" @versions="versionFile = $event" @download="download"
          @history="historyFile = $event" />
        <DictionaryManager v-else :dicts="dicts" @refresh="onDictChanged" @error="onError" @notify="(m) => toast('success', m)" />
      </main>
    </div>

    <UploadDialog v-if="uploadOpen" :dicts="dicts" :append-target="appendTarget"
      @close="uploadOpen = false; appendTarget = null" @submitted="onUploaded" @error="onError" />
    <VersionDrawer v-if="versionFile" :key="versionKey" :file="versionFile" @close="versionFile = null"
      @download="downloadVersion" @append="openAppend" @error="onError" />
    <EditDescriptionDialog v-if="editFile" :file="editFile" :dicts="dicts"
      @close="editFile = null" @saved="onSaved" @error="onError" />
    <PurgeDialog v-if="purgeFile && isAdmin" :file="purgeFile"
      @close="purgeFile = null" @done="onPurged" @error="onError" />
    <AdminLoginDialog v-if="adminLoginOpen" @close="adminLoginOpen = false"
      @success="onAdminLogin" @error="onError" />
    <ReviewerLoginDialog v-if="reviewerLoginOpen" @close="reviewerLoginOpen = false"
      @success="onReviewerLogin" @error="onError" />
    <ReviewDialog v-if="reviewFile && canReview" :file="reviewFile"
      @close="reviewFile = null" @done="onReviewed" @download="download" @history="historyFile = $event"
      @error="onError" />
    <ReviewHistoryDialog v-if="historyFile" :file="historyFile"
      @close="historyFile = null" @error="onError" />
    <IdentityDialog v-if="identityOpen" :initial="userName" :can-cancel="!!userName"
      @close="identityOpen = false" @confirm="confirmIdentity" />

    <div class="toast-stack">
      <div v-for="t in toasts" :key="t.id" class="toast" :class="{ error: t.type === 'error' }">
        <div class="t">{{ t.type === 'error' ? '操作失败' : t.title }}</div>
        <div v-if="t.type === 'error'" class="c">{{ t.title }}</div>
        <div class="c">{{ t.detail }}</div>
        <button v-if="t.action" class="btn sm" style="margin-top:8px" @click="runToastAction(t)">{{ t.action.label }}</button>
      </div>
    </div>

    <footer class="copyright">著作权属：Lin XueSong · © 2026 保留所有权利</footer>
  </div>
</template>

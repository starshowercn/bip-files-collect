<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { api } from '../api/files'
import type { DepartmentNode, DepartmentOverview, DepartmentStat, Dictionaries, FileFilters, FileItem } from '../api/types'
import { formatSize, formatTime, extLabel, truncate } from '../utils/format'
import { reviewMeta } from '../utils/review'

const props = defineProps<{ dicts: Dictionaries | null; canManage: boolean }>()
const emit = defineEmits<{
  (e: 'error', err: unknown): void
  (e: 'versions', f: FileItem): void
  (e: 'download', f: FileItem): void
  (e: 'restore', f: FileItem): void
  (e: 'history', f: FileItem): void
}>()

const overview = ref<DepartmentOverview | null>(null)
const list = ref<FileItem[]>([])
const loading = ref(false)
const selected = ref('')
const deptKeyword = ref('')
const expanded = ref<Set<string>>(new Set())
const pager = reactive({ page: 1, pageSize: 20, total: 0, totalPages: 1 })
const filters = reactive<FileFilters>({
  keyword: '', moduleCode: '', phaseCode: '', status: 'active', page: 1, pageSize: 20
})
let timer: ReturnType<typeof setTimeout> | undefined

const tree = computed<DepartmentNode[]>(() => {
  const kw = deptKeyword.value.trim().toLowerCase()
  const all = overview.value?.tree || []
  if (!kw) return all
  return all.map(node => {
    const selfHit = node.name.toLowerCase().includes(kw) || node.code.toLowerCase().includes(kw)
    const children = selfHit ? node.children : node.children.filter(c =>
      c.name.toLowerCase().includes(kw) || c.code.toLowerCase().includes(kw))
    return selfHit || children.length ? { ...node, children } : null
  }).filter((x): x is DepartmentNode => !!x)
})

function findNode (code: string): DepartmentNode | DepartmentStat | null {
  for (const t of overview.value?.tree || []) {
    if (t.code === code) return t
    const c = t.children.find(x => x.code === code)
    if (c) return c
  }
  return null
}
const current = computed(() => selected.value ? findNode(selected.value) : null)
const totals = computed(() => {
  const n = current.value
  if (n) {
    const primary = n.level === 1 ? n as DepartmentNode : null
    return {
      activeCount: primary ? primary.totalActiveCount : n.activeCount,
      archivedCount: primary ? primary.totalArchivedCount : n.archivedCount,
      versionCount: primary ? primary.totalVersionCount : n.versionCount,
      reviewPending: primary ? primary.totalReviewPendingCount : n.reviewPendingCount,
      reviewRejected: primary ? primary.totalReviewRejectedCount : n.reviewRejectedCount,
      lastUpdatedAt: primary ? primary.lastUpdatedAtWithChildren : n.lastUpdatedAt
    }
  }
  const ds = overview.value?.departments || []
  return {
    activeCount: ds.reduce((s, d) => s + d.activeCount, 0),
    archivedCount: ds.reduce((s, d) => s + d.archivedCount, 0),
    versionCount: ds.reduce((s, d) => s + d.versionCount, 0),
    reviewPending: ds.reduce((s, d) => s + d.reviewPendingCount, 0),
    reviewRejected: ds.reduce((s, d) => s + d.reviewRejectedCount, 0),
    lastUpdatedAt: null
  }
})

async function loadOverview () {
  try {
    overview.value = await api.departmentOverview()
    // 默认展开有二级部门的分组，便于直接看到层级
    const next = new Set(expanded.value)
    for (const t of overview.value.tree) if (t.children.length) next.add(t.code)
    expanded.value = next
  } catch (e) { emit('error', e) }
}
function toggleExpand (code: string) {
  const next = new Set(expanded.value)
  if (next.has(code)) next.delete(code); else next.add(code)
  expanded.value = next
}
async function load () {
  loading.value = true
  filters.page = pager.page
  try {
    // 选中一级部门时后端自动展开「本级 + 所有二级部门」
    const d = await api.files({ ...filters, departmentCode: selected.value || undefined })
    list.value = d.list
    Object.assign(pager, d.pagination)
  } catch (e) { emit('error', e) } finally { loading.value = false }
}
function pick (code: string) {
  selected.value = code
  pager.page = 1
  load()
}
function onKeyword () {
  clearTimeout(timer)
  timer = setTimeout(() => { pager.page = 1; load() }, 320)
}
function change () { pager.page = 1; load() }
function reset () {
  Object.assign(filters, { keyword: '', moduleCode: '', phaseCode: '', status: 'active', reviewStatus: '' })
  pager.page = 1
  load()
}
function goto (p: number) {
  pager.page = Math.min(Math.max(1, p), pager.totalPages)
  load()
}
onMounted(() => { Promise.all([loadOverview(), load()]) })
</script>

<template>
  <div class="dept-layout">
    <aside class="dept-side card">
      <div class="dept-side-head">
        <strong>数据提供部门</strong>
        <span class="badge">{{ overview?.summary.primaryCount || 0 }}<span v-if="overview?.summary.secondaryCount"> + {{ overview.summary.secondaryCount }}</span></span>
      </div>
      <div style="padding:0 12px 10px">
        <input class="input" style="width:100%" v-model="deptKeyword" placeholder="搜索部门名称 / 编码" />
      </div>
      <div class="side-title" style="padding:4px 22px 8px">一级 / 二级部门（含未提交）</div>
      <button class="side-item" :class="{ active: !selected }" @click="pick('')">
        <span class="dot"></span>全部部门 <span class="count">{{ overview?.summary.totalFiles || 0 }}</span>
      </button>
      <template v-for="node in tree" :key="node.code">
        <div class="dept-group">
          <button v-if="node.children.length" class="side-item dept-caret-btn" style="width:auto;flex:none;padding-right:2px"
            :title="expanded.has(node.code) ? '收起二级部门' : '展开二级部门'" @click="toggleExpand(node.code)">
            <span class="dept-caret">{{ expanded.has(node.code) ? '▾' : '▸' }}</span>
          </button>
          <button class="side-item" style="flex:1;min-width:0" :class="{ active: selected === node.code }" @click="pick(node.code)">
            <span class="dot" :style="{ background: node.totalFileCount ? 'var(--success)' : '' }"></span>
            <span class="grow-ellipsis" :title="node.name">{{ node.name }}</span>
            <span class="count">{{ node.totalFileCount }}</span>
          </button>
        </div>
        <div v-if="node.children.length && (expanded.has(node.code) || deptKeyword.trim())" class="dept-children">
          <button v-for="c in node.children" :key="c.code" class="side-item lvl2" :class="{ active: selected === c.code }" @click="pick(c.code)">
            <span class="dot" :style="{ background: c.fileCount ? 'var(--success)' : '' }"></span>
            <span class="grow-ellipsis" :title="c.fullName">{{ c.name }}</span>
            <span class="count">{{ c.fileCount }}</span>
          </button>
        </div>
      </template>
      <div v-if="!tree.length" class="muted" style="padding:12px 22px;font-size:12px">没有匹配的部门</div>
      <div class="side-divider"></div>
      <div class="side-hint">一级部门的数字含其下二级部门；点击一级查看本级与全部下级资料，点击二级仅查看该二级部门。0 份的部门表示尚未提交，可用于催办。</div>
    </aside>

    <section class="dept-main">
      <div class="page-head">
        <div>
          <h1>部门资料 · {{ current?.fullName || '全部部门' }}</h1>
          <p>按数据提供部门归集的资料清单，含模块 / 阶段、当前版本、上传人与更新时间，可直接下载或查看版本历史。</p>
        </div>
      </div>
      <div class="stat-row" style="grid-template-columns:repeat(3,1fr)">
        <div class="stat"><div class="k">在档档案</div><div class="v">{{ totals.activeCount }}<small>份</small></div></div>
        <div class="stat"><div class="k">归档档案</div><div class="v">{{ totals.archivedCount }}<small>份</small></div></div>
        <div class="stat"><div class="k">待审核</div><div class="v" style="color:var(--warning)">{{ totals.reviewPending }}<small>份</small></div></div>
        <div class="stat"><div class="k">审核不通过</div><div class="v" style="color:var(--danger)">{{ totals.reviewRejected }}<small>份</small></div></div>
        <div class="stat"><div class="k">版本记录</div><div class="v">{{ totals.versionCount }}<small>个</small></div></div>
        <div class="stat"><div class="k">{{ current ? '最近更新' : '已提交部门' }}</div><div class="v" style="font-size:14px;padding-top:6px">
          {{ totals.lastUpdatedAt ? formatTime(totals.lastUpdatedAt) : `${overview?.summary.departmentsWithFiles || 0} / ${overview?.summary.departmentCount || 0}` }}
        </div></div>
      </div>

      <div class="card filters">
        <div class="field"><label>关键词</label><div class="search">
          <input class="input" v-model="filters.keyword" @input="onKeyword" placeholder="文件名 / 描述 / 更新说明 / 上传人" />
        </div></div>
        <div class="field"><label>初始化模块</label>
          <select class="select" v-model="filters.moduleCode" @change="change">
            <option value="">全部模块</option>
            <option v-for="m in dicts?.modules.filter(x => x.enabled) || []" :key="m.code" :value="m.code">{{ m.name }}</option>
          </select>
        </div>
        <div class="field"><label>初始化阶段</label>
          <select class="select" v-model="filters.phaseCode" @change="change">
            <option value="">全部阶段</option>
            <option v-for="p in dicts?.phases.filter(x => x.enabled) || []" :key="p.code" :value="p.code">{{ p.name }}</option>
          </select>
        </div>
        <div class="field"><label>状态</label>
          <select class="select" v-model="filters.status" @change="change">
            <option value="active">仅看在档</option>
            <option value="all">在档 + 归档</option>
            <option value="archived">仅看归档</option>
          </select>
        </div>
        <div class="field"><label>审核状态</label>
          <select class="select" v-model="filters.reviewStatus" @change="change">
            <option value="">全部状态</option>
            <option value="pending">待审核</option>
            <option value="approved">审核通过</option>
            <option value="rejected">审核不通过</option>
          </select>
        </div>
        <div class="field"><label>&nbsp;</label><button class="btn" @click="reset">重置</button></div>
        <div class="field" style="margin-left:auto"><label>&nbsp;</label><button class="btn" @click="loadOverview(); load()">刷新</button></div>
      </div>

      <div class="card">
        <div v-if="loading" class="loading-bar"></div>
        <div class="table-wrap">
          <table>
            <thead><tr>
              <th>文件名</th><th>模块 / 阶段</th><th>数据提供部门</th><th>版本</th><th>上传人</th><th>更新时间</th><th>状态</th><th>审核状态</th><th style="width:210px">操作</th>
            </tr></thead>
            <tbody>
              <tr v-for="f in list" :key="f.id">
                <td>
                  <div class="file-name"><span class="ext other">{{ extLabel(f.extension) }}</span><span :title="f.name">{{ truncate(f.name, 30) }}</span></div>
                  <div class="desc-cell" style="padding-left:39px">{{ truncate(f.description || '—', 40) }} · {{ formatSize(f.sizeBytes) }}</div>
                </td>
                <td><span class="tag blue">{{ f.moduleName }}</span><div style="height:4px"></div><span class="tag">{{ f.phaseName }}</span></td>
                <td><span class="tag green" :title="f.departmentName">{{ f.departmentName }}</span></td>
                <td><span class="ver">v{{ f.currentVersion }}</span> <span class="muted">({{ f.versionCount || 1 }} 版)</span></td>
                <td>{{ f.uploadedBy || f.createdBy }}</td>
                <td class="nowrap muted">{{ formatTime(f.updatedAt) }}</td>
                <td><span class="badge" :class="{ latest: f.status === 'active' }">{{ f.status === 'archived' ? '已归档' : '在档' }}</span></td>
                <td><span class="rv-tag" :class="reviewMeta(f.reviewStatus).cls" :title="reviewMeta(f.reviewStatus).hint">{{ reviewMeta(f.reviewStatus).label }}</span></td>
                <td><div class="actions">
                  <button v-if="canManage && f.status === 'archived'" class="link-btn" @click="emit('restore', f)">恢复</button>
                  <button class="link-btn" @click="emit('versions', f)">版本</button>
                  <button class="link-btn" @click="emit('download', f)">下载</button>
                  <button class="link-btn" @click="emit('history', f)">审核记录</button>
                </div></td>
              </tr>
            </tbody>
          </table>
          <div v-if="!list.length && !loading" class="empty"><div class="icon">▤</div><div>该部门暂无符合条件的资料</div><div style="font-size:11px;margin-top:6px">可切换状态或重置筛选条件</div></div>
        </div>
        <div class="pager">
          <span>共 {{ pager.total }} 条 · 已提交部门 {{ overview?.summary.departmentsWithFiles || 0 }} / {{ overview?.summary.departmentCount || 0 }}</span>
          <span class="spacer"></span>
          <button class="btn sm" :disabled="pager.page <= 1" @click="goto(pager.page - 1)">上一页</button>
          <span>第 {{ pager.page }} / {{ pager.totalPages }} 页</span>
          <button class="btn sm" :disabled="pager.page >= pager.totalPages" @click="goto(pager.page + 1)">下一页</button>
        </div>
      </div>
    </section>
  </div>
</template>

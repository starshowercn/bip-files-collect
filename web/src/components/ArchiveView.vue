<script setup lang="ts">
import { ref, reactive, onMounted } from 'vue'
import { api } from '../api/files'
import type { Dictionaries, FileItem, PurgeLog } from '../api/types'
import { formatSize, formatTime, extLabel, truncate } from '../utils/format'
import { reviewMeta } from '../utils/review'
import DepartmentSelect from './DepartmentSelect.vue'

const props = defineProps<{ dicts: Dictionaries | null; canManage: boolean }>()
const emit = defineEmits<{
  (e: 'error', err: unknown): void
  (e: 'restore', f: FileItem): void
  (e: 'versions', f: FileItem): void
  (e: 'download', f: FileItem): void
  (e: 'purge', f: FileItem): void
  (e: 'history', f: FileItem): void
}>()

const list = ref<FileItem[]>([])
const loading = ref(false)
const keyword = ref('')
const departmentCode = ref('')
const pager = reactive({ page: 1, pageSize: 20, total: 0, totalPages: 1 })
const logs = ref<PurgeLog[]>([])
const showLogs = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined

async function loadLogs () {
  if (!props.canManage) { logs.value = []; return }
  try { logs.value = (await api.purgeLogs(8)).list } catch (e) { emit('error', e) }
}
async function load () {
  loading.value = true
  try {
    const d = await api.files({
      status: 'archived', keyword: keyword.value, departmentCode: departmentCode.value,
      page: pager.page, pageSize: pager.pageSize
    })
    list.value = d.list
    Object.assign(pager, d.pagination)
  } catch (e) { emit('error', e) } finally { loading.value = false }
  loadLogs()
}
function onKeyword () {
  clearTimeout(timer)
  timer = setTimeout(() => { pager.page = 1; load() }, 320)
}
function goto (p: number) {
  pager.page = Math.min(Math.max(1, p), pager.totalPages)
  load()
}
defineExpose({ load })
onMounted(load)
</script>

<template>
  <div>
    <div class="page-head">
      <div>
        <h1>归档箱 <span class="badge" style="vertical-align:middle;margin-left:6px">{{ pager.total }} 份</span></h1>
        <p>归档只是从资料台账隐藏，文件与全部历史版本仍完整保留，可随时恢复、下载，或确认为无效资料后彻底删除。</p>
      </div>
    </div>
    <div class="notice info" style="margin-bottom:14px">
      误归档无需联系管理员：在此处点「恢复」即可回到台账。若归档期间又上传了同模块 / 阶段 / 部门 / 文件名的新档案，需先归档新档案才能恢复。
      仅归档箱中的档案可以「彻底删除」，删除前需输入完整文件名二次确认；磁盘文件移入服务器回收站，删除记录可在下方查看。
      <span v-if="!canManage">当前为普通人员视图，归档箱仅可查看与下载；恢复和彻底删除请先登录管理员。</span>
    </div>
    <div class="card filters">
      <div class="field"><label>关键词</label><div class="search">
        <input class="input" v-model="keyword" @input="onKeyword" placeholder="文件名 / 描述 / 更新说明 / 上传人" />
      </div></div>
      <div class="field"><label>数据提供部门</label>
        <DepartmentSelect v-model="departmentCode" :dicts="dicts" placeholder="全部部门（含下级）"
          @change="pager.page = 1; load()" />
      </div>
      <div class="field"><label>&nbsp;</label><button class="btn" @click="keyword = ''; departmentCode = ''; pager.page = 1; load()">重置</button></div>
      <div class="field" style="margin-left:auto"><label>&nbsp;</label><button class="btn" @click="load">刷新</button></div>
    </div>
    <div class="card">
      <div v-if="loading" class="loading-bar"></div>
      <div class="table-wrap">
        <table>
          <thead><tr>
            <th>文件名</th><th>模块 / 阶段</th><th>数据提供部门</th><th>版本</th><th>审核状态</th>
            <th>归档人</th><th>归档时间</th><th style="width:270px">操作</th>
          </tr></thead>
          <tbody>
            <tr v-for="f in list" :key="f.id">
              <td>
                <div class="file-name"><span class="ext other">{{ extLabel(f.extension) }}</span><span :title="f.name">{{ truncate(f.name, 34) }}</span></div>
                <div class="muted" style="font-size:11px;padding-left:39px">{{ formatSize(f.sizeBytes) }}</div>
              </td>
              <td><span class="tag blue">{{ f.moduleName }}</span><div style="height:4px"></div><span class="tag">{{ f.phaseName }}</span></td>
              <td><span class="tag green">{{ f.departmentName }}</span></td>
              <td><span class="ver">v{{ f.currentVersion }}</span> <span class="muted">({{ f.versionCount || 1 }} 版)</span></td>
              <td><span class="rv-tag" :class="reviewMeta(f.reviewStatus).cls">{{ reviewMeta(f.reviewStatus).label }}</span></td>
              <td>{{ f.updatedBy || '—' }}</td>
              <td class="nowrap muted">{{ formatTime(f.updatedAt) }}</td>
              <td><div class="actions">
                <button v-if="canManage" class="link-btn" @click="emit('restore', f)">恢复</button>
                <button class="link-btn" @click="emit('versions', f)">版本</button>
                <button class="link-btn" @click="emit('download', f)">下载</button>
                <button class="link-btn" @click="emit('history', f)">审核记录</button>
                <button v-if="canManage" class="link-btn danger" title="仅对确认无效的资料使用" @click="emit('purge', f)">彻底删除</button>
              </div></td>
            </tr>
          </tbody>
        </table>
        <div v-if="!list.length && !loading" class="empty"><div class="icon">▤</div><div>归档箱是空的</div><div style="font-size:11px;margin-top:6px">归档的资料会出现在这里</div></div>
      </div>
      <div class="pager">
        <span>共 {{ pager.total }} 条</span><span class="spacer"></span>
        <button class="btn sm" :disabled="pager.page <= 1" @click="goto(pager.page - 1)">上一页</button>
        <span>第 {{ pager.page }} / {{ pager.totalPages }} 页</span>
        <button class="btn sm" :disabled="pager.page >= pager.totalPages" @click="goto(pager.page + 1)">下一页</button>
      </div>
    </div>

    <div v-if="canManage" class="card" style="margin-top:14px">
      <div class="pager" style="border-top:0;cursor:pointer" @click="showLogs = !showLogs">
        <strong style="color:var(--text)">最近彻底删除记录（{{ logs.length }}）</strong>
        <span class="spacer"></span>
        <button class="btn sm ghost">{{ showLogs ? '收起' : '展开查看' }}</button>
      </div>
      <div v-if="showLogs" class="table-wrap">
        <table>
          <thead><tr><th>文件名</th><th>部门编码</th><th>版本 / 大小</th><th>删除人</th><th>删除时间</th><th>回收站</th></tr></thead>
          <tbody>
            <tr v-for="l in logs" :key="l.id">
              <td>{{ l.name }}</td>
              <td><span class="tag">{{ l.departmentCode }}</span></td>
              <td>{{ l.versionCount }} 版 · {{ formatSize(l.totalBytes) }}</td>
              <td>{{ l.deletedBy }}</td>
              <td class="nowrap muted">{{ formatTime(l.deletedAt) }}</td>
              <td class="muted" style="font-size:11px;word-break:break-all">{{ l.trashPath || '磁盘清理待处理' }}</td>
            </tr>
          </tbody>
        </table>
        <div v-if="!logs.length" class="empty" style="padding:24px">暂无彻底删除记录</div>
      </div>
    </div>
  </div>
</template>

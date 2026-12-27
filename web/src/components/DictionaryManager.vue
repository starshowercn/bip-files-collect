<script setup lang="ts">
import { computed, ref, reactive } from 'vue'
import { api } from '../api/files'
import type { Dictionaries, DictItem } from '../api/types'
import { formatTime } from '../utils/format'

const props = defineProps<{ dicts: Dictionaries | null }>()
const emit = defineEmits<{ (e: 'refresh'): void; (e: 'error', err: unknown): void; (e: 'notify', msg: string): void }>()

const TABS = [
  { type: 'module', label: '初始化模块', key: 'modules' },
  { type: 'phase', label: '初始化阶段', key: 'phases' },
  { type: 'department', label: '数据提供部门', key: 'departments' }
] as const
const current = ref<'module' | 'phase' | 'department'>('module')
const items = computed<DictItem[]>(() => {
  const tab = TABS.find(t => t.type === current.value)!
  return (props.dicts as unknown as Record<string, DictItem[]>)?.[tab.key] || []
})
const isDept = computed(() => current.value === 'department')
const showForm = ref(false)
const editing = ref<DictItem | null>(null)
const form = reactive({ code: '', name: '', sortNo: 0, parentCode: '' })
const busy = ref(false)
const parentOptions = computed(() => items.value.filter(d => !d.parentCode && d.enabled && d.code !== editing.value?.code))
const parentName = (code?: string | null) => items.value.find(d => d.code === code)?.name || (code || '—')

/** 部门按「一级 + 其下二级」顺序展示，其它分类保持原顺序 */
const ordered = computed<{ item: DictItem; level: 1 | 2 }[]>(() => {
  if (!isDept.value) return items.value.map(item => ({ item, level: 1 as const }))
  const out: { item: DictItem; level: 1 | 2 }[] = []
  const primary = items.value.filter(d => !d.parentCode)
  for (const p of primary) {
    out.push({ item: p, level: 1 })
    for (const c of items.value.filter(d => d.parentCode === p.code)) out.push({ item: c, level: 2 })
  }
  for (const c of items.value.filter(d => d.parentCode && !primary.some(p => p.code === d.parentCode))) {
    out.push({ item: c, level: 2 })
  }
  return out
})

function openCreate (parentCode = '') {
  editing.value = null
  form.code = ''; form.name = ''; form.sortNo = (items.value.length + 1) * 10
  form.parentCode = parentCode
  showForm.value = true
}
function openEdit (d: DictItem) {
  editing.value = d
  form.code = d.code; form.name = d.name; form.sortNo = d.sortNo
  form.parentCode = d.parentCode || ''
  showForm.value = true
}
async function save () {
  if (!form.name.trim() || (!editing.value && !form.code.trim())) {
    return emit('error', new Error('编码与名称必填'))
  }
  busy.value = true
  try {
    const parentCode = isDept.value ? (form.parentCode || null) : undefined
    if (editing.value) {
      await api.dictUpdate(editing.value.id, {
        name: form.name, sortNo: Number(form.sortNo),
        ...(parentCode !== undefined ? { parentCode } : {})
      })
    } else {
      await api.dictCreate({
        type: current.value, code: form.code.trim(), name: form.name.trim(),
        sortNo: Number(form.sortNo), ...(parentCode !== undefined ? { parentCode } : {})
      })
    }
    showForm.value = false
    emit('refresh')
    emit('notify', editing.value ? '字典项已更新' : (parentCode ? '二级部门已创建' : '字典项已创建'))
  } catch (e) { emit('error', e) } finally { busy.value = false }
}
async function toggle (d: DictItem) {
  try {
    await api.dictUpdate(d.id, { enabled: !d.enabled })
    emit('refresh'); emit('notify', d.enabled ? '已停用' : '已启用')
  } catch (e) { emit('error', e) }
}
async function remove (d: DictItem) {
  if (!window.confirm(`确认删除「${d.name}」？已被档案引用或下挂二级部门的字典项无法删除。`)) return
  try {
    await api.dictRemove(d.id)
    emit('refresh'); emit('notify', '字典项已删除')
  } catch (e) { emit('error', e) }
}
</script>

<template>
  <div>
    <div class="page-head">
      <div>
        <h1>分类字典维护</h1>
        <p>维护初始化模块、阶段与数据提供部门；部门支持两级，可在一级部门下建立二级部门，新增后即时出现在上传表单与筛选条件中。</p>
      </div>
      <div class="spacer"></div>
      <button v-if="isDept" class="btn" :disabled="!parentOptions.length" @click="openCreate(parentOptions[0]?.code || '')">＋ 新增二级部门</button>
      <button class="btn primary" @click="openCreate()">＋ 新增{{ isDept ? '一级部门' : '字典项' }}</button>
    </div>
    <div class="dict-tabs">
      <button v-for="t in TABS" :key="t.type" :class="{ active: current === t.type }" @click="current = t.type">
        {{ t.label }} <span style="opacity:.7">({{ (dicts as any)?.[t.key]?.length || 0 }})</span>
      </button>
    </div>
    <div v-if="isDept" class="notice info" style="margin-bottom:12px">
      一级部门可直接作为数据提供部门挂资料，也可在其下建立二级部门；一二级都能挂资料。
      编辑字典项时可调整「上级部门」把现有部门归到某个一级下（不支持三级）。删除或停用一级部门前需先处理其下二级部门。
    </div>
    <div class="card">
      <div class="table-wrap">
        <table>
          <thead><tr>
            <th style="width:60px">排序</th><th>编码</th><th>名称</th>
            <th v-if="isDept" style="width:150px">上级部门</th>
            <th>状态</th><th>档案引用数</th><th>更新时间</th><th style="width:170px">操作</th>
          </tr></thead>
          <tbody>
            <tr v-for="row in ordered" :key="row.item.id">
              <td class="muted">{{ row.item.sortNo }}</td>
              <td><code style="font-size:12px">{{ row.item.code }}</code></td>
              <td :class="{ 'dict-lvl2': isDept && row.level === 2 }" style="font-weight:500">
                {{ row.item.name }}
                <span v-if="isDept" class="switch" :class="{ off: row.level === 2 }" style="margin-left:6px">{{ row.level === 1 ? '一级' : '二级' }}</span>
              </td>
              <td v-if="isDept" class="muted">{{ row.level === 2 ? parentName(row.item.parentCode) : '—' }}</td>
              <td><span class="switch" :class="{ off: !row.item.enabled }">{{ row.item.enabled ? '启用' : '停用' }}</span></td>
              <td class="muted">{{ dicts?.counts[current][row.item.code] || 0 }}</td>
              <td class="muted nowrap">{{ formatTime(row.item.updatedAt) }}</td>
              <td>
                <div class="actions">
                  <button v-if="isDept && row.level === 1" class="link-btn" @click="openCreate(row.item.code)">＋二级</button>
                  <button class="link-btn" @click="openEdit(row.item)">编辑</button>
                  <button class="link-btn" @click="toggle(row.item)">{{ row.item.enabled ? '停用' : '启用' }}</button>
                  <button class="link-btn danger" @click="remove(row.item)">删除</button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-if="!ordered.length" class="empty">该分类下暂无字典项</div>
      </div>
    </div>

    <div v-if="showForm" class="overlay" @click.self="showForm = false">
      <div class="modal" style="width:440px">
        <div class="modal-head"><h2>{{ editing ? '编辑字典项' : '新增字典项' }}</h2><button class="x" @click="showForm = false">×</button></div>
        <div class="modal-body">
          <div class="form-row">
            <label>所属分类</label>
            <input class="input" :value="TABS.find(t => t.type === current)?.label" disabled />
          </div>
          <div v-if="isDept" class="form-row">
            <label>上级部门</label>
            <select class="select" v-model="form.parentCode">
              <option value="">无（作为一级部门）</option>
              <option v-for="p in parentOptions" :key="p.code" :value="p.code">{{ p.name }}</option>
            </select>
            <span class="hint">选择上级即成为二级部门；一级部门本身也可挂资料。最多两级，不支持三级。</span>
          </div>
          <div class="form-row">
            <label>编码 <span class="req">*</span></label>
            <input class="input" v-model="form.code" :disabled="!!editing" placeholder="字母 / 数字 / 下划线 / 短横线" />
            <span class="hint">编码作为元数据落库值，创建后不可修改</span>
          </div>
          <div class="form-row"><label>名称 <span class="req">*</span></label><input class="input" v-model="form.name" placeholder="展示名称" /></div>
          <div class="form-row" style="margin-bottom:0"><label>排序号</label><input class="input" type="number" v-model="form.sortNo" /></div>
        </div>
        <div class="modal-foot">
          <button class="btn" @click="showForm = false">取消</button>
          <button class="btn primary" :disabled="busy" @click="save">{{ busy ? '保存中…' : '保存' }}</button>
        </div>
      </div>
    </div>
  </div>
</template>

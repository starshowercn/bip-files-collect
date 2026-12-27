<script setup lang="ts">
import type { FileItem } from '../api/types'
import { formatSize, formatTime, extLabel, truncate } from '../utils/format'
import { reviewMeta } from '../utils/review'

defineProps<{ list: FileItem[]; loading: boolean; sortBy: string; order: string; canManage: boolean; canReview: boolean }>()
const emit = defineEmits<{
  (e: 'sort', key: string): void
  (e: 'download', f: FileItem): void
  (e: 'versions', f: FileItem): void
  (e: 'edit', f: FileItem): void
  (e: 'archive', f: FileItem): void
  (e: 'review', f: FileItem): void
  (e: 'history', f: FileItem): void
}>()
const extClass = (ext: string) => {
  const e = ext.toLowerCase()
  if (['.xlsx', '.xls', '.csv'].includes(e)) return 'xls'
  if (['.docx', '.doc', '.txt'].includes(e)) return 'doc'
  if (e === '.pdf') return 'pdf'
  return 'other'
}
</script>

<template>
  <div class="card">
    <div v-if="loading" class="loading-bar"></div>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th class="sortable" @click="emit('sort', 'name')">文件名 {{ sortBy === 'name' ? (order === 'asc' ? '↑' : '↓') : '' }}</th>
            <th style="width:210px">描述</th>
            <th>模块 / 阶段</th>
            <th>数据提供部门</th>
            <th class="sortable" @click="emit('sort', 'currentVersion')">当前版本 {{ sortBy === 'currentVersion' ? (order === 'asc' ? '↑' : '↓') : '' }}</th>
            <th>上传人</th>
            <th>审核状态</th>
            <th class="sortable" @click="emit('sort', 'updatedAt')">更新时间 {{ sortBy === 'updatedAt' ? (order === 'asc' ? '↑' : '↓') : '' }}</th>
            <th style="width:250px">操作</th>
          </tr>
        </thead>
        <tbody v-if="list.length">
          <tr v-for="f in list" :key="f.id">
            <td>
              <div class="file-name">
                <span class="ext" :class="extClass(f.extension)">{{ extLabel(f.extension) }}</span>
                <span :title="f.name">{{ truncate(f.name, 34) }}</span>
              </div>
              <div class="muted" style="font-size:11px;padding-left:39px">{{ formatSize(f.sizeBytes) }} · {{ f.versionCount || 1 }} 个版本</div>
            </td>
            <td><div class="desc-cell" :title="f.description">{{ truncate(f.description || '—', 40) }}</div></td>
            <td><span class="tag blue">{{ f.moduleName }}</span><div style="height:4px"></div><span class="tag">{{ f.phaseName }}</span></td>
            <td><span class="tag green">{{ f.departmentName }}</span></td>
            <td><span class="ver">v{{ f.currentVersion }}</span></td>
            <td class="nowrap">{{ f.uploadedBy || f.createdBy }}</td>
            <td class="nowrap">
              <span class="rv-tag" :class="reviewMeta(f.reviewStatus).cls" :title="reviewMeta(f.reviewStatus).hint">
                {{ reviewMeta(f.reviewStatus).label }}
              </span>
              <div v-if="f.reviewedBy" class="muted" style="font-size:10px;margin-top:3px">{{ f.reviewedBy }}</div>
            </td>
            <td class="nowrap muted">{{ formatTime(f.updatedAt) }}</td>
            <td>
              <div class="actions">
                <button class="link-btn" @click="emit('download', f)">下载</button>
                <button class="link-btn" @click="emit('versions', f)">版本</button>
                <button class="link-btn" @click="emit('history', f)">审核记录</button>
                <button v-if="canReview" class="link-btn" @click="emit('review', f)">审核</button>
                <template v-if="canManage">
                  <button class="link-btn" @click="emit('edit', f)">编辑</button>
                  <button class="link-btn danger" @click="emit('archive', f)">归档</button>
                </template>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
      <div v-if="!list.length && !loading" class="empty">
        <div class="icon">▤</div>
        <div>没有符合条件的资料</div>
        <div style="font-size:11px;margin-top:6px">试试调整筛选条件，或上传一份新资料</div>
      </div>
      <div v-if="loading && !list.length" class="empty">正在加载资料…</div>
    </div>
  </div>
</template>

import { query } from '../db/index.js'
import { dictionaryService } from './dictionaryService.js'

const AGG_SQL = `SELECT f.department_code AS departmentCode,
  COUNT(*) AS fileCount,
  SUM(CASE WHEN f.status = 'active' THEN 1 ELSE 0 END) AS activeCount,
  SUM(CASE WHEN f.status = 'archived' THEN 1 ELSE 0 END) AS archivedCount,
  SUM(CASE WHEN f.status = 'active' AND f.review_status = 'pending' THEN 1 ELSE 0 END) AS reviewPendingCount,
  SUM(CASE WHEN f.status = 'active' AND f.review_status = 'approved' THEN 1 ELSE 0 END) AS reviewApprovedCount,
  SUM(CASE WHEN f.status = 'active' AND f.review_status = 'rejected' THEN 1 ELSE 0 END) AS reviewRejectedCount,
  COALESCE(SUM(f.current_version), 0) AS versionCount,
  COALESCE(SUM(lv.size_bytes), 0) AS totalBytes,
  MAX(f.updated_at) AS lastUpdatedAt
  FROM files f LEFT JOIN file_versions lv ON lv.file_id = f.id AND lv.is_latest = 1
  GROUP BY f.department_code`

const iso = (v) => v instanceof Date ? v.toISOString() : (v ?? null)

/**
 * 部门维度总览（两级）：
 * - departments 保持扁平结构（兼容既有调用），每项带 parentCode / level / fullName；
 * - tree 为一级部门 + 其下 children，并给出含子级的合计（用于侧栏角标与统计条）；
 * - 以部门字典为主，含 0 档案部门便于催办；已停用/未登记但仍有档案引用的编码也会列出。
 */
export async function departmentOverview () {
  const [dicts, rows] = await Promise.all([dictionaryService.all(), query(AGG_SQL)])
  const agg = Object.fromEntries(rows.map(r => [r.departmentCode, r]))
  const blank = {
    fileCount: 0, activeCount: 0, archivedCount: 0, versionCount: 0,
    reviewPendingCount: 0, reviewApprovedCount: 0, reviewRejectedCount: 0,
    totalBytes: 0, lastUpdatedAt: null
  }
  const byCode = Object.fromEntries(dicts.departments.map(d => [d.code, d]))
  const item = (d) => {
    const a = agg[d.code] || blank
    const parent = d.parentCode ? byCode[d.parentCode] : null
    return {
      code: d.code,
      name: d.name,
      parentCode: d.parentCode ?? null,
      level: d.parentCode ? 2 : 1,
      fullName: parent ? `${parent.name} / ${d.name}` : d.name,
      enabled: Boolean(d.enabled),
      sortNo: Number(d.sortNo),
      fileCount: Number(a.fileCount),
      activeCount: Number(a.activeCount),
      archivedCount: Number(a.archivedCount),
      reviewPendingCount: Number(a.reviewPendingCount || 0),
      reviewApprovedCount: Number(a.reviewApprovedCount || 0),
      reviewRejectedCount: Number(a.reviewRejectedCount || 0),
      versionCount: Number(a.versionCount),
      totalBytes: Number(a.totalBytes),
      lastUpdatedAt: iso(a.lastUpdatedAt)
    }
  }

  const departments = dicts.departments.filter(d => d.enabled).map(item)
  // 已停用 / 未登记的部门若有档案，仍要能看到
  for (const d of dicts.departments.filter(x => !x.enabled)) {
    if (agg[d.code]) departments.push(item(d))
  }
  for (const code of Object.keys(agg)) {
    if (!departments.some(d => d.code === code)) {
      departments.push(item({ code, name: `${code}（未登记部门）`, enabled: false, sortNo: 9999 }))
    }
  }

  const sum = (list, key) => list.reduce((n, d) => n + d[key], 0)
  const latest = (list) => list.map(d => d.lastUpdatedAt).filter(Boolean).sort().at(-1) || null
  const rollup = (parent, children) => ({
    ...parent,
    children,
    totalFileCount: sum([parent, ...children], 'fileCount'),
    totalActiveCount: sum([parent, ...children], 'activeCount'),
    totalArchivedCount: sum([parent, ...children], 'archivedCount'),
    totalReviewPendingCount: sum([parent, ...children], 'reviewPendingCount'),
    totalReviewApprovedCount: sum([parent, ...children], 'reviewApprovedCount'),
    totalReviewRejectedCount: sum([parent, ...children], 'reviewRejectedCount'),
    totalVersionCount: sum([parent, ...children], 'versionCount'),
    totalBytesWithChildren: sum([parent, ...children], 'totalBytes'),
    lastUpdatedAtWithChildren: latest([parent, ...children])
  })
  const tree = departments.filter(d => d.level === 1).map(p =>
    rollup(p, departments.filter(c => c.parentCode === p.code))
  )
  // 父级不在字典（或已被删除）的孤立二级部门，挂到 tree 末尾避免丢失
  for (const d of departments.filter(x => x.level === 2)) {
    if (!tree.some(t => t.children.some(c => c.code === d.code))) {
      const pseudo = {
        code: `orphan:${d.parentCode}`, name: `${d.parentCode}（上级未登记）`, parentCode: null, level: 1,
        fullName: `${d.parentCode}（上级未登记）`, enabled: false, sortNo: 9999,
        fileCount: 0, activeCount: 0, archivedCount: 0, versionCount: 0, totalBytes: 0, lastUpdatedAt: null,
        reviewPendingCount: 0, reviewApprovedCount: 0, reviewRejectedCount: 0
      }
      tree.push(rollup(pseudo, [d]))
    }
  }

  return {
    departments,
    tree,
    summary: {
      departmentCount: departments.length,
      primaryCount: departments.filter(d => d.level === 1).length,
      secondaryCount: departments.filter(d => d.level === 2).length,
      departmentsWithFiles: departments.filter(d => d.fileCount > 0).length,
      totalFiles: sum(departments, 'fileCount'),
      totalVersions: sum(departments, 'versionCount'),
      reviewPending: sum(departments, 'reviewPendingCount'),
      reviewApproved: sum(departments, 'reviewApprovedCount'),
      reviewRejected: sum(departments, 'reviewRejectedCount')
    }
  }
}

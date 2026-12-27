import { query } from '../db/index.js'
import { FILE_COLS } from '../repositories/fileRepository.js'
import { fileDto } from './serialize.js'
import { dictionaryService } from './dictionaryService.js'
import { parsePagination } from '../utils/normalize.js'
import { assertDate, assertSort } from '../utils/validate.js'
import { fail } from '../utils/errors.js'
import { REVIEW_STATUSES } from './reviewService.js'

const SELECT = `SELECT ${FILE_COLS},
  lv.size_bytes AS sizeBytes, lv.mime_type AS mimeType, lv.update_note AS latestUpdateNote,
  lv.uploaded_by AS uploadedBy, lv.created_at AS lastUploadedAt,
  (SELECT COUNT(*) FROM file_versions vc WHERE vc.file_id = f.id) AS versionCount
  FROM files f LEFT JOIN file_versions lv ON lv.file_id = f.id AND lv.is_latest = 1`

function buildWhere (p, departmentCodes = []) {
  const where = []
  const args = []
  // status: active(默认) | archived(归档箱) | all
  if (p.status !== 'all') { where.push('f.status = ?'); args.push(p.status || 'active') }
  if (p.reviewStatus) { where.push('f.review_status = ?'); args.push(p.reviewStatus) }
  if (p.keyword) {
    const kw = `%${p.keyword}%`
    where.push(`(f.name LIKE ? OR f.description LIKE ? OR f.created_by LIKE ?
      OR EXISTS (SELECT 1 FROM file_versions vk WHERE vk.file_id = f.id
        AND (vk.update_note LIKE ? OR vk.uploaded_by LIKE ?)))`)
    args.push(kw, kw, kw, kw, kw)
  }
  for (const [key, col] of Object.entries({
    moduleCode: 'f.module_code', phaseCode: 'f.phase_code'
  })) {
    if (p[key]) { where.push(`${col} = ?`); args.push(p[key]) }
  }
  // 按一级部门筛选时展开为「本级 + 所有二级部门」（一二级均可挂文件）
  if (departmentCodes.length) {
    where.push(`f.department_code IN (${departmentCodes.map(() => '?').join(',')})`)
    args.push(...departmentCodes)
  }
  if (p.uploadedBy) { where.push('lv.uploaded_by LIKE ?'); args.push(`%${p.uploadedBy}%`) }
  if (p.updatedFrom) { where.push('f.updated_at >= ?'); args.push(`${p.updatedFrom} 00:00:00`) }
  if (p.updatedTo) { where.push('f.updated_at < DATE_ADD(?, INTERVAL 1 DAY)'); args.push(`${p.updatedTo} 00:00:00`) }
  // status=all 且无其它条件时 where 可能为空，需用恒真条件避免生成 "WHERE " 语法错误
  return { sql: where.length ? where.join(' AND ') : '1=1', args }
}

export async function listFiles (params) {
  const status = params.status || 'active'
  if (!['active', 'archived', 'all'].includes(status)) {
    fail('INVALID_PARAM', 'status 仅支持 active / archived / all')
  }
  if (params.reviewStatus && !REVIEW_STATUSES.includes(String(params.reviewStatus))) {
    fail('INVALID_PARAM', 'reviewStatus 仅支持 pending / approved / rejected')
  }
  await dictionaryService.assertCodes(params)
  assertDate(params.updatedFrom, 'updatedFrom')
  assertDate(params.updatedTo, 'updatedTo')
  const { page, pageSize, offset } = parsePagination(params.page, params.pageSize)
  const orderBy = assertSort(params.sortBy, params.order)
  const departmentCodes = params.departmentCode
    ? await dictionaryService.expandDepartmentCodes(params.departmentCode)
    : []
  const { sql, args } = buildWhere(params, departmentCodes)

  const [rows, countRows, names, totals] = await Promise.all([
    query(`${SELECT} WHERE ${sql} ORDER BY ${orderBy} LIMIT ? OFFSET ?`, [...args, pageSize, offset]),
    query(`SELECT COUNT(*) AS n FROM files f LEFT JOIN file_versions lv ON lv.file_id = f.id AND lv.is_latest = 1 WHERE ${sql}`, args),
    dictionaryService.nameMaps(),
    query(`SELECT COUNT(*) AS fileCount, COALESCE(SUM(f.current_version), 0) AS versionCount,
                  SUM(CASE WHEN f.status = 'active' THEN 1 ELSE 0 END) AS activeCount,
                  SUM(CASE WHEN f.status = 'archived' THEN 1 ELSE 0 END) AS archivedCount,
                  SUM(CASE WHEN f.status = 'active' AND f.review_status = 'pending' THEN 1 ELSE 0 END) AS reviewPending,
                  SUM(CASE WHEN f.status = 'active' AND f.review_status = 'approved' THEN 1 ELSE 0 END) AS reviewApproved,
                  SUM(CASE WHEN f.status = 'active' AND f.review_status = 'rejected' THEN 1 ELSE 0 END) AS reviewRejected
           FROM files f`)
  ])
  const total = Number(countRows[0].n)
  return {
    list: rows.map(r => fileDto(r, names)),
    pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) || 1 },
    summary: {
      filtered: total,
      totalFiles: Number(totals[0].activeCount || 0),
      totalVersions: Number(totals[0].versionCount),
      archived: Number(totals[0].archivedCount || 0),
      reviewPending: Number(totals[0].reviewPending || 0),
      reviewApproved: Number(totals[0].reviewApproved || 0),
      reviewRejected: Number(totals[0].reviewRejected || 0)
    }
  }
}

import { extensionOf } from '../utils/normalize.js'

const iso = (v) => v instanceof Date ? v.toISOString() : (v ?? null)
const num = (v) => v === null || v === undefined ? 0 : Number(v)

/** 列表/详情统一结构，字典名称由调用方注入，避免前端硬编码 */
export function fileDto (row, names = {}) {
  if (!row) return null
  const dto = {
    id: row.id,
    name: row.name,
    extension: extensionOf(row.name),
    description: row.description || '',
    moduleCode: row.moduleCode,
    moduleName: names.module?.[row.moduleCode] || row.moduleCode,
    phaseCode: row.phaseCode,
    phaseName: names.phase?.[row.phaseCode] || row.phaseCode,
    departmentCode: row.departmentCode,
    departmentName: names.departmentFull?.[row.departmentCode] || names.department?.[row.departmentCode] || row.departmentCode,
    departmentShortName: names.department?.[row.departmentCode] || row.departmentCode,
    departmentParentCode: names.departmentParent?.[row.departmentCode] ?? null,
    currentVersion: num(row.currentVersion),
    status: row.status,
    reviewStatus: row.reviewStatus || 'pending',
    reviewReason: row.reviewReason || '',
    reviewRequirement: row.reviewRequirement || '',
    reviewedVersion: row.reviewedVersion === undefined || row.reviewedVersion === null ? null : num(row.reviewedVersion),
    reviewedBy: row.reviewedBy || '',
    reviewedAt: iso(row.reviewedAt),
    createdBy: row.createdBy,
    createdAt: iso(row.createdAt),
    updatedBy: row.updatedBy,
    updatedAt: iso(row.updatedAt)
  }
  if (row.sizeBytes !== undefined) dto.sizeBytes = num(row.sizeBytes)
  if (row.mimeType !== undefined) dto.mimeType = row.mimeType
  if (row.latestUpdateNote !== undefined) dto.latestUpdateNote = row.latestUpdateNote || ''
  if (row.versionCount !== undefined) dto.versionCount = num(row.versionCount)
  if (row.uploadedBy !== undefined) dto.uploadedBy = row.uploadedBy
  if (row.lastUploadedAt !== undefined) dto.lastUploadedAt = iso(row.lastUploadedAt)
  return dto
}

export function versionDto (row, names = {}) {
  if (!row) return null
  return {
    id: row.id,
    fileId: row.fileId,
    versionNo: num(row.versionNo),
    label: `v${num(row.versionNo)}`,
    originalName: row.originalName,
    sizeBytes: num(row.sizeBytes),
    mimeType: row.mimeType,
    checksum: row.checksum,
    updateNote: row.updateNote || '',
    uploadedBy: row.uploadedBy,
    departmentCode: row.departmentCode,
    departmentName: names.departmentFull?.[row.departmentCode] || names.department?.[row.departmentCode] || row.departmentCode,
    departmentShortName: names.department?.[row.departmentCode] || row.departmentCode,
    departmentParentCode: names.departmentParent?.[row.departmentCode] ?? null,
    isLatest: Boolean(row.isLatest),
    createdAt: iso(row.createdAt)
  }
}

import { withTransaction, query } from '../db/index.js'
import { fileRepository } from '../repositories/fileRepository.js'
import { reviewLogRepository } from '../repositories/reviewLogRepository.js'
import { dictionaryService } from './dictionaryService.js'
import { fileDto } from './serialize.js'
import { fail } from '../utils/errors.js'

/** 审核状态：三态流转；pending 亦可由审核员主动重置（撤回结论 / 要求重新审核） */
export const REVIEW_STATUSES = ['pending', 'approved', 'rejected']
const MAX_TEXT = 1000

const cleanText = (v) => String(v ?? '').trim().slice(0, MAX_TEXT)

/**
 * 登记线下审核结论（事务内锁档案行 + 写审核留痕）。
 * - approved：审核通过，清空不通过原因与修改要求；
 * - rejected：必须填写不通过原因 + 修改要求说明；
 * - pending：重新置为待审核（撤回结论），同样清空原因与要求。
 */
export async function setReview (id, payload, user) {
  const status = String(payload?.result || payload?.status || '').trim()
  if (!REVIEW_STATUSES.includes(status)) fail('REVIEW_RESULT_INVALID')
  const reason = cleanText(payload?.reason)
  const requirement = cleanText(payload?.requirement)
  if (status === 'rejected' && (!reason || !requirement)) fail('REVIEW_FIELDS_REQUIRED')

  let logId
  await withTransaction(async (conn) => {
    const row = await fileRepository.findByIdForUpdate(conn, id)
    if (!row) {
      // 归档 / 不存在分开提示，便于审核员知道先恢复再审核
      const any = await fileRepository.findByIdForUpdateAny(conn, id)
      if (any) fail('REVIEW_NOT_ALLOWED')
      fail('FILE_NOT_FOUND')
    }
    const versionNo = Number(row.currentVersion)
    const action = status === 'pending' ? 'reset' : status
    logId = await reviewLogRepository.insert(conn, {
      fileId: id, fileName: row.name, versionNo, action,
      fromStatus: row.reviewStatus || 'pending', toStatus: status,
      reason: status === 'rejected' ? reason : null,
      requirement: status === 'rejected' ? requirement : null,
      operatedBy: user
    })
    await fileRepository.setReview(conn, id, {
      status, reason: status === 'rejected' ? reason : null,
      requirement: status === 'rejected' ? requirement : null, versionNo, user
    })
  })

  const [row, names, log] = await Promise.all([
    fileRepository.findById(id, 'any'),
    dictionaryService.nameMaps(),
    query('SELECT COUNT(*) AS n FROM review_logs WHERE file_id = ?', [id])
  ])
  return {
    file: fileDto(row, names),
    review: {
      logId, status, reviewedBy: user, reviewedVersion: Number(row.currentVersion),
      reason: status === 'rejected' ? reason : '', requirement: status === 'rejected' ? requirement : ''
    },
    historyCount: Number(log[0].n)
  }
}

/** 单档案审核留痕（所有人可查看，便于数据提供部门了解修改要求） */
export async function reviewHistory (id, limit = 100) {
  const row = await fileRepository.findById(id, 'any')
  if (!row) fail('FILE_NOT_FOUND')
  const list = await reviewLogRepository.listByFile(id, Math.min(Math.max(Number(limit) || 100, 1), 200))
  return {
    fileId: id,
    fileName: row.name,
    currentStatus: row.reviewStatus || 'pending',
    currentVersion: Number(row.currentVersion),
    list
  }
}

/** 追加版本自动重置为待审核：在上传事务内调用，与版本记录一起提交 */
export async function logVersionReset (conn, { fileId, fileName, versionNo, user, previousStatus }) {
  await fileRepository.resetReviewOnVersion(conn, fileId)
  return reviewLogRepository.insert(conn, {
    fileId, fileName, versionNo, action: 'upload',
    fromStatus: previousStatus || 'pending', toStatus: 'pending',
    reason: '追加新版本，审核结论自动重置为待审核',
    operatedBy: user
  })
}

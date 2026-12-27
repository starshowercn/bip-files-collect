import { ok } from '../utils/response.js'
import { listFiles } from '../services/queryService.js'
import { createOrAppend, updateMetadata, archive, restore, purge, getDetail } from '../services/fileService.js'
import { versionService } from '../services/versionService.js'
import { setReview, reviewHistory } from '../services/reviewService.js'
import { storageService } from '../services/storageService.js'
import { fail } from '../utils/errors.js'

const asyncWrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)

function sendFile (res, version) {
  const name = version.originalName
  res.setHeader('Content-Type', version.mimeType || 'application/octet-stream')
  res.setHeader('Content-Length', String(version.sizeBytes))
  res.setHeader('Content-Disposition',
    `attachment; filename="fallback${name.includes('.') ? name.slice(name.lastIndexOf('.')) : ''}"; filename*=UTF-8''${encodeURIComponent(name)}`)
  const stream = storageService.createReadStream(version.storedPath)
  stream.on('error', () => {
    if (!res.headersSent) fail(res, 500, 'STORAGE_ERROR', '读取文件失败')
    else res.destroy()
  })
  stream.pipe(res)
}

export const fileController = {
  list: asyncWrap(async (req, res) => ok(res, await listFiles(req.query))),

  detail: asyncWrap(async (req, res) => ok(res, await getDetail(req.params.id))),

  upload: asyncWrap(async (req, res) => {
    const data = await createOrAppend({ file: req.file, body: req.body, user: req.currentUser })
    ok(res, data, data.isNewFile ? '上传成功，已创建新档案 v1' : `上传成功，已生成 ${data.version.label}`)
  }),

  appendVersion: asyncWrap(async (req, res) => {
    const data = await createOrAppend({
      file: req.file, body: req.body, user: req.currentUser, targetFileId: req.params.id
    })
    ok(res, data, `已追加版本 ${data.version.label}`)
  }),

  update: asyncWrap(async (req, res) => {
    ok(res, await updateMetadata(req.params.id, req.body, req.currentUser), '元数据已更新')
  }),

  archive: asyncWrap(async (req, res) => {
    ok(res, await archive(req.params.id, req.currentUser), '已归档，可在归档箱查看与恢复')
  }),

  restore: asyncWrap(async (req, res) => {
    ok(res, await restore(req.params.id, req.currentUser), '档案已恢复到资料台账')
  }),

  purge: asyncWrap(async (req, res) => {
    const data = await purge(req.params.id, req.currentUser)
    ok(res, data, data.storageWarning || '已彻底删除，磁盘文件已移入服务器回收站')
  }),

  download: asyncWrap(async (req, res) => {
    const { version } = await versionService.resolveDownload(req.params.id)
    sendFile(res, version)
  }),

  downloadVersion: asyncWrap(async (req, res) => {
    const { version } = await versionService.resolveDownload(req.params.id, req.params.versionNo)
    sendFile(res, version)
  }),

  /** 审核员/管理员登记线下审核结论 */
  review: asyncWrap(async (req, res) => {
    const data = await setReview(req.params.id, req.body, req.currentUser)
    const label = { approved: '审核通过', rejected: '审核不通过', pending: '已重置为待审核' }[data.review.status]
    ok(res, data, `${data.file.name} · ${label}`)
  }),

  /** 审核留痕：所有人可查看，数据提供部门据此了解不通过原因与修改要求 */
  reviews: asyncWrap(async (req, res) => ok(res, await reviewHistory(req.params.id, req.query.limit)))
}

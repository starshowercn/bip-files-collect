import { Router } from 'express'
import { upload } from '../middleware/upload.js'
import { requireUser, requireAdmin, requireReviewer } from '../middleware/identity.js'
import { fileController } from '../controllers/fileController.js'
import { versionController } from '../controllers/versionController.js'
import { metaController, dictionaryController } from '../controllers/metaController.js'
import { authController } from '../controllers/authController.js'

const r = Router()

// 运维探活：豁免身份（部署脚本 / 监控使用）
r.get('/health', metaController.health)

// 身份与角色登录（管理员 / 文件审核员各一套独立口令）
r.post('/auth/admin-login', requireUser, authController.login)
r.post('/auth/reviewer-login', requireUser, authController.reviewerLogin)
r.get('/auth/me', requireUser, authController.me)
r.post('/auth/admin-logout', requireUser, authController.logout)
r.post('/auth/reviewer-logout', requireUser, authController.reviewerLogout)

// 以下所有业务接口均要求填写上传人
r.use(requireUser)

r.get('/meta/dictionaries', metaController.dictionaries)
r.get('/meta/department-overview', metaController.departmentOverview)
r.get('/meta/revision', metaController.revision)
r.get('/meta/review-summary', metaController.reviewSummary)

// 管理员专属：删除审计与字典维护
r.get('/admin/purge-logs', requireAdmin, metaController.purgeLogs)
r.get('/admin/dictionaries', requireAdmin, dictionaryController.list)
r.post('/admin/dictionaries', requireAdmin, dictionaryController.create)
r.patch('/admin/dictionaries/:id', requireAdmin, dictionaryController.update)
r.delete('/admin/dictionaries/:id', requireAdmin, dictionaryController.remove)

// 文件列表 / 详情 / 上传 / 下载：普通人员可用
r.get('/files', fileController.list)
r.get('/files/:id', fileController.detail)
r.post('/files', upload, fileController.upload)
r.get('/files/:id/download', fileController.download)

// 管理员专属：元数据编辑、归档、恢复、彻底删除
r.patch('/files/:id', requireAdmin, fileController.update)
r.delete('/files/:id', requireAdmin, fileController.archive)
r.delete('/files/:id/permanent', requireAdmin, fileController.purge)
r.post('/files/:id/restore', requireAdmin, fileController.restore)

// 审核状态：查看留痕所有人可用，登记结论仅审核员/管理员
r.get('/files/:id/reviews', fileController.reviews)
r.patch('/files/:id/review', requireReviewer, fileController.review)

// 版本链：查看/下载所有人，追加版本属于上传权限
r.get('/files/:id/versions', versionController.list)
r.get('/files/:id/versions/:versionNo', versionController.detail)
r.get('/files/:id/versions/:versionNo/download', fileController.downloadVersion)
r.post('/files/:id/versions', upload, fileController.appendVersion)

export default r

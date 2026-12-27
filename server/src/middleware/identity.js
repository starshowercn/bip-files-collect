import { AppError } from '../utils/errors.js'

/** 所有业务接口要求填写上传人；健康检查等运维探活路由豁免 */
export function requireUser (req, _res, next) {
  if (!req.currentUser) return next(new AppError('USER_REQUIRED'))
  next()
}

/** 归档/恢复/彻底删除/元数据编辑/字典维护仅管理员 */
export function requireAdmin (req, _res, next) {
  if (!req.isAdmin) return next(new AppError('ADMIN_REQUIRED'))
  next()
}

/** 登记审核结论：审核员或管理员（管理员自动具备审核权限） */
export function requireReviewer (req, _res, next) {
  if (!req.canReview) return next(new AppError('REVIEWER_REQUIRED'))
  next()
}

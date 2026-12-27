import crypto from 'node:crypto'
import { authService } from '../services/authService.js'

/**
 * 请求上下文：requestId 贯穿日志与响应。
 * 上传人必填（X-User-Name，前端 encodeURIComponent 后传递，不再回退 anonymous）；
 * 管理员/审核员令牌验签通过后注入 req.role，角色完全由服务端判定，前端不可伪造。
 */
export function requestContext (req, res, next) {
  req.requestId = req.get('X-Request-Id') || crypto.randomUUID()
  const raw = (req.get('X-User-Name') || '').trim()
  let user = raw
  try { user = decodeURIComponent(raw) } catch { /* 非编码值直接使用 */ }
  req.currentUser = user.trim().slice(0, 64)
  const adminRole = authService.verify(req.get('X-Admin-Token'), req.currentUser, 'admin')
  const reviewerRole = authService.verify(req.get('X-Reviewer-Token'), req.currentUser, 'reviewer')
  req.isAdmin = adminRole === 'admin'
  req.isReviewer = reviewerRole === 'reviewer'
  // 管理员自动具备审核权限
  req.canReview = req.isAdmin || req.isReviewer
  req.role = req.isAdmin ? 'admin' : (req.isReviewer ? 'reviewer' : 'user')
  res.setHeader('X-Request-Id', req.requestId)
  next()
}

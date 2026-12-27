import crypto from 'node:crypto'
import { config } from '../config/index.js'
import { fail } from '../utils/errors.js'

/**
 * 轻量角色鉴权：口令换取 HMAC-SHA256 签名令牌（无状态、无需会话表）。
 * 角色：admin（管理员）、reviewer（文件审核员）、user（普通人员，无令牌）。
 * 令牌 payload = {u:上传人, r:角色, exp:过期时间戳, p:该角色口令指纹}，
 * 验签时同时校验角色、姓名绑定与口令指纹，因此令牌不能被他人借用、改口令后立即失效。
 */
const sign = (payload) =>
  crypto.createHmac('sha256', config.auth.adminSecret).update(payload).digest('base64url')

// 角色口令指纹写入 payload：修改任一角色口令后，该角色已签发的旧令牌立即失效
const pwdTag = (role) =>
  crypto.createHash('sha256')
    .update(`${role}:${role === 'reviewer' ? config.auth.reviewerPassword : config.auth.adminPassword}`)
    .digest('hex').slice(0, 16)

const passwordOf = (role) => role === 'reviewer' ? config.auth.reviewerPassword : config.auth.adminPassword

export const authService = {
  /** role: 'admin' | 'reviewer' */
  login (role, password, user) {
    const expected = passwordOf(role)
    const isReviewer = role === 'reviewer'
    if (!expected) fail(isReviewer ? 'REVIEWER_DISABLED' : 'ADMIN_DISABLED',
      `尚未配置${isReviewer ? '审核员' : '管理员'}口令，请联系部署人员`)
    if (String(password || '') !== expected) fail(isReviewer ? 'REVIEWER_PASSWORD_INVALID' : 'ADMIN_PASSWORD_INVALID')
    const exp = Date.now() + config.auth.tokenTtlHours * 3600 * 1000
    const payload = Buffer.from(JSON.stringify({ u: user, r: role, exp, p: pwdTag(role) })).toString('base64url')
    return {
      token: `${payload}.${sign(payload)}`,
      expiresAt: new Date(exp).toISOString(),
      role,
      user
    }
  },

  /** 校验成功返回角色字符串，失败返回 null */
  verify (token, user, expectedRole = null) {
    if (!token || typeof token !== 'string' || !user) return null
    const [payload, sig] = token.split('.')
    if (!payload || !sig) return null
    const expected = sign(payload)
    if (sig.length !== expected.length) return null
    try {
      if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null
      const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
      if (!['admin', 'reviewer'].includes(data.r)) return null
      if (expectedRole && data.r !== expectedRole) return null
      if (data.u !== user || data.p !== pwdTag(data.r) || Number(data.exp) <= Date.now()) return null
      return data.r
    } catch { return null }
  },

  me (user, role) {
    const isAdmin = role === 'admin'
    // 管理员自动具备审核权限；审核员仅有审核与下载权限
    const canReview = isAdmin || role === 'reviewer'
    return {
      user,
      isAdmin,
      isReviewer: role === 'reviewer',
      role,
      permissions: {
        view: true,
        upload: true,
        review: canReview,
        archive: isAdmin,
        restore: isAdmin,
        purge: isAdmin,
        editMetadata: isAdmin,
        manageDictionaries: isAdmin,
        viewPurgeLogs: isAdmin
      }
    }
  }
}

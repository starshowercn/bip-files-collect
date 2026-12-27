import { ok } from '../utils/response.js'
import { authService } from '../services/authService.js'

const asyncWrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)

export const authController = {
  login: asyncWrap(async (req, res) => {
    ok(res, authService.login('admin', req.body?.password, req.currentUser), '管理员登录成功')
  }),

  reviewerLogin: asyncWrap(async (req, res) => {
    ok(res, authService.login('reviewer', req.body?.password, req.currentUser), '审核员登录成功')
  }),

  me: asyncWrap(async (req, res) => {
    ok(res, authService.me(req.currentUser, req.role))
  }),

  /** 令牌无状态，退出由前端清除本地存储即可 */
  logout: asyncWrap(async (_req, res) => ok(res, { loggedOut: true }, '已退出管理员模式')),
  reviewerLogout: asyncWrap(async (_req, res) => ok(res, { loggedOut: true }, '已退出审核员模式'))
}

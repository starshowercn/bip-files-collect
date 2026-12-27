import type { ApiEnvelope } from './types'

const USER_KEY = 'bip-user'
const TOKEN_KEY = 'bip-admin-token'
const EXP_KEY = 'bip-admin-exp'
const REVIEW_TOKEN_KEY = 'bip-reviewer-token'
const REVIEW_EXP_KEY = 'bip-reviewer-exp'

export const getUserName = () => localStorage.getItem(USER_KEY) || ''
export const setUserName = (name: string) => localStorage.setItem(USER_KEY, name)

/** 按有效期读取角色令牌，过期自动清理 */
function tokenWithExp (tokenKey: string, expKey: string) {
  const exp = Number(localStorage.getItem(expKey) || 0)
  if (!exp || Date.now() >= exp) {
    localStorage.removeItem(tokenKey)
    localStorage.removeItem(expKey)
    return ''
  }
  return localStorage.getItem(tokenKey) || ''
}
function saveToken (tokenKey: string, expKey: string, token: string, expiresAt: string) {
  localStorage.setItem(tokenKey, token)
  localStorage.setItem(expKey, String(new Date(expiresAt).getTime()))
}

export const getAdminToken = () => tokenWithExp(TOKEN_KEY, EXP_KEY)
export const setAdminToken = (token: string, expiresAt: string) => saveToken(TOKEN_KEY, EXP_KEY, token, expiresAt)
export const clearAdminToken = () => { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(EXP_KEY) }

export const getReviewerToken = () => tokenWithExp(REVIEW_TOKEN_KEY, REVIEW_EXP_KEY)
export const setReviewerToken = (token: string, expiresAt: string) => saveToken(REVIEW_TOKEN_KEY, REVIEW_EXP_KEY, token, expiresAt)
export const clearReviewerToken = () => { localStorage.removeItem(REVIEW_TOKEN_KEY); localStorage.removeItem(REVIEW_EXP_KEY) }

/** 统一注入身份头：上传人必填（中文需编码），管理员/审核员令牌按有效期自动带上 */
function withAuth (init?: RequestInit): RequestInit {
  const headers = new Headers(init?.headers)
  if (!headers.has('X-User-Name')) {
    const user = getUserName()
    if (user) headers.set('X-User-Name', encodeURIComponent(user))
  }
  const adminToken = getAdminToken()
  if (adminToken) headers.set('X-Admin-Token', adminToken)
  const reviewerToken = getReviewerToken()
  if (reviewerToken) headers.set('X-Reviewer-Token', reviewerToken)
  return { ...init, headers }
}

export class ApiError extends Error {
  code: string
  requestId: string
  status: number
  constructor (code: string, message: string, status: number, requestId = '') {
    super(message)
    this.code = code
    this.status = status
    this.requestId = requestId
  }
}

async function parse<T> (res: Response): Promise<T> {
  let body: ApiEnvelope<T> | null = null
  try { body = await res.json() } catch { /* 非 JSON 响应 */ }
  if (!res.ok || (body && body.code !== 0)) {
    throw new ApiError(String(body?.code ?? `HTTP_${res.status}`), body?.message || `请求失败 (${res.status})`, res.status, body?.requestId)
  }
  return (body as ApiEnvelope<T>).data
}

export async function request<T> (url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, withAuth(init))
  return parse<T>(res)
}

export function jsonRequest<T> (url: string, method: string, body?: unknown): Promise<T> {
  return request<T>(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  })
}

/** 下载：先取 blob 以便识别错误码，再由浏览器保存，避免 JSON 错误被当作文件下载 */
export async function downloadFile (url: string): Promise<string> {
  const res = await fetch(url, withAuth())
  if (!res.ok) {
    let body: ApiEnvelope<null> | null = null
    try { body = await res.json() } catch { /* ignore */ }
    throw new ApiError(String(body?.code ?? `HTTP_${res.status}`), body?.message || '下载失败', res.status, body?.requestId)
  }
  const blob = await res.blob()
  const cd = res.headers.get('Content-Disposition') || ''
  const m = cd.match(/filename\*=UTF-8''([^;]+)/)
  const filename = m ? decodeURIComponent(m[1]) : 'download'
  const a = document.createElement('a')
  const href = URL.createObjectURL(blob)
  a.href = href
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(href), 3000)
  return filename
}

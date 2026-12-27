import { AppError, ERROR_CODES } from '../utils/errors.js'
import { fail } from '../utils/response.js'

export function notFound (req, _res, next) {
  next(new AppError('INVALID_PARAM', `接口不存在：${req.method} ${req.path}`))
}

export function errorHandler (err, req, res, _next) {
  let e = err
  const isMulter = err?.name === 'MulterError' || String(err?.code || '').startsWith('LIMIT_')
  if (isMulter) {
    e = err.code === 'LIMIT_FILE_SIZE'
      ? new AppError('FILE_TOO_LARGE')
      : new AppError('INVALID_PARAM', `上传失败：${err.message}`)
  }
  if (!(e instanceof AppError)) {
    if (e?.code === 'ER_DUP_ENTRY') e = new AppError('SCOPE_CONFLICT', '同名域已存在或版本号冲突')
    else e = new AppError('INTERNAL_ERROR')
  }
  if (e.http >= 500 || req.get('X-Debug') === '1') {
    console.error(`[${req.requestId}] ${req.method} ${req.originalUrl} -> ${e.code}`, err)
  }
  fail(res, e.http, e.code, e.message, e.details)
}

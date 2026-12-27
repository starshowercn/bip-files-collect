/** 业务错误码表：code -> { http, message } */
export const ERROR_CODES = {
  OK: { http: 200, message: 'ok' },
  INVALID_PARAM: { http: 400, message: '请求参数不合法' },
  MISSING_FILE: { http: 400, message: '未收到上传文件' },
  FILE_NOT_FOUND: { http: 404, message: '文件档案不存在或已归档' },
  VERSION_NOT_FOUND: { http: 404, message: '指定版本不存在' },
  DICTIONARY_NOT_FOUND: { http: 404, message: '字典项不存在' },
  DICTIONARY_CODE_EXISTS: { http: 409, message: '该分类下编码已存在' },
  DICTIONARY_TYPE_INVALID: { http: 400, message: '字典类型不合法' },
  DICTIONARY_IN_USE: { http: 409, message: '该字典项已被文件引用，请停用而非删除' },
  DICTIONARY_HAS_CHILDREN: { http: 409, message: '该一级部门下存在二级部门，请先处理二级部门' },
  SCOPE_CONFLICT: { http: 409, message: '同名域已存在，不能重复建档' },
  FILE_NOT_ARCHIVED: { http: 409, message: '仅已归档的档案可以彻底删除' },
  USER_REQUIRED: { http: 401, message: '请先填写上传人后再操作' },
  ADMIN_REQUIRED: { http: 403, message: '该操作仅管理员可执行，请先登录管理员' },
  ADMIN_PASSWORD_INVALID: { http: 401, message: '管理员口令错误' },
  ADMIN_DISABLED: { http: 503, message: '尚未配置管理员口令' },
  REVIEWER_REQUIRED: { http: 403, message: '该操作仅文件审核员或管理员可执行，请先登录审核员' },
  REVIEWER_PASSWORD_INVALID: { http: 401, message: '审核员口令错误' },
  REVIEWER_DISABLED: { http: 503, message: '尚未配置审核员口令' },
  REVIEW_RESULT_INVALID: { http: 400, message: '审核结论仅支持 approved / rejected / pending' },
  REVIEW_FIELDS_REQUIRED: { http: 400, message: '审核不通过时必须填写不通过原因与修改要求说明' },
  REVIEW_NOT_ALLOWED: { http: 409, message: '仅资料台账中的在档文件可审核，归档文件请先恢复' },
  FILE_TOO_LARGE: { http: 413, message: '文件超过大小上限' },
  UNSUPPORTED_TYPE: { http: 415, message: '不允许上传该类型文件' },
  STORAGE_ERROR: { http: 500, message: '文件存储读写失败' },
  INTERNAL_ERROR: { http: 500, message: '服务内部错误' }
}

export class AppError extends Error {
  constructor (code, message, details = null) {
    const meta = ERROR_CODES[code] || ERROR_CODES.INTERNAL_ERROR
    super(message || meta.message)
    this.name = 'AppError'
    this.code = code
    this.http = meta.http
    this.details = details
  }
}

export const fail = (code, message, details) => { throw new AppError(code, message, details) }

import multer from 'multer'
import path from 'node:path'
import crypto from 'node:crypto'
import { config, ensureDirs } from '../config/index.js'
import { extensionOf } from '../utils/normalize.js'
import { AppError } from '../utils/errors.js'

ensureDirs()

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, config.storage.tmpDir),
  filename: (_req, _file, cb) => cb(null, `${crypto.randomUUID()}.upload`)
})

export const upload = multer({
  storage,
  // multer/busboy 默认按 latin1 解析 filename，中文文件名会乱码；统一按 UTF-8 解析
  defParamCharset: 'utf8',
  limits: { fileSize: config.upload.maxBytes, files: 1 },
  fileFilter: (_req, file, cb) => {
    const ext = extensionOf(file.originalname)
    if (config.upload.blockedExtensions.includes(ext)) {
      return cb(new AppError('UNSUPPORTED_TYPE', `不允许上传 ${ext || '该'} 类型文件`))
    }
    if (!file.originalname || file.originalname.trim() === '') {
      return cb(new AppError('INVALID_PARAM', '文件名为空'))
    }
    cb(null, true)
  }
}).single('file')

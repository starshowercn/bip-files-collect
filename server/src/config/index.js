import dotenv from 'dotenv'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.resolve(__dirname, '../../.env') })

const root = path.resolve(__dirname, '../..')

export const config = {
  port: Number(process.env.PORT || 8080),
  host: process.env.HOST || '0.0.0.0',
  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'bipfiles',
    password: process.env.DB_PASSWORD || '',
    name: process.env.DB_NAME || 'bip_files'
  },
  storage: {
    dataDir: process.env.DATA_DIR || path.join(root, 'data'),
    get blobsDir () { return path.join(this.dataDir, 'blobs') },
    get tmpDir () { return path.join(this.dataDir, 'tmp') },
    get trashDir () { return path.join(this.dataDir, 'trash') }
  },
  webDist: process.env.WEB_DIST || path.resolve(root, '../web/dist'),
  upload: {
    maxBytes: Number(process.env.MAX_FILE_SIZE || 50 * 1024 * 1024),
    blockedExtensions: (process.env.BLOCKED_EXTENSIONS || '.exe,.bat,.cmd,.sh,.dll,.msi,.scr,.com,.pif,.js,.jar')
      .split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
  },
  defaultUser: process.env.DEFAULT_USER || 'anonymous',
  auth: {
    // 管理员口令：未配置时管理员登录入口关闭（普通人员只读+上传）
    adminPassword: process.env.ADMIN_PASSWORD || '',
    // 文件审核员口令：独立于管理员，仅可下载线下审核并在线登记审核结论
    reviewerPassword: process.env.REVIEWER_PASSWORD || '',
    // 令牌签名密钥，部署脚本首次生成后固定保存在服务器 .env，避免每次部署使已登录令牌失效
    adminSecret: process.env.ADMIN_SECRET || 'dev-only-secret-change-me',
    tokenTtlHours: Number(process.env.ADMIN_TOKEN_TTL_HOURS || 8)
  }
}

export function ensureDirs () {
  fs.mkdirSync(config.storage.blobsDir, { recursive: true })
  fs.mkdirSync(config.storage.tmpDir, { recursive: true })
  fs.mkdirSync(config.storage.trashDir, { recursive: true })
}

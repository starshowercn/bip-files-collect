import { Client } from 'ssh2'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

/**
 * 加载部署配置。仓库只提供不含口令的 deploy.config.example.json；
 * 真实口令由部署者在本机指定，优先级：环境变量 > deploy.config.local.json
 * > deploy.config.json（本机私有，已 gitignore） > deploy.config.example.json。
 *
 * 可用环境变量：BIP_DEPLOY_HOST / BIP_SSH_USER / BIP_SSH_PASSWORD /
 * BIP_ADMIN_PASSWORD / BIP_REVIEWER_PASSWORD / BIP_DB_HOST / BIP_DB_PORT /
 * BIP_DB_USER / BIP_DB_PASSWORD / BIP_DB_NAME。
 */
const ROOT_ENV = {
  host: 'BIP_DEPLOY_HOST', user: 'BIP_SSH_USER', password: 'BIP_SSH_PASSWORD',
  adminPassword: 'BIP_ADMIN_PASSWORD', reviewerPassword: 'BIP_REVIEWER_PASSWORD'
}
const DB_ENV = {
  host: 'BIP_DB_HOST', port: 'BIP_DB_PORT', user: 'BIP_DB_USER',
  password: 'BIP_DB_PASSWORD', name: 'BIP_DB_NAME'
}

export function loadConfig (file = path.join(__dirname, 'deploy.config.json')) {
  const example = path.join(__dirname, 'deploy.config.example.json')
  if (!fs.existsSync(file) && !fs.existsSync(example)) {
    throw new Error('缺少部署配置：请复制 deploy.config.example.json 为 deploy.config.json 并填写口令')
  }
  const cfg = JSON.parse(fs.readFileSync(fs.existsSync(file) ? file : example, 'utf8'))
  const local = path.join(__dirname, 'deploy.config.local.json')
  if (fs.existsSync(local)) Object.assign(cfg, JSON.parse(fs.readFileSync(local, 'utf8')))
  for (const [key, env] of Object.entries(ROOT_ENV)) {
    if (process.env[env]) cfg[key] = process.env[env]
  }
  cfg.db = cfg.db || {}
  for (const [key, env] of Object.entries(DB_ENV)) {
    if (process.env[env]) cfg.db[key] = key === 'port' ? Number(process.env[env]) : process.env[env]
  }
  if (!cfg.password) {
    throw new Error('未指定 SSH 口令：请设置环境变量 BIP_SSH_PASSWORD，或在本机 deploy/deploy.config.json 的 password 中填写（该文件不入库）')
  }
  return cfg
}

export function connect (cfg) {
  return new Promise((resolve, reject) => {
    const conn = new Client()
    conn.on('ready', () => resolve(conn))
    conn.on('error', reject)
    conn.connect({
      host: cfg.host,
      port: cfg.port || 22,
      username: cfg.user,
      password: cfg.password,
      readyTimeout: 20000,
      keepaliveInterval: 10000
    })
  })
}

export function exec (conn, command, { onData } = {}) {
  return new Promise((resolve, reject) => {
    conn.exec(command, (err, stream) => {
      if (err) return reject(err)
      let stdout = ''
      let stderr = ''
      stream.on('close', (code) => resolve({ code, stdout, stderr }))
      stream.on('data', (d) => { stdout += d.toString(); onData?.(d.toString(), 'out') })
      stream.stderr.on('data', (d) => { stderr += d.toString(); onData?.(d.toString(), 'err') })
    })
  })
}

export function sftp (conn) {
  return new Promise((resolve, reject) => {
    conn.sftp((err, s) => err ? reject(err) : resolve(s))
  })
}

const wrap = (s, method, ...args) => new Promise((resolve, reject) => {
  s[method](...args, (err, data) => err ? reject(err) : resolve(data))
})

export async function mkdirp (s, remotePath) {
  const parts = remotePath.split('/').filter(Boolean)
  let cur = ''
  for (const p of parts) {
    cur += '/' + p
    try { await wrap(s, 'stat', cur) } catch { await wrap(s, 'mkdir', cur) }
  }
}

export async function uploadFile (s, local, remote) {
  await mkdirp(s, path.posix.dirname(remote))
  await wrap(s, 'fastPut', local, remote)
}

const IGNORE = new Set(['node_modules', '.git', 'data', 'dist', '.workbuddy', '.env'])

export async function uploadDir (s, localDir, remoteDir, ignore = IGNORE) {
  await mkdirp(s, remoteDir)
  const entries = fs.readdirSync(localDir, { withFileTypes: true })
  let count = 0
  for (const e of entries) {
    if (ignore.has(e.name)) continue
    const local = path.join(localDir, e.name)
    const remote = path.posix.join(remoteDir, e.name)
    if (e.isDirectory()) count += await uploadDir(s, local, remote, ignore)
    else { await uploadFile(s, local, remote); count++ }
  }
  return count
}

#!/usr/bin/env node
/**
 * 跨平台裸机一键部署脚本（Windows / Linux / macOS）
 *
 * 前置条件：机器已安装 Node.js 22 LTS（脚本自身用 Node 运行）与 npm。
 * 其余步骤全部自动完成：安装 MySQL 8.4 → 建库账号 → 生成 .env → 安装依赖 /
 * 建表 / 种子 / 前端构建 → 配置开机自启 → 启动服务 → 健康检查。
 *
 * 用法：
 *   node deploy/bare-metal-setup.mjs [options]
 *   --app-dir=<path>            应用根目录，默认脚本上级目录（项目根）
 *   --port=<n>                 HTTP 端口，默认 8080（用 80 需管理员/root）
 *   --host=<addr>              监听地址，默认 0.0.0.0；反代模式可设 127.0.0.1
 *   --db-user=<name>           MySQL 应用账号，默认 bipfiles
 *   --db-name=<name>           数据库名，默认 bip_files
 *   --db-password=<pwd>        应用账号口令，缺省随机生成（只打印一次）
 *   --db-root-password=<pwd>   MySQL root 口令（Windows 通常需要；Linux/macOS 多不需要）
 *   --admin-password=<pwd>     管理员口令，缺省随机生成
 *   --reviewer-password=<pwd>  审核员口令，缺省随机生成
 *   --skip-service             不配置开机自启，只后台启动一次
 *   --dry-run                  仅打印将要执行的命令，不做任何改动
 *   --help                     显示帮助
 *
 * 说明：所有步骤幂等，已完成的会自动跳过；不会覆盖 server/data、不会覆盖已有
 * ADMIN_SECRET，也不会清理任何档案数据。完整方案见 docs/BARE_METAL_DEPLOY.md。
 */
import { spawnSync, spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const IS_WIN = process.platform === 'win32'
const IS_MAC = process.platform === 'darwin'
const IS_LINUX = process.platform === 'linux'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

const C = { reset: '\x1b[0m', dim: '\x1b[2m', green: '\x1b[32m', yellow: '\x1b[33m', red: '\x1b[31m', cyan: '\x1b[36m' }
const color = (s, c) => process.stdout.isTTY ? `${c}${s}${C.reset}` : s
const log = (s) => console.log(s)
const step = (s) => log(`\n=== ${s} ===`)
const ok = (s) => log(`  ${color('OK  ', C.green)} ${s}`)
const skip = (s) => log(`  ${color('SKIP', C.yellow)} ${s}`)
const warn = (s) => log(`  ${color('WARN', C.yellow)} ${s}`)
function die (s) { log(`\n${color('[FAILED] ' + s, C.red)}`); process.exit(1) }

// ────────────────────────────── 参数解析 ──────────────────────────────
const argv = process.argv.slice(2)
const opt = (name, def) => {
  const hit = argv.find(a => a.startsWith(`--${name}=`))
  return hit ? hit.slice(name.length + 3) : def
}
const flag = (name) => argv.includes(`--${name}`)
if (flag('help')) { console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0]); process.exit(0) }

const DRY_RUN = flag('dry-run')
const APP_DIR = path.resolve(opt('app-dir', path.resolve(__dirname, '..')))
const PORT = Number(opt('port', 8080))
const HOST = opt('host', '0.0.0.0')
const DB_USER = opt('db-user', 'bipfiles')
const DB_NAME = opt('db-name', 'bip_files')
const DB_ROOT_PWD = opt('db-root-password', '')
const DB_PWD = opt('db-password', '')
const ADMIN_PWD = opt('admin-password', '')
const REVIEWER_PWD = opt('reviewer-password', '')
const SKIP_SERVICE = flag('skip-service')
const SERVER_DIR = path.join(APP_DIR, 'server')
const WEB_DIR = path.join(APP_DIR, 'web')
const LOG_DIR = path.join(APP_DIR, 'logs')
const ENV_FILE = path.join(SERVER_DIR, '.env')
const SUDO = IS_LINUX && process.getuid?.() !== 0 ? 'sudo ' : ''

for (const [k, v] of [['db-user', DB_USER], ['db-name', DB_NAME]]) {
  if (!/^[A-Za-z0-9_]+$/.test(v)) die(`--${k} 只允许字母、数字、下划线`)
}
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) die('--port 必须是 1-65535 的整数')

// ────────────────────────────── 执行封装 ──────────────────────────────
const mask = (s) => s.replace(/(--db-(root-)?password=|--admin-password=|--reviewer-password=)\S+/g, '$1<hidden>')

/** 执行一条命令；--dry-run 时只打印不执行 */
function run (cmd, opts = {}) {
  log(`  ${color('$', C.dim)} ${mask(cmd)}${opts.cwd ? `  (cwd=${opts.cwd})` : ''}`)
  if (DRY_RUN) return { ok: true, stdout: '' }
  const r = spawnSync(cmd, {
    shell: true, cwd: opts.cwd, encoding: 'utf8', input: opts.input,
    env: opts.env ? { ...process.env, ...opts.env } : process.env,
    maxBuffer: 20 * 1024 * 1024, windowsHide: true
  })
  const out = `${r.stdout || ''}${r.stderr || ''}`
  if (r.status !== 0) {
    if (opts.allowFail) { warn(`命令返回 ${r.status}（可继续）: ${out.trim().slice(-300)}`); return { ok: false, stdout: out } }
    die(`命令失败 (${r.status})：${mask(cmd)}\n${out.slice(-1500)}`)
  }
  if (opts.verbose && out.trim()) log(out.trim().split('\n').map(l => `    ${l}`).join('\n'))
  return { ok: true, stdout: r.stdout || '' }
}
/** 只读探测：成功返回 stdout，失败返回 null（--dry-run 恒返回 null） */
function probe (cmd, env) {
  if (DRY_RUN) return null
  const r = spawnSync(cmd, {
    shell: true, encoding: 'utf8', windowsHide: true,
    env: env ? { ...process.env, ...env } : process.env
  })
  return r.status === 0 ? (r.stdout || '').trim() : null
}
const runIn = (cwd, cmd, opts = {}) => run(cmd, { ...opts, cwd })
const ps = (cmd) => `powershell -NoProfile -NonInteractive -Command "${cmd.replace(/"/g, '\\"')}"`
const slash = (p) => p.replace(/\\/g, '/')

// ────────────────────────────── 平台识别 ──────────────────────────────
function platformInfo () {
  if (IS_WIN) return { name: 'Windows', pkg: 'winget', service: 'NSSM / 任务计划程序' }
  if (IS_MAC) return { name: 'macOS', pkg: 'Homebrew', service: 'launchd' }
  if (IS_LINUX) {
    let os = ''
    try { os = fs.readFileSync('/etc/os-release', 'utf8') } catch { /* 忽略 */ }
    const id = (os.match(/^ID=(.+)$/m)?.[1] || '').replace(/"/g, '')
    const like = (os.match(/^ID_LIKE=(.+)$/m)?.[1] || '')
    const apt = /debian|ubuntu/.test(`${id} ${like}`)
    return {
      name: `Linux(${id || 'unknown'})`, pkg: apt ? 'apt' : 'dnf/yum',
      apt, service: 'systemd'
    }
  }
  die(`不支持的操作系统：${process.platform}`)
}
const PF = platformInfo()

/** 定位 mysql 客户端可执行文件 */
function mysqlBin () {
  if (IS_WIN) {
    const base = 'C:\\Program Files\\MySQL'
    if (fs.existsSync(base)) {
      for (const d of fs.readdirSync(base)) {
        const p = path.join(base, d, 'bin', 'mysql.exe')
        if (fs.existsSync(p)) return `"${p}"`
      }
    }
    return 'mysql'
  }
  if (IS_MAC) {
    const prefix = probe('brew --prefix mysql@8.4')
    if (prefix) return `"${prefix}/bin/mysql"`
  }
  return 'mysql'
}
/** 构造 root 连接命令；口令通过 MYSQL_PWD 传递，不出现在命令行 */
function rootMysql (extra) {
  const env = DB_ROOT_PWD ? { MYSQL_PWD: DB_ROOT_PWD } : {}
  const sudoPrefix = IS_LINUX && !DB_ROOT_PWD ? SUDO : ''
  const hostArg = IS_WIN ? '-h 127.0.0.1' : ''
  return { cmd: `${sudoPrefix}${mysqlBin()} -u root ${hostArg} ${extra || ''}`.trim(), env }
}
function appMysql (extra) {
  return { cmd: `${mysqlBin()} -u ${DB_USER} -h 127.0.0.1 ${DB_NAME} ${extra || ''}`.trim(), env: { MYSQL_PWD: DB_PWD_FINAL } }
}

let DB_PWD_FINAL = DB_PWD
let ADMIN_PWD_FINAL = ADMIN_PWD
let REVIEWER_PWD_FINAL = REVIEWER_PWD

// ────────────────────────────── 1. 前置检查 ──────────────────────────────
step(`1/8 前置检查（${PF.name} / ${PF.pkg} / ${PF.service}）`)
log(`  应用根目录: ${APP_DIR}`)
log(`  运行模式: ${DRY_RUN ? 'DRY-RUN（不执行）' : '实际部署'}；HTTP ${HOST}:${PORT}`)
const nodeVer = process.versions.node
const major = Number(nodeVer.split('.')[0])
if (major < 20) die(`Node.js 版本过低 (${nodeVer})，请安装 22 LTS`)
ok(`Node.js ${nodeVer}${major === 22 ? '（项目验证版本）' : '（非 22 LTS，请回归验证）'}`)
if (!fs.existsSync(path.join(SERVER_DIR, 'package.json')) || !fs.existsSync(path.join(WEB_DIR, 'package.json'))) {
  die(`未在 ${APP_DIR} 下找到 server/ 与 web/，请用 --app-dir 指定项目根目录`)
}
ok('项目源码结构完整')
if (!DRY_RUN) fs.mkdirSync(LOG_DIR, { recursive: true })
if (IS_WIN && !DRY_RUN) {
  const admin = probe(ps("([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)"))
  if (admin && !/True/i.test(admin)) warn('当前不是管理员权限，安装 MySQL/NSSM 服务可能需要「以管理员身份运行」')
}
if (!IS_WIN && SUDO && !DRY_RUN && !probe('sudo -n true')) warn('当前非 root 且 sudo 需要口令，安装阶段可能提示输入密码')

// ────────────────────────────── 2. 安装与启动 MySQL ──────────────────────────────
step('2/8 安装 MySQL 8.4 LTS 并启动服务')
let ver = probe(`${mysqlBin()} --version`)
if (ver && /8\.4\./.test(ver)) skip(`已安装：${ver.split('\n')[0]}`)
else {
  if (IS_WIN) run('winget install -e --id Oracle.MySQL --silent --accept-package-agreements --accept-source-agreements')
  else if (IS_MAC) run('brew install mysql@8.4')
  else if (PF.apt) run(`${SUDO}DEBIAN_FRONTEND=noninteractive apt-get update -qq && ${SUDO}DEBIAN_FRONTEND=noninteractive apt-get install -y mysql-server`)
  else {
    const r = run(`${SUDO}dnf install -y mysql-server`, { allowFail: true })
    if (!r.ok) run(`${SUDO}dnf install -y @mysql:8.4 || ${SUDO}yum install -y mysql-community-server`)
  }
  ver = probe(`${mysqlBin()} --version`)
  if (!DRY_RUN && !ver) die('未找到 mysql 客户端，请按 docs/BARE_METAL_DEPLOY.md 第 2 节手工安装 MySQL 8.4')
  if (ver && !/8\.4\./.test(ver)) warn(`检测到 ${ver.split('\n')[0]}；项目在 MySQL 8.4 LTS 验证，建议改用 8.4`)
  ok(DRY_RUN ? 'DRY-RUN：MySQL 安装命令已列出' : 'MySQL 安装完成')
}

if (IS_WIN) {
  run(ps("Get-Service -Name 'MySQL*' | Start-Service"), { allowFail: true })
} else if (IS_MAC) {
  run('brew services start mysql@8.4')
} else {
  const svc = PF.apt ? 'mysql' : 'mysqld'
  run(`${SUDO}systemctl enable --now ${svc}`, { allowFail: true })
}

// 等待数据库就绪（最多 60 秒）
if (!DRY_RUN) {
  let ready = false
  for (let i = 0; i < 30; i++) {
    const q = rootMysql('-e "SELECT 1"')
    if (probe(q.cmd, q.env) !== null) { ready = true; break }
    if (i === 0 && !DB_ROOT_PWD && IS_WIN) warn('root 连接失败时请用 --db-root-password=<口令> 重试')
    await sleep(2000)
  }
  if (!ready) die('MySQL 未在 60 秒内就绪；请检查服务状态与 root 口令（--db-root-password）')
  ok('MySQL 服务已就绪')
} else skip('DRY-RUN 跳过就绪探测')

// ────────────────────────────── 3. 建库与应用账号 ──────────────────────────────
step('3/8 创建数据库与应用账号')
if (!DB_PWD_FINAL) DB_PWD_FINAL = crypto.randomBytes(12).toString('base64url')
if (!ADMIN_PWD_FINAL) ADMIN_PWD_FINAL = crypto.randomBytes(9).toString('base64url')
if (!REVIEWER_PWD_FINAL) REVIEWER_PWD_FINAL = crypto.randomBytes(9).toString('base64url')

const sql = [
  `CREATE DATABASE IF NOT EXISTS ${DB_NAME} DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`,
  `CREATE USER IF NOT EXISTS '${DB_USER}'@'localhost' IDENTIFIED BY '${DB_PWD_FINAL}';`,
  `CREATE USER IF NOT EXISTS '${DB_USER}'@'127.0.0.1' IDENTIFIED BY '${DB_PWD_FINAL}';`,
  `GRANT ALL PRIVILEGES ON ${DB_NAME}.* TO '${DB_USER}'@'localhost';`,
  `GRANT ALL PRIVILEGES ON ${DB_NAME}.* TO '${DB_USER}'@'127.0.0.1';`,
  'FLUSH PRIVILEGES;'
].join('\n')
log(`  ${color('$', C.dim)} ${rootMysql('').cmd} < init-bip.sql (SQL 含口令，内容不打印)`)
if (!DRY_RUN) {
  const q = rootMysql('')
  const r = spawnSync(q.cmd, { shell: true, input: sql, encoding: 'utf8', env: { ...process.env, ...q.env }, windowsHide: true })
  if (r.status !== 0) die(`建库失败：${`${r.stdout || ''}${r.stderr || ''}`.slice(-1000)}`)
  const check = appMysql('-e "SELECT VERSION()"')
  if (probe(check.cmd, check.env) === null) die('应用账号连接失败，请检查 MySQL 账号 host 与口令')
}
ok(DRY_RUN ? 'DRY-RUN：建库 SQL 已列出' : `数据库 ${DB_NAME} / 账号 ${DB_USER}@localhost,127.0.0.1 就绪（幂等）`)

// ────────────────────────────── 4. 生成 .env ──────────────────────────────
step('4/8 生成 server/.env')
const existing = new Map()
if (fs.existsSync(ENV_FILE)) {
  for (const line of fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z_]+)=(.*)$/)
    if (m) existing.set(m[1], m[2])
  }
}
const secret = existing.get('ADMIN_SECRET') || crypto.randomBytes(32).toString('hex')
const envMap = {
  PORT: String(PORT), HOST,
  DB_HOST: '127.0.0.1', DB_PORT: '3306', DB_USER, DB_PASSWORD: DB_PWD_FINAL, DB_NAME,
  DATA_DIR: slash(path.join(SERVER_DIR, 'data')),
  WEB_DIST: slash(path.join(WEB_DIR, 'dist')),
  MAX_FILE_SIZE: '52428800',
  BLOCKED_EXTENSIONS: '.exe,.bat,.cmd,.sh,.dll,.msi,.scr,.com,.pif,.js,.jar',
  DEFAULT_USER: 'anonymous',
  ADMIN_PASSWORD: ADMIN_PWD_FINAL,
  REVIEWER_PASSWORD: REVIEWER_PWD_FINAL,
  ADMIN_TOKEN_TTL_HOURS: '8',
  ADMIN_SECRET: secret,
  SEED_DEMO: '0'
}
const merged = { ...Object.fromEntries(existing), ...envMap }
const envText = Object.entries(merged).map(([k, v]) => `${k}=${v}`).join('\n') + '\n'
log(`  写入 ${ENV_FILE}（${Object.keys(merged).length} 项；ADMIN_SECRET ${existing.get('ADMIN_SECRET') ? '保留原值' : '新生成'}）`)
if (!DRY_RUN) {
  fs.writeFileSync(ENV_FILE, envText, 'utf8')
  if (!IS_WIN) fs.chmodSync(ENV_FILE, 0o600)
}
ok('运行时配置就绪')

// ────────────────────────────── 5. 依赖 / 建表 / 种子 / 构建 ──────────────────────────────
step('5/8 安装依赖、建表、种子数据与前端构建')
runIn(SERVER_DIR, 'npm install --omit=dev')
runIn(SERVER_DIR, 'npm run init-db', { verbose: true })
runIn(SERVER_DIR, 'npm run seed', { verbose: true })
runIn(WEB_DIR, 'npm install')
runIn(WEB_DIR, 'npm run build', { verbose: true })
if (!DRY_RUN && !fs.existsSync(path.join(WEB_DIR, 'dist', 'index.html'))) die('前端构建未生成 web/dist/index.html')
ok('后端与前端产物就绪')

// ────────────────────────────── 6. 开机自启 ──────────────────────────────
step('6/8 配置开机自启与进程守护')
let serviceReady = false
if (SKIP_SERVICE) skip('--skip-service：跳过服务化')
else if (IS_LINUX) {
  const unit = `[Unit]
Description=BIP Files Server (Express)
After=network-online.target ${PF.apt ? 'mysql.service' : 'mysqld.service'}
Wants=network-online.target ${PF.apt ? 'mysql.service' : 'mysqld.service'}

[Service]
Type=simple
User=${SUDO ? (process.env.USER || 'root') : 'root'}
WorkingDirectory=${SERVER_DIR}
ExecStart="${process.execPath}" src/server.js
Restart=always
RestartSec=5
StandardOutput=append:${path.join(LOG_DIR, 'out.log')}
StandardError=append:${path.join(LOG_DIR, 'err.log')}

[Install]
WantedBy=multi-user.target
`
  const target = '/etc/systemd/system/bip-files.service'
  log(`  写入 ${target}`)
  if (!DRY_RUN) {
    const r = run(`${SUDO}tee ${target} >/dev/null`, { input: unit, allowFail: true })
    if (r.ok) {
      run(`${SUDO}systemctl daemon-reload`)
      run(`${SUDO}systemctl enable --now bip-files`, { allowFail: true })
      serviceReady = true
    } else warn('无法写入 systemd unit（权限不足？）；改用后台进程方式启动')
  } else serviceReady = true
} else if (IS_MAC) {
  const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>cn.bip.files</string>
  <key>ProgramArguments</key>
  <array><string>${process.execPath}</string><string>${path.join(SERVER_DIR, 'src', 'server.js')}</string></array>
  <key>WorkingDirectory</key><string>${SERVER_DIR}</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>${path.join(LOG_DIR, 'out.log')}</string>
  <key>StandardErrorPath</key><string>${path.join(LOG_DIR, 'err.log')}</string>
</dict>
</plist>
`
  const target = path.join(process.env.HOME || '', 'Library/LaunchAgents/cn.bip.files.plist')
  log(`  写入 ${target}`)
  if (!DRY_RUN) {
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, plist, 'utf8')
    run('launchctl unload ' + JSON.stringify(target), { allowFail: true })
    run('launchctl load ' + JSON.stringify(target), { allowFail: true })
    serviceReady = true
  } else serviceReady = true
} else {
  const nssm = ['C:\\Tools\\nssm\\win64\\nssm.exe', 'nssm'].find(p => p === 'nssm' ? (DRY_RUN || probe('where nssm') !== null) : fs.existsSync(p))
  if (!nssm) warn('未找到 NSSM；请按 docs/BARE_METAL_DEPLOY.md 6.4 节安装 NSSM 或用任务计划程序，本次改用后台进程启动')
  else {
    const n = nssm === 'nssm' ? 'nssm' : `"${nssm}"`
    run(`${n} install bip-files "${process.execPath}" "${path.join(SERVER_DIR, 'src', 'server.js')}"`, { allowFail: true })
    run(`${n} set bip-files AppDirectory "${SERVER_DIR}"`, { allowFail: true })
    run(`${n} set bip-files AppStdout "${path.join(LOG_DIR, 'out.log')}"`, { allowFail: true })
    run(`${n} set bip-files AppStderr "${path.join(LOG_DIR, 'err.log')}"`, { allowFail: true })
    run(`${n} set bip-files AppRotateFiles 1`, { allowFail: true })
    run(`${n} set bip-files Start SERVICE_AUTO_START`, { allowFail: true })
    run(`${n} start bip-files`, { allowFail: true })
    serviceReady = true
  }
}

// ────────────────────────────── 7. 启动 ──────────────────────────────
step('7/8 启动服务')
if (DRY_RUN) skip('DRY-RUN 跳过启动')
else if (serviceReady) ok('已交由服务管理器启动')
else {
  // 无服务管理器时后台启动一次（日志写入 logs/out.log / err.log）
  const out = fs.openSync(path.join(LOG_DIR, 'out.log'), 'a')
  const err = fs.openSync(path.join(LOG_DIR, 'err.log'), 'a')
  const child = spawn(process.execPath, ['src/server.js'], { cwd: SERVER_DIR, detached: true, stdio: ['ignore', out, err], windowsHide: true })
  child.unref()
  ok(`已后台启动（pid ${child.pid}）；重启后需重新执行本脚本或配置服务`)
}

// ────────────────────────────── 8. 验收 ──────────────────────────────
step('8/8 健康检查')
if (!DRY_RUN) {
  const base = `http://127.0.0.1:${PORT}`
  let healthy = false
  for (let i = 0; i < 20; i++) {
    try {
      const r = await fetch(`${base}/api/health`)
      if (r.ok && (await r.json()).data?.status === 'UP') { healthy = true; break }
    } catch { /* 等待启动 */ }
    await sleep(1000)
  }
  if (!healthy) die(`服务未在 20 秒内就绪，请查看 ${path.join(LOG_DIR, 'err.log')}`)
  ok('GET /api/health → UP')
  const html = await (await fetch(`${base}/`)).text()
  if (!html.includes('name="copyright"')) die('页面入口未返回前端构建产物，检查 WEB_DIST 配置')
  ok('GET / → 前端页面（含权属声明元数据）')
  const dict = await (await fetch(`${base}/api/meta/dictionaries`, { headers: { 'X-User-Name': 'setup-check' } })).json()
  if (dict.code !== 0) die('字典接口异常：' + JSON.stringify(dict).slice(0, 300))
  ok('GET /api/meta/dictionaries → 字典可读')
} else skip('DRY-RUN 跳过健康检查')

// ────────────────────────────── 结果 ──────────────────────────────
log(`\n${color('=== 部署完成 ===', C.green)}`)
log(`  访问地址    http://${HOST === '0.0.0.0' ? '<本机IP>' : HOST}:${PORT}/`)
log(`  配置文件    ${ENV_FILE}`)
log(`  数据目录    ${path.join(SERVER_DIR, 'data')}（blobs / tmp / trash）`)
log(`  日志目录    ${LOG_DIR}`)
if (DRY_RUN) log('  本次为 --dry-run，未做任何改动')
else {
  if (!DB_PWD) log(`  MySQL 应用账号口令（随机生成，仅显示一次）：${DB_PWD_FINAL}`)
  if (!ADMIN_PWD) log(`  管理员口令（随机生成，仅显示一次）：${ADMIN_PWD_FINAL}`)
  if (!REVIEWER_PWD) log(`  审核员口令（随机生成，仅显示一次）：${REVIEWER_PWD_FINAL}`)
  log('  请妥善保存以上口令，它们已写入 server/.env；首次访问需填写上传人。')
  log('  后续运维、备份与故障排查见 docs/BARE_METAL_DEPLOY.md。')
}

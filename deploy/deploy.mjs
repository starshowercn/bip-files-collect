import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadConfig, connect, exec, sftp, uploadDir } from './ssh.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')
const cfg = loadConfig()
const conn = await connect(cfg)
const s = await sftp(conn)
const log = (x) => process.stdout.write(x)

async function run (name, cmd, { soft = false } = {}) {
  log(`\n>>> ${name}\n`)
  const r = await exec(conn, cmd, { onData: (d) => log(d) })
  if (r.stdout && !r.stdout.startsWith('>>>')) log(r.stdout)
  if (r.stderr.trim()) log('stderr: ' + r.stderr.trim().slice(-600) + '\n')
  if (r.code !== 0 && !soft) { log(`[FAILED] ${name} exit=${r.code}\n`); conn.end(); process.exit(1) }
  return r
}

log(`\n=== 部署到 ${cfg.host}:${cfg.remoteDir} ===\n`)

log('>>> 上传后端源码\n')
const n1 = await uploadDir(s, path.join(root, 'server'), `${cfg.remoteDir}/server`)
log(`    ${n1} 个文件\n`)

log('>>> 上传前端构建产物\n')
const n2 = await uploadDir(s, path.join(root, 'web', 'dist'), `${cfg.remoteDir}/web/dist`, new Set())
log(`    ${n2} 个文件\n`)

await run('写入后端 .env', `OLD_SECRET=$(grep '^ADMIN_SECRET=' ${cfg.remoteDir}/server/.env 2>/dev/null | cut -d= -f2- || true)
[ -n "$OLD_SECRET" ] || OLD_SECRET=$(openssl rand -hex 32)
cat > ${cfg.remoteDir}/server/.env <<'ENV'
PORT=${cfg.serverPort}
HOST=127.0.0.1
DB_HOST=${cfg.db.host}
DB_PORT=${cfg.db.port}
DB_USER=${cfg.db.user}
DB_PASSWORD=${cfg.db.password}
DB_NAME=${cfg.db.name}
DATA_DIR=${cfg.remoteDir}/server/data
WEB_DIST=${cfg.remoteDir}/web/dist
DEFAULT_USER=anonymous
SEED_DEMO=${cfg.seedDemoFiles === false ? 0 : 1}
ADMIN_PASSWORD=${cfg.adminPassword}
REVIEWER_PASSWORD=${cfg.reviewerPassword || ''}
ADMIN_TOKEN_TTL_HOURS=8
ENV
echo "ADMIN_SECRET=$OLD_SECRET" >> ${cfg.remoteDir}/server/.env
chmod 600 ${cfg.remoteDir}/server/.env`)

await run('安装后端依赖', `cd ${cfg.remoteDir}/server && npm install --omit=dev --silent`)
await run('建表（幂等）', `cd ${cfg.remoteDir}/server && npm run init-db`)
await run('初始化默认字典与演示数据（幂等）', `cd ${cfg.remoteDir}/server && npm run seed`)
await run('启动 / 重启服务', `cd ${cfg.remoteDir}/server && (pm2 delete bip-files >/dev/null 2>&1 || true) && pm2 start src/server.js --name bip-files --time && pm2 save`)
await run('等待服务就绪', `for i in $(seq 1 20); do curl -sf http://127.0.0.1:${cfg.serverPort}/api/health && break; sleep 1; done`)
await run('接口冒烟验证', `echo "--- health ---"; curl -s http://127.0.0.1:${cfg.serverPort}/api/health; echo; echo "--- dictionaries ---"; curl -s -H 'X-User-Name: deploy-check' http://127.0.0.1:${cfg.serverPort}/api/meta/dictionaries | head -c 300; echo; echo "--- files ---"; curl -s -H 'X-User-Name: deploy-check' "http://127.0.0.1:${cfg.serverPort}/api/files?pageSize=2" | head -c 500; echo; echo "--- nginx ---"; curl -s -o /dev/null -w "HTTP %{http_code}\\n" http://127.0.0.1:${cfg.webPort}/; curl -s -o /dev/null -w "API %{http_code}\\n" http://127.0.0.1:${cfg.webPort}/api/health`)

log(`\n=== 部署完成：http://${cfg.host}/ ===\n`)
conn.end()

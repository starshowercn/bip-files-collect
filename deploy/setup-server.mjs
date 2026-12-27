import { loadConfig, connect, exec } from './ssh.mjs'

const cfg = loadConfig()
const conn = await connect(cfg)
const log = (s) => process.stdout.write(s)

const steps = [
  ['安装 Node.js / MySQL / nginx', `DEBIAN_FRONTEND=noninteractive apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq nodejs npm mysql-server nginx`],
  ['校验版本', `node -v; npm -v; mysql --version; nginx -v`],
  ['启动 MySQL 与 nginx', `systemctl enable --now mysql nginx; systemctl is-active mysql; systemctl is-active nginx`],
  ['创建应用目录', `mkdir -p ${cfg.remoteDir}/data/blobs ${cfg.remoteDir}/server/data/blobs`],
  ['初始化数据库账号', `mysql -u root -e "CREATE DATABASE IF NOT EXISTS ${cfg.db.name} DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; CREATE USER IF NOT EXISTS '${cfg.db.user}'@'127.0.0.1' IDENTIFIED BY '${cfg.db.password}'; CREATE USER IF NOT EXISTS '${cfg.db.user}'@'localhost' IDENTIFIED BY '${cfg.db.password}'; GRANT ALL PRIVILEGES ON ${cfg.db.name}.* TO '${cfg.db.user}'@'127.0.0.1'; GRANT ALL PRIVILEGES ON ${cfg.db.name}.* TO '${cfg.db.user}'@'localhost'; FLUSH PRIVILEGES;"`],
  ['配置 nginx 反向代理', `cat > /etc/nginx/sites-available/bip-files <<'NGINX'\nserver {\n    listen ${cfg.webPort} default_server;\n    server_name _;\n    client_max_body_size 100m;\n    location / {\n        proxy_pass http://127.0.0.1:${cfg.serverPort};\n        proxy_http_version 1.1;\n        proxy_set_header Host \\$host;\n        proxy_set_header X-Real-IP \\$remote_addr;\n        proxy_set_header X-Forwarded-For \\$proxy_add_x_forwarded_for;\n        proxy_set_header X-Forwarded-Proto \\$scheme;\n        proxy_read_timeout 300s;\n    }\n}\nNGINX\nrm -f /etc/nginx/sites-enabled/default; ln -sf /etc/nginx/sites-available/bip-files /etc/nginx/sites-enabled/bip-files; nginx -t && systemctl reload nginx`],
  ['安装进程守护 pm2', `npm install -g pm2 --silent`]
]

for (const [name, cmd] of steps) {
  log(`\n>>> ${name}\n`)
  const r = await exec(conn, cmd, { onData: (d) => log(d) })
  if (r.code !== 0) {
    log(`\n[FAILED] ${name} exit=${r.code}\n${r.stdout.slice(-2000)}\n${r.stderr.slice(-2000)}\n`)
    conn.end()
    process.exit(1)
  }
  if (r.stdout) log(r.stdout)
  if (r.stderr.trim()) log('stderr: ' + r.stderr.trim().slice(-800) + '\n')
}
log('\n=== 服务器环境就绪 ===\n')
conn.end()

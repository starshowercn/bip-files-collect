import { loadConfig, connect, exec } from './ssh.mjs'
const cfg = loadConfig()
const conn = await connect(cfg)
const cmd = `echo "=== OS ==="; cat /etc/os-release 2>/dev/null | head -4; echo "=== ARCH ==="; uname -m; echo "=== NODE ==="; node -v 2>/dev/null || echo no-node; npm -v 2>/dev/null || echo no-npm; echo "=== MYSQL ==="; (mysql --version 2>/dev/null || mariadb --version 2>/dev/null) || echo no-mysql-client; (systemctl is-active mysqld 2>/dev/null || systemctl is-active mariadb 2>/dev/null || echo no-service); echo "=== NGINX ==="; nginx -v 2>&1 || echo no-nginx; echo "=== PM2 ==="; pm2 -v 2>/dev/null || echo no-pm2; echo "=== DOCKER ==="; docker -v 2>/dev/null || echo no-docker; echo "=== PORTS ==="; (ss -lntp 2>/dev/null || netstat -lntp 2>/dev/null) | head -25; echo "=== DIR ==="; ls -la /opt 2>/dev/null; echo "=== NET ==="; curl -s -m 4 ifconfig.me 2>/dev/null || echo no-internet`
const r = await exec(conn, cmd)
console.log(r.stdout)
if (r.stderr.trim()) console.log('STDERR:', r.stderr.trim().slice(0, 1000))
console.log('exit:', r.code)
conn.end()

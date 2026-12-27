import { loadConfig, connect, exec } from './ssh.mjs'
const cfg = loadConfig()
const conn = await connect(cfg)
const r = await exec(conn, `mysql -u root ${cfg.db.name} -e "SELECT f.id, f.name, f.status, f.current_version AS ver, f.created_by AS creator, f.created_at FROM files f ORDER BY f.created_at;"`)
console.log(r.stdout); if (r.stderr.trim()) console.log('STDERR', r.stderr)
conn.end()

import { loadConfig, connect, exec } from './ssh.mjs'
const cfg = loadConfig()
const conn = await connect(cfg)
const r = await exec(conn, `mysql -u root ${cfg.db.name} -e "SELECT id,name,status,current_version,created_by,created_at FROM files; SELECT id,file_id,version_no,uploaded_by FROM file_versions;"; echo '--- blobs ---'; find ${cfg.remoteDir}/server/data/blobs -type f | head -20; echo '--- api ---'; curl -s "http://127.0.0.1:${cfg.serverPort}/api/files?status=all" | head -c 400`)
console.log(r.stdout); if (r.stderr.trim()) console.log('STDERR', r.stderr)
conn.end()

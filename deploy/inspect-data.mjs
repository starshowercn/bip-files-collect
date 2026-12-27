import { loadConfig, connect, exec } from './ssh.mjs'
const cfg = loadConfig()
const conn = await connect(cfg)
const r = await exec(conn, `echo "=== DB ==="; mysql -u root ${cfg.db.name} -e "SELECT (SELECT COUNT(*) FROM files) AS files, (SELECT COUNT(*) FROM file_versions) AS versions, (SELECT COUNT(*) FROM dictionaries) AS dicts; SELECT status, COUNT(*) AS n FROM files GROUP BY status;"; echo "=== BLOBS ==="; find ${cfg.remoteDir}/server/data/blobs -type f | wc -l; du -sh ${cfg.remoteDir}/server/data/blobs; echo "=== TOP DIRS ==="; find ${cfg.remoteDir}/server/data/blobs -mindepth 1 -maxdepth 1 -type d | wc -l; echo "=== TMP ==="; find ${cfg.remoteDir}/server/data/tmp -type f | wc -l; echo "=== API ==="; curl -s "http://127.0.0.1:${cfg.serverPort}/api/files?pageSize=1" | head -c 260`)
console.log(r.stdout); if (r.stderr.trim()) console.log('STDERR', r.stderr)
conn.end()

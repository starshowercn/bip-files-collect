import { loadConfig, connect, exec } from './ssh.mjs'
const cfg = loadConfig()
const conn = await connect(cfg)
const r = await exec(conn, `set -e
mysql -u root ${cfg.db.name} -e "DELETE FROM files;"
find ${cfg.remoteDir}/server/data/blobs -mindepth 1 -delete
find ${cfg.remoteDir}/server/data/tmp -mindepth 1 -delete
echo "=== AFTER DB ==="
mysql -u root ${cfg.db.name} -e "SELECT (SELECT COUNT(*) FROM files) AS files, (SELECT COUNT(*) FROM file_versions) AS versions, (SELECT COUNT(*) FROM dictionaries) AS dicts;"
echo "=== AFTER BLOBS ==="
echo "files=$(find ${cfg.remoteDir}/server/data/blobs -type f | wc -l) dirs=$(find ${cfg.remoteDir}/server/data/blobs -mindepth 1 | wc -l) size=$(du -sh ${cfg.remoteDir}/server/data/blobs | cut -f1)"
echo "=== API ==="
curl -s "http://127.0.0.1:${cfg.serverPort}/api/files" | head -c 300; echo
curl -s "http://127.0.0.1:${cfg.serverPort}/api/health"; echo
curl -s -o /dev/null -w "nginx HTTP %{http_code}\\n" http://127.0.0.1:${cfg.webPort}/
echo "=== PM2 ==="
pm2 status bip-files | tail -4`)
console.log(r.stdout); if (r.stderr.trim()) console.log('STDERR', r.stderr)
conn.end()

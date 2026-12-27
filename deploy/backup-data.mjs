import { loadConfig, connect, exec } from './ssh.mjs'
const cfg = loadConfig()
const conn = await connect(cfg)
const r = await exec(conn, `set -e
D=${cfg.remoteDir}/backup/$(date +%Y%m%d_%H%M%S)
mkdir -p "$D"
mysqldump --single-transaction --routines -u root ${cfg.db.name} > "$D/bip_files.sql"
tar czf "$D/blobs.tar.gz" -C ${cfg.remoteDir}/server/data blobs
echo "BACKUP_DIR=$D"
ls -lh "$D"
echo "SQL_LINES=$(wc -l < "$D/bip_files.sql")"
echo "BLOB_FILES=$(tar tzf "$D/blobs.tar.gz" | grep -c 'blobs/.*/v')"
`)
console.log(r.stdout); if (r.stderr.trim()) console.log('STDERR', r.stderr)
conn.end()

import { loadConfig, connect, exec } from './ssh.mjs'
const cfg = loadConfig()
const conn = await connect(cfg)
const r = await exec(conn, `mysql -u root ${cfg.db.name} -e "SELECT id,type,code,name,sort_no,enabled FROM dictionaries WHERE type='module' ORDER BY id;" ; echo '--- restore org if missing ---'; mysql -u root ${cfg.db.name} -e "INSERT INTO dictionaries (id,type,code,name,sort_no,enabled) SELECT 1,'module','org','组织与人员',10,1 FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM dictionaries WHERE code='org' AND type='module'); SELECT (SELECT COUNT(*) FROM dictionaries) AS dicts, (SELECT COUNT(*) FROM files) AS files, (SELECT COUNT(*) FROM file_versions) AS versions;" ; echo '--- after ---'; mysql -u root ${cfg.db.name} -e "SELECT id,type,code,name FROM dictionaries WHERE type='module' ORDER BY sort_no;"`)
console.log(r.stdout); if (r.stderr.trim()) console.log('STDERR', r.stderr)
conn.end()

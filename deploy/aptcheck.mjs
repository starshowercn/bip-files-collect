import { loadConfig, connect, exec } from './ssh.mjs'
const conn = await connect(loadConfig())
const r = await exec(conn, 'apt-cache policy nodejs mysql-server nginx | head -40')
console.log(r.stdout, r.stderr)
conn.end()

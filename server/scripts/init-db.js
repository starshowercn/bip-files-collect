import { initSchema, closePool } from '../src/db/index.js'
import { config } from '../src/config/index.js'

const n = await initSchema()
console.log(`[init-db] 已执行 ${n} 条 DDL，数据库 ${config.db.host}:${config.db.port}/${config.db.name}`)
await closePool()

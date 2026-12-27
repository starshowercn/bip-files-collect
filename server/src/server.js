import { createApp } from './app.js'
import { config, ensureDirs } from './config/index.js'
import { initSchema, closePool } from './db/index.js'

ensureDirs()
await initSchema()

const app = createApp()
const server = app.listen(config.port, config.host, () => {
  console.log(`[bip-files] 服务已启动 http://${config.host}:${config.port}`)
  console.log(`[bip-files] 数据库 ${config.db.host}:${config.db.port}/${config.db.name}`)
  console.log(`[bip-files] 文件仓库 ${config.storage.blobsDir}`)
})

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => {
    server.close()
    await closePool()
    process.exit(0)
  })
}

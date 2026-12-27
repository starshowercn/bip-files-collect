import express from 'express'
import fs from 'node:fs'
import path from 'node:path'
import { config } from './config/index.js'
import { requestContext } from './middleware/requestContext.js'
import { notFound, errorHandler } from './middleware/errorHandler.js'
import routes from './routes/index.js'

export function createApp () {
  const app = express()
  app.disable('x-powered-by')
  app.use(express.json({ limit: '1mb' }))
  app.use(express.urlencoded({ extended: true }))
  app.use(requestContext)

  app.use('/api', routes)
  app.use('/api', notFound)

  // 生产模式：由 Express 直接托管前端构建产物，单端口部署，前端用相对 /api 无需感知服务器 IP
  if (fs.existsSync(path.join(config.webDist, 'index.html'))) {
    app.use(express.static(config.webDist))
    app.get('*', (_req, res) => res.sendFile(path.join(config.webDist, 'index.html')))
  } else {
    app.get('/', (_req, res) => res.json({ code: 0, message: '后端已启动，前端构建产物未找到', data: { api: '/api/health' } }))
  }

  app.use(errorHandler)
  return app
}

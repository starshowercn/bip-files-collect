import { ok } from '../utils/response.js'
import { dictionaryService } from '../services/dictionaryService.js'
import { departmentOverview } from '../services/departmentService.js'
import { revision } from '../services/revisionService.js'
import { purgeLogRepository } from '../repositories/purgeLogRepository.js'
import { reviewLogRepository } from '../repositories/reviewLogRepository.js'

const asyncWrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)

export const metaController = {
  dictionaries: asyncWrap(async (_req, res) => ok(res, await dictionaryService.all())),
  departmentOverview: asyncWrap(async (_req, res) => ok(res, await departmentOverview())),
  revision: asyncWrap(async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    ok(res, await revision())
  }),
  reviewSummary: asyncWrap(async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    ok(res, await reviewLogRepository.summary())
  }),
  purgeLogs: asyncWrap(async (req, res) => {
    const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 100)
    ok(res, { list: await purgeLogRepository.list(limit), limit })
  }),
  health: asyncWrap(async (_req, res) => ok(res, { status: 'UP', service: 'bip-files-server', version: '1.0.0' }))
}

export const dictionaryController = {
  list: asyncWrap(async (req, res) => ok(res, await dictionaryService.list(req.query.type))),
  create: asyncWrap(async (req, res) => ok(res, await dictionaryService.create(req.body), '字典项已创建')),
  update: asyncWrap(async (req, res) => ok(res, await dictionaryService.update(req.params.id, req.body), '字典项已更新')),
  remove: asyncWrap(async (req, res) => ok(res, await dictionaryService.remove(req.params.id), '字典项已删除'))
}

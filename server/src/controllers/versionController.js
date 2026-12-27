import { ok } from '../utils/response.js'
import { versionService } from '../services/versionService.js'

const asyncWrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)

export const versionController = {
  list: asyncWrap(async (req, res) => ok(res, await versionService.list(req.params.id))),
  detail: asyncWrap(async (req, res) => ok(res, await versionService.detail(req.params.id, req.params.versionNo)))
}

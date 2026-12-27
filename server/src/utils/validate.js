import { fail } from './errors.js'

export function requireFields (obj, fields) {
  const missing = fields.filter(k => obj?.[k] === undefined || obj?.[k] === null || String(obj[k]).trim() === '')
  if (missing.length) fail('INVALID_PARAM', `缺少必填参数：${missing.join(', ')}`, { missing })
}

export function assertDate (value, label) {
  if (value === undefined || value === null || value === '') return
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value)) || Number.isNaN(Date.parse(String(value)))) {
    fail('INVALID_PARAM', `${label} 格式应为 YYYY-MM-DD`)
  }
}

export function assertSort (sortBy, order) {
  const allowed = { updatedAt: 'f.updated_at', name: 'f.name', currentVersion: 'f.current_version', createdAt: 'f.created_at' }
  const col = allowed[sortBy] || allowed.updatedAt
  const dir = String(order || '').toLowerCase() === 'asc' ? 'ASC' : 'DESC'
  return `${col} ${dir}, f.id DESC`
}

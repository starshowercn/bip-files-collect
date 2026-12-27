import { query } from '../db/index.js'

const iso = (v) => v instanceof Date ? v.toISOString() : (v ?? null)

const toDto = (r) => ({
  id: Number(r.id),
  fileId: r.fileId,
  fileName: r.fileName,
  versionNo: Number(r.versionNo),
  versionLabel: `v${Number(r.versionNo)}`,
  action: r.action,
  fromStatus: r.fromStatus || null,
  toStatus: r.toStatus,
  reason: r.reason || '',
  requirement: r.requirement || '',
  operatedBy: r.operatedBy,
  createdAt: iso(r.createdAt)
})

const COLS = `id, file_id AS fileId, file_name AS fileName, version_no AS versionNo,
  action, from_status AS fromStatus, to_status AS toStatus, reason, requirement,
  operated_by AS operatedBy, created_at AS createdAt`

export const reviewLogRepository = {
  async insert (conn, log) {
    const [res] = await conn.execute(
      `INSERT INTO review_logs (file_id, file_name, version_no, action, from_status, to_status,
        reason, requirement, operated_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(3))`,
      [log.fileId, log.fileName, log.versionNo, log.action, log.fromStatus || null,
        log.toStatus, log.reason || null, log.requirement || null, log.operatedBy]
    )
    return Number(res.insertId)
  },

  async listByFile (fileId, limit = 100) {
    const rows = await query(
      `SELECT ${COLS} FROM review_logs WHERE file_id = ? ORDER BY id DESC LIMIT ?`, [fileId, limit]
    )
    return rows.map(toDto)
  },

  async findById (conn, id) {
    const [rows] = await conn.execute(`SELECT ${COLS} FROM review_logs WHERE id = ?`, [id])
    return rows[0] ? toDto(rows[0]) : null
  },

  /** 审核概览：在档档案按状态统计，用于看板与自动刷新提示 */
  async summary () {
    const rows = await query(
      `SELECT review_status AS status, COUNT(*) AS n FROM files WHERE status = 'active' GROUP BY review_status`
    )
    const out = { pending: 0, approved: 0, rejected: 0 }
    for (const r of rows) if (r.status in out) out[r.status] = Number(r.n)
    return out
  }
}

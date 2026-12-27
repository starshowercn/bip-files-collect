import { query } from '../db/index.js'

const COLS = `id, file_id AS fileId, name, module_code AS moduleCode, phase_code AS phaseCode,
  department_code AS departmentCode, description, version_count AS versionCount,
  total_bytes AS totalBytes, trash_path AS trashPath, deleted_by AS deletedBy, deleted_at AS deletedAt`

export const purgeLogRepository = {
  /** 事务内写入删除审计，返回自增 ID */
  async insert (conn, log) {
    const [r] = await conn.execute(
      `INSERT INTO purge_logs (file_id, name, module_code, phase_code, department_code,
        description, version_count, total_bytes, trash_path, deleted_by, meta_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
      [log.fileId, log.name, log.moduleCode, log.phaseCode, log.departmentCode,
        log.description || '', log.versionCount, log.totalBytes, log.deletedBy,
        JSON.stringify(log.meta || {})]
    )
    return Number(r.insertId)
  },

  /** 磁盘回收站目录落定后回填路径 */
  async setTrashPath (id, trashPath) {
    await query('UPDATE purge_logs SET trash_path = ? WHERE id = ?', [trashPath, id])
  },

  async list (limit = 20) {
    const rows = await query(`SELECT ${COLS} FROM purge_logs ORDER BY id DESC LIMIT ?`, [limit])
    return rows.map(r => ({ ...r, deletedAt: r.deletedAt?.toISOString?.() ?? r.deletedAt }))
  }
}

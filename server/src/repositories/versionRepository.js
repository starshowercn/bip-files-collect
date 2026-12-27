import { query } from '../db/index.js'

export const VERSION_COLS = `v.id, v.file_id AS fileId, v.version_no AS versionNo,
  v.original_name AS originalName, v.stored_path AS storedPath, v.size_bytes AS sizeBytes,
  v.mime_type AS mimeType, v.checksum, v.update_note AS updateNote,
  v.uploaded_by AS uploadedBy, v.department_code AS departmentCode,
  v.is_latest AS isLatest, v.created_at AS createdAt`

export const versionRepository = {
  listByFile (fileId) {
    return query(`SELECT ${VERSION_COLS} FROM file_versions v WHERE v.file_id = ? ORDER BY v.version_no DESC`, [fileId])
  },

  async findByNo (fileId, versionNo) {
    const rows = await query(`SELECT ${VERSION_COLS} FROM file_versions v WHERE v.file_id = ? AND v.version_no = ?`,
      [fileId, versionNo])
    return rows[0] || null
  },

  async findLatest (fileId) {
    const rows = await query(`SELECT ${VERSION_COLS} FROM file_versions v WHERE v.file_id = ? AND v.is_latest = 1`, [fileId])
    return rows[0] || null
  },

  async maxVersionNo (conn, fileId) {
    const [rows] = await conn.execute('SELECT COALESCE(MAX(version_no), 0) AS n FROM file_versions WHERE file_id = ?', [fileId])
    return Number(rows[0].n)
  },

  async clearLatest (conn, fileId) {
    await conn.execute('UPDATE file_versions SET is_latest = 0 WHERE file_id = ? AND is_latest = 1', [fileId])
  },

  async insert (conn, v) {
    await conn.execute(
      `INSERT INTO file_versions (id, file_id, version_no, original_name, stored_path, size_bytes,
        mime_type, checksum, update_note, uploaded_by, department_code, is_latest, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NOW(3))`,
      [v.id, v.fileId, v.versionNo, v.originalName, v.storedPath, v.sizeBytes, v.mimeType,
        v.checksum, v.updateNote || '', v.uploadedBy, v.departmentCode]
    )
  },

  async countByFile (fileId) {
    const rows = await query('SELECT COUNT(*) AS n FROM file_versions WHERE file_id = ?', [fileId])
    return Number(rows[0].n)
  },

  /** 事务内读取整条版本链（彻底删除时用于审计与磁盘回收） */
  async listForPurge (conn, fileId) {
    const [rows] = await conn.execute(
      `SELECT version_no AS versionNo, original_name AS originalName, stored_path AS storedPath,
        size_bytes AS sizeBytes, checksum, update_note AS updateNote, uploaded_by AS uploadedBy,
        department_code AS departmentCode, created_at AS createdAt
       FROM file_versions WHERE file_id = ? ORDER BY version_no`, [fileId]
    )
    return rows
  }
}

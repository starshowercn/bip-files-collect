import { query } from '../db/index.js'

export const FILE_COLS = `f.id, f.name, f.name_key AS nameKey, f.description,
  f.module_code AS moduleCode, f.phase_code AS phaseCode, f.department_code AS departmentCode,
  f.current_version AS currentVersion, f.status,
  f.review_status AS reviewStatus, f.review_reason AS reviewReason,
  f.review_requirement AS reviewRequirement, f.reviewed_version AS reviewedVersion,
  f.reviewed_by AS reviewedBy, f.reviewed_at AS reviewedAt,
  f.created_by AS createdBy, f.created_at AS createdAt,
  f.updated_by AS updatedBy, f.updated_at AS updatedAt`

export const fileRepository = {
  async findById (id, status = 'active') {
    const sql = `SELECT ${FILE_COLS} FROM files f WHERE f.id = ?` +
      (status === 'any' ? '' : ' AND f.status = ?')
    const args = status === 'any' ? [id] : [id, status]
    const rows = await query(sql, args)
    return rows[0] || null
  },

  /** 事务内按同名域判定，FOR UPDATE 锁定档案行，避免并发上传产生重复版本号 */
  async findByScopeForUpdate (conn, scopeKey) {
    const [rows] = await conn.execute(
      `SELECT ${FILE_COLS} FROM files f WHERE f.scope_key = ? AND f.status = 'active' FOR UPDATE`,
      [scopeKey]
    )
    return rows[0] || null
  },

  /** 事务内锁定指定档案行 */
  async findByIdForUpdate (conn, id) {
    const [rows] = await conn.execute(
      `SELECT ${FILE_COLS} FROM files f WHERE f.id = ? AND f.status = 'active' FOR UPDATE`,
      [id]
    )
    return rows[0] || null
  },

  /** 事务内锁定任意状态的档案行（恢复归档档案时使用） */
  async findByIdForUpdateAny (conn, id) {
    const [rows] = await conn.execute(
      `SELECT ${FILE_COLS} FROM files f WHERE f.id = ? FOR UPDATE`, [id]
    )
    return rows[0] || null
  },

  /** 检查目标同名域是否已被其它档案占用（元数据改分类、恢复归档时使用） */
  async scopeConflict (conn, scopeKey, excludeId) {
    const [rows] = await conn.execute(
      `SELECT f.id FROM files f WHERE f.scope_key = ? AND f.id <> ?`,
      [scopeKey, excludeId]
    )
    return rows.length > 0
  },

  async create (conn, { id, name, nameKey, description, moduleCode, phaseCode, departmentCode, createdBy }) {
    await conn.execute(
      `INSERT INTO files (id, name, name_key, description, module_code, phase_code, department_code,
        current_version, status, created_by, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, 'active', ?, ?)`,
      [id, name, nameKey, description || '', moduleCode, phaseCode, departmentCode, createdBy, createdBy]
    )
  },

  async bumpVersion (conn, id, versionNo, updatedBy) {
    await conn.execute('UPDATE files SET current_version = ?, updated_by = ?, updated_at = NOW(3) WHERE id = ?',
      [versionNo, updatedBy, id])
  },

  async updateMetadata (conn, id, patch, updatedBy) {
    const fields = []
    const args = []
    const map = {
      description: 'description', moduleCode: 'module_code', phaseCode: 'phase_code',
      departmentCode: 'department_code', name: 'name', nameKey: 'name_key'
    }
    for (const [key, col] of Object.entries(map)) {
      if (patch[key] !== undefined) { fields.push(`${col} = ?`); args.push(patch[key]) }
    }
    if (!fields.length) return
    fields.push('updated_by = ?', 'updated_at = NOW(3)')
    args.push(updatedBy, id)
    await conn.execute(`UPDATE files SET ${fields.join(', ')} WHERE id = ?`, args)
  },

  async archive (conn, id, updatedBy) {
    await conn.execute(`UPDATE files SET status = 'archived', updated_by = ?, updated_at = NOW(3) WHERE id = ?`,
      [updatedBy, id])
  },

  /** 恢复归档档案：生成列 scope_key 会自动重新计算并参与唯一约束 */
  async restore (conn, id, updatedBy) {
    await conn.execute(`UPDATE files SET status = 'active', updated_by = ?, updated_at = NOW(3) WHERE id = ?`,
      [updatedBy, id])
  },

  /** 写入审核结论（approved / rejected / pending 重置），由 reviewService 在事务内调用 */
  async setReview (conn, id, { status, reason, requirement, versionNo, user }) {
    await conn.execute(
      `UPDATE files SET review_status = ?, review_reason = ?, review_requirement = ?,
        reviewed_version = ?, reviewed_by = ?, reviewed_at = NOW(3) WHERE id = ?`,
      [status, reason || null, requirement || null, versionNo, user, id]
    )
  },

  /** 追加新版本后自动回到待审核，清空上一次审核结论（新文件不能沿用旧结论） */
  async resetReviewOnVersion (conn, id) {
    await conn.execute(
      `UPDATE files SET review_status = 'pending', review_reason = NULL, review_requirement = NULL,
        reviewed_version = NULL, reviewed_by = NULL, reviewed_at = NULL WHERE id = ?`,
      [id]
    )
  },

  /** 彻底删除档案行，file_versions 由外键 ON DELETE CASCADE 一并删除 */
  async purge (conn, id) {
    await conn.execute('DELETE FROM files WHERE id = ?', [id])
  }
}

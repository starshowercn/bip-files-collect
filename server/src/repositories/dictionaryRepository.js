import { query } from '../db/index.js'

const COLS = `id, type, code, name, parent_code AS parentCode, sort_no AS sortNo, enabled,
  created_at AS createdAt, updated_at AS updatedAt`

export const dictionaryRepository = {
  list (type) {
    const where = type ? 'WHERE type = ?' : ''
    const args = type ? [type] : []
    return query(`SELECT ${COLS} FROM dictionaries ${where} ORDER BY sort_no ASC, id ASC`, args)
  },

  async findById (id) {
    const rows = await query(`SELECT ${COLS} FROM dictionaries WHERE id = ?`, [id])
    return rows[0] || null
  },

  async findByCode (type, code) {
    const rows = await query(`SELECT ${COLS} FROM dictionaries WHERE type = ? AND code = ?`, [type, code])
    return rows[0] || null
  },

  async create (conn, { type, code, name, parentCode = null, sortNo, enabled = 1 }) {
    await conn.execute(
      'INSERT INTO dictionaries (type, code, name, parent_code, sort_no, enabled) VALUES (?, ?, ?, ?, ?, ?)',
      [type, code, name, parentCode ?? null, sortNo ?? 0, enabled]
    )
    const [rows] = await conn.query(`SELECT ${COLS} FROM dictionaries WHERE type = ? AND code = ?`, [type, code])
    return rows[0]
  },

  async update (id, patch) {
    const fields = []
    const args = []
    for (const [key, col] of Object.entries({ name: 'name', sortNo: 'sort_no', enabled: 'enabled', parentCode: 'parent_code' })) {
      if (patch[key] !== undefined) { fields.push(`${col} = ?`); args.push(patch[key]) }
    }
    if (!fields.length) return this.findById(id)
    args.push(id)
    await query(`UPDATE dictionaries SET ${fields.join(', ')} WHERE id = ?`, args)
    return this.findById(id)
  },

  async remove (id) {
    const r = await query('DELETE FROM dictionaries WHERE id = ?', [id])
    return r.affectedRows > 0
  },

  /** 该字典项下挂了多少直接子部门（仅 department 使用） */
  async countChildren (type, parentCode) {
    const rows = await query(
      'SELECT COUNT(*) AS n FROM dictionaries WHERE type = ? AND parent_code = ?', [type, parentCode]
    )
    return Number(rows[0].n)
  },

  /** 字典项是否已被文件元数据引用 */
  async usage (type, code) {
    const col = { module: 'module_code', phase: 'phase_code', department: 'department_code' }[type]
    if (!col) return 0
    const rows = await query(`SELECT COUNT(*) AS n FROM files WHERE ${col} = ?`, [code])
    return Number(rows[0].n)
  },

  /** 侧边栏角标：按模块/阶段/部门统计在档文件数 */
  async counts (type) {
    const col = { module: 'f.module_code', phase: 'f.phase_code', department: 'f.department_code' }[type]
    if (!col) return {}
    const rows = await query(
      `SELECT ${col} AS code, COUNT(*) AS n FROM files f WHERE f.status = 'active' GROUP BY ${col}`
    )
    return Object.fromEntries(rows.map(r => [r.code, Number(r.n)]))
  }
}

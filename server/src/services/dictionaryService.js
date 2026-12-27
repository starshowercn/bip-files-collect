import { withTransaction } from '../db/index.js'
import { dictionaryRepository } from '../repositories/dictionaryRepository.js'
import { fail } from '../utils/errors.js'

export const DICT_TYPES = ['module', 'phase', 'department']

const toDto = (r) => r && ({
  ...r,
  id: Number(r.id),
  parentCode: r.parentCode ?? null,
  level: r.parentCode ? 2 : 1,
  enabled: Boolean(r.enabled),
  sortNo: Number(r.sortNo),
  createdAt: r.createdAt?.toISOString?.() ?? r.createdAt,
  updatedAt: r.updatedAt?.toISOString?.() ?? r.updatedAt
})

/** 上级部门校验：仅 department 使用，父必须是一级且启用，最多两级 */
async function assertParent (type, parentCode, selfCode = null) {
  if (!parentCode) return null
  if (type !== 'department') fail('INVALID_PARAM', '仅数据提供部门支持上级部门')
  if (selfCode && parentCode === selfCode) fail('INVALID_PARAM', '上级部门不能是自己')
  const parent = await dictionaryRepository.findByCode('department', parentCode)
  if (!parent || !parent.enabled) fail('INVALID_PARAM', `无效或已停用的上级部门编码：${parentCode}`)
  if (parent.parentCode) fail('INVALID_PARAM', '上级部门必须是一级部门，不支持三级及以上')
  return parent
}

export const dictionaryService = {
  async all () {
    const rows = await dictionaryRepository.list()
    const group = (type) => rows.filter(r => r.type === type).map(toDto)
    const [moduleCounts, phaseCounts, departmentCounts] = await Promise.all(
      DICT_TYPES.map(t => dictionaryRepository.counts(t))
    )
    return {
      modules: group('module'),
      phases: group('phase'),
      departments: group('department'),
      counts: { module: moduleCounts, phase: phaseCounts, department: departmentCounts }
    }
  },

  /** 上传/改元数据/筛选时校验字典编码有效且启用；二级部门还要求父级启用 */
  async assertCodes ({ moduleCode, phaseCode, departmentCode }) {
    for (const [type, code] of [['module', moduleCode], ['phase', phaseCode], ['department', departmentCode]]) {
      if (code === undefined || code === null || code === '') continue
      const row = await dictionaryRepository.findByCode(type, code)
      if (!row || !row.enabled) {
        fail('INVALID_PARAM', `无效的${({ module: '模块', phase: '阶段', department: '部门' })[type]}编码：${code}`)
      }
      if (type === 'department' && row.parentCode) {
        const parent = await dictionaryRepository.findByCode('department', row.parentCode)
        if (!parent || !parent.enabled) fail('INVALID_PARAM', `上级部门已停用或不存在：${row.parentCode}`)
      }
    }
  },

  /**
   * 按一级部门筛选时展开为「自身 + 所有直接子部门」编码列表。
   * 一二级均可挂文件，因此一级视图要同时包含挂在本级与其下二级的资料。
   */
  async expandDepartmentCodes (code) {
    if (!code) return []
    const row = await dictionaryRepository.findByCode('department', code)
    if (!row || row.parentCode) return [code]
    const all = await dictionaryRepository.list('department')
    return [code, ...all.filter(d => d.parentCode === code).map(d => d.code)]
  },

  async nameMaps () {
    const rows = await dictionaryRepository.list()
    const map = { module: {}, phase: {}, department: {}, departmentFull: {}, departmentParent: {} }
    for (const r of rows) map[r.type][r.code] = r.name
    const depts = rows.filter(r => r.type === 'department')
    const byCode = Object.fromEntries(depts.map(r => [r.code, r]))
    for (const r of depts) {
      map.departmentParent[r.code] = r.parentCode ?? null
      const parent = r.parentCode ? byCode[r.parentCode] : null
      map.departmentFull[r.code] = parent ? `${parent.name} / ${r.name}` : r.name
    }
    return map
  },

  list (type) {
    if (type && !DICT_TYPES.includes(type)) fail('DICTIONARY_TYPE_INVALID')
    return dictionaryRepository.list(type).then(rows => rows.map(toDto))
  },

  async create (payload) {
    if (!DICT_TYPES.includes(payload.type)) fail('DICTIONARY_TYPE_INVALID')
    const { type, code, name, sortNo } = payload
    if (!code || !name) fail('INVALID_PARAM', '编码与名称必填')
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(code)) fail('INVALID_PARAM', '编码仅支持字母、数字、下划线与短横线')
    const parentCode = payload.parentCode || null
    await assertParent(type, parentCode)
    return withTransaction(async (conn) => {
      const exists = await conn.execute('SELECT id FROM dictionaries WHERE type = ? AND code = ?', [type, code])
      if (exists[0].length) fail('DICTIONARY_CODE_EXISTS')
      const max = await conn.execute('SELECT COALESCE(MAX(sort_no), 0) AS n FROM dictionaries WHERE type = ?', [type])
      const row = await dictionaryRepository.create(conn, {
        type, code, name: name.trim(), parentCode, sortNo: sortNo ?? Number(max[0][0].n) + 10
      })
      return toDto(row)
    })
  },

  async update (id, patch) {
    const current = await dictionaryRepository.findById(id)
    if (!current) fail('DICTIONARY_NOT_FOUND')
    const dto = { ...patch }
    if (dto.name !== undefined) dto.name = String(dto.name).trim()
    if (dto.enabled !== undefined) dto.enabled = dto.enabled ? 1 : 0

    if (dto.parentCode !== undefined) {
      dto.parentCode = dto.parentCode || null
      await assertParent(current.type, dto.parentCode, current.code)
      // 自身有子部门时不能再降为二级，否则会产生三级
      if (dto.parentCode && current.type === 'department') {
        const children = await dictionaryRepository.countChildren('department', current.code)
        if (children > 0) fail('DICTIONARY_HAS_CHILDREN', `该部门下有 ${children} 个二级部门，不能改为二级部门`)
      }
    }
    if (dto.enabled === 0) {
      const inUse = await dictionaryRepository.usage(current.type, current.code)
      if (inUse > 0) fail('DICTIONARY_IN_USE', `该项已被 ${inUse} 份档案引用，不能停用`)
      if (current.type === 'department' && !current.parentCode) {
        const children = await dictionaryRepository.countChildren('department', current.code)
        if (children > 0) fail('DICTIONARY_HAS_CHILDREN', `该一级部门下有 ${children} 个二级部门，请先停用或调整二级部门`)
      }
    }
    return toDto(await dictionaryRepository.update(id, dto))
  },

  async remove (id) {
    const current = await dictionaryRepository.findById(id)
    if (!current) fail('DICTIONARY_NOT_FOUND')
    const inUse = await dictionaryRepository.usage(current.type, current.code)
    if (inUse > 0) fail('DICTIONARY_IN_USE', `该项已被 ${inUse} 份档案引用，不能删除`)
    if (current.type === 'department' && !current.parentCode) {
      const children = await dictionaryRepository.countChildren('department', current.code)
      if (children > 0) fail('DICTIONARY_HAS_CHILDREN', `该一级部门下有 ${children} 个二级部门，请先删除或调整二级部门`)
    }
    await dictionaryRepository.remove(id)
    return { id: Number(id) }
  }
}

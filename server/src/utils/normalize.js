import path from 'node:path'

/** 归一化文件名：Unicode NFC、去首尾空白、大小写折叠（保留扩展名，参与同名判定） */
export function normalizeFileName (name) {
  return String(name || '').normalize('NFC').trim().toLowerCase()
}

/** 同名域键：模块 + 阶段 + 数据提供部门 + 归一化文件名（与 DB 生成列保持一致） */
export function buildScopeKey ({ moduleCode, phaseCode, departmentCode, nameKey }) {
  return `${moduleCode}||${phaseCode}||${departmentCode}||${nameKey}`
}

export function extensionOf (name) {
  return path.extname(String(name || '')).toLowerCase()
}

/** 仅用于落盘目录/展示的安全化，不改变原名 */
export function safeFileName (name) {
  return String(name || 'file').normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 200)
}

export function parsePagination (page, pageSize) {
  const p = Math.max(1, Number.parseInt(page, 10) || 1)
  const s = Math.min(100, Math.max(1, Number.parseInt(pageSize, 10) || 20))
  return { page: p, pageSize: s, offset: (p - 1) * s }
}

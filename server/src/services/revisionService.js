import crypto from 'node:crypto'
import { query } from '../db/index.js'

/**
 * 数据版本指纹：用库内聚合值生成，任何上传/升版/元数据变更/归档/恢复/彻底删除/字典维护都会改变。
 * 不侵入各写路径、无需额外状态表；前端轮询对比即可触发自动刷新。
 * BIT_XOR(CRC32(id)) 用于捕捉「一删一增导致计数与最大时间都不变」的极端情况。
 */
const AGG = `SELECT
  (SELECT COUNT(*) FROM files) AS fc,
  (SELECT COALESCE(DATE_FORMAT(MAX(updated_at), '%Y%m%d%H%i%s.%f'), '0') FROM files) AS fu,
  (SELECT COALESCE(BIT_XOR(CRC32(id)), 0) FROM files) AS fx,
  (SELECT COUNT(*) FROM file_versions) AS vc,
  (SELECT COALESCE(BIT_XOR(CRC32(id)), 0) FROM file_versions) AS vx,
  (SELECT COUNT(*) FROM dictionaries) AS dc,
  (SELECT COALESCE(DATE_FORMAT(MAX(updated_at), '%Y%m%d%H%i%s.%f'), '0') FROM dictionaries) AS du,
  (SELECT COALESCE(BIT_XOR(CRC32(id)), 0) FROM dictionaries) AS dx,
  (SELECT COUNT(*) FROM purge_logs) AS pc,
  (SELECT COUNT(*) FROM review_logs) AS rc,
  (SELECT COALESCE(MAX(id), 0) FROM review_logs) AS rm`

export async function revision () {
  const rows = await query(AGG)
  const raw = Object.values(rows[0] || {}).join('|')
  return {
    revision: crypto.createHash('sha1').update(raw).digest('hex').slice(0, 16),
    checkedAt: new Date().toISOString()
  }
}

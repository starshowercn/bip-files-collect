import mysql from 'mysql2/promise'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { config } from '../config/index.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

export const pool = mysql.createPool({
  host: config.db.host,
  port: config.db.port,
  user: config.db.user,
  password: config.db.password,
  database: config.db.name,
  waitForConnections: true,
  connectionLimit: 10,
  charset: 'utf8mb4',
  // MySQL 8.x 默认 caching_sha2_password，本机非 TLS 连接需允许获取服务端公钥
  allowPublicKeyRetrieval: true,
  multipleStatements: false,
  dateStrings: false
})

export async function query (sql, params = []) {
  const [rows] = await pool.execute(sql, params)
  return rows
}

/** 在单个事务内执行 fn(conn)，异常自动回滚；事务内用 conn.execute / conn.query */
export async function withTransaction (fn) {
  const conn = await pool.getConnection()
  try {
    await conn.beginTransaction()
    const result = await fn(conn)
    await conn.commit()
    return result
  } catch (err) {
    try { await conn.rollback() } catch { /* ignore */ }
    throw err
  } finally {
    conn.release()
  }
}

export async function initSchema () {
  const ddl = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8')
  const statements = ddl
    .split(/;\s*(?:\r?\n|$)/)
    .map(s => s.replace(/^--.*$/gm, '').trim())
    .filter(s => s.length > 0)
  const conn = await pool.getConnection()
  try {
    for (const sql of statements) await conn.query(sql)
    await migrateDepartmentHierarchy(conn)
    await migrateReviewFields(conn)
  } finally {
    conn.release()
  }
  return statements.length
}

/**
 * 幂等迁移：为已存在的 dictionaries 表补上两级部门所需的 parent_code 列与索引。
 * 已有字典行 parent_code 为 NULL，自动成为一级部门，不改任何编码/名称。
 */
async function migrateDepartmentHierarchy (conn) {
  const [cols] = await conn.query(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'dictionaries' AND COLUMN_NAME = 'parent_code'`
  )
  if (!cols.length) {
    await conn.query(
      "ALTER TABLE dictionaries ADD COLUMN parent_code VARCHAR(64) NULL COMMENT '仅 department：上级部门编码（二级部门），NULL = 一级部门' AFTER name"
    )
  }
  const [idx] = await conn.query(
    `SELECT INDEX_NAME FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'dictionaries' AND INDEX_NAME = 'idx_dict_parent'`
  )
  if (!idx.length) {
    await conn.query('ALTER TABLE dictionaries ADD KEY idx_dict_parent (type, parent_code)')
  }
}

/**
 * 幂等迁移：为已存在的 files 表补齐审核状态字段与索引。
 * 存量档案默认 review_status='pending'（待审核），不改动任何文件/版本数据。
 */
async function migrateReviewFields (conn) {
  const [cols] = await conn.query(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'files' AND COLUMN_NAME = 'review_status'`
  )
  if (!cols.length) {
    await conn.query(`ALTER TABLE files
      ADD COLUMN review_status VARCHAR(16) NOT NULL DEFAULT 'pending' COMMENT '审核状态：pending | approved | rejected' AFTER status,
      ADD COLUMN review_reason TEXT NULL COMMENT '审核不通过原因' AFTER review_status,
      ADD COLUMN review_requirement TEXT NULL COMMENT '修改要求说明' AFTER review_reason,
      ADD COLUMN reviewed_version INT NULL COMMENT '审核结论对应的版本号' AFTER review_requirement,
      ADD COLUMN reviewed_by VARCHAR(64) NULL COMMENT '最近一次审核人' AFTER reviewed_version,
      ADD COLUMN reviewed_at DATETIME(3) NULL COMMENT '最近一次审核时间' AFTER reviewed_by`)
  }
  const [idx] = await conn.query(
    `SELECT INDEX_NAME FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'files' AND INDEX_NAME = 'idx_files_review'`
  )
  if (!idx.length) await conn.query('ALTER TABLE files ADD KEY idx_files_review (status, review_status)')
}

export async function closePool () {
  await pool.end()
}

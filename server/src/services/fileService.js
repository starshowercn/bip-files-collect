import crypto from 'node:crypto'
import fsp from 'node:fs/promises'
import { withTransaction, query } from '../db/index.js'
import { fileRepository } from '../repositories/fileRepository.js'
import { versionRepository } from '../repositories/versionRepository.js'
import { purgeLogRepository } from '../repositories/purgeLogRepository.js'
import { dictionaryService } from './dictionaryService.js'
import { storageService, buildRelPath } from './storageService.js'
import { logVersionReset } from './reviewService.js'
import { fileDto, versionDto } from './serialize.js'
import { buildScopeKey, normalizeFileName } from '../utils/normalize.js'
import { fail } from '../utils/errors.js'

/**
 * 上传核心：同名域 = 模块 + 阶段 + 数据提供部门 + 归一化文件名。
 * 命中同名域 -> 追加 v(n+1)，历史版本不变；未命中 -> 新建档案 v1。
 * DB 事务先提交，再落盘；落盘失败执行补偿事务回滚版本记录。
 */
export async function createOrAppend ({ file, body, user, targetFileId = null }) {
  if (!file) fail('MISSING_FILE')
  const { moduleCode, phaseCode, departmentCode, description, updateNote } = body
  if (!targetFileId) {
    if (!moduleCode || !phaseCode || !departmentCode) {
      fail('INVALID_PARAM', '新建文件必须指定模块、阶段与数据提供部门')
    }
  }
  await dictionaryService.assertCodes({ moduleCode, phaseCode, departmentCode })

  const name = file.originalname.normalize('NFC').trim()
  const nameKey = normalizeFileName(name)
  const tempPath = file.path
  const checksum = await storageService.checksum(tempPath)
  const stat = await fsp.stat(tempPath)
  const versionId = crypto.randomUUID()
  const newFileId = crypto.randomUUID()
  const scopeKey = buildScopeKey({ moduleCode, phaseCode, departmentCode, nameKey })

  let plan
  try {
    await withTransaction(async (conn) => {
      let row
      if (targetFileId) {
        row = await fileRepository.findByIdForUpdate(conn, targetFileId)
        if (!row) fail('FILE_NOT_FOUND')
        if (row.nameKey !== nameKey) {
          fail('INVALID_PARAM', `新版本文件名须与档案一致：${row.name}`)
        }
      } else {
        row = await fileRepository.findByScopeForUpdate(conn, scopeKey)
      }

      const fileId = row ? row.id : newFileId
      if (!row) {
        await fileRepository.create(conn, {
          id: fileId, name, nameKey, description: description || '',
          moduleCode, phaseCode, departmentCode, createdBy: user
        })
      }
      const versionNo = row ? (await versionRepository.maxVersionNo(conn, fileId)) + 1 : 1
      const relPath = buildRelPath(fileId, versionNo, name)
      if (row) await versionRepository.clearLatest(conn, fileId)
      await versionRepository.insert(conn, {
        id: versionId, fileId, versionNo, originalName: name, storedPath: relPath,
        sizeBytes: stat.size, mimeType: file.mimetype || 'application/octet-stream',
        checksum, updateNote: updateNote || '', uploadedBy: user,
        departmentCode: departmentCode || row?.departmentCode
      })
      await fileRepository.bumpVersion(conn, fileId, versionNo, user)
      if (row) {
        // 新版本必须重新线下审核，旧结论不沿用；留痕与版本记录在同一事务中提交
        await logVersionReset(conn, {
          fileId, fileName: name, versionNo, user,
          previousStatus: row.reviewStatus || 'pending'
        })
      }
      plan = { fileId, versionNo, relPath, versionId, isNewFile: !row }
    })
  } catch (err) {
    await storageService.cleanupTemp(tempPath)
    throw err
  }

  try {
    const realPath = await storageService.put(tempPath, plan.relPath)
    if (realPath !== plan.relPath) {
      await query('UPDATE file_versions SET stored_path = ? WHERE id = ?', [realPath, versionId])
      plan.relPath = realPath
    }
  } catch (err) {
    await compensate(plan, user)
    throw err
  }

  const [fileRow, versionRow, names] = await Promise.all([
    fileRepository.findById(plan.fileId),
    versionRepository.findByNo(plan.fileId, plan.versionNo),
    dictionaryService.nameMaps()
  ])
  return {
    file: fileDto(fileRow, names),
    version: versionDto(versionRow, names),
    isNewFile: plan.isNewFile
  }
}

/** 落盘失败补偿：删除新版本、恢复上一版为最新；新建档案则整体删除 */
async function compensate (plan, user) {
  try {
    await withTransaction(async (conn) => {
      await conn.execute('DELETE FROM file_versions WHERE id = ?', [plan.versionId])
      await conn.execute("DELETE FROM review_logs WHERE file_id = ? AND version_no = ? AND action = 'upload'",
        [plan.fileId, plan.versionNo])
      if (plan.isNewFile) {
        await conn.execute('DELETE FROM files WHERE id = ?', [plan.fileId])
      } else {
        const prev = await versionRepository.maxVersionNo(conn, plan.fileId)
        await conn.execute('UPDATE file_versions SET is_latest = 1 WHERE file_id = ? AND version_no = ?',
          [plan.fileId, prev])
        await conn.execute('UPDATE files SET current_version = ?, updated_by = ? WHERE id = ?',
          [prev, user, plan.fileId])
      }
    })
  } catch (e) {
    console.error('[compensate] 版本补偿失败', plan, e)
  }
  await storageService.removeVersionDir(plan.fileId, plan.versionNo)
}

/** 元数据编辑：描述可直接改；改模块/阶段/部门需重新校验同名域冲突 */
export async function updateMetadata (id, patch, user) {
  const allowed = ['description', 'moduleCode', 'phaseCode', 'departmentCode']
  const clean = Object.fromEntries(Object.entries(patch || {}).filter(([k]) => allowed.includes(k)))
  if (!Object.keys(clean).length) fail('INVALID_PARAM', '没有可更新的字段')
  await dictionaryService.assertCodes(clean)

  let changedScope = false
  await withTransaction(async (conn) => {
    const row = await fileRepository.findByIdForUpdate(conn, id)
    if (!row) fail('FILE_NOT_FOUND')
    const scope = {
      moduleCode: clean.moduleCode ?? row.moduleCode,
      phaseCode: clean.phaseCode ?? row.phaseCode,
      departmentCode: clean.departmentCode ?? row.departmentCode,
      nameKey: row.nameKey
    }
    changedScope = scope.moduleCode !== row.moduleCode || scope.phaseCode !== row.phaseCode ||
      scope.departmentCode !== row.departmentCode
    if (changedScope && await fileRepository.scopeConflict(conn, buildScopeKey(scope), id)) {
      fail('SCOPE_CONFLICT', '目标模块/阶段/部门下已存在同名文件，请先归档其中之一')
    }
    await fileRepository.updateMetadata(conn, id, clean, user)
  })

  const names = await dictionaryService.nameMaps()
  return fileDto(await fileRepository.findById(id), names)
}

export async function archive (id, user) {
  await withTransaction(async (conn) => {
    const row = await fileRepository.findByIdForUpdate(conn, id)
    if (!row) fail('FILE_NOT_FOUND')
    await fileRepository.archive(conn, id, user)
  })
  return { id, status: 'archived', archivedBy: user }
}

/** 恢复误归档的档案；归档期间同名域可能被新档案占用，需先校验冲突 */
export async function restore (id, user) {
  await withTransaction(async (conn) => {
    const row = await fileRepository.findByIdForUpdateAny(conn, id)
    if (!row) fail('FILE_NOT_FOUND')
    if (row.status === 'active') return
    const scopeKey = buildScopeKey({
      moduleCode: row.moduleCode,
      phaseCode: row.phaseCode,
      departmentCode: row.departmentCode,
      nameKey: row.nameKey
    })
    if (await fileRepository.scopeConflict(conn, scopeKey, id)) {
      fail('SCOPE_CONFLICT', '该档案的同名域已被新档案占用，请先归档新上传的同名文件再恢复')
    }
    await fileRepository.restore(conn, id, user)
  })
  const names = await dictionaryService.nameMaps()
  return fileDto(await fileRepository.findById(id), names)
}

/**
 * 彻底删除归档档案（无效文件清理）。
 * 安全阀：只允许 status='archived'；DB 事务内写审计日志后删除档案（版本级联删除），
 * 提交后把该档案的整个 blobs 目录移入 data/trash 保留宽限期，而不是直接 rm。
 * 磁盘移动失败不回滚 DB（避免数据不一致），仅告警并在日志中标记 trashPath 为空。
 */
export async function purge (id, user) {
  let logId, result
  await withTransaction(async (conn) => {
    const row = await fileRepository.findByIdForUpdateAny(conn, id)
    if (!row) fail('FILE_NOT_FOUND')
    if (row.status !== 'archived') {
      fail('FILE_NOT_ARCHIVED', '仅归档箱中的档案可以彻底删除，请先在资料台账归档')
    }
    const versions = await versionRepository.listForPurge(conn, id)
    const totalBytes = versions.reduce((n, v) => n + Number(v.sizeBytes || 0), 0)
    logId = await purgeLogRepository.insert(conn, {
      fileId: id,
      name: row.name,
      moduleCode: row.moduleCode,
      phaseCode: row.phaseCode,
      departmentCode: row.departmentCode,
      description: row.description,
      versionCount: versions.length,
      totalBytes,
      deletedBy: user,
      meta: {
        file: { ...row, createdAt: row.createdAt?.toISOString?.() ?? row.createdAt, updatedAt: row.updatedAt?.toISOString?.() ?? row.updatedAt },
        versions: versions.map(v => ({ ...v, createdAt: v.createdAt?.toISOString?.() ?? v.createdAt }))
      }
    })
    await fileRepository.purge(conn, id)
    result = {
      id, name: row.name, purgeLogId: logId, versionCount: versions.length, totalBytes,
      moduleCode: row.moduleCode, departmentCode: row.departmentCode,
      deletedBy: user, deletedAt: new Date().toISOString(), trashPath: null
    }
  })

  const names = await dictionaryService.nameMaps()
  result.moduleName = names.module?.[result.moduleCode] || result.moduleCode
  result.departmentName = names.departmentFull?.[result.departmentCode] || names.department?.[result.departmentCode] || result.departmentCode

  try {
    const trashPath = await storageService.moveToTrash(id)
    if (trashPath) {
      await purgeLogRepository.setTrashPath(logId, trashPath)
      result.trashPath = trashPath
    }
  } catch (err) {
    console.error(`[purge] 磁盘文件移入回收站失败，档案记录已删除，需人工清理 blobs/${id}`, err)
    result.storageWarning = '磁盘文件移入回收站失败，请联系管理员处理'
  }
  return result
}

export async function getDetail (id) {
  const row = await fileRepository.findById(id, 'any')
  if (!row) fail('FILE_NOT_FOUND')
  const [names, latest, count] = await Promise.all([
    dictionaryService.nameMaps(),
    versionRepository.findLatest(id),
    versionRepository.countByFile(id)
  ])
  return {
    ...fileDto(row, names),
    versionCount: count,
    latestVersion: versionDto(latest, names)
  }
}

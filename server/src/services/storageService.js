import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import { config, ensureDirs } from '../config/index.js'
import { safeFileName } from '../utils/normalize.js'
import { fail, AppError } from '../utils/errors.js'

ensureDirs()

/** 版本物理路径规则：blobs/<fileId>/v<versionNo>/<safeName>，目录天然隔离、历史不覆盖 */
export function buildRelPath (fileId, versionNo, originalName) {
  return path.posix.join(fileId, `v${versionNo}`, safeFileName(originalName))
}

export const storageService = {
  absolute (relPath) {
    const abs = path.resolve(config.storage.blobsDir, relPath)
    if (!abs.startsWith(path.resolve(config.storage.blobsDir) + path.sep)) {
      fail('STORAGE_ERROR', '非法文件路径')
    }
    return abs
  },

  async checksum (tempFile) {
    const hash = crypto.createHash('sha256')
    await new Promise((resolve, reject) => {
      const stream = fs.createReadStream(tempFile)
      stream.on('data', d => hash.update(d))
      stream.on('end', resolve)
      stream.on('error', reject)
    })
    return hash.digest('hex')
  },

  /** 将 multer 临时文件移动到版本目录；同目录同名时追加序号，绝不覆盖 */
  async put (tempFile, relPath) {
    try {
      const target = this.absolute(relPath)
      await fsp.mkdir(path.dirname(target), { recursive: true })
      let finalPath = target
      let i = 1
      while (fs.existsSync(finalPath)) {
        const ext = path.extname(target)
        finalPath = `${target.slice(0, target.length - ext.length)}(${i++})${ext}`
      }
      try {
        await fsp.rename(tempFile, finalPath)
      } catch (err) {
        if (err.code !== 'EXDEV') throw err
        await fsp.copyFile(tempFile, finalPath)
        await fsp.unlink(tempFile).catch(() => {})
      }
      return path.posix.relative(config.storage.blobsDir, finalPath).split(path.sep).join('/')
    } catch (err) {
      throw new AppError('STORAGE_ERROR', `文件落盘失败：${err.message}`)
    }
  },

  async stat (relPath) {
    try { return await fsp.stat(this.absolute(relPath)) } catch { return null }
  },

  createReadStream (relPath) {
    return fs.createReadStream(this.absolute(relPath))
  },

  async removeVersionDir (fileId, versionNo) {
    await fsp.rm(path.join(this.absolute(fileId), `v${versionNo}`), { recursive: true, force: true }).catch(() => {})
  },

  /**
   * 彻底删除时把 blobs/<fileId> 整个版本目录移入 data/trash/<fileId>-<时间戳>。
   * 保留宽限期，误删可由管理员从回收站 + purge_logs.meta_json 重建；来源目录不存在时返回 null。
   */
  async moveToTrash (fileId) {
    const src = this.absolute(fileId)
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const dest = path.join(config.storage.trashDir, `${fileId}-${stamp}`)
    try { await fsp.stat(src) } catch { return null }
    await fsp.mkdir(config.storage.trashDir, { recursive: true })
    try {
      await fsp.rename(src, dest)
    } catch (err) {
      if (err.code !== 'EXDEV') throw err
      await fsp.cp(src, dest, { recursive: true })
      await fsp.rm(src, { recursive: true, force: true })
    }
    return path.posix.join('trash', path.basename(dest))
  },

  async cleanupTemp (tempFile) {
    await fsp.unlink(tempFile).catch(() => {})
  }
}

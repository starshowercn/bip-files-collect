import { fileRepository } from '../repositories/fileRepository.js'
import { versionRepository } from '../repositories/versionRepository.js'
import { dictionaryService } from './dictionaryService.js'
import { storageService } from './storageService.js'
import { versionDto } from './serialize.js'
import { fail } from '../utils/errors.js'

export const versionService = {
  async list (fileId) {
    if (!await fileRepository.findById(fileId, 'any')) fail('FILE_NOT_FOUND')
    const [rows, names] = await Promise.all([versionRepository.listByFile(fileId), dictionaryService.nameMaps()])
    return rows.map(r => ({
      ...versionDto(r, names),
      downloadUrl: `/api/files/${fileId}/versions/${r.versionNo}/download`
    }))
  },

  async detail (fileId, versionNo) {
    if (!await fileRepository.findById(fileId, 'any')) fail('FILE_NOT_FOUND')
    const row = await versionRepository.findByNo(fileId, Number(versionNo))
    if (!row) fail('VERSION_NOT_FOUND')
    const names = await dictionaryService.nameMaps()
    return { ...versionDto(row, names), downloadUrl: `/api/files/${fileId}/versions/${row.versionNo}/download` }
  },

  /** 解析下载目标：versionNo 为空取最新版，否则取指定版本 */
  async resolveDownload (fileId, versionNo) {
    const file = await fileRepository.findById(fileId, 'any')
    if (!file) fail('FILE_NOT_FOUND')
    const version = versionNo === undefined || versionNo === null || versionNo === '' || versionNo === 'latest'
      ? await versionRepository.findLatest(fileId)
      : await versionRepository.findByNo(fileId, Number(versionNo))
    if (!version) fail('VERSION_NOT_FOUND')
    const stat = await storageService.stat(version.storedPath)
    if (!stat) fail('STORAGE_ERROR', '版本文件在磁盘上不存在，请联系管理员')
    return { file, version }
  }
}

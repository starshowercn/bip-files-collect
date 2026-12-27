export interface ApiEnvelope<T> {
  code: number | string
  message: string
  data: T
  requestId?: string
}

export interface DictItem {
  id: number
  type: 'module' | 'phase' | 'department'
  code: string
  name: string
  parentCode: string | null
  level: 1 | 2
  sortNo: number
  enabled: boolean
  createdAt?: string
  updatedAt?: string
}

export interface Dictionaries {
  modules: DictItem[]
  phases: DictItem[]
  departments: DictItem[]
  counts: { module: Record<string, number>; phase: Record<string, number>; department: Record<string, number> }
}

export interface FileItem {
  id: string
  name: string
  extension: string
  description: string
  moduleCode: string
  moduleName: string
  phaseCode: string
  phaseName: string
  departmentCode: string
  departmentName: string
  departmentShortName?: string
  departmentParentCode?: string | null
  currentVersion: number
  status: string
  /** 审核状态：pending 待审核 / approved 审核通过 / rejected 审核不通过 */
  reviewStatus: 'pending' | 'approved' | 'rejected'
  reviewReason: string
  reviewRequirement: string
  reviewedVersion: number | null
  reviewedBy: string
  reviewedAt: string | null
  createdBy: string
  createdAt: string
  updatedBy: string
  updatedAt: string
  sizeBytes?: number
  mimeType?: string
  latestUpdateNote?: string
  versionCount?: number
  uploadedBy?: string
  lastUploadedAt?: string
}

export interface VersionItem {
  id: string
  fileId: string
  versionNo: number
  label: string
  originalName: string
  sizeBytes: number
  mimeType?: string
  checksum?: string
  updateNote: string
  uploadedBy: string
  departmentCode: string
  departmentName: string
  departmentShortName?: string
  departmentParentCode?: string | null
  isLatest: boolean
  createdAt: string
  downloadUrl: string
}

export interface FileListData {
  list: FileItem[]
  pagination: { page: number; pageSize: number; total: number; totalPages: number }
  summary: {
    filtered: number
    totalFiles: number
    totalVersions: number
    archived: number
    reviewPending: number
    reviewApproved: number
    reviewRejected: number
  }
}

export interface FileFilters {
  keyword?: string
  moduleCode?: string
  phaseCode?: string
  departmentCode?: string
  uploadedBy?: string
  updatedFrom?: string
  updatedTo?: string
  sortBy?: string
  order?: string
  status?: 'active' | 'archived' | 'all'
  reviewStatus?: 'pending' | 'approved' | 'rejected' | ''
  page: number
  pageSize: number
}

export interface UploadResult {
  file: FileItem
  version: Omit<VersionItem, 'downloadUrl'>
  isNewFile: boolean
}

/** 按部门查看：单个部门提供的资料汇总 */
export interface DepartmentStat {
  code: string
  name: string
  parentCode: string | null
  level: 1 | 2
  fullName: string
  enabled: boolean
  sortNo: number
  fileCount: number
  activeCount: number
  archivedCount: number
  reviewPendingCount: number
  reviewApprovedCount: number
  reviewRejectedCount: number
  versionCount: number
  totalBytes: number
  lastUpdatedAt: string | null
}

export interface DepartmentNode extends DepartmentStat {
  children: DepartmentStat[]
  totalFileCount: number
  totalActiveCount: number
  totalArchivedCount: number
  totalReviewPendingCount: number
  totalReviewApprovedCount: number
  totalReviewRejectedCount: number
  totalVersionCount: number
  totalBytesWithChildren: number
  lastUpdatedAtWithChildren: string | null
}

export interface DepartmentOverview {
  departments: DepartmentStat[]
  tree: DepartmentNode[]
  summary: {
    departmentCount: number
    primaryCount: number
    secondaryCount: number
    departmentsWithFiles: number
    totalFiles: number
    totalVersions: number
    reviewPending: number
    reviewApproved: number
    reviewRejected: number
  }
}

/** 数据变更指纹，用于页面自动刷新 */
export interface Revision {
  revision: string
  checkedAt: string
}

/** 彻底删除审计记录 */
export interface PurgeLog {
  id: number
  fileId: string
  name: string
  moduleCode: string
  phaseCode: string
  departmentCode: string
  description: string
  versionCount: number
  totalBytes: number
  trashPath: string | null
  deletedBy: string
  deletedAt: string
}

export interface AuthMe {
  user: string
  isAdmin: boolean
  isReviewer: boolean
  role: 'admin' | 'reviewer' | 'user'
  permissions: {
    view: boolean
    upload: boolean
    review: boolean
    archive: boolean
    restore: boolean
    purge: boolean
    editMetadata: boolean
    manageDictionaries: boolean
    viewPurgeLogs: boolean
  }
}

export interface AdminSession {
  token: string
  expiresAt: string
  role: 'admin'
  user: string
}

export interface ReviewerSession {
  token: string
  expiresAt: string
  role: 'reviewer'
  user: string
}

/** 审核留痕记录 */
export interface ReviewLog {
  id: number
  fileId: string
  fileName: string
  versionNo: number
  versionLabel: string
  action: 'approved' | 'rejected' | 'reset' | 'upload'
  fromStatus: string | null
  toStatus: 'pending' | 'approved' | 'rejected'
  reason: string
  requirement: string
  operatedBy: string
  createdAt: string
}

export interface ReviewHistory {
  fileId: string
  fileName: string
  currentStatus: 'pending' | 'approved' | 'rejected'
  currentVersion: number
  list: ReviewLog[]
}

export interface ReviewResult {
  file: FileItem
  review: {
    logId: number
    status: 'pending' | 'approved' | 'rejected'
    reviewedBy: string
    reviewedVersion: number
    reason: string
    requirement: string
  }
  historyCount: number
}

export interface ReviewSummary {
  pending: number
  approved: number
  rejected: number
}

export interface PurgeResult {
  id: string
  name: string
  purgeLogId: number
  versionCount: number
  totalBytes: number
  moduleName: string
  departmentName: string
  deletedBy: string
  deletedAt: string
  trashPath: string | null
  storageWarning?: string
}

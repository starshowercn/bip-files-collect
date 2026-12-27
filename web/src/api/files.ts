import { request, jsonRequest } from './client'
import type {
  AdminSession, AuthMe, Dictionaries, DictItem, DepartmentOverview, FileFilters, FileItem,
  FileListData, PurgeLog, PurgeResult, ReviewerSession, ReviewHistory, ReviewResult, ReviewSummary,
  Revision, UploadResult, VersionItem
} from './types'

const API = '/api'
const qs = (params: Record<string, unknown>) => {
  const p = new URLSearchParams()
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') p.append(k, String(v))
  })
  return p.toString()
}

export const api = {
  health: () => request<{ status: string; service: string; version: string }>(`${API}/health`),
  authMe: () => request<AuthMe>(`${API}/auth/me`),
  adminLogin: (password: string) => jsonRequest<AdminSession>(`${API}/auth/admin-login`, 'POST', { password }),
  adminLogout: () => request<{ loggedOut: boolean }>(`${API}/auth/admin-logout`, { method: 'POST' }),
  reviewerLogin: (password: string) => jsonRequest<ReviewerSession>(`${API}/auth/reviewer-login`, 'POST', { password }),
  reviewerLogout: () => request<{ loggedOut: boolean }>(`${API}/auth/reviewer-logout`, { method: 'POST' }),
  dictionaries: () => request<Dictionaries>(`${API}/meta/dictionaries`),
  departmentOverview: () => request<DepartmentOverview>(`${API}/meta/department-overview`),
  revision: () => request<Revision>(`${API}/meta/revision`),
  reviewSummary: () => request<ReviewSummary>(`${API}/meta/review-summary`),
  purgeLogs: (limit = 20) => request<{ list: PurgeLog[]; limit: number }>(`${API}/admin/purge-logs?limit=${limit}`),
  files: (f: FileFilters) => request<FileListData>(`${API}/files?${qs(f as unknown as Record<string, unknown>)}`),
  fileDetail: (id: string) => request<FileItem & { versionCount: number }>(`${API}/files/${id}`),
  versions: (id: string) => request<VersionItem[]>(`${API}/files/${id}/versions`),
  versionDetail: (id: string, no: number) => request<VersionItem>(`${API}/files/${id}/versions/${no}`),

  upload: (form: FormData) => request<UploadResult>(`${API}/files`, { method: 'POST', body: form }),
  appendVersion: (id: string, form: FormData) => request<UploadResult>(`${API}/files/${id}/versions`, {
    method: 'POST', body: form
  }),
  patchFile: (id: string, patch: Record<string, unknown>) => jsonRequest<FileItem>(`${API}/files/${id}`, 'PATCH', patch),
  archiveFile: (id: string) => request<{ id: string; status: string; archivedBy: string }>(`${API}/files/${id}`, { method: 'DELETE' }),
  restoreFile: (id: string) => request<FileItem>(`${API}/files/${id}/restore`, { method: 'POST' }),
  purgeFile: (id: string) => request<PurgeResult>(`${API}/files/${id}/permanent`, { method: 'DELETE' }),
  reviewFile: (id: string, payload: { result: string; reason?: string; requirement?: string }) =>
    jsonRequest<ReviewResult>(`${API}/files/${id}/review`, 'PATCH', payload),
  reviewHistory: (id: string) => request<ReviewHistory>(`${API}/files/${id}/reviews`),

  downloadLatest: (id: string) => `${API}/files/${id}/download`,
  downloadVersion: (id: string, no: number) => `${API}/files/${id}/versions/${no}/download`,

  dictList: (type?: string) => request<DictItem[]>(`${API}/admin/dictionaries?${qs({ type })}`),
  dictCreate: (payload: { type: string; code: string; name: string; sortNo?: number; parentCode?: string | null }) =>
    jsonRequest<DictItem>(`${API}/admin/dictionaries`, 'POST', payload),
  dictUpdate: (id: number, patch: Record<string, unknown>) =>
    jsonRequest<DictItem>(`${API}/admin/dictionaries/${id}`, 'PATCH', patch),
  dictRemove: (id: number) => request<{ id: number }>(`${API}/admin/dictionaries/${id}`, { method: 'DELETE' })
}

export type ReviewStatus = 'pending' | 'approved' | 'rejected'

export const REVIEW_STATUS_META: Record<ReviewStatus, { label: string; short: string; cls: string; hint: string }> = {
  pending: { label: '待审核', short: '待审', cls: 'rv-pending', hint: '已提交，等待项目组数据审核人员下载线下审核' },
  approved: { label: '审核通过', short: '通过', cls: 'rv-approved', hint: '线下审核已通过，审核人员已在线确认' },
  rejected: { label: '审核不通过', short: '不通过', cls: 'rv-rejected', hint: '需按审核意见修改后重新上传新版本' }
}

export const reviewMeta = (s?: string) => REVIEW_STATUS_META[(s as ReviewStatus) || 'pending'] || REVIEW_STATUS_META.pending

export const REVIEW_ACTION_LABEL: Record<string, string> = {
  approved: '审核通过',
  rejected: '审核不通过',
  reset: '重置为待审核',
  upload: '追加版本，自动重置为待审核'
}

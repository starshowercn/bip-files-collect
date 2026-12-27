import type { DictItem } from '../api/types'

export interface DeptGroup {
  code: string
  name: string
  children: DictItem[]
}

/** 把两级部门字典整理成下拉分组：一级部门为组，其下二级部门为缩进选项 */
export function groupDepartments (items?: DictItem[] | null): DeptGroup[] {
  const all = (items || []).filter(d => d.enabled)
  const primary = all.filter(d => !d.parentCode)
  const groups: DeptGroup[] = primary.map(p => ({
    code: p.code,
    name: p.name,
    children: all.filter(c => c.parentCode === p.code)
  }))
  // 父级被停用/删除但自身仍启用的二级部门，避免出现不了在下拉里
  const orphans = all.filter(c => c.parentCode && !primary.some(p => p.code === c.parentCode))
  if (orphans.length) groups.push({ code: '__orphan__', name: '其它部门', children: orphans })
  return groups
}

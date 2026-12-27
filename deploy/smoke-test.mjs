import { loadConfig, connect, exec } from './ssh.mjs'

const cfg = loadConfig()
const BASE = `http://${cfg.host}:${cfg.webPort}/api`
let pass = 0, fail = 0
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`  PASS  ${name}`) } else { fail++; console.log(`  FAIL  ${name} ${extra}`) }
}
let adminToken = ''
let reviewerToken = ''
async function req (path, init, opts = {}) {
  const headers = new Headers(init?.headers)
  if (opts.user !== undefined) headers.set('X-User-Name', encodeURIComponent(opts.user))
  else if (!headers.has('X-User-Name')) headers.set('X-User-Name', 'smoke-tester')
  if (opts.admin === false) headers.delete('X-Admin-Token')
  else if (adminToken) headers.set('X-Admin-Token', adminToken)
  if (opts.reviewer === false) headers.delete('X-Reviewer-Token')
  else if (reviewerToken) headers.set('X-Reviewer-Token', reviewerToken)
  const r = await fetch(BASE + path, { ...init, headers })
  let body
  try { body = await r.json() } catch { body = null }
  return { status: r.status, body, headers: r.headers }
}
/** 二进制下载需携带必填身份头，返回原始 Response 供文本/响应头断言 */
function rawGet (path) {
  return fetch(BASE + path, { headers: { 'X-User-Name': 'smoke-tester', 'X-Admin-Token': adminToken } })
}
function form (name, text, extra = {}) {
  const fd = new FormData()
  fd.append('file', new Blob([text], { type: 'text/plain' }), name)
  Object.entries(extra).forEach(([k, v]) => fd.append(k, v))
  return { method: 'POST', headers: { 'X-User-Name': 'smoke-tester' }, body: fd }
}

console.log(`\n=== 端到端联调 ${BASE} ===\n`)
const NAME = '联调测试_主数据清单.xlsx'
const ids = []
const dictIds = []

console.log('[0] 身份必填与管理员登录')
const noUser = await fetch(BASE + '/files')
const noUserBody = await noUser.json()
ok('未填上传人返回 USER_REQUIRED', noUser.status === 401 && noUserBody?.code === 'USER_REQUIRED', JSON.stringify(noUserBody))
let r = await req('/auth/admin-login', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ password: 'wrong-password' })
}, { admin: false })
ok('错误口令返回 ADMIN_PASSWORD_INVALID', r.status === 401 && r.body?.code === 'ADMIN_PASSWORD_INVALID')
r = await req('/auth/admin-login', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ password: cfg.adminPassword })
}, { admin: false })
adminToken = r.body?.data?.token || ''
ok('管理员口令登录成功', !!adminToken && r.body?.data?.role === 'admin', JSON.stringify(r.body))
r = await req('/auth/me')
ok('管理员身份与权限清单', r.body?.data?.isAdmin === true && r.body?.data?.permissions?.purge === true)

console.log('[1] 上传与同名判定（部门参与）')
r = await req('/files', form(NAME, 'CONTENT-V1', {
  moduleCode: 'master', phaseCode: 'p3', departmentCode: 'it', description: '联调测试档案', updateNote: '首版'
}))
ok('新建档案返回 v1', r.body?.data?.version?.versionNo === 1 && r.body?.data?.isNewFile === true, JSON.stringify(r.body))
const A = r.body?.data?.file?.id
if (A) ids.push(A)

r = await req('/files', form(NAME, 'CONTENT-V2', {
  moduleCode: 'master', phaseCode: 'p3', departmentCode: 'it', updateNote: '第二版：补充字段'
}))
ok('同模块/阶段/部门/文件名自动升 v2', r.body?.data?.version?.versionNo === 2 && r.body?.data?.isNewFile === false, JSON.stringify(r.body))
ok('升版复用同一档案 ID', r.body?.data?.file?.id === A)

r = await req('/files', form(NAME, 'CONTENT-OTHER-DEPT', {
  moduleCode: 'master', phaseCode: 'p3', departmentCode: 'finance', updateNote: '财务部独立档案'
}))
ok('换部门后同名文件为独立档案 v1', r.body?.data?.version?.versionNo === 1 && r.body?.data?.file?.id !== A && r.body?.data?.isNewFile === true, JSON.stringify(r.body))
const B = r.body?.data?.file?.id
if (B) ids.push(B)

console.log('[2] 版本历史与指定版本下载')
r = await req(`/files/${A}/versions`)
const vs = r.body?.data || []
ok('历史版本共 2 条且倒序', vs.length === 2 && vs[0].versionNo === 2)
ok('仅 v2 标记最新', vs.filter(v => v.isLatest).length === 1 && vs[0].isLatest === true)
ok('每版记录更新说明/上传人/部门/时间', !!vs[0].updateNote && vs[0].uploadedBy === 'smoke-tester' && vs[0].departmentCode === 'it' && !!vs[0].createdAt)

const raw = await rawGet(`/files/${A}/versions/1/download`)
ok('下载 v1 得到原始内容', (await raw.text()) === 'CONTENT-V1')
const raw2 = await rawGet(`/files/${A}/versions/2/download`)
ok('下载 v2 得到新内容（历史未覆盖）', (await raw2.text()) === 'CONTENT-V2')
const rawLatest = await rawGet(`/files/${A}/download`)
ok('默认下载为最新版本', (await rawLatest.text()) === 'CONTENT-V2')
ok('下载响应含 filename*', (rawLatest.headers.get('content-disposition') || '').includes('filename*=UTF-8'))

console.log('[3] 指定档案追加版本与元数据编辑')
r = await req(`/files/${A}/versions`, form(NAME, 'CONTENT-V3', { updateNote: '从版本抽屉追加' }))
ok('追加版本生成 v3', r.body?.data?.version?.versionNo === 3, JSON.stringify(r.body))
const chineseUserForm = form(NAME, 'CONTENT-V4', { updateNote: '中文上传人验证' })
chineseUserForm.headers['X-User-Name'] = encodeURIComponent('张敏')
r = await req(`/files/${A}/versions`, chineseUserForm)
ok('中文上传人正确解码落库', r.body?.data?.version?.uploadedBy === '张敏', JSON.stringify(r.body?.data?.version))
r = await req(`/files/${A}/versions`, form('另一个名字.xlsx', 'x'))
ok('文件名不一致被拒绝 INVALID_PARAM', r.status === 400 && r.body?.code === 'INVALID_PARAM')

r = await req(`/files/${A}`, {
  method: 'PATCH', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ description: '改后的描述' })
})
ok('描述编辑生效', r.body?.data?.description === '改后的描述')
r = await req(`/files/${B}`, {
  method: 'PATCH', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ departmentCode: 'it' })
})
ok('改分类触发同名域冲突 SCOPE_CONFLICT', r.status === 409 && r.body?.code === 'SCOPE_CONFLICT', JSON.stringify(r.body))

console.log('[4] 查询与多条件筛选')
r = await req('/files?keyword=' + encodeURIComponent('联调测试'))
ok('关键词命中测试档案', r.body?.data?.list?.every(f => f.id === A || f.id === B) && r.body?.data?.pagination?.total === 2, JSON.stringify(r.body?.data?.pagination))
r = await req('/files?departmentCode=finance&keyword=' + encodeURIComponent('联调测试'))
ok('部门 + 关键词联合筛选', r.body?.data?.pagination?.total === 1 && r.body?.data?.list?.[0]?.id === B)
r = await req(`/files?moduleCode=master&phaseCode=p3&keyword=${encodeURIComponent('第二版')}`)
ok('关键词可命中历史版本更新说明', r.body?.data?.pagination?.total === 1 && r.body?.data?.list?.[0]?.id === A)
r = await req('/files?page=1&pageSize=5&sortBy=name&order=asc')
ok('分页与排序', r.body?.data?.list?.length <= 5 && r.body?.data?.pagination?.pageSize === 5 && r.body?.data?.pagination?.total >= 2)
r = await req('/files?moduleCode=not_exist')
ok('无效字典编码返回 INVALID_PARAM', r.status === 400 && r.body?.code === 'INVALID_PARAM')

console.log('[5] 字典维护')
r = await req('/admin/dictionaries', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ type: 'department', code: 'smoke_dept', name: '联调临时部门' })
})
ok('新增字典项', r.body?.data?.code === 'smoke_dept')
const dictId = r.body?.data?.id
r = await req('/meta/dictionaries')
ok('新字典项即时出现在前端字典接口', r.body?.data?.departments?.some(d => d.code === 'smoke_dept'))
r = await req(`/admin/dictionaries/${dictId}`, { method: 'DELETE' })
ok('删除未引用的字典项', r.status === 200 && r.body?.code === 0)
r = await req('/admin/dictionaries/999999', { method: 'DELETE' })
ok('不存在的字典项 DICTIONARY_NOT_FOUND', r.status === 404 && r.body?.code === 'DICTIONARY_NOT_FOUND')
const moduleDict = await req('/admin/dictionaries?type=module')
const masterDict = (moduleDict.body?.data || []).find(d => d.code === 'master')
r = await req(`/admin/dictionaries/${masterDict.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: false }) })
ok('被引用字典项禁止停用 DICTIONARY_IN_USE', r.status === 409 && r.body?.code === 'DICTIONARY_IN_USE')

console.log('[6] 归档软删与错误码')
r = await req(`/files/${A}`, { method: 'DELETE' })
ok('归档成功', r.body?.data?.status === 'archived')
r = await req(`/files/${A}/download`)
ok('归档后仍可下载最新版本', r.status === 200)
r = await req(`/files/${B}/versions/99`)
ok('不存在的版本 VERSION_NOT_FOUND', r.status === 404 && r.body?.code === 'VERSION_NOT_FOUND')
r = await req('/files?keyword=' + encodeURIComponent('联调测试'))
ok('归档档案不再出现在默认列表', !r.body?.data?.list?.some(f => f.id === A))
r = await req('/no-such-api')
ok('未知接口返回统一错误结构', r.body?.code === 'INVALID_PARAM' && !!r.body?.requestId)

console.log('[7] 归档箱与恢复（防误操作）')
r = await req('/files?status=archived&keyword=' + encodeURIComponent('联调测试'))
ok('归档箱可查到归档档案', r.body?.data?.list?.some(f => f.id === A) && r.body?.data?.pagination?.total === 1)
ok('列表汇总带归档数量角标', r.body?.data?.summary?.archived >= 1)
r = await req('/files?status=all&keyword=' + encodeURIComponent('联调测试'))
ok('status=all 同时返回在档与归档', r.body?.data?.pagination?.total === 2)
r = await req('/files?status=all')
ok('status=all 无其它条件不报 500', r.status === 200 && r.body?.code === 0, JSON.stringify(r.body))
r = await req('/files?status=bogus')
ok('非法 status 返回 INVALID_PARAM', r.status === 400 && r.body?.code === 'INVALID_PARAM')
r = await req(`/files/${A}`)
ok('归档档案详情可读', r.status === 200 && r.body?.data?.status === 'archived')
r = await req(`/files/${A}/versions`)
ok('归档档案版本历史可读', r.status === 200 && r.body?.data?.length === 4)
r = await req(`/files/${A}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ description: 'x' }) })
ok('禁止编辑归档档案', r.status === 404 && r.body?.code === 'FILE_NOT_FOUND')
r = await req(`/files/${A}/versions`, form(NAME, 'X'))
ok('禁止向归档档案追加版本', r.status === 404 && r.body?.code === 'FILE_NOT_FOUND')
r = await req(`/files/${A}/restore`, { method: 'POST' })
ok('一键恢复归档档案', r.status === 200 && r.body?.data?.status === 'active')
r = await req(`/files/${A}/restore`, { method: 'POST' })
ok('重复恢复幂等', r.status === 200)
r = await req('/files?keyword=' + encodeURIComponent('联调测试'))
ok('恢复后重新出现在台账', r.body?.data?.list?.some(f => f.id === A))

console.log('[7b] 恢复同名域冲突处理')
await req(`/files/${A}`, { method: 'DELETE' })
r = await req('/files', form(NAME, 'NEW-ARCHIVE-PERIOD', {
  moduleCode: 'master', phaseCode: 'p3', departmentCode: 'it', updateNote: '归档期间新上传'
}))
const C = r.body?.data?.file?.id
if (C) ids.push(C)
ok('归档期间同名域被新档案占用', r.body?.data?.isNewFile === true)
r = await req(`/files/${A}/restore`, { method: 'POST' })
ok('冲突时恢复返回 SCOPE_CONFLICT', r.status === 409 && r.body?.code === 'SCOPE_CONFLICT', JSON.stringify(r.body))
r = await req(`/files/${C}`, { method: 'DELETE' })
r = await req(`/files/${A}/restore`, { method: 'POST' })
ok('归档新档案后可成功恢复旧档案', r.status === 200 && r.body?.data?.status === 'active')

console.log('[9] 部门资料视图')
r = await req('/meta/department-overview')
ok('部门总览返回部门清单与汇总', Array.isArray(r.body?.data?.departments) && typeof r.body?.data?.summary?.departmentsWithFiles === 'number', JSON.stringify(r.body?.data?.summary))
const itStat = r.body?.data?.departments?.find(d => d.code === 'it')
ok('部门项含档案/版本/归档/字节/最近更新', !!itStat && itStat.fileCount >= 1 && typeof itStat.versionCount === 'number' && typeof itStat.totalBytes === 'number' && 'lastUpdatedAt' in itStat)
r = await req('/files?departmentCode=it&status=all&keyword=' + encodeURIComponent('联调测试'))
ok('按部门查看提供文件列表', r.body?.data?.list?.some(f => f.id === A) && r.body?.data?.list?.every(f => f.departmentCode === 'it'), JSON.stringify(r.body?.data?.list?.map(f => f.departmentCode)))
r = await req('/files?departmentCode=finance&status=all&keyword=' + encodeURIComponent('联调测试'))
ok('另一部门只见本部门资料', r.body?.data?.pagination?.total === 1 && r.body?.data?.list?.[0]?.id === B)

console.log('[9b] 两级部门：层级校验、全路径名称、按一级展开筛选')
const deptList = await req('/admin/dictionaries?type=department')
const itId = (deptList.body?.data || []).find(d => d.code === 'it')?.id
const itName = (deptList.body?.data || []).find(d => d.code === 'it')?.name || 'it'
r = await req('/admin/dictionaries', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ type: 'department', code: 'smoke_it_child', name: '联调二级科室', parentCode: 'it' })
})
ok('在一级部门下创建二级部门', r.body?.data?.code === 'smoke_it_child' && r.body?.data?.parentCode === 'it' && r.body?.data?.level === 2, JSON.stringify(r.body))
if (r.body?.data?.id) dictIds.push(r.body.data.id)
r = await req('/meta/dictionaries')
const childDict = r.body?.data?.departments?.find(d => d.code === 'smoke_it_child')
ok('字典接口返回 parentCode / level', !!childDict && childDict.level === 2 && childDict.parentCode === 'it')
r = await req('/admin/dictionaries', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ type: 'department', code: 'smoke_it_l3', name: '联调三级', parentCode: 'smoke_it_child' })
})
ok('禁止建立三级部门 INVALID_PARAM', r.status === 400 && r.body?.code === 'INVALID_PARAM', JSON.stringify(r.body))
r = await req('/meta/department-overview')
const itNode = r.body?.data?.tree?.find(t => t.code === 'it')
ok('部门总览返回两级树与含下级合计',
  !!itNode && itNode.children.some(c => c.code === 'smoke_it_child') && typeof itNode.totalFileCount === 'number'
  && typeof r.body?.data?.summary?.secondaryCount === 'number', JSON.stringify(r.body?.data?.summary))
r = await req('/files', form('SMOKE_CHILD_DEPT.xlsx', 'CHILD-DEPT', {
  moduleCode: 'master', phaseCode: 'p3', departmentCode: 'smoke_it_child', updateNote: '二级部门资料'
}))
const D = r.body?.data?.file?.id
if (D) ids.push(D)
ok('二级部门可直接作为数据提供部门', !!D && r.body?.data?.file?.departmentCode === 'smoke_it_child', JSON.stringify(r.body))
ok('档案部门名称展示「一级 / 二级」全路径',
  (r.body?.data?.file?.departmentName || '').includes(`${itName} / 联调二级科室`), r.body?.data?.file?.departmentName)
r = await req('/files?departmentCode=it&status=all&keyword=SMOKE_CHILD_DEPT')
ok('按一级部门筛选自动包含其下二级资料', r.body?.data?.pagination?.total === 1 && r.body?.data?.list?.[0]?.id === D, JSON.stringify(r.body?.data?.pagination))
r = await req('/files?departmentCode=smoke_it_child&status=all')
ok('按二级部门筛选只见本级', r.body?.data?.pagination?.total === 1 && r.body?.data?.list?.[0]?.id === D)
r = await req('/admin/dictionaries', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ type: 'department', code: 'smoke_parent', name: '联调临时一级' })
})
const parentId = r.body?.data?.id
if (parentId) dictIds.push(parentId)
r = await req('/admin/dictionaries', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ type: 'department', code: 'smoke_parent_child', name: '联调临时二级', parentCode: 'smoke_parent' })
})
if (r.body?.data?.id) dictIds.push(r.body.data.id)
ok('可新建独立一级部门并在其下建二级', !!parentId && !!r.body?.data?.id)
r = await req(`/admin/dictionaries/${parentId}`, { method: 'DELETE' })
ok('有二级部门的一级禁止删除 DICTIONARY_HAS_CHILDREN', r.status === 409 && r.body?.code === 'DICTIONARY_HAS_CHILDREN', JSON.stringify(r.body))
r = await req(`/admin/dictionaries/${parentId}`, {
  method: 'PATCH', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ parentCode: 'finance' })
})
ok('有二级部门的一级禁止降为二级', r.status === 409 && r.body?.code === 'DICTIONARY_HAS_CHILDREN', JSON.stringify(r.body))
r = await req('/admin/dictionaries/999999', {
  method: 'PATCH', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ parentCode: null })
})
ok('不存在字典项返回 DICTIONARY_NOT_FOUND', r.status === 404 && r.body?.code === 'DICTIONARY_NOT_FOUND')

console.log('[10] 归档无效文件彻底删除')
r = await req(`/files/${A}/permanent`, { method: 'DELETE' })
ok('未归档档案禁止彻底删除 FILE_NOT_ARCHIVED', r.status === 409 && r.body?.code === 'FILE_NOT_ARCHIVED', JSON.stringify(r.body))
r = await req(`/files/${A}`, { method: 'DELETE' })
ok('先归档待删除档案', r.body?.data?.status === 'archived')
r = await req(`/files/${A}/permanent`, { method: 'DELETE', headers: { 'X-User-Name': 'smoke-tester' } })
ok('归档档案彻底删除成功', r.status === 200 && r.body?.data?.versionCount === 4 && String(r.body?.data?.trashPath || '').startsWith('trash/'), JSON.stringify(r.body))
const purgeId = r.body?.data?.purgeLogId
ok('返回审计日志 ID 与删除人', !!purgeId && r.body?.data?.deletedBy === 'smoke-tester')
r = await req(`/files/${A}`)
ok('删除后详情返回 FILE_NOT_FOUND', r.status === 404 && r.body?.code === 'FILE_NOT_FOUND')
r = await req(`/files/${A}/versions`)
ok('删除后版本链不可访问', r.status === 404 && r.body?.code === 'FILE_NOT_FOUND')
r = await req('/admin/purge-logs?limit=8')
const log = (r.body?.data?.list || []).find(l => l.fileId === A)
ok('删除记录可查询且含回收站路径', !!log && log.versionCount === 4 && !!log.trashPath, JSON.stringify(r.body?.data?.list?.[0]))
r = await req(`/files/${A}/permanent`, { method: 'DELETE' })
ok('重复删除返回 FILE_NOT_FOUND', r.status === 404 && r.body?.code === 'FILE_NOT_FOUND')
r = await req('/meta/department-overview')
ok('删除后部门统计同步刷新', r.body?.data?.departments?.find(d => d.code === 'it')?.fileCount === (itStat?.fileCount || 0) - 1)
const chk = await connect(cfg)
const disk = await exec(chk, `echo -n "blobs="; test -e ${cfg.remoteDir}/server/data/blobs/${A} && echo EXISTS || echo GONE; echo -n "trash="; find ${cfg.remoteDir}/server/data/trash -maxdepth 1 -type d -name "${A}-*" | wc -l`)
ok('磁盘版本目录已移入回收站', disk.stdout.includes('blobs=GONE') && disk.stdout.includes('trash=1'), disk.stdout.trim())
chk.end()

console.log('[12] 普通人员权限边界（仅查看与上传）')
const plain = (p, init) => req(p, init, { admin: false, reviewer: false })
r = await plain('/auth/me')
ok('普通人员权限清单全部关闭管理项', r.body?.data?.role === 'user' && r.body?.data?.permissions?.archive === false && r.body?.data?.permissions?.purge === false)
r = await plain('/files')
ok('普通人员可查看文件列表', r.status === 200 && r.body?.code === 0)
r = await plain('/files?status=archived')
ok('普通人员可查看归档箱', r.status === 200)
r = await plain('/admin/dictionaries')
ok('普通人员字典维护被拒 ADMIN_REQUIRED', r.status === 403 && r.body?.code === 'ADMIN_REQUIRED')
r = await plain('/admin/purge-logs')
ok('普通人员删除记录被拒 ADMIN_REQUIRED', r.status === 403 && r.body?.code === 'ADMIN_REQUIRED')
r = await plain(`/files/${B}`, { method: 'DELETE' })
ok('普通人员归档被拒', r.status === 403 && r.body?.code === 'ADMIN_REQUIRED')
r = await plain(`/files/${B}/permanent`, { method: 'DELETE' })
ok('普通人员彻底删除被拒', r.status === 403 && r.body?.code === 'ADMIN_REQUIRED')
r = await plain(`/files/${B}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ description: 'x' }) })
ok('普通人员元数据编辑被拒', r.status === 403 && r.body?.code === 'ADMIN_REQUIRED')
r = await plain(`/files/${C}/restore`, { method: 'POST' })
ok('普通人员恢复被拒', r.status === 403 && r.body?.code === 'ADMIN_REQUIRED')
const forged = await fetch(BASE + `/files/${B}`, { method: 'DELETE', headers: { 'X-User-Name': 'smoke-tester', 'X-Admin-Token': 'forged.token.value' } })
ok('伪造管理员令牌被拒', forged.status === 403)
r = await plain('/files', form('联调测试_普通人员上传.txt', 'PLAIN-UPLOAD', {
  moduleCode: 'master', phaseCode: 'p3', departmentCode: 'it'
}))
ok('普通人员可上传资料', r.status === 200 && r.body?.data?.isNewFile === true, JSON.stringify(r.body))
ok('上传人记录为必填姓名', r.body?.data?.version?.uploadedBy === 'smoke-tester')
const P = r.body?.data?.file?.id
if (P) ids.push(P)
r = await plain(`/files/${P}/versions`, form('联调测试_普通人员上传.txt', 'PLAIN-V2', { updateNote: '普通人员追加版本' }))
ok('普通人员可追加版本', r.status === 200 && r.body?.data?.version?.versionNo === 2)

console.log('[13] 数据变更指纹（页面自动刷新依据）')
r = await req('/meta/revision')
const rev0 = r.body?.data?.revision
ok('revision 接口返回 16 位指纹与检查时间', /^[a-f0-9]{16}$/.test(rev0 || '') && !!r.body?.data?.checkedAt, JSON.stringify(r.body?.data))
r = await req('/files', form('联调测试_指纹.txt', 'REVISION-CHECK', {
  moduleCode: 'master', phaseCode: 'p3', departmentCode: 'it'
}))
const R = r.body?.data?.file?.id
if (R) ids.push(R)
r = await req('/meta/revision')
const rev1 = r.body?.data?.revision
ok('新文件上传后指纹立即变化', !!rev1 && rev1 !== rev0, `${rev0} -> ${rev1}`)
r = await req('/meta/revision')
ok('无数据变更时指纹保持稳定', r.body?.data?.revision === rev1)

console.log('[14] 文件审核员与审核状态流转')
const asReviewer = (p, init) => req(p, init, { admin: false })
const asAdmin = (p, init) => req(p, init, { reviewer: false })
const reviewPatch = (body) => ({
  method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
})
r = await asAdmin(`/files/${B}`)
ok('新档案默认审核状态为待审核', r.body?.data?.reviewStatus === 'pending', JSON.stringify(r.body?.data?.reviewStatus))
r = await asAdmin('/files?keyword=' + encodeURIComponent('联调测试'))
ok('列表汇总含审核状态计数', typeof r.body?.data?.summary?.reviewPending === 'number' && r.body?.data?.summary?.reviewPending >= 1)
r = await req('/auth/reviewer-login', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'wrong' })
}, { admin: false, reviewer: false })
ok('审核员错误口令 REVIEWER_PASSWORD_INVALID', r.status === 401 && r.body?.code === 'REVIEWER_PASSWORD_INVALID')
r = await req('/auth/reviewer-login', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: cfg.reviewerPassword })
}, { admin: false, reviewer: false })
reviewerToken = r.body?.data?.token || ''
ok('审核员口令登录成功', !!reviewerToken && r.body?.data?.role === 'reviewer', JSON.stringify(r.body))
r = await asReviewer('/auth/me')
ok('审核员角色与权限清单', r.body?.data?.role === 'reviewer' && r.body?.data?.permissions?.review === true && r.body?.data?.permissions?.archive === false, JSON.stringify(r.body?.data))
const reviewDl = await fetch(BASE + `/files/${B}/download`, { headers: { 'X-User-Name': 'smoke-tester', 'X-Reviewer-Token': reviewerToken } })
ok('审核员可下载当前版本线下审核', (await reviewDl.text()) === 'CONTENT-OTHER-DEPT')
r = await plain(`/files/${B}/review`, reviewPatch({ result: 'approved' }))
ok('普通人员不能登记审核结论 REVIEWER_REQUIRED', r.status === 403 && r.body?.code === 'REVIEWER_REQUIRED')
r = await asReviewer(`/files/${B}/review`, reviewPatch({ result: 'bogus' }))
ok('非法审核结论 REVIEW_RESULT_INVALID', r.status === 400 && r.body?.code === 'REVIEW_RESULT_INVALID')
r = await asReviewer(`/files/${B}/review`, reviewPatch({ result: 'rejected', reason: '仅填原因' }))
ok('不通过缺修改要求被拒 REVIEW_FIELDS_REQUIRED', r.status === 400 && r.body?.code === 'REVIEW_FIELDS_REQUIRED')
r = await asReviewer(`/files/${C}/review`, reviewPatch({ result: 'approved' }))
ok('禁止审核归档档案 REVIEW_NOT_ALLOWED', r.status === 409 && r.body?.code === 'REVIEW_NOT_ALLOWED', JSON.stringify(r.body))
const forgedReview = await fetch(BASE + `/files/${B}/review`, {
  method: 'PATCH', headers: { 'Content-Type': 'application/json', 'X-User-Name': 'other-person', 'X-Reviewer-Token': reviewerToken },
  body: JSON.stringify({ result: 'approved' })
})
ok('审核员令牌与上传人绑定，他人不可用', forgedReview.status === 403)
const roleSwap = await fetch(BASE + `/files/${B}/review`, {
  method: 'PATCH', headers: { 'Content-Type': 'application/json', 'X-User-Name': 'smoke-tester', 'X-Reviewer-Token': adminToken },
  body: JSON.stringify({ result: 'approved' })
})
ok('管理员令牌不能冒充审核员令牌头', roleSwap.status === 403)

const revBefore = (await asAdmin('/meta/revision')).body?.data?.revision
r = await asReviewer(`/files/${B}/review`, reviewPatch({
  result: 'rejected', reason: '缺少必填字段：物料编码', requirement: '补齐物料编码并核对期初余额后重新上传新版本'
}))
ok('审核不通过登记成功并写入原因与修改要求',
  r.status === 200 && r.body?.data?.file?.reviewStatus === 'rejected'
  && r.body?.data?.file?.reviewReason === '缺少必填字段：物料编码'
  && r.body?.data?.file?.reviewRequirement.includes('补齐物料编码')
  && r.body?.data?.file?.reviewedBy === 'smoke-tester', JSON.stringify(r.body?.data))
const revAfter = (await asAdmin('/meta/revision')).body?.data?.revision
ok('审核结论变更后 revision 指纹变化（触发自动刷新）', !!revAfter && revAfter !== revBefore, `${revBefore} -> ${revAfter}`)
r = await asAdmin(`/files?reviewStatus=rejected&keyword=${encodeURIComponent('联调测试')}`)
ok('按审核状态筛选不通过档案', r.body?.data?.pagination?.total === 1 && r.body?.data?.list?.[0]?.id === B, JSON.stringify(r.body?.data?.pagination))
r = await asAdmin('/files?reviewStatus=bogus')
ok('非法审核状态筛选 INVALID_PARAM', r.status === 400 && r.body?.code === 'INVALID_PARAM')
r = await asReviewer(`/files/${B}/reviews`)
ok('审核记录含不通过原因与修改要求',
  r.body?.data?.currentStatus === 'rejected' && r.body?.data?.list?.[0]?.action === 'rejected'
  && !!r.body?.data?.list?.[0]?.reason && !!r.body?.data?.list?.[0]?.requirement, JSON.stringify(r.body?.data?.list?.[0]))
r = await plain(`/files/${B}/reviews`)
ok('普通人员/数据提供部门可查看审核记录', r.status === 200 && r.body?.data?.list?.length >= 1)
r = await asAdmin('/meta/review-summary')
ok('审核概览统计不通过数量', r.body?.data?.rejected >= 1, JSON.stringify(r.body?.data))
r = await asReviewer(`/files/${B}`, { method: 'DELETE' })
ok('审核员仍不能归档 ADMIN_REQUIRED', r.status === 403 && r.body?.code === 'ADMIN_REQUIRED')
r = await asReviewer('/admin/dictionaries')
ok('审核员仍不能维护字典 ADMIN_REQUIRED', r.status === 403 && r.body?.code === 'ADMIN_REQUIRED')
r = await asReviewer(`/files/${B}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ description: 'x' }) })
ok('审核员仍不能编辑元数据 ADMIN_REQUIRED', r.status === 403 && r.body?.code === 'ADMIN_REQUIRED')
r = await asAdmin(`/files/${B}/review`, reviewPatch({ result: 'approved' }))
ok('管理员自动具备审核权限，可标记审核通过', r.status === 200 && r.body?.data?.file?.reviewStatus === 'approved' && r.body?.data?.file?.reviewReason === '', JSON.stringify(r.body?.data?.file?.reviewStatus))
r = await asReviewer(`/files/${B}/review`, reviewPatch({ result: 'pending' }))
ok('审核员可重置为待审核', r.status === 200 && r.body?.data?.file?.reviewStatus === 'pending')
r = await asAdmin(`/files/${B}/versions`, form(NAME, 'CONTENT-AFTER-REVIEW', { updateNote: '按审核意见修改后重传' }))
ok('追加新版本自动回到待审核', r.status === 200 && r.body?.data?.file?.reviewStatus === 'pending' && r.body?.data?.file?.reviewedBy === '', JSON.stringify(r.body?.data?.file?.reviewStatus))
r = await asAdmin(`/files/${B}/reviews`)
ok('审核记录含追加版本自动重置留痕', r.body?.data?.list?.some(l => l.action === 'upload' && l.versionNo === 2), JSON.stringify(r.body?.data?.list?.map(l => l.action)))
r = await asAdmin('/meta/department-overview')
ok('部门总览含审核状态统计', typeof r.body?.data?.departments?.find(d => d.code === 'finance')?.reviewPendingCount === 'number')

console.log('[11] 清理联调数据')
const conn = await connect(cfg)
const sqlIds = ids.map(i => `'${i}'`).join(',')
const sqlDictIds = dictIds.length ? dictIds.join(',') : '0'
const c = await exec(conn, `mysql -u root ${cfg.db.name} -e "DELETE FROM purge_logs WHERE file_id IN (${sqlIds}); DELETE FROM review_logs WHERE file_id IN (${sqlIds}); DELETE FROM files WHERE id IN (${sqlIds}); DELETE FROM dictionaries WHERE id IN (${sqlDictIds});" ; rm -rf ${ids.map(i => `${cfg.remoteDir}/server/data/blobs/${i}`).join(' ')}; rm -rf ${cfg.remoteDir}/server/data/trash/${A}-*; echo CLEANED; mysql -u root ${cfg.db.name} -e "SELECT (SELECT COUNT(*) FROM files) AS files, (SELECT COUNT(*) FROM dictionaries) AS dicts; SELECT code FROM dictionaries WHERE code LIKE 'smoke_%' OR code LIKE 'smoke-it%'"`)
console.log('  ' + c.stdout.trim().replace(/\n/g, ' | '))
console.log('  ' + c.stdout.trim())
conn.end()

console.log(`\n=== 结果：${pass} 通过 / ${fail} 失败 ===\n`)
process.exit(fail ? 1 : 0)

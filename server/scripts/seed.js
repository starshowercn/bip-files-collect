import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import { query, closePool } from '../src/db/index.js'
import { ensureDirs, config } from '../src/config/index.js'
import { createOrAppend } from '../src/services/fileService.js'

ensureDirs()

export const DEFAULT_DICTIONARIES = {
  module: [
    ['org', '组织与人员'], ['master', '基础主数据'], ['fi', '财务会计'], ['scm', '供应链'],
    ['mfg', '生产制造'], ['hr', '人力资源'], ['budget', '预算与资金'],
    ['sys', '系统权限'], ['opening', '期初数据']
  ],
  phase: [
    ['p1', '项目调研'], ['p2', '蓝图设计'], ['p3', '数据准备'], ['p4', '配置开发'],
    ['p5', '导入校验'], ['p6', 'UAT 测试'], ['p7', '上线切换']
  ],
  department: [
    ['finance', '财务部'], ['hr_dept', '人力资源部'], ['purchase', '采购部'], ['sales', '销售部'],
    ['production', '生产部'], ['warehouse', '仓储物流部'], ['it', '信息技术部'],
    ['asset', '资产管理部'], ['budget_dept', '预算管理部'], ['pmo', '项目经理办公室']
  ]
}

async function seedDictionaries () {
  let n = 0
  for (const [type, items] of Object.entries(DEFAULT_DICTIONARIES)) {
    for (let i = 0; i < items.length; i++) {
      const [code, name] = items[i]
      const r = await query(
        'INSERT IGNORE INTO dictionaries (type, code, name, sort_no, enabled) VALUES (?, ?, ?, ?, 1)',
        [type, code, name, (i + 1) * 10]
      )
      n += r.affectedRows
    }
  }
  console.log(`[seed] 默认字典新增 ${n} 项（已存在则跳过）`)
}

const SAMPLES = [
  { name: '组织架构与岗位清单.xlsx', moduleCode: 'org', phaseCode: 'p1', departmentCode: 'hr_dept', description: '集团及下属公司组织架构、部门与岗位设置清单，用于组织建模。', user: '张敏', notes: ['首版收集完成，含 12 家法人主体。', '补充事业部层级与岗位编制。'] },
  { name: '人员基础信息导入模板.xlsx', moduleCode: 'org', phaseCode: 'p3', departmentCode: 'hr_dept', description: '人员主数据批量导入模板，含必填字段与校验规则说明。', user: '张敏', notes: ['按 BIP 标准模板整理。'] },
  { name: '客商主数据对照表.xlsx', moduleCode: 'master', phaseCode: 'p3', departmentCode: 'sales', description: '客户与供应商编码、名称、税号与旧系统编码对照关系。', user: '李强', notes: ['初版，覆盖 320 家客户。', '修正税号格式并补充 45 家客户。', '按蓝图评审意见新增分类字段。'] },
  { name: '会计科目体系表.xlsx', moduleCode: 'fi', phaseCode: 'p2', departmentCode: 'finance', description: '集团统一会计科目表、辅助核算维度与科目级次。', user: '王芳', notes: ['蓝图确认版。'] },
  { name: '期初余额导入表.xlsx', moduleCode: 'opening', phaseCode: 'p5', departmentCode: 'finance', description: '各账套期初科目余额、往来与未清项，含校验合计。', user: '王芳', notes: ['首次导入数据。', '按试算平衡结果调整 3 笔分录。'] },
  { name: '供应商准入清单.xlsx', moduleCode: 'scm', phaseCode: 'p3', departmentCode: 'purchase', description: '合格供应商名录及资质、付款条件、账期信息。', user: '陈杰', notes: ['采购部提供初版。'] },
  { name: '物料编码规则说明.docx', moduleCode: 'master', phaseCode: 'p2', departmentCode: 'production', description: '物料分类、编码规则与属性维护规范的说明文档。', user: '赵磊', notes: ['蓝图附件。'] },
  { name: '系统角色权限矩阵.xlsx', moduleCode: 'sys', phaseCode: 'p4', departmentCode: 'it', description: '角色、功能权限、数据权限与不相容职责矩阵。', user: '刘洋', notes: ['配置初稿。', '按内控要求补充互斥规则。'] },
  { name: 'UAT 测试案例集.xlsx', moduleCode: 'fi', phaseCode: 'p6', departmentCode: 'pmo', description: '财务域 UAT 测试场景、步骤与预期结果。', user: '孙倩', notes: ['验收测试基线。'] },
  { name: '预算科目映射表.xlsx', moduleCode: 'budget', phaseCode: 'p2', departmentCode: 'budget_dept', description: '预算科目与会计科目、责任中心的映射关系。', user: '周琳', notes: ['蓝图确认版。'] },
  { name: '固定资产卡片导入表.xlsx', moduleCode: 'opening', phaseCode: 'p5', departmentCode: 'asset', description: '资产卡片、折旧方法与累计折旧期初数据。', user: '吴昊', notes: ['资产管理部核对后提交。'] },
  { name: '仓储与库位对照表.xlsx', moduleCode: 'scm', phaseCode: 'p3', departmentCode: 'warehouse', description: '仓库、库区、库位与组织归属对照。', user: '陈杰', notes: ['初版。'] }
]

async function seedFiles () {
  const rows = await query("SELECT COUNT(*) AS n FROM files WHERE status = 'active'")
  if (Number(rows[0].n) > 0) {
    console.log('[seed] 档案表已有数据，跳过演示文件')
    return
  }
  let total = 0
  for (const s of SAMPLES) {
    for (let i = 0; i < s.notes.length; i++) {
      const tmp = path.join(config.storage.tmpDir, `${crypto.randomUUID()}.upload`)
      await fsp.writeFile(tmp,
        `用友BIP 初始化资料收集 - 演示数据\n文件名：${s.name}\n版本：v${i + 1}\n更新说明：${s.notes[i]}\n上传人：${s.user}\n生成时间：${new Date().toISOString()}\n`,
        'utf8')
      const result = await createOrAppend({
        file: { originalname: s.name, path: tmp, mimetype: 'application/octet-stream' },
        body: {
          moduleCode: s.moduleCode, phaseCode: s.phaseCode, departmentCode: s.departmentCode,
          description: s.description, updateNote: s.notes[i]
        },
        user: s.user
      })
      total++
      if (i === 0) console.log(`[seed] 建档 ${s.name} (${result.file.id.slice(0, 8)})`)
    }
  }
  console.log(`[seed] 演示数据完成：${SAMPLES.length} 份档案 / ${total} 个版本`)
}

await seedDictionaries()
// SEED_DEMO=0 时只初始化字典，不注入演示档案（台账清空后重新部署不会又冒出文件）
if (process.env.SEED_DEMO === '0') {
  console.log('[seed] SEED_DEMO=0，跳过演示档案')
} else {
  await seedFiles()
}
await closePool()

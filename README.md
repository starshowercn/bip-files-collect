# 用友 BIP 系统初始化资料收集 · 前后端文件管理系统

面向用友 BIP 初始化项目组的资料归集平台：按模块 / 阶段 / **两级数据提供部门**分类，支持关键词与多条件筛选、上传下载、描述编辑、字典维护、按部门查看提供文件、归档箱与一键恢复、归档无效文件彻底删除、**文件审核员线下审核与线上确认状态（含不通过原因与修改要求）**、**新资料/审核状态自动刷新与弹出提示**，以及**同名文件自动升版 + 历史版本追溯**。

> 误归档不必找管理员：归档只从台账隐藏，文件与全部版本完整保留。顶部「归档箱」可查看、下载、核对版本并一键恢复；归档成功后的提示条也带「撤销」。若归档期间又上传了同名新档案，需先归档新档案再恢复（返回 `SCOPE_CONFLICT` 并给出提示）。
>
> 确认为无效的资料可在归档箱「彻底删除」：需输入完整文件名并勾选确认，后端只允许删除已归档档案（`FILE_NOT_ARCHIVED` 保护），删除前写 `purge_logs` 审计，磁盘文件移入 `server/data/trash/` 保留宽限期，归档箱底部可查看最近删除记录。
>
> **权限说明**：首次访问必须填写上传人（保存在本浏览器，右上角可切换）。普通人员可浏览、下载、上传与追加版本，看不到归档/编辑/删除/字典维护入口，后端也会拦截（`403 ADMIN_REQUIRED`）。管理员从右上角「管理员登录」输入口令，服务端签发与姓名绑定、默认 8 小时有效的 HMAC 令牌；口令修改入口为 `deploy/deploy.config.json` 的 `adminPassword`，详见 [`docs/DEPLOY.md`](docs/DEPLOY.md)。
>
> **文件审核员与审核状态**：新增独立「审核员登录」入口与口令（`deploy/deploy.config.json` 的 `reviewerPassword`）。审核员下载资料做线下审核后，在线把档案标记为「审核通过 / 审核不通过 / 重置为待审核」；不通过时**必须填写不通过原因与修改要求说明**，数据提供部门可在「审核记录」查看。每份提交文件都有审核状态（新档案与每个新版本默认「待审核」，追加版本自动重置），列表/归档箱/部门页均可查看，筛选栏与「审核待办」可按状态过滤。审核员**仅能审核与下载**，不能归档、删除、改元数据或维护字典；管理员登录后自动具备审核权限。审核结论全部写入 `review_logs` 留痕，且会触发各在线页面自动刷新与提示。
>
> **两级部门**：现有部门默认全为一级，管理员可在「分类字典维护 → 数据提供部门」为一级部门建立二级部门，也可编辑「上级部门」把现有部门重新归拢（最多两级）。一二级部门都能直接挂资料；上传/筛选/编辑下拉按一级分组展示，部门资料页侧栏为可展开的两级树，点击一级会同时看到本级与其下所有二级的资料。
>
> **自动刷新**：页面每 10 秒检测一次数据变更，其他人上传或升版后无需手动刷新，列表/字典/归档箱/部门页自动更新并弹出提示；右上角「自动刷新 开/关」可暂停。

## 一、技术栈与假设（确认版）

| 项 | 选型 |
|---|---|
| 后端 | Node.js 22 + Express 4 + **MySQL 8.4**（mysql2 连接池）+ multer |
| 前端 | Vue 3 + Vite 7 + TypeScript，自研轻量 CSS 组件 |
| 部署 | 单台 Ubuntu 服务器：nginx（80）→ Express（8080），pm2 守护 |
| 身份与权限 | **上传人必填**（`X-User-Name`，中文编码传递）；三类角色 `user` / `reviewer` / `admin`，管理员与审核员各凭独立口令登录换取与姓名绑定的签名令牌；普通人员只可查看/下载/上传/看审核记录，审核员可登记审核结论，管理员拥有全部管理权限并自动具备审核权限 |
| 通信 | REST + JSON；上传 `multipart/form-data`；前端一律使用相对 `/api` |
| 存储 | MySQL 存字典/档案/版本元数据；物理文件落 `server/data/blobs/<fileId>/v<n>/` |

**同名文件判定范围（含部门）**：`模块 + 阶段 + 数据提供部门（最终选中的一级/二级编码）+ 归一化文件名`，其中归一化 = Unicode NFC + 去首尾空白 + 大小写折叠（保留扩展名）。命中即追加 `v(n+1)`，历史版本**永不覆盖**；落在 `files.scope_key` 生成列 + 唯一索引上，仅 `active` 行参与约束，归档后同名域释放。

## 二、目录结构

```
FilesCollect/
├── README.md                       # 本文件
├── docs/
│   ├── API.md                      # 接口定义 / 参数 / 响应 / 错误码
│   ├── DATA_MODEL.md               # 表结构、索引、版本控制规则
│   ├── ARCHITECTURE.md             # 模块划分与扩展点
│   └── DEPLOY.md                   # 部署说明与「IP 修改入口」
├── server/
│   ├── package.json
│   ├── .env.example                # 数据库 / 端口 / 存储配置模板
│   ├── src/
│   │   ├── server.js  app.js       # 启动入口、Express 装配（含前端静态托管）
│   │   ├── config/index.js         # 配置集中读取
│   │   ├── db/{index.js,schema.sql}# 连接池、事务、DDL
│   │   ├── repositories/          # fileRepository / versionRepository /
│   │   │                         # dictionaryRepository / purgeLogRepository / reviewLogRepository
│   │   ├── services/              # fileService / queryService / versionService /
│   │   │                         # storageService / dictionaryService / departmentService /
│   │   │                         # revisionService / authService / reviewService / serialize
│   │   ├── controllers/           # fileController / versionController / metaController / authController
│   │   ├── routes/index.js
│   │   ├── middleware/            # upload / requestContext / identity / errorHandler
│   │   └── utils/                 # errors / response / normalize / validate
│   ├── scripts/{init-db.js,seed.js}
│   └── data/{blobs,tmp,trash}/    # 运行期生成；trash 为彻底删除回收站
├── web/
│   ├── package.json  vite.config.ts  index.html  tsconfig.json
│   └── src/
│       ├── main.ts  App.vue
│       ├── api/{client,files,types}.ts
│       ├── components/{FilterBar,ModuleSidebar,FileTable,UploadDialog,
│       │               VersionDrawer,EditDescriptionDialog,DictionaryManager,
│       │               ArchiveView,PurgeDialog,DepartmentView,DepartmentSelect,
│       │               IdentityDialog,AdminLoginDialog,ReviewerLoginDialog,
│       │               ReviewDialog,ReviewHistoryDialog}.vue
│       ├── styles/main.css  utils/{format,departments,review}.ts
│       └── dist/                   # 构建产物（由 Express 托管）
└── deploy/
    ├── deploy.config.json          # ★ IP / 账号 / 端口 唯一修改入口
    ├── ssh.mjs                    # SSH + SFTP 工具
    ├── setup-server.mjs           # 首次安装 Node/MySQL/nginx/pm2
    ├── deploy.mjs                 # 上传代码、安装依赖、建表、种子、启动
    └── probe.mjs / aptcheck.mjs   # 环境探测辅助
```

## 三、本地开发

```bash
# 1) 准备 MySQL，并在 server/.env 写入连接信息（键名见 docs/DEPLOY.md 配置分层）
cd server && npm install
npm run init-db                    # 建表（幂等）
npm run seed                       # 默认字典 + 演示数据（幂等）
npm start                          # http://localhost:8080

# 2) 前端（另一终端）
cd web && npm install && npm run dev   # http://localhost:5173，/api 代理到 8080
```

生产构建：`cd web && npm run build`，产物 `web/dist` 由 Express 直接托管，单端口访问。

## 四、部署到 192.168.3.166

已完成部署，访问 **http://192.168.3.166/**（API 在 `/api`）。完整步骤、服务管理命令与 **IP 变更修改入口** 见 [`docs/DEPLOY.md`](docs/DEPLOY.md)。一句话：改 `deploy/deploy.config.json` 的 `host`，再执行 `node deploy/setup-server.mjs && node deploy/deploy.mjs`；前端使用相对 `/api`，无需改动。

**跨操作系统裸机部署**：在 Windows / Linux / macOS 全新机器上从零安装与配置的完整方案见 [`docs/BARE_METAL_DEPLOY.md`](docs/BARE_METAL_DEPLOY.md)；已整理为一份一键脚本 `node deploy/bare-metal-setup.mjs`（先加 `--dry-run` 预览）。

## 五、默认字典（可在「分类字典维护」页面增删改启停）

- **初始化模块**：组织与人员、基础主数据、财务会计、供应链、生产制造、人力资源、预算与资金、系统权限、期初数据
- **初始化阶段**：项目调研 → 蓝图设计 → 数据准备 → 配置开发 → 导入校验 → UAT 测试 → 上线切换
- **数据提供部门**：财务部、人力资源部、采购部、销售部、生产部、仓储物流部、信息技术部、资产管理部、预算管理部、项目经理办公室

新增能力：文件审核员（独立口令）、三态审核状态与原因/修改要求、审核留痕、追加版本自动重审、按审核状态筛选与待办角标。

首版保留：归档软删、指定档案追加版本、演示种子数据。已被档案引用的字典项只能停用/编辑名称，不能删除或停用（防止产生孤儿元数据）。

## 六、口令与凭据：部署时指定

本仓库**不包含任何真实口令或密钥**。部署者需自行指定：

| 用途 | 指定位置 | 说明 |
|---|---|---|
| 远程部署 SSH 口令 | 复制 `deploy/deploy.config.example.json` 为 `deploy/deploy.config.json` 填 `password`，或设 `BIP_SSH_PASSWORD` | 该文件与 `deploy.config.local.json`、`server/.env` 均在 `.gitignore` 中，不会入库 |
| 管理员 / 审核员 / 数据库口令 | 同上的 `adminPassword` / `reviewerPassword` / `db.password`，或 `BIP_ADMIN_PASSWORD` / `BIP_REVIEWER_PASSWORD` / `BIP_DB_PASSWORD` | 远程部署由 `deploy/deploy.mjs` 写入服务器 `.env`；环境变量优先级最高 |
| 裸机一键部署 | `node deploy/bare-metal-setup.mjs --admin-password=... --reviewer-password=... --db-password=...` | 不传则随机生成，仅在控制台打印一次，写入 `server/.env` |

配置加载优先级：环境变量 > `deploy/deploy.config.local.json` > `deploy/deploy.config.json` > 仓库内的 `deploy/deploy.config.example.json`。`server/.env.example` 与 `docs/BARE_METAL_DEPLOY.md` 中的口令位均为空值或占位符。

## 七、著作权属

本系统著作权属 **Lin XueSong**（© 2026 保留所有权利）。页面底部与 `web/index.html` 的 `author` / `copyright` 元数据同步标注。

# 模块划分与扩展说明

## 一、分层

```
Vue 3 页面/组件
  └─ api/client.ts（统一响应包、ApiError、下载、身份头注入） → api/files.ts → api/types.ts
        ↓ HTTP /api（相对路径，同域；X-User-Name 必填 + X-Admin-Token / X-Reviewer-Token 可选）
Express app.js → routes（requireUser / requireAdmin / requireReviewer 权限挂载） → controllers → services → repositories → MySQL
                                    └→ storageService → 本地文件仓库
middleware：requestContext（姓名解析 + 双角色令牌验签）、identity（身份/管理员/审核员守卫）、upload（multer 校验）、errorHandler
```

职责边界：
- **controllers**：只做参数取值与 `ok()` 响应，不含业务规则。
- **services**：全部业务规则。`fileService` 负责上传/同名判定/事务/补偿与元数据编辑；`queryService` 负责动态 SQL 筛选（含一级部门展开）；`versionService` 负责版本查询与下载解析；`dictionaryService` 负责字典校验、两级层级规则与维护；`departmentService` 负责部门维度聚合与树形总览；`revisionService` 负责数据变更指纹；`authService` 负责管理员/审核员双角色口令校验、令牌签发/验签与权限清单；`reviewService` 负责审核结论登记、审核留痕与追加版本重置；`storageService` 负责物理文件与回收站转移；`serialize.js` 统一 DTO（部门名称输出「一级 / 二级」全路径）。
- **repositories**：唯一持有 SQL 的地方，事务内方法接收 `conn`，事务外方法用连接池 `query()`。
- **utils**：错误码表、响应包、归一化、参数校验。

## 二、前端模块

| 模块 | 职责 |
|---|---|
| `App.vue` | 页面编排、筛选/分页状态、Toast 反馈、弹窗生命周期；`revision` 轮询驱动的自动刷新与开关 |
| `FilterBar.vue` | 关键词（320ms 防抖）+ 阶段/部门/审核状态/上传人/日期区间多条件筛选 |
| `ModuleSidebar.vue` | 按模块、阶段分类导航，带档案数角标 |
| `FileTable.vue` | 列表、扩展名标识、排序、行操作 |
| `UploadDialog.vue` | 拖拽上传与指定档案追加新版本（同一组件两种模式） |
| `VersionDrawer.vue` | 版本链时间线、最新版本徽标、更新说明/上传人/部门/时间、指定版本下载 |
| `EditDescriptionDialog.vue` | 描述编辑 + 分类调整（含同名域冲突提示） |
| `ArchiveView.vue` | 归档箱：已归档档案的筛选、归档人/时间、恢复、版本查看与下载、彻底删除与删除记录 |
| `PurgeDialog.vue` | 彻底删除二次确认：危险提示、档案明细、输入完整文件名校验、勾选确认 |
| `DepartmentView.vue` | 部门资料视图：两级树形侧栏（可展开、一级角标含下级）、统计条、条件筛选、该部门文件清单与操作 |
| `DictionaryManager.vue` | 三类字典新增/编辑/启停/删除与引用数展示；部门 Tab 按两级树展示，可设上级部门（仅管理员可见） |
| `DepartmentSelect.vue` + `utils/departments.ts` | 统一的两级部门下拉（一级为 optgroup 本级选项，二级缩进），供上传/筛选/编辑/归档箱复用 |
| `IdentityDialog.vue` | 首次进入强制填写上传人、右上角切换姓名（切换后清除管理员令牌） |
| `AdminLoginDialog.vue` | 管理员口令登录，成功后本地保存令牌与有效期 |
| `ReviewerLoginDialog.vue` | 审核员独立口令登录，成功后本地保存审核员令牌与有效期 |
| `ReviewDialog.vue` | 审核操作：下载当前版本线下审核、选择通过/不通过/重置、填写不通过原因与修改要求说明 |
| `ReviewHistoryDialog.vue` | 单档案审核留痕时间线，展示不通过原因与修改要求 |
| `utils/review.ts` | 审核状态标签/颜色/提示、留痕动作名称的统一映射 |

`App.vue` 持有来自 `GET /api/auth/me` 的 `isAdmin` / `isReviewer` / `canReview` 三个派生状态：管理类按钮与「分类字典维护」导航按 `isAdmin` 显隐，审核操作与「审核待办」按 `canReview` 显隐；管理员登录后自动具备审核权限。管理员与审核员令牌分别存放于 `bip-admin-token` / `bip-reviewer-token`，按有效期自动带上对应请求头；切换上传人会清除两个令牌。即使绕过 UI，后端 `requireAdmin` / `requireReviewer` 仍会拦截，前端只做体验优化、后端是唯一权限判定点。

状态反馈统一由 `App.vue` 的 Toast 承载：成功给出动作与文件名，失败展示 `错误码 + requestId`；表格顶部有加载进度条、空态与骨架提示，按钮带 loading 禁用。

**自动刷新**：`App.vue` 每 10 秒轮询 `GET /api/meta/revision`（页面隐藏时跳过，回到页面立即检查），指纹变化即刷新字典/列表/归档箱/部门页并弹出 Toast（档案数增加时提示「发现 N 份新上传资料」，审核统计变化时提示「审核状态有更新」并显示三态计数，否则提示「数据已更新」）；本地写操作后 `syncRevision()` / `syncReviewKey()` 同步指纹与审核计数避免重复提示，右上角可暂停。轮询失败静默处理。

**审核与版本联动**：`fileService.createOrAppend` 在上传事务内调用 `reviewService.logVersionReset`，新版本落库的同时把 `files.review_status` 重置为 `pending` 并写 `review_logs`；落盘失败补偿事务会一并删除该条留痕。审核结论变更也写入 `review_logs`，因此 revision 指纹能覆盖审核状态变化，其他在线页面自动刷新。

## 三、扩展点

| 需求 | 改动位置 |
|---|---|
| 换数据库（PostgreSQL 等） | 仅替换 `repositories/` 与 `db/index.js`，services 不变 |
| 换对象存储（MinIO / OSS / S3） | 实现 `storageService` 的 `put / stat / createReadStream / removeVersionDir / moveToTrash` 接口 |
| 回收站自动清理 / 到期删除 | 定时扫描 `data/trash` 与 `purge_logs.deleted_at`，清理时同步置空 `trash_path` |
| 接统一身份 / SSO | `middleware/requestContext.js` 从 JWT/会话解析 `req.currentUser` 与角色，替换 `authService` 的口令登录；`identity.js` 守卫与前端 `isAdmin` 契约不变 |
| 多管理员 / 分级权限 | `authService` 的 payload 增加角色与部门范围，在 `requireAdmin` 后按 `permissions` 细分守卫 |
| 加部门级权限 | `requestContext` 注入用户部门，在 `queryService.buildWhere` 加过滤条件 |
| 加标签 / 通用审计日志 | 新增 `services/` 与 `repositories/`，`fileService` 事务内追加写入；审核流已由 `reviewService` + `review_logs` 落地 |
| 多人会签 / 分级审核 | 在 `review_logs` 上扩展 `review_tasks` 与角色范围，复用 `requireReviewer` 守卫 |
| 新分类维度 | `dictionaries` 表加 type + `dictionaryService.DICT_TYPES` + 前端字典页 Tab |
| 部门扩展到三级以上 | 放开 `assertParent` 的「父必须一级」与 `DICTIONARY_HAS_CHILDREN` 约束，`expandDepartmentCodes` 改为递归展开；`parent_code` 结构本身已支持 |
| 全文检索 | 在 `queryService` 的 keyword 分支替换为 ES/MySQL FULLTEXT |
| 大文件分片上传 | `middleware/upload.js` 加分片合并，落盘仍走 `storageService.put` |

## 四、关键约定

1. 前端**只使用相对 `/api`**，不硬编码服务器 IP；同域 nginx 反代，IP 变化前端零改动。
2. 所有分类名称来自 `/api/meta/dictionaries`，前端不内置字典。
3. 文件名同名判定与落盘路径规则分别集中在 `utils/normalize.js` 与 `services/storageService.js`，避免规则散落。
4. 所有异常由 `AppError(code)` 抛出、`errorHandler` 统一转成 `{code,message,data,requestId}`。

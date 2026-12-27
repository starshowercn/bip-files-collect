# 接口定义

Base URL：`/api`（同源，前端无需知道服务器 IP）。除下载接口外一律 JSON。

## 统一响应结构

```json
{ "code": 0, "message": "ok", "data": { }, "requestId": "3f9c..." }
```

失败时 `code` 为业务错误码字符串，`data` 为 `null` 或错误明细，`X-Request-Id` 同步写入响应头：

```json
{ "code": "FILE_NOT_FOUND", "message": "文件档案不存在或已归档", "data": null, "requestId": "3f9c..." }
```

请求头：`X-User-Name`（**必填**，上传人姓名，中文需 `encodeURIComponent`）、`X-Admin-Token`（管理员令牌）、`X-Reviewer-Token`（文件审核员令牌）、`X-Request-Id`（可选，用于链路追踪）。

> **身份与权限**：上传人必须填写，不再回退 `anonymous`；除 `/api/health` 与 `/api/auth/*` 的登录动作外，所有接口缺失该头返回 `401 USER_REQUIRED`。三类角色：`user`（普通人员）、`reviewer`（文件审核员）、`admin`（管理员，自动具备审核权限）。普通人员只能查看/下载/上传（含追加版本）与查看审核记录；登记审核结论需审核员或管理员令牌，缺失或无效返回 `403 REVIEWER_REQUIRED`；归档、恢复、彻底删除、元数据编辑、字典维护与删除记录查询需管理员令牌，返回 `403 ADMIN_REQUIRED`。角色完全由服务端验签判定，前端不可伪造。

## 认证接口

| 方法 | 路径 | 请求参数 | 响应 `data` |
|---|---|---|---|
| POST | `/api/auth/admin-login` | JSON `{password}`；头 `X-User-Name` 必填 | `{token, expiresAt, role:'admin', user}` |
| POST | `/api/auth/reviewer-login` | JSON `{password}`；头 `X-User-Name` 必填 | `{token, expiresAt, role:'reviewer', user}` |
| GET | `/api/auth/me` | — | `{user, isAdmin, isReviewer, role, permissions}` |
| POST | `/api/auth/admin-logout` | — | `{loggedOut:true}`（令牌无状态，前端清除本地存储即可） |
| POST | `/api/auth/reviewer-logout` | — | `{loggedOut:true}` |

令牌为 `base64url(payload).HMAC-SHA256(payload, ADMIN_SECRET)`，payload 含 `{u:上传人, r:'admin'|'reviewer', exp:过期时间, p:角色口令指纹}`；服务端验签同时校验角色、姓名绑定、口令指纹与有效期（默认 8 小时），因此令牌不可伪造、不可借给其它上传人、不能跨角色头复用，改口令后旧令牌立即失效。两套口令由部署者在本机指定，经部署脚本写入服务器 `.env` 的 `ADMIN_PASSWORD` / `REVIEWER_PASSWORD`；仓库内不含任何真实口令。

`permissions` 清单：`view` / `upload` 恒为 true；`review` 仅审核员与管理员为 true；`archive`、`restore`、`purge`、`editMetadata`、`manageDictionaries`、`viewPurgeLogs` 仅管理员为 true。

### 权限矩阵

| 操作 | 普通人员 | 文件审核员 | 管理员 |
|---|---|---|---|
| 列表/详情/版本历史/下载、部门总览、字典读取(`/api/meta/*`) | 允许 | 允许 | 允许 |
| 上传、指定档案追加版本 | 允许 | 允许 | 允许 |
| 查看审核记录 `GET /api/files/:id/reviews` | 允许 | 允许 | 允许 |
| 登记审核结论 `PATCH /api/files/:id/review` | 拒绝 | 允许 | 允许 |
| 归档 / 恢复 / 彻底删除 / 元数据编辑 | 拒绝 | 拒绝 | 允许 |
| 字典维护 `/api/admin/dictionaries`、删除记录 `/api/admin/purge-logs` | 拒绝 | 拒绝 | 允许 |

## 错误码约定

| HTTP | code | 含义 |
|---|---|---|
| 200 | `0` | 成功 |
| 400 | `INVALID_PARAM` | 参数缺失/格式错误/字典编码无效/接口不存在 |
| 400 | `MISSING_FILE` | 未收到上传文件 |
| 404 | `FILE_NOT_FOUND` | 档案不存在或已归档 |
| 404 | `VERSION_NOT_FOUND` | 指定版本不存在 |
| 404 | `DICTIONARY_NOT_FOUND` | 字典项不存在 |
| 400 | `DICTIONARY_TYPE_INVALID` | type 非 module/phase/department |
| 409 | `DICTIONARY_CODE_EXISTS` | 同类型下编码重复 |
| 409 | `DICTIONARY_IN_USE` | 字典项被档案引用，禁止删除/停用 |
| 409 | `DICTIONARY_HAS_CHILDREN` | 一级部门下存在二级部门，禁止删除/停用/降为二级 |
| 409 | `SCOPE_CONFLICT` | 同名域冲突（并发上传或改分类） |
| 409 | `FILE_NOT_ARCHIVED` | 仅已归档档案可彻底删除 |
| 401 | `USER_REQUIRED` | 未填写上传人 |
| 401 | `ADMIN_PASSWORD_INVALID` | 管理员口令错误 |
| 401 | `REVIEWER_PASSWORD_INVALID` | 审核员口令错误 |
| 403 | `ADMIN_REQUIRED` | 需要管理员权限（令牌缺失、无效、过期或姓名不匹配） |
| 403 | `REVIEWER_REQUIRED` | 需要审核员或管理员权限 |
| 400 | `REVIEW_RESULT_INVALID` | 审核结论非 approved / rejected / pending |
| 400 | `REVIEW_FIELDS_REQUIRED` | 审核不通过未填不通过原因或修改要求说明 |
| 409 | `REVIEW_NOT_ALLOWED` | 归档档案不可审核，需先恢复 |
| 503 | `ADMIN_DISABLED` | 未配置管理员口令 |
| 503 | `REVIEWER_DISABLED` | 未配置审核员口令 |
| 413 | `FILE_TOO_LARGE` | 超过 50MB 上限 |
| 415 | `UNSUPPORTED_TYPE` | 命中扩展名黑名单 |
| 500 | `STORAGE_ERROR` | 落盘/读取失败 |
| 500 | `INTERNAL_ERROR` | 未预期异常 |

## 接口清单

### 1. 服务与字典

| 方法 | 路径 | 参数 | 响应 `data` |
|---|---|---|---|
| GET | `/api/health` | — | `{status, service, version}` |
| GET | `/api/meta/dictionaries` | — | `{modules[], phases[], departments[], counts:{module:{code:n}, phase:{}, department:{}}}`；字典项 `{id,type,code,name,parentCode,level,sortNo,enabled}` |
| GET | `/api/meta/department-overview` | — | 两级部门资料汇总（扁平 `departments` + 树形 `tree`），见第 5 节 |
| GET | `/api/meta/revision` | — | `{revision, checkedAt}` 数据变更指纹，见第 6 节 |
| GET | `/api/meta/review-summary` | — | `{pending, approved, rejected}` 在档档案按审核状态计数 |
| GET | `/api/admin/purge-logs` | `limit?`（默认 20，上限 100） | `{list: PurgeLog[], limit}` |
| GET | `/api/admin/dictionaries` | `type?` | `DictItem[]` |
| POST | `/api/admin/dictionaries` | JSON `{type, code, name, sortNo?, parentCode?}` | 新建的 `DictItem` |
| PATCH | `/api/admin/dictionaries/:id` | JSON `{name?, sortNo?, enabled?, parentCode?}` | 更新后的 `DictItem` |
| DELETE | `/api/admin/dictionaries/:id` | — | `{id}` |

**部门字典两级规则**（仅 `type='department'` 生效）：`parentCode` 为 `null` 表示一级部门，否则为所属一级部门编码，最多两级。创建/编辑时 `parentCode` 必须指向**启用的一级部门**，且不能是自己；`INVALID_PARAM` 拦截三级与无效上级，`DICTIONARY_HAS_CHILDREN` 拦截「有二级部门的一级被删除/停用/改为二级」。一二级部门**都可以**作为 `departmentCode` 挂资料；二级部门的 `assertCodes` 还会校验其父级处于启用状态。编辑 `parentCode` 可把现有部门重新归到某个一级下，已有部门默认全为一级。

### 2. 文件列表与查询筛选

`GET /api/files`

| 参数 | 类型 | 说明 |
|---|---|---|
| `keyword` | string | 模糊匹配文件名 / 描述 / 创建人 / 各版本更新说明 / 各版本上传人 |
| `moduleCode` | string | 初始化模块编码 |
| `phaseCode` | string | 初始化阶段编码 |
| `departmentCode` | string | 数据提供部门编码；传入**一级部门**时自动展开为「本级 + 所有二级部门」，传入二级则只见本级 |
| `uploadedBy` | string | 最新版上传人（模糊） |
| `updatedFrom` / `updatedTo` | `YYYY-MM-DD` | 档案更新时间区间（含端点） |
| `sortBy` | `updatedAt`(默认) / `name` / `currentVersion` / `createdAt` | 排序字段 |
| `order` | `desc`(默认) / `asc` | 排序方向 |
| `status` | `active`(默认) / `archived` / `all` | 档案状态；`archived` 用于归档箱，非法值返回 `INVALID_PARAM` |
| `reviewStatus` | `pending` / `approved` / `rejected` | 审核状态筛选，非法值返回 `INVALID_PARAM` |
| `page` / `pageSize` | int | 默认 `1` / `20`，pageSize 上限 100 |

响应 `data`：

```json
{
  "list": [{
    "id": "uuid", "name": "客商主数据对照表.xlsx", "extension": ".xlsx",
    "description": "客户与供应商编码对照关系。",
    "moduleCode": "master", "moduleName": "基础主数据",
    "phaseCode": "p3", "phaseName": "数据准备",
    "departmentCode": "sales_dev", "departmentName": "销售部 / 销售运营组",
    "departmentShortName": "销售运营组", "departmentParentCode": "sales",
    "currentVersion": 3, "status": "active",
    "reviewStatus": "rejected", "reviewReason": "缺少物料编码字段", "reviewRequirement": "补齐编码并核对期初余额后上传新版本",
    "reviewedVersion": 3, "reviewedBy": "王审核", "reviewedAt": "2026-12-26T...",
    "createdBy": "李强", "createdAt": "2026-12-25T...", "updatedBy": "李强", "updatedAt": "...",
    "sizeBytes": 2048, "mimeType": "...", "latestUpdateNote": "按蓝图评审意见新增分类字段",
    "versionCount": 3, "uploadedBy": "李强", "lastUploadedAt": "..."
  }],
  "pagination": { "page": 1, "pageSize": 20, "total": 12, "totalPages": 1 },
  "summary": {
    "filtered": 12, "totalFiles": 12, "totalVersions": 17, "archived": 2,
    "reviewPending": 5, "reviewApproved": 6, "reviewRejected": 1
  }
}
```

### 3. 档案详情 / 上传 / 元数据 / 归档 / 下载

| 方法 | 路径 | 请求参数 | 响应 `data` |
|---|---|---|---|
| GET | `/api/files/:id` | — | 档案对象（同上）+ `versionCount` + `latestVersion` |
| POST | `/api/files` | multipart：`file`(必填)、`moduleCode`, `phaseCode`, `departmentCode`(必填)、`description?`, `updateNote?` | `{file, version, isNewFile}` |
| PATCH | `/api/files/:id` | JSON `{description?, moduleCode?, phaseCode?, departmentCode?}` | 更新后的档案对象 |
| DELETE | `/api/files/:id` | — | `{id, status:'archived', archivedBy}`（软删，版本保留） |
| POST | `/api/files/:id/restore` | — | 恢复归档档案，返回恢复后的档案对象；幂等（已是 active 直接成功） |
| DELETE | `/api/files/:id/permanent` | 头 `X-User-Name`（删除人） | 彻底删除**已归档**档案，返回删除结果与审计信息，见第 5 节 |
| GET | `/api/files/:id/download` | — | 二进制：最新版本 |
| POST | `/api/files/:id/versions` | multipart：`file`(必填)、`updateNote?`, `departmentCode?` | `{file, version, isNewFile:false}` |

上传响应 `version` 结构：`{id, fileId, versionNo, label:'v3', originalName, sizeBytes, mimeType, checksum, updateNote, uploadedBy, departmentCode, departmentName, isLatest:true, createdAt}`。

上传行为：按 `模块 + 阶段 + 数据提供部门 + 归一化文件名` 查同名域；命中追加 `v(n+1)` 并置旧版 `isLatest=0`，未命中新建档案 `v1`。其中「数据提供部门」为最终选中的部门编码（一级或二级），一级与二级部门是相互独立的同名域。指定档案追加版本时，文件名必须与该档案一致，否则返回 `INVALID_PARAM`。档案/版本 DTO 的 `departmentName` 为「一级 / 二级」全路径，`departmentShortName` 为本级名称，`departmentParentCode` 为上级编码（一级为 `null`）。

**恢复归档的冲突规则**：归档时同名域被释放，期间可能又上传了同名新档案。恢复前在事务内检查目标 `scope_key` 是否被其它 active 档案占用，命中则返回 `409 SCOPE_CONFLICT`（提示先归档新档案再恢复）。

**归档档案的只读访问**：`GET /api/files/:id`、`/versions`、`/versions/:v` 与所有下载接口允许归档档案访问（便于在归档箱核对与取回）；`PATCH`、`POST /:id/versions`、`DELETE` 仍仅作用于 active 档案，误操作会返回 `FILE_NOT_FOUND`。

下载响应头：`Content-Type`、`Content-Length`、`Content-Disposition: attachment; filename*=UTF-8''<编码后文件名>`。

### 4. 版本控制

| 方法 | 路径 | 响应 `data` |
|---|---|---|
| GET | `/api/files/:id/versions` | `VersionItem[]`，按 `versionNo` 倒序，每项含 `downloadUrl` |
| GET | `/api/files/:id/versions/:versionNo` | 单个 `VersionItem` |
| GET | `/api/files/:id/versions/:versionNo/download` | 二进制：指定版本 |

### 5. 部门资料视图与归档文件彻底删除

**`GET /api/meta/department-overview`**：以部门字典为主（含 0 档案部门，便于催办），聚合档案、版本与磁盘占用。

```json
{
  "departments": [{
    "code": "it_dev", "name": "应用开发组", "parentCode": "it", "level": 2,
    "fullName": "信息技术部 / 应用开发组", "enabled": true, "sortNo": 40,
    "fileCount": 6, "activeCount": 5, "archivedCount": 1, "versionCount": 9,
    "totalBytes": 204800, "lastUpdatedAt": "2026-12-26T..."
  }],
  "tree": [{
    "code": "it", "name": "信息技术部", "parentCode": null, "level": 1,
    "fullName": "信息技术部", "children": ["<同上，二级部门统计>"],
    "totalFileCount": 8, "totalActiveCount": 7, "totalArchivedCount": 1,
    "totalVersionCount": 12, "totalBytesWithChildren": 307200,
    "lastUpdatedAtWithChildren": "2026-12-26T..."
  }],
  "summary": {
    "departmentCount": 23, "primaryCount": 22, "secondaryCount": 1,
    "departmentsWithFiles": 4, "totalFiles": 8, "totalVersions": 12
  }
}
```

`departments` 为扁平清单（兼容既有调用），`tree` 为「一级 + children」结构；一级节点的 `total*` 字段是含其下二级的合计，用于侧栏角标与统计条。父级不在字典中的孤立二级部门会挂到 `tree` 末尾的虚拟分组，不丢失数据。

部门页明细复用 `GET /api/files?departmentCode=<code>&status=...`，选中一级时后端自动展开下级。字典中已停用/未登记但仍有档案引用的部门编码也会列出，`name` 回退为编码并标注「未登记部门」。

**`DELETE /api/files/:id/permanent`**（仅归档档案）：

```json
{
  "id": "uuid", "name": "无效清单.xlsx", "purgeLogId": 12,
  "versionCount": 3, "totalBytes": 4096,
  "moduleName": "期初数据", "departmentName": "信息技术部",
  "deletedBy": "张敏", "deletedAt": "2026-12-26T...",
  "trashPath": "trash/uuid-2026-12-26T00-00-00-000Z"
}
```

规则与安全阀：

1. 事务内锁行校验 `status='archived'`；未归档返回 `409 FILE_NOT_ARCHIVED`，不存在返回 `404 FILE_NOT_FOUND`。前端另需输入完整文件名 + 勾选确认才能调用。
2. 事务内写 `purge_logs` 审计（含删除前档案与各版本明细 `meta_json`），然后删除 `files` 行，`file_versions` 由外键 `ON DELETE CASCADE` 级联删除。
3. 提交后把 `blobs/<fileId>/` 整个版本目录**移入** `data/trash/<fileId>-<时间戳>/` 保留宽限期，不直接 `rm`；回填 `trash_path`。移动失败不回滚 DB，仅告警并在响应中给出 `storageWarning`。
4. `PurgeLog` 结构：`{id, fileId, name, moduleCode, phaseCode, departmentCode, description, versionCount, totalBytes, trashPath, deletedBy, deletedAt}`。归档箱底部「最近彻底删除记录」展示该数据。
5. 管理员恢复路径：依据 `purge_logs.meta_json` 重建档案与版本行，并把 `trash/<...>/v<n>/` 内容放回 `blobs/<fileId>/v<n>/`。

### 6. 数据变更自动刷新

**`GET /api/meta/revision`** → `{ "revision": "a1b2c3d4e5f60718", "checkedAt": "2026-12-26T..." }`，响应带 `Cache-Control: no-store`。

`revision` 是由 `files` / `file_versions` / `dictionaries` / `purge_logs` / `review_logs` 的计数、最大更新时间与 `BIT_XOR(CRC32(id))` 聚合后生成的 16 位指纹，**任何上传、升版、元数据编辑、归档、恢复、彻底删除、字典维护、审核结论变更都会改变它**，无需在各写路径埋点或新增状态表。

前端每 10 秒轮询一次（页面隐藏时跳过、回到页面立即检查），指纹变化时自动刷新字典、文件列表、归档箱与部门视图，并弹出 Toast：在档档案数增加时提示「发现 N 份新上传资料」，审核统计变化时提示「审核状态有更新」并显示待审核/通过/不通过数量，其余情况提示「数据已更新」。本地写操作成功后会同步一次指纹，避免自己触发重复提示；右上角「自动刷新 开/关」可暂停，轮询失败静默不打扰用户。

### 7. 文件审核员与提交文件审核状态

**状态机**（`files.review_status`）：`pending` 待审核 → `approved` 审核通过 / `rejected` 审核不通过；审核员也可把结论重置回 `pending`（撤回结论、要求重新审核）。新建档案默认 `pending`；**追加任意新版本时自动回到 `pending`** 并清空上一次结论，避免旧结论套用在新文件上，同时写一条 `action='upload'` 的审核留痕。

| 方法 | 路径 | 请求参数 | 响应 `data` |
|---|---|---|---|
| GET | `/api/files/:id/reviews` | `limit?`（默认 100，上限 200） | `{fileId, fileName, currentStatus, currentVersion, list: ReviewLog[]}`，所有人可查 |
| PATCH | `/api/files/:id/review` | JSON `{result:'approved'\|'rejected'\|'pending', reason?, requirement?}` | `{file, review:{logId,status,reviewedBy,reviewedVersion,reason,requirement}, historyCount}` |

`result='rejected'` 时 `reason`（不通过原因）与 `requirement`（修改要求说明）**均必填**，各最多 1000 字，缺失返回 `400 REVIEW_FIELDS_REQUIRED`；`approved` / `pending` 会清空档案上的原因与要求。仅 `status='active'` 的在档档案可审核，归档档案返回 `409 REVIEW_NOT_ALLOWED`，不存在返回 `404 FILE_NOT_FOUND`。操作在事务内锁行完成，档案字段与 `review_logs` 一起提交。

`ReviewLog` 结构：

```json
{
  "id": 12, "fileId": "uuid", "fileName": "客商主数据对照表.xlsx",
  "versionNo": 3, "versionLabel": "v3",
  "action": "rejected", "fromStatus": "pending", "toStatus": "rejected",
  "reason": "缺少必填字段：物料编码", "requirement": "补齐编码并核对期初余额后重新上传新版本",
  "operatedBy": "王审核", "createdAt": "2026-12-26T..."
}
```

`action` 取值：`approved` / `rejected` / `reset`（审核员重置为待审核）/ `upload`（追加版本自动重置）。`review_logs` 不设外键，档案被彻底删除后审计留痕仍保留。

**典型流程**：审核员登录 → 在资料台账点「审核」→ 弹窗内「下载当前版本」线下核对 → 选择结论并提交 → 数据提供部门在「审核记录」或列表状态列看到结论，不通过时按原因与修改要求整改并上传新版本（新版本自动回到待审核）。管理员登录后自动具备审核权限；审核员无任何管理类权限。

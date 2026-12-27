# 数据模型与版本控制规则

MySQL 8.4 / InnoDB / utf8mb4_unicode_ci。DDL 见 `server/src/db/schema.sql`，由 `npm run init-db` 幂等执行。

## 一、表结构

### `dictionaries` 分类字典（模块 / 阶段 / 数据提供部门）

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | BIGINT UNSIGNED PK AI | |
| `type` | VARCHAR(32) | `module` / `phase` / `department` |
| `code` | VARCHAR(64) | 编码，落库值，创建后不可改 |
| `name` | VARCHAR(128) | 展示名称，可改 |
| `parent_code` | VARCHAR(64) NULL | **仅 department**：上级部门编码；`NULL` = 一级部门，非 NULL = 二级部门 |
| `sort_no` | INT | 排序号 |
| `enabled` | TINYINT(1) | 启停 |
| `created_at` / `updated_at` | DATETIME(3) | |

`UNIQUE(type, code)`；`KEY(type, sort_no)`；`KEY(type, parent_code)`。前端「分类字典维护」页面直接维护此表，新增项即时出现在上传表单、筛选条件与侧边栏。

**两级部门约束（服务层保证）**：`parent_code` 只能指向启用的一级部门，最多两级；一二级部门**都能**作为 `files.department_code` 挂资料；有二级部门的一级不可删除/停用/降为二级（`DICTIONARY_HAS_CHILDREN`）；二级部门被选中时还会校验父级启用。已有部门在迁移时 `parent_code` 全为 NULL，自动成为一级部门；`initSchema()` 通过 `information_schema` 检查并幂等补列/补索引，不改任何编码与名称。

### `files` 逻辑档案（一个同名域一条）

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | CHAR(36) PK | UUID |
| `name` / `name_key` | VARCHAR(255) | 展示文件名 / 归一化名（NFC + trim + 小写，含扩展名） |
| `description` | TEXT | 文件描述，可编辑 |
| `module_code` / `phase_code` / `department_code` | VARCHAR(64) | 分类与数据提供部门 |
| `current_version` | INT | 当前版本号（冗余，便于列表展示） |
| `status` | VARCHAR(16) | `active` / `archived` |
| `review_status` | VARCHAR(16) | **审核状态**：`pending` 待审核 / `approved` 审核通过 / `rejected` 审核不通过，默认 `pending` |
| `review_reason` / `review_requirement` | TEXT NULL | 不通过原因 / 修改要求说明（`rejected` 时必填，其余状态清空） |
| `reviewed_version` | INT NULL | 审核结论对应的版本号；追加版本后清空并回到 `pending` |
| `reviewed_by` / `reviewed_at` | VARCHAR(64) / DATETIME(3) NULL | 最近一次审核人与时间 |
| `scope_key` | VARCHAR(600) **生成列** | 仅 active 行计算 `module||phase||department||name_key`，否则 NULL |
| `created_by` / `created_at` | | 建档人与时间 |
| `updated_by` / `updated_at` | | 最近修改人与时间 |

索引：`UNIQUE(scope_key)`（MySQL 唯一索引允许多个 NULL，因此归档档案释放同名域）、`KEY(updated_at)`、`KEY(module_code, phase_code, department_code, status)`、`KEY(status, review_status)`。

`initSchema()` 通过 `information_schema` 检查并幂等补齐审核字段与 `idx_files_review` 索引；存量档案迁移后 `review_status='pending'`，不改任何文件与版本数据。

### `file_versions` 版本链

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | CHAR(36) PK | |
| `file_id` | CHAR(36) FK → files(id) ON DELETE CASCADE | |
| `version_no` | INT | 从 1 单调递增 |
| `original_name` | VARCHAR(255) | 该版原始文件名 |
| `stored_path` | VARCHAR(1024) | 相对 blobs 根目录：`/<fileId>/v<n>/<safeName>` |
| `size_bytes` / `mime_type` / `checksum` | | 大小、类型、SHA-256 |
| `update_note` | TEXT | 本版更新说明 |
| `uploaded_by` | VARCHAR(64) | 上传人 |
| `department_code` | VARCHAR(64) | 上传时部门**快照**，历史不随元数据改动而变化 |
| `is_latest` | TINYINT(1) | 1 = 最新版本 |
| `created_at` | DATETIME(3) | 上传时间 |

索引：`UNIQUE(file_id, version_no)`、`KEY(file_id, is_latest)`。MySQL 无部分索引，最新版本的唯一性由事务内 `SELECT ... FOR UPDATE` 行锁 + `clearLatest` 保证。

### `purge_logs` 彻底删除审计

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | BIGINT UNSIGNED PK AI | |
| `file_id` | CHAR(36) | 被删除的档案 ID（无外键，档案已删除） |
| `name` / `module_code` / `phase_code` / `department_code` / `description` | | 删除前档案元数据快照 |
| `version_count` / `total_bytes` | INT / BIGINT | 删除的版本数与磁盘占用 |
| `trash_path` | VARCHAR(1024) | 相对 `dataDir` 的回收站目录，如 `trash/<fileId>-<时间戳>` |
| `deleted_by` / `deleted_at` | | 删除人与时间 |
| `meta_json` | JSON | 删除前档案行 + 完整版本链明细，供管理员重建 |

索引：`KEY(deleted_at)`。归档箱底部「最近彻底删除记录」来自此表，磁盘文件保留在 `data/trash/` 宽限期目录，不做物理 `rm`。

### `review_logs` 审核状态变更留痕

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | BIGINT UNSIGNED PK AI | |
| `file_id` / `file_name` | CHAR(36) / VARCHAR(255) | 档案 ID 与文件名快照；**无外键**，档案彻底删除后仍保留审计记录 |
| `version_no` | INT | 结论针对的版本号 |
| `action` | VARCHAR(16) | `approved` / `rejected` / `reset`（审核员重置）/ `upload`（追加版本自动重置） |
| `from_status` / `to_status` | VARCHAR(16) | 变更前后审核状态 |
| `reason` / `requirement` | TEXT NULL | 不通过原因 / 修改要求说明 |
| `operated_by` / `created_at` | | 审核人（或触发人）与时间 |

索引：`KEY(file_id, id)`、`KEY(to_status, created_at)`。每次审核结论变更、每次追加版本自动重置都在同一事务内写一条；档案上的 `review_*` 字段是「当前结论」的冗余投影，完整历史以本表为准。

## 二、元数据覆盖对照

| 需求字段 | 落点 |
|---|---|
| 名称 | `files.name`；每版 `file_versions.original_name` |
| 描述 | `files.description` |
| 所属模块 / 阶段 | `files.module_code` / `phase_code`（关联 `dictionaries`） |
| 数据提供部门（两级） | `files.department_code` 存最终选中的一级/二级编码 + 版本快照 `file_versions.department_code`；层级与全路径由 `dictionaries.parent_code` 推导，不在档案表冗余 |
| 当前版本 | `files.current_version` ↔ `file_versions.is_latest` |
| 更新说明 | `file_versions.update_note` |
| 上传人 | `files.created_by` / `updated_by`、`file_versions.uploaded_by` |
| 创建 / 更新时间 | `files.created_at` / `updated_at`、`file_versions.created_at` |
| 审核状态 / 结论 / 原因 / 修改要求 | `files.review_status` / `review_reason` / `review_requirement` / `reviewed_version` / `reviewed_by` / `reviewed_at`；历史见 `review_logs` |
| 审核权限 | 不在库内建账号表：审核员由 `REVIEWER_PASSWORD` 换取与上传人绑定的签名令牌，角色由服务端验签判定 |

## 三、同名域与版本生成

1. **判定范围**：`(module_code, phase_code, department_code, name_key)`。部门参与判定，因此不同部门（含一级与其下二级）提供的同名资料是**相互独立的档案**，各自有自己的版本链；`files.department_code` 存最终选中的部门编码，不因层级调整而改值。
2. **归一化**：`name_key = originalName.normalize('NFC').trim().toLowerCase()`，保留扩展名；`资料.xlsx` 与 `资料.XLSX` 视为同名域，上传时命中即升版。
3. **事务流程**（`fileService.createOrAppend`）：
   - 归一化并计算 SHA-256、文件大小；
   - 开启事务，`SELECT ... WHERE scope_key = ? FOR UPDATE`；
   - 命中 → `MAX(version_no)+1`，`clearLatest`，插入新版本，`files.current_version = n+1`，并把审核状态重置为 `pending`（清空结论）并写一条 `action='upload'` 的 `review_logs`；
   - 未命中 → 新建 `files` 行并插入 v1；
   - 提交事务 → 将 multer 临时文件移动到 `blobs/<fileId>/v<n>/`；
   - 落盘失败执行**补偿事务**：删除新版本行、恢复上一版 `is_latest` 与 `current_version`（新建档案则整体删除），并清理版本目录。
4. **并发**：同名域唯一索引 + gap lock 兜底，唯一键冲突统一映射为 `SCOPE_CONFLICT`。
5. **历史不覆盖**：物理路径含版本号目录，且 `put()` 在同名时追加 `(1)` 序号，绝不覆盖已有文件。
6. **指定版本下载**：`GET /api/files/:id/versions/:versionNo/download` 按 `stored_path` 流式返回；最新版本另提供 `/download` 快捷路径。
7. **归档与恢复（防误操作）**：`status='archived'` 软删，生成列 `scope_key` 变 NULL 释放同名域，版本表与磁盘文件全部保留。`POST /api/files/:id/restore` 在事务内锁定档案行、校验目标同名域未被占用后改回 `active`，`scope_key` 自动重新计算并参与唯一约束；冲突返回 `SCOPE_CONFLICT`。归档人/时间复用 `files.updated_by` / `updated_at`（归档档案不再有其它写操作）。归档期间版本查询与下载保持可读，`PATCH` / 追加版本 / 再次归档均被拒绝。
8. **彻底删除（归档无效文件）**：`DELETE /api/files/:id/permanent` 仅接受 `status='archived'`。事务内先写 `purge_logs`（含 `meta_json`），再删 `files` 行（`file_versions` 级联删除），提交后由 `storageService.moveToTrash` 把 `blobs/<fileId>/` 移入 `data/trash/<fileId>-<时间戳>/` 并回填 `trash_path`。删除后档案、版本、下载全部返回 `FILE_NOT_FOUND`，同名域被释放后可重新上传同名资料。

## 三之二、部门维度聚合

`GET /api/meta/department-overview` 在 `files` 上按 `department_code` 分组，`LEFT JOIN file_versions ... is_latest=1` 汇总最新版本字节数，输出每部门 `fileCount / activeCount / archivedCount / versionCount / totalBytes / lastUpdatedAt`，并附带 `parentCode / level / fullName`；以 `dictionaries` 中启用的部门为基准补齐 0 档案部门（催办视图），已停用/未登记但仍有档案引用的编码也会列出。额外输出 `tree`（一级 + `children`），一级节点的 `total*` 为含二级的合计。

部门明细列表仍复用 `GET /api/files?departmentCode=...`：`queryService` 调用 `dictionaryService.expandDepartmentCodes(code)`，若传入一级部门则展开为 `IN (本级, 所有二级)`，传入二级则精确匹配本级，不新增冗余查询表。

审核维度聚合：列表 `summary` 增加在档档案的 `reviewPending / reviewApproved / reviewRejected`；`department-overview` 每个部门与一级节点增加 `reviewPendingCount / reviewApprovedCount / reviewRejectedCount`（及 `total*` 合计），`GET /api/meta/review-summary` 单独返回三项计数，供待办角标与自动刷新提示使用。

**数据变更指纹**：`GET /api/meta/revision` 由 `files` / `file_versions` / `dictionaries` / `purge_logs` / `review_logs` 的计数、最大更新时间与 `BIT_XOR(CRC32(id))` 聚合出 16 位 hash，供前端轮询判断是否需要自动刷新，不落库、不侵入写路径。

## 四、可扩展的数据模型预留

- `files.review_status` 三态与 `review_logs` 已构成轻量审核流；如需多人会签/分级审批，可新增 `review_tasks` 表并按 `review_logs.action` 扩展，无需改动版本链。
- 字典表按 `type` 扩展，可新增 `tag` / `project` 等维度而不改表结构。
- `purge_logs` 已是删除类审计的落点；后续可新增通用 `audit_logs(id, entity_type, entity_id, action, actor, payload, created_at)` 记录上传/编辑/归档，`requestContext` 中间件是统一埋点入口。
- `file_versions.checksum` 已存储，可加定时校验任务检测磁盘文件完整性。

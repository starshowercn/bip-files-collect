-- 用友BIP 初始化资料收集 - MySQL 8.4 建表脚本（幂等）
CREATE TABLE IF NOT EXISTS dictionaries (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  type        VARCHAR(32)  NOT NULL COMMENT 'module | phase | department',
  code        VARCHAR(64)  NOT NULL,
  name        VARCHAR(128) NOT NULL,
  parent_code VARCHAR(64)  NULL COMMENT '仅 department：上级部门编码（二级部门），NULL = 一级部门',
  sort_no     INT          NOT NULL DEFAULT 0,
  enabled     TINYINT(1)   NOT NULL DEFAULT 1,
  created_at  DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at  DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uk_dict_type_code (type, code),
  KEY idx_dict_type_sort (type, sort_no),
  KEY idx_dict_parent (type, parent_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='分类字典：初始化模块/阶段/数据提供部门（部门支持两级）';

CREATE TABLE IF NOT EXISTS files (
  id               CHAR(36)     NOT NULL COMMENT '逻辑档案 UUID',
  name             VARCHAR(255) NOT NULL COMMENT '展示文件名（含扩展名）',
  name_key         VARCHAR(255) NOT NULL COMMENT '归一化文件名 NFC + trim + 小写',
  description      TEXT         NULL COMMENT '文件描述',
  module_code      VARCHAR(64)  NOT NULL COMMENT '初始化模块',
  phase_code       VARCHAR(64)  NOT NULL COMMENT '初始化阶段',
  department_code  VARCHAR(64)  NOT NULL COMMENT '数据提供部门（当前元数据）',
  current_version  INT          NOT NULL DEFAULT 1 COMMENT '当前版本号',
  status           VARCHAR(16)  NOT NULL DEFAULT 'active' COMMENT 'active | archived',
  review_status    VARCHAR(16)  NOT NULL DEFAULT 'pending' COMMENT '审核状态：pending 待审核 | approved 审核通过 | rejected 审核不通过',
  review_reason    TEXT         NULL COMMENT '审核不通过原因（rejected 时必填）',
  review_requirement TEXT       NULL COMMENT '修改要求说明（rejected 时必填）',
  reviewed_version INT          NULL COMMENT '审核结论对应的版本号；追加版本后自动清空并回到待审核',
  reviewed_by      VARCHAR(64)  NULL COMMENT '最近一次审核人',
  reviewed_at      DATETIME(3)  NULL COMMENT '最近一次审核时间',
  scope_key        VARCHAR(600) GENERATED ALWAYS AS (
    CASE WHEN status = 'active'
      THEN CONCAT(module_code, '||', phase_code, '||', department_code, '||', name_key)
      ELSE NULL END
  ) STORED COMMENT '同名域判定键，仅 active 行参与唯一约束',
  created_by       VARCHAR(64)  NOT NULL,
  created_at       DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_by       VARCHAR(64)  NOT NULL,
  updated_at       DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uk_scope_key (scope_key),
  KEY idx_files_updated (updated_at),
  KEY idx_files_filter (module_code, phase_code, department_code, status),
  KEY idx_files_review (status, review_status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='逻辑文件档案（一个同名域一条）';

CREATE TABLE IF NOT EXISTS file_versions (
  id              CHAR(36)      NOT NULL,
  file_id         CHAR(36)      NOT NULL,
  version_no      INT           NOT NULL COMMENT '从 1 单调递增',
  original_name   VARCHAR(255)  NOT NULL,
  stored_path     VARCHAR(1024) NOT NULL COMMENT '相对 blobsDir 的路径',
  size_bytes      BIGINT        NOT NULL DEFAULT 0,
  mime_type       VARCHAR(128)  NULL,
  checksum        CHAR(64)      NULL COMMENT 'SHA-256',
  update_note     TEXT          NULL COMMENT '本版更新说明',
  uploaded_by     VARCHAR(64)   NOT NULL,
  department_code VARCHAR(64)   NOT NULL COMMENT '上传时的数据部门快照',
  is_latest       TINYINT(1)    NOT NULL DEFAULT 0 COMMENT '1 = 最新版本',
  created_at      DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uk_version_no (file_id, version_no),
  KEY idx_version_latest (file_id, is_latest),
  CONSTRAINT fk_version_file FOREIGN KEY (file_id) REFERENCES files (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='文件版本链，历史版本不覆盖';

-- 彻底删除审计：仅归档档案可删除，删除后磁盘文件移入 data/trash 保留宽限期
CREATE TABLE IF NOT EXISTS purge_logs (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  file_id         CHAR(36)      NOT NULL COMMENT '被删除的档案 ID',
  name            VARCHAR(255)  NOT NULL,
  module_code     VARCHAR(64)   NOT NULL,
  phase_code      VARCHAR(64)   NOT NULL,
  department_code VARCHAR(64)   NOT NULL,
  description     TEXT          NULL,
  version_count   INT           NOT NULL DEFAULT 0,
  total_bytes     BIGINT        NOT NULL DEFAULT 0,
  trash_path      VARCHAR(1024) NULL COMMENT '相对 dataDir 的回收站目录',
  deleted_by      VARCHAR(64)   NOT NULL,
  deleted_at      DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  meta_json       JSON          NULL COMMENT '删除前的档案与版本明细，便于追溯/重建',
  PRIMARY KEY (id),
  KEY idx_purge_deleted (deleted_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='彻底删除日志（归档无效文件）';

-- 文件审核留痕：每次审核结论变更（含追加版本自动重置）写一条，无外键以便档案彻底删除后仍可追溯
CREATE TABLE IF NOT EXISTS review_logs (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  file_id      CHAR(36)      NOT NULL COMMENT '档案 ID（不设外键，purge 后保留审计记录）',
  file_name    VARCHAR(255)  NOT NULL COMMENT '审核时的文件名快照',
  version_no   INT           NOT NULL COMMENT '审核针对的版本号',
  action       VARCHAR(16)   NOT NULL COMMENT 'approved | rejected | reset(重新置为待审核) | upload(追加版本自动重置)',
  from_status  VARCHAR(16)   NULL,
  to_status    VARCHAR(16)   NOT NULL,
  reason       TEXT          NULL COMMENT '不通过原因',
  requirement  TEXT          NULL COMMENT '修改要求说明',
  operated_by  VARCHAR(64)   NOT NULL COMMENT '审核人 / 触发人',
  created_at   DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_review_file (file_id, id),
  KEY idx_review_status (to_status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='提交文件审核状态变更记录';

-- 此文件是唯一权威（MySQL 8 建表语句级），逐字抄自 04_服务端权威契约.md §3.1~§3.9 共 10 张表。
-- SQLite 版（sqlite_schema.sql）由本文件降级派生：表名与列名集合必须完全一致，
-- 仅类型/引擎/生成列/索引写法按 SQLite 语法降级。禁止在此文件里简化任何字段。

CREATE TABLE fortress (
  player_id       BIGINT UNSIGNED NOT NULL,
  level           SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  content_version INT UNSIGNED NOT NULL,
  last_settled_at BIGINT NOT NULL,              -- 产出结算游标（铁律 1 的核心字段）
  version         INT UNSIGNED NOT NULL DEFAULT 1,  -- 乐观锁，所有写命令 version+1
  created_at      BIGINT NOT NULL,
  updated_at      BIGINT NOT NULL,
  PRIMARY KEY (player_id)                        -- 1:1，直接以 player_id 为主键
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE building_instance (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  player_id   BIGINT UNSIGNED NOT NULL,
  building_id VARCHAR(32) NOT NULL,
  level       SMALLINT UNSIGNED NOT NULL DEFAULT 1,   -- 模型 1：行仅在解锁事务内创建（Lv1 完工），恒 ≥ 1
  created_at  BIGINT NOT NULL,
  updated_at  BIGINT NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_player_building (player_id, building_id),   -- 每建筑单实例（固定槽位制，03 §I.1）
  KEY idx_player (player_id),
  CONSTRAINT chk_level_nonzero CHECK (level >= 1)  -- ★ 不变量：不存在 level=0 的已解锁建筑（模型 1，04 §2.3）
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE build_queue (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  player_id    BIGINT UNSIGNED NOT NULL,
  task_type    TINYINT UNSIGNED NOT NULL DEFAULT 0,  -- 0=升级（首次建造不存在——模型 1，解锁即 Lv1）1=科技研发（共表，见下）
  queue_slot   TINYINT UNSIGNED NOT NULL,       -- 升级槽 1..queueSlots.total；研发槽 1..研位数
  building_id  VARCHAR(32) NULL,                -- task_type=0 时必填（service 层校验）
  tech_id      VARCHAR(32) NULL,                -- task_type=1 时必填
  target_level SMALLINT UNSIGNED NOT NULL DEFAULT 0,  -- 研发任务恒 0
  started_at   BIGINT NOT NULL,                -- 服务端时间（铁律 2/3）
  complete_at  BIGINT NOT NULL,                -- 唯一完工依据（铁律 3）
  status       TINYINT UNSIGNED NOT NULL DEFAULT 0,  -- R-09 三态：0=进行中 2=已完工待收取 1=已收取生效；3=已取消
  idempotency_key VARCHAR(64) NOT NULL,
  created_at   BIGINT NOT NULL,
  updated_at   BIGINT NOT NULL,
  active_slot  TINYINT UNSIGNED GENERATED ALWAYS AS (IF(status = 0, queue_slot, NULL)) STORED,
  PRIMARY KEY (id),
  -- ★ 生成列方案：「同一玩家同类型同槽位至多 1 条进行中」由数据库唯一索引保证；
  --   非进行中行（待收取/已收取/取消）active_slot 为 NULL，MySQL 唯一索引不约束 NULL，天然放行历史行
  UNIQUE KEY uk_player_task_slot (player_id, task_type, active_slot),
  KEY idx_player_status (player_id, status),
  KEY idx_complete (status, complete_at)       -- 快照时批量置待收取（status 0→2，★不写建筑等级，等级在收取事务 §2.4a 写入）
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE fortress_resource (
  player_id   BIGINT UNSIGNED NOT NULL,
  resource_id VARCHAR(32) NOT NULL,
  amount      BIGINT NOT NULL DEFAULT 0,       -- 真相余额，与 ledger 对账
  updated_at  BIGINT NOT NULL,
  PRIMARY KEY (player_id, resource_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE resource_ledger (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  player_id     BIGINT UNSIGNED NOT NULL,
  resource_id   VARCHAR(32) NOT NULL,
  delta         BIGINT NOT NULL,               -- 正=入账 负=扣减
  balance_after BIGINT NOT NULL,               -- 审计用，事后可重放校验
  source        VARCHAR(32) NOT NULL,          -- production|build_cost|research_cost|build_refund|battle_settle|gm
  ref_id        VARCHAR(64) NOT NULL,          -- 幂等引用：结算批次号 / 幂等键 / ticketId
  created_at    BIGINT NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_dedup (player_id, source, ref_id, resource_id),  -- ★ 幂等去重核心：同引用同资源只入账一次
  KEY idx_player_res (player_id, resource_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE tech_node_state (
  player_id        BIGINT UNSIGNED NOT NULL,
  tech_id          VARCHAR(32) NOT NULL,
  status           TINYINT UNSIGNED NOT NULL DEFAULT 0,  -- 0=未研发 1=研发中 2=已研发
  research_done_at BIGINT NULL,               -- 服务端完工时间（铁律 3）
  created_at       BIGINT NOT NULL,
  updated_at       BIGINT NOT NULL,
  PRIMARY KEY (player_id, tech_id),
  KEY idx_player_status (player_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE production_settle_log (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  player_id  BIGINT UNSIGNED NOT NULL,
  settle_from BIGINT NOT NULL,                 -- = 上一游标 last_settled_at
  settle_to   BIGINT NOT NULL,                 -- = 本次 serverTime（新游标）
  detail     JSON NOT NULL,                    -- [{buildingId, resourceId, amount, capped}] 封顶截断留痕
  total      JSON NOT NULL,                    -- {resourceId: amount}
  created_at BIGINT NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_settle_to (player_id, settle_to)  -- ★ 同一游标只结算一次（防重复结算的数据库级兜底）
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE battle_settle_log (
  ticket_id   CHAR(36) NOT NULL,               -- 客户端 UUID v4
  player_id   BIGINT UNSIGNED NOT NULL,
  scenario_id VARCHAR(64) NOT NULL,
  result      VARCHAR(16) NOT NULL,
  rewards     JSON NOT NULL,
  credited    JSON NOT NULL,
  actions_hash CHAR(64) NULL,                  -- M4+ 服务端重演对账预留
  settled_at  BIGINT NOT NULL,
  PRIMARY KEY (ticket_id),                     -- ★ 票据唯一 = 重放拒绝的数据库级兜底
  KEY idx_player_time (player_id, settled_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE idempotency_log (
  player_id        BIGINT UNSIGNED NOT NULL,
  idempotency_key  VARCHAR(64) NOT NULL,
  endpoint         VARCHAR(64) NOT NULL,
  -- 命令体规范形（M1 修复轮 / QA D4）：幂等表的**第二半个键**。
  -- 同 key + 同 fingerprint = 重放（返回首次响应）；同 key + 不同 fingerprint = 2023 拒绝。
  -- 规范形定义与 TS/Python 实现同源：键名按字典序、无空白、缺省字段省略（不做哈希）。
  cmd_fingerprint  VARCHAR(160) NOT NULL,
  response_code    INT NOT NULL,
  response_body    JSON NOT NULL,              -- 存首次完整响应，重放原样返回
  created_at       BIGINT NOT NULL,
  PRIMARY KEY (player_id, idempotency_key),    -- 键仍是 id，fingerprint 是"同键是否同命令"的判据
  KEY idx_created (created_at)                 -- 定期清理（TTL 估算 7 天，定时任务）
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE player_entitlement (
  player_id          BIGINT UNSIGNED NOT NULL,
  paid_queue_ext     TINYINT UNSIGNED NOT NULL DEFAULT 0,  -- 付费队列扩展 0|1：2→3 槽（策划 01 §6）
  monthly_card_until BIGINT NOT NULL DEFAULT 0,            -- 月卡到期时间戳；期间临时 +1 槽（共 4）
  updated_at         BIGINT NOT NULL,
  PRIMARY KEY (player_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

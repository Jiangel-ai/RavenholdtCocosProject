-- SQLite 降级版：由 schema.sql（MySQL 8 唯一权威）派生。
-- 降级规则：去 ENGINE/AUTO_INCREMENT/DEFAULT CHARSET；BIGINT/SMALLINT/TINYINT/INT(UNSIGNED) → INTEGER；
-- VARCHAR/CHAR/JSON → TEXT；生成列 active_slot 改为普通列 + 部分唯一索引（WHERE status = 0）实现同槽互斥；
-- UNIQUE KEY / KEY 一律改为库级 CREATE [UNIQUE] INDEX（SQLite 索引名全局唯一，故加表名前缀防重名）。
-- 表名集合与每表列名集合必须与 schema.sql 完全一致（tests/test_fortress_content.py 断言）。
-- CHECK (level >= 1) 保留；battle_settle_log 主键 = ticket_id 保留；uk_dedup / uk_settle_to 保留。

CREATE TABLE fortress (
  player_id       INTEGER NOT NULL,
  level           INTEGER NOT NULL DEFAULT 1,
  content_version INTEGER NOT NULL,
  last_settled_at INTEGER NOT NULL,
  version         INTEGER NOT NULL DEFAULT 1,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL,
  PRIMARY KEY (player_id)
);

CREATE TABLE building_instance (
  id          INTEGER NOT NULL,
  player_id   INTEGER NOT NULL,
  building_id TEXT NOT NULL,
  level       INTEGER NOT NULL DEFAULT 1,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  PRIMARY KEY (id),
  CONSTRAINT chk_level_nonzero CHECK (level >= 1)
);
CREATE UNIQUE INDEX uk_player_building ON building_instance(player_id, building_id);
CREATE INDEX idx_building_instance_player ON building_instance(player_id);

CREATE TABLE build_queue (
  id           INTEGER NOT NULL,
  player_id    INTEGER NOT NULL,
  task_type    INTEGER NOT NULL DEFAULT 0,
  queue_slot   INTEGER NOT NULL,
  building_id  TEXT NULL,
  tech_id      TEXT NULL,
  target_level INTEGER NOT NULL DEFAULT 0,
  started_at   INTEGER NOT NULL,
  complete_at  INTEGER NOT NULL,
  status       INTEGER NOT NULL DEFAULT 0,
  idempotency_key TEXT NOT NULL,
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL,
  active_slot  INTEGER,
  PRIMARY KEY (id)
);
-- 降级：active_slot 由生成列改为普通列（业务层在 status=0 时写入 queue_slot，否则置 NULL）；
-- 用部分唯一索引实现「同一玩家同类型同槽位至多 1 条进行中」，非进行中行不受约束。
CREATE UNIQUE INDEX uk_player_task_slot ON build_queue(player_id, task_type, active_slot) WHERE status = 0;
CREATE INDEX idx_build_queue_player_status ON build_queue(player_id, status);
CREATE INDEX idx_build_queue_complete ON build_queue(status, complete_at);

CREATE TABLE fortress_resource (
  player_id   INTEGER NOT NULL,
  resource_id TEXT NOT NULL,
  amount      INTEGER NOT NULL DEFAULT 0,
  updated_at  INTEGER NOT NULL,
  PRIMARY KEY (player_id, resource_id)
);

CREATE TABLE resource_ledger (
  id            INTEGER NOT NULL,
  player_id     INTEGER NOT NULL,
  resource_id   TEXT NOT NULL,
  delta         INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  source        TEXT NOT NULL,
  ref_id        TEXT NOT NULL,
  created_at    INTEGER NOT NULL,
  PRIMARY KEY (id)
);
CREATE UNIQUE INDEX uk_dedup ON resource_ledger(player_id, source, ref_id, resource_id);
CREATE INDEX idx_resource_ledger_player_res ON resource_ledger(player_id, resource_id, id);

CREATE TABLE tech_node_state (
  player_id        INTEGER NOT NULL,
  tech_id          TEXT NOT NULL,
  status           INTEGER NOT NULL DEFAULT 0,
  research_done_at INTEGER NULL,
  created_at       INTEGER NOT NULL,
  updated_at       INTEGER NOT NULL,
  PRIMARY KEY (player_id, tech_id)
);
CREATE INDEX idx_tech_node_state_player_status ON tech_node_state(player_id, status);

CREATE TABLE production_settle_log (
  id         INTEGER NOT NULL,
  player_id  INTEGER NOT NULL,
  settle_from INTEGER NOT NULL,
  settle_to   INTEGER NOT NULL,
  detail     TEXT NOT NULL,
  total      TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (id)
);
CREATE UNIQUE INDEX uk_settle_to ON production_settle_log(player_id, settle_to);

CREATE TABLE battle_settle_log (
  ticket_id   TEXT NOT NULL,
  player_id   INTEGER NOT NULL,
  scenario_id TEXT NOT NULL,
  result      TEXT NOT NULL,
  rewards     TEXT NOT NULL,
  credited    TEXT NOT NULL,
  actions_hash TEXT NULL,
  settled_at  INTEGER NOT NULL,
  PRIMARY KEY (ticket_id)
);
CREATE INDEX idx_battle_settle_log_player_time ON battle_settle_log(player_id, settled_at);

CREATE TABLE idempotency_log (
  player_id        INTEGER NOT NULL,
  idempotency_key  TEXT NOT NULL,
  endpoint         TEXT NOT NULL,
  -- 命令体规范形（M1 修复轮 / QA D4）：幂等表的第二半个键，与 MySQL 侧列名逐字相同。
  cmd_fingerprint  TEXT NOT NULL,
  response_code    INTEGER NOT NULL,
  response_body    TEXT NOT NULL,
  created_at       INTEGER NOT NULL,
  PRIMARY KEY (player_id, idempotency_key)
);
CREATE INDEX idx_idempotency_log_created ON idempotency_log(created_at);

CREATE TABLE player_entitlement (
  player_id          INTEGER NOT NULL,
  paid_queue_ext     INTEGER NOT NULL DEFAULT 0,
  monthly_card_until INTEGER NOT NULL DEFAULT 0,
  updated_at         INTEGER NOT NULL,
  PRIMARY KEY (player_id)
);

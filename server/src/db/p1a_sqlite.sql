-- P1-A SQLite 降级 DDL 草案（仅契约/开发测试）。
-- 使用前需 PRAGMA foreign_keys=ON；与现有 server/src/db/sqlite_schema.sql 叠加。
PRAGMA foreign_keys = ON;

CREATE TABLE account (
  account_id INTEGER PRIMARY KEY,
  status INTEGER NOT NULL DEFAULT 1 CHECK (status IN (1,2)),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE account_identity (
  account_id INTEGER NOT NULL,
  provider TEXT NOT NULL,
  provider_subject TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (provider, provider_subject),
  FOREIGN KEY (account_id) REFERENCES account(account_id)
);
CREATE INDEX idx_account_identity_account ON account_identity(account_id);

CREATE TABLE player_profile (
  player_id INTEGER PRIMARY KEY,
  account_id INTEGER NOT NULL UNIQUE,
  display_name TEXT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (account_id) REFERENCES account(account_id)
);

CREATE TABLE player_state_head (
  player_id INTEGER PRIMARY KEY,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  schema_version INTEGER NOT NULL DEFAULT 1,
  content_release_id TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (player_id) REFERENCES player_profile(player_id)
);

CREATE TABLE player_progress (
  player_id INTEGER PRIMARY KEY,
  active_node_id TEXT NULL,
  fortress_unlocked INTEGER NOT NULL DEFAULT 0 CHECK (fortress_unlocked IN (0,1)),
  repeat_expedition_unlocked INTEGER NOT NULL DEFAULT 0 CHECK (repeat_expedition_unlocked IN (0,1)),
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (player_id) REFERENCES player_profile(player_id)
);

CREATE TABLE player_story_clear (
  player_id INTEGER NOT NULL,
  node_id TEXT NOT NULL,
  first_cleared_at INTEGER NOT NULL,
  PRIMARY KEY (player_id, node_id),
  FOREIGN KEY (player_id) REFERENCES player_profile(player_id)
);

CREATE TABLE player_hero (
  hero_instance_id TEXT PRIMARY KEY,
  player_id INTEGER NOT NULL,
  hero_template_id TEXT NOT NULL,
  level INTEGER NOT NULL DEFAULT 1 CHECK (level >= 1),
  obtained_by TEXT NOT NULL,
  obtained_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (player_id) REFERENCES player_profile(player_id)
);
CREATE INDEX idx_player_hero_player ON player_hero(player_id);

CREATE TABLE player_item (
  player_id INTEGER NOT NULL,
  item_id TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (player_id, item_id),
  FOREIGN KEY (player_id) REFERENCES player_profile(player_id)
);

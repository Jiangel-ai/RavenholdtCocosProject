-- P1-A MySQL 8 增量 DDL 草案。只添加表，不改动既有 10 张要塞表。
-- 需要与 server/src/db/schema.sql 共同部署；P1-B 负责正式 migration/回滚脚本。
-- 时间统一为 UTC epoch 毫秒；player/account id 在 JSON 层使用十进制字符串。

CREATE TABLE account (
  account_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  status TINYINT UNSIGNED NOT NULL DEFAULT 1, -- 1=active,2=disabled
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (account_id),
  CONSTRAINT chk_account_status CHECK (status IN (1,2))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE account_identity (
  account_id BIGINT UNSIGNED NOT NULL,
  provider VARCHAR(32) NOT NULL,
  provider_subject VARCHAR(191) NOT NULL, -- 不暴露到玩家 API
  created_at BIGINT NOT NULL,
  PRIMARY KEY (provider, provider_subject),
  KEY idx_account_identity_account (account_id),
  CONSTRAINT fk_identity_account FOREIGN KEY (account_id) REFERENCES account(account_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE player_profile (
  player_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  account_id BIGINT UNSIGNED NOT NULL,
  display_name VARCHAR(64) NULL,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (player_id),
  UNIQUE KEY uk_player_profile_account (account_id), -- 首期一账号一玩家
  CONSTRAINT fk_profile_account FOREIGN KEY (account_id) REFERENCES account(account_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE player_state_head (
  player_id BIGINT UNSIGNED NOT NULL,
  revision BIGINT UNSIGNED NOT NULL DEFAULT 1,
  schema_version INT UNSIGNED NOT NULL DEFAULT 1,
  content_release_id VARCHAR(64) NOT NULL,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (player_id),
  CONSTRAINT chk_state_revision CHECK (revision >= 1),
  CONSTRAINT fk_state_head_player FOREIGN KEY (player_id) REFERENCES player_profile(player_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE player_progress (
  player_id BIGINT UNSIGNED NOT NULL,
  active_node_id VARCHAR(64) NULL,
  fortress_unlocked TINYINT UNSIGNED NOT NULL DEFAULT 0,
  repeat_expedition_unlocked TINYINT UNSIGNED NOT NULL DEFAULT 0,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (player_id),
  CONSTRAINT chk_progress_flags CHECK (fortress_unlocked IN (0,1) AND repeat_expedition_unlocked IN (0,1)),
  CONSTRAINT fk_progress_player FOREIGN KEY (player_id) REFERENCES player_profile(player_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE player_story_clear (
  player_id BIGINT UNSIGNED NOT NULL,
  node_id VARCHAR(64) NOT NULL,
  first_cleared_at BIGINT NOT NULL,
  PRIMARY KEY (player_id, node_id),
  CONSTRAINT fk_story_clear_player FOREIGN KEY (player_id) REFERENCES player_profile(player_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE player_hero (
  hero_instance_id CHAR(36) NOT NULL,
  player_id BIGINT UNSIGNED NOT NULL,
  hero_template_id VARCHAR(64) NOT NULL,
  level SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  obtained_by VARCHAR(64) NOT NULL, -- 如 story:0-1、recruit:<ref>; 发奖去重由未来业务流水保证
  obtained_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (hero_instance_id),
  KEY idx_player_hero_player (player_id),
  CONSTRAINT chk_hero_level CHECK (level >= 1),
  CONSTRAINT fk_hero_player FOREIGN KEY (player_id) REFERENCES player_profile(player_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE player_item (
  player_id BIGINT UNSIGNED NOT NULL,
  item_id VARCHAR(64) NOT NULL,
  quantity BIGINT UNSIGNED NOT NULL DEFAULT 0,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (player_id, item_id),
  CONSTRAINT chk_item_quantity CHECK (quantity >= 0),
  CONSTRAINT fk_item_player FOREIGN KEY (player_id) REFERENCES player_profile(player_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- A06-04 MySQL 8 / InnoDB proposal only. NOT executed against any database.
-- Test pool/currency are not production-approved. Apply only after A00/A01/A14 review.

CREATE TABLE rh_gacha_binding (
  singleton TINYINT UNSIGNED NOT NULL,
  realm_id VARCHAR(32) NOT NULL,
  reward_sha256 CHAR(64) NOT NULL,
  joint_manifest_sha256 CHAR(64) NOT NULL,
  policy_id VARCHAR(64) NOT NULL,
  policy_sha256 CHAR(64) NOT NULL,
  catalog_version VARCHAR(128) NOT NULL,
  production_enabled TINYINT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (singleton),
  CONSTRAINT chk_rh_gacha_binding_singleton CHECK (singleton = 1),
  CONSTRAINT chk_rh_gacha_production_off CHECK (production_enabled = 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE rh_hero_fragment_balance (
  player_id BIGINT UNSIGNED NOT NULL,
  hero_template_id VARCHAR(64) NOT NULL,
  quantity BIGINT UNSIGNED NOT NULL,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (player_id, hero_template_id),
  CONSTRAINT chk_rh_hero_fragment_positive CHECK (quantity > 0),
  CONSTRAINT fk_rh_hero_fragment_player FOREIGN KEY (player_id)
    REFERENCES player_profile(player_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE rh_gacha_receipt (
  player_id BIGINT UNSIGNED NOT NULL,
  request_id CHAR(36) NOT NULL,
  pool_id VARCHAR(64) NOT NULL,
  payload_hash CHAR(64) NOT NULL,
  asset_transaction_id CHAR(36) NOT NULL,
  result_json JSON NOT NULL,
  created_at BIGINT NOT NULL,
  PRIMARY KEY (player_id, request_id),
  UNIQUE KEY uq_rh_gacha_asset_transaction (asset_transaction_id),
  KEY idx_rh_gacha_receipt_created (player_id, created_at),
  CONSTRAINT fk_rh_gacha_receipt_player FOREIGN KEY (player_id)
    REFERENCES player_profile(player_id),
  CONSTRAINT fk_rh_gacha_receipt_asset FOREIGN KEY (asset_transaction_id)
    REFERENCES rh_asset_receipt(transaction_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE rh_gacha_history (
  draw_id CHAR(36) NOT NULL,
  player_id BIGINT UNSIGNED NOT NULL,
  request_id CHAR(36) NOT NULL,
  draw_index TINYINT UNSIGNED NOT NULL,
  pool_id VARCHAR(64) NOT NULL,
  hero_template_id VARCHAR(64) NOT NULL,
  roll_value INT UNSIGNED NOT NULL,
  fragment_delta INT UNSIGNED NOT NULL,
  fragment_balance BIGINT UNSIGNED NOT NULL,
  result_kind VARCHAR(24) NOT NULL,
  hero_instance_id CHAR(36) NULL,
  created_at BIGINT NOT NULL,
  PRIMARY KEY (draw_id),
  UNIQUE KEY uq_rh_gacha_draw_index (player_id, request_id, draw_index),
  KEY idx_rh_gacha_history_player (player_id, created_at, draw_id),
  CONSTRAINT chk_rh_gacha_draw_index CHECK (draw_index BETWEEN 0 AND 9),
  CONSTRAINT chk_rh_gacha_result_kind CHECK (result_kind IN ('hero_unlocked','hero_fragment')),
  CONSTRAINT fk_rh_gacha_history_receipt FOREIGN KEY (player_id, request_id)
    REFERENCES rh_gacha_receipt(player_id, request_id),
  CONSTRAINT fk_rh_gacha_history_player FOREIGN KEY (player_id)
    REFERENCES player_profile(player_id),
  CONSTRAINT fk_rh_gacha_history_hero FOREIGN KEY (hero_instance_id)
    REFERENCES player_hero(hero_instance_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- MySQL does not support SQLite's DEFERRABLE constraints. The service inserts
-- rh_gacha_receipt before rh_gacha_history, so the history FK is immediate-safe.
-- Currency spend and heroGrant still use the existing A06 asset transaction.

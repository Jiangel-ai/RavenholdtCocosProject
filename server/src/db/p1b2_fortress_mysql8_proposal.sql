-- P1-B2 PROPOSAL ONLY: not executed on live MySQL, needs staging migrations, locking and rollback rehearsal.
-- Apply after the original fortress schema and P1-A / P1-B1 migrations; leaves existing ten tables intact.
CREATE TABLE fortress_runtime (
 player_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
 cap_offline_h INT UNSIGNED NOT NULL,
 queue_base INT UNSIGNED NOT NULL,
 queue_paid_ext INT UNSIGNED NOT NULL DEFAULT 0,
 queue_monthly_card INT UNSIGNED NOT NULL DEFAULT 0,
 stamina_current INT UNSIGNED NOT NULL,
 stamina_last_regen_at BIGINT NOT NULL,
 stamina_cards_json JSON NOT NULL,
 updated_at BIGINT NOT NULL,
 CONSTRAINT fk_fortress_runtime_player FOREIGN KEY(player_id) REFERENCES player_profile(player_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE fortress_storage_cap (
 player_id BIGINT UNSIGNED NOT NULL,
 resource_id VARCHAR(64) NOT NULL,
 amount BIGINT NOT NULL,
 PRIMARY KEY(player_id,resource_id),
 CONSTRAINT fk_fortress_storage_player FOREIGN KEY(player_id) REFERENCES player_profile(player_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- MySQL repository must use SELECT ... FOR UPDATE on player_state_head before *any* player-owned mutation.
-- SQLite BEGIN IMMEDIATE and MAX(build_queue.id)+1 allocator must be replaced by InnoDB-safe identity allocation.

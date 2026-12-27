-- P1-B2 additive SQLite migration. Execute after existing fortress + P1-A + P1-B1 schema.
-- Existing 10 normalized fortress tables are retained; no player-owned snapshot blobs.
CREATE TABLE fortress_runtime (
  player_id INTEGER PRIMARY KEY,
  cap_offline_h INTEGER NOT NULL CHECK(cap_offline_h>=0),
  queue_base INTEGER NOT NULL CHECK(queue_base>=0),
  queue_paid_ext INTEGER NOT NULL DEFAULT 0 CHECK(queue_paid_ext>=0),
  queue_monthly_card INTEGER NOT NULL DEFAULT 0 CHECK(queue_monthly_card>=0),
  stamina_current INTEGER NOT NULL CHECK(stamina_current>=0),
  stamina_last_regen_at INTEGER NOT NULL,
  stamina_cards_json TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL,
  FOREIGN KEY(player_id) REFERENCES player_profile(player_id)
);
CREATE TABLE fortress_storage_cap (
  player_id INTEGER NOT NULL,
  resource_id TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK(amount>=0),
  PRIMARY KEY(player_id,resource_id),
  FOREIGN KEY(player_id) REFERENCES player_profile(player_id)
);
-- Existing build_queue.id is globally unique; client-visible queueId is identical to that ID.
-- All new queue IDs are allocated inside the serialized write transaction from MAX(id)+1.

-- P2 additive SQLite schema. Session identity and settlement are SERVER-OWNED.
-- Existing battle_settle_log remains the unique financial receipt per session ID.
CREATE TABLE battle_session (
  session_id TEXT PRIMARY KEY,
  player_id INTEGER NOT NULL REFERENCES player_profile(player_id),
  scenario_id TEXT NOT NULL,
  mode TEXT NOT NULL CHECK(mode IN ('dev_test','story','repeat')),
  story_node_id TEXT,
  content_sha256 TEXT NOT NULL CHECK(length(content_sha256)=64),
  engine_sha256 TEXT NOT NULL CHECK(length(engine_sha256)=64),
  content_release_id TEXT NOT NULL,
  reward_spec_json TEXT NOT NULL, -- immutable server-approved scenario/reward policy pinned at entry
  steps_json TEXT NOT NULL DEFAULT '[]',
  step_count INTEGER NOT NULL DEFAULT 0 CHECK(step_count BETWEEN 0 AND 256),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','settled','forfeit','expired')),
  outcome TEXT CHECK(outcome IN ('victory','defeat','draw')),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  finished_at INTEGER,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX idx_battle_one_active ON battle_session(player_id) WHERE status='active';
CREATE INDEX idx_battle_player ON battle_session(player_id,created_at);
CREATE TABLE battle_request_log (
  player_id INTEGER NOT NULL REFERENCES player_profile(player_id),
  request_id TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  fingerprint TEXT NOT NULL CHECK(length(fingerprint)=64),
  response_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY(player_id,request_id)
);
CREATE INDEX idx_battle_request_created ON battle_request_log(created_at);

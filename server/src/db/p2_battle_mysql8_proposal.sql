-- PROPOSAL ONLY: Not executed against a real MySQL 8 instance.
-- Engine must take SELECT ... FOR UPDATE locks on player_state_head + session.
CREATE TABLE battle_session (
  session_id CHAR(36) NOT NULL PRIMARY KEY,
  player_id BIGINT UNSIGNED NOT NULL,
  scenario_id VARCHAR(64) NOT NULL,
  mode VARCHAR(16) NOT NULL,
  story_node_id VARCHAR(64) NULL,
  content_sha256 CHAR(64) NOT NULL,
  engine_sha256 CHAR(64) NOT NULL,
  content_release_id VARCHAR(96) NOT NULL,
  reward_spec_json JSON NOT NULL,
  steps_json JSON NOT NULL,
  step_count INT UNSIGNED NOT NULL DEFAULT 0,
  status VARCHAR(16) NOT NULL,
  outcome VARCHAR(16) NULL,
  created_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL,
  finished_at BIGINT NULL,
  updated_at BIGINT NOT NULL,
  active_player_id BIGINT UNSIGNED GENERATED ALWAYS AS (IF(status='active',player_id,NULL)) STORED,
  UNIQUE KEY uq_battle_one_active(active_player_id),
  KEY idx_battle_player(player_id,created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE battle_request_log (
  player_id BIGINT UNSIGNED NOT NULL,
  request_id CHAR(36) NOT NULL,
  endpoint VARCHAR(48) NOT NULL,
  fingerprint CHAR(64) NOT NULL,
  response_json JSON NOT NULL,
  created_at BIGINT NOT NULL,
  PRIMARY KEY(player_id,request_id),
  KEY idx_battle_req_created(created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

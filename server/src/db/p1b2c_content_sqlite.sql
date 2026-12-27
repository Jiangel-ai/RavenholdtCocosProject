-- P1-B2+C additive content release audit table. Does not modify resource/building schema.
CREATE TABLE fortress_content_migration (
  player_id INTEGER NOT NULL,
  from_version INTEGER NOT NULL,
  to_version INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY(player_id,to_version),
  FOREIGN KEY(player_id) REFERENCES player_profile(player_id),
  CHECK(to_version > from_version)
);

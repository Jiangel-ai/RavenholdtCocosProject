-- Apply after baseline MySQL8 + P1-A/B1/B2; requires MySQL 8/InnoDB.
-- DDL proposal only; not run against a live MySQL server in this delivery.
CREATE TABLE fortress_content_migration (
 player_id BIGINT UNSIGNED NOT NULL,
 from_version INT UNSIGNED NOT NULL,
 to_version INT UNSIGNED NOT NULL,
 created_at BIGINT NOT NULL,
 PRIMARY KEY(player_id,to_version),
 CONSTRAINT fk_fortress_migration_player FOREIGN KEY(player_id) REFERENCES player_profile(player_id),
 CONSTRAINT chk_migration_increase CHECK(to_version > from_version)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

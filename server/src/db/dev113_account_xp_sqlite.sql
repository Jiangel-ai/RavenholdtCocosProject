-- Local DEV113 approved-content acceptance only, never applied by the default server.
CREATE TABLE IF NOT EXISTS dev113_account_story_xp (
 player_id INTEGER PRIMARY KEY REFERENCES player_profile(player_id),
 account_level INTEGER NOT NULL CHECK(account_level>=1),
 account_experience INTEGER NOT NULL CHECK(account_experience>=0 AND account_experience<100*account_level),
 updated_at INTEGER NOT NULL
);

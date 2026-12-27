-- Global hero state, additive to existing player_hero identity / level table.
-- Live production migrations require a dedicated migration job; the local SQLite
-- reference auto-creates this table on startup and never grants owned heroes.
CREATE TABLE player_hero_global (
    hero_instance_id TEXT PRIMARY KEY REFERENCES player_hero(hero_instance_id),
    player_id INTEGER NOT NULL REFERENCES player_profile(player_id),
    star INTEGER NOT NULL DEFAULT 1 CHECK(star BETWEEN 1 AND 6),
    experience INTEGER NOT NULL DEFAULT 0 CHECK(experience >= 0),
    unlocked_skills_json TEXT NOT NULL DEFAULT '[]',
    equipped_skills_json TEXT NOT NULL DEFAULT '[]',
    slot_count INTEGER NOT NULL DEFAULT 2 CHECK(slot_count IN (2,3)),
    equipment_json TEXT NOT NULL DEFAULT '[]',
    class_tech_json TEXT NOT NULL DEFAULT '[0,0,0,0]',
    breakthroughs_json TEXT NOT NULL DEFAULT '[]',
    expedition_id TEXT,
    injury TEXT NOT NULL DEFAULT 'healthy' CHECK(injury IN ('healthy','light','retired')),
    recover_world_turn INTEGER,
    light_injury_count INTEGER NOT NULL DEFAULT 0 CHECK(light_injury_count >= 0),
    retirement_count INTEGER NOT NULL DEFAULT 0 CHECK(retirement_count >= 0),
    fatigue_until_ms INTEGER NOT NULL DEFAULT 0 CHECK(fatigue_until_ms >= 0),
    updated_at INTEGER NOT NULL
);
CREATE INDEX player_hero_global_player_idx ON player_hero_global(player_id);

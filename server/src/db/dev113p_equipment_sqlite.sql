-- Local test authority only. No public grant/equip mutation endpoint.
CREATE TABLE IF NOT EXISTS dev113p_equipment (
  instance_id TEXT PRIMARY KEY,
  player_id INTEGER NOT NULL REFERENCES player_profile(player_id),
  template_id TEXT NOT NULL,
  level INTEGER NOT NULL CHECK(level=1),
  enhancement_level INTEGER NOT NULL CHECK(enhancement_level BETWEEN 0 AND 16),
  quality TEXT NOT NULL CHECK(quality='legendary'),
  equipped_hero_id TEXT REFERENCES player_hero(hero_instance_id)
);
CREATE INDEX IF NOT EXISTS dev113p_equipment_hero ON dev113p_equipment(equipped_hero_id);

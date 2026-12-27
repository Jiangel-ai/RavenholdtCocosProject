"""Shared local candidate lock predicate; callers hold their existing DB transaction."""
def hero_active(db, player, now):
    if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='rh_hero_session_v1'").fetchone():
        return False
    columns={r[1] for r in db.execute('PRAGMA table_info(rh_hero_session_v1)')}
    if 'expires_at' not in columns:
        return bool(db.execute("SELECT 1 FROM rh_hero_session_v1 WHERE player=? AND status='active'",(str(player),)).fetchone())
    return bool(db.execute("SELECT 1 FROM rh_hero_session_v1 WHERE player=? AND status='active' AND expires_at>?",(str(player),now)).fetchone())

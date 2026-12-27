#!/usr/bin/env python3
"""Offline SQLite presentation maintenance. Default dry-run; never deletes receipts or commands."""
import argparse
import json
import sqlite3
import sys
import time
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from server.src.online.battle_event_feed import terminal_candidates, cleanup_terminal, TERMINAL_RETENTION_MS

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('database', type=Path)
    parser.add_argument('--limit', type=int, default=64)
    parser.add_argument('--apply', action='store_true', help='explicitly delete old terminal presentation data')
    args = parser.parse_args()
    if not args.database.is_file(): parser.error('existing SQLite database required')
    if not 1 <= args.limit <= 1000: parser.error('limit must be 1..1000')
    db = sqlite3.connect(args.database.resolve().as_uri() + ('?mode=rw' if args.apply else '?mode=ro'), uri=True, timeout=5)
    try:
        db.execute('BEGIN IMMEDIATE' if args.apply else 'BEGIN')
        now = int(time.time()*1000)
        candidates = terminal_candidates(db, now, args.limit)
        deleted = cleanup_terminal(db, now, args.limit) if args.apply else 0
        db.commit()
        print(json.dumps({'mode':'apply' if args.apply else 'dry-run','eligibleSessions':len(candidates),'deletedSessions':deleted,'retentionDays':TERMINAL_RETENTION_MS//86400000,'limit':args.limit,'authorityDeleted':False}))
    except Exception:
        db.rollback();raise
    finally:
        db.close()
if __name__ == '__main__':main()

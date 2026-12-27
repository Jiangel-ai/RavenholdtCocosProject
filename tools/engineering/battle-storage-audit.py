#!/usr/bin/env python3
"""Read-only aggregate capacity and integrity audit for a battle SQLite database.
No credentials, command bodies, snapshots, account IDs, or session IDs are emitted.
"""
import argparse,json,sqlite3
from pathlib import Path

def audit(database:Path):
    if not database.is_file():raise ValueError('existing SQLite database required')
    db=sqlite3.connect(database.resolve().as_uri()+'?mode=ro',uri=True,timeout=5)
    try:
        db.execute('BEGIN')
        names={r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        needed={'battle_presentation_batch','battle_request_log','battle_session','battle_presentation_checkpoint'}
        if not needed<=names:raise ValueError('missing current battle schema: '+', '.join(sorted(needed-names)))
        pages=db.execute('PRAGMA page_count').fetchone()[0];page_size=db.execute('PRAGMA page_size').fetchone()[0];free=db.execute('PRAGMA freelist_count').fetchone()[0]
        def aggregate(table,column):
            # Internal constant identifiers only.
            count,stored,blobs=db.execute(f"SELECT count(*),coalesce(sum(length(CAST({column} AS BLOB))),0),coalesce(sum(CASE WHEN typeof({column})='blob' THEN 1 ELSE 0 END),0) FROM {table}").fetchone()
            return {'rows':count,'payload_bytes':stored,'blob_rows':blobs}
        result={'mode':'read-only','integrity': [r[0] for r in db.execute('PRAGMA quick_check')], 'page_size':page_size,'allocated_bytes':pages*page_size,'free_bytes':free*page_size,'database_file_bytes':database.stat().st_size,'wal_bytes':Path(str(database)+'-wal').stat().st_size if Path(str(database)+'-wal').exists() else 0,'event_batches':aggregate('battle_presentation_batch','batch_json'),'receipts':aggregate('battle_request_log','response_json'),'session_count':db.execute('SELECT count(*) FROM battle_session').fetchone()[0],'checkpoint_count':db.execute('SELECT count(*) FROM battle_presentation_checkpoint').fetchone()[0]}
        db.rollback();return result
    finally:db.close()

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('database',type=Path);args=p.parse_args()
    try:result=audit(args.database)
    except (ValueError,sqlite3.Error,OSError) as exc:p.exit(2,str(exc)+'\n')
    print(json.dumps(result,ensure_ascii=False,indent=2));return 0 if result['integrity']==['ok'] else 1
if __name__=='__main__':raise SystemExit(main())

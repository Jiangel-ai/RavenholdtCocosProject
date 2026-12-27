"""Static cross-file schema verification, NOT a substitute for MySQL integration."""
import re
import sqlite3
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
DB=ROOT/'server/src/db'
mysql=['schema.sql','p1a_mysql8_proposal.sql','p1b_identity_mysql8_proposal.sql',
       'p1b2_fortress_mysql8_proposal.sql','p1b2c_content_mysql8.sql']
sqlite=['sqlite_schema.sql','p1a_sqlite.sql','p1b_identity_sqlite.sql',
        'p1b2_fortress_sqlite.sql','p1b2c_content_sqlite.sql']
all_tables={}
for name in mysql:
    txt=(DB/name).read_text(encoding='utf8')
    ids=re.findall(r'\bCREATE\s+TABLE\s+([a-z_][a-z_0-9]*)\s*\(',txt,re.I)
    for key in ids:
        if key in all_tables:raise ValueError('MySQL duplicate table '+key)
        all_tables[key]=name
conn=sqlite3.connect(':memory:')
try:
    conn.execute('PRAGMA foreign_keys=ON')
    for name in sqlite:conn.executescript((DB/name).read_text(encoding='utf8'))
    sqlite_tables={r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")}
finally:conn.close()
assert set(all_tables)==sqlite_tables,(set(all_tables)-sqlite_tables,sqlite_tables-set(all_tables))
assert len(sqlite_tables)==28,len(sqlite_tables)
print('P1-B2C_MIGRATION_STATIC_OK tables=28; live MySQL 8 execution NOT TESTED')

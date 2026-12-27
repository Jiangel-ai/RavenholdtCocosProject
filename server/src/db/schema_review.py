"""Static MySQL proposal coverage review against a synthetic union of known SQLite schemas.
No live database, external connections, real accounts or DDL execution on MySQL.
"""
from pathlib import Path
import hashlib
import json
import re
import tempfile
from server.src.online.account_service import AccountService
from server.src.online.realm_boundary import Realm, realm_config
from server.src.online.providers import DisabledSMS
from server.src.online import http_server as http
from server.src.online.battle_event_feed import SCHEMA as FEED_SCHEMA
from server.src.assets.ledger import AssetLedger, Catalog
from server.src.assets.gacha import DDL as GACHA_DDL
from .recovery import migrate_account, schema

ROOT=Path(__file__).resolve().parent
PROPOSALS=('schema.sql','p1a_mysql8_proposal.sql','p1b_identity_mysql8_proposal.sql',
           'p1b2_fortress_mysql8_proposal.sql','p1b2c_content_mysql8.sql','p2_battle_mysql8_proposal.sql',
           'a06_gacha_mysql8_proposal.sql')
ACCEPTANCE={'dev113_account_story_xp','dev113p_equipment'}


def review():
    proposals={}
    for filename in PROPOSALS:
        text=(ROOT/filename).read_text(encoding='utf8')
        for name in re.findall(r'^\s*CREATE TABLE\s+(\w+)\s*\(',text,re.I|re.M):
            if name in proposals: raise ValueError('Duplicate proposal table '+name)
            proposals[name]=filename
    with tempfile.TemporaryDirectory() as tmp:
        path=Path(tmp).resolve()/'schema.db'; realm=Realm('cn')
        cfg=realm_config(realm,path,auth_secret='a'*48,phone_secret='b'*48,encryption_secret='c'*48)
        service=AccountService(realm,cfg,DisabledSMS())
        service.setup(http.DDL_BASE,http.DDL_P1A,http.DDL_P1B,http.DDL_P1B2,http.DDL_P1B2C,http.DDL_P2,http.DDL_P3_HERO)
        AssetLedger(service,Catalog('audit-v1',{},set(),{})).install()
        with service.txn() as db: migrate_account(db)
        with service.read_db() as db:
            db.executescript(FEED_SCHEMA)
            for filename in ('dev113_account_xp_sqlite.sql','dev113p_equipment_sqlite.sql'):
                db.executescript((ROOT/filename).read_text(encoding='utf8'))
            for ddl in GACHA_DDL:
                db.execute(ddl)
            rows=[]
            for typ,name,_,ddl in schema(db):
                if typ!='table' or name.startswith('sqlite_'): continue
                columns=[{'name':r[1],'sqliteType':r[2],'pkOrder':r[5]} for r in db.execute('PRAGMA table_info('+name+')')]
                status=('legacy_acceptance_review' if name in ACCEPTANCE else 'existing_proposal_unverified' if name in proposals else 'missing_proposal')
                rows.append({'table':name,'columns':columns,'sqliteDdlSha256':hashlib.sha256(ddl.encode()).hexdigest(),
                             'mysqlProposal':proposals.get(name),'status':status})
    return {'scope':'synthetic union; not actual deployed schema; table-name coverage only',
            'productionReady':False,'proposals':list(PROPOSALS),'tables':rows,
            'counts':{status:sum(r['status']==status for r in rows) for status in ('existing_proposal_unverified','missing_proposal','legacy_acceptance_review')},
            'proposalOnlyTables':sorted(set(proposals)-{r['table'] for r in rows})}

if __name__=='__main__': print(json.dumps(review(),ensure_ascii=False,indent=2))

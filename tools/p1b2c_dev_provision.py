# -*- coding: utf-8 -*-
"""LOCAL-ONLY one-time fixture. Never put a fortress grant in a client API.

The first real fortress grant belongs to server-owned story progression (P2).
This helper only unlocks level 1 on a local SQLite test DB when explicitly
approved via --dev-only. No production deployment should include this script.
"""
import argparse
import json
import os
import sys
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from server.src.online.service import OnlineService, Config
from server.src.online.providers import CaptureSMS
from server.src.online.fortress_repo import FortressRepository
from server.src.fortress.content_validator import load_and_validate
from server.src.fortress.default_snapshot import create_default_offline_snapshot

DB=ROOT/'server'/'src'/'db'
CONTENT=ROOT/'assets'/'resources'/'fortress'/'fortress_content.json'
HOTSPOTS=ROOT/'assets'/'resources'/'fortress'/'hotspots.json'

def main():
    ap=argparse.ArgumentParser(description='Local P1-B2+C test-only level-1 fortress provisioning')
    ap.add_argument('--db',required=True)
    ap.add_argument('--subject',required=True)
    ap.add_argument('--stock',type=int,default=0)
    ap.add_argument('--dev-only',action='store_true')
    args=ap.parse_args()
    if not args.dev_only or not (0<=args.stock<=1_000_000):
        ap.error('requires --dev-only; --stock must be 0..1000000 (never production)')
    if not all(os.environ.get(k) for k in (
        'RAVENHOLDT_OTP_PEPPER','RAVENHOLDT_PHONE_HMAC_KEY','RAVENHOLDT_PHONE_ENC_KEY')):
        ap.error('missing P1-B1 local credentials in environment')
    cfg=Config(db_path=args.db,pepper=os.environ['RAVENHOLDT_OTP_PEPPER'],
        phone_key=os.environ['RAVENHOLDT_PHONE_HMAC_KEY'],
        encryption_key=os.environ['RAVENHOLDT_PHONE_ENC_KEY'],allow_test_auth=True)
    s=OnlineService(cfg,CaptureSMS())
    s.setup(DB/'sqlite_schema.sql',DB/'p1a_sqlite.sql',DB/'p1b_identity_sqlite.sql',
            DB/'p1b2_fortress_sqlite.sql',DB/'p1b2c_content_sqlite.sql')
    content=load_and_validate(str(CONTENT),str(HOTSPOTS))
    s.fortress_repo=FortressRepository(s,content)
    token=s.dev_login('dev',args.subject)['accessToken']
    account=s.verify_access(token)
    s.bootstrap(account)
    with s.txn() as db:
        p=db.execute('SELECT player_id FROM player_profile WHERE account_id=?',(account,)).fetchone()[0]
        db.execute('UPDATE player_progress SET fortress_unlocked=1 WHERE player_id=?',(p,))
        db.execute('UPDATE player_state_head SET revision=revision+1 WHERE player_id=?',(p,))
    snap=create_default_offline_snapshot(content,s.now())
    snap['fortress']['level']=1
    snap['fortress']['version']=1
    snap['buildings']=[{'buildingId':b['id'],'level':1} for b in content['buildings']
                       if (b.get('unlockRequires') or {}).get('fortressLevel',0)<=1]
    snap['storageCap']={r['id']:r['capBase'] for r in content['resources']}
    snap['resources']={r['id']:min(args.stock,r['capBase']) for r in content['resources']}
    s.fortress_repo.provision(account,snap)
    print('DEV_ONLY_READY, playerId='+s.player_state(account)['playerId'])
    print('For a temporary test token, call POST /v1/dev/test-login from localhost; this helper never prints it.')

if __name__=='__main__':main()

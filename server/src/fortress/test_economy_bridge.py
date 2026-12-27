import concurrent.futures
import copy
import json
import tempfile
import threading
import unittest
import uuid
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from server.src.fortress.economy_bridge import FortressEconomyRepository, RELEASE, RESOURCE_IDS
from server.src.fortress.default_snapshot import create_default_offline_snapshot
from server.src.online.realm_boundary import Realm, realm_config
from server.src.online.account_service import AccountService
from server.src.online.providers import CaptureSMS
from server.src.online.http_server import DDL_BASE, DDL_P1A, DDL_P1B, DDL_P1B2
from server.src.online.realm_server import create_server
from server.src.online.service import ServiceError
from server.src.assets.ledger import AssetLedger, Catalog, MAX

ITEM='rh.consumable.ember_soul_essence_large'

def resource(rid,n): return {'kind':'fortressResource','templateId':rid,'delta':n}
def item(n): return {'kind':'stack','templateId':ITEM,'delta':n}

class FortressBridgeTest(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory();self.addCleanup(tmp.cleanup);self.root=Path(tmp.name)
        self.now=1795310000000
        self.s,self.repo=self.open('cn');self.a,self.token=self.account(self.s,'alpha')
        self.b,_=self.account(self.s,'bravo');self.ledger=self.repo.ledger
    def open(self,region,*,attach=True,release=RELEASE):
        realm=Realm(region); cfg=realm_config(realm,self.root/(region+'.db'),auth_secret='a'*48,phone_secret='b'*48,encryption_secret='c'*48,test_auth=True)
        cfg.content_release=release
        s=AccountService(realm,cfg,CaptureSMS(),clock=lambda:self.now)
        s.setup(DDL_BASE,DDL_P1A,DDL_P1B,DDL_P1B2)
        return s,FortressEconomyRepository(s) if attach else None
    def account(self,s,subject):
        token=s.dev_login('dev',subject)['accessToken'];a=s.verify_access(token);s.bootstrap(a);return a,token
    def snapshot(self,level=1,stock=0):
        c=self.repo.content; snap=create_default_offline_snapshot(c,self.now)
        snap['fortress']['level']=level;snap['fortress']['version']=1
        snap['buildings']=[{'buildingId':b['id'],'level':level if b['id']=='HL01' else 1} for b in c['buildings'] if (b.get('unlockRequires') or {}).get('fortressLevel',0)<=level]
        snap['storageCap']={r['id']:r['capBase']+r['capIncPerKeepLevel']*(level-1) for r in c['resources']}
        snap['resources']={r:stock for r in RESOURCE_IDS};return snap
    def seed(self,level=1,stock=0,a=None): return self.repo.provision_fixture(a or self.a,self.snapshot(level,stock))
    def state(self): return self.repo.player_state(self.a)
    def args(self,lines,**kw):
        return dict(operation='test.a07',request_id=str(uuid.uuid4()),source='test.fortress',source_ref=str(uuid.uuid4()),reason='test.fixture',content_version=self.ledger.catalog.version,expected_revision=self.state()['stateRevision'],lines=lines)|kw
    def cmd(self,kind,**fields):
        path={'upgrade':'upgrade','cancel':'upgrade/cancel','claim':'upgrade/claim','research':'tech/research','claimProduction':'production/claim','collect':'collect'}[kind]
        return '/v1/fortress/'+path,{'requestId':str(uuid.uuid4()),'expectedRevision':self.state()['stateRevision'],'expectedContentVersion':self.repo.content['version'],'cmd':{'kind':kind,**fields}}
    def call(self,kind,**fields): return self.repo.write(self.a,*self.cmd(kind,**fields))
    def err(self,code,fn):
        with self.assertRaises(ServiceError) as e: fn()
        self.assertEqual(e.exception.code,code)
    def test_locked_no_automatic_grant(self):
        self.assertIsNone(self.state()['fortressSnapshot']);self.err('FEATURE_LOCKED',lambda:self.ledger.apply(self.a,**self.args([resource('gold',10)])))
        self.err('FEATURE_LOCKED',lambda:self.repo.snapshot(self.a))
    def test_mixed_single_revision_and_dual_audit(self):
        self.seed(); before=self.state(); args=self.args([resource('gold',350),resource('material',120),item(2)])
        r=self.ledger.apply(self.a,**args); after=self.state(); self.assertEqual(int(after['stateRevision']),int(before['stateRevision'])+1)
        self.assertEqual(after['fortressSnapshot']['fortress']['version'],before['fortressSnapshot']['fortress']['version']+1)
        self.assertEqual(after['fortressSnapshot']['resources']['gold'],350);self.assertEqual(after['inventory']['account'],[{'itemId':ITEM,'quantity':2}]);self.assertEqual(self.ledger.apply(self.a,**args),r)
        with self.s.read_db() as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM resource_ledger WHERE ref_id=?',(r['transactionId'],)).fetchone()[0],2)
            self.assertEqual(db.execute('SELECT COUNT(*) FROM rh_asset_line WHERE transaction_id=?',(r['transactionId'],)).fetchone()[0],3)
        self.err('ASSET_SOURCE_ALREADY_SETTLED',lambda:self.ledger.apply(self.a,**(args|{'request_id':str(uuid.uuid4()),'expected_revision':after['stateRevision']})))
    def test_spend_and_rollback(self):
        self.seed(); self.ledger.apply(self.a,**self.args([resource('wood',20),item(2)]));before=self.state()
        self.err('ASSET_INSUFFICIENT',lambda:self.ledger.apply(self.a,**self.args([resource('wood',-10),item(-3)])))
        self.assertEqual(self.state(),before)
        self.err('ASSET_INSUFFICIENT',lambda:self.ledger.apply(self.a,**self.args([item(-1),resource('wood',-21)])))
        self.assertEqual(self.state(),before)
        with self.assertRaises(RuntimeError):
            with self.s.txn() as db:
                self.ledger.apply_in_txn(db,self.a,**self.args([resource('wood',-1),item(-1)]));raise RuntimeError('fault')
        self.assertEqual(self.state(),before)
    def test_legacy_resource_alias_and_unknown(self):
        self.seed(); self.err('ASSET_TEMPLATE_NOT_ALLOWED',lambda:self.ledger.apply(self.a,**self.args([resource('unknown',1)])))
        self.err('ASSET_TEMPLATE_NOT_ALLOWED',lambda:self.ledger.apply(self.a,**self.args([{'kind':'stack','templateId':'gold','delta':1}])))
        with self.assertRaises(ValueError): AssetLedger(self.s,Catalog('bad',{'gold':'currency'},set(),{}))
        with self.assertRaises(ValueError): AssetLedger(self.s,Catalog('bad',{'other':'item'},set(),{}))
    def test_resource_duplicate_and_overflow(self):
        self.seed();self.err('ASSET_DUPLICATE_LINE',lambda:self.ledger.apply(self.a,**self.args([resource('wood',1),resource('wood',1)])))
        self.ledger.apply(self.a,**self.args([resource('gold',MAX)]));before=self.state()
        self.err('ASSET_OVERFLOW',lambda:self.ledger.apply(self.a,**self.args([resource('gold',1)])));self.assertEqual(self.state(),before)
    def test_upgrade_consumes_bridge_resources(self):
        self.seed(); costs=next(b for b in self.repo.content['buildings'] if b['id']=='HL01')['levels'][1]['cost']
        self.ledger.apply(self.a,**self.args([resource(r,v) for r,v in costs.items()]+[item(1)])); before=self.state()
        ack=self.call('upgrade',buildingId='HL01');self.assertEqual(ack['code'],0);q=ack['payload']['queueItem']
        for r in costs:self.assertEqual(ack['snapshot']['resources'][r],0)
        self.assertEqual(int(ack['stateRevision']),int(before['stateRevision'])+1)
        self.now=q['completeAt'];done=self.call('claim',queueId=q['queueId']);self.assertEqual(done['code'],0);self.assertEqual(done['snapshot']['fortress']['level'],2)
    def test_production_server_clock_and_replay(self):
        self.seed(); self.now+=3600000; path,body=self.cmd('claimProduction');r=self.repo.write(self.a,path,body)
        self.assertGreater(r['snapshot']['resources']['wood'],0);before=self.state();again=self.repo.write(self.a,path,body)
        self.assertTrue(again['replayed']);self.assertEqual(self.state(),before)
        zero=self.call('claimProduction');self.assertEqual(zero['snapshot']['resources'],before['fortressSnapshot']['resources'])
        forged=copy.deepcopy(body);forged['cmd']['nowMs']=self.now+99999999;self.err('INVALID_REQUEST',lambda:self.repo.write(self.a,path,forged))
    def test_server_clock_rollback_rejected(self):
        self.seed();self.now+=3600000;self.call('claimProduction');self.now-=1000
        self.err('CONFLICT_VERSION',lambda:self.call('claimProduction'))
        self.err('CONFLICT_VERSION',lambda:self.ledger.apply(self.a,**self.args([resource('wood',1)])))
    def test_cancel_refund_and_research(self):
        self.seed(level=5,stock=100000);base=self.state()['fortressSnapshot']['resources'];a=self.call('upgrade',buildingId='HL01');self.assertEqual(a['code'],0)
        q=a['payload']['queueItem'];c=self.call('cancel',queueId=q['queueId']);self.assertEqual(c['code'],0);self.assertEqual(c['snapshot']['resources'],base)
        r=self.call('research',techId='cl_01');self.assertEqual(r['code'],0);q=r['payload']['queueItem'];self.now=q['completeAt'];v=self.call('collect');self.assertIn('cl_01',v['snapshot']['tech']['done'])
    def test_concurrent_asset_and_fortress_same_revision(self):
        self.seed(stock=100000);args=self.args([resource('gold',1),item(1)]);path,body=self.cmd('upgrade',buildingId='HL01')
        def attempt(fn):
            try: fn();return 'ok'
            except ServiceError as e:return e.code
        with concurrent.futures.ThreadPoolExecutor(2) as e:
            results=list(e.map(attempt,[lambda:self.ledger.apply(self.a,**args),lambda:self.repo.write(self.a,path,body)]))
        self.assertCountEqual(results,['ok','CONFLICT_VERSION'])
    def test_parallel_replay_and_restart(self):
        self.seed();args=self.args([resource('gold',25),item(1)])
        with concurrent.futures.ThreadPoolExecutor(8) as e: results=list(e.map(lambda _:self.ledger.apply(self.a,**args),range(8)))
        self.assertTrue(all(r==results[0] for r in results));s,repo=self.open('cn');self.assertEqual(repo.ledger.apply(self.a,**args),results[0]);self.assertEqual(repo.player_state(self.a),self.state())
    def test_isolation_and_explicit_mode(self):
        self.seed();self.ledger.apply(self.a,**self.args([resource('gold',25)]));self.err('FEATURE_LOCKED',lambda:self.repo.snapshot(self.b))
        other,repo=self.open('global');a,_=self.account(other,'alpha');self.err('AUTH_REQUIRED',lambda:other.verify_access(self.token));self.err('FEATURE_LOCKED',lambda:repo.snapshot(a))
        unbound,_=self.open('cn',attach=False)
        with self.assertRaises(ValueError):create_server(unbound)
        with self.assertRaises(ValueError):AssetLedger(unbound,self.ledger.catalog).install()
    def test_existing_database_not_adopted(self):
        s,_=self.open('global',attach=False);self.account(s,'existing')
        with self.assertRaises(ValueError):FortressEconomyRepository(s)
    def test_orphan_resource_change_rejected(self):
        import sqlite3
        self.seed();before=self.state()
        with self.assertRaises(sqlite3.IntegrityError):
            with self.s.txn() as db:
                p=self.repo._player(db,self.a)['player_id']
                self.repo.change_resource_in_txn(db,self.a,p,self.now,str(uuid.uuid4()),0,resource('gold',5))
        self.assertEqual(self.state(),before)
    def test_reconcile_and_tamper_detection(self):
        self.seed(stock=100000);self.ledger.apply(self.a,**self.args([resource('gold',5),item(1)]));self.call('upgrade',buildingId='HL01')
        audit=self.repo.reconcile(self.a)
        self.assertEqual({r['resourceId']:r['balance'] for r in audit['resources']},self.state()['fortressSnapshot']['resources'])
        with self.s.txn() as db: db.execute("UPDATE fortress_resource SET amount=amount+1 WHERE resource_id='gold'")
        with self.assertRaises(ValueError):self.repo.reconcile(self.a)
    def test_recovery_preserves_mixed_receipt_and_queue(self):
        from server.src.db import recovery
        self.seed(stock=100000);args=self.args([resource('gold',25),item(1)]);receipt=self.ledger.apply(self.a,**args);self.call('upgrade',buildingId='HL01')
        before=self.state();audit=self.repo.reconcile(self.a);secret='d'*48
        recovery.backup(Path(self.s.cfg.db_path),self.root/'backup',self.s.realm,self.s.cfg,secret)
        recovery.rehearse(self.root/'backup',self.root/'restore',self.s.realm,self.s.cfg,secret)
        cfg=realm_config(self.s.realm,self.root/'restore'/'candidate.sqlite3',auth_secret='a'*48,phone_secret='b'*48,encryption_secret='c'*48,test_auth=True);cfg.content_release=RELEASE
        s=AccountService(self.s.realm,cfg,CaptureSMS(),clock=lambda:self.now);s.setup(DDL_BASE,DDL_P1A,DDL_P1B,DDL_P1B2);repo=FortressEconomyRepository(s)
        self.err('AUTH_REQUIRED',lambda:s.verify_access(self.token));self.assertEqual(repo.player_state(self.a),before)
        self.assertEqual(repo.reconcile(self.a),audit);self.assertEqual(repo.ledger.apply(self.a,**args),receipt)
    def test_http_routes_auth_and_no_grant(self):
        self.seed(stock=100000);server=create_server(self.s);t=threading.Thread(target=server.serve_forever,daemon=True);t.start()
        try:
            base='http://127.0.0.1:'+str(server.server_address[1])
            def http(path,body=None,realm='cn.local-test',token=self.token):
                headers={'X-RH-Realm':realm,'Authorization':'Bearer '+token,'Content-Type':'application/json'};req=Request(base+path,data=None if body is None else json.dumps(body).encode(),headers=headers)
                try:
                    with urlopen(req,timeout=5) as response:return response.status,json.load(response)
                except HTTPError as e:return e.code,json.load(e)
            self.assertEqual(http('/v1/fortress/catalog')[0],200);self.assertEqual(http('/v1/player/state')[1]['data']['fortressSnapshot'],self.state()['fortressSnapshot'])
            self.assertEqual(http('/v1/fortress/snapshot',realm='global.local-test')[0],403)
            self.assertEqual(http('/v1/fortress/snapshot',token='bad')[0],401)
            self.assertEqual(http('/v1/fortress/grant',{'gold':999})[0],404)
            p,b=self.cmd('upgrade',buildingId='HL01');r=http(p,b);self.assertEqual(r[0],200);self.assertEqual(http(p,b)[1]['data']['replayed'],True)
            self.assertEqual(http('/v1/preview/story-settlement-v1/battle/progress')[0],404)
        finally:server.shutdown();server.server_close();t.join()

if __name__=='__main__':unittest.main()

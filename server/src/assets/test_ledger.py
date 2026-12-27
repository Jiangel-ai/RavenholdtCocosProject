"""Isolated synthetic fixtures. Never load a real player database."""
import concurrent.futures
from pathlib import Path
import tempfile
import unittest
import uuid
from server.src.online.http_server import DDL_BASE, DDL_P1A, DDL_P1B
from server.src.online.providers import CaptureSMS
from server.src.online.realm_boundary import Realm, RealmService, realm_config
from server.src.online.service import ServiceError
from .ledger import AssetLedger, Catalog, MAX


def key(): return str(uuid.uuid4())
def stack(n, t='test.material'): return {'kind':'stack','templateId':t,'delta':n}
def hero(): return {'kind':'heroGrant','templateId':'lorn'}
def equip(): return {'kind':'equipmentGrant','templateId':'rh.equipment.sword_1h','quality':'legendary'}


class LedgerTest(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory(); self.addCleanup(tmp.cleanup); self.root=Path(tmp.name)
        self.catalog=Catalog('test-v1',{'test.material':'item','test.currency':'currency'}, {'lorn'},
                             {'rh.equipment.sword_1h':{'legendary'}})
        self.service,self.ledger,self.a=self.build('cn')

    def build(self,region):
        realm=Realm(region)
        cfg=realm_config(realm,self.root/(region+'.db'),auth_secret='a'*48,phone_secret='b'*48,encryption_secret='c'*48,test_auth=True)
        s=RealmService(realm,cfg,CaptureSMS(),clock=lambda:1795310000000)
        s.setup(DDL_BASE,DDL_P1A,DDL_P1B)
        a=self.account(s,'test-user'); l=AssetLedger(s,self.catalog); l.install(); return s,l,a

    def account(self,s,subject):
        a=s.verify_access(s.dev_login('dev',subject)['accessToken']); s.bootstrap(a); return a

    def args(self,lines,rev='1',**kwargs):
        return dict(operation='test.settle',request_id=key(),source='test.source',source_ref=key(),reason='test.reward',content_version='test-v1',expected_revision=rev,lines=lines)|kwargs

    def apply(self,lines,rev='1',**kw): return self.ledger.apply(self.a,**self.args(lines,rev,**kw))
    def denied(self,code,fn):
        with self.assertRaises(ServiceError) as e: fn()
        self.assertEqual(e.exception.code,code)
    def snapshot(self): return self.ledger.snapshot(self.a)
    def count(self,table):
        with self.service.read_db() as db: return db.execute('SELECT COUNT(*) FROM '+table).fetchone()[0]

    def test_install_idempotent_preserves_existing(self):
        with self.service.txn() as db:
            db.execute('INSERT INTO player_item VALUES(?,?,?,?)',(self.a,'test.material',7,1))
        self.ledger.install(); self.ledger.install()
        self.assertEqual(self.snapshot()['items'],[{'itemId':'test.material','quantity':7}]); self.assertEqual(self.snapshot()['stateRevision'],'1')
        self.assertEqual(self.count('rh_asset_receipt'),0)
        r=self.apply([stack(1)]); self.assertEqual(r['changes'][0]['before'],7)

    def test_batch_grant_and_existing_read_model(self):
        r=self.apply([stack(10),stack(5,'test.currency'),hero(),equip()]); s=self.snapshot()
        self.assertEqual(s['stateRevision'],'2'); self.assertEqual(len(s['heroes']),1); self.assertEqual(len(s['equipment']),1)
        self.assertNotEqual(s['heroes'][0]['instanceId'],'lorn'); self.assertEqual(s['equipment'][0]['instanceId'],r['changes'][3]['instanceId'])
        self.assertEqual(self.service.player_state(self.a)['inventory']['account'],s['items']); self.assertEqual(self.service.hero_roster(self.a)['heroes'][0]['templateId'],'lorn')
        self.assertEqual(self.count('rh_asset_line'),4); self.assertEqual(self.ledger.receipt(self.a,r['operation'],r['requestId']),r)

    def test_duplicate_after_revision_and_catalog_change(self):
        args=self.args([stack(10),hero(),equip()]); r=self.ledger.apply(self.a,**args)
        self.apply([stack(-1)],'2')
        other=AssetLedger(self.service,Catalog('test-v2',{},set(),{}))
        self.assertEqual(other.apply(self.a,**args),r); self.assertEqual(self.count('rh_asset_receipt'),2); self.assertEqual(self.snapshot()['items'][0]['quantity'],9)
        self.denied('ASSET_IDEMPOTENCY_CONFLICT',lambda:self.ledger.apply(self.a,**(args|{'lines':[stack(11)]})))

    def test_business_source_duplicate_different_request_operation(self):
        args=self.args([stack(3)]); self.ledger.apply(self.a,**args)
        self.denied('ASSET_SOURCE_ALREADY_SETTLED',lambda:self.ledger.apply(self.a,**(args|{'request_id':key(),'operation':'other','expected_revision':'2'})))
        self.assertEqual(self.count('rh_asset_receipt'),1)
        r=self.ledger.receipt_for_source(self.a,args['source'],args['source_ref'])
        self.assertEqual(r['requestId'],args['request_id'])

    def test_insufficient_batch_atomic_and_retry(self):
        args=self.args([hero(),equip(),stack(-1)])
        self.denied('ASSET_INSUFFICIENT',lambda:self.ledger.apply(self.a,**args))
        self.assertEqual(self.snapshot()['heroes'],[]); self.assertEqual(self.snapshot()['equipment'],[]); self.assertEqual(self.snapshot()['stateRevision'],'1'); self.assertEqual(self.count('rh_asset_line'),0)
        self.assertEqual(self.count('rh_asset_receipt'),0)

    def test_outer_rollback_and_savepoint(self):
        with self.assertRaises(RuntimeError):
            with self.service.txn() as db:
                self.ledger.apply_in_txn(db,self.a,**self.args([stack(5)])); raise RuntimeError('domain failed')
        self.assertEqual(self.count('rh_asset_receipt'),0)
        with self.service.txn() as db:
            self.denied('ASSET_INSUFFICIENT',lambda:self.ledger.apply_in_txn(db,self.a,**self.args([hero(),stack(-1)])))
            db.execute('UPDATE player_progress SET active_node_id=? WHERE player_id=?',('test-node',self.a))
        self.assertEqual(self.snapshot()['heroes'],[]); self.assertEqual(self.snapshot()['stateRevision'],'1')
        self.assertEqual(self.service.player_state(self.a)['progress']['activeNodeId'],'test-node')

    def test_overflow_invalid_and_unknown(self):
        self.apply([stack(MAX)])
        self.denied('ASSET_OVERFLOW',lambda:self.apply([stack(1)],'2'))
        for v in (True,0,1.2,MAX+1): self.denied('ASSET_INVALID_QUANTITY',lambda:self.apply([stack(v)],'2'))
        self.denied('ASSET_TEMPLATE_NOT_ALLOWED',lambda:self.apply([stack(1,'unknown')],'2'))
        self.denied('ASSET_DUPLICATE_LINE',lambda:self.apply([stack(1),stack(-1)],'2'))
        self.denied('CONTENT_VERSION_MISMATCH',lambda:self.apply([stack(1)],'2',content_version='bad'))
        self.denied('CONFLICT_VERSION',lambda:self.apply([stack(1)],'1'))
        self.assertEqual(self.snapshot()['items'][0]['quantity'],MAX)

    def test_equipment_spend_owner_template_and_tombstone(self):
        r=self.apply([equip()]); instance=r['changes'][0]['instanceId']; other=self.account(self.service,'other-user')
        line={'kind':'equipmentSpend','templateId':'rh.equipment.sword_1h','instanceId':instance}
        self.denied('ASSET_INSTANCE_UNAVAILABLE',lambda:self.ledger.apply(other,**self.args([line])))
        self.apply([line],'2'); self.assertEqual(self.snapshot()['equipment'],[]); self.assertEqual(self.count('rh_owned_equipment'),1)
        self.denied('ASSET_INSTANCE_UNAVAILABLE',lambda:self.apply([line],'3'))
        self.denied('ASSET_RECEIPT_NOT_FOUND',lambda:self.ledger.receipt(other,r['operation'],r['requestId']))

    def test_concurrent_same_receipt(self):
        args=self.args([stack(7),equip()])
        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
            results=list(ex.map(lambda _:self.ledger.apply(self.a,**args),range(12)))
        self.assertTrue(all(r==results[0] for r in results)); self.assertEqual(self.count('rh_asset_receipt'),1); self.assertEqual(self.snapshot()['items'][0]['quantity'],7)

    def test_concurrent_spend_no_overspend(self):
        self.apply([stack(10)])
        def work(_):
            # Each independent caller refreshes revision after conflict, not after insufficient.
            while True:
                rev=self.snapshot()['stateRevision']
                try: self.apply([stack(-3)],rev); return 'ok'
                except ServiceError as e:
                    if e.code!='CONFLICT_VERSION': return e.code
        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex: results=list(ex.map(work,range(10)))
        self.assertEqual(results.count('ok'),3); self.assertEqual(results.count('ASSET_INSUFFICIENT'),7); self.assertEqual(self.snapshot()['items'][0]['quantity'],1)

    def test_realm_isolation(self):
        s,l,a=self.build('global'); self.assertEqual(a,self.a)
        args=self.args([stack(5),hero()]); c=self.ledger.apply(self.a,**args)
        self.denied('ASSET_RECEIPT_NOT_FOUND',lambda:l.receipt(a,c['operation'],c['requestId']))
        g=l.apply(a,**args); self.assertNotEqual(c['transactionId'],g['transactionId']); self.assertNotEqual(c['changes'][1]['instanceId'],g['changes'][1]['instanceId'])
        with s.txn() as db:
            with self.assertRaises(ValueError): self.ledger.apply_in_txn(db,self.a,**self.args([stack(1)],'2'))

    def test_disabled_account_and_legacy_writer(self):
        with self.service.txn() as db: db.execute('UPDATE account SET status=2 WHERE account_id=?',(self.a,))
        self.denied('ACCOUNT_DISABLED',lambda:self.apply([stack(1)]))
        self.service.battle_repo=object()
        with self.assertRaises(ValueError): self.ledger.snapshot(self.a)

    def test_partial_schema_and_legacy_equipment(self):
        with self.service.txn() as db:
            db.execute('DROP TABLE rh_asset_line')
        with self.assertRaises(ValueError): self.ledger.install()
        with self.service.txn() as db:
            db.execute('CREATE TABLE dev113p_equipment (instance_id TEXT)'); db.execute("INSERT INTO dev113p_equipment VALUES ('old')")
        with self.assertRaises(ValueError): self.ledger.install()

    def test_no_mutation_endpoint(self):
        from server.src.online.realm_server import create_server
        import http.client, threading
        token=self.service.dev_login('dev','test-user')['accessToken']; server=create_server(self.service)
        t=threading.Thread(target=server.serve_forever,daemon=True); t.start()
        try:
            c=http.client.HTTPConnection('127.0.0.1',server.server_address[1],timeout=5)
            try:
                c.request('POST','/v1/assets/grant','{}',{'Content-Type':'application/json','Authorization':'Bearer '+token,'X-RH-Realm':'cn.local-test'})
                r=c.getresponse(); r.read(); self.assertEqual(r.status,404)
            finally: c.close()
        finally: server.shutdown(); server.server_close(); t.join(5)
        self.assertEqual(self.count('rh_asset_receipt'),0)

    def test_restart_and_same_realm_wrong_database(self):
        args=self.args([stack(4),equip()]); receipt=self.ledger.apply(self.a,**args)
        restored=RealmService(self.service.realm,self.service.cfg,CaptureSMS())
        restarted=AssetLedger(restored,self.catalog); restarted.install()
        self.assertEqual(restarted.apply(self.a,**args),receipt)
        cfg=realm_config(self.service.realm,self.root/'other-cn.db',auth_secret='a'*48,phone_secret='b'*48,encryption_secret='c'*48,test_auth=True)
        other=RealmService(self.service.realm,cfg,CaptureSMS()); other.setup(DDL_BASE,DDL_P1A,DDL_P1B)
        self.account(other,'test-user'); AssetLedger(other,self.catalog).install()
        with other.txn() as db:
            with self.assertRaises(ValueError): self.ledger.apply_in_txn(db,self.a,**self.args([stack(1)],'2'))

    def test_domain_commit_together_and_unapproved_templates(self):
        self.denied('ASSET_TEMPLATE_NOT_ALLOWED',lambda:self.apply([{'kind':'heroGrant','templateId':'visual-only'}]))
        self.denied('ASSET_TEMPLATE_NOT_ALLOWED',lambda:self.apply([equip()|{'quality':'rare'}]))
        with self.service.txn() as db:
            args=self.args([stack(8)])
            r=self.ledger.apply_in_txn(db,self.a,**args)
            db.execute('UPDATE player_progress SET active_node_id=? WHERE player_id=(SELECT player_id FROM player_profile WHERE account_id=?)',('next-node',self.a))
        self.assertEqual(self.service.player_state(self.a)['progress']['activeNodeId'],'next-node')
        self.assertEqual(self.ledger.receipt_for_source(self.a,args['source'],args['source_ref']),r)

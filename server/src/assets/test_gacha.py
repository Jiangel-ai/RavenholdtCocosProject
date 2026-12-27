import json
import sqlite3
import tempfile
from contextlib import closing
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from .gacha import GachaService, GachaPolicy, TEST_TICKET_ID, POLICY_FILE, TEST_POLICY_SHA256
from .growth import GrowthService
from .ledger import AssetLedger, Catalog
from ..economy.policy import local_test_catalog
from ..online.realm_boundary import Realm, RealmService, realm_config
from ..online.providers import CaptureSMS
from ..online.http_server import DDL_BASE, DDL_P1A, DDL_P1B, DDL_P2, DDL_P3_HERO
from ..online.service import ServiceError


def uid():
    import uuid
    return str(uuid.uuid4())


class GachaTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name);self.now=1795310000000
        self.realm=Realm('cn')
        self.cfg=realm_config(self.realm,self.root/'cn.sqlite3',auth_secret='a'*48,
            phone_secret='b'*48,encryption_secret='c'*48,test_auth=True)
        self.service=RealmService(self.realm,self.cfg,CaptureSMS(),clock=lambda:self.now)
        self.service.setup(DDL_BASE,DDL_P1A,DDL_P1B,p2_battle_ddl=DDL_P2,p3_hero_ddl=DDL_P3_HERO)
        base=local_test_catalog(environment='local-test')
        stacks=dict(base.stacks);stacks[TEST_TICKET_ID]='item'
        heroes={'lorn','kai','veil','elia'}
        self.catalog=Catalog('a06-gacha-test-catalog-v1',stacks,heroes,base.equipment)
        self.ledger=AssetLedger(self.service,self.catalog)
        self.growth=GrowthService(self.ledger)
        self.growth.install()
        self.rolls=[]
        self.gacha=GachaService(self.ledger,self.growth,
            release_binding={'rewardSha256':'a'*64,'jointManifestSha256':'b'*64},
            randbelow=self.randbelow)
        self.gacha.install()
        token=self.service.dev_login('dev','gacha-user')['accessToken']
        self.account=self.service.verify_access(token)
        self.service.bootstrap(self.account)

    def randbelow(self, upper):
        value=self.rolls.pop(0) if self.rolls else 0
        if value >= upper: raise ValueError('test roll outside range')
        return value

    def grant_tickets(self, quantity):
        snap=self.ledger.snapshot(self.account)
        return self.ledger.apply(self.account,operation='fixture.ticket',request_id=uid(),
            source='fixture.ticket',source_ref=uid(),reason='test.only',
            content_version=self.catalog.version,expected_revision=snap['stateRevision'],
            lines=[{'kind':'stack','templateId':TEST_TICKET_ID,'delta':quantity}])

    def draw(self, count=1, request_id=None, expected=None):
        snap=self.gacha.snapshot(self.account)
        return self.gacha.draw(self.account,request_id=request_id or uid(),
            expected_revision=expected or snap['stateRevision'],pool_id='test.standard',count=count)

    def denied(self, code, fn):
        with self.assertRaises(ServiceError) as err: fn()
        self.assertEqual(err.exception.code,code)

    def table_count(self, name):
        with self.service.read_db() as db:return db.execute('SELECT COUNT(*) FROM '+name).fetchone()[0]

    def test_install_is_idempotent_and_grants_nothing(self):
        before=self.gacha.snapshot(self.account)
        self.gacha.install();after=self.gacha.snapshot(self.account)
        self.assertEqual(before,after)
        self.assertEqual(before['currency']['quantity'],0)
        self.assertTrue(all(h['fragments']==0 and not h['owned'] for h in before['heroes']))
        self.assertEqual(self.table_count('rh_gacha_receipt'),0)
        self.assertEqual(self.table_count('rh_gacha_history'),0)

    def test_three_draws_unlock_permanent_hero_and_duplicate_becomes_fragments(self):
        self.grant_tickets(4)
        results=[self.draw() for _ in range(3)]
        self.assertEqual([r['draws'][0]['resultKind'] for r in results],
                         ['hero_fragment','hero_fragment','hero_unlocked'])
        self.assertEqual(results[-1]['draws'][0]['heroTemplateId'],'lorn')
        instance=results[-1]['draws'][0]['heroInstanceId']
        self.assertTrue(instance)
        self.assertEqual(results[-1]['stateRevision'],'5')
        snap=self.gacha.snapshot(self.account)
        lorn=next(h for h in snap['heroes'] if h['heroTemplateId']=='lorn')
        self.assertTrue(lorn['owned']);self.assertEqual(lorn['fragments'],0)
        self.assertEqual(len([h for h in self.growth.snapshot(self.account)['heroes'] if h['templateId']=='lorn']),1)
        duplicate=self.draw()
        self.assertEqual(duplicate['draws'][0]['resultKind'],'hero_fragment')
        snap=self.gacha.snapshot(self.account);lorn=next(h for h in snap['heroes'] if h['heroTemplateId']=='lorn')
        self.assertEqual(lorn['fragments'],10);self.assertTrue(lorn['owned'])
        self.assertEqual(snap['currency']['quantity'],0)

    def test_ten_draw_is_one_atomic_revision_and_can_unlock_multiple_heroes(self):
        self.grant_tickets(10)
        self.rolls=[0,0,0,2500,2500,2500,5000,5000,5000,7500]
        result=self.draw(10)
        self.assertEqual(result['currencyCost'],10)
        self.assertEqual(result['stateRevision'],'3')
        self.assertEqual(len(result['draws']),10)
        self.assertEqual({r['heroTemplateId'] for r in result['draws'] if r['heroUnlocked']},
                         {'lorn','kai','veil'})
        self.assertEqual(len(self.growth.snapshot(self.account)['heroes']),3)
        snap=self.gacha.snapshot(self.account)
        elia=next(h for h in snap['heroes'] if h['heroTemplateId']=='elia')
        self.assertEqual(elia['fragments'],10);self.assertFalse(elia['owned'])
        with self.service.read_db() as db:
            asset=db.execute("SELECT COUNT(*) FROM rh_asset_receipt WHERE operation='gacha.draw'").fetchone()[0]
            self.assertEqual(asset,1)
            self.assertEqual(db.execute('SELECT COUNT(*) FROM rh_gacha_history').fetchone()[0],10)

    def test_idempotency_receipt_retry_and_payload_conflict(self):
        self.grant_tickets(2)
        expected=self.gacha.snapshot(self.account)['stateRevision'];request=uid()
        first=self.gacha.draw(self.account,request_id=request,expected_revision=expected,pool_id='test.standard',count=1)
        self.assertEqual(self.gacha.draw(self.account,request_id=request,expected_revision=expected,pool_id='test.standard',count=1),first)
        self.assertEqual(self.gacha.receipt(self.account,request),first)
        self.denied('GACHA_IDEMPOTENCY_CONFLICT',lambda:self.gacha.draw(self.account,request_id=request,
            expected_revision=expected,pool_id='test.standard',count=10))
        self.assertEqual(self.ledger.snapshot(self.account)['items'][0]['quantity'],1)
        self.assertEqual(self.table_count('rh_gacha_receipt'),1)

    def test_stale_revision_and_insufficient_ticket_do_not_mutate(self):
        before=self.gacha.snapshot(self.account)
        self.denied('GACHA_INSUFFICIENT_TICKETS',lambda:self.draw())
        self.assertEqual(self.gacha.snapshot(self.account),before)
        self.grant_tickets(1)
        before=self.gacha.snapshot(self.account)
        self.denied('CONFLICT_VERSION',lambda:self.draw(expected='1'))
        self.assertEqual(self.gacha.snapshot(self.account),before)

    def test_invalid_pool_count_and_request_are_rejected(self):
        self.grant_tickets(10)
        expected=self.gacha.snapshot(self.account)['stateRevision']
        self.denied('GACHA_POOL_UNKNOWN',lambda:self.gacha.draw(self.account,request_id=uid(),expected_revision=expected,pool_id='client.pool',count=1))
        self.denied('GACHA_DRAW_COUNT_INVALID',lambda:self.gacha.draw(self.account,request_id=uid(),expected_revision=expected,pool_id='test.standard',count=2))
        self.denied('ASSET_INVALID_REQUEST_ID',lambda:self.gacha.draw(self.account,request_id='not-a-uuid',expected_revision=expected,pool_id='test.standard',count=1))
        self.assertEqual(self.table_count('rh_gacha_receipt'),0)

    def test_concurrent_same_request_commits_once(self):
        self.grant_tickets(1)
        expected=self.gacha.snapshot(self.account)['stateRevision'];request=uid()
        def call(_):return self.gacha.draw(self.account,request_id=request,expected_revision=expected,pool_id='test.standard',count=1)
        with ThreadPoolExecutor(max_workers=8) as pool:results=list(pool.map(call,range(8)))
        self.assertTrue(all(r==results[0] for r in results))
        self.assertEqual(self.table_count('rh_gacha_receipt'),1)
        self.assertEqual(self.table_count('rh_gacha_history'),1)
        self.assertEqual(self.gacha.snapshot(self.account)['currency']['quantity'],0)

    def test_active_battle_locks_new_draw(self):
        self.grant_tickets(1)
        snap=self.gacha.snapshot(self.account)
        with self.service.txn() as db:
            db.execute('''INSERT INTO battle_session(session_id,player_id,scenario_id,mode,content_sha256,engine_sha256,
                content_release_id,reward_spec_json,created_at,expires_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)''',
                (uid(),self.ledger._player(db,self.account)[0],'story.test','dev_test','a'*64,'b'*64,'test','{}',self.now,self.now+60000,self.now))
        self.denied('BATTLE_BUILD_LOCKED',lambda:self.draw(expected=snap['stateRevision']))
        self.assertEqual(self.gacha.snapshot(self.account)['currency']['quantity'],1)

    def test_backup_restore_preserves_fragments_history_and_receipt(self):
        self.grant_tickets(3)
        results=[self.draw() for _ in range(3)]
        before=self.gacha.snapshot(self.account)
        backup=self.root/'gacha-backup.sqlite3';restored=self.root/'restored.sqlite3'
        with self.service.read_db() as src, closing(sqlite3.connect(backup)) as dst:src.backup(dst)
        with closing(sqlite3.connect(backup)) as src, closing(sqlite3.connect(restored)) as dst:src.backup(dst)
        cfg=realm_config(self.realm,restored,auth_secret='a'*48,phone_secret='b'*48,encryption_secret='c'*48,test_auth=True)
        svc=RealmService(self.realm,cfg,CaptureSMS(),clock=lambda:self.now)
        svc.setup(DDL_BASE,DDL_P1A,DDL_P1B,p2_battle_ddl=DDL_P2,p3_hero_ddl=DDL_P3_HERO)
        ledger=AssetLedger(svc,self.catalog);growth=GrowthService(ledger);growth.install()
        gacha=GachaService(ledger,growth,release_binding={'rewardSha256':'a'*64,'jointManifestSha256':'b'*64})
        gacha.install()
        self.assertEqual(gacha.snapshot(self.account),before)
        self.assertEqual(gacha.receipt(self.account,results[-1]['requestId']),results[-1])

    def test_policy_file_is_pinned_and_schema_cannot_be_silently_replaced(self):
        altered=self.root/'altered-pool.json'
        altered.write_bytes(POLICY_FILE.read_bytes().replace(b'2500',b'2499',1))
        with self.assertRaisesRegex(ValueError,'GACHA_TEST_POLICY_HASH_MISMATCH'):
            GachaPolicy.load_test_only(altered)
        wrong=GachaService(self.ledger,self.growth,release_binding={'rewardSha256':'c'*64,'jointManifestSha256':'b'*64})
        with self.assertRaisesRegex(ValueError,'Gacha release binding mismatch'):
            wrong.install()

    def test_fault_after_asset_ledger_rolls_back_currency_hero_and_history(self):
        self.grant_tickets(10)
        self.rolls=[0]*10
        with self.service.txn() as db:
            db.execute("CREATE TRIGGER fail_gacha_history BEFORE INSERT ON rh_gacha_history BEGIN SELECT RAISE(ABORT,'test failure'); END")
        before=self.gacha.snapshot(self.account)
        with self.assertRaises(sqlite3.IntegrityError):self.draw(10)
        self.assertEqual(self.gacha.snapshot(self.account),before)
        self.assertEqual(self.table_count('rh_gacha_receipt'),0)
        self.assertEqual(self.table_count('rh_asset_receipt'),1)  # only trusted ticket fixture receipt
        with self.service.txn() as db:db.execute('DROP TRIGGER fail_gacha_history')

    def test_catalog_is_read_only_and_does_not_expose_rng_seed(self):
        catalog=self.gacha.catalog(self.account)
        self.assertTrue(catalog['pool']['previewOnly'])
        self.assertFalse(catalog['pool']['productionEnabled'])
        self.assertEqual(sum(e['rateBasisPoints'] for e in catalog['pool']['entries']),10000)
        self.assertNotIn('seed',json.dumps(catalog).lower())


if __name__=='__main__':unittest.main()

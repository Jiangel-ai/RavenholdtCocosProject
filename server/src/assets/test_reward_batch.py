"""A06-03: synthetic owned-hero fixtures, no nonempty policy in shipped listener."""
from concurrent.futures import ThreadPoolExecutor
import json
import sqlite3
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import uuid
from .growth import GrowthService
from .ledger import AssetLedger, Catalog
from .reward_batch import RewardBatch, TABLE
from server.src.battle.story_settlement_v1 import StorySettlementPreview, RELEASE, RECEIPT, XP_TABLE
from server.src.battle.runtime_v1 import ROOT
from server.src.economy.policy import local_test_catalog
from server.src.online.account_service import AccountService
from server.src.online.http_server import DDL_BASE, DDL_P1A, DDL_P1B
from server.src.online.providers import CaptureSMS
from server.src.online.realm_boundary import Realm, realm_config
from server.src.online.service import ServiceError

XP='rh.consumable.ember_soul_essence_large'; FR='rh.material.soulfeather.lorn'; SWORD='rh.equipment.sword_1h'
def uid(): return str(uuid.uuid4())
def stack(t,n): return {'kind':'stack','templateId':t,'delta':n}
def gear(t=SWORD): return {'kind':'equipmentGrant','templateId':t,'quality':'legendary'}

class BatchTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        base=local_test_catalog(environment='local-test')
        cls.catalog=Catalog('a06-fixture-catalog-v1',base.stacks,{'lorn','elia'},base.equipment)
        cls.commands=json.loads((ROOT/'tests/fixtures/dev132-campaign-commands.json').read_text())['story01']['commands']
    def setUp(self):
        t=tempfile.TemporaryDirectory(); self.addCleanup(t.cleanup); self.root=Path(t.name)
        self.s=self.service(self.root/'cn.db'); self.repo=StorySettlementPreview(self.s)
        self.l,self.g,self.b=self.ports(self.s); self.a=self.login(self.s,'alice')
        seed=self.l.apply(self.a,operation='fixture.seed',request_id=uid(),source='fixture.seed',source_ref=uid(),reason='test.only',content_version=self.catalog.version,expected_revision='1',lines=[{'kind':'heroGrant','templateId':h} for h in ('lorn','elia')])
        self.lorn,self.elia=[r['instanceId'] for r in seed['changes']]; self.e=None
    def service(self,path,region='cn',release=RELEASE):
        r=Realm(region);c=realm_config(r,path,auth_secret='a'*48,phone_secret='b'*48,encryption_secret='c'*48,test_auth=True);c.content_release=release
        s=AccountService(r,c,CaptureSMS());s.setup(DDL_BASE,DDL_P1A,DDL_P1B);return s
    def ports(self,s):
        l=AssetLedger(s,self.catalog);g=GrowthService(l);b=RewardBatch(g,fixture_policy_id='a06-fixture-mixed-v1');b.install();return l,g,b
    @staticmethod
    def login(s,name):
        a=s.verify_access(s.dev_login('dev',name)['accessToken']);s.bootstrap(a);return a
    def entry(self):
        self.e=self.repo.entry(self.a,{'requestId':uid(),'scenarioId':'story.0-1','expectedRevision':self.repo.progress(self.a)['stateRevision']});return self.e
    def args(self,**kw):
        if self.e is None:self.entry()
        return dict(session_id=self.e['sessionId'],expected_revision=self.e['stateRevision'],outcome='victory',asset_lines=[stack(XP,2),stack(FR,3),gear(),gear()],hero_xp=[{'heroId':self.lorn,'amount':250},{'heroId':self.elia,'amount':100}])|kw
    def apply(self,args,account=None):
        with self.s.txn() as db:return self.b.apply_victory_in_txn(db,account or self.a,**args)
    def settle_fixture(self,args):
        body={'sessionId':args['session_id'],'requestId':uid(),'expectedStep':0}
        def hook(db,p,row,state,plan,now):return self.b.apply_victory_in_txn(db,self.a,**args)
        with patch.object(self.repo,'_ticket_replay',return_value={'outcome':'victory'}),patch.object(self.repo,'_commit_settlement_revision',side_effect=hook):
            return self.repo.settle(self.a,body)['rewardBatch']
    def code(self,code,fn):
        with self.assertRaises(ServiceError) as e:fn()
        self.assertEqual(e.exception.code,code)
    def counts(self):
        with self.s.read_db() as db:return tuple(db.execute('SELECT COUNT(*) FROM '+t).fetchone()[0] for t in (TABLE,'rh_asset_receipt','rh_growth_receipt','rh_asset_line',RECEIPT,XP_TABLE,'player_story_clear','battle_settle_log'))
    def snapshot(self):return self.l.snapshot(self.a),self.g.snapshot(self.a),self.repo.progress(self.a),self.counts()
    def fixture_hook(self,db,p,row,state,plan,now):
        # Fixture-only first victory policy, not a participant mapping for real players.
        if not plan['firstClearCandidate']:
            return StorySettlementPreview._commit_settlement_revision(self.repo,db,p,row,state,plan,now)
        a=db.execute('SELECT account_id FROM player_profile WHERE player_id=?',(p,)).fetchone()[0]
        return self.b.apply_victory_in_txn(db,a,**self.args(session_id=row['session_id'],expected_revision=str(state['revision']),outcome=plan['outcome']))
    def settle_body(self,real=False):
        if self.e is None:self.entry()
        if real:
            for i,c in enumerate(self.commands):
                r=self.repo.action(self.a,{'requestId':uid(),'sessionId':self.e['sessionId'],'expectedStep':i,'command':c})
            self.assertEqual(r['battle']['outcome'],'victory')
        return {'sessionId':self.e['sessionId'],'requestId':uid(),'expectedStep':len(self.commands) if real else 0}
    def assert_mixed(self,r):
        self.assertEqual(r['stateRevision'],str(int(r['revisionBefore'])+1))
        self.assertEqual(r['assetReceipt']['stateRevision'],r['stateRevision'])
        self.assertTrue(all(x['stateRevision']==r['stateRevision'] for x in r['heroReceipts']))
        self.assertEqual(len(r['assetReceipt']['changes']),4)
        self.assertEqual(len({x['instanceId'] for x in r['assetReceipt']['changes'] if x['kind']=='equipmentGrant'}),2)
        after={x['change']['heroId']:x['change']['after'] for x in r['heroReceipts']}
        self.assertEqual((after[self.lorn]['level'],after[self.lorn]['experience']),(3,0))
        self.assertEqual((after[self.elia]['level'],after[self.elia]['experience']),(2,0))
        self.assertEqual({x['itemId']:x['quantity'] for x in self.l.snapshot(self.a)['items']},{XP:2,FR:3})
    def test_real_story_settlement_combines_everything(self):
        body=self.settle_body(real=True)
        with patch.object(self.repo,'_commit_settlement_revision',side_effect=self.fixture_hook):r=self.repo.settle(self.a,body)
        self.assert_mixed(r['rewardBatch']);self.assertEqual(r['stateRevision'],'3')
        self.assertEqual((r['accountProgress']['awarded'],r['accountProgress']['level']),(100,2))
        self.assertEqual(r['storyProgress']['activeNodeId'],'0-2');self.assertEqual(self.counts(),(1,2,2,6,1,1,1,1))
        self.assertEqual(r,self.repo.settle(self.a,body));self.assertEqual(r,StorySettlementPreview(self.service(self.root/'cn.db')).settle(self.a,body))
        self.code('BATTLE_NOT_ACTIVE',lambda:self.repo.settle(self.a,{**body,'requestId':uid()}))
    def test_default_listener_unchanged(self):
        b=self.settle_body()
        with patch.object(self.repo,'_ticket_replay',return_value={'outcome':'victory'}):r=self.repo.settle(self.a,b)
        self.assertNotIn('rewardBatch',r);self.assertEqual(r['assetRewardStatus'],'not_configured');self.assertEqual(r['heroXpStatus'],'not_configured')
        self.assertEqual(self.counts()[:3],(0,1,0));self.assertEqual(r['stateRevision'],'3')
    def test_defeat_draw_and_unfinished_no_batch(self):
        for outcome in ('defeat','draw'):
            self.e=None;b=self.settle_body()
            with patch.object(self.repo,'_ticket_replay',return_value={'outcome':outcome}),patch.object(self.repo,'_commit_settlement_revision',side_effect=self.fixture_hook):r=self.repo.settle(self.a,b)
            self.assertNotIn('rewardBatch',r);self.assertEqual(r['accountProgress']['awarded'],0);self.assertEqual(r['storyProgress']['activeNodeId'],'0-1')
        self.e=None;b=self.settle_body();self.code('BATTLE_NOT_FINISHED',lambda:self.repo.settle(self.a,b));self.assertEqual(self.counts()[:3],(0,1,0))
        self.code('INVALID_REQUEST',lambda:self.repo.settle(self.a,{**b,'assetLines':[gear()]}))
    def test_outer_rollback_includes_story_account_and_reward(self):
        b=self.settle_body();before=self.snapshot()
        with patch.object(self.repo,'_ticket_replay',return_value={'outcome':'victory'}),patch.object(self.repo,'_commit_settlement_revision',side_effect=self.fixture_hook),patch.object(self.repo,'_remember',side_effect=RuntimeError('fault after entire settlement')):
            with self.assertRaises(RuntimeError):self.repo.settle(self.a,b)
        self.assertEqual(before,self.snapshot());self.assertEqual(self.repo.active(self.a)['session']['sessionId'],b['sessionId'])
        with patch.object(self.repo,'_ticket_replay',return_value={'outcome':'victory'}),patch.object(self.repo,'_commit_settlement_revision',side_effect=self.fixture_hook):r=self.repo.settle(self.a,b)
        self.assert_mixed(r['rewardBatch'])
    def test_inner_savepoint_rollback_even_caught(self):
        args=self.args();before=self.snapshot();original=self.g._change;calls=[]
        def fail_second(*a):
            calls.append(1)
            if len(calls)==2:raise RuntimeError('second hero fault')
            return original(*a)
        with patch.object(self.g,'_change',side_effect=fail_second),self.s.txn() as db:
            with self.assertRaises(RuntimeError):self.b.apply_victory_in_txn(db,self.a,**args)
        self.assertEqual(len(calls),2);self.assertEqual(before,self.snapshot());self.assert_mixed(self.settle_fixture(args))
    def test_repeat_and_conflicting_payload(self):
        args=self.args();r=self.settle_fixture(args);self.assertEqual(r,self.apply(args));self.assertEqual(r,self.apply({**args,'hero_xp':list(reversed(args['hero_xp']))}))
        self.code('REWARD_BATCH_IDEMPOTENCY_CONFLICT',lambda:self.apply({**args,'asset_lines':[gear()]}));self.assertEqual(self.counts()[:3],(1,2,2))
    def test_parallel_same_session(self):
        args=self.args();body=self.settle_body()
        with patch.object(self.repo,'_ticket_replay',return_value={'outcome':'victory'}),patch.object(self.repo,'_commit_settlement_revision',side_effect=self.fixture_hook):
            with ThreadPoolExecutor(max_workers=8) as ex:rr=list(ex.map(lambda _:self.repo.settle(self.a,body),range(8)))
        self.assertTrue(all(r==rr[0] for r in rr));self.assert_mixed(rr[0]['rewardBatch']);self.assertEqual(self.counts(),(1,2,2,6,1,1,1,1))
    def test_assets_only(self):
        r=self.settle_fixture(self.args(hero_xp=[]));self.assertEqual(r['heroReceipts'],[]);self.assertEqual(r['stateRevision'],'3');self.assertEqual(self.counts()[:3],(1,2,0))
    def test_hero_xp_only(self):
        r=self.settle_fixture(self.args(asset_lines=[]));self.assertIsNone(r['assetReceipt']);self.assertEqual(len(r['heroReceipts']),2);self.assertEqual(r['stateRevision'],'3');self.assertEqual(self.counts()[:3],(1,1,2))
    def test_unregistered_or_negative_grants_rejected(self):
        args=self.args();before=self.snapshot()
        for line,code in [(stack(XP,-1),'ASSET_INVALID_QUANTITY'),(stack('gold',1),'REWARD_BATCH_TEMPLATE_NOT_ALLOWED'),(stack('dev.battle.token',1),'REWARD_BATCH_TEMPLATE_NOT_ALLOWED'),(gear('rh.equipment.heavy_armor'),'REWARD_BATCH_TEMPLATE_NOT_ALLOWED'),({'kind':'heroGrant','templateId':'lorn'},'REWARD_BATCH_GRANTS_ONLY')]:
            self.code(code,lambda:self.apply({**args,'asset_lines':[line]}))
        self.assertEqual(before,self.snapshot())
    def test_invalid_hero_and_version_and_nonvictory(self):
        args=self.args();before=self.snapshot()
        for overrides,code in [({'hero_xp':[{'heroId':self.lorn,'amount':True}]},'ASSET_INVALID_QUANTITY'),({'hero_xp':[{'heroId':self.lorn,'amount':0}]},'ASSET_INVALID_QUANTITY'),({'hero_xp':args['hero_xp']*2},'REWARD_BATCH_DUPLICATE_HERO'),({'hero_xp':[{'heroId':uid(),'amount':1}]},'HERO_NOT_OWNED'),({'expected_revision':'1'},'CONFLICT_VERSION'),({'outcome':'draw'},'REWARD_BATCH_VICTORY_REQUIRED'),({'hero_xp':[],'asset_lines':[]},'REWARD_BATCH_EMPTY')]:
            self.code(code,lambda:self.apply({**args,**overrides}))
        self.assertEqual(before,self.snapshot())
    def test_other_player_and_region(self):
        args=self.args();other=self.login(self.s,'bob');self.code('REWARD_BATCH_SESSION_NOT_OWNED',lambda:self.apply(args,other))
        gl=self.service(self.root/'global.db','global');StorySettlementPreview(gl);_,_,gb=self.ports(gl);ga=self.login(gl,'alice')
        with gl.txn() as db:self.code('REWARD_BATCH_SESSION_NOT_OWNED',lambda:gb.apply_victory_in_txn(db,ga,**args))
        with gl.txn() as db:
            with self.assertRaises(ValueError):self.b.apply_victory_in_txn(db,self.a,**args)
        self.assertEqual(self.counts()[:3],(0,1,0))
    def test_ordinary_growth_remains_locked(self):
        args=self.args()
        with self.s.txn() as db:self.code('BATTLE_BUILD_LOCKED',lambda:self.g.award_xp_in_txn(db,self.a,request_id=uid(),expected_revision=args['expected_revision'],hero_id=self.lorn,amount=1,source_ref='fixture:ordinary'))
        self.assert_mixed(self.settle_fixture(args))
    def test_legacy_asset_source_conflict(self):
        args=self.args();self.l.apply(self.a,operation='fixture.orphan',request_id=uid(),source='story.battle',source_ref=args['session_id'],reason='test.only',content_version=self.catalog.version,expected_revision=args['expected_revision'],lines=[stack(XP,1)])
        args['expected_revision']=self.l.snapshot(self.a)['stateRevision'];before=self.snapshot();self.code('REWARD_BATCH_SOURCE_ALREADY_SETTLED',lambda:self.apply(args));self.assertEqual(before,self.snapshot())
    def test_growth_source_conflict(self):
        args=self.args();sid=args['session_id']
        with self.s.txn() as db:
            p=self.l._player(db,self.a)[0];db.execute('INSERT INTO rh_growth_receipt VALUES(?,?,?,?,?,?,?,?)',(p,uid(),'growth.xp',sid+':'+self.elia,'fixture-orphan','{}',None,self.s.now()))
        before=self.snapshot();self.code('REWARD_BATCH_SOURCE_ALREADY_SETTLED',lambda:self.apply(args));self.assertEqual(before,self.snapshot())
    def test_expired_and_forfeited(self):
        args=self.args();self.repo.forfeit(self.a,{'requestId':uid(),'sessionId':args['session_id']});self.code('REWARD_BATCH_SESSION_NOT_ACTIVE',lambda:self.apply(args))
        self.e=None;args=self.args()
        with self.s.txn() as db:db.execute('UPDATE battle_session SET expires_at=0 WHERE session_id=?',(args['session_id'],))
        self.code('REWARD_BATCH_SESSION_NOT_ACTIVE',lambda:self.apply(args));self.assertEqual(self.counts()[:3],(0,1,0))
    def test_max_hero_xp(self):
        args=self.args()
        with self.s.txn() as db:
            p=self.l._player(db,self.a)[0];h=self.g._hero(db,p,self.lorn);self.g._write_hero(db,p,h,level=65,experience=0,star=1)
        r=self.settle_fixture({**args,'hero_xp':[{'heroId':self.lorn,'amount':100}],'asset_lines':[]});c=r['heroReceipts'][0]['change'];self.assertEqual((c['after']['level'],c['discardedXp']),(65,100))
    def test_unattached_batch_cannot_commit(self):
        args=self.args();before=self.snapshot()
        with self.assertRaises(sqlite3.IntegrityError):self.apply(args)
        self.assertEqual(before,self.snapshot());self.assertEqual(self.repo.active(self.a)['session']['sessionId'],args['session_id'])
        self.assert_mixed(self.settle_fixture(args))
    def test_first_clear_fixture_repeat_has_no_assets(self):
        b=self.settle_body()
        with patch.object(self.repo,'_ticket_replay',return_value={'outcome':'victory'}),patch.object(self.repo,'_commit_settlement_revision',side_effect=self.fixture_hook):
            first=self.repo.settle(self.a,b);self.assert_mixed(first['rewardBatch']);self.e=None
            repeat=self.repo.settle(self.a,self.settle_body())
        self.assertNotIn('rewardBatch',repeat);self.assertEqual(repeat['accountProgress']['awarded'],20);self.assertFalse(repeat['storyProgress']['firstClear'])
        self.assertEqual(self.counts(),(1,2,2,6,2,1,1,2));self.assertEqual(repeat['stateRevision'],'4')
    def test_locked_hero_rejects_whole_batch(self):
        args=self.args()
        with self.s.txn() as db:
            p=self.l._player(db,self.a)[0];h=self.g._hero(db,p,self.elia);self.g._write_hero(db,p,h,level=1,experience=0,star=1)
            db.execute('UPDATE player_hero_global SET fatigue_until_ms=? WHERE hero_instance_id=?',(self.s.now()+100000,self.elia))
        before=self.snapshot();self.code('HERO_BUILD_LOCKED',lambda:self.apply(args));self.assertEqual(before,self.snapshot())
    def test_xp_only_closes_legacy_asset_source(self):
        args=self.args(asset_lines=[]);self.settle_fixture(args);before=self.snapshot()
        self.code('ASSET_SOURCE_ALREADY_SETTLED',lambda:self.l.apply(self.a,operation='fixture.extra',request_id=uid(),source='story.battle',source_ref=args['session_id'],reason='test.only',content_version=self.catalog.version,expected_revision='3',lines=[stack(XP,1)]))
        self.assertEqual(before,self.snapshot())
    def test_assets_only_closes_legacy_hero_source(self):
        args=self.args(hero_xp=[]);self.settle_fixture(args);before=self.snapshot()
        with self.s.txn() as db:
            self.code('GROWTH_SOURCE_ALREADY_SETTLED',lambda:self.g.award_xp_in_txn(db,self.a,request_id=uid(),expected_revision='3',hero_id=self.lorn,amount=1,source_ref=args['session_id']+':'+self.lorn))
        self.assertEqual(before,self.snapshot())
    def test_wrong_database_and_policy(self):
        with self.assertRaises(ValueError):RewardBatch(self.g,fixture_policy_id='a08-preview-live')
        s=self.service(self.root/'bare.db',release='a01-local-test');l=AssetLedger(s,self.catalog);g=GrowthService(l);b=RewardBatch(g,fixture_policy_id='a06-fixture-v1')
        with self.assertRaises(ValueError):b.install()
        with s.read_db() as db:self.assertIsNone(db.execute("SELECT 1 FROM sqlite_master WHERE name='rh_asset_receipt'").fetchone())
    def test_recovery_preserves_batch_and_child_receipts(self):
        from server.src.db import recovery
        body=self.settle_body()
        with patch.object(self.repo,'_ticket_replay',return_value={'outcome':'victory'}),patch.object(self.repo,'_commit_settlement_revision',side_effect=self.fixture_hook):r=self.repo.settle(self.a,body)
        old=self.snapshot();secret='d'*48
        recovery.backup(Path(self.s.cfg.db_path),self.root/'backup',self.s.realm,self.s.cfg,secret)
        report=recovery.rehearse(self.root/'backup',self.root/'restored',self.s.realm,self.s.cfg,secret);self.assertFalse(report['activationAllowed'])
        s=self.service(self.root/'restored'/'candidate.sqlite3');repo=StorySettlementPreview(s);l,g,batch=self.ports(s)
        self.assertEqual(l.snapshot(self.a),old[0]);self.assertEqual(g.snapshot(self.a),old[1]);self.assertEqual(repo.progress(self.a),old[2]);self.assertEqual(repo.settle(self.a,body),r)
        with s.txn() as db:self.assertEqual(batch.apply_victory_in_txn(db,self.a,**self.args()),r['rewardBatch'])
if __name__=='__main__':unittest.main()

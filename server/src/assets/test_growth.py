"""Isolated temporary realm databases, no actual account or permanent reward."""
from concurrent.futures import ThreadPoolExecutor
import tempfile
import unittest
from pathlib import Path
import uuid
from unittest.mock import patch
from server.src.online.http_server import DDL_BASE, DDL_P1A, DDL_P1B
from server.src.online.realm_boundary import Realm, RealmService, realm_config
from server.src.online.providers import CaptureSMS
from server.src.online.service import ServiceError
from .ledger import AssetLedger, Catalog
from .growth import GrowthService

XP='rh.consumable.ember_soul_essence_large'; FR='rh.material.soulfeather.lorn'
SWORD='rh.equipment.sword_1h'; SHIELD='rh.equipment.round_shield'; BOW='rh.equipment.bow_2h'; ARMOR='rh.equipment.heavy_armor'

def uid(): return str(uuid.uuid4())
def stack(t,n): return {'kind':'stack','templateId':t,'delta':n}
def hero(t): return {'kind':'heroGrant','templateId':t}
def equip(t,q='legendary'): return {'kind':'equipmentGrant','templateId':t,'quality':q}

class GrowthTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.catalog=Catalog('growth-fixture', {XP:'item',FR:'item'}, {'lorn','kai','veil','elia'}, {t:{'legendary'} for t in (SWORD,SHIELD,BOW,ARMOR)})
    def setUp(self):
        tmp=tempfile.TemporaryDirectory();self.addCleanup(tmp.cleanup);self.root=Path(tmp.name)
        self.s,self.l,self.a=self.build('cn');self.g=GrowthService(self.l);self.g.install()
        receipt=self.grant([stack(XP,20),stack(FR,360),hero('lorn'),hero('kai'),hero('elia'),equip(SWORD),equip(SWORD),equip(SHIELD),equip(BOW),equip(ARMOR)])
        self.lorn,self.kai,self.elia,self.sword,self.sword2,self.shield,self.bow,self.armor=[r['instanceId'] for r in receipt['changes'][2:]]
    def build(self,region):
        realm=Realm(region);cfg=realm_config(realm,self.root/(region+'.db'),auth_secret='a'*48,phone_secret='b'*48,encryption_secret='c'*48,test_auth=True)
        s=RealmService(realm,cfg,CaptureSMS(),clock=lambda:1795310000000);s.setup(DDL_BASE,DDL_P1A,DDL_P1B)
        a=self.account(s,'test-user');l=AssetLedger(s,self.catalog);l.install();return s,l,a
    def account(self,s,name):
        a=s.verify_access(s.dev_login('dev',name)['accessToken']);s.bootstrap(a);return a
    def grant(self,lines): return self.l.apply(self.a,operation='fixture.grant',request_id=uid(),source='fixture',source_ref=uid(),reason='fixture',content_version=self.catalog.version,expected_revision=self.l.snapshot(self.a)['stateRevision'],lines=lines)
    def args(self,cmd,**kw): return dict(request_id=uid(),expected_revision=self.l.snapshot(self.a)['stateRevision'],command=cmd)|kw
    def run_cmd(self,typ,**kw): return self.g.apply(self.a,**self.args({'type':typ}|kw))
    def denied(self,code,fn):
        with self.assertRaises(ServiceError) as e:fn()
        self.assertEqual(e.exception.code,code)
    def h(self,i=None): return next(x for x in self.g.snapshot(self.a)['heroes'] if x['instanceId']==(i or self.lorn))
    def e(self,i=None): return next(x for x in self.g.snapshot(self.a)['equipment'] if x['instanceId']==(i or self.sword))
    def balance(self,t=XP):return next(x['quantity'] for x in self.l.snapshot(self.a)['items'] if x['itemId']==t)
    def count(self,t):
        with self.s.read_db() as db:return db.execute('SELECT count(*) FROM '+t).fetchone()[0]
    def cost_policy(self):
        # Synthetic fixture ONLY, not a game rule or approved enhancement material.
        self.g=GrowthService(self.l,enhancement_costs={(SWORD,'legendary',n):{XP:1} for n in range(16)})
    def seed_star(self,star):
        # Represents an already-owned migrated hero. Not a grant rule.
        with self.s.txn() as db:db.execute('INSERT INTO player_hero_global(hero_instance_id,player_id,star,updated_at) VALUES(?,?,?,?)',(self.lorn,self.a,star,1))
    def test_install_idempotent_no_grants(self):
        old=self.l.snapshot(self.a);self.g.install();self.assertEqual(old,self.l.snapshot(self.a));self.assertEqual(self.count('rh_growth_receipt'),0)
    def test_potion_level_and_receipt(self):
        r=self.run_cmd('useEssence',heroId=self.lorn,count=3);self.assertEqual((self.h()['level'],self.h()['experience']),(3,50));self.assertEqual(self.balance(),17);self.assertEqual(r['stateRevision'],'3');self.assertIsNotNone(r['costTransactionId']);self.assertEqual(self.count('rh_asset_receipt'),2)
        self.assertEqual(self.s.hero_roster(self.a)['heroes'][next(i for i,x in enumerate(self.s.hero_roster(self.a)['heroes']) if x['instanceId']==self.lorn)]['experience'],50)
    def test_insufficient_rollback_even_if_outer_catches(self):
        old=self.g.snapshot(self.a);args=self.args({'type':'useEssence','heroId':self.lorn,'count':21})
        with self.s.txn() as db:self.denied('ASSET_INSUFFICIENT',lambda:self.g.apply_in_txn(db,self.a,**args))
        self.assertEqual(old,self.g.snapshot(self.a));self.assertEqual(self.balance(),20);self.assertEqual(self.count('rh_growth_receipt'),0)
    def test_retry_and_changed_payload(self):
        args=self.args({'type':'useEssence','heroId':self.lorn,'count':1});r=self.g.apply(self.a,**args);self.run_cmd('useEssence',heroId=self.lorn,count=1)
        self.assertEqual(r,GrowthService(self.l).apply(self.a,**args));self.denied('GROWTH_IDEMPOTENCY_CONFLICT',lambda:self.g.apply(self.a,**(args|{'command':args['command']|{'count':2}})));self.assertEqual(self.balance(),18)
    def test_stale_revision(self):
        args=self.args({'type':'equip','equipmentId':self.sword,'heroId':self.lorn});self.run_cmd('useEssence',heroId=self.lorn,count=1);self.denied('CONFLICT_VERSION',lambda:self.g.apply(self.a,**args));self.assertIsNone(self.e()['equippedHeroId'])
    def test_star_only_configured_existing_lorn(self):
        self.denied('STAR_RULE_NOT_APPROVED',lambda:self.run_cmd('ascend',heroId=self.lorn));self.seed_star(3)
        self.denied('STAR_RULE_NOT_APPROVED',lambda:self.run_cmd('ascend',heroId=self.kai));
        for star,remaining in [(4,300),(5,180),(6,0)]:
            self.run_cmd('ascend',heroId=self.lorn);self.assertEqual(self.h()['star'],star);self.assertEqual(self.balance(FR),remaining)
        self.denied('HERO_STAR_MAX',lambda:self.run_cmd('ascend',heroId=self.lorn))
    def test_star_insufficient(self):
        self.seed_star(5);self.grant([stack(FR,-181)]);self.denied('ASSET_INSUFFICIENT',lambda:self.run_cmd('ascend',heroId=self.lorn));self.assertEqual(self.h()['star'],5)
    def test_equip_class_and_slot_replacement(self):
        self.run_cmd('equip',equipmentId=self.sword,heroId=self.lorn);self.run_cmd('equip',equipmentId=self.shield,heroId=self.lorn)
        r=self.run_cmd('equip',equipmentId=self.sword2,heroId=self.lorn);self.assertEqual(r['change']['automaticallyUnequipped'],[self.sword]);self.assertIsNone(self.e()['equippedHeroId']);self.assertEqual(self.e(self.shield)['equippedHeroId'],self.lorn)
        self.denied('EQUIPMENT_CLASS_MISMATCH',lambda:self.run_cmd('equip',equipmentId=self.bow,heroId=self.lorn));self.run_cmd('equip',equipmentId=self.bow,heroId=self.kai)
    def test_cross_hero_requires_unequip(self):
        self.run_cmd('equip',equipmentId=self.sword,heroId=self.lorn);self.denied('EQUIPMENT_WORN_BY_OTHER_HERO',lambda:self.run_cmd('equip',equipmentId=self.sword,heroId=self.elia));self.run_cmd('unequip',equipmentId=self.sword);self.run_cmd('equip',equipmentId=self.sword,heroId=self.elia);self.assertEqual(self.e()['equippedHeroId'],self.elia)
    def test_worn_equipment_cannot_be_consumed(self):
        self.run_cmd('equip',equipmentId=self.sword,heroId=self.lorn);line={'kind':'equipmentSpend','templateId':SWORD,'instanceId':self.sword};self.denied('GROWTH_EQUIPMENT_WORN',lambda:self.grant([line]));self.run_cmd('unequip',equipmentId=self.sword);self.grant([line]);self.denied('ASSET_INSTANCE_UNAVAILABLE',lambda:self.run_cmd('equip',equipmentId=self.sword,heroId=self.lorn))
    def test_enhance_default_and_unimplemented(self):
        self.denied('ENHANCEMENT_COST_NOT_APPROVED',lambda:self.run_cmd('enhance',equipmentId=self.sword));self.denied('EQUIPMENT_STATS_PENDING_APPROVAL',lambda:self.run_cmd('equip',equipmentId=self.armor,heroId=self.lorn));self.assertEqual(self.e()['enhancementLevel'],0)
    def test_enhancement_cap_stats_and_cost(self):
        self.cost_policy();self.run_cmd('equip',equipmentId=self.sword,heroId=self.lorn)
        for n in range(1,17):
            self.run_cmd('enhance',equipmentId=self.sword);self.assertEqual(self.e()['stats'],[0,5+n,0,0]);self.assertEqual(self.e()['enhancementLevel'],n)
        self.assertEqual(self.balance(),4);self.denied('EQUIPMENT_ENHANCEMENT_MAX',lambda:self.run_cmd('enhance',equipmentId=self.sword));self.assertEqual(next(e for e in self.l.snapshot(self.a)['equipment'] if e['instanceId']==self.sword)['enhancementLevel'],16)
    def test_enhance_insufficient_and_invalid_cost(self):
        self.cost_policy();self.grant([stack(XP,-20)]);self.denied('ASSET_INSUFFICIENT',lambda:self.run_cmd('enhance',equipmentId=self.sword));self.assertEqual(self.e()['enhancementLevel'],0)
        with self.assertRaises(ValueError):GrowthService(self.l,enhancement_costs={(SWORD,'legendary',0):{}})
        with self.assertRaises(ValueError):GrowthService(self.l,enhancement_costs={(SWORD,'legendary',0):{'gold':1}})
    def test_trusted_xp_and_source_dedup(self):
        def award(db,amount=107300,**kw):return self.g.award_xp_in_txn(db,self.a,**(dict(request_id=uid(),expected_revision=self.l.snapshot(self.a)['stateRevision'],hero_id=self.lorn,amount=amount,source_ref='battle-1:lorn')|kw))
        with self.s.txn() as db:r=award(db)
        self.assertEqual(self.h()['level'],65);self.assertEqual(self.h()['experience'],0);self.assertEqual(r['change']['discardedXp'],100)
        with self.s.txn() as db:self.denied('GROWTH_SOURCE_ALREADY_SETTLED',lambda:award(db))
        self.denied('HERO_LEVEL_MAX',lambda:self.run_cmd('useEssence',heroId=self.lorn,count=1));self.assertEqual(self.balance(),20)
    def test_outer_rollback_trusted_award(self):
        old=self.g.snapshot(self.a)
        with self.assertRaises(RuntimeError):
            with self.s.txn() as db:
                self.g.award_xp_in_txn(db,self.a,request_id=uid(),expected_revision='2',hero_id=self.lorn,amount=120,source_ref='battle-2:lorn');raise RuntimeError('settlement abort')
        self.assertEqual(old,self.g.snapshot(self.a));self.assertEqual(self.count('rh_growth_receipt'),0)
    def test_foreign_ownership_and_realm(self):
        b=self.account(self.s,'other');args=dict(request_id=uid(),expected_revision='1',command={'type':'equip','equipmentId':self.sword,'heroId':self.lorn});self.denied('ASSET_INSTANCE_UNAVAILABLE',lambda:self.g.apply(b,**args))
        s,l,a=self.build('global');g=GrowthService(l);g.install();self.denied('ASSET_INSTANCE_UNAVAILABLE',lambda:g.apply(a,**args))
        with s.txn() as db:
            with self.assertRaises(ValueError):self.g.apply_in_txn(db,self.a,**args)
    def test_active_battle_lock_and_receipt_retry(self):
        args=self.args({'type':'useEssence','heroId':self.lorn,'count':1});r=self.g.apply(self.a,**args)
        self.s.setup(DDL_BASE,DDL_P1A,DDL_P1B,p2_battle_ddl=Path('server/src/db/p2_battle_sqlite.sql'))
        with self.s.txn() as db:db.execute('INSERT INTO battle_session(session_id,player_id,scenario_id,mode,content_sha256,engine_sha256,content_release_id,reward_spec_json,created_at,expires_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',(uid(),self.a,'test','dev_test','a'*64,'b'*64,'test','{}',1,2,1))
        self.denied('BATTLE_BUILD_LOCKED',lambda:self.run_cmd('equip',equipmentId=self.sword,heroId=self.lorn));self.assertEqual(self.g.apply(self.a,**args),r)
    def test_in_expedition_lock(self):
        self.seed_star(3)
        with self.s.txn() as db:db.execute('UPDATE player_hero_global SET expedition_id=? WHERE hero_instance_id=?',('test-expedition',self.lorn))
        self.denied('HERO_BUILD_LOCKED',lambda:self.run_cmd('ascend',heroId=self.lorn));self.denied('HERO_BUILD_LOCKED',lambda:self.run_cmd('equip',equipmentId=self.sword,heroId=self.lorn))
    def test_client_cannot_supply_award_or_cost(self):
        for c in [{'type':'awardXp','heroId':self.lorn,'amount':1000},{'type':'enhance','equipmentId':self.sword,'cost':0},{'type':'equip','equipmentId':self.sword,'heroId':self.lorn,'stats':[0,100,0,0]}]:self.denied('GROWTH_INVALID_COMMAND',lambda:self.g.apply(self.a,**self.args(c)))
    def test_failure_after_cost_rolls_back_both_receipts(self):
        old=self.g.snapshot(self.a);old_assets=self.l.snapshot(self.a)
        original=self.l.apply_in_txn
        def fault(*args,**kwargs):
            original(*args,**kwargs);raise RuntimeError('injected after ledger write')
        with patch.object(self.l,'apply_in_txn',fault):
            with self.s.txn() as db:
                with self.assertRaises(RuntimeError):self.g.apply_in_txn(db,self.a,**self.args({'type':'useEssence','heroId':self.lorn,'count':1}))
        self.assertEqual(old,self.g.snapshot(self.a));self.assertEqual(old_assets,self.l.snapshot(self.a));self.assertEqual(self.count('rh_asset_receipt'),1);self.assertEqual(self.count('rh_growth_receipt'),0)
    def test_recovery_preserves_equipment_and_idempotency(self):
        from server.src.db import recovery
        self.cost_policy();self.run_cmd('equip',equipmentId=self.sword,heroId=self.lorn)
        args=self.args({'type':'enhance','equipmentId':self.sword});receipt=self.g.apply(self.a,**args)
        self.run_cmd('useEssence',heroId=self.lorn,count=3);old=self.g.snapshot(self.a);old_assets=self.l.snapshot(self.a)
        secret='d'*48
        recovery.backup(Path(self.s.cfg.db_path),self.root/'backup',self.s.realm,self.s.cfg,secret)
        result=recovery.rehearse(self.root/'backup',self.root/'restored',self.s.realm,self.s.cfg,secret)
        self.assertFalse(result['activationAllowed'])
        cfg=realm_config(self.s.realm,self.root/'restored'/'candidate.sqlite3',auth_secret='a'*48,phone_secret='b'*48,encryption_secret='c'*48,test_auth=True)
        s=RealmService(self.s.realm,cfg,CaptureSMS());s.setup(DDL_BASE,DDL_P1A,DDL_P1B);l=AssetLedger(s,self.catalog)
        g=GrowthService(l,enhancement_costs={(SWORD,'legendary',n):{XP:1} for n in range(16)});g.install()
        self.assertEqual(g.snapshot(self.a),old);self.assertEqual(l.snapshot(self.a),old_assets);self.assertEqual(g.apply(self.a,**args),receipt)
    def test_schema_guard_and_worn_trigger(self):
        import sqlite3
        self.run_cmd('equip',equipmentId=self.sword,heroId=self.lorn)
        with self.s.txn() as db:
            with self.assertRaises(sqlite3.IntegrityError):db.execute('UPDATE rh_owned_equipment SET consumed_at=1 WHERE instance_id=?',(self.sword,))
        with self.s.txn() as db:db.execute('DROP TRIGGER rh_growth_no_worn_consume')
        with self.assertRaisesRegex(ValueError,'Incomplete growth schema'):self.g.install()
    def test_parallel_same_request(self):
        args=self.args({'type':'useEssence','heroId':self.lorn,'count':1})
        with ThreadPoolExecutor(max_workers=8) as pool:results=list(pool.map(lambda _:self.g.apply(self.a,**args),range(12)))
        self.assertTrue(all(r==results[0] for r in results));self.assertEqual(self.balance(),19);self.assertEqual(self.count('rh_growth_receipt'),1)
    def test_parallel_distinct_same_revision(self):
        args=[self.args({'type':'useEssence','heroId':self.lorn,'count':1}) for _ in range(8)]
        def try_apply(a):
            try:self.g.apply(self.a,**a);return 'ok'
            except ServiceError as e:return e.code
        with ThreadPoolExecutor(max_workers=8) as pool:results=list(pool.map(try_apply,args))
        self.assertEqual(results.count('ok'),1);self.assertEqual(results.count('CONFLICT_VERSION'),7);self.assertEqual(self.balance(),19)

if __name__=='__main__':unittest.main()

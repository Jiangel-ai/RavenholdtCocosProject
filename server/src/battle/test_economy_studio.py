import copy
import json
import tempfile
import unittest
from pathlib import Path
from . import economy_studio as e
from .runtime_v1 import Runtime, canonical, sha
from .studio_release import Store
from . import test_studio_release as studio_tests

ITEM='rh.consumable.ember_soul_essence_large'
FRAG='rh.material.soulfeather.lorn'
SWORD='rh.equipment.sword_1h'
S='story.0-1'
def item(n=1,t=ITEM):return {'kind':'stack','templateId':t,'quantity':n}
def sword(n=1):return {'kind':'equipmentGrant','templateId':SWORD,'quality':'legendary','quantity':n}

class EconomyStudioTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):cls.ctx=e.context()
    def setUp(self):self.d=e.template(self.ctx);self.p=self.d['rules'][S]['first']
    def compile(self):return e.compile_draft(self.d,self.ctx)
    def test_empty_default(self):
        c=self.compile();self.assertFalse(c['productionEnabled']);self.assertFalse(c['mutationEnabled']);self.assertEqual(e.preview(c,S,'first','seed')['assetLines'],[])
    def test_determinism_and_copy(self):
        self.p['fixed']=[item(2)];a=self.compile();self.assertEqual(canonical(a),canonical(self.compile()));self.p['fixed'][0]['quantity']=3;self.assertNotEqual(a,self.compile())
    def test_fixed_rewards_merge_and_instances(self):
        self.p['fixed']=[item(2),item(3),sword(2)];r=e.preview(self.compile(),S,'first','seed');self.assertEqual(r['assetLines'],[{'kind':'equipmentGrant','templateId':SWORD,'quality':'legendary'}]*2+[{'kind':'stack','templateId':ITEM,'delta':5}])
    def test_pool_exact_budget_and_repeat(self):
        self.p['fixed']=[item(2)];self.p['pools']=[{'entries':[{'weight':3,'rewards':[item(4),sword()]},{'weight':1,'rewards':[]}]}];self.p['heroXpPerParticipant']=80;c=self.compile();r={(x['phase'],x['templateId']):x for x in e.budget(c) if x['scenarioId']==S};self.assertEqual((r['first',ITEM]['expected'],r['first',ITEM]['maximum']),('5',6));self.assertEqual(r['first',SWORD]['expected'],'3/4');self.assertNotIn(('repeat',ITEM),r);self.assertEqual(r['first','heroXp']['maximum'],80)
    def test_pool_determinism_and_no_grant_loss(self):
        self.p['pools']=[{'entries':[{'weight':1,'rewards':[sword()]},{'weight':1,'rewards':[]}]}];c=self.compile();self.assertEqual(e.preview(c,S,'first','x'),e.preview(c,S,'first','x'));self.assertEqual({len(e.preview(c,S,'first',str(i))['assetLines']) for i in range(30)},{0,1});
        for phase in ('defeat','draw','forfeit'):self.assertEqual(e.preview(c,S,phase,'x')['assetLines'],[])
    def test_unknown_item(self):
        for k in ('gold','premiumCurrency','stamina','unknown'):
            self.p['fixed']=[item(1,k)];self.assertRaises(ValueError,self.compile)
    def test_unknown_equipment_quality(self):
        for k,q in [('rh.equipment.heavy_armor','legendary'),(SWORD,'common'),('unknown','legendary')]:
            self.p['fixed']=[{'kind':'equipmentGrant','templateId':k,'quality':q,'quantity':1}];self.assertRaises(ValueError,self.compile)
    def test_invalid_values(self):
        for v in (0,-1,True,1.5,1000001):
            self.p['fixed']=[item(v)];self.assertRaises(ValueError,self.compile)
    def test_pool_validation(self):
        for es in ([],[{'weight':0,'rewards':[]}],[{'weight':True,'rewards':[]}],[{'weight':1000000,'rewards':[]},{'weight':1,'rewards':[]}]):
            self.p['pools']=[{'entries':es}];self.assertRaises(ValueError,self.compile)
    def test_worst_case_line_limit(self):
        self.p['fixed']=[sword(99)];self.p['pools']=[{'entries':[{'weight':1,'rewards':[sword(2)]},{'weight':999,'rewards':[]}]}];self.assertRaisesRegex(ValueError,'BATCH_LINE_LIMIT',self.compile)
    def test_unknown_scenario(self):
        self.d['rules']['story.1-1']=copy.deepcopy(self.d['rules'][S]);self.assertRaises(ValueError,self.compile)
    def test_frozen_fields_and_approval_rejected(self):
        for k in ('formation','skillReplacement','formSwitch','followup','pursuit','heroId'):
            self.p[k]=True;self.assertRaises(ValueError,self.compile);del self.p[k]
        self.d['productionEnabled']=True;self.assertRaises(ValueError,self.compile)
    def test_binding_and_audit_drift(self):
        orig=self.d['auditId'];self.d['auditId']='fake';self.assertRaises(ValueError,self.compile);self.d['auditId']=orig;self.d['binding']['contentSha256']='fake';self.assertRaises(ValueError,self.compile)
    def test_costs(self):
        c={'templateId':SWORD,'quality':'legendary','fromLevel':0,'materials':{FRAG:2}};self.d['enhancementCosts']=[c];self.assertEqual(self.compile()['draft']['enhancementCosts'],[c]);self.d['enhancementCosts'].append(c);self.assertRaises(ValueError,self.compile)
    def test_bad_costs(self):
        c={'templateId':SWORD,'quality':'legendary','fromLevel':0,'materials':{FRAG:2}}
        for change in ({'fromLevel':16},{'fromLevel':True},{'materials':{}},{'materials':{FRAG:0}},{'materials':{'gold':5}},{'quality':'common'}):
            self.d['enhancementCosts']=[{**c,**change}];self.assertRaises(ValueError,self.compile)
    def test_immutable_artifact_and_tamper(self):
        with tempfile.TemporaryDirectory() as t:
            c=self.compile();p=e.write_release(c,t);self.assertEqual(p,e.write_release(c,t));self.assertEqual(c,e.verify_file(p,self.ctx));p.write_bytes(p.read_bytes()+b' ');self.assertRaises(ValueError,e.verify_file,p,self.ctx);self.assertRaises(ValueError,e.write_release,c,t)
    def test_rehashed_forgery_not_valid(self):
        with tempfile.TemporaryDirectory() as t:
            c=self.compile();c['mutationEnabled']=True;p=e.write_release(c,t);self.assertRaises(ValueError,e.verify_file,p,self.ctx)
    def test_strict_json(self):
        for raw in (b'{"a":1,"a":2}',b'{"a":NaN}') :self.assertRaises(ValueError,e.strict_json,raw)
    def test_bound_studio_versions_and_rollback(self):
        fixture=studio_tests.ReleaseTests('test_stage_deterministic_and_not_active');fixture.setUp();self.addCleanup(fixture.doCleanups)
        a=fixture.cn.stage(fixture.fixture())['id'];b=fixture.cn.stage(fixture.second())['id'];g=fixture.gl.stage(fixture.fixture())['id']
        ca=e.context(fixture.cn,a);cb=e.context(fixture.cn,b);cg=e.context(fixture.gl,g)
        d=e.template(ca);d['rules'][S]['first']['fixed']=[item(2)];c=e.compile_draft(d,ca)
        with tempfile.TemporaryDirectory() as t:
            p=e.write_release(c,t);fixture.cn.activate(a,None,True);fixture.cn.activate(b,a,True);self.assertEqual(e.verify_file(p,e.context(fixture.cn,a)),c)
            self.assertRaises(ValueError,e.verify_file,p,cb);self.assertRaises(ValueError,e.verify_file,p,cg);fixture.cn.activate(a,b,True);self.assertEqual(e.verify_file(p,e.context(fixture.cn,a)),c)
            self.assertEqual(list((fixture.cn.root/'sessions').iterdir()),[]);self.assertEqual(fixture.cn.active(),a)

    def test_catalog_independent_of_validation_context(self):
        c=e.catalog(self.ctx);c['binding']['contentSha256']='fake';c['equipment'].clear();self.assertEqual(len(e.catalog(self.ctx)['equipment']),7);self.assertEqual(self.compile()['draft']['binding']['contentSha256'],Runtime().content_sha)
    def test_compiled_reward_and_cost_with_a06_fixture(self):
        from server.src.assets import test_reward_batch as b
        from server.src.assets.growth import GrowthService
        from unittest.mock import patch
        b.BatchTests.setUpClass();f=b.BatchTests('test_real_story_settlement_combines_everything');f.setUp();self.addCleanup(f.doCleanups)
        self.p['fixed']=[item(2),item(3,FRAG),sword(2)];self.p['heroXpPerParticipant']=250
        self.d['enhancementCosts']=[{'templateId':SWORD,'quality':'legendary','fromLevel':0,'materials':{FRAG:2}}]
        c=self.compile();p=e.preview(c,S,'first','fixture');costs={(x['templateId'],x['quality'],x['fromLevel']):x['materials'] for x in c['draft']['enhancementCosts']}
        self.assertIn((SWORD,'legendary',0),GrowthService(f.l,enhancement_costs=costs).costs)
        body=f.settle_body(real=True)
        def hook(db,player,row,state,plan,now):
            return f.b.apply_victory_in_txn(db,f.a,session_id=row['session_id'],expected_revision=str(state['revision']),outcome=plan['outcome'],asset_lines=p['assetLines'],hero_xp=[{'heroId':h,'amount':p['heroXpPerParticipant']} for h in (f.lorn,f.elia)])
        with patch.object(f.repo,'_commit_settlement_revision',side_effect=hook):r=f.repo.settle(f.a,body)
        self.assertEqual(r['stateRevision'],'3');self.assertEqual(len(r['rewardBatch']['assetReceipt']['changes']),4);self.assertEqual(len(r['rewardBatch']['heroReceipts']),2);self.assertEqual(r['storyProgress']['activeNodeId'],'0-2')
        self.assertEqual({x['itemId']:x['quantity'] for x in f.l.snapshot(f.a)['items']},{ITEM:2,FRAG:3})

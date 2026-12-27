import copy, json, tempfile, unittest
from pathlib import Path
from . import economy_review_studio as r, economy_studio as b
from .studio_release import strict_json
from ..economy.starter_review import grants
from ..economy.longitudinal import inputs
from ..fortress.story_fortress_v1 import validate_manifest

class ReviewStudioTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp=tempfile.TemporaryDirectory();cls.root=Path(cls.tmp.name);ctx=b.context()
        source=Path(__file__).parent/'architecture/economy-studio/example-draft.json'
        cls.reward=b.write_release(b.compile_draft(strict_json(source.read_bytes()),ctx),cls.root)
        cls.ctx=r.context(cls.reward,'cn');cls.cat=r.catalog(cls.ctx)
    @classmethod
    def tearDownClass(cls):cls.tmp.cleanup()
    def setUp(self):self.d=r.template(self.ctx)
    def compile(self):return r.compile_draft(self.d,self.ctx)
    def bad(self):
        with self.assertRaises(ValueError):self.compile()
    def task(self,id='newbie.test',pre=(),rewards=()):return {'id':id,'title':'测试任务','trigger':{'kind':'hallAtLeast','value':2},'prerequisites':list(pre),'rewards':list(rewards)}
    def proposal(self):return {'templateId':'rh.equipment.heavy_armor','baseStats':dict.fromkeys(r.STATS,5),'growthMask16':dict.fromkeys(r.STATS,32769),'note':'仅测试'}
    def item(self):return {'templateId':self.cat['items'][0]['id'],'description':'测试候选','proposedEffect':{'effect':'heroXp','amount':150}}
    def test_empty(self):
        c=self.compile();self.assertFalse(c['taskExecutionEnabled']);self.assertFalse(c['productionEnabled']);self.assertEqual(c['taskOrder'],[])
    def test_example_matches_lean(self):
        self.d=r.example(self.ctx);c=self.compile();self.assertEqual(c['draft']['jointManifest']['firstClearResources'],grants(inputs()[0],'lean'));self.assertEqual(c['taskTotals'],[]);self.assertEqual(len(c['taskOrder']),4)
    def test_template_no_alias(self):
        self.d['jointManifest']['region']='global';self.assertEqual(r.template(self.ctx)['jointManifest']['region'],'cn');self.bad()
    def test_audit_and_reward_binding(self):
        self.d['auditId']='wrong';self.bad();self.d=r.template(self.ctx);self.d['jointManifest']['rewardSha256']='0'*64;self.bad()
    def test_no_production_flag(self):self.d['productionEnabled']=True;self.bad()
    def test_no_unknown_fields(self):self.d['execute']=True;self.bad()
    def test_joint_flag_requires_boolean(self):self.d['jointManifest']['productionEnabled']=0;self.bad()
    def test_stage_bad_values(self):
        for val in [True,0,-1,1.5,1000001]:
            self.d['jointManifest']['firstClearResources']['story.0-1']={'gold':val};self.bad()
        self.d['jointManifest']['firstClearResources']['story.0-1']={'premiumCurrency':1};self.bad()
    def test_stage_existing_format(self):
        self.d=r.example(self.ctx);c=self.compile();j=c['draft']['jointManifest'];self.assertEqual(j,validate_manifest(j,'cn',self.ctx['joint']['rewardSha256']));self.assertEqual(c['jointManifestSha256'],b.sha(b.canonical(j)))
    def test_stats_bit_order(self):
        self.d['equipmentProposals']=[self.proposal()];p=self.compile()['equipmentProjection'];self.assertEqual([p[i]['atk'] for i in (0,1,15,16)],[5,6,6,7])
    def test_implemented_stats_read_only(self):
        p=self.proposal();p['templateId']='rh.equipment.sword_1h';self.d['equipmentProposals']=[p];self.bad()
    def test_bad_stats(self):
        p=self.proposal();self.d['equipmentProposals']=[p];p['growthMask16']['hp']=65536;self.bad();p['growthMask16']['hp']=0;p['baseStats']['hp']=-1;self.bad()
    def test_duplicate_proposals(self):self.d['equipmentProposals']=[self.proposal(),self.proposal()];self.bad()
    def test_item_effect_separate(self):
        self.d['itemProposals']=[self.item()];c=self.compile();self.assertEqual(c['draft']['itemProposals'][0]['proposedEffect']['amount'],150);self.assertEqual(self.ctx['itemEffects'][self.item()['templateId']]['amount'],100)
    def test_item_effect_invalid(self):
        i=self.item();self.d['itemProposals']=[i];i['proposedEffect']['effect']='grantGold';self.bad();i['proposedEffect']['effect']='heroXp';i['proposedEffect']['amount']=0;self.bad()
    def test_ascension_proposal_isolated(self):
        tid='rh.material.soulfeather.lorn';self.d['itemProposals']=[{'templateId':tid,'description':'候选','proposedEffect':{'effect':'lornAscension','costs':{'3':50,'4':110,'5':170}}}];self.assertEqual(self.compile()['draft']['itemProposals'][0]['proposedEffect']['costs']['3'],50);self.assertEqual(self.ctx['itemEffects'][tid]['costs']['3'],60);self.d['itemProposals'][0]['proposedEffect']['costs']['5']=False;self.bad()
    def test_review_is_not_live_reward(self):
        p=b.write_release(self.compile(),self.root);self.assertRaises(ValueError,b.verify_file,p,b.context())
    def test_task_topological_order(self):
        self.d['tasks']=[self.task('newbie.b',['newbie.a']),self.task('newbie.a')];self.assertEqual(self.compile()['taskOrder'],['newbie.a','newbie.b'])
    def test_cycle_and_missing(self):
        self.d['tasks']=[self.task('newbie.a',['newbie.b'])];self.bad();self.d['tasks'].append(self.task('newbie.b',['newbie.a']));self.bad()
    def test_duplicate_task(self):self.d['tasks']=[self.task(),self.task()];self.bad()
    def test_invalid_trigger(self):
        t=self.task();self.d['tasks']=[t];t['trigger']['value']=6;self.bad();t['trigger']={'kind':'dailyReset','value':1};self.bad()
    def test_task_reward_budget(self):
        row={'kind':'fortressResource','templateId':'gold','quantity':100};self.d['tasks']=[self.task('newbie.a',rewards=[row]),self.task('newbie.b',rewards=[row])];self.assertEqual(self.compile()['taskTotals'],[{'kind':'fortressResource','templateId':'gold','quality':'','maximum':200}])
    def test_combined_budget_flags_additive_rewards(self):
        self.d=r.example(self.ctx);row={'kind':'fortressResource','templateId':'gold','quantity':100};self.d['tasks'].append(self.task(rewards=[row]));c=self.compile();gold=next(x for x in c['combinedOneTimeBudget'] if x['templateId']=='gold');self.assertEqual((gold['stageResourceMax'],gold['taskMax'],gold['combinedUpper']),(1725,100,1825))
    def test_task_rewards_reject_unregistered(self):
        row={'kind':'equipmentGrant','templateId':'rh.equipment.heavy_armor','quality':'legendary','quantity':1};self.d['equipmentProposals']=[self.proposal()];self.d['tasks']=[self.task(rewards=[row])];self.bad();row['templateId']='rh.equipment.sword_1h';self.compile();row['quantity']=101;self.bad()
    def test_task_duplicate_reward(self):
        row={'kind':'stack','templateId':self.cat['items'][0]['id'],'quantity':2};self.d['tasks']=[self.task(rewards=[row,row])];self.bad()
    def test_task_expanded_batch_limit(self):
        rows=[{'kind':'equipmentGrant','templateId':'rh.equipment.sword_1h','quality':'legendary','quantity':100},{'kind':'fortressResource','templateId':'gold','quantity':1}];self.d['tasks']=[self.task(rewards=rows)];self.bad()
    def test_immutable_review_and_tamper(self):
        c=self.compile();p=b.write_release(c,self.root);self.assertEqual(r.verify_file(p,self.ctx),c);self.assertEqual(b.write_release(c,self.root),p);bad=self.root/'bad.json';bad.write_bytes(p.read_bytes());self.assertRaises(ValueError,r.verify_file,bad,self.ctx)
        c['taskExecutionEnabled']=True;bad=b.write_release(c,self.root);self.assertRaises(ValueError,r.verify_file,bad,self.ctx)
    def test_combined_stage_limit(self):
        ctx=b.context();d=b.template(ctx);d['rules']['story.0-1']['first']['fixed']=[{'kind':'equipmentGrant','templateId':'rh.equipment.sword_1h','quality':'legendary','quantity':100}];p=b.write_release(b.compile_draft(d,ctx),self.root);c=r.context(p,'cn');x=r.template(c);x['jointManifest']['firstClearResources']['story.0-1']={'gold':1};self.assertRaises(ValueError,r.compile_draft,x,c)

if __name__=='__main__':unittest.main()

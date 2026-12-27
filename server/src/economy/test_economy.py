import json
from pathlib import Path
import tempfile
import unittest
import uuid
from .audit import ROOT, SOURCES, F, build, write, MAX
from .policy import DATA, load_verified, load_policy, plan_story_preview, local_test_catalog, hero_xp_projection
from .simulate import simulate
from server.src.assets.ledger import AssetLedger
from server.src.online.realm_boundary import Realm, RealmService, realm_config
from server.src.online.http_server import DDL_BASE, DDL_P1A, DDL_P1B
from server.src.online.providers import CaptureSMS
from server.src.online.service import ServiceError

class EconomyTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.report=load_verified();cls.policy=load_policy()

    def fixture_root(self):
        td=tempfile.TemporaryDirectory();self.addCleanup(td.cleanup);root=Path(td.name)
        for name in SOURCES+('server/src/economy/data/inventory.json','server/src/economy/data/preview-policy.json'):
            p=root/name;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes((ROOT/name).read_bytes())
        return root

    def plan(self,**updates):
        p=self.policy
        return plan_story_preview(**(dict(realm='cn',environment='local-test',runtime_profile=p['runtimeProfile'],engine_sha256=p['engineSha256'],content_sha256=p['contentSha256'],scenario_id='story.0-1',session_id='a08e8200-1234-4234-8234-123456789abc',outcome='victory',already_cleared=False)|updates))

    def test_inventory_counts(self):
        r=self.report
        self.assertEqual((len(r['resources']),r['fortress']['buildings'],r['fortress']['techNodes'],len(r['hero']['templates']),len(r['equipment']['templates']),len(r['story']['sections'])),(13,16,41,4,7,42))
        self.assertEqual(len(r['flows']),1221)
        self.assertFalse(r['productionEnabled'])
        self.assertTrue(all(not x['productionGrantApproved'] for x in r['resources']))

    def test_deterministic_export(self):
        with tempfile.TemporaryDirectory() as td:
            out=Path(td);write(ROOT,out)
            for name in ('inventory.json','flows.csv','resources.csv'):
                self.assertEqual((out/name).read_bytes(),(DATA/name).read_bytes())

    def test_source_drift(self):
        root=self.fixture_root();p=root/F;p.write_bytes(p.read_bytes()+b'\n')
        with self.assertRaisesRegex(ValueError,'ECONOMY_SOURCE_DRIFT'):load_verified(root)

    def test_unknown_cost_resource(self):
        root=self.fixture_root();p=root/F;f=json.loads(p.read_text());f['buildings'][0]['levels'][1]['cost']['invented']=1;p.write_text(json.dumps(f))
        with self.assertRaisesRegex(ValueError,'fortress source invalid'):build(root)

    def test_policy_tamper(self):
        root=self.fixture_root();p=root/'server/src/economy/data/preview-policy.json';d=json.loads(p.read_text());d['productionEnabled']=True;p.write_text(json.dumps(d))
        with self.assertRaisesRegex(ValueError,'ECONOMY_POLICY_DRIFT'):load_policy(root)

    def test_no_grants_plan(self):
        first=self.plan();self.assertEqual(first['accountXpPreview'],100);self.assertEqual(first['assetLines'],[]);self.assertIsNone(first['heroXpPreview']);self.assertFalse(first['mutationEnabled']);self.assertTrue(first['requiresAtomicEligibilityCheck'])
        repeat=self.plan(already_cleared=True);self.assertEqual(repeat['accountXpPreview'],20);self.assertFalse(repeat['firstClearCandidate'])
        for outcome in ('defeat','draw'):
            p=self.plan(outcome=outcome);self.assertEqual(p['accountXpPreview'],0);self.assertFalse(p['firstClearCandidate'])
        self.assertEqual(self.plan(scenario_id='story.0-2')['accountXpPreview'],100)

    def test_stable_business_keys(self):
        a=self.plan();b=self.plan(session_id=str(uuid.uuid4()));self.assertEqual(a['firstClearKey'],b['firstClearKey']);self.assertNotEqual(a['settlementKey'],b['settlementKey']);self.assertEqual(a,self.plan())
        self.assertNotEqual(a['realm'],self.plan(realm='global')['realm'])

    def test_reject_invalid_preview(self):
        for v in ({'environment':'production'},{'realm':'other'},{'engine_sha256':'wrong'},{'content_sha256':'wrong'},{'runtime_profile':'wrong'},{'scenario_id':'story.1-1'},{'already_cleared':1},{'outcome':'fake'},{'session_id':'x'}):
            with self.subTest(v=v), self.assertRaises(ValueError):self.plan(**v)

    def test_catalog_excludes_unapproved_categories(self):
        c=local_test_catalog(environment='local-test');self.assertEqual(len(c.stacks),2);self.assertEqual(len(c.equipment),3);self.assertEqual(len(c.heroes),0)
        self.assertFalse({'gold','wood','premiumCurrency','staminaPotion','dev.battle.token'} & set(c.stacks));self.assertTrue(all(v=={'legendary'} for v in c.equipment.values()))
        with self.assertRaises(ValueError):local_test_catalog(environment='production')

    def test_actual_ledger_fixture(self):
        # This is an explicit synthetic grant, NOT a story reward or a live account.
        with tempfile.TemporaryDirectory() as td:
            realm=Realm('cn');cfg=realm_config(realm,Path(td)/'cn.db',auth_secret='a'*48,phone_secret='b'*48,encryption_secret='c'*48,test_auth=True)
            s=RealmService(realm,cfg,CaptureSMS(),clock=lambda:1795310000000);s.setup(DDL_BASE,DDL_P1A,DDL_P1B)
            a=s.verify_access(s.dev_login('dev','a08-test')['accessToken']);s.bootstrap(a)
            cat=local_test_catalog(environment='local-test');ledger=AssetLedger(s,cat);ledger.install();self.assertEqual(ledger.snapshot(a)['items'],[])
            args=dict(operation='test.economy',request_id=str(uuid.uuid4()),source='test.fixture',source_ref='a08-001',reason='test.only',content_version=cat.version,expected_revision='1',lines=[{'kind':'stack','templateId':self.report['hero']['essence']['id'],'delta':1}])
            result=ledger.apply(a,**args);self.assertEqual(ledger.apply(a,**args),result);self.assertEqual(ledger.snapshot(a)['items'][0]['quantity'],1)
            for template in ('gold','premiumCurrency','dev.battle.token'):
                with self.assertRaises(ServiceError):ledger.apply(a,**(args|{'request_id':str(uuid.uuid4()),'source_ref':template,'expected_revision':'2','lines':[{'kind':'stack','templateId':template,'delta':1}]}))
            self.assertEqual(ledger.snapshot(a)['stateRevision'],'2')

    def test_xp_curve(self):
        c=self.report['hero']['requiredPerLevel'];self.assertEqual(sum(c),107200)
        self.assertEqual(hero_xp_projection(1,0,100,c),{'level':2,'experience':0,'discardedXp':0})
        self.assertEqual(hero_xp_projection(1,0,sum(c)+12,c),{'level':65,'experience':0,'discardedXp':12})
        self.assertEqual(hero_xp_projection(65,0,3,c)['discardedXp'],3)
        for args in ((1,100,0,c),(True,0,1,c),(1,1,MAX,c),(65,1,1,c),(1,0,1,[0])):
            with self.assertRaises(ValueError):hero_xp_projection(*args)

    def test_simulation(self):
        result=simulate(self.report);self.assertEqual(result,json.loads((DATA/'simulation.json').read_text()))
        self.assertEqual([r['day'] for r in result['rows']],[1,7,14,30,90]);self.assertEqual(result['rows'][0]['heroXpGross'],360)
        for row in result['rows']:
            for r in row['resources'].values():self.assertEqual(r['gross'],r['stored']+r['overflow'])
        self.assertEqual(simulate(self.report,0,0)['rows'][-1]['hero']['level'],1)
        with self.assertRaises(ValueError):simulate(self.report,-1)

    def test_risk_flags(self):
        r=self.report;self.assertEqual(r['equipment']['historicalLegendaryCap'],18);self.assertEqual(r['equipment']['qualityCaps']['legendary'],16)
        self.assertEqual(len(r['risks']['hallOnlyCapExceedances']),85);self.assertTrue(r['risks']['refundBpWithinOriginalSpend'])
        self.assertEqual(set(r['risks']['unpricedChannels']),{'premiumCurrency','staminaPotion'})

if __name__=='__main__':unittest.main()

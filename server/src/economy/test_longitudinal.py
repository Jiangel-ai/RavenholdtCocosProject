import json
import tempfile
import unittest
from pathlib import Path
from . import longitudinal as m

class LongitudinalTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.content,cls.audit,cls.policy,cls.example=m.inputs()
        cls.result=m.run()
    def model(self,profile,seed):
        return next(r for r in self.result['fortress'] if r['profile']==profile and r['seed']==seed)
    def test_no_production_mutation(self):
        self.assertFalse(self.result['productionEnabled']);self.assertFalse(self.result['mutationEnabled'])
        self.assertTrue(self.result['assumptions']['separateDatabases'])
    def test_zero_stall(self):
        for p in m.PROFILES:
            r=self.model(p,'zero')['rows'][-1];self.assertEqual(r['hall'],1)
            self.assertEqual(r['resources']['gold']['balance'],0)
            self.assertEqual(r['resources']['material']['nextHallDeficit'],120)
    def test_first_upgrade_only_stall(self):
        for p in m.PROFILES:
            r=self.model(p,'hall2')['rows'][-1];self.assertEqual(r['hall'],2)
            self.assertEqual(r['resources']['gold']['nextHallDeficit'],375)
            self.assertEqual(r['resources']['soul']['nextHallDeficit'],75)
    def test_seed_sums_source_costs(self):
        self.assertEqual(m.seed_snapshot(self.content,'hall5')['resources'],{'wood':0,'stone':0,'material':685,'soul':340,'gold':1725})
    def test_conservation_all_checkpoints(self):
        for model in self.result['fortress']:
            for r in model['rows']:
                for v in r['resources'].values():
                    self.assertEqual(v['initial']+v['produced']-v['spent'],v['balance']);self.assertGreaterEqual(v['balance'],0)
    def test_offline_clamp_not_inventory_cap(self):
        light=self.model('light','zero')['rows'][-1]['resources']['wood'];active=self.model('active','zero')['rows'][-1]['resources']['wood']
        self.assertEqual(light['produced'],60*6*180);self.assertEqual(light['offlineLoss'],60*18*180)
        self.assertEqual(active['produced'],60*24*180);self.assertEqual(active['offlineLoss'],0)
        self.assertGreater(active['balance'],active['cap']);self.assertEqual(active['perClaimCapLoss'],0)
    def test_hall_and_tech_grow(self):
        a=self.model('active','hall5')['rows'][-1];self.assertEqual(a['hall'],30);self.assertGreater(a['techDone'],0)
        self.assertEqual(self.model('regular','hall5')['rows'][3]['hall'],15)
        self.assertEqual(self.model('regular_slot_sensitivity','hall5')['rows'][3]['hall'],16)
    def test_story_first_clear_only(self):
        for rs in self.result['story'].values():
            last=rs[-1];self.assertEqual(last['accountXp'],last['wins']*20+160)
            self.assertEqual(last['exampleAssetExpected']['rh.equipment.sword_1h:legendary'],'1/4')
            self.assertEqual(last['exampleHero']['level'],2);self.assertEqual(last['defaultHeroXp'],0)
            self.assertEqual(last['exampleHeroIfAllFixedEssenceUsedOnOne']['level'],3)
            self.assertFalse(last['exampleFirstEnhancementMaterialsAvailable'])
    def test_account_threshold(self):
        self.assertEqual(m.account_projection(100),(2,0));self.assertEqual(m.account_projection(299),(2,199));self.assertEqual(m.account_projection(300),(3,0))
    def test_risk_replay_and_refunds(self):
        r=self.result['risks'];self.assertTrue(r['fullRefundNoProfit']);self.assertTrue(r['partialRefundNoProfit']);self.assertFalse(any(r['sameTimestampRepeatDelta'].values()));self.assertEqual(r['hallOnlyCostExceedancesNotHardBlocks'],85)
    def test_tech_timing_sensitivity(self):
        p=self.result['risks']['techTimingProbe'];self.assertEqual(p['completionSeconds'],1800);self.assertGreater(p['difference']['wood'],0);self.assertGreater(p['difference']['stone'],0)
    def test_stamina_upper_bound(self):
        self.assertEqual([r['steadyDailyBattlesUpper'] for r in self.result['stamina']['light']],[30,40,50]);self.assertEqual(self.result['stamina']['active'][0]['steadyDailyBattlesUpper'],57)
    def test_invalid_scenario(self):
        for v in (0,25,True):
            with self.assertRaises(ValueError):m.fortress_model(self.content,'zero',v,(1,))
        with self.assertRaises(ValueError):m.fortress_model(self.content,'unknown',1,(1,))
        with self.assertRaises(ValueError):m.fortress_model(self.content,'zero',1,(7,1))
    def test_reproducible_exports(self):
        with tempfile.TemporaryDirectory() as t:
            a=Path(t)/'a';b=Path(t)/'b';m.export(self.result,a);m.export(m.run(),b)
            self.assertEqual({p.name:p.read_bytes() for p in a.iterdir()},{p.name:p.read_bytes() for p in b.iterdir()})
    def test_repository_day_one_parity(self):
        # Run the same policy through the real A07 persistence adapter, independent SQLite.
        from server.src.fortress.test_economy_bridge import FortressBridgeTest
        fixture=FortressBridgeTest();fixture.setUp()
        try:
            fixture.now=m.START;fixture.repo.provision_fixture(fixture.a,m.seed_snapshot(self.content,'hall5'))
            for visit in range(1,5):
                fixture.now=m.START+visit*m.DAY//4;fixture.call('collect')
                for bid in ['HL01']+[b['id'] for b in self.content['buildings'] if b.get('production')]+['RE01']:
                    if any(b['buildingId']==bid for b in fixture.state()['fortressSnapshot']['buildings']):fixture.call('upgrade',buildingId=bid)
                for n in self.content['tech']['nodes']:
                    if n.get('productionBonus') and n['id'] not in fixture.state()['fortressSnapshot']['tech']['done']:fixture.call('research',techId=n['id'])
            snap=fixture.state()['fortressSnapshot'];row=self.model('active','hall5')['rows'][0]
            self.assertEqual(snap['fortress']['level'],row['hall']);self.assertEqual(snap['resources'],{k:v['balance'] for k,v in row['resources'].items()});self.assertEqual({b['buildingId']:b['level'] for b in snap['buildings']},row['buildings']);self.assertEqual(len(snap['tech']['done']),row['techDone']);fixture.repo.reconcile(fixture.a)
        finally:fixture.doCleanups()

if __name__=='__main__':unittest.main()

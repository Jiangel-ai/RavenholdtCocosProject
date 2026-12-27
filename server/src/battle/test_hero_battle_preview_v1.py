import unittest
from . import test_hero_build_v1 as fixtures
from .hero_battle_preview_v1 import prepare_preview, replay_preview
from .runtime_v1 import Runtime, IllegalIntent
from ..assets.test_growth import uid, XP, SWORD

class PreviewTests(unittest.TestCase):
    def setUp(self):
        self.f=fixtures.HeroBuildTests(); self.addCleanup(self.f.doCleanups); self.f.setUp()
        self.r=Runtime(); self.g=self.f.f
        self.g.grant({'kind':'heroGrant','templateId':'elia'})
        self.ids=[h['instanceId'] for h in self.g.snap()['ownedHeroes']]
        self.g.do(self.g.body('team',mode='story',slots=self.ids))
    def prepare(self):
        f=self.g; rev=f.snap()['stateRevision']
        with f.s.txn() as db:return prepare_preview(f.r,db,f.a,expected_revision=rev,runtime=self.r)
    def hp(self,p):
        result=replay_preview(self.r,p,[])
        return {u['unitId']:u['hp'] for u in result['state']['battle']['units']}
    def test_runtime_and_action(self):
        p=self.prepare(); result=replay_preview(self.r,p,[])
        self.assertIn('blue-1',result['controllable'])
        for u in p['build']['units']:self.assertEqual(self.hp(p)[u['slotId']],u['stats']['hp'])
        cmd=[{'type':'endHero','unitId':'blue-1'}]
        a=replay_preview(self.r,p,cmd);self.assertEqual(a,replay_preview(self.r,p,cmd));self.assertNotEqual(a,result)
        with self.assertRaises(IllegalIntent):replay_preview(self.r,p,[{'type':'endHero','unitId':'foreign'}])
    def test_tamper(self):
        p=self.prepare();p['pack']['scenarios'][-1]['seed']=999
        with self.assertRaises(ValueError):replay_preview(self.r,p,[])
    def test_growth_and_equipment(self):
        f=self.g; before=self.prepare(); f.grant({'kind':'stack','templateId':XP,'delta':20},{'kind':'equipmentGrant','templateId':SWORD,'quality':'legendary'})
        iid=self.f.iid
        def apply(command):return f.growth.apply(f.a,request_id=uid(),expected_revision=f.snap()['stateRevision'],command=command)
        apply({'type':'useEssence','heroId':iid,'count':20})
        eq=f.snap()['equipment'][0];apply({'type':'equip','heroId':iid,'equipmentId':eq['instanceId']})
        after=self.prepare();u=next(u for u in after['build']['units'] if u['heroInstanceId']==iid);slot=u['slotId']
        self.assertGreater(u['level'],1);self.assertGreater(self.hp(after)[slot],self.hp(before)[slot]);self.assertEqual(self.hp(after)[slot],u['stats']['hp'])
        t=next(t for t in after['pack']['units'] if t['id']=='hero.preview.'+slot)
        self.assertEqual(t['weaponAttackBonus'],eq['stats'][1]);self.assertEqual(t['stats']['atk'],u['stats']['atk']);self.assertNotEqual(before['packSha256'],after['packSha256'])
        self.assertEqual(self.hp(before),self.hp(before))
    def test_one_hero_rejected(self):
        self.g.do(self.g.body('team',mode='story',slots=self.ids[:1]));self.g.denied('HERO_BATTLE_PREVIEW_REQUIRES_TWO',self.prepare)
    def test_story_unchanged_and_no_grant(self):
        before=self.g.snap();p=self.prepare();self.assertEqual(p['pack']['scenarios'][:-1],self.r.pack()['scenarios']);replay_preview(self.r,p,[]);self.assertEqual(before,self.g.snap())
    def test_authoritative_growth_cycle(self):
        from .hero_session_v1 import HeroSessions
        from ..assets.test_growth import FR
        f=self.g
        f.grant({'kind':'stack','templateId':XP,'delta':20},{'kind':'stack','templateId':FR,'delta':60},{'kind':'equipmentGrant','templateId':SWORD,'quality':'legendary'})
        iid=self.f.iid
        with f.s.txn() as db:
            p,_=f.l._player(db,f.a);h=f.growth._hero(db,p,iid)
            f.growth._write_hero(db,p,h,level=1,experience=0,star=3)
        def apply(command):return f.growth.apply(f.a,request_id=uid(),expected_revision=f.snap()['stateRevision'],command=command)
        before=self.prepare()
        apply({'type':'ascend','heroId':iid})
        apply({'type':'useEssence','heroId':iid,'count':3})
        eq=f.snap()['equipment'][0]
        apply({'type':'equip','heroId':iid,'equipmentId':eq['instanceId']})
        h=next(h for h in f.snap()['ownedHeroes'] if h['instanceId']==iid)
        sessions=HeroSessions(f.r,self.r)
        entry=sessions.entry(f.a,request_id='growth-cycle',expected_revision=f.snap()['stateRevision'],mode='pve')
        pack=sessions.content(f.a,entry['sessionId'])['pack']
        slot=next(u['slotId'] for u in before['build']['units'] if u['heroInstanceId']==iid)
        stats=next(u['stats'] for u in pack['units'] if u['id']=='hero.preview.'+slot)
        self.assertEqual([stats[k] for k in ('maxHp','atk','def','mdef')],h['previewStats'])
        self.assertEqual(h['star'],4);self.assertGreater(h['level'],1)
        f.denied('BATTLE_BUILD_LOCKED',lambda:apply({'type':'unequip','equipmentId':eq['instanceId']}))
        sessions.forfeit(f.a,entry['sessionId'])
        apply({'type':'unequip','equipmentId':eq['instanceId']})
        h2=next(h for h in f.snap()['ownedHeroes'] if h['instanceId']==iid)
        self.assertEqual(h2['previewStats'],h2['bareStats'])

    def test_pve_multi_deployment(self):
        from .hero_session_v1 import HeroSessions
        f=self.g
        f.grant({'kind':'heroGrant','templateId':'kai'},{'kind':'heroGrant','templateId':'veil'})
        ids=[h['instanceId'] for h in f.snap()['ownedHeroes']]
        self.assertEqual(len(ids),4)
        sessions=HeroSessions(f.r,self.r)
        for n in (2,3,4):
            f.do(f.body('team',mode='story',slots=ids[:n]))
            rev=f.snap()['stateRevision']; tiles=[{'x':2,'y':3},{'x':3,'y':4},{'x':2,'y':5},{'x':3,'y':5}][:n]
            f.denied('PVE_DEPLOYMENT_INVALID',lambda:sessions.entry(f.a,request_id='bad'+str(n),expected_revision=rev,mode='pve',deployment=[{'x':9,'y':2}]*n))
            e=sessions.entry(f.a,request_id='multi'+str(n),expected_revision=rev,mode='pve',deployment=tiles)
            pack=sessions.content(f.a,e['sessionId'])['pack']
            blue=[u for u in pack['scenarios'][-1]['units'] if u['teamId']=='blue']
            self.assertEqual([u['position'] for u in blue],tiles)
            self.assertEqual(len(blue),n)
            sessions.forfeit(f.a,e['sessionId'])

class StageConfigTests(unittest.TestCase):
    def test_registry(self):
        from .hero_battle_preview_v1 import validate_stages, STAGES
        validate_stages(STAGES)
        for bad in ({'pve.a':{'requires':'pve.missing','boss':False}},
                    {'pve.a':{'requires':'pve.b','boss':False},'pve.b':{'requires':'pve.a','boss':True}}):
            with self.assertRaises(ValueError):validate_stages(bad)

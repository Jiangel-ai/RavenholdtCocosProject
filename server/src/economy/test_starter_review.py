import copy,json,tempfile,unittest
from pathlib import Path
from . import starter_review as m
from ..fortress import test_story_fortress_v1 as joint
from ..fortress.story_fortress_v1 import validate_manifest
from ..battle import economy_studio as studio

class StarterReviewTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.content,*_=m.long.inputs();cls.report=m.run(cls.content)
    def test_exact_source_costs(self):
        self.assertEqual(m.grants(self.content,'lean'),{'story.0-1':{'material':120,'soul':60,'gold':300},'story.0-2':{'soul':75,'gold':1425}})
        self.assertEqual(m.grants(self.content,'full')['story.0-2'],{'material':565,'soul':280,'gold':1425})
    def test_control_stalls(self):
        for c in self.report['cases']:
            if c['policy'] in ('zero','first'):self.assertEqual(c['hall'],1 if c['policy']=='zero' else 2)
    def test_lean_and_full(self):
        for c in self.report['cases']:
            if c['policy'] in ('lean','full') and not c['optionalSpend']:
                self.assertEqual(c['hall'],5);self.assertGreater(c['produced']['gold'],0)
    def test_optional_spend_stalls(self):
        for c in self.report['cases']:
            if c['optionalSpend']:
                self.assertTrue(c['optionalSpendExecuted']);self.assertEqual(c['hall'],4);self.assertEqual(c['nextHallDeficit']['gold'],100)
    def test_delayed_second_clear(self):
        for c in self.report['cases']:
            if c['secondClearDay']==7:self.assertGreater(c['hall5Hour'],144)
    def test_conservation(self):
        for c in self.report['cases']:
            for r in m.RES:self.assertEqual(c['granted'][r]+c['produced'][r]-c['spent'][r],c['balance'][r])
    def test_manifest_contract_and_regions(self):
        for r in ('cn','global'):
            for p in m.POLICIES:
                obj=m.make_manifest(self.content,r,'a'*64,p);self.assertEqual(validate_manifest(obj,r,'a'*64),obj);self.assertFalse(obj['productionEnabled']);self.assertRaises(ValueError,validate_manifest,obj,'global' if r=='cn' else 'cn','a'*64)
    def test_timing_boundaries(self):
        c={x['case']:x for x in self.report['timing']}
        self.assertEqual(c['before']['current'],c['before']['earliest']['delta'])
        self.assertEqual(c['exact']['earliest']['delta']['wood'],30);self.assertEqual(c['exact']['current']['wood'],32)
        self.assertEqual(c['six_hours']['earliest']['delta']['wood'],386);self.assertEqual(c['six_hours']['current']['wood'],388)
        self.assertEqual(c['twelve_hours']['latest']['delta']['wood'],388);self.assertEqual(c['twelve_hours']['earliest']['delta']['wood'],386)
        self.assertEqual(c['cap_once']['earliest']['delta']['wood'],100);self.assertEqual(c['cap_once']['earliest']['capped']['wood'],286)
        self.assertFalse(any(c['zero']['earliest']['delta'].values()))
    def test_multiple_tech_and_advanced_projection(self):
        s=m.long.seed_snapshot(self.content,'zero');t=m.long.START;nodes=[n for n in self.content['tech']['nodes'] if any('wood' in b['resourceIds'] for b in n.get('productionBonus',[]))];self.assertGreaterEqual(len(nodes),2)
        for i,n in enumerate(nodes[:2]):s['buildQueue'].append({'queueId':i+1,'taskType':1,'status':0,'techId':n['id'],'startedAt':t,'completeAt':t+(i+1)*3600000})
        s['tech']['researching']=[{'techId':q['techId'],'completeAt':q['completeAt']} for q in s['buildQueue']]
        before=copy.deepcopy(s);now=t+3*3600000;v=m.piecewise(s,self.content,now);self.assertEqual(s,before)
        self.assertEqual(v,m.piecewise(m.long.rules.advance_queue(s,now),self.content,now))
        self.assertGreater(v['delta']['wood'],180);self.assertLess(v['delta']['wood'],m.long.rules.claim_production(s,self.content,now)['settleDelta']['wood'])
    def test_invalid_inputs(self):
        with self.assertRaises(ValueError):m.grants(self.content,'bad')
        with self.assertRaises(ValueError):m.simulate(self.content,'lean',0)
        with self.assertRaises(ValueError):m.piecewise(m.long.seed_snapshot(self.content,'zero'),self.content,m.long.START-1)
    def test_missing_history_and_cancelled(self):
        s=m.long.seed_snapshot(self.content,'zero');s['tech']['done']=['ef_01'];v=m.piecewise(s,self.content,m.long.START+3600000);self.assertEqual(v['missingHistoryAssumedActive'],['ef_01']);self.assertEqual(v['delta']['wood'],64)
        s['tech']['done']=[];s['buildQueue']=[{'taskType':1,'status':3,'techId':'ef_01','completeAt':m.long.START+1000,'startedAt':m.long.START}];self.assertEqual(m.piecewise(s,self.content,m.long.START+3600000)['delta']['wood'],60)
    def test_real_joint_two_battles_to_hall5(self):
        # Real A02 replay and real A07 SQLite repository, no synthetic outcome or extra funding.
        f=joint.JointTests();f.setUpClass();f.setUp();self.addCleanup(f.doCleanups)
        obj=m.make_manifest(self.content,'cn',f.file.stem,'lean');p,h=f.write_manifest(obj)
        f.cn=f.service(name='lean.db');f.repo=f.open(f.cn,p,h);f.cn.clock=lambda:m.long.START;f.token,f.a=joint.st.StoryTests.login(f,f.cn,'lean')
        f.commands=json.loads((joint.ROOT/'tests/fixtures/dev132-campaign-commands.json').read_text())
        def play(sid):
            e=f.entry(sid);commands=f.commands['story01' if sid.endswith('0-1') else 'story02']['commands']
            for i,cmd in enumerate(commands):v=f.repo.action(f.a,{'requestId':joint.req(),'sessionId':e['sessionId'],'expectedStep':i,'command':cmd})
            self.assertEqual(v['battle']['outcome'],'victory');b={'requestId':joint.req(),'sessionId':e['sessionId'],'expectedStep':len(commands)};v=f.repo.settle(f.a,b);self.assertEqual(v,f.repo.settle(f.a,b));return v
        def cmd(path,kind,**kwargs):
            b={'requestId':joint.req(),'expectedRevision':f.state()['stateRevision'],'expectedContentVersion':f.repo.fortress.content['version'],'cmd':{'kind':kind,**kwargs}}
            return f.repo.fortress.write(f.a,'/v1/fortress/'+path,b)
        r=play('story.0-1');self.assertEqual(r['fortressProgress']['resources']['gold'],300)
        self.assertEqual(cmd('upgrade','upgrade',buildingId='HL01')['code'],0)
        for visit in range(1,9):
            f.cn.clock=lambda v=visit:m.long.START+v*6*3600000
            self.assertEqual(cmd('collect','collect')['code'],0)
            if visit==1:
                r=play('story.0-2');self.assertEqual(r['fortressProgress']['resources']['gold'],1425)
            hall=f.state()['fortressSnapshot']['fortress']['level']
            if hall==5:
                f.cn.clock=lambda v=visit:m.long.START+(v+1)*6*3600000
                self.assertEqual(cmd('collect','collect')['code'],0);break
            cmd('upgrade','upgrade',buildingId='HL01')
        snap=f.state()['fortressSnapshot'];expected=m.simulate(self.content,'lean',4)
        self.assertEqual(snap['fortress']['level'],5);self.assertEqual(snap['resources'],expected['balance']);self.assertEqual(snap['resources']['gold'],720)
        self.assertEqual({r['resourceId']:r['balance'] for r in f.repo.fortress.reconcile(f.a)['resources']},snap['resources'])

if __name__=='__main__':unittest.main()

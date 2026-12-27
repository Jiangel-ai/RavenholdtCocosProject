import json, tempfile, unittest, sqlite3, threading, http.client, os, subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from . import gacha_r2 as g
from .ledger import AssetLedger,Catalog
from .growth import GrowthService
from ..economy.policy import local_test_catalog
from ..online.realm_boundary import Realm,RealmService,realm_config
from ..online.providers import CaptureSMS
from ..online.http_server import DDL_BASE,DDL_P1A,DDL_P1B,DDL_P2,DDL_P3_HERO
from ..online.service import ServiceError
from .test_gacha import uid
from ..fortress import test_story_fortress_v1 as joint
from .summon_rules.catalog import Member,LaunchCatalog,Period

class R2Tests(unittest.TestCase):
    def setUp(self):
        t=tempfile.TemporaryDirectory();self.addCleanup(t.cleanup);self.root=Path(t.name);self.now=1795310000000;self.realm=Realm('cn');self.cfg=realm_config(self.realm,self.root/'r2.db',auth_secret='a'*48,phone_secret='b'*48,encryption_secret='c'*48,test_auth=True);self.s=RealmService(self.realm,self.cfg,CaptureSMS(),clock=lambda:self.now);self.s.setup(DDL_BASE,DDL_P1A,DDL_P1B,p2_battle_ddl=DDL_P2,p3_hero_ddl=DDL_P3_HERO)
        b=local_test_catalog(environment='local-test');self.l=AssetLedger(self.s,Catalog('r2-test',g.catalog_stacks(b),set(g.RARITY),b.equipment));self.growth=GrowthService(self.l);self.rolls=[];self.r=g.GachaR2(self.l,self.growth,release_binding={'rewardSha256':'a'*64,'jointManifestSha256':'b'*64},randbelow=self.roll);self.r.install();self.a=self.account('alice')
    def account(self,name):
        a=self.s.verify_access(self.s.dev_login('dev',name)['accessToken']);self.s.bootstrap(a);return a
    def roll(self,n):return self.rolls.pop(0) if self.rolls else 0
    def snap(self):return self.r.snapshot(self.a)
    def grant(self,*lines):return self.l.apply(self.a,operation='fixture.grant',request_id=uid(),source='fixture.grant',source_ref=uid(),reason='test.only',content_version=self.l.catalog.version,expected_revision=self.snap()['stateRevision'],lines=lines)
    def tickets(self,n):self.grant({'kind':'stack','templateId':g.TEST_TICKET_ID,'delta':n})
    def body(self,typ,**c):return {'requestId':uid(),'expectedRevision':self.snap()['stateRevision'],'policySha256':g.POLICY_SHA,'command':{'type':typ,**c}}
    def pool(self,typ,pool='test.standard.r2',**kw):return self.body(typ,poolId=pool,poolVersion=g.BY_ID[pool].version,**kw)
    def do(self,b):return self.r.intent(self.a,b)
    def denied(self,code,fn):
        with self.assertRaises(ServiceError) as e:fn()
        self.assertEqual(e.exception.code,code)
    def test_direct_hero_and_duplicate_shared_ledger(self):
        self.tickets(2);b=self.pool('draw',count=1);r=self.do(b);self.assertEqual(r,self.do(b));self.assertEqual(r['draws'][0]['hero_id'],'lorn');self.assertFalse(r['draws'][0]['converted']);self.assertEqual(len(self.snap()['ownedHeroes']),1);r=self.do(self.pool('draw',count=1));self.assertEqual(r['draws'][0]['fragments'],60);self.assertEqual(next(x for x in self.l.snapshot(self.a)['items'] if x['itemId']==g.SHARDS['lorn'])['quantity'],60);self.assertEqual(self.snap()['tickets'],0)
        h=self.snap()['ownedHeroes'][0];self.assertEqual(h['bareStats'],h['previewStats']);self.assertFalse(h['battleReady'])
    def test_ten_s_and_single_independent(self):
        self.tickets(20);self.r.randbelow=lambda n: n-1;res=self.do(self.pool('draw',count=10));self.assertEqual(sum(x['rarity']=='S' for x in res['draws']),1);self.assertEqual(sum(x['ten_upgrade'] for x in res['draws']),1)
        for _ in range(10):self.assertEqual(self.do(self.pool('draw',count=1))['draws'][0]['rarity'],'R')
    def test_all_sr_exception_and_soft_pity(self):
        self.tickets(11);res=self.do(self.pool('draw',count=10));self.assertTrue(all(x['rarity']=='SR' for x in res['draws']));self.assertEqual(sum(x['fragments'] for x in res['draws']),540)
        with self.s.txn() as db:p,_=self.l._player(db,self.a);db.execute("UPDATE rh_gacha_r2_pool SET misses=40 WHERE player_id=?",(p,))
        self.rolls=[249,0];res=self.do(self.pool('draw',count=1));self.assertEqual(res['draws'][0]['rarity'],'SR');self.assertEqual(res['detail']['misses'],0)
    def test_up_period_and_replay(self):
        self.tickets(3);self.rolls=[0,9999,0];b=self.pool('draw','test.up.r2.1',count=1);r=self.do(b);self.assertEqual(r['draws'][0]['hero_id'],'elia');self.assertTrue(r['detail']['featuredNext']);r2=self.do(self.pool('draw','test.up.r2.1',count=1));self.assertEqual(r2['draws'][0]['hero_id'],'lorn');self.now=g.END;self.assertEqual(self.do(b),r);self.denied('GACHA_POOL_CLOSED_OR_CHANGED',lambda:self.do(self.pool('draw','test.up.r2.1',count=1)));self.assertEqual(next(x for x in self.snap()['pools'] if x['id']=='test.up.r2.2')['misses'],0)
    def test_wish_lock_after_success_not_failed(self):
        pool='test.wish.r2.1';self.do(self.pool('wish',pool,heroes=['lorn']));self.denied('GACHA_INSUFFICIENT_TICKETS',lambda:self.do(self.pool('draw',pool,count=1)));self.do(self.pool('wish',pool,heroes=['lorn','elia']));self.tickets(1);self.do(self.pool('draw',pool,count=1));self.denied('GACHA_WISH_INVALID_OR_LOCKED',lambda:self.do(self.pool('wish',pool,heroes=['elia'])))
    def test_newbie_claim_and_stale_draft(self):
        pool='test.newbie.r2';self.denied('GACHA_NEWBIE_NOT_ELIGIBLE',lambda:self.do(self.pool('newbiePreview',pool)))
        with self.s.txn() as db:p,_=self.l._player(db,self.a);db.execute('INSERT INTO player_story_clear(player_id,node_id,first_cleared_at) VALUES(?,?,?)',(p,'0-2',self.now))
        original=self.pool('newbiePreview',pool);a=self.do(original);self.assertEqual(a,self.do(original));b=self.do(self.pool('newbiePreview',pool));self.assertEqual(len(self.snap()['ownedHeroes']),0);self.denied('GACHA_NEWBIE_DRAFT_MISMATCH',lambda:self.do(self.pool('newbieConfirm',pool,draftId=a['detail']['draft']['draft_id'])));c=self.pool('newbieConfirm',pool,draftId=b['detail']['draft']['draft_id']);r=self.do(c);self.assertEqual(sum(x['rarity']=='SR' for x in r['draws']),1);self.assertTrue(any(x['rarity']=='S' for x in r['draws']));self.assertEqual(self.do(c),r);self.denied('GACHA_NEWBIE_ALREADY_CLAIMED',lambda:self.do(self.pool('newbiePreview',pool)))
    def test_unlock_and_ascend_uses_shared_inventory(self):
        self.grant({'kind':'stack','templateId':g.SHARDS['lorn'],'delta':120},{'kind':'stack','templateId':g.UNIVERSAL,'delta':20});self.do(self.body('unlock',heroTemplateId='lorn'));iid=self.snap()['ownedHeroes'][0]['instanceId'];self.denied('GACHA_HERO_ALREADY_OWNED',lambda:self.do(self.body('unlock',heroTemplateId='lorn')));self.denied('STAR_RULE_NOT_APPROVED',lambda:self.do(self.body('ascend',heroId=iid,universalCount=20)))
        with self.s.txn() as db:db.execute('UPDATE player_hero_global SET star=3 WHERE hero_instance_id=?',(iid,))
        self.do(self.body('ascend',heroId=iid,universalCount=20));s=self.snap();self.assertEqual(s['ownedHeroes'][0]['star'],4);self.assertEqual(s['universal'],0);self.assertEqual(next(x for x in s['heroes'] if x['id']=='lorn')['fragments'],20)
    def test_team_isolated_and_not_applied_to_battle(self):
        self.tickets(1);self.do(self.pool('draw',count=1));iid=self.snap()['ownedHeroes'][0]['instanceId'];self.do(self.body('team',mode='story',slots=[iid]));self.assertEqual(self.snap()['teams']['story'],[iid]);self.denied('GACHA_TEAM_INVALID',lambda:self.do(self.body('team',mode='story',slots=[iid,iid])));self.denied('HERO_NOT_OWNED',lambda:self.do(self.body('team',mode='expedition',slots=[uid()])));self.assertFalse(self.snap()['battleInheritanceEnabled'])
    def test_concurrent_and_rollback(self):
        self.tickets(2);b=self.pool('draw',count=1)
        with ThreadPoolExecutor(max_workers=4) as ex:rr=list(ex.map(lambda _:self.do(b),range(4)))
        self.assertTrue(all(r==rr[0] for r in rr));before=self.snap()
        with self.s.txn() as db:db.execute("CREATE TRIGGER r2_failure BEFORE INSERT ON rh_gacha_r2_receipt BEGIN SELECT RAISE(ABORT,'test');END")
        with self.assertRaises(sqlite3.IntegrityError):self.do(self.pool('draw',count=1))
        self.assertEqual(self.snap(),before)
    def test_request_conflict_and_cross_account(self):
        self.tickets(1);b=self.pool('draw',count=1);r=self.do(b);self.denied('GACHA_IDEMPOTENCY_CONFLICT',lambda:self.do({**b,'command':{**b['command'],'count':10}}));other=self.account('other');self.denied('GACHA_RECEIPT_NOT_FOUND',lambda:self.r.receipt(other,b['requestId']));self.assertEqual(self.r.snapshot(other)['tickets'],0)
    def test_equipment_projection_and_battle_lock(self):
        self.grant({'kind':'heroGrant','templateId':'lorn'},{'kind':'equipmentGrant','templateId':'rh.equipment.sword_1h','quality':'legendary'});s=self.snap();h=s['ownedHeroes'][0];eq=s['equipment'][0];self.growth.apply(self.a,request_id=uid(),expected_revision=s['stateRevision'],command={'type':'equip','heroId':h['instanceId'],'equipmentId':eq['instanceId']});h2=self.snap()['ownedHeroes'][0];self.assertEqual(h2['previewStats'],[a+b for a,b in zip(h2['bareStats'],eq['stats'])]);self.assertEqual(h2['equipmentIds'],[eq['instanceId']]);self.tickets(1)
        with self.s.txn() as db:
            p,_=self.l._player(db,self.a);db.execute("INSERT INTO battle_session(session_id,player_id,scenario_id,mode,content_sha256,engine_sha256,content_release_id,reward_spec_json,created_at,expires_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",(uid(),p,'story.test','dev_test','a'*64,'b'*64,'test','{}',self.now,self.now+60000,self.now))
        before=self.snap();self.denied('BATTLE_BUILD_LOCKED',lambda:self.do(self.pool('draw',count=1)));self.assertEqual(self.snap(),before)
    def test_launch_constraints(self):
        ms=tuple(Member(f'{r}.{i}',r,r=='SR' and i>=8) for r,n in [('R',5),('S',10),('SR',12)] for i in range(n));c=LaunchCatalog(ms);self.assertEqual(len(c.members),27);self.assertRaises(ValueError,c.validate_expansion,ms+(Member('R.extra','R'),));self.assertEqual(len(c.validate_expansion(ms+(Member('SR.extra','SR'),))),28);p=Period('test','standard',0,1,tuple(x.id for x in ms));self.assertRaises(ValueError,p.validate,ms)

class JointR2Tests(unittest.TestCase):
    def test_actual_joint_http_two_battles(self):
        # Reuse original verified candidate compiler and manifest, not a second inventory.
        f=joint.JointTests();f.setUpClass();f.root=Path(tempfile.mkdtemp());import shutil;self.addCleanup(shutil.rmtree,f.root);d=joint.studio.template(f.ctx);f.file=joint.studio.write_release(joint.studio.compile_draft(d,f.ctx),f.root/'releases');f.mp,f.ms=f.write_manifest(joint.manifest('cn',f.file.stem,fund_first_upgrade=True));s=f.service();repo=joint.JointStoryFortressPreview(s,reward_file=f.file,expected_sha=f.file.stem,manifest_file=f.mp,manifest_sha=f.ms,gacha_r2=True);token,a=joint.st.StoryTests.login(f,s,'r2-alice');server=joint.create_server(s,battle_preview=repo,browser_origin='http://localhost:7456');t=threading.Thread(target=server.serve_forever,daemon=True);t.start();self.addCleanup(lambda:(server.shutdown(),server.server_close(),t.join(5)))
        pre='/v1/preview/gacha-r2';prefix=joint.PREFIX
        def call(path,body=None,status=200):
            c=http.client.HTTPConnection('127.0.0.1',server.server_address[1],timeout=30)
            try:
                c.request('GET' if body is None else 'POST',path,None if body is None else json.dumps(body),{'Content-Type':'application/json','X-RH-Realm':s.realm.id,'Authorization':'Bearer '+token,'Origin':'http://localhost:7456'});r=c.getresponse();d=json.loads(r.read());self.assertEqual(r.status,status,d);return d['data']
            finally:c.close()
        snap=lambda:call(pre+'/snapshot')
        def send(typ,**kw):return call(pre+'/intent',{'requestId':uid(),'expectedRevision':snap()['stateRevision'],'policySha256':g.POLICY_SHA,'command':{'type':typ,**kw}})
        self.assertFalse(snap()['newbie']['eligible']);self.assertEqual(snap()['tickets'],0)
        repo.ledger.apply(a,operation='fixture.ticket',request_id=uid(),source='fixture.ticket',source_ref=uid(),reason='test.only',content_version=repo.ledger.catalog.version,expected_revision=snap()['stateRevision'],lines=[{'kind':'stack','templateId':g.TEST_TICKET_ID,'delta':10}]);r=send('draw',poolId='test.standard.r2',poolVersion=g.BY_ID['test.standard.r2'].version,count=10);self.assertEqual(len(r['draws']),10);self.assertTrue(any(x['rarity']=='S' for x in r['draws']) or all(x['rarity']=='SR' for x in r['draws']));self.assertEqual(snap()['tickets'],0)
        traces=json.loads((joint.ROOT/'tests/fixtures/dev132-campaign-commands.json').read_text())
        for sid,key in [('story.0-1','story01'),('story.0-2','story02')]:
            e=call(prefix+'/entry',{'requestId':uid(),'scenarioId':sid,'expectedRevision':snap()['stateRevision']});cmds=traces[key]['commands']
            for i,c in enumerate(cmds):out=call(prefix+'/action',{'requestId':uid(),'sessionId':e['sessionId'],'expectedStep':i,'command':c})
            self.assertEqual(out['battle']['outcome'],'victory');call(prefix+'/settle',{'requestId':uid(),'sessionId':e['sessionId'],'expectedStep':len(cmds)})
        self.assertTrue(snap()['newbie']['eligible']);pool='test.newbie.r2';v=g.BY_ID[pool].version;draft=send('newbiePreview',poolId=pool,poolVersion=v)['detail']['draft'];r=send('newbieConfirm',poolId=pool,poolVersion=v,draftId=draft['draft_id']);self.assertTrue(snap()['newbie']['claimed']);self.assertEqual(r,call(pre+'/receipt',{'requestId':r['requestId']}));self.assertEqual(snap()['tickets'],0)
        repo.fortress.reconcile(a)
        with self.assertRaises(ValueError):joint.JointStoryFortressPreview(f.service(),reward_file=f.file,expected_sha=f.file.stem,manifest_file=f.mp,manifest_sha=f.ms)
        repo2=joint.JointStoryFortressPreview(f.service(),reward_file=f.file,expected_sha=f.file.stem,manifest_file=f.mp,manifest_sha=f.ms,gacha_r2=True);self.assertEqual(repo2.gacha.receipt(a,r['requestId']),r)
        if os.environ.get('R2_CLIENT_BUILD'):
            ui_token,ui_a=joint.st.StoryTests.login(f,s,'r2-ui');repo.ledger.apply(ui_a,operation='fixture.ticket',request_id=uid(),source='fixture.ticket',source_ref=uid(),reason='test.only',content_version=repo.ledger.catalog.version,expected_revision='1',lines=[{'kind':'stack','templateId':g.TEST_TICKET_ID,'delta':10}]);q=subprocess.run(['node',str(joint.ROOT/'tests/run-gacha-r2-client.js'),os.environ['R2_CLIENT_BUILD']],input=json.dumps({'origin':'http://127.0.0.1:'+str(server.server_address[1])}),text=True,capture_output=True,timeout=45,cwd=joint.ROOT);print(q.stdout,end='');self.assertEqual(q.returncode,0,q.stderr);self.assertIn('R2_CLIENT_VIEW_OK',q.stdout)
        print('R2_JOINT_HTTP_OK 22 real battle commands + newbie confirm + receipt restart')

"""G1 local signed-source vertical slice, real HTTP and archived engine, no production approval."""
import http.client, json, sys, threading, unittest, uuid
from pathlib import Path
from contextlib import closing
ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT))
from server.src.online import managed_release as m
from server.src.online import test_managed_release as managed_test
from server.src.online.test_managed_release import env_for
from server.src.online.account_service import AccountService
from server.src.online.providers import DisabledSMS
from server.src.online.http_server import DDL_BASE, DDL_P1A, DDL_P1B
from server.src.battle.story_settlement_v1 import RELEASE, PREFIX as STORY
from server.src.fortress.story_fortress_v1 import JointStoryFortressPreview
from server.src.fortress.starter_tasks import PREFIX as TASK
from server.src.assets.growth_preview import PREFIX as GROWTH
from server.src.economy.longitudinal import START
from server.src.online.service import ServiceError

def req():return str(uuid.uuid4())

class G1Http(unittest.TestCase):
    def test_signed_candidate_two_battles_to_hall5(self):
        fixture=managed_test.ManagedTests();fixture.setUp();self.addCleanup(fixture.doCleanups)
        p,rid,_=fixture.signed(mode='starter',root=ROOT)
        secrets=m.credentials(p,rid,env_for('test','cn'))
        _,dbpath=m.workspace(fixture.base,p,rid,create=True)
        realm,cfg=m.config(p,rid,dbpath,secrets);cfg.content_release=RELEASE
        now=[START];token=[None];server=[None];thread=[None]
        def open_service():
            s=AccountService(realm,cfg,DisabledSMS());s.setup(DDL_BASE,DDL_P1A,DDL_P1B);s.clock=lambda:now[0]
            r=JointStoryFortressPreview(s,reward_file=ROOT/m.CANDIDATES['reward'][0],expected_sha=m.REWARD,manifest_file=ROOT/m.CANDIDATES['joint'][0],manifest_sha=m.JOINT,starter_review_file=ROOT/m.CANDIDATES['review'][0],starter_review_sha=m.REVIEW)
            return s,r
        def start(s,r):
            server[0]=m.monitored_server(s,0,battle_preview=r,browser_origin='http://localhost:7456');thread[0]=threading.Thread(target=server[0].serve_forever,daemon=True);thread[0].start()
        def stop():
            if server[0]:server[0].shutdown();server[0].server_close();thread[0].join(5);server[0]=None
        self.addCleanup(stop)
        def call(path,body=None,status=200,scope=True):
            h={'X-RH-Realm':realm.id,'Content-Type':'application/json','Origin':'http://localhost:7456'}
            if scope:h['X-RH-Deployment']=m.scope_name(p,rid)
            if token[0]:h['Authorization']='Bearer '+token[0]
            with closing(http.client.HTTPConnection('127.0.0.1',server[0].server_address[1],timeout=20)) as c:
                c.request('GET' if body is None else 'POST',path,None if body is None else json.dumps(body),h);res=c.getresponse();data=json.loads(res.read());self.assertIn(res.status,status if isinstance(status,tuple) else (status,),data)
                return data['data'] if res.status==200 else data
        def login():token[0]=call('/v1/dev/test-login',{'provider':'dev','subject':'g1-fixture'})['accessToken']
        def advance():now[0]+=6*3600000;login()
        def revision():return call(STORY+'/progress')['stateRevision']
        def claim(tid):
            b={'requestId':req(),'expectedRevision':revision(),'taskId':tid,'reviewSha256':m.REVIEW};a=call(TASK+'/claim',b);self.assertEqual(a,call(TASK+'/claim',b));return a
        def cmd(kind,path,status=200,**kw):
            b={'requestId':req(),'expectedRevision':revision(),'expectedContentVersion':r.fortress.content['version'],'cmd':{'kind':kind,**kw}};a=call('/v1/fortress/'+path,b,status);return a,b
        traces=json.loads((ROOT/'tests/fixtures/dev132-campaign-commands.json').read_text())
        def play(sid):
            e=call(STORY+'/entry',{'requestId':req(),'scenarioId':sid,'expectedRevision':revision()});self.assertNotIn('rewardSeed',json.dumps(e))
            cs=traces['story01' if sid.endswith('0-1') else 'story02']['commands'];last=None
            for i,c in enumerate(cs):
                b={'requestId':req(),'sessionId':e['sessionId'],'expectedStep':i,'command':c};last=call(STORY+'/action',b)
                if i==0:self.assertEqual(last,call(STORY+'/action',b))
            self.assertEqual(last['battle']['outcome'],'victory');b={'requestId':req(),'sessionId':e['sessionId'],'expectedStep':len(cs)};a=call(STORY+'/settle',b);self.assertEqual(a,call(STORY+'/settle',b));return a,b
        s,r=open_service();start(s,r);login();call('/v1/player/bootstrap',{});aid=s.verify_access(token[0]);call(STORY+'/progress',status=403,scope=False)
        # Only hero and equipment fixtures; no story progress or fortress resources seeded.
        l=r.ledger;seed=l.apply(aid,operation='fixture.seed',request_id=req(),source='fixture.seed',source_ref=req(),reason='test.only',content_version=l.catalog.version,expected_revision=revision(),lines=[{'kind':'heroGrant','templateId':'lorn'},{'kind':'heroGrant','templateId':'elia'},{'kind':'equipmentGrant','templateId':'rh.equipment.sword_1h','quality':'legendary'}]);hero,elia,eq=[x['instanceId'] for x in seed['changes']]
        a,b1=play('story.0-1');self.assertTrue(a['fortressProgress']['newlyUnlocked']);self.assertEqual(a['fortressProgress']['resources']['gold'],300);claim('newbie.first_clear')
        g=call(GROWTH+'/snapshot');self.assertEqual({x['level'] for x in g['heroes']},{2})
        b={'requestId':req(),'expectedRevision':revision(),'command':{'type':'useEssence','heroId':hero,'count':1}};gr=call(GROWTH+'/intent',b);self.assertEqual(gr,call(GROWTH+'/intent',b))
        call(GROWTH+'/intent',{'requestId':req(),'expectedRevision':revision(),'command':{'type':'equip','heroId':hero,'equipmentId':eq}})
        self.assertEqual(next(x for x in call(GROWTH+'/snapshot')['equipment'] if x['instanceId']==eq)['equippedHeroId'],hero)
        u,ub=cmd('upgrade','upgrade',buildingId='HL01');replay=call('/v1/fortress/upgrade',ub);self.assertTrue(replay['replayed']);self.assertEqual(u['payload'],replay['payload']);self.assertEqual(u['stateRevision'],replay['stateRevision']);advance();cmd('collect','collect');claim('newbie.hall_two')
        second,b2=play('story.0-2');self.assertEqual(second['storyProgress']['activeNodeId'],'1-1');claim('newbie.second_clear')
        producer=next(b for b in r.fortress.content['buildings'] if b['name']=='锻铁炉');before=revision();blocked,_=cmd('upgrade','upgrade',status=409,buildingId=producer['id']);self.assertEqual(blocked['msg'],'STARTER_RESERVE_PROTECTED');self.assertEqual(revision(),before)
        for _ in range(8):
            if call('/v1/fortress/snapshot')['snapshot']['fortress']['level']==5:break
            # Insufficient resources may require another legitimate collection, as in starter scenario.
            b={'requestId':req(),'expectedRevision':revision(),'expectedContentVersion':r.fortress.content['version'],'cmd':{'kind':'upgrade','buildingId':'HL01'}}
            a=call('/v1/fortress/upgrade',b,status=(200,409));self.assertIn(a['code'],(0,2003))
            advance();cmd('collect','collect')
        self.assertEqual(call('/v1/fortress/snapshot')['snapshot']['fortress']['level'],5);claim('newbie.hall_five');advance();cmd('collect','collect')
        snap=call('/v1/fortress/snapshot');self.assertEqual(snap['snapshot']['resources']['gold'],720);self.assertEqual(call(TASK+'/snapshot')['reserve'],{'material':0,'soul':0,'gold':0});r.fortress.reconcile(aid)
        progress=call(STORY+'/progress');self.assertEqual(progress['activeNodeId'],'1-1');self.assertFalse(progress['nextContentReady']);rev=revision()
        # Stop the HTTP listener, reopen the exact bound database, recover original receipts.
        stop();s,r=open_service();start(s,r);login();self.assertEqual(second,call(STORY+'/settle',b2));self.assertEqual(rev,revision());r.fortress.reconcile(aid)
        stop();m.backup_or_restore(p,rid,fixture.base,'backup','g1',env=env_for('test','cn'));m.backup_or_restore(p,rid,fixture.base,'rehearse','g1','g1',env_for('test','cn'))
        folder,_=m.workspace(fixture.base,p,rid);_,rcfg=m.config(p,rid,folder/'restore-g1/candidate.sqlite3',secrets);rcfg.content_release=RELEASE;restored=AccountService(realm,rcfg,DisabledSMS())
        with self.assertRaises(ServiceError):restored.verify_access(token[0])
        with restored.read_db() as d:
            self.assertEqual(d.execute('SELECT COUNT(*) FROM rh_story_candidate_receipt').fetchone()[0],2);self.assertEqual(d.execute('SELECT COUNT(*) FROM rh_starter_task_claim').fetchone()[0],4)
        print('G1_HTTP_OK two_real_battles=2 commands=22 tasks=4 hall=5 gold=720 restart=ok recovery=ok')
if __name__=='__main__':unittest.main()

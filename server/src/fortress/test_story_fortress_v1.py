import http.client,json,tempfile,threading,unittest
from pathlib import Path
from unittest.mock import patch
from concurrent.futures import ThreadPoolExecutor
from .story_fortress_v1 import JointStoryFortressPreview,manifest,validate_manifest,UNLOCK,MARKER
from .economy_bridge import FortressEconomyRepository
from ..battle import economy_studio as studio,test_story_settlement_v1 as st
from ..battle.story_settlement_v1 import PREFIX,StorySettlementPreview
from ..battle.story_reward_release_v1 import StoryRewardReleasePreview
from ..battle.runtime_v1 import ROOT
from ..online.realm_server import create_server
from ..online.service import ServiceError
req=st.req
ITEM='rh.consumable.ember_soul_essence_large'
class JointTests(unittest.TestCase):
    service=st.StoryTests.service
    code=st.StoryTests.code
    @classmethod
    def setUpClass(cls):cls.ctx=studio.context()
    def setUp(self):
        t=tempfile.TemporaryDirectory();self.addCleanup(t.cleanup);self.root=Path(t.name)
        d=studio.template(self.ctx);d['rules']['story.0-1']['first']['fixed']=[{'kind':'stack','templateId':ITEM,'quantity':2}];d['rules']['story.0-1']['first']['heroXpPerParticipant']=100
        self.file=studio.write_release(studio.compile_draft(d,self.ctx),self.root/'releases')
        self.m=manifest('cn',self.file.stem,fund_first_upgrade=True);self.m['firstClearResources']['story.0-2']={'gold':25};self.mp,self.ms=self.write_manifest(self.m)
        self.cn=self.service();self.repo=self.open(self.cn);self.token,self.a=st.StoryTests.login(self,self.cn,'alice')
    def write_manifest(self,obj):
        raw=studio.canonical(obj);h=studio.sha(raw);p=self.root/(h+'.json');p.write_bytes(raw);return p,h
    def open(self,s,mp=None,ms=None):return JointStoryFortressPreview(s,reward_file=self.file,expected_sha=self.file.stem,manifest_file=mp or self.mp,manifest_sha=ms or self.ms)
    def entry(self,sid='story.0-1'):
        return self.repo.entry(self.a,{'requestId':req(),'scenarioId':sid,'expectedRevision':self.repo.progress(self.a)['stateRevision']})
    def settle(self,e,outcome='victory',body=None):
        with patch.object(self.repo,'_ticket_replay',return_value={'outcome':outcome}):return self.repo.settle(self.a,body or {'requestId':req(),'sessionId':e['sessionId'],'expectedStep':0})
    def state(self):return self.repo.fortress.player_state(self.a)
    def upgrade(self):return {'requestId':req(),'expectedRevision':self.state()['stateRevision'],'expectedContentVersion':self.repo.fortress.content['version'],'cmd':{'kind':'upgrade','buildingId':'HL01'}}
    def test_real_http_unlock_upgrade_restart(self):
        # Seed one owned hero through trusted fixture; no automatic ownership grant.
        l=self.repo.ledger;l.apply(self.a,operation='fixture.seed',request_id=req(),source='fixture.seed',source_ref=req(),reason='test.only',content_version=l.catalog.version,expected_revision='1',lines=[{'kind':'heroGrant','templateId':'lorn'}])
        h=create_server(self.cn,battle_preview=self.repo,browser_origin='http://localhost:7456');t=threading.Thread(target=h.serve_forever,daemon=True);t.start()
        def call(path,body=None,status=200):
            c=http.client.HTTPConnection('127.0.0.1',h.server_address[1],timeout=30)
            try:
                c.request('GET' if body is None else 'POST',path,None if body is None else json.dumps(body),{'Content-Type':'application/json','X-RH-Realm':self.cn.realm.id,'Authorization':'Bearer '+self.token,'Origin':'http://localhost:7456'});r=c.getresponse();data=json.loads(r.read());self.assertEqual(r.status,status,data);return data['data']
            finally:c.close()
        try:
            call('/v1/fortress/snapshot',status=403);e=call(PREFIX+'/entry',{'requestId':req(),'scenarioId':'story.0-1','expectedRevision':'2'})
            self.assertEqual(e['jointManifestSha256'],self.ms)
            commands=json.loads((ROOT/'tests/fixtures/dev132-campaign-commands.json').read_text())['story01']['commands']
            for i,cmd in enumerate(commands):r=call(PREFIX+'/action',{'requestId':req(),'sessionId':e['sessionId'],'expectedStep':i,'command':cmd})
            self.assertEqual(r['battle']['outcome'],'victory');body={'requestId':req(),'sessionId':e['sessionId'],'expectedStep':len(commands)}
            r=call(PREFIX+'/settle',body);self.assertEqual(r,call(PREFIX+'/settle',body));self.assertEqual(r['stateRevision'],'3');self.assertTrue(r['fortressProgress']['newlyUnlocked']);self.assertEqual(r['fortressProgress']['resources']['gold'],300);self.assertEqual(len(r['rewardBatch']['heroReceipts']),1)
            self.assertEqual(call('/v1/fortress/snapshot')['snapshot']['resources']['material'],120)
            self.assertEqual(call('/v1/player/state')['progress']['activeNodeId'],'0-2')
            u=self.upgrade();ack=call('/v1/fortress/upgrade',u);self.assertEqual(ack['stateRevision'],'4');self.assertEqual(ack['snapshot']['resources']['gold'],0);self.assertEqual(len(ack['snapshot']['buildQueue']),1)
            self.assertEqual(call('/v1/fortress/upgrade',u)['stateRevision'],'4')
            self.assertEqual(call('/v1/preview/story-growth-v1/snapshot')['heroes'][0]['level'],2)
            # Simulate trusted server clock advancing to construction completion, not client time.
            clock=self.cn.clock;complete=ack['payload']['queueItem']['completeAt'];self.cn.clock=lambda:max(complete,clock())
            try:
                self.token=self.cn.dev_login('dev','alice')['accessToken']
                q=ack['payload']['queueItem'];v=call('/v1/fortress/upgrade/claim',{'requestId':req(),'expectedRevision':'4','expectedContentVersion':self.repo.fortress.content['version'],'cmd':{'kind':'claim','queueId':q['queueId']}})
                self.assertEqual(v['snapshot']['fortress']['level'],2);self.assertEqual(v['stateRevision'],'5')
            finally:self.cn.clock=clock
            # Restore the clock to at least persisted time for subsequent operations.
            self.cn.clock=lambda:max(complete,clock())
            e2=call(PREFIX+'/entry',{'requestId':req(),'scenarioId':'story.0-2','expectedRevision':'5'})
            cmds=json.loads((ROOT/'tests/fixtures/dev132-campaign-commands.json').read_text())['story02']['commands']
            for i,cmd in enumerate(cmds):a=call(PREFIX+'/action',{'requestId':req(),'sessionId':e2['sessionId'],'expectedStep':i,'command':cmd})
            self.assertEqual(a['battle']['outcome'],'victory');r2=call(PREFIX+'/settle',{'requestId':req(),'sessionId':e2['sessionId'],'expectedStep':len(cmds)})
            self.assertEqual(r2['fortressProgress']['resources']['gold'],25);self.assertEqual(r2['stateRevision'],'6');self.assertFalse(r2['fortressProgress']['newlyUnlocked'])
        finally:h.shutdown();h.server_close();t.join(5)
        restarted=self.service();restarted.clock=self.cn.clock;self.repo=self.open(restarted);self.assertEqual(self.repo.settle(self.a,body),r);self.assertEqual(self.state()['stateRevision'],'6');self.assertEqual(self.repo.fortress.reconcile(self.a)['stateRevision'],'6')
    def test_gacha_http_shards_unlock_and_receipt_recovery(self):
        from ..assets.gacha import TEST_TICKET_ID
        l=self.repo.ledger
        seed=l.apply(self.a,operation='fixture.gacha-ticket',request_id=req(),source='fixture.gacha-ticket',
            source_ref=req(),reason='test.only',content_version=l.catalog.version,
            expected_revision='1',lines=[{'kind':'stack','templateId':TEST_TICKET_ID,'delta':3}])
        self.assertEqual(seed['stateRevision'],'2')
        # Deterministic selection is injected only by this test; runtime uses secrets.randbelow.
        self.repo.gacha.randbelow=lambda upper:0
        h=create_server(self.cn,battle_preview=self.repo,browser_origin='http://localhost:7456')
        t=threading.Thread(target=h.serve_forever,daemon=True);t.start()
        def call(path,body=None,status=200):
            c=http.client.HTTPConnection('127.0.0.1',h.server_address[1],timeout=20)
            try:
                c.request('GET' if body is None else 'POST',path,None if body is None else json.dumps(body),
                    {'Content-Type':'application/json','X-RH-Realm':self.cn.realm.id,
                     'Authorization':'Bearer '+self.token,'Origin':'http://localhost:7456'})
                r=c.getresponse();data=json.loads(r.read());self.assertEqual(r.status,status,data);return data['data']
            finally:c.close()
        try:
            catalog=call('/v1/preview/gacha-v1/catalog')
            self.assertFalse(catalog['pool']['productionEnabled'])
            self.assertEqual(sum(x['rateBasisPoints'] for x in catalog['pool']['entries']),10000)
            invalid={'requestId':req(),'expectedRevision':'2','poolId':'test.standard','count':1,'heroTemplateId':'lorn'}
            call('/v1/preview/gacha-v1/draw',invalid,status=400)
            before=call('/v1/preview/gacha-v1/snapshot')
            self.assertEqual(before['currency']['quantity'],3)
            bodies=[];results=[]
            for expected in ('2','3','4'):
                body={'requestId':req(),'expectedRevision':expected,'poolId':'test.standard','count':1}
                bodies.append(body);results.append(call('/v1/preview/gacha-v1/draw',body))
            self.assertEqual([r['draws'][0]['resultKind'] for r in results],
                ['hero_fragment','hero_fragment','hero_unlocked'])
            self.assertEqual(results[-1]['stateRevision'],'5')
            self.assertEqual(call('/v1/preview/gacha-v1/draw',bodies[-1]),results[-1])
            self.assertEqual(call('/v1/preview/gacha-v1/receipt',{'requestId':bodies[-1]['requestId']}),results[-1])
            after=call('/v1/preview/gacha-v1/snapshot')
            self.assertEqual(after['currency']['quantity'],0)
            self.assertTrue(next(x for x in after['heroes'] if x['heroTemplateId']=='lorn')['owned'])
            self.assertEqual(len(after['history']),3)
            growth=call('/v1/preview/story-growth-v1/snapshot')
            self.assertEqual(len([x for x in growth['heroes'] if x['templateId']=='lorn']),1)
        finally:h.shutdown();h.server_close();t.join(5)

    def test_defeat_forfeit_and_repeat(self):
        self.assertFalse(self.settle(self.entry(),'defeat')['fortressProgress']['unlocked']);self.assertIsNone(self.state()['fortressSnapshot'])
        e=self.entry();self.repo.forfeit(self.a,{'requestId':req(),'sessionId':e['sessionId']});self.assertIsNone(self.state()['fortressSnapshot'])
        self.assertTrue(self.settle(self.entry())['fortressProgress']['newlyUnlocked']);r=self.settle(self.entry());self.assertFalse(r['fortressProgress']['newlyUnlocked']);self.assertEqual(r['rewardRelease']['assetLines'],[]);self.assertEqual(self.state()['fortressSnapshot']['resources']['gold'],300)
    def test_fault_rolls_back_everything(self):
        e=self.entry();before=self.state();body={'requestId':req(),'sessionId':e['sessionId'],'expectedStep':0}
        with patch.object(self.repo,'_remember',side_effect=RuntimeError('late fault')),self.assertRaises(RuntimeError):self.settle(e,body=body)
        self.assertEqual(self.state(),before)
        with self.cn.read_db() as db:
            for table in (UNLOCK,'fortress_resource','rh_asset_receipt','rh_story_reward_roll','rh_story_candidate_receipt','battle_settle_log','player_story_clear'):
                self.assertEqual(db.execute('SELECT COUNT(*) FROM '+table).fetchone()[0],0,table)
        self.assertTrue(self.settle(e,body=body)['fortressProgress']['newlyUnlocked'])
    def test_concurrent_same_settlement(self):
        e=self.entry();body={'requestId':req(),'sessionId':e['sessionId'],'expectedStep':0}
        with patch.object(self.repo,'_ticket_replay',return_value={'outcome':'victory'}),ThreadPoolExecutor(max_workers=4) as pool:rs=list(pool.map(lambda _:self.repo.settle(self.a,body),range(4)))
        self.assertTrue(all(r==rs[0] for r in rs));self.assertEqual(self.state()['stateRevision'],'2');self.assertEqual(self.state()['fortressSnapshot']['resources']['gold'],300)
    def test_mode_and_manifest_boundaries(self):
        self.assertRaises(ValueError,StoryRewardReleasePreview,self.service(),reward_file=self.file,expected_sha=self.file.stem)
        self.assertRaises(ValueError,StorySettlementPreview,self.service());self.assertRaises(ValueError,create_server,self.cn)
        p,h=self.write_manifest(manifest('cn',self.file.stem));self.assertRaises(ValueError,self.open,self.service(),p,h)
        self.assertRaises(ValueError,self.open,self.service('global'))
        s=self.service(name='ordinary.db');StoryRewardReleasePreview(s,reward_file=self.file,expected_sha=self.file.stem);self.assertRaises(ValueError,self.open,s)
    def test_manifest_validation(self):
        for value in (-1,0,True,1.1,1000001):
            m=json.loads(json.dumps(self.m));m['firstClearResources']['story.0-1']['gold']=value;self.assertRaises(ValueError,validate_manifest,m,'cn',self.file.stem)
        m=json.loads(json.dumps(self.m));m['firstClearResources']['story.0-1']['fake']=1;self.assertRaises(ValueError,validate_manifest,m,'cn',self.file.stem)
    def test_active_battle_fortress_lock(self):
        self.settle(self.entry());e=self.entry('story.0-2');before=self.state();self.code('BATTLE_BUILD_LOCKED',lambda:self.repo.fortress.write(self.a,'/v1/fortress/upgrade',self.upgrade()));self.assertEqual(before,self.state());self.repo.forfeit(self.a,{'requestId':req(),'sessionId':e['sessionId']});self.assertEqual(self.repo.fortress.write(self.a,'/v1/fortress/upgrade',self.upgrade())['code'],0)
    def test_ticket_joint_hash_tamper(self):
        e=self.entry()
        with self.cn.txn() as db:
            cfg=json.loads(db.execute('SELECT reward_spec_json FROM battle_session WHERE session_id=?',(e['sessionId'],)).fetchone()[0]);cfg['jointManifestSha256']='0'*64
            db.execute('UPDATE battle_session SET reward_spec_json=? WHERE session_id=?',(json.dumps(cfg),e['sessionId']))
        self.code('JOINT_MANIFEST_TICKET_MISMATCH',lambda:self.settle(e));self.assertIsNone(self.state()['fortressSnapshot'])
    def test_backup_restore(self):
        from ..db import recovery
        from ..online.realm_boundary import realm_config
        from ..online.account_service import AccountService
        from ..online.providers import CaptureSMS
        from ..battle.story_settlement_v1 import RELEASE
        from ..online.http_server import DDL_BASE,DDL_P1A,DDL_P1B
        e=self.entry();body={'requestId':req(),'sessionId':e['sessionId'],'expectedStep':0};r=self.settle(e,body=body)
        self.repo.fortress.write(self.a,'/v1/fortress/upgrade',self.upgrade());before=self.state();audit=self.repo.fortress.reconcile(self.a)
        recovery.backup(Path(self.cn.cfg.db_path),self.root/'backup',self.cn.realm,self.cn.cfg,'d'*48)
        recovery.rehearse(self.root/'backup',self.root/'restore',self.cn.realm,self.cn.cfg,'d'*48)
        cfg=realm_config(self.cn.realm,self.root/'restore'/'candidate.sqlite3',auth_secret='a'*48,phone_secret='b'*48,encryption_secret='c'*48,test_auth=True);cfg.content_release=RELEASE
        s=AccountService(self.cn.realm,cfg,CaptureSMS());s.setup(DDL_BASE,DDL_P1A,DDL_P1B);self.repo=self.open(s)
        self.code('AUTH_REQUIRED',lambda:s.verify_access(self.token));self.assertEqual(self.state(),before);self.assertEqual(self.repo.fortress.reconcile(self.a),audit);self.assertEqual(self.repo.settle(self.a,body),r)
    def test_global_separate_and_cross_account(self):
        s=self.service('global');p,h=self.write_manifest(manifest('global',self.file.stem,fund_first_upgrade=True));g=self.open(s,p,h);_,a=st.StoryTests.login(self,s,'alice')
        e=self.entry();self.code('BATTLE_NOT_FOUND',lambda:g.settle(a,{'requestId':req(),'sessionId':e['sessionId'],'expectedStep':0}));self.settle(e)
        self.assertIsNone(g.fortress.player_state(a)['fortressSnapshot']);_,b=st.StoryTests.login(self,self.cn,'other');self.assertIsNone(self.repo.fortress.player_state(b)['fortressSnapshot'])
    def test_unlock_cannot_commit_without_settlement(self):
        import sqlite3
        e=self.entry();before=self.state()
        with self.assertRaises(sqlite3.IntegrityError):
            with self.cn.txn() as db:
                p=self.repo._player(db,self.a)['player_id'];now=self.cn.now();db.execute('INSERT INTO player_story_clear(player_id,node_id,first_cleared_at) VALUES(?,?,?)',(p,'0-1',now));self.repo.fortress.unlock_in_txn(db,p,e['sessionId'],now)
        self.assertEqual(self.state(),before)
    def test_empty_economy_and_zero_resource_unlock(self):
        self.file=studio.write_release(studio.compile_draft(studio.template(self.ctx),self.ctx),self.root/'releases');p,h=self.write_manifest(manifest('cn',self.file.stem));self.cn=self.service(name='empty.db');self.repo=self.open(self.cn,p,h);self.token,self.a=st.StoryTests.login(self,self.cn,'bob');r=self.settle(self.entry());self.assertNotIn('rewardBatch',r);self.assertEqual(r['stateRevision'],'2');self.assertTrue(r['fortressProgress']['newlyUnlocked']);self.assertTrue(all(v==0 for v in r['fortressProgress']['resources'].values()))
    def test_zero_grants_unlock_and_second_clear(self):
        s=self.service(name='zero.db');p,h=self.write_manifest(manifest('cn',self.file.stem));self.repo=self.open(s,p,h);self.cn=s;self.token,self.a=st.StoryTests.login(self,s,'bob');r=self.settle(self.entry());self.assertTrue(r['fortressProgress']['unlocked']);self.assertTrue(all(v==0 for v in r['fortressProgress']['resources'].values()));r=self.settle(self.entry('story.0-2'));self.assertFalse(r['fortressProgress']['newlyUnlocked']);self.assertEqual(r['storyProgress']['activeNodeId'],'1-1')
if __name__=='__main__':unittest.main()

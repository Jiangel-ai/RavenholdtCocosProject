import json,unittest,threading,http.client
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch
from . import test_story_fortress_v1 as joint
from .starter_tasks import StarterTasks,CLAIM,PREFIX,reserve
from .story_fortress_v1 import JointStoryFortressPreview
from ..battle import economy_review_studio as review,economy_studio as studio
from ..economy import starter_review
from ..online.realm_server import create_server

class StarterTests(unittest.TestCase):
    def setUp(self):
        f=self.f=joint.JointTests();f.setUpClass();f.setUp();self.addCleanup(f.doCleanups)
        ctx=review.context(f.file,'cn');d=review.example(ctx)
        # Isolated nonempty task example; original sample remains empty.
        d['tasks'][0]['rewards']=[{'kind':'stack','templateId':joint.ITEM,'quantity':1},{'kind':'fortressResource','templateId':'wood','quantity':3},{'kind':'equipmentGrant','templateId':'rh.equipment.sword_1h','quality':'legendary','quantity':2}]
        c=review.compile_draft(d,ctx);self.review=studio.write_release(c,f.root/'review');self.mp,self.ms=f.write_manifest(c['draft']['jointManifest'])
        f.cn=f.service(name='starter.db');f.repo=self.open(f.cn);f.cn.clock=lambda:starter_review.long.START
        f.token,f.a=joint.st.StoryTests.login(f,f.cn,'starter');self.tasks=StarterTasks(f.repo)
    def open(self,s):
        return JointStoryFortressPreview(s,reward_file=self.f.file,expected_sha=self.f.file.stem,manifest_file=self.mp,manifest_sha=self.ms,starter_review_file=self.review,starter_review_sha=self.review.stem)
    def body(self,tid):
        return {'requestId':joint.req(),'expectedRevision':self.f.state()['stateRevision'],'taskId':tid,'reviewSha256':self.review.stem}
    def claim(self,tid):return self.tasks.claim(self.f.a,self.body(tid))
    def status(self,tid):return next(t['status'] for t in self.tasks.snapshot(self.f.a)['tasks'] if t['id']==tid)
    def clear(self,sid='story.0-1'):return self.f.settle(self.f.entry(sid))
    def cmd(self,kind,path,**kw):
        f=self.f;b={'requestId':joint.req(),'expectedRevision':f.state()['stateRevision'],'expectedContentVersion':f.repo.fortress.content['version'],'cmd':{'kind':kind,**kw}}
        return f.repo.fortress.write(f.a,'/v1/fortress/'+path,b)
    def advance(self,ms):
        clock=self.f.cn.clock;self.f.cn.clock=lambda:clock()+ms
    def test_locked_and_prerequisites(self):
        f=self.f;f.code('STARTER_TASK_NOT_READY',lambda:self.claim('newbie.first_clear'));self.clear();self.assertEqual(self.status('newbie.first_clear'),'ready');self.assertEqual(self.status('newbie.second_clear'),'locked')
        self.clear('story.0-2');self.assertEqual(self.status('newbie.second_clear'),'locked');self.claim('newbie.first_clear');self.assertEqual(self.status('newbie.second_clear'),'ready')
    def test_claim_receipt_and_concurrent(self):
        f=self.f;self.clear();body=self.body('newbie.first_clear')
        with ThreadPoolExecutor(max_workers=4) as pool:rs=list(pool.map(lambda _:self.tasks.claim(f.a,body),range(4)))
        self.assertTrue(all(r==rs[0] for r in rs));self.assertEqual(len(rs[0]['assetReceipt']['changes']),4);self.assertEqual(sum(x['delta'] for x in rs[0]['assetReceipt']['changes'] if x['kind']=='equipmentGrant'),2);self.assertEqual(len({x['instanceId'] for x in rs[0]['assetReceipt']['changes'] if x['kind']=='equipmentGrant'}),2);self.assertEqual(f.state()['fortressSnapshot']['resources']['wood'],3);f.repo.fortress.reconcile(f.a);self.assertEqual(int(rs[0]['stateRevision']),int(body['expectedRevision'])+1)
        f.code('STARTER_TASK_ALREADY_CLAIMED',lambda:self.claim('newbie.first_clear'))
        f.code('STARTER_REQUEST_REUSED',lambda:self.tasks.claim(f.a,{**body,'taskId':'newbie.second_clear'}))
        s=f.service(name='starter.db');s.clock=f.cn.clock;self.assertEqual(StarterTasks(self.open(s)).claim(f.a,body),rs[0])
    def test_empty_claim(self):
        f=self.f;self.clear();self.claim('newbie.first_clear');self.clear('story.0-2');b=self.body('newbie.second_clear');r=self.tasks.claim(f.a,b);self.assertIsNone(r['assetReceipt']);self.assertEqual(int(r['stateRevision']),int(b['expectedRevision'])+1)
        self.assertEqual(self.tasks.claim(f.a,b),r)
    def test_reward_rollback(self):
        f=self.f;self.clear();before=f.state();body=self.body('newbie.first_clear');original=f.repo.ledger.apply_in_txn
        def fault(*a,**kw):original(*a,**kw);raise RuntimeError('after assets')
        with patch.object(f.repo.ledger,'apply_in_txn',side_effect=fault),self.assertRaises(RuntimeError):self.tasks.claim(f.a,body)
        self.assertEqual(f.state(),before);self.assertEqual(self.status('newbie.first_clear'),'ready');self.tasks.claim(f.a,body)
    def test_active_battle_and_stale(self):
        f=self.f;self.clear();b=self.body('newbie.first_clear');e=f.entry('story.0-2');f.code('BATTLE_BUILD_LOCKED',lambda:self.tasks.claim(f.a,b));f.repo.forfeit(f.a,{'requestId':joint.req(),'sessionId':e['sessionId']});f.code('CONFLICT_VERSION',lambda:self.tasks.claim(f.a,{**b,'expectedRevision':'1'}))
    def test_mode_binding(self):
        f=self.f;s=f.service(name='starter.db');self.assertRaises(ValueError,f.open,s,self.mp,self.ms)
        f.code('STARTER_REVIEW_MISMATCH',lambda:self.tasks.claim(f.a,{**self.body('newbie.first_clear'),'reviewSha256':'0'*64}))
    def test_guard_cancel_and_asset_spend(self):
        f=self.f;self.clear();u=self.cmd('upgrade','upgrade',buildingId='HL01');self.assertEqual(u['code'],0);qid=u['payload']['queueItem']['queueId'];self.advance(6*60*1000)
        before=f.state();f.code('STARTER_RESERVE_PROTECTED',lambda:self.cmd('cancel','upgrade/cancel',queueId=qid));self.assertEqual(f.state(),before)
        self.advance(6*3600000);self.cmd('collect','collect');self.clear('story.0-2');before=f.state();l=f.repo.ledger
        f.code('STARTER_RESERVE_PROTECTED',lambda:l.apply(f.a,operation='fixture.spend',request_id=joint.req(),source='fixture.spend',source_ref=joint.req(),reason='test.only',content_version=l.catalog.version,expected_revision=before['stateRevision'],lines=[{'kind':'fortressResource','templateId':'gold','delta':-1}]))
        self.assertEqual(f.state(),before)
    def test_http_and_isolation(self):
        f=self.f;self.clear();h=create_server(f.cn,battle_preview=f.repo,browser_origin='http://localhost:7456');t=threading.Thread(target=h.serve_forever,daemon=True);t.start()
        def call(path,body=None,token=None,realm=None,status=200):
            c=http.client.HTTPConnection('127.0.0.1',h.server_address[1],timeout=15)
            try:
                c.request('GET' if body is None else 'POST',path,None if body is None else json.dumps(body),{'Content-Type':'application/json','Authorization':'Bearer '+(token or f.token),'X-RH-Realm':realm or f.cn.realm.id,'Origin':'http://localhost:7456'});r=c.getresponse();d=json.loads(r.read());self.assertEqual(r.status,status,d);return d['data']
            finally:c.close()
        try:
            self.assertEqual(call(PREFIX+'/snapshot')['reviewSha256'],self.review.stem);body=self.body('newbie.first_clear');r=call(PREFIX+'/claim',body);self.assertEqual(r,call(PREFIX+'/claim',body));call(PREFIX+'/snapshot',realm='wrong',status=403)
            tok,_=joint.st.StoryTests.login(f,f.cn,'other');self.assertEqual(call(PREFIX+'/snapshot',token=tok)['tasks'][0]['status'],'locked');call(PREFIX+'/claim',body,token=tok,status=409)
        finally:h.shutdown();h.server_close();t.join(5)
    def test_compiled_client_and_view(self):
        import subprocess
        f=self.f;self.clear();h=create_server(f.cn,battle_preview=f.repo,browser_origin='http://localhost:7456');t=threading.Thread(target=h.serve_forever,daemon=True);t.start()
        try:
            r=subprocess.run(['node',str(joint.ROOT/'tests/run-a08-starter-tasks.js')],input=json.dumps({'origin':'http://127.0.0.1:'+str(h.server_address[1])}),text=True,capture_output=True,cwd=joint.ROOT,timeout=30)
            print(r.stdout,end='');self.assertEqual(r.returncode,0,r.stderr);self.assertIn('A08_STARTER_HTTP_VIEW_OK',r.stdout)
            self.assertEqual(self.status('newbie.first_clear'),'claimed')
            with f.cn.read_db() as db:self.assertEqual(db.execute(f'SELECT COUNT(*) FROM {CLAIM}').fetchone()[0],1)
        finally:h.shutdown();h.server_close();t.join(5)
    def test_surplus_and_full_refund(self):
        f=self.f;self.clear();a=self.cmd('upgrade','upgrade',buildingId='HL01');self.assertEqual(a['code'],0);self.assertEqual(self.cmd('cancel','upgrade/cancel',queueId=a['payload']['queueItem']['queueId'])['code'],0)
        l=f.repo.ledger;before=f.state();l.apply(f.a,operation='fixture.fund',request_id=joint.req(),source='fixture.fund',source_ref=joint.req(),reason='test.only',content_version=l.catalog.version,expected_revision=before['stateRevision'],lines=[{'kind':'fortressResource','templateId':'gold','delta':1525}]);before=f.state()
        r=l.apply(f.a,operation='fixture.spend',request_id=joint.req(),source='fixture.spend',source_ref=joint.req(),reason='test.only',content_version=l.catalog.version,expected_revision=before['stateRevision'],lines=[{'kind':'fortressResource','templateId':'gold','delta':-100}]);self.assertEqual(r['changes'][0]['after'],1725)
    def test_real_two_battles_with_protection_to_hall5(self):
        f=self.f;cmds=json.loads((joint.ROOT/'tests/fixtures/dev132-campaign-commands.json').read_text())
        def play(sid):
            e=f.entry(sid);cs=cmds['story01' if sid.endswith('0-1') else 'story02']['commands']
            for i,c in enumerate(cs):v=f.repo.action(f.a,{'requestId':joint.req(),'sessionId':e['sessionId'],'expectedStep':i,'command':c})
            self.assertEqual(v['battle']['outcome'],'victory');return f.repo.settle(f.a,{'requestId':joint.req(),'sessionId':e['sessionId'],'expectedStep':len(cs)})
        play('story.0-1');self.claim('newbie.first_clear');self.assertEqual(self.cmd('upgrade','upgrade',buildingId='HL01')['code'],0)
        self.advance(6*3600000);self.cmd('collect','collect');self.claim('newbie.hall_two');play('story.0-2');self.claim('newbie.second_clear')
        # Locate actual material production building and verify optional spend blocked.
        content=f.repo.fortress.content;producer=next(b for b in content['buildings'] if b['name']=='锻铁炉')
        f.code('STARTER_RESERVE_PROTECTED',lambda:self.cmd('upgrade','upgrade',buildingId=producer['id']))
        for _ in range(8):
            if f.state()['fortressSnapshot']['fortress']['level']==5:break
            self.cmd('upgrade','upgrade',buildingId='HL01');self.advance(6*3600000);self.cmd('collect','collect')
        self.assertEqual(f.state()['fortressSnapshot']['fortress']['level'],5);self.claim('newbie.hall_five');self.advance(6*3600000);self.cmd('collect','collect');self.assertEqual(f.state()['fortressSnapshot']['resources']['gold'],720);self.assertEqual(self.tasks.snapshot(f.a)['reserve'],{'material':0,'soul':0,'gold':0});f.repo.fortress.reconcile(f.a)
if __name__=='__main__':unittest.main()

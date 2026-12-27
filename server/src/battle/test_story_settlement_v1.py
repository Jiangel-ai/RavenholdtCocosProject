"""Real replays and isolated candidate transaction/transport checks."""
import json,tempfile,threading,unittest,http.client
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4
from .story_settlement_v1 import StorySettlementPreview,PREFIX,RELEASE,RECEIPT,XP_TABLE
from .authority_v1 import AuthorityPreview,PREFIX as OLD_PREFIX
from .runtime_v1 import ROOT
from ..online.realm_boundary import Realm,realm_config
from ..online.account_service import AccountService
from ..online.providers import CaptureSMS
from ..online.realm_server import create_server
from ..online.http_server import DDL_BASE,DDL_P1A,DDL_P1B
from ..online.service import ServiceError

def req():return str(uuid4())

class StoryTests(unittest.TestCase):
    def setUp(self):
        t=tempfile.TemporaryDirectory();self.addCleanup(t.cleanup);self.root=Path(t.name)
        self.cn=self.service();self.repo=StorySettlementPreview(self.cn);self.token,self.a=self.login(self.cn,'alice')
        self.commands=json.loads((ROOT/'tests/fixtures/dev132-campaign-commands.json').read_text())
    def service(self,region='cn',name=None,release=RELEASE,test=True):
        r=Realm(region);c=realm_config(r,self.root/(name or region+'.db'),auth_secret='a'*48,phone_secret='b'*48,encryption_secret='c'*48,test_auth=test);c.content_release=release
        s=AccountService(r,c,CaptureSMS());s.setup(DDL_BASE,DDL_P1A,DDL_P1B);return s
    def login(self,s,name):
        token=s.dev_login('dev',name)['accessToken'];a=s.verify_access(token);s.bootstrap(a);return token,a
    def entry(self,sid='story.0-1'):
        return self.repo.entry(self.a,{'requestId':req(),'scenarioId':sid,'expectedRevision':self.repo.progress(self.a)['stateRevision']})
    def play(self,sid='story.0-1'):
        e=self.entry(sid);commands=self.commands['story01' if sid.endswith('0-1') else 'story02']['commands']
        for i,c in enumerate(commands):a=self.repo.action(self.a,{'requestId':req(),'sessionId':e['sessionId'],'expectedStep':i,'command':c})
        self.assertEqual(a['battle']['outcome'],'victory');return {'requestId':req(),'sessionId':e['sessionId'],'expectedStep':len(commands)}
    def counts(self):
        with self.cn.read_db() as db:return tuple(db.execute('SELECT COUNT(*) FROM '+t).fetchone()[0] for t in (RECEIPT,XP_TABLE,'player_story_clear','battle_settle_log','player_item','player_hero'))
    def code(self,code,fn):
        with self.assertRaises(ServiceError) as e:fn()
        self.assertEqual(e.exception.code,code)
    def test_real_consecutive_mainline_and_retry(self):
        self.code('BATTLE_STORY_LOCKED',lambda:self.entry('story.0-2'))
        b=self.play();r=self.repo.settle(self.a,b)
        self.assertEqual((r['accountProgress']['awarded'],r['accountProgress']['level'],r['stateRevision']),(100,2,'2'))
        self.assertEqual(r['storyProgress']['activeNodeId'],'0-2');self.assertTrue(r['storyProgress']['firstClear'])
        self.assertEqual(r,self.repo.settle(self.a,b));self.code('BATTLE_NOT_ACTIVE',lambda:self.repo.settle(self.a,{**b,'requestId':req()}))
        self.assertEqual(r['credited'],{'accountItems':{},'fortressResources':{}});self.assertEqual(r['heroProgress'],[])
        self.repo=StorySettlementPreview(self.service());self.assertEqual(r,self.repo.settle(self.a,b))
        r2=self.repo.settle(self.a,self.play('story.0-2'))
        self.assertEqual((r2['accountProgress']['awarded'],r2['accountProgress']['level'],r2['accountProgress']['experience']),(100,2,100))
        p=self.repo.progress(self.a);self.assertEqual(p['activeNodeId'],'1-1');self.assertFalse(p['nextContentReady']);self.assertEqual(p['clearedNodeIds'],['0-1','0-2'])
        self.assertEqual(self.counts(),(2,1,2,2,0,0));self.assertEqual(self.cn.player_state(self.a)['progress']['activeNodeId'],'1-1')
    def test_real_repeat_and_rollback(self):
        b=self.play();before=self.repo.progress(self.a);counts=self.counts()
        with patch.object(self.repo,'_remember',side_effect=RuntimeError('fault after all writes')),self.assertRaises(RuntimeError):self.repo.settle(self.a,b)
        self.assertEqual(before,self.repo.progress(self.a));self.assertEqual(counts,self.counts());self.assertEqual(self.repo.active(self.a)['session']['sessionId'],b['sessionId'])
        with ThreadPoolExecutor(max_workers=4) as ex:receipts=list(ex.map(lambda _:self.repo.settle(self.a,b),range(4)))
        self.assertTrue(all(x==receipts[0] for x in receipts));self.assertEqual(self.counts()[:4],(1,1,1,1))
        again=self.repo.settle(self.a,self.play());self.assertEqual(again['accountProgress']['awarded'],20);self.assertFalse(again['storyProgress']['firstClear']);self.assertEqual(again['storyProgress']['activeNodeId'],'0-2')
    def test_unfinished_forgery_forfeit(self):
        e=self.entry();b={'sessionId':e['sessionId'],'requestId':req(),'expectedStep':0};before=self.repo.progress(self.a)
        self.code('INVALID_REQUEST',lambda:self.repo.settle(self.a,{**b,'outcome':'victory','accountXp':999}))
        self.code('BATTLE_NOT_FINISHED',lambda:self.repo.settle(self.a,b));self.code('BATTLE_STEP_CONFLICT',lambda:self.repo.settle(self.a,{**b,'expectedStep':1}))
        self.repo.forfeit(self.a,{'requestId':req(),'sessionId':e['sessionId']});self.assertEqual(before,self.repo.progress(self.a));self.assertEqual(self.counts(),(0,0,0,0,0,0))
    def test_defeat_draw_policy(self):
        # Synthetic replay outcomes, only for settlement branch coverage.
        for outcome in ('defeat','draw'):
            e=self.entry();b={'sessionId':e['sessionId'],'requestId':req(),'expectedStep':0}
            with patch.object(self.repo,'_ticket_replay',return_value={'outcome':outcome}):r=self.repo.settle(self.a,b)
            self.assertEqual(r['accountProgress']['awarded'],0);self.assertFalse(r['storyProgress']['firstClear']);self.assertEqual(r['storyProgress']['activeNodeId'],'0-1')
        self.assertEqual(self.counts(),(2,0,0,2,0,0))
    def test_tampered_ticket(self):
        e=self.entry()
        with self.cn.txn() as db:db.execute("UPDATE battle_session SET reward_spec_json='{}' WHERE session_id=?",(e['sessionId'],))
        self.code('BATTLE_PREVIEW_POLICY_INVALID',lambda:self.repo.settle(self.a,{'sessionId':e['sessionId'],'requestId':req(),'expectedStep':0}));self.assertEqual(self.counts(),(0,0,0,0,0,0))
    def test_db_boundary(self):
        with self.assertRaises(ValueError):AuthorityPreview(self.cn)
        old=self.service(name='old.db',release='a01-local-test');AuthorityPreview(old);old.cfg.content_release=RELEASE
        with self.assertRaises(ValueError):StorySettlementPreview(old)
        used=self.service(name='used.db');self.login(used,'bob')
        with self.assertRaises(ValueError):StorySettlementPreview(used)
        with self.assertRaises(ValueError):StorySettlementPreview(self.service(name='noauth.db',test=False))
    def test_http_realm_account_boundary(self):
        gl=self.service('global');g=StorySettlementPreview(gl);gt,ga=self.login(gl,'alice');other,b=self.login(self.cn,'bob');e=self.entry()
        servers=[]
        def listen(s,repo):
            h=create_server(s,battle_preview=repo);t=threading.Thread(target=h.serve_forever,daemon=True);t.start();servers.append((h,t));return h.server_address[1]
        def call(port,path,scope,token,body=None):
            c=http.client.HTTPConnection('127.0.0.1',port,timeout=20)
            try:
                c.request('GET' if body is None else 'POST',path,None if body is None else json.dumps(body),{'Content-Type':'application/json','X-RH-Realm':scope,'Authorization':'Bearer '+token});r=c.getresponse();return r.status,json.loads(r.read())
            finally:c.close()
        try:
            p=listen(self.cn,self.repo);gp=listen(gl,g);bare=listen(self.cn,None)
            self.assertEqual(call(p,PREFIX+'/progress',self.cn.realm.id,self.token)[0],200);self.assertEqual(call(p,OLD_PREFIX+'/active',self.cn.realm.id,self.token)[0],404);self.assertEqual(call(bare,PREFIX+'/progress',self.cn.realm.id,self.token)[0],404)
            self.assertEqual(call(gp,PREFIX+'/progress',gl.realm.id,self.token)[0],401);self.assertEqual(call(gp,PREFIX+'/progress',self.cn.realm.id,gt)[0],403)
            body={'requestId':req(),'sessionId':e['sessionId'],'expectedStep':0}
            self.assertEqual(call(p,PREFIX+'/settle',self.cn.realm.id,other,body)[0],404);self.assertEqual(call(gp,PREFIX+'/settle',gl.realm.id,gt,body)[0],404);self.assertEqual(call(p,PREFIX+'/settle',self.cn.realm.id,self.token,body)[0],409)
            self.assertEqual(g.progress(ga)['activeNodeId'],'0-1')
        finally:
            for h,t in servers:h.shutdown();h.server_close();t.join(5)

    def test_http_real_first_clear(self):
        h=create_server(self.cn,battle_preview=self.repo);t=threading.Thread(target=h.serve_forever,daemon=True);t.start()
        def call(path,body=None):
            c=http.client.HTTPConnection('127.0.0.1',h.server_address[1],timeout=20)
            try:
                c.request('GET' if body is None else 'POST',PREFIX+'/'+path,None if body is None else json.dumps(body),{'Content-Type':'application/json','X-RH-Realm':self.cn.realm.id,'Authorization':'Bearer '+self.token});r=c.getresponse();data=json.loads(r.read());self.assertEqual(r.status,200,data);return data['data']
            finally:c.close()
        try:
            e=call('entry',{'requestId':req(),'scenarioId':'story.0-1','expectedRevision':'1'})
            for i,cmd in enumerate(self.commands['story01']['commands']):
                result=call('action',{'requestId':req(),'sessionId':e['sessionId'],'expectedStep':i,'command':cmd})
            self.assertEqual(result['battle']['outcome'],'victory')
            b={'requestId':req(),'sessionId':e['sessionId'],'expectedStep':i+1}
            result=call('settle',b);self.assertEqual(result,call('settle',b));self.assertEqual(result['accountProgress']['awarded'],100);self.assertEqual(call('progress')['activeNodeId'],'0-2')
        finally:h.shutdown();h.server_close();t.join(5)

    def test_policy_drift_rolls_back(self):
        e=self.entry();b={'sessionId':e['sessionId'],'requestId':req(),'expectedStep':0};before=self.repo.progress(self.a)
        with patch.object(self.repo,'_ticket_replay',return_value={'outcome':'victory'}),patch('server.src.battle.story_settlement_v1.plan_story_preview',side_effect=ValueError('policy drift')):
            self.code('BATTLE_PREVIEW_POLICY_INVALID',lambda:self.repo.settle(self.a,b))
        self.assertEqual(before,self.repo.progress(self.a));self.assertEqual(self.counts(),(0,0,0,0,0,0))

if __name__=='__main__':unittest.main()

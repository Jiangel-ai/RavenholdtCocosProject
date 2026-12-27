"""A02 tests: immutable runner, real loopback HTTP, and no-reward settlement."""
import copy, hashlib, json, tempfile, threading, unittest, http.client
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from pathlib import Path
from uuid import uuid4
from .runtime_v1 import Runtime, IllegalIntent, ARCHIVES, NAME, ROOT, canonical, sha
from unittest.mock import patch
from .authority_v1 import AuthorityPreview, PREFIX
from ..online.realm_boundary import Realm, realm_config
from ..online.account_service import AccountService
from ..online.providers import CaptureSMS
from ..online.realm_server import create_server
from ..online.http_server import DDL_BASE, DDL_P1A, DDL_P1B

S='story.0-2'; BLUE=[S+'.elia',S+'.lorn']
def req():return str(uuid4())
def end(unit):return {'type':'endHero','unitId':unit}
def ack(event):return {'type':'ackStory','presentationId':event}

class RuntimeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):cls.r=Runtime()
    def test_source_and_archive(self):
        self.r.verify_source();self.assertEqual(len(self.r.manifest['files']),62)
        self.assertEqual(self.r.replay(S,[]),Runtime().replay(S,[]))
    def test_archive_corruption(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'broken.zip';p.write_bytes((ARCHIVES/(NAME+'.zip')).read_bytes()+b'x')
            with self.assertRaisesRegex(ValueError,'RUNTIME_ARCHIVE_HASH'):Runtime(p)
    def test_actual_escape(self):
        commands=json.loads((ROOT/'tests/fixtures/dev112_story02_commands.json').read_text())
        result=self.r.replay(S,commands)
        self.assertEqual((result['outcome'],result['round']),('victory',4))
        self.assertEqual(result,self.r.replay(S,commands))
        with self.assertRaises(IllegalIntent):self.r.replay(S,commands+[end(BLUE[0])])
    def test_modal_and_enemy_intent(self):
        for c in (end(BLUE[0]),ack('fake'),end(S+'.guard1'),{'type':'endFaction'}):
            with self.subTest(c=c),self.assertRaises(IllegalIntent):self.r.replay(S,[c])
        with self.assertRaises(IllegalIntent):self.r.replay(S,[ack('s02-start'),ack('s02-start')])
    def fixture(self,mode,first):
        p=self.r.pack();s=next(s for s in p['scenarios'] if s['id']==S);s['turnMode']=mode;s['firstPicker']['defaultTeamId']=first
        r=s['storyRules'];r['events']=[{'id':'start','when':{'kind':'battleStart'},'presentationId':'test-start','mode':'modal'},{'id':'r2','when':{'kind':'roundAtLeast','round':2},'presentationId':'test-r2','mode':'modal'}]
        r['victory']=[{'kind':'surviveRounds','round':2}];r['defeat']=[];r['maxRounds']=4
        r['enemyAI']={u['instanceId']:{'kind':'guard','alertRange':1,'chaseRange':0} for u in s['units'] if u['teamId']=='red'}
        return p
    def count(self,r):return sum(u.get('activationEnds',0) for u in r['state']['battle']['units'] if u['teamId']=='red')
    def test_four_mode_first_side_combinations(self):
        for mode in ('faction','alternating'):
            for first in ('blue','red'):
                with self.subTest(mode=mode,first=first):
                    p=self.fixture(mode,first);run=lambda c:self.r.replay(S,c,fixture=p)
                    initial=run([]);self.assertEqual(initial['pendingStory'],'start');self.assertEqual(initial['controllable'],[])
                    enemies=sum(u['teamId']=='red' for u in initial['state']['battle']['units']);opening=enemies if first=='red' and mode=='faction' else int(first=='red')
                    c=[ack('start')];a=run(c);self.assertEqual(a['turnMode'],mode);self.assertEqual(self.count(a),opening)
                    a=run(c+[end(BLUE[0])]);self.assertEqual(self.count(a),opening+int(mode=='alternating'))
                    if mode=='faction':
                        c.append({'type':'endFaction'});a=run(c)
                        self.assertEqual(a['round'],2);self.assertEqual(a['pendingStory'],'r2')
                        with self.assertRaises(IllegalIntent):run(c+[{'type':'endFaction'}])
                        c.extend([ack('r2'),{'type':'endFaction'}])
                    else:
                        with self.assertRaises(IllegalIntent):run(c+[{'type':'endFaction'}])
                        c.extend([end(BLUE[0]),end(BLUE[1])]);a=run(c);self.assertEqual(a['round'],2);self.assertEqual(a['pendingStory'],'r2')
                        c.extend([ack('r2'),end(BLUE[0]),end(BLUE[1])])
                    a=run(c);self.assertEqual(a['outcome'],'victory');self.assertEqual(a['round'],3);self.assertEqual(self.count(a),enemies*2);self.assertEqual(a,run(c))

class HTTPTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup);self.root=Path(self.tmp.name)
        self.servers=[];self.addCleanup(self.stop_all)
        self.cn=self.service('cn');self.gl=self.service('global')
        self.repo=AuthorityPreview(self.cn);self.grepo=AuthorityPreview(self.gl)
        self.port=self.listen(self.cn,self.repo);self.gport=self.listen(self.gl,self.grepo)
        self.token,self.a=self.login(self.cn,'alice');self.gtoken,self.ga=self.login(self.gl,'alice')
        self.other,self.b=self.login(self.cn,'bob')
    def stop_all(self):
        for server,thread in self.servers:server.shutdown();server.server_close();thread.join(5)
    def service(self,region,test=True):
        realm=Realm(region);cfg=realm_config(realm,self.root/(region+'.db'),auth_secret='a'*48,phone_secret='b'*48,encryption_secret='c'*48,test_auth=test)
        s=AccountService(realm,cfg,CaptureSMS());s.setup(DDL_BASE,DDL_P1A,DDL_P1B);return s
    def listen(self,service,repo=None):
        s=create_server(service,battle_preview=repo);t=threading.Thread(target=s.serve_forever,daemon=True);t.start();self.servers.append((s,t));return s.server_address[1]
    def login(self,s,name):
        token=s.dev_login('dev',name)['accessToken'];a=s.verify_access(token);s.bootstrap(a);return token,a
    def call(self,path,body=None,*,port=None,token=None,scope=None,status=200):
        headers={'Content-Type':'application/json','X-RH-Realm':scope or self.cn.realm.id,'Authorization':'Bearer '+(token or self.token)}
        with closing(http.client.HTTPConnection('127.0.0.1',port or self.port,timeout=20)) as c:
            c.request('GET' if body is None else 'POST',PREFIX+'/'+path,None if body is None else json.dumps(body),headers);r=c.getresponse();o=json.loads(r.read());self.assertEqual(r.status,status,o);self.assertEqual(r.getheader('Cache-Control'),'no-store');return o['data'] if status==200 else o['msg']
    def entry(self,sid=S):return self.call('entry',{'requestId':req(),'scenarioId':sid,'expectedRevision':'1'})
    def action(self,e,step,c,**kwargs):return self.call('action',{'requestId':req(),'sessionId':e['sessionId'],'expectedStep':step,'command':c},**kwargs)
    def test_disabled_default_and_cross_realm(self):
        disabled=self.listen(self.cn);self.assertEqual(self.call('active',port=disabled,status=404),'NOT_FOUND')
        self.call('active',port=self.gport,scope=self.gl.realm.id,status=401)
        self.call('active',port=self.gport,token=self.gtoken,status=403)
        with self.assertRaises(ValueError):create_server(self.cn,battle_preview=self.grepo)
    def test_same_account_id_distinct_realm_and_other_player(self):
        e=self.entry();g=self.call('entry',{'requestId':req(),'scenarioId':S,'expectedRevision':'1'},port=self.gport,scope=self.gl.realm.id,token=self.gtoken)
        self.assertEqual(self.a,self.ga);self.assertNotEqual(e['sessionId'],g['sessionId'])
        self.action(e,0,ack('s02-start'),token=self.other,status=404)
        self.action(e,0,ack('s02-start'),port=self.gport,scope=self.gl.realm.id,token=self.gtoken,status=404)
    def test_idempotency_restart_and_feed(self):
        e=self.entry();b={'requestId':req(),'sessionId':e['sessionId'],'expectedStep':0,'command':ack('s02-start')}
        a=self.call('action',b);self.assertEqual(a,self.call('action',b));self.call('action',{**b,'command':ack('fake')},status=409)
        self.action(e,0,ack('s02-start'),status=409)
        restarted=AuthorityPreview(self.service('cn'));port=self.listen(restarted.service,restarted)
        self.assertEqual(self.call('active',port=port)['session']['battle'],a['battle']);self.assertEqual(self.call('action',b,port=port),a)
        page=self.call('presentation-sync',{'sessionId':e['sessionId'],'cursor':a['presentation']['fromCursor']},port=port);self.assertEqual(page['sessionId'],e['sessionId'])
    def test_concurrent_same_request(self):
        e=self.entry();b={'requestId':req(),'sessionId':e['sessionId'],'expectedStep':0,'command':ack('s02-start')}
        with ThreadPoolExecutor(max_workers=4) as pool:results=list(pool.map(lambda _:self.call('action',b),range(4)))
        self.assertTrue(all(x==results[0] for x in results));self.assertEqual(self.call('active')['session']['step'],1)
    def test_no_forged_settlement_and_forfeit(self):
        e=self.entry();b={'requestId':req(),'sessionId':e['sessionId'],'expectedStep':0}
        self.call('settle',{**b,'outcome':'victory','rewards':{'gold':100}},status=400);self.call('settle',b,status=409)
        self.action(e,0,{'type':'endFaction'},status=409);self.action(e,0,ack('s02-start'),status=200)
        before=self.cn.player_state(self.a);f={'requestId':req(),'sessionId':e['sessionId']};a=self.call('forfeit',f);self.assertEqual(a,self.call('forfeit',f));self.assertEqual(self.cn.player_state(self.a),before)
    def test_actual_victory_and_atomic_no_reward(self):
        before=self.cn.player_state(self.a);e=self.entry();commands=json.loads((ROOT/'tests/fixtures/dev112_story02_commands.json').read_text())
        for i,c in enumerate(commands):a=self.action(e,i,c)
        self.assertEqual((a['battle']['outcome'],a['battle']['round']),('victory',4));b={'requestId':req(),'sessionId':e['sessionId'],'expectedStep':len(commands)}
        # Real transaction rollback: raise after replay but before receipt, then retry.
        original=self.repo._settlement_extra
        def injected(*args):raise RuntimeError('injected')
        self.repo._settlement_extra=injected
        try:self.call('settle',b,status=500)
        finally:self.repo._settlement_extra=original
        self.assertEqual(self.call('active')['session']['sessionId'],e['sessionId']);receipt=self.call('settle',b);self.assertEqual(receipt,self.call('settle',b));self.assertEqual(receipt['credited'],{'accountItems':{},'fortressResources':{}});self.assertEqual(receipt['heroProgress'],[]);self.assertEqual(self.cn.player_state(self.a),before)
        self.call('settle',{**b,'requestId':req()},status=409)
    def test_old_ticket_cannot_be_repriced(self):
        e=self.entry();
        with self.cn.txn() as db:db.execute('UPDATE battle_session SET engine_sha256=? WHERE session_id=?',('0'*64,e['sessionId']))
        self.action(e,0,ack('s02-start'),status=409);self.call('active',status=409)
    def test_http_four_synthetic_configurations(self):
        # The fixture override exists only in this test process, not in an HTTP body or deployment flag.
        real=Runtime();helper=RuntimeTests();helper.r=real
        for mode in ('faction','alternating'):
            for first in ('blue','red'):
                with self.subTest(mode=mode,first=first):
                    fixture_pack=helper.fixture(mode,first)
                    class FixtureRuntime:
                        engine_sha=real.engine_sha
                        content_sha=sha(canonical(fixture_pack))
                        def pack(self):return copy.deepcopy(fixture_pack)
                        def verify_source(self):real.verify_source()
                        def replay(self,sid,steps):return real.replay(sid,steps,fixture=fixture_pack)
                    with patch('server.src.battle.authority_v1.Runtime',return_value=FixtureRuntime()):
                        repo=AuthorityPreview(self.cn)
                    port=self.listen(self.cn,repo)
                    e=self.call('entry',{'requestId':req(),'scenarioId':S,'expectedRevision':'1'},port=port)
                    self.assertEqual(e['battle']['turnMode'],mode);self.assertEqual(e['battle']['pendingStory'],'start')
                    a=self.action(e,0,ack('start'),port=port);self.assertEqual(a['battle']['round'],1)
                    if mode=='faction':
                        a=self.action(e,1,{'type':'endFaction'},port=port);step=2
                    else:
                        self.action(e,1,{'type':'endFaction'},port=port,status=409)
                        self.action(e,1,end(BLUE[0]),port=port);a=self.action(e,2,end(BLUE[1]),port=port);step=3
                    self.assertEqual(a['battle']['round'],2);self.assertEqual(a['battle']['pendingStory'],'r2')
                    a=self.action(e,step,ack('r2'),port=port);step+=1
                    if mode=='faction':a=self.action(e,step,{'type':'endFaction'},port=port);step+=1
                    else:
                        self.action(e,step,end(BLUE[0]),port=port);a=self.action(e,step+1,end(BLUE[1]),port=port);step+=2
                    self.assertEqual(a['battle']['outcome'],'victory');self.assertEqual(a['battle']['round'],3)
                    self.call('settle',{'sessionId':e['sessionId'],'requestId':req(),'expectedStep':step},port=port)
                    self.assertIsNone(self.call('active',port=port)['session'])
    def test_asset_transaction_composition_on_synthetic_reward(self):
        # Contract exercise only: no such reward exists in the preview or in authored gameplay.
        from ..assets.ledger import AssetLedger, Catalog
        ledger=AssetLedger(self.cn,Catalog('test-a02',{'test.material':'item'},set(),{}));ledger.install()
        e=self.entry();source=e['sessionId'];params=dict(operation='test.battle.settle',request_id=req(),source='test.battle',source_ref=source,reason='test.reward',content_version='test-a02',expected_revision='1',lines=[{'kind':'stack','templateId':'test.material','delta':3}])
        before=ledger.snapshot(self.a)
        with self.assertRaises(RuntimeError):
            with self.cn.txn() as db:
                ledger.apply_in_txn(db,self.a,**params)
                db.execute("UPDATE battle_session SET status='settled' WHERE session_id=?",(source,))
                raise RuntimeError('simulated domain failure')
        self.assertEqual(before,ledger.snapshot(self.a));self.assertEqual(self.call('active')['session']['sessionId'],source)
        # Do not grant through any preview route. Close the test battle normally.
        self.call('forfeit',{'requestId':req(),'sessionId':source})
    def test_actual_first_map(self):
        e=self.entry('story.0-1');self.assertEqual(e['battle']['turnMode'],'alternating');self.assertIn('story.0-1.lorn',e['battle']['controllable'])
        self.action(e,0,end('story.0-1.lorn'));self.assertEqual(self.call('active')['session']['step'],1)

if __name__=='__main__':unittest.main()

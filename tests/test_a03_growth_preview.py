"""A03-03 HTTP and compiled client/stub view integration, no production data."""
import http.client,json,subprocess,threading,unittest
from pathlib import Path
from server.src.battle import test_story_reward_release_v1 as r
from server.src.battle.story_settlement_v1 import StorySettlementPreview
from server.src.assets.growth_preview import GrowthPreview,PREFIX
from server.src.online.realm_server import create_server
ROOT=Path(__file__).resolve().parents[1]
ORIGIN='http://localhost:7456'
class GrowthHttp(unittest.TestCase):
    @classmethod
    def setUpClass(cls):cls.ctx=r.studio.context()
    setUp=r.ReleaseRewardTests.setUp
    service=r.ReleaseRewardTests.service
    compile=r.ReleaseRewardTests.compile
    open=r.ReleaseRewardTests.open
    seed=r.ReleaseRewardTests.seed
    entry=r.ReleaseRewardTests.entry
    def listen(self,service=None,repo=None):
        h=create_server(service or self.cn,battle_preview=repo or self.repo,browser_origin=ORIGIN)
        t=threading.Thread(target=h.serve_forever,daemon=True);t.start();self.addCleanup(h.server_close);self.addCleanup(h.shutdown);return h.server_address[1]
    def call(self,port,path,body=None,*,token=None,realm='cn.local-test',method=None,origin=ORIGIN):
        c=http.client.HTTPConnection('127.0.0.1',port,timeout=15)
        headers={'Content-Type':'application/json','X-RH-Realm':realm,'Origin':origin}
        if token is not None:headers['Authorization']='Bearer '+token
        if method=='OPTIONS':headers.update({'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'authorization,content-type,x-rh-realm'})
        try:
            c.request(method or ('GET' if body is None else 'POST'),path,None if body is None else json.dumps(body),headers);res=c.getresponse();data=res.read();return res.status,json.loads(data) if data else None
        finally:c.close()
    def seed_sword(self):
        l=self.repo.ledger
        rr=l.apply(self.a,operation='fixture.seed',request_id=r.req(),source='fixture.seed',source_ref=r.req(),reason='test.only',content_version=l.catalog.version,expected_revision=self.repo.progress(self.a)['stateRevision'],lines=[{'kind':'equipmentGrant','templateId':'rh.equipment.sword_1h','quality':'legendary'}])
        return rr['changes'][0]['instanceId']
    def test_transport_guards(self):
        p=self.listen();s=lambda **k:self.call(p,PREFIX+'/snapshot',**k)
        self.assertEqual(s()[0],401);self.assertEqual(s(token=self.token,realm='global.local-test')[0],403);self.assertEqual(s(token=self.token,origin='https://example.org')[0],403)
        self.assertEqual(self.call(p,PREFIX+'/intent',method='OPTIONS')[0],204)
        self.assertEqual(self.call(p,PREFIX+'/intent',method='OPTIONS',origin='https://example.org')[0],403)
        self.assertEqual(self.call(p,PREFIX+'/grant',{},token=self.token)[0],404)
        normal=self.service(name='normal.db');n=StorySettlementPreview(normal);tok,_=r.st.StoryTests.login(self,normal,'alice');port=self.listen(normal,n)
        self.assertEqual(self.call(port,PREFIX+'/snapshot',token=tok)[0],404)
        self.assertEqual(self.call(port,PREFIX+'/intent',{},token=tok)[0],404)
    def test_intent_validation_version_and_lock(self):
        hero=self.seed(['lorn'])[0];eq=self.seed_sword();p=self.listen();g=GrowthPreview(self.repo)
        def call(c,rev=None,**extra):return self.call(p,PREFIX+'/intent',{'requestId':r.req(),'expectedRevision':rev or g.snapshot(self.a)['stateRevision'],'command':c,**extra},token=self.token)
        self.assertEqual(call({'type':'awardXp','heroId':hero,'amount':100})[0],400)
        self.assertEqual(call({'type':'equip','heroId':hero,'equipmentId':eq},playerId='1')[0],400)
        self.assertEqual(call({'type':'enhance','equipmentId':eq})[1]['msg'],'ENHANCEMENT_COST_NOT_APPROVED')
        self.assertEqual(call({'type':'equip','heroId':hero,'equipmentId':eq},rev='1')[1]['msg'],'CONFLICT_VERSION')
        self.assertEqual(call({'type':'useEssence','heroId':hero,'count':1})[1]['msg'],'ASSET_INSUFFICIENT')
        e=self.entry();self.assertTrue(g.snapshot(self.a)['battleLocked']);self.assertEqual(call({'type':'equip','heroId':hero,'equipmentId':eq})[1]['msg'],'BATTLE_BUILD_LOCKED')
        self.repo.forfeit(self.a,{'requestId':r.req(),'sessionId':e['sessionId']});self.assertFalse(g.snapshot(self.a)['battleLocked'])
        s=g.snapshot(self.a);body={'requestId':r.req(),'expectedRevision':s['stateRevision'],'command':{'type':'equip','heroId':hero,'equipmentId':eq}}
        a=self.call(p,PREFIX+'/intent',body,token=self.token);self.assertEqual(a[0],200,a);self.assertEqual(a[1]['data'],self.call(p,PREFIX+'/intent',body,token=self.token)[1]['data']);self.assertEqual(g.snapshot(self.a)['equipment'][0]['equippedHeroId'],hero)
        body['command']={'type':'unequip','equipmentId':eq};self.assertEqual(self.call(p,PREFIX+'/intent',body,token=self.token)[1]['msg'],'GROWTH_IDEMPOTENCY_CONFLICT')
    def test_configured_ascension_atomic(self):
        hero=self.seed(['lorn'])[0];l=self.repo.ledger;g=GrowthPreview(self.repo)
        item=self.repo.growth.fragments['id']
        l.apply(self.a,operation='fixture.seed',request_id=r.req(),source='fixture.seed',source_ref=r.req(),reason='test.only',content_version=l.catalog.version,expected_revision=g.snapshot(self.a)['stateRevision'],lines=[{'kind':'stack','templateId':item,'delta':60}])
        # Existing migrated 3-star hero fixture only, not a public grant path.
        with self.cn.txn() as db:
            pid=db.execute('SELECT player_id FROM player_profile WHERE account_id=?',(self.a,)).fetchone()[0]
            db.execute('INSERT INTO player_hero_global(hero_instance_id,player_id,star,updated_at) VALUES(?,?,?,?)',(hero,pid,3,self.cn.now()))
        port=self.listen();before=g.snapshot(self.a);body={'requestId':r.req(),'expectedRevision':before['stateRevision'],'command':{'type':'ascend','heroId':hero}}
        status,result=self.call(port,PREFIX+'/intent',body,token=self.token);self.assertEqual(status,200,result)
        self.assertEqual(self.call(port,PREFIX+'/intent',body,token=self.token)[1]['data'],result['data'])
        after=g.snapshot(self.a);self.assertEqual(after['heroes'][0]['star'],4);self.assertEqual(after['items'][0]['quantity'],0);self.assertEqual(int(after['stateRevision']),int(before['stateRevision'])+1)
        body.update(requestId=r.req(),expectedRevision=after['stateRevision']);self.assertEqual(self.call(port,PREFIX+'/intent',body,token=self.token)[1]['msg'],'ASSET_INSUFFICIENT');self.assertEqual(g.snapshot(self.a),after)
    def test_compiled_client_real_http_and_view(self):
        self.seed(['lorn','elia']);self.seed_sword();port=self.listen()
        result=subprocess.run(['node',str(ROOT/'tests/run-a03-growth-preview.js')],input=json.dumps({'origin':'http://127.0.0.1:'+str(port)}),text=True,capture_output=True,cwd=ROOT,timeout=110)
        print(result.stdout,end='');self.assertEqual(result.returncode,0,result.stderr);self.assertIn('A03_GROWTH_REAL_HTTP_OK',result.stdout)
if __name__=='__main__':unittest.main()

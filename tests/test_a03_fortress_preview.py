"""A03-04 isolated HTTP and compiled Cocos view tests."""
import http.client,json,subprocess,unittest,uuid
from pathlib import Path
from server.src.fortress import test_story_fortress_v1 as joint
from server.src.fortress.client_preview import FortressClientPreview,PATH
from server.src.online.realm_server import create_server
from server.src.battle.story_settlement_v1 import StorySettlementPreview
from tests import test_a03_growth_preview as growth
ROOT=Path(__file__).resolve().parents[1]
class FortressHttp(unittest.TestCase):
    setUpClass=classmethod(joint.JointTests.setUpClass.__func__)
    setUp=joint.JointTests.setUp
    service=joint.JointTests.service
    write_manifest=joint.JointTests.write_manifest
    open=joint.JointTests.open
    entry=joint.JointTests.entry
    settle=joint.JointTests.settle
    call=growth.GrowthHttp.call
    listen=growth.GrowthHttp.listen
    state=joint.JointTests.state
    upgrade=joint.JointTests.upgrade
    def test_read_only_and_transport_guards(self):
        port=self.listen();q=lambda **kw:self.call(port,PATH,**kw)
        self.assertEqual(q()[0],401);self.assertEqual(q(token=self.token,realm='global.local-test')[0],403);self.assertEqual(q(token=self.token,origin='https://example.org')[0],403)
        before=self.state();status,p=q(token=self.token);self.assertEqual(status,200,p);d=p['data'];self.assertFalse(d['unlocked']);self.assertIsNone(d['snapshot']);self.assertFalse(d['formationEnabled']);self.assertEqual(len(d['buildings']),16);self.assertEqual(len(d['tech']),41);self.assertEqual(before,self.state());
        with_preflight=http.client.HTTPConnection('127.0.0.1',port,timeout=10)
        try:
            with_preflight.request('OPTIONS',PATH,headers={'Origin':'http://localhost:7456','Access-Control-Request-Method':'GET','Access-Control-Request-Headers':'authorization,content-type,x-rh-realm'});r=with_preflight.getresponse();self.assertEqual(r.status,204);r.read()
        finally:with_preflight.close()
        normal=self.service(name='normal.db');n=StorySettlementPreview(normal);p2=self.listen(normal,n);self.assertEqual(self.call(p2,PATH,token=self.token)[0],404)
    def test_refund_projection_and_battle_lock(self):
        self.settle(self.entry());c=FortressClientPreview(self.repo);before=c.snapshot(self.a);self.assertEqual(before['snapshot']['resources']['gold'],300)
        ack=self.repo.fortress.write(self.a,'/v1/fortress/upgrade',self.upgrade());self.assertEqual(ack['code'],0);q=ack['payload']['queueItem'];clock=self.cn.clock;self.cn.clock=lambda:q['startedAt']+301000
        self.assertEqual(c.snapshot(self.a)['snapshot']['buildQueue'][0]['cancelRefundRate'],.6);self.assertEqual(c.snapshot(self.a)['stateRevision'],ack['stateRevision']);self.cn.clock=clock
        e=self.entry('story.0-2');self.assertTrue(c.snapshot(self.a)['battleLocked']);self.repo.forfeit(self.a,{'requestId':str(uuid.uuid4()),'sessionId':e['sessionId']});self.assertFalse(c.snapshot(self.a)['battleLocked'])
    def test_research_ui_success_and_completion(self):
        # Deliberately synthetic victory + trusted resource fixture, not a new-player grant.
        self.settle(self.entry());l=self.repo.ledger
        l.apply(self.a,operation='fixture.seed',request_id=joint.req(),source='fixture.seed',source_ref=joint.req(),reason='test.only',content_version=l.catalog.version,expected_revision=self.state()['stateRevision'],lines=[{'kind':'fortressResource','templateId':r,'delta':10000} for r in ('wood','stone','material','soul','gold')])
        clock=self.cn.clock;now=self.cn.now();self.cn.clock=lambda:now
        for _ in range(4):
            a=self.repo.fortress.write(self.a,'/v1/fortress/upgrade',self.upgrade());self.assertEqual(a['code'],0);q=a['payload']['queueItem'];now=q['completeAt'];b=self.upgrade();b['cmd']={'kind':'claim','queueId':q['queueId']};self.assertEqual(self.repo.fortress.write(self.a,'/v1/fortress/upgrade/claim',b)['code'],0)
        self.assertEqual(self.state()['fortressSnapshot']['fortress']['level'],5)
        port=self.listen()
        def run(phase):
            r=subprocess.run(['node',str(ROOT/'tests/run-a03-fortress-preview.js')],input=json.dumps({'origin':'http://127.0.0.1:'+str(port),'phase':phase}),text=True,capture_output=True,cwd=ROOT,timeout=30);print(r.stdout,end='');self.assertEqual(r.returncode,0,r.stderr);self.assertIn('A03_FORTRESS_'+phase.upper()+'_OK',r.stdout)
        run('research');q=next(q for q in self.state()['fortressSnapshot']['buildQueue'] if q['taskType']==1 and q['status']==0);now=q['completeAt'];run('research_done');self.assertIn('cl_01',self.state()['fortressSnapshot']['tech']['done']);self.repo.fortress.reconcile(self.a)
    def test_compiled_client_real_http_and_view(self):
        port=self.listen()
        def run(phase):
            r=subprocess.run(['node',str(ROOT/'tests/run-a03-fortress-preview.js')],input=json.dumps({'origin':'http://127.0.0.1:'+str(port),'phase':phase}),text=True,capture_output=True,cwd=ROOT,timeout=90);print(r.stdout,end='');self.assertEqual(r.returncode,0,r.stderr);self.assertIn('A03_FORTRESS_HTTP_PHASE'+('1' if phase=='first' else '2')+'_OK',r.stdout)
        run('first');s=self.state();q=next(q for q in s['fortressSnapshot']['buildQueue'] if q['status']==0);clock=self.cn.clock;self.cn.clock=lambda:max(q['completeAt'],clock())
        run('second');self.assertEqual(self.state()['fortressSnapshot']['fortress']['level'],2);self.repo.fortress.reconcile(self.a)
if __name__=='__main__':unittest.main()

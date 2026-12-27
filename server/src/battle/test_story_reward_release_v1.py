"""A06-03-R1: real HTTP and isolated transaction branch tests."""
import http.client,json,tempfile,threading,unittest
from pathlib import Path
from unittest.mock import patch
from concurrent.futures import ThreadPoolExecutor
from . import economy_studio as studio, test_story_settlement_v1 as st
from .story_reward_release_v1 import StoryRewardReleasePreview, ROLL
from .story_settlement_v1 import StorySettlementPreview, PREFIX
from .runtime_v1 import ROOT
from ..online.realm_server import create_server
req=st.req
ITEM='rh.consumable.ember_soul_essence_large';SID='story.0-1'
class ReleaseRewardTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):cls.ctx=studio.context()
    def setUp(self):
        t=tempfile.TemporaryDirectory();self.addCleanup(t.cleanup);self.root=Path(t.name)
        self.d=studio.template(self.ctx)
        self.d['rules'][SID]['first']={'fixed':[{'kind':'stack','templateId':ITEM,'quantity':2}], 'pools':[{'entries':[{'weight':1,'rewards':[{'kind':'equipmentGrant','templateId':'rh.equipment.sword_1h','quality':'legendary','quantity':1}]},{'weight':3,'rewards':[]}]}], 'heroXpPerParticipant':100}
        self.file=self.compile(self.d);self.cn=self.service();self.repo=self.open(self.cn);self.token,self.a=st.StoryTests.login(self,self.cn,'alice')
        self.commands=json.loads((ROOT/'tests/fixtures/dev132-campaign-commands.json').read_text())['story01']['commands']
    service=st.StoryTests.service
    code=st.StoryTests.code
    def compile(self,d):return studio.write_release(studio.compile_draft(d,self.ctx),self.root/'releases')
    def open(self,s,file=None):
        f=file or self.file;return StoryRewardReleasePreview(s,reward_file=f,expected_sha=f.stem)
    def seed(self,templates,account=None):
        a=account or self.a;l=self.repo.ledger
        r=l.apply(a,operation='fixture.seed',request_id=req(),source='fixture.seed',source_ref=req(),reason='test.only',content_version=l.catalog.version,expected_revision=self.repo.progress(a)['stateRevision'],lines=[{'kind':'heroGrant','templateId':h} for h in templates])
        return [x['instanceId'] for x in r['changes']]
    def entry(self):return self.repo.entry(self.a,{'requestId':req(),'scenarioId':SID,'expectedRevision':self.repo.progress(self.a)['stateRevision']})
    def body(self,e):return {'sessionId':e['sessionId'],'requestId':req(),'expectedStep':0}
    def settle(self,e,outcome='victory'):
        with patch.object(self.repo,'_ticket_replay',return_value={'outcome':outcome}):return self.repo.settle(self.a,self.body(e))
    def ticket(self,e):
        with self.cn.read_db() as db:return json.loads(db.execute('SELECT reward_spec_json FROM battle_session WHERE session_id=?',(e['sessionId'],)).fetchone()[0])
    def rolls(self):
        with self.cn.read_db() as db:return db.execute(f'SELECT COUNT(*) FROM {ROLL}').fetchone()[0]
    def test_real_http_and_restart(self):
        lorn,elia=self.seed(['lorn','elia']);h=create_server(self.cn,battle_preview=self.repo);t=threading.Thread(target=h.serve_forever,daemon=True);t.start()
        def call(path,body=None):
            c=http.client.HTTPConnection('127.0.0.1',h.server_address[1],timeout=20)
            try:
                c.request('GET' if body is None else 'POST',PREFIX+'/'+path,None if body is None else json.dumps(body),{'Content-Type':'application/json','X-RH-Realm':self.cn.realm.id,'Authorization':'Bearer '+self.token});r=c.getresponse();data=json.loads(r.read());self.assertEqual(r.status,200,data);return data['data']
            finally:c.close()
        try:
            e=call('entry',{'requestId':req(),'scenarioId':SID,'expectedRevision':'2'});self.assertEqual(e['rewardReleaseSha256'],self.file.stem);self.assertNotIn('rewardSeed',json.dumps(e));self.assertNotIn('rewardSeed',json.dumps(call('active')))
            ticket=self.ticket(e);self.assertEqual(set(ticket['rewardParticipants'].values()),{lorn,elia})
            expected=studio.preview(studio.verify_file(self.file,self.ctx),SID,'first',ticket['rewardSeed'])
            for i,cmd in enumerate(self.commands):r=call('action',{'requestId':req(),'sessionId':e['sessionId'],'expectedStep':i,'command':cmd})
            self.assertEqual(r['battle']['outcome'],'victory');body={'requestId':req(),'sessionId':e['sessionId'],'expectedStep':len(self.commands)}
            r=call('settle',body);self.assertEqual(r,call('settle',body));self.assertEqual(r['stateRevision'],'3');self.assertEqual(r['rewardRelease']['assetLines'],expected['assetLines']);self.assertEqual(r['rewardRelease']['poolChoices'],expected['poolChoices']);self.assertEqual({x['heroId'] for x in r['rewardRelease']['heroXp']},{lorn,elia});self.assertEqual(r['storyProgress']['activeNodeId'],'0-2')
        finally:h.shutdown();h.server_close();t.join(5)
        self.repo=self.open(self.service());self.assertEqual(r,self.repo.settle(self.a,body));self.assertEqual(self.rolls(),1)
        self.assertEqual({x['templateId']:x['level'] for x in self.repo.growth.snapshot(self.a)['heroes']},{'lorn':2,'elia':2})
    def test_real_second_stage_mapping(self):
        lorn,elia=self.seed(['lorn','elia']);self.settle(self.entry()) # synthetic prerequisite only
        sid='story.0-2';e=self.repo.entry(self.a,{'requestId':req(),'scenarioId':sid,'expectedRevision':self.repo.progress(self.a)['stateRevision']})
        self.assertEqual(self.ticket(e)['rewardParticipants'],{'story.0-2.lorn':lorn,'story.0-2.elia':elia})
        cmds=json.loads((ROOT/'tests/fixtures/dev132-campaign-commands.json').read_text())['story02']['commands']
        for i,cmd in enumerate(cmds):r=self.repo.action(self.a,{'requestId':req(),'sessionId':e['sessionId'],'expectedStep':i,'command':cmd})
        self.assertEqual(r['battle']['outcome'],'victory');r=self.repo.settle(self.a,{'sessionId':e['sessionId'],'requestId':req(),'expectedStep':len(cmds)})
        self.assertEqual(r['storyProgress']['activeNodeId'],'1-1');self.assertEqual(r['rewardRelease']['heroXp'],[]);self.assertEqual(r['rewardRelease']['participants'],{'story.0-2.lorn':lorn,'story.0-2.elia':elia})
    def test_late_grant_not_mapped(self):
        e=self.entry();self.seed(['lorn']);r=self.settle(e);self.assertEqual(r['rewardRelease']['heroXp'],[])
    def test_file_tamper_and_disabled_auth(self):
        self.assertRaises(ValueError,self.open,self.service(name='noauth.db',test=False))
        self.file.write_bytes(self.file.read_bytes()+b' ');self.assertRaises(ValueError,self.open,self.service())
    def test_unowned(self):
        _,other=st.StoryTests.login(self,self.cn,'other');self.seed(['elia'],other)
        e=self.entry();self.assertEqual(self.ticket(e)['rewardParticipants'],{});r=self.settle(e);self.assertEqual(r['rewardRelease']['heroXp'],[]);self.assertEqual(r['rewardBatch']['heroReceipts'],[])
    def test_one_owned_only(self):
        h=self.seed(['elia'])[0];e=self.entry();self.assertEqual(self.ticket(e)['rewardParticipants'],{'story.0-1.elia':h});r=self.settle(e);self.assertEqual(r['rewardRelease']['heroXp'],[{'heroId':h,'amount':100}])
    def test_ambiguous_owned(self):
        self.seed(['lorn','lorn']);self.code('REWARD_PARTICIPANT_AMBIGUOUS',self.entry)
    def test_ticket_template_mismatch(self):
        lorn,elia=self.seed(['lorn','elia']);e=self.entry();config=self.ticket(e);config['rewardParticipants']={'story.0-1.lorn':elia}
        with self.cn.txn() as db:db.execute('UPDATE battle_session SET reward_spec_json=? WHERE session_id=?',(json.dumps(config),e['sessionId']))
        self.code('REWARD_PARTICIPANT_CHANGED',lambda:self.settle(e));self.assertEqual(self.rolls(),0)
    def test_reject_client_seed_or_mapping(self):
        for field in ('rewardSeed','rewardParticipants','rewardReleaseSha256'):
            self.code('INVALID_REQUEST',lambda:self.repo.entry(self.a,{'requestId':req(),'scenarioId':SID,'expectedRevision':'1',field:'x'}))
    def test_version_switch_and_old_listener_reject(self):
        f=self.compile(studio.template(self.ctx));self.entry();self.assertRaises(ValueError,self.open,self.service(),f)
        self.assertRaises(ValueError,StorySettlementPreview,self.service());self.assertRaises(ValueError,create_server,self.cn)
        self.assertRaises(ValueError,StoryRewardReleasePreview,self.service(),reward_file=self.file,expected_sha='0'*64)
        s=self.service(name='default.db');StorySettlementPreview(s);self.assertRaises(ValueError,self.open,s)
    def test_tampered_ticket_sha(self):
        e=self.entry();config=self.ticket(e);config['rewardReleaseSha256']='0'*64
        with self.cn.txn() as db:db.execute('UPDATE battle_session SET reward_spec_json=? WHERE session_id=?',(json.dumps(config),e['sessionId']))
        self.code('REWARD_RELEASE_TICKET_MISMATCH',lambda:self.settle(e));self.assertEqual(self.rolls(),0)
    def test_rollback_stable_draw_then_concurrent(self):
        self.seed(['lorn']);e=self.entry();body=self.body(e);before=self.repo.progress(self.a);seen=[]
        def fault(*a):seen.append(a[-1]);raise RuntimeError('fault after settlement writes')
        with patch.object(self.repo,'_ticket_replay',return_value={'outcome':'victory'}),patch.object(self.repo,'_remember',side_effect=fault),self.assertRaises(RuntimeError):self.repo.settle(self.a,body)
        self.assertEqual(self.rolls(),0);self.assertEqual(before,self.repo.progress(self.a));self.repo=self.open(self.service())
        with patch.object(self.repo,'_ticket_replay',return_value={'outcome':'victory'}),ThreadPoolExecutor(max_workers=4) as ex:results=list(ex.map(lambda _:self.repo.settle(self.a,body),range(4)))
        self.assertTrue(all(r==results[0] for r in results));self.assertEqual(results[0]['rewardRelease'],seen[0]['rewardRelease']);self.assertEqual(self.rolls(),1)
    def test_repeat_empty_roll_and_defeat(self):
        for outcome in ('defeat','draw'):
            r=self.settle(self.entry(),outcome);self.assertEqual(r['rewardRelease']['assetLines'],[]);self.assertEqual(r['rewardRelease']['poolChoices'],[]);self.assertNotIn('rewardBatch',r)
        self.settle(self.entry());r=self.settle(self.entry());self.assertEqual(r['rewardRelease']['phase'],'repeat');self.assertNotIn('rewardBatch',r);self.assertEqual(self.rolls(),4)
    def test_forfeit_no_roll(self):
        e=self.entry();self.repo.forfeit(self.a,{'requestId':req(),'sessionId':e['sessionId']});self.assertEqual(self.rolls(),0)
    def test_global_separate_database(self):
        s=self.service('global');g=self.open(s);_,a=st.StoryTests.login(self,s,'alice');self.assertEqual(g.progress(a)['stateRevision'],'1');self.assertEqual(self.repo.progress(self.a)['stateRevision'],'1')
        self.code('BATTLE_NOT_FOUND',lambda:g.settle(a,self.body(self.entry())))
    def test_private_entropy_distinct(self):
        a=self.entry();self.repo.forfeit(self.a,{'requestId':req(),'sessionId':a['sessionId']});b=self.entry();self.assertNotEqual(self.ticket(a)['rewardSeed'],self.ticket(b)['rewardSeed'])
if __name__=='__main__':unittest.main()

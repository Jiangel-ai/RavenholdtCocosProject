"""DEV113 actual HTTP progression and client-state parity (isolated test DB)."""
import json, subprocess, unittest, hashlib
from tests import test_dev112_server as old
from server.src.online.dev113_repo import Dev113Repository,CONTENT,MANIFEST,APPROVAL
# Use the same loopback HTTP fixture and account setup as DEV112, without inheriting unrelated test cases.
class Dev113Test(unittest.TestCase):
    tearDown=old.Dev112Test.tearDown
    pid=old.Dev112Test.pid
    rev=old.Dev112Test.rev
    call=old.Dev112Test.call
    entry=old.Dev112Test.entry
    action=old.Dev112Test.action
    def setUp(self):
        old.Dev112Test.setUp(self)
        # Import via same package namespace as original fixture so ServiceError classes match.
        from online.dev113_repo import Dev113Repository
        self.new=Dev113Repository(self.s);self.s.dev113_repo=self.new
        self.s.story_repo=old.StoryRepository(self.s,old.ROOT/'assets/resources/story/story_catalog.json',acceptance_scenarios={'0-1':'story.0-1','0-2':'story.0-2'})
    def post(self,route,body,status=200,who=0):return self.call('/v1/dev113/'+route,body,who,status)
    def settle(self,t,step):return self.post('battle/settle',{'sessionId':t,'expectedStep':step,'requestId':old.rid()})
    def test_design_approved_pack_diff_only_version(self):
        p=json.loads(CONTENT.read_text());oldp=json.loads(old.CONTENT.read_text());self.assertNotEqual(p.pop('contentVersion'),oldp.pop('contentVersion'));self.assertEqual(p,oldp)
        a=json.loads(APPROVAL.read_text());self.assertEqual(a['packSha256'],hashlib.sha256(CONTENT.read_bytes()).hexdigest());self.assertEqual(a['approvedDecisions'],['J01','J02','J03','J04','J05','J06','J07']);self.assertFalse(a['productionEnabled'])
        with self.assertRaises(ValueError):old.BattleRepository(self.s,CONTENT,MANIFEST)
    def test_linear_full_campaign_and_isolation(self):
        self.assertEqual(self.call('/v1/story/authorize',{'nodeId':'0-2'},status=403),'STORY_NODE_LOCKED')
        self.assertEqual(self.call('/v1/story/authorize',{'nodeId':'0-1'})['scenarioId'],'story.0-1')
        self.assertEqual(self.post('battle/entry',{'requestId':old.rid(),'scenarioId':'story.0-2','expectedRevision':self.rev()},403),'BATTLE_STORY_LOCKED')
        before=self.s.player_state(self.a);e=self.entry();t=e['sessionId'];self.assertEqual(e['contentVersion'],'rh-v35-dev113-story-approved-1');self.assertFalse(e['previewOnly'])
        self.assertEqual(self.call('/v1/dev112/battle/active',status=409),'BATTLE_CONTENT_CHANGED')
        self.assertEqual(self.action(t,0,old.WIN[0],404,who=1),'BATTLE_NOT_FOUND')
        self.assertEqual(self.post('battle/settle',{'requestId':old.rid(),'sessionId':t,'expectedStep':0},409),'BATTLE_NOT_FINISHED')
        all_states=[e['battle']]
        for i,cmd in enumerate(old.WIN):
            last=self.action(t,i,cmd);all_states.append(last['battle'])
            if i==0:self.assertEqual(self.call('/v1/dev113/battle/active')['session']['battle'],last['battle'])
        self.assertEqual(last['battle']['outcome'],'victory');self.assertEqual(last['battle']['round'],2)
        body={'sessionId':t,'expectedStep':len(old.WIN),'requestId':old.rid()};result=self.post('battle/settle',body);self.assertEqual(result,self.post('battle/settle',body));self.assertEqual(result['credited'],{'accountItems':{},'fortressResources':{}});self.assertEqual(result['accountProgress'],{'level':2,'experience':0,'required':200,'awarded':100,'firstClear':True})
        self.assertEqual(self.post('battle/settle',{**body,'requestId':old.rid()},409),'BATTLE_NOT_ACTIVE');self.assertEqual(self.s.player_state(self.a)['progress']['activeNodeId'],'0-2');self.assertEqual(self.s.player_state(self.a)['progress']['clearedNodeIds'],['0-1']);self.assertEqual(self.call('/v1/story/authorize',{'nodeId':'0-2'})['scenarioId'],'story.0-2')
        self.assertEqual(self.call('/v1/story/authorize',{'nodeId':'0-2'},who=1,status=403),'STORY_NODE_LOCKED')
        seq=json.loads((old.ROOT/'tests/fixtures/dev112_story02_commands.json').read_text());e2=self.entry('story.0-2');t2=e2['sessionId'];states2=[e2['battle']]
        for i,cmd in enumerate(seq):last=self.action(t2,i,cmd);states2.append(last['battle'])
        self.assertEqual(last['battle']['outcome'],'victory');self.assertEqual(last['battle']['round'],4);second=self.settle(t2,len(seq));self.assertEqual(second['accountProgress'],{'level':2,'experience':100,'required':200,'awarded':100,'firstClear':True})
        self.assertEqual(self.s.player_state(self.a)['progress']['activeNodeId'],'1-1');self.assertEqual(self.s.player_state(self.a)['progress']['clearedNodeIds'],['0-1','0-2']);a=self.call('/v1/story/authorize',{'nodeId':'1-1'});self.assertFalse(a['battleReady']);self.assertIsNone(a['scenarioId'])
        self.assertEqual(self.call('/v1/story/authorize',{'nodeId':'1-2'},status=403),'STORY_NODE_LOCKED')
        # Old save cannot load against new content and client detached replay parity, each command.
        payload={'contentPath':str(CONTENT),'cases':[{'scenarioId':'story.0-1','commands':old.WIN,'states':all_states},{'scenarioId':'story.0-2','commands':seq,'states':states2}]}
        report=subprocess.check_output(['node','tests/run-dev113-parity.js'],input=json.dumps(payload),text=True,cwd=old.ROOT);self.assertIn('DEV113_PARITY_PASS',report)
        print(report.strip());out=old.ROOT/'tests/.build-reports/dev113';out.mkdir(parents=True,exist_ok=True);(out/'campaign.dev113.trace.json').write_text(json.dumps({'story01':{'commands':old.WIN,'round':2},'story02':{'commands':seq,'round':4},'progress':self.s.player_state(self.a)['progress'],'parity':report.strip(),'rewardPolicy':'isolated test database; authored account XP, no items, fortress resources or hero XP','accountProgress':second['accountProgress']},ensure_ascii=False,indent=2)+'\n')
    def test_account_xp_and_progress_rollback_then_repeat(self):
        e=self.entry();t=e['sessionId']
        for i,cmd in enumerate(old.WIN):self.action(t,i,cmd)
        body={'sessionId':t,'expectedStep':len(old.WIN),'requestId':old.rid()}
        original=self.new._settlement_extra
        def fail_after_xp(*args):
            original(*args);raise RuntimeError('injected settlement failure')
        self.new._settlement_extra=fail_after_xp
        self.post('battle/settle',body,500)
        self.new._settlement_extra=original
        self.assertEqual(self.s.player_state(self.a)['progress']['activeNodeId'],'0-1')
        self.assertEqual(self.call('/v1/story/catalog')['accountExperience'],{'level':1,'experience':0,'required':100})
        result=self.post('battle/settle',body);self.assertEqual(result['accountProgress']['awarded'],100)
        again=self.entry();t2=again['sessionId']
        for i,cmd in enumerate(old.WIN):self.action(t2,i,cmd)
        repeated=self.settle(t2,len(old.WIN));self.assertEqual(repeated['accountProgress'],{'level':2,'experience':20,'required':200,'awarded':20,'firstClear':False})
        self.assertEqual(self.s.player_state(self.a)['progress']['activeNodeId'],'0-2')
    def test_actual_client_online_ui(self):
        report=subprocess.run(['node','tests/run-dev113-online-ui.js'],input=json.dumps({'baseUrl':f'http://127.0.0.1:{self.server.server_address[1]}','token':self.tokens[0]}),text=True,cwd=old.ROOT,capture_output=True,timeout=90)
        self.assertEqual(report.returncode,0,report.stdout+'\n'+report.stderr);self.assertIn('DEV113_ONLINE_UI_PASS',report.stdout);print(report.stdout.strip())
    def test_opt_in_and_false_progress(self):
        self.s.dev113_repo=None;self.assertEqual(self.call('/v1/dev113/battle/active',status=404),'NOT_FOUND');self.s.dev113_repo=self.new
        self.cfg.allow_test_auth=False;self.assertEqual(self.call('/v1/dev113/battle/active',status=404),'NOT_FOUND');self.cfg.allow_test_auth=True
        with self.s.txn() as db:db.execute('UPDATE player_progress SET active_node_id=? WHERE player_id=?',('0-2',self.pid(db,self.a)))
        self.assertEqual(self.post('battle/entry',{'requestId':old.rid(),'scenarioId':'story.0-2','expectedRevision':self.rev()},403),'BATTLE_STORY_LOCKED')
        self.assertEqual(self.call('/v1/story/authorize',{'nodeId':'0-2'},status=403),'STORY_NODE_LOCKED')
if __name__=='__main__':unittest.main()

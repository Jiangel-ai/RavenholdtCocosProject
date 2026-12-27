"""Real HTTP failure/retry checks using hash-bound A04 traces, never synthetic outcomes."""
import hashlib
import http.client
import json
import tempfile
import threading
import unittest
from pathlib import Path
from uuid import uuid4

from verify_mainline_sample import ROOT, Runtime, load, FIXTURE, sha
from server.src.online.realm_boundary import Realm, realm_config
from server.src.online.account_service import AccountService
from server.src.online.http_server import DDL_BASE, DDL_P1A, DDL_P1B
from server.src.online.providers import CaptureSMS
from server.src.online.realm_server import create_server
from server.src.battle.story_settlement_v1 import StorySettlementPreview, RELEASE, PREFIX

EVIDENCE = 'docs/launch-management/mainline/sample-v1/sample-evidence.json'

def req():
    return str(uuid4())


def checked_traces():
    """Reuse commands only; the HTTP server must independently replay every prefix."""
    runtime = Runtime()
    runtime.verify_source()
    report = load(EVIDENCE)
    if report['productionApproved'] is not False or report['runtime'] != {
            'engineSha256': runtime.engine_sha, 'contentSha256': runtime.content_sha}:
        raise ValueError('stale candidate runtime evidence')
    for path, expected in report['sourceHashes'].items():
        if sha(path) != expected:
            raise ValueError('stale evidence source: ' + path)
    wins = load(FIXTURE)
    traces = {}
    for node in ('0-1', '0-2'):
        for suffix, outcome in [('win', 'victory'), ('loss', 'defeat')]:
            t = report['traces'][node + '-' + suffix]
            if t['synthetic'] is not False or t['node'] != node or t['terminal']['outcome'] != outcome:
                raise ValueError('non-original trace')
            if suffix == 'win' and t['commands'] != wins['story0'+node[-1]]['commands']:
                raise ValueError('victory fixture drift')
            if len(t['steps']) != len(t['commands'])+1 or not t['commands']:
                raise ValueError('trace length mismatch')
            traces[node + '-' + suffix] = t
    return traces


class MainlineTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.traces = checked_traces()

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.dbpath = Path(temp.name)/'cn.db'
        self.realm = Realm('cn')
        self.svc = self.make_service()
        self.repo = StorySettlementPreview(self.svc)
        self.token = self.svc.dev_login('dev','a04-sample')['accessToken']
        self.svc.bootstrap(self.svc.verify_access(self.token))
        self.start_listener()
        self.addCleanup(self.stop_listener)

    def make_service(self):
        cfg = realm_config(self.realm,self.dbpath,auth_secret='a'*48,phone_secret='b'*48,encryption_secret='c'*48,test_auth=True)
        cfg.content_release = RELEASE
        svc = AccountService(self.realm,cfg,CaptureSMS(),CaptureSMS())
        svc.setup(DDL_BASE,DDL_P1A,DDL_P1B)
        return svc

    def start_listener(self):
        self.server = create_server(self.svc,battle_preview=self.repo)
        self.thread = threading.Thread(target=self.server.serve_forever,daemon=True)
        self.thread.start()

    def stop_listener(self):
        if self.server is not None:
            self.server.shutdown()
            self.server.server_close()
            self.thread.join(5)
            self.server = None

    def restart(self):
        self.stop_listener()
        self.svc = self.make_service()
        self.repo = StorySettlementPreview(self.svc)
        self.start_listener()

    def call(self,path,body=None,status=200,error=None):
        c = http.client.HTTPConnection('127.0.0.1',self.server.server_address[1],timeout=20)
        try:
            c.request('GET' if body is None else 'POST',PREFIX+'/'+path,None if body is None else json.dumps(body),
                      {'Content-Type':'application/json','X-RH-Realm':self.realm.id,'Authorization':'Bearer '+self.token})
            response = c.getresponse()
            data = json.loads(response.read())
            self.assertEqual(response.status,status,data)
            if error is not None:
                self.assertEqual(data['msg'],error,data)
            return data['data'] if status==200 else data
        finally:
            c.close()

    def enter(self,node,status=200,error=None):
        return self.call('entry',{'requestId':req(),'scenarioId':'story.'+node,
                                 'expectedRevision':self.call('progress')['stateRevision']},status,error)

    def compare_battle(self,battle,expected):
        self.assertEqual(battle['outcome'],expected['outcome'])
        self.assertEqual(battle['round'],expected['round'])
        self.assertEqual(battle['pendingStory'],expected['pending'])
        self.assertEqual(battle['state']['battle']['roundEnds'],expected['roundEnds'])
        self.assertEqual(battle['state']['storyState']['counts'],expected['counts'])
        actual=[{k:u.get(k) for k in ('unitId','hp','position','storyPresence')} for u in battle['state']['battle']['units']]
        self.assertEqual(actual,expected['units'])

    def play(self,node,suffix,*,modal_checks=False):
        t=self.traces[node+'-'+suffix]
        commands=t['commands']
        e=self.enter(node)
        sid=e['sessionId']
        self.compare_battle(e['battle'],t['steps'][0])
        if modal_checks:
            for cmd in ({'type':'endHero','unitId':'story.0-2.lorn'},
                        {'type':'ackStory','presentationId':'s02-start-exit'}):
                self.call('action',{'requestId':req(),'sessionId':sid,'expectedStep':0,'command':cmd},409,'BATTLE_ILLEGAL_ACTION')
        for i,cmd in enumerate(commands):
            body={'requestId':req(),'sessionId':sid,'expectedStep':i,'command':cmd}
            a=self.call('action',body)
            self.assertEqual(a['step'],i+1)
            self.compare_battle(a['battle'],t['steps'][i+1])
            if i==0:
                self.assertEqual(a,self.call('action',body))
                if modal_checks:
                    self.call('action',{**body,'requestId':req(),'expectedStep':1},409,'BATTLE_ILLEGAL_ACTION')
        self.assertEqual(a['battle']['outcome'],t['terminal']['outcome'])
        b={'requestId':req(),'sessionId':sid,'expectedStep':len(commands)}
        r=self.call('settle',b)
        self.assertEqual(r,self.call('settle',b))
        self.assertEqual(r['outcome'],t['terminal']['outcome'])
        self.assertEqual(r['actionsHash'],hashlib.sha256(json.dumps(commands,sort_keys=True,separators=(',',':'),ensure_ascii=False).encode()).hexdigest())
        self.assertEqual(self.call('active'),{'session':None})
        self.call('settle',{**b,'requestId':req()},409,'BATTLE_NOT_ACTIVE')
        print(f'HTTP {node}-{suffix}: {len(commands)} actions, {r["outcome"]}, revision={r["stateRevision"]}',flush=True)
        return r,b

    def assert_loss_then_retry(self,node,nxt,*,modal_checks=False):
        before=self.call('progress')
        loss,b=self.play(node,'loss',modal_checks=modal_checks)
        after=self.call('progress')
        self.assertEqual(loss['accountProgress']['awarded'],0)
        self.assertFalse(loss['storyProgress']['firstClear'])
        self.assertEqual(loss['credited'],{'accountItems':{},'fortressResources':{}})
        self.assertEqual(loss['heroProgress'],[])
        self.assertNotIn('rewardBatch',loss)
        for k in ('activeNodeId','clearedNodeIds','accountProgress','availableScenarios','nextContentReady'):
            self.assertEqual(before[k],after[k])
        self.assertEqual(int(after['stateRevision']),int(before['stateRevision'])+1)
        self.enter(nxt,403 if nxt=='0-2' else 404,'BATTLE_STORY_LOCKED' if nxt=='0-2' else 'BATTLE_SCENARIO_UNKNOWN')
        self.restart()
        self.assertEqual(after,self.call('progress'))
        self.assertEqual(loss,self.call('settle',b))
        win,_=self.play(node,'win')
        self.assertNotEqual(win['sessionId'],loss['sessionId'])
        self.assertEqual(win['accountProgress']['awarded'],100)
        self.assertTrue(win['storyProgress']['firstClear'])
        self.assertEqual(self.call('progress')['activeNodeId'],nxt)

    def test_01_real_http_failure_retry(self):
        self.enter('0-2',403,'BATTLE_STORY_LOCKED')
        self.assert_loss_then_retry('0-1','0-2')
        p=self.call('progress')
        self.assertEqual(p['clearedNodeIds'],['0-1'])
        self.assertEqual(p['accountProgress'],{'level':2,'experience':0,'required':200})

    def test_02_real_http_failure_retry(self):
        self.play('0-1','win')  # real prerequisite, no database seeding
        self.assert_loss_then_retry('0-2','1-1',modal_checks=True)
        p=self.call('progress')
        self.assertEqual(p['clearedNodeIds'],['0-1','0-2'])
        self.assertFalse(p['nextContentReady'])
        self.assertEqual(p['accountProgress'],{'level':2,'experience':100,'required':200})
        self.enter('1-1',404,'BATTLE_SCENARIO_UNKNOWN')

if __name__=='__main__':
    unittest.main()

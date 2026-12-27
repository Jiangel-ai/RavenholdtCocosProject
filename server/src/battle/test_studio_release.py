"""A05 versioned publication tests; no art or external provider required."""
import copy
from contextlib import closing
import http.client
import json
import os
from pathlib import Path
import shutil
import tempfile
import threading
import unittest
from uuid import uuid4
import zipfile

from .studio_release import Store, open_preview, expected_studio_hashes, canonical, sha
from .runtime_v1 import Runtime, ARCHIVES, NAME, BUILD, ROOT, IllegalIntent
from .authority_v1 import PREFIX
from ..online.realm_boundary import realm_config
from ..online.realm_server import create_server
from ..online.providers import CaptureSMS

S='story.0-2'
def rid(): return str(uuid4())

class ReleaseTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory(); self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name);self.cn=Store(self.root/'store','cn');self.gl=Store(self.root/'store','global')
        self.runtime=Runtime(); self.servers=[];self.addCleanup(self.stop)
        p=self.runtime.pack();p['contentVersion']='rh-test-a05-story'
        self.bundle={'schemaVersion':1,'purpose':'LOCAL_STUDIO_RELEASE','productionEnabled':False,
                     'runtimeFiles':expected_studio_hashes(self.runtime),'storyPack':p,'trainingPack':copy.deepcopy(p),
                     'story':{'catalog':{},'scripts':{}},'mapRegistry':{s['id']:'fixture/map' for s in p['scenarios']},'scenarioManifest':{}}
    def stop(self):
        for s,t in self.servers:s.shutdown();s.server_close();t.join(5)
    def fixture(self,b=None):
        b=self.bundle if b is None else b; raw=canonical(b); folder=self.root/'studio'/sha(raw)
        if not folder.exists():
            folder.mkdir(parents=True);(folder/'release.json').write_bytes(raw)
            with zipfile.ZipFile(ARCHIVES/(NAME+'.zip')) as z:
                for n in expected_studio_hashes(self.runtime):
                    dst=folder/'runtime'/n;dst.parent.mkdir(parents=True,exist_ok=True);dst.write_bytes(z.read(BUILD+n))
        return folder
    def second(self):
        b=copy.deepcopy(self.bundle);b['storyPack']['contentVersion']='rh-test-a05-next-story';b['storyPack']['scenarios'][1]['turnMode']='faction';return self.fixture(b)
    def cfg(self,store,release):
        c=realm_config(store.realm,store.database(release),auth_secret='a'*48,phone_secret='b'*48,encryption_secret='c'*48,test_auth=True);c.content_release=release;return c
    def open(self,store,release):return open_preview(store,release,self.cfg(store,release),CaptureSMS())
    def listen(self,preview):
        s=create_server(preview.service,battle_preview=preview);t=threading.Thread(target=s.serve_forever,daemon=True);t.start();self.servers.append((s,t));return s.server_address[1]
    def login(self,preview,name='alice'):
        s=preview.service;t=s.dev_login('dev',name)['accessToken'];a=s.verify_access(t);s.bootstrap(a);return t,a
    def call(self,port,token,path,body=None,region='cn',status=200):
        with closing(http.client.HTTPConnection('127.0.0.1',port,timeout=20)) as c:
            c.request('GET' if body is None else 'POST',PREFIX+'/'+path,None if body is None else json.dumps(body),
                      {'Content-Type':'application/json','X-RH-Realm':region+'.local-test','Authorization':'Bearer '+token})
            r=c.getresponse();o=json.loads(r.read());self.assertEqual(r.status,status,o);return o['data'] if status==200 else o['msg']
    def entry(self,port,token,scenario=S):return self.call(port,token,'entry',{'requestId':rid(),'scenarioId':scenario,'expectedRevision':'1'})
    def test_stage_deterministic_and_not_active(self):
        f=self.fixture();a=self.cn.stage(f);self.assertEqual(a,self.cn.stage(f));self.assertIsNone(self.cn.active());self.assertEqual(a['candidateCounts']['scenarios'],2)
        self.assertEqual(a['engineSha256'],self.runtime.engine_sha);self.assertNotEqual(a['contentSha256'],self.runtime.content_sha)
        self.assertFalse(a['productionEnabled']);self.assertEqual(len(self.cn.status()['history']),1)
    def test_activate_requires_cas_and_confirmation(self):
        a=self.cn.stage(self.fixture())['id'];b=self.cn.stage(self.second())['id']
        with self.assertRaisesRegex(ValueError,'CONFIRM_REQUIRED'):self.cn.activate(a,None)
        self.cn.activate(a,None,True)
        with self.assertRaisesRegex(ValueError,'ACTIVE_RELEASE_CHANGED'):self.cn.activate(b,None,True)
        self.cn.activate(b,a,True);self.cn.activate(a,b,True);self.assertEqual(Store(self.root/'store','cn').active(),a)
        self.assertEqual(len(self.cn.status()['history']),2)
    def test_source_content_tamper(self):
        f=self.fixture();(f/'release.json').write_bytes(b'{}')
        with self.assertRaisesRegex(ValueError,'STUDIO_RELEASE_HASH_MISMATCH'):self.cn.stage(f)
    def test_runtime_tamper_and_missing_file(self):
        f=self.fixture();p=next((f/'runtime').rglob('*.js'));raw=p.read_bytes();p.write_bytes(raw+b'//tamper')
        with self.assertRaisesRegex(ValueError,'STUDIO_RUNTIME_FILE_MISMATCH'):self.cn.stage(f)
        p.unlink()
        with self.assertRaisesRegex(ValueError,'STUDIO_RUNTIME_FILE_MISMATCH'):self.cn.stage(f)
    def test_invalid_release_and_frozen_rules(self):
        for key in ('formation','formationId','skillReplacement','formSwitch','followup','pursuit'):
            with self.subTest(key=key):
                b=copy.deepcopy(self.bundle);b['storyPack']['skills'][0][key]=True
                with self.assertRaisesRegex(ValueError,'FROZEN_MECHANISM'):self.cn.stage(self.fixture(b))
        b=copy.deepcopy(self.bundle);b['storyPack']['skills'][0]['steps'][0]['combatPhase']='FOLLOWUP'
        with self.assertRaisesRegex(ValueError,'FOLLOWUP_DISABLED'):self.cn.stage(self.fixture(b))
        b=copy.deepcopy(self.bundle);b['productionEnabled']=True
        with self.assertRaisesRegex(ValueError,'NOT_LOCAL_STUDIO_RELEASE'):self.cn.stage(self.fixture(b))
    def test_engine_validation_rejects_bad_content(self):
        b=copy.deepcopy(self.bundle);b['storyPack']['scenarios'][0]['width']=-1
        with self.assertRaises(IllegalIntent):self.cn.stage(self.fixture(b))
        self.assertEqual(self.cn.status()['history'],[])
    def test_unfixed_blue_unit_rejected(self):
        b=copy.deepcopy(self.bundle);b['storyPack']['scenarios'][0]['storyRules']['fixedUnitIds']=[]
        with self.assertRaisesRegex(ValueError,'ONLY_FIXED_STORY_ROSTER'):self.cn.stage(self.fixture(b))
    def test_archive_tamper_and_path_traversal(self):
        a=self.cn.stage(self.fixture())['id'];p=self.cn.root/'versions'/a/'authority.zip';p.write_bytes(p.read_bytes()+b'bad')
        with self.assertRaisesRegex(ValueError,'AUTHORITY_ARCHIVE_MISMATCH'):self.cn.activate(a,None,True)
        self.assertIn('error',self.cn.status()['history'][0]);self.assertIsNone(self.cn.active())
        with self.assertRaisesRegex(ValueError,'INVALID_RELEASE_ID'):self.cn.load('../escape')
    def test_region_and_copy_database_rejected(self):
        a=self.cn.stage(self.fixture())['id'];g=self.gl.stage(self.fixture())['id'];self.assertNotEqual(a,g)
        shutil.copytree(self.cn.root/'versions'/a,self.gl.root/'versions'/a)
        with self.assertRaisesRegex(ValueError,'RELEASE_MANIFEST_MISMATCH'):self.gl.load(a)
        b=self.cn.stage(self.second())['id'];p=self.open(self.cn,a);self.login(p)
        # Use SQLite backup so WAL is included, then refuse the copied release DB.
        import sqlite3
        with closing(sqlite3.connect(self.cn.database(a))) as src, closing(sqlite3.connect(self.cn.database(b))) as dst:src.backup(dst)
        before=sha(self.cn.database(b).read_bytes())
        with self.assertRaisesRegex(ValueError,'PREVIEW_DATABASE_RELEASE_MISMATCH'):self.open(self.cn,b)
        self.assertEqual(sha(self.cn.database(b).read_bytes()),before)
    def test_export_verified_snapshot(self):
        a=self.cn.stage(self.fixture())['id'];out=self.root/'export';self.cn.export(a,out)
        m=json.loads((out/'manifest.json').read_bytes());self.assertFalse(m['visualAssetsIncluded']);self.assertFalse(m['productionEnabled'])
        self.assertEqual(m['contentSha256'],sha((out/'story-battles.json').read_bytes()))
        self.assertEqual(m['exportFiles'],{p.name:sha(p.read_bytes()) for p in out.iterdir() if p.name!='manifest.json'})
        with self.assertRaisesRegex(ValueError,'EXPORT_DESTINATION_EXISTS'):self.cn.export(a,out)
    def test_http_switch_rollback_preserves_old_battle_and_no_rewards(self):
        a=self.cn.stage(self.fixture())['id'];b=self.cn.stage(self.second())['id'];self.cn.activate(a,None,True)
        old=self.open(self.cn,a);port=self.listen(old);token,account=self.login(old);before=old.service.player_state(account)
        e=self.entry(port,token);self.assertEqual(e['studioTestReleaseId'],a);self.assertEqual(e['battle']['turnMode'],'alternating')
        self.cn.activate(b,a,True);new=self.open(self.cn,b);nport=self.listen(new);ntoken,naccount=self.login(new)
        drain_token,_=self.login(old,'drain');self.call(port,drain_token,'entry',{'requestId':rid(),'scenarioId':S,'expectedRevision':'1'},status=409)
        self.call(nport,token,'active',status=401);n=self.entry(nport,ntoken);self.assertEqual(n['battle']['turnMode'],'faction');self.assertNotEqual(e['contentSha256'],n['contentSha256'])
        commands=json.loads((ROOT/'tests/fixtures/dev112_story02_commands.json').read_text())
        for i,cmd in enumerate(commands):
            result=self.call(port,token,'action',{'sessionId':e['sessionId'],'requestId':rid(),'expectedStep':i,'command':cmd})
        self.assertEqual(result['battle']['outcome'],'victory')
        # Re-open the old listener while the new release is still active.
        restored=self.open(self.cn,a);rport=self.listen(restored)
        self.assertEqual(self.cn.active(),b);self.assertEqual(self.call(rport,token,'active')['session']['battle'],result['battle'])
        self.cn.activate(a,b,True)
        body={'sessionId':e['sessionId'],'requestId':rid(),'expectedStep':len(commands)}
        settle=self.call(rport,token,'settle',body);self.assertEqual(settle,self.call(rport,token,'settle',body));self.assertEqual(settle['studioTestReleaseId'],a)
        self.assertEqual(settle['credited'],{'accountItems':{},'fortressResources':{}});self.assertEqual(restored.service.player_state(account),before)
        self.assertEqual(self.call(nport,ntoken,'active')['session']['sessionId'],n['sessionId'])
        late_token,_=self.login(new,'late');self.call(nport,late_token,'entry',{'requestId':rid(),'scenarioId':S,'expectedRevision':'1'},status=409)
    def test_new_entry_activation_gate_and_cached_retry(self):
        a=self.cn.stage(self.fixture())['id'];b=self.cn.stage(self.second())['id']
        p=self.open(self.cn,a);port=self.listen(p);token,_=self.login(p)
        body={'requestId':rid(),'scenarioId':S,'expectedRevision':'1'}
        self.call(port,token,'entry',body,status=409)
        self.cn.activate(a,None,True);receipt=self.call(port,token,'entry',body)
        self.cn.activate(b,a,True);self.assertEqual(self.call(port,token,'entry',body),receipt)
        self.assertEqual(self.call(port,token,'active')['session']['sessionId'],receipt['sessionId'])
    def test_cross_region_http(self):
        a=self.cn.stage(self.fixture())['id'];g=self.gl.stage(self.fixture())['id'];self.cn.activate(a,None,True);self.gl.activate(g,None,True);cn=self.open(self.cn,a);gl=self.open(self.gl,g);cp=self.listen(cn);gp=self.listen(gl);ct,_=self.login(cn);gt,_=self.login(gl)
        self.call(gp,ct,'active',region='global',status=401);self.call(gp,gt,'active',region='cn',status=403)
        self.assertEqual(self.call(cp,ct,'active'),{'session':None});self.assertEqual(self.call(gp,gt,'active',region='global'),{'session':None})
    @unittest.skipUnless(os.getenv('RH_A05_STUDIO_FIXTURE'),'requires actual joint-release folder; see README')
    def test_real_studio_joint_release(self):
        a=self.cn.stage(os.environ['RH_A05_STUDIO_FIXTURE'])['id'];self.cn.activate(a,None,True);m,r,_=self.cn.load(a);self.assertTrue(m['rulesChangedFromA02'])
        traces=json.loads((ROOT/'reference/RH35_DEV113_DOCS/campaign.dev113.trace.json').read_text())
        preview=self.open(self.cn,a);port=self.listen(preview);token,account=self.login(preview);before=preview.service.player_state(account)
        for sid,key in [('story.0-1','story01'),('story.0-2','story02')]:
            e=self.entry(port,token,sid);commands=traces[key]['commands'];self.assertEqual(e['contentSha256'],r.content_sha)
            for i,cmd in enumerate(commands):result=self.call(port,token,'action',{'sessionId':e['sessionId'],'requestId':rid(),'expectedStep':i,'command':cmd})
            self.assertEqual(result['battle']['outcome'],'victory');self.assertEqual(result['battle']['round'],traces[key]['round'])
            self.call(port,token,'settle',{'sessionId':e['sessionId'],'requestId':rid(),'expectedStep':len(commands)})
        self.assertEqual(preview.service.player_state(account),before)

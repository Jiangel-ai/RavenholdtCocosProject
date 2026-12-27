"""A03 client -> real local HTTP candidate; synthetic OTP capture stays in the test process.
Run after tsc -p tests/tsconfig.view-run.json. No real player or network provider.
"""
import http.client
import json
import subprocess
import tempfile
import threading
import unittest
from pathlib import Path
from server.src.online.realm_boundary import Realm, realm_config
from server.src.online.account_service import AccountService
from server.src.online.http_server import DDL_BASE, DDL_P1A, DDL_P1B
from server.src.online.providers import CaptureSMS
from server.src.online.realm_server import create_server
from server.src.online.test_realm_boundary import signals
from server.src.battle.story_settlement_v1 import StorySettlementPreview, RELEASE, PREFIX

ROOT=Path(__file__).resolve().parents[1]
ORIGIN='http://localhost:7456'
class Capture(CaptureSMS):
    def __init__(self,file): super().__init__();self.file=file
    def send_code(self,address,code,purpose):
        # Synthetic test data only; never placed in server routes/logs or patch.
        self.file.write_text(code,encoding='ascii')

class A03Preview(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory();self.addCleanup(tmp.cleanup);self.root=Path(tmp.name)
        self.services={};self.previews={};self.servers={}
        for region in ('cn','global'):
            r=Realm(region);cfg=realm_config(r,self.root/(region+'.db'),auth_secret='a'*48,phone_secret='b'*48,encryption_secret='c'*48,test_auth=True);cfg.content_release=RELEASE
            s=AccountService(r,cfg,Capture(self.root/(region+'-phone.txt')),Capture(self.root/(region+'-email.txt')));s.setup(DDL_BASE,DDL_P1A,DDL_P1B);p=StorySettlementPreview(s)
            h=create_server(s,battle_preview=p,browser_origin=ORIGIN);t=threading.Thread(target=h.serve_forever,daemon=True);t.start()
            self.addCleanup(h.server_close);self.addCleanup(h.shutdown)
            self.services[region]=s;self.previews[region]=p;self.servers[region]=h
    def request(self,method,path,headers):
        c=http.client.HTTPConnection('127.0.0.1',self.servers['cn'].server_address[1],timeout=5)
        try:c.request(method,path,headers=headers);r=c.getresponse();return r.status,dict(r.getheaders()),r.read()
        finally:c.close()
    def test_explicit_browser_origin_only(self):
        hs={'Origin':ORIGIN,'Access-Control-Request-Method':'GET','Access-Control-Request-Headers':'X-RH-Realm,Authorization,Content-Type'}
        status,h,_=self.request('OPTIONS',PREFIX+'/progress',hs);self.assertEqual(status,204);self.assertEqual(h['Access-Control-Allow-Origin'],ORIGIN);self.assertIn('X-RH-Realm',h['Access-Control-Allow-Headers']);self.assertNotIn('Access-Control-Allow-Credentials',h)
        self.assertEqual(self.request('OPTIONS',PREFIX+'/progress',{**hs,'Origin':'https://example.org'})[0],403)
        self.assertEqual(self.request('OPTIONS',PREFIX+'/progress',{**hs,'Access-Control-Request-Headers':'X-Fake'})[0],403)
        self.assertEqual(self.request('OPTIONS','/v1/unconfigured',hs)[0],403)
        self.assertEqual(self.request('GET','/v1/realm',{'Origin':'https://example.org'})[0],403)
        self.assertEqual(self.request('GET','/v1/realm',{'Origin':ORIGIN,'X-RH-Realm':'global.local-test'})[0],403)
        self.assertEqual(self.request('GET','/v1/realm',{})[0],200)
        for origin in ('*','https://localhost:7456','http://example.org:7456','http://localhost:65536','http://localhost:7456/a'):
            with self.assertRaises(ValueError):create_server(self.services['cn'],battle_preview=self.previews['cn'],browser_origin=origin)
        with self.assertRaises(ValueError):create_server(self.services['cn'],browser_origin=ORIGIN)
    def test_real_client(self):
        cfg={r:'http://127.0.0.1:'+str(h.server_address[1]) for r,h in self.servers.items()};cfg.update(capture=str(self.root),signals=signals('a03-native-test'))
        run=subprocess.run(['node',str(ROOT/'tests/run-a03-story-preview.js')],input=json.dumps(cfg),text=True,capture_output=True,cwd=ROOT,timeout=150)
        print(run.stdout,end='');self.assertEqual(run.returncode,0,run.stderr);self.assertIn('A03_REAL_HTTP_OK',run.stdout)
if __name__=='__main__':unittest.main()

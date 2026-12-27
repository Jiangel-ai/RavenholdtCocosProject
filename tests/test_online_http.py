import http.client
import json
import sys
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from cryptography.fernet import Fernet

BASE=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(BASE/'server'/'src'))
from online.service import OnlineService,Config
from online.providers import CaptureSMS
from online.http_server import Handler
from test_online_identity import signals

SQL=BASE/'server'/'src'/'db'
class TestHTTP(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp=tempfile.TemporaryDirectory()
        cls.sms=CaptureSMS()
        cls.cfg=Config(db_path=str(Path(cls.tmp.name)/'http.sqlite3'),
           pepper='P'*50,phone_key='Q'*50,encryption_key=Fernet.generate_key().decode(),
           allow_test_auth=True)
        cls.s=OnlineService(cls.cfg,cls.sms)
        cls.s.setup(BASE/'tests'/'fixtures'/'sqlite_schema_baseline.sql',
                    SQL/'p1a_sqlite.sql',SQL/'p1b_identity_sqlite.sql')
        Handler.service=cls.s
        cls.http=ThreadingHTTPServer(('127.0.0.1',0),Handler)
        cls.thread=threading.Thread(target=cls.http.serve_forever,daemon=True)
        cls.thread.start()
        cls.port=cls.http.server_address[1]
    @classmethod
    def tearDownClass(cls):
        cls.http.shutdown();cls.http.server_close();cls.thread.join(timeout=5);cls.tmp.cleanup()
    def call(self,method,path,body=None,token=None):
        conn=http.client.HTTPConnection('127.0.0.1',self.port,timeout=10)
        headers={'Content-Type':'application/json'}
        if token:headers['Authorization']='Bearer '+token
        conn.request(method,path,body=json.dumps(body).encode() if body is not None else None,headers=headers)
        r=conn.getresponse();raw=r.read()
        self.assertEqual(r.getheader('Cache-Control'),'no-store')
        conn.close();return r.status,json.loads(raw)
    def test_account_bootstrap_and_sdk_fails_closed(self):
        status,res=self.call('GET','/v1/player/state')
        self.assertEqual(status,401)
        status,res=self.call('POST','/v1/auth/sdk/exchange',{'sdkProof':'not-valid'})
        self.assertEqual(status,501)
        status,res=self.call('POST','/v1/dev/test-login',{'provider':'dev','subject':'http-user'})
        self.assertEqual(status,200)
        token=res['data']['accessToken']
        status,res=self.call('POST','/v1/player/bootstrap',{},token)
        self.assertEqual(status,200)
        self.assertTrue(res['data']['isNew'])
        status,res=self.call('GET','/v1/player/state',token=token)
        self.assertEqual(status,200);self.assertEqual(res['data']['stateRevision'],'1')
        status,res=self.call('POST','/v1/fortress/upgrade',{'cmd':{'kind':'upgrade'}},token)
        self.assertEqual(status,501)
        status,res=self.call('POST','/v1/auth/sms/request',{'purpose':'password_reset','phoneE164':'+8613800000001'})
        self.assertEqual(status,501)
    def test_phone_binding_over_http(self):
        _,auth=self.call('POST','/v1/dev/test-login',{'provider':'dev','subject':'phone-bind-http'})
        token=auth['data']['accessToken']
        phone='+8613811122233'
        stat,res=self.call('POST','/v1/auth/sms/request',{'purpose':'bind','phoneE164':phone},token)
        self.assertEqual(stat,202)
        code=self.sms.sent[-1]['code']
        stat,res=self.call('POST','/v1/account/phone/bind',{'phoneE164':phone,'code':code},token)
        self.assertEqual(stat,200)
        stat,res=self.call('POST','/v1/auth/sms/request',{'purpose':'login','phoneE164':phone})
        self.assertEqual(stat,202)
        code=self.sms.sent[-1]['code']
        stat,res=self.call('POST','/v1/auth/phone/login',
             {'phoneE164':phone,'code':code,'device':signals('http-device')})
        self.assertEqual(stat,200)
        self.assertIn('refreshToken',res['data'])
        stat,res=self.call('GET','/v1/account/device/list',token=res['data']['accessToken'])
        self.assertEqual(stat,200); self.assertEqual(len(res['data']['devices']),1)

if __name__=='__main__': unittest.main()

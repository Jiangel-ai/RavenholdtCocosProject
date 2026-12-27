"""P1-B2 genuine localhost HTTP roundtrip and authentication boundary."""
import json
import threading
import unittest
import uuid
from http.server import ThreadingHTTPServer
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from online.http_server import Handler
import test_p1b2_fortress as fortress_tests

# Define a separate test class using setup/teardown helpers without collecting inherited tests.
class TestHTTP(unittest.TestCase):
    def setUp(self):
        self.harness=fortress_tests.TestFortressTransactions('test_locked_and_no_implicit_dev_initial_snapshot')
        self.harness.setUp()
        Handler.service=self.harness.s
        self.web=ThreadingHTTPServer(('127.0.0.1',0),Handler)
        self.thread=threading.Thread(target=self.web.serve_forever,daemon=True)
        self.thread.start()
        self.url='http://127.0.0.1:%s'%self.web.server_address[1]
        self.token=self.harness.s.dev_login('dev','alpha')['accessToken']
    def tearDown(self):
        self.web.shutdown();self.web.server_close();self.thread.join(timeout=3)
        self.harness.tearDown()
    def call(self,path,body=None,token=None):
        headers={'Authorization':'Bearer '+(token or self.token),'Content-Type':'application/json'}
        req=Request(self.url+path,method='POST' if body is not None else 'GET',
                    headers=headers,data=json.dumps(body).encode('utf8') if body is not None else None)
        try:
            with urlopen(req,timeout=3) as r:return r.status,json.load(r)
        except HTTPError as err:return err.code,json.load(err)
    def test_http_auth_lock_mutations_replay(self):
        s=self.harness.s
        status,first=self.call('/v1/player/state')
        self.assertEqual(status,200)
        self.assertIsNone(first['data']['fortressSnapshot'])
        self.assertEqual(self.call('/v1/fortress/snapshot')[0],403)
        self.harness.unlock_and_provision(self.harness.a)
        status,snapshot=self.call('/v1/fortress/snapshot')
        self.assertEqual(status,200)
        self.assertEqual(snapshot['data']['snapshot']['fortress']['level'],1)
        self.assertEqual(self.call('/v1/fortress/snapshot',token='invalid-token-xxxxxxxxxxxxxxxxxxxxxxx')[0],401)
        rev=snapshot['data']['stateRevision'];rid=str(uuid.uuid4())
        body={'requestId':rid,'expectedRevision':rev,
              'expectedContentVersion':self.harness.content['version'],
              'cmd':{'kind':'upgrade','buildingId':'HL01'}}
        status,resp=self.call('/v1/fortress/upgrade',body)
        self.assertEqual(status,200)
        self.assertEqual(resp['code'],0)
        self.assertEqual(resp['data']['stateRevision'],str(int(rev)+1))
        self.assertEqual(self.call('/v1/fortress/upgrade',body)[1]['data']['replayed'],True)
        invalid={**body,'cmd':{'kind':'upgrade','buildingId':'PR01'}}
        status,conflict=self.call('/v1/fortress/upgrade',invalid)
        self.assertEqual(status,409)
        self.assertEqual(conflict['code'],2023)
        status,state=self.call('/v1/player/state')
        self.assertEqual(status,200)
        self.assertEqual(state['data']['stateRevision'],str(int(rev)+1))
        self.assertEqual(len(state['data']['fortressSnapshot']['buildQueue']),1)
        self.assertEqual(self.call('/v1/fortress/upgrade',body,token='x'*50)[0],401)

if __name__=='__main__': unittest.main()

"""Real HTTP P2 end-to-end with bearer, V11 steps and single atomic award."""
import http.client
import json
import sys
import tempfile
import threading
import unittest
import uuid
from http.server import ThreadingHTTPServer
from pathlib import Path
from cryptography.fernet import Fernet

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'server'/'src'))
from online.service import OnlineService,Config
from online.providers import CaptureSMS
from online.http_server import Handler
from online.battle_repo import BattleRepository

SQL=ROOT/'server'/'src'/'db'
WIN=json.loads((ROOT/'tests/fixtures/p2_lab_victory_commands.json').read_text())

class P2HttpTest(unittest.TestCase):
 def setUp(self):
    self.tmp=tempfile.TemporaryDirectory()
    cfg=Config(db_path=str(Path(self.tmp.name)/'p2.sqlite3'),pepper='x'*45,
       phone_key='y'*45,encryption_key=Fernet.generate_key().decode(),allow_test_auth=True)
    self.s=OnlineService(cfg,CaptureSMS())
    self.s.setup(SQL/'sqlite_schema.sql',SQL/'p1a_sqlite.sql',SQL/'p1b_identity_sqlite.sql',
                 SQL/'p1b2_fortress_sqlite.sql',SQL/'p1b2c_content_sqlite.sql',SQL/'p2_battle_sqlite.sql')
    self.s.battle_repo=BattleRepository(self.s,ROOT/'assets/resources/v11packs/playtest-tactical.json',
                    ROOT/'server/src/battle/scenarios.dev.json')
    Handler.service=self.s;Handler.allowed_dev_cors_origin=None
    self.httpd=ThreadingHTTPServer(('127.0.0.1',0),Handler)
    self.thread=threading.Thread(target=self.httpd.serve_forever,daemon=True);self.thread.start()
    self.host,self.port=self.httpd.server_address
    self.token=None
 def tearDown(self):
    self.httpd.shutdown();self.httpd.server_close();self.thread.join(timeout=5);self.tmp.cleanup()
 def req(self,method,path,data=None):
    con=http.client.HTTPConnection(self.host,self.port,timeout=20)
    headers={'Content-Type':'application/json'}
    if self.token:headers['Authorization']='Bearer '+self.token
    con.request(method,path,body=json.dumps(data) if data is not None else None,headers=headers)
    resp=con.getresponse();payload=json.loads(resp.read());status=resp.status;con.close()
    return status,payload
 def test_full_http_battle_victory_and_replay(self):
    status,data=self.req('GET','/v1/battle/active')
    self.assertEqual(status,401)
    status,data=self.req('POST','/v1/dev/test-login',{'provider':'dev','subject':'p2-http-player'})
    self.assertEqual(status,200);self.token=data['data']['accessToken']
    self.assertEqual(self.req('POST','/v1/player/bootstrap',{})[0],200)
    with self.s.txn() as db:
        player=db.execute('SELECT player_id FROM player_profile').fetchone()[0]
        for instance,template in [('guardian.1','guardian'),('mage.1','mage')]:
            now=self.s.now()
            db.execute('INSERT INTO player_hero(hero_instance_id,player_id,hero_template_id,obtained_by,obtained_at,updated_at) '
                       'VALUES(?,?,?,?,?,?)',(instance,player,template,'test_fixture',now,now))
    st=self.req('GET','/v1/player/state')[1]['data']
    body={'requestId':str(uuid.uuid4()),'scenarioId':'scenario.v11-lab',
          'expectedRevision':st['stateRevision']}
    status,enter=self.req('POST','/v1/battle/entry',body)
    self.assertEqual(status,200);ticket=enter['data']['sessionId']
    self.assertEqual(self.req('POST','/v1/battle/entry',body)[1]['data'],enter['data'])
    self.assertEqual(self.req('GET','/v1/battle/active')[1]['data']['session']['sessionId'],ticket)
    bad=self.req('POST','/v1/battle/settle',{'sessionId':ticket,'requestId':str(uuid.uuid4()),
                   'expectedStep':0,'outcome':'victory','rewards':{'dev.battle.token':999}})
    self.assertEqual(bad[0],400)
    for i,cmd in enumerate(WIN):
        action={'sessionId':ticket,'requestId':str(uuid.uuid4()),'expectedStep':i,'command':cmd}
        status,ack=self.req('POST','/v1/battle/action',action)
        self.assertEqual(status,200,(i,ack))
    self.assertEqual(ack['data']['battle']['outcome'],'victory')
    settle={'sessionId':ticket,'requestId':str(uuid.uuid4()),'expectedStep':len(WIN)}
    status,receipt=self.req('POST','/v1/battle/settle',settle)
    self.assertEqual(status,200);self.assertEqual(receipt['data']['credited']['accountItems']['dev.battle.token'],3)
    self.assertEqual(self.req('POST','/v1/battle/settle',settle)[1]['data'],receipt['data'])
    self.assertEqual(self.req('GET','/v1/player/state')[1]['data']['inventory']['account'],
                     [{'itemId':'dev.battle.token','quantity':3}])
    self.assertEqual(self.req('GET','/v1/battle/active')[1]['data']['session'],None)

if __name__=='__main__':unittest.main()

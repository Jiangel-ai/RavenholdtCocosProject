"""P2-B story unlock catalog: current+cleared only, never client-side saves."""
import json
import http.client
import threading
from http.server import ThreadingHTTPServer
import sys
import tempfile
import unittest
from pathlib import Path
from cryptography.fernet import Fernet

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'server'/'src'))
from online.service import Config, OnlineService, ServiceError
from online.providers import CaptureSMS
from online.story_repo import StoryRepository
from online.http_server import Handler

class StoryGateTest(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        cfg=Config(db_path=str(Path(self.tmp.name)/'story.sqlite'),pepper='X'*40,
             phone_key='Y'*40,encryption_key=Fernet.generate_key().decode(),allow_test_auth=True)
        self.s=OnlineService(cfg,CaptureSMS(),clock=lambda:1795310000000)
        sql=ROOT/'server/src/db'
        self.s.setup(sql/'sqlite_schema.sql',sql/'p1a_sqlite.sql',sql/'p1b_identity_sqlite.sql',
                     sql/'p1b2_fortress_sqlite.sql',sql/'p1b2c_content_sqlite.sql',
                     sql/'p2_battle_sqlite.sql')
        self.repo=StoryRepository(self.s,ROOT/'assets/resources/story/story_catalog.json')
        self.a=self.s.verify_access(self.s.dev_login('dev','p2b-story-alpha')['accessToken'])
        self.b=self.s.verify_access(self.s.dev_login('dev','p2b-story-beta')['accessToken'])
        self.s.bootstrap(self.a);self.s.bootstrap(self.b)
    def tearDown(self):self.tmp.cleanup()
    def test_42_sections_canonical_metadata(self):
        catalog=self.repo.catalog_for(self.a)
        self.assertEqual([len(c['sections']) for c in catalog['books'][0]['chapters']],
                         [2,3,2,6,7,7,7,8])
        self.assertEqual(catalog['books'][0]['chapters'][0]['sections'][0]['title'],'旧驿道的求救')
        self.assertEqual(catalog['books'][0]['chapters'][0]['sections'][0]['status'],'current')
        self.assertEqual(catalog['books'][0]['chapters'][0]['sections'][1]['status'],'locked')
        self.assertFalse(catalog['books'][0]['chapters'][0]['sections'][0]['battleReady'])
    def test_only_cleared_and_current_are_authorized(self):
        self.assertEqual(self.repo.authorize(self.a,'0-1')['status'],'current')
        with self.assertRaises(ServiceError) as ctx:self.repo.authorize(self.a,'0-2')
        self.assertEqual(ctx.exception.code,'STORY_NODE_LOCKED')
        with self.s.txn() as db:
            p=db.execute('SELECT player_id FROM player_profile WHERE account_id=?',(self.a,)).fetchone()[0]
            db.execute('INSERT INTO player_story_clear(player_id,node_id,first_cleared_at) VALUES(?,?,?)',(p,'0-1',self.s.now()))
            db.execute('UPDATE player_progress SET active_node_id=? WHERE player_id=?',('0-2',p))
        self.assertEqual(self.repo.authorize(self.a,'0-1')['status'],'cleared')
        self.assertEqual(self.repo.authorize(self.a,'0-2')['status'],'current')
        self.assertEqual(self.repo.authorize(self.b,'0-1')['status'],'current')
        with self.assertRaises(ServiceError):self.repo.authorize(self.b,'0-2')
        self.assertEqual(self.s.player_state(self.a)['progress']['activeNodeId'],'0-2')
        self.assertEqual(self.s.player_state(self.a)['progress']['clearedNodeIds'],['0-1'])
    def test_invalid_input_not_authorized(self):
        for value in ('9-1','0-1 OR 1=1','',None):
            with self.assertRaises(ServiceError) as ctx:self.repo.authorize(self.a,value)
            self.assertEqual(ctx.exception.code,'STORY_NODE_UNKNOWN')
    def test_real_http_story_catalog_and_authorize(self):
        self.s.story_repo=self.repo
        Handler.service=self.s
        Handler.allowed_dev_cors_origin=None
        server=ThreadingHTTPServer(('127.0.0.1',0),Handler)
        thread=threading.Thread(target=server.serve_forever,daemon=True)
        thread.start()
        token_a=self.s.dev_login('dev','p2b-story-alpha')['accessToken']
        token_b=self.s.dev_login('dev','p2b-story-beta')['accessToken']
        def query(method,path,token=None,data=None):
            conn=http.client.HTTPConnection('127.0.0.1',server.server_address[1],timeout=6)
            headers={'Content-Type':'application/json'}
            if token:headers['Authorization']='Bearer '+token
            try:
                conn.request(method,path,headers=headers,body=json.dumps(data) if data is not None else None)
                response=conn.getresponse()
                return response.status,json.loads(response.read())
            finally:conn.close()
        try:
            self.assertEqual(query('GET','/v1/story/catalog')[0],401)
            code,all_a=query('GET','/v1/story/catalog',token_a)
            self.assertEqual(code,200)
            self.assertEqual(all_a['data']['activeNodeId'],'0-1')
            self.assertEqual(query('POST','/v1/story/authorize',token_a,{'nodeId':'0-2'})[0],403)
            ok,result=query('POST','/v1/story/authorize',token_a,{'nodeId':'0-1'})
            self.assertEqual(ok,200)
            self.assertEqual(result['data']['status'],'current')
            with self.s.txn() as db:
                player=db.execute('SELECT player_id FROM player_profile WHERE account_id=?',(self.a,)).fetchone()[0]
                db.execute('INSERT INTO player_story_clear(player_id,node_id,first_cleared_at) VALUES(?,?,?)',
                          (player,'0-1',self.s.now()))
                db.execute('UPDATE player_progress SET active_node_id=? WHERE player_id=?',('0-2',player))
            _,after=query('GET','/v1/story/catalog',token_a)
            self.assertEqual(after['data']['books'][0]['chapters'][0]['sections'][0]['status'],'cleared')
            self.assertEqual(after['data']['books'][0]['chapters'][0]['sections'][1]['status'],'current')
            self.assertEqual(query('POST','/v1/story/authorize',token_a,{'nodeId':'0-1'})[0],200)
            self.assertEqual(query('POST','/v1/story/authorize',token_b,{'nodeId':'0-2'})[0],403)
        finally:
            server.shutdown();server.server_close();thread.join(timeout=5)
    def test_script_versions_and_source_notes(self):
        cat=json.loads((ROOT/'assets/resources/story/story_catalog.json').read_text())
        scripts=json.loads((ROOT/'assets/resources/story/dialogue_scripts.json').read_text())
        self.assertEqual(cat['version'],scripts['version'])
        self.assertEqual(len(cat['books'][0]['chapters']),8)
        self.assertEqual(len(scripts['scripts']['0-1']['phases']['scene']),5)
        self.assertTrue(any(l.get('source')=='dev_demo' for l in scripts['scripts']['0-1']['phases']['preBattle']))
if __name__=='__main__':unittest.main()

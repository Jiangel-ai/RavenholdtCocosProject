"""Headless Cocos view + real isolated A02-02 HTTP server. No production credentials."""
import json, subprocess, tempfile, threading, unittest
from pathlib import Path
from server.src.online.realm_boundary import Realm, realm_config
from server.src.online.account_service import AccountService
from server.src.online.http_server import DDL_BASE, DDL_P1A, DDL_P1B
from server.src.online.providers import CaptureSMS
from server.src.online.realm_server import create_server
from server.src.battle.story_settlement_v1 import StorySettlementPreview, RELEASE
ROOT=Path(__file__).resolve().parents[1]
class BattleViewTest(unittest.TestCase):
    def test_actual_view(self):
        with tempfile.TemporaryDirectory() as tmp:
            r=Realm('cn');cfg=realm_config(r,Path(tmp)/'cn.db',auth_secret='a'*48,phone_secret='b'*48,encryption_secret='c'*48,test_auth=True);cfg.content_release=RELEASE
            svc=AccountService(r,cfg,CaptureSMS(),CaptureSMS());svc.setup(DDL_BASE,DDL_P1A,DDL_P1B)
            server=create_server(svc,battle_preview=StorySettlementPreview(svc));threading.Thread(target=server.serve_forever,daemon=True).start()
            try:
                result=subprocess.run(['node',str(ROOT/'tests/run-a03-battle-view.js')],input=json.dumps({'origin':'http://127.0.0.1:'+str(server.server_address[1])}),text=True,cwd=ROOT,timeout=240,capture_output=True)
                print(result.stdout,end='');self.assertEqual(result.returncode,0,result.stderr);self.assertIn('A03_BATTLE_VIEW_OK',result.stdout)
            finally:server.shutdown();server.server_close()
if __name__=='__main__':unittest.main()

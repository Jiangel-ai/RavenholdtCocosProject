import json, subprocess, unittest
from tests import test_dev113_server as base
from tests import test_dev112_server as old

class Phase5A2Test(unittest.TestCase):
    setUp=base.Dev113Test.setUp
    tearDown=base.Dev113Test.tearDown
    pid=old.Dev112Test.pid
    rev=old.Dev112Test.rev
    call=old.Dev112Test.call
    post=base.Dev113Test.post
    def test_actual_story_view_and_recovery(self):
        r=subprocess.run(['node','tests/run-phase5a2-online-ui.js'],input=json.dumps({'baseUrl':f'http://127.0.0.1:{self.server.server_address[1]}','token':self.tokens[0],'revision':self.rev()}),text=True,cwd=old.ROOT,capture_output=True,timeout=40)
        self.assertEqual(r.returncode,0,r.stdout+r.stderr);self.assertIn('PHASE5A2_UI_PASS',r.stdout);print(r.stdout.strip())

if __name__=='__main__':unittest.main()

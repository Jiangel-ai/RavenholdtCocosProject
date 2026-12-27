import json, sqlite3, subprocess, tempfile, unittest
from pathlib import Path
from tests import test_dev113_server as base
from tests import test_dev112_server as old
from server.src.online import battle_event_feed as f
from tests.test_phase5b1_feed import canonical, state

class ReceiptAndMaintenanceTest(unittest.TestCase):
    def test_receipt_roundtrip_and_legacy(self):
        snapshot=state(128);record={'sessionId':'s','step':128,'battle':snapshot,'presentation':{'battle':snapshot,'batch':{'engineEvents':[]}}}
        encoded=f.encode_receipt(record,canonical)
        self.assertIsInstance(encoded,bytes);self.assertEqual(f.decode_receipt(encoded),record);self.assertEqual(f.decode_receipt(canonical(record)),record)
        self.assertLess(len(encoded),len(canonical(record).encode()))
        distinct={**record,'presentation':{'battle':state(127)}};self.assertEqual(f.decode_receipt(f.encode_receipt(distinct,canonical)),distinct)
        with self.assertRaises(RuntimeError):f.decode_receipt(b'corrupt')
        print('RECEIPT_METRICS',json.dumps({'raw_bytes':len(canonical(record).encode()),'stored_bytes':len(encoded)}))
    def test_terminal_cleanup_and_rollback(self):
        db=sqlite3.connect(':memory:');db.executescript(f.SCHEMA+'CREATE TABLE battle_session(session_id TEXT,status TEXT,updated_at INTEGER);CREATE TABLE battle_request_log(request_id TEXT);')
        db.execute("INSERT INTO battle_request_log VALUES('receipt')")
        now=2*f.TERMINAL_RETENTION_MS
        for sid,status,updated in [('active','active',0),('recent','settled',now),('expired','expired',0),('forfeit','forfeit',0)]:
            db.execute('INSERT INTO battle_session VALUES(?,?,?)',(sid,status,updated));f.append(db,sid,1,state(0),state(1),{},canonical)
        db.commit();self.assertEqual(f.terminal_candidates(db,now,1),['expired'])
        with self.assertRaises(RuntimeError):
            with db:
                self.assertEqual(f.cleanup_terminal(db,now,1),1);raise RuntimeError('rollback')
        self.assertIsNotNone(f.at(db,'expired',1))
        with db:self.assertEqual(f.cleanup_terminal(db,now,10),2)
        for sid in ['active','recent']:self.assertIsNotNone(f.at(db,sid,1))
        for sid in ['expired','forfeit']:self.assertIsNone(f.at(db,sid,1))
        self.assertEqual(db.execute('SELECT count(*) FROM battle_request_log').fetchone()[0],1);self.assertEqual(db.execute('SELECT count(*) FROM battle_session').fetchone()[0],4);db.close()

class RestartHttpTest(unittest.TestCase):
    setUp=base.Dev113Test.setUp;tearDown=base.Dev113Test.tearDown
    pid=old.Dev112Test.pid;rev=old.Dev112Test.rev;call=old.Dev112Test.call;entry=old.Dev112Test.entry;action=old.Dev112Test.action;post=base.Dev113Test.post
    def test_separate_process_exact_recovery_and_scope(self):
        with tempfile.TemporaryDirectory() as tmp:
            file=Path(tmp)/'outbox.json'
            def run(mode,code=0,who=0,**kw):
                payload={'mode':mode,'file':str(file),'baseUrl':f'http://127.0.0.1:{self.server.server_address[1]}','token':self.tokens[who],'revision':self.rev(),**kw}
                result=subprocess.run(['node','tests/run-phase5b1b2-restart.js'],input=json.dumps(payload),text=True,capture_output=True,cwd=old.ROOT,timeout=40)
                self.assertEqual(result.returncode,code,result.stdout+result.stderr)
                if code==0:print(result.stdout.strip())
            def pending():return next(json.loads(v)['body'] for v in json.loads(file.read_text()).values() if v)
            run('enter');run('write-fail',command=old.WIN[0]);run('crash-before',31,command=old.WIN[0]);body=pending()
            self.assertEqual(self.call('/v1/dev113/battle/active')['session']['step'],0)
            run('isolate',who=1);run('recover',expectedBody=body,step=1)
            run('crash-after',32,command=old.WIN[1]);body=pending();self.assertEqual(self.call('/v1/dev113/battle/active')['session']['step'],2)
            run('recover',expectedBody=body,step=2)
            run('crash-after',32,terminal=True);body=pending();self.assertIsNone(self.call('/v1/dev113/battle/active')['session'])
            run('recover',expectedBody=body,step=None,terminal=True)
            with self.s.read_db() as db:
                self.assertEqual(db.execute('SELECT count(*) FROM battle_request_log WHERE endpoint LIKE ?',( '%/action',)).fetchone()[0],2)
                self.assertEqual(db.execute('SELECT count(*) FROM battle_request_log WHERE endpoint LIKE ? AND typeof(response_json)=\'blob\'',('%/action',)).fetchone()[0],2)
                self.assertEqual(db.execute('SELECT count(*) FROM battle_session').fetchone()[0],1)

    def test_entry_and_settlement_process_restart(self):
        with tempfile.TemporaryDirectory() as tmp:
            file=Path(tmp)/'outbox.json'
            def run(mode,code=0,**kw):
                payload={'mode':mode,'file':str(file),'baseUrl':f'http://127.0.0.1:{self.server.server_address[1]}','token':self.tokens[0],'revision':self.rev(),**kw}
                r=subprocess.run(['node','tests/run-phase5b1b2-restart.js'],input=json.dumps(payload),text=True,capture_output=True,cwd=old.ROOT,timeout=40)
                self.assertEqual(r.returncode,code,r.stdout+r.stderr)
            def pending():return next(json.loads(v)['body'] for v in json.loads(file.read_text()).values() if v)
            run('crash-entry',32);entry_body=pending();ticket=self.call('/v1/dev113/battle/active')['session']['sessionId']
            run('recover',expectedBody=entry_body,step=0)
            for i,cmd in enumerate(old.WIN):result=self.action(ticket,i,cmd)
            self.assertEqual(result['battle']['outcome'],'victory')
            run('crash-settle',32);settle_body=pending();revision=self.rev()
            run('recover',expectedBody=settle_body,step=None,terminal=True)
            self.assertEqual(self.rev(),revision)
            with self.s.read_db() as db:
                self.assertEqual(db.execute('SELECT count(*) FROM battle_settle_log WHERE ticket_id=?',(ticket,)).fetchone()[0],1)
                self.assertEqual(db.execute('SELECT count(*) FROM battle_session').fetchone()[0],1)
            self.assertEqual(self.s.player_state(self.a)['progress']['clearedNodeIds'],['0-1'])

if __name__=='__main__':unittest.main()

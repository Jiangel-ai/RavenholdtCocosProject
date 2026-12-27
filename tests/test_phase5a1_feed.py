import unittest, subprocess, json
from tests import test_dev113_server as base
from tests import test_dev112_server as old

class Phase5A1Test(unittest.TestCase):
    setUp=base.Dev113Test.setUp
    tearDown=base.Dev113Test.tearDown
    pid=old.Dev112Test.pid
    rev=old.Dev112Test.rev
    call=old.Dev112Test.call
    entry=old.Dev112Test.entry
    action=old.Dev112Test.action
    post=base.Dev113Test.post
    def sync(self,t,c=None,limit=16,**kwargs):
        return self.post('battle/presentation-sync',{'sessionId':t,'cursor':c,'limit':limit},**kwargs)
    def test_committed_feed_and_recovery(self):
        e=self.entry();t=e['sessionId'];start=self.sync(t);self.assertTrue(start['reset']);c=start['cursor'];self.assertEqual(c['step'],0)
        self.assertEqual(self.sync(t,who=1,status=404),'BATTLE_NOT_FOUND')
        self.assertEqual(self.sync(t,limit=0,status=400),'INVALID_REQUEST')
        self.assertEqual(self.sync(t,{'step':False,'engineSequence':0,'sessionSequence':0},status=400),'INVALID_REQUEST')
        rid=old.rid();one=self.action(t,0,old.WIN[0],request=rid);self.assertEqual(one,self.action(t,0,old.WIN[0],request=rid));self.assertEqual(one['presentation']['fromCursor'],c)
        self.assertEqual(self.action(t,0,old.WIN[1],status=409),'BATTLE_STEP_CONFLICT')
        two=self.action(t,1,old.WIN[1]);three=self.action(t,2,old.WIN[2]);self.assertEqual(two['presentation']['toCursor'],three['presentation']['fromCursor'])
        records=[];page=self.sync(t,c,1)
        while True:
            self.assertFalse(page['reset']);records.extend(page['records']);c=page['cursor']
            if not page['hasMore']:break
            self.assertNotIn('battle',page);page=self.sync(t,c,1)
        self.assertEqual(records,[x['presentation'] for x in [one,two,three]]);self.assertEqual(page['battle'],three['battle'])
        initial=start['cursor']['engineSequence'];expected=[x for x in three['battle']['state']['battle']['events'] if x['sequence']>initial]
        self.assertEqual([x for r in records for x in r['batch']['engineEvents']],expected)
        sessions=[x for r in records for x in r['batch']['sessionEvents']];self.assertEqual([x['sequence'] for x in sessions],list(range(1,len(sessions)+1)));self.assertGreater(len(sessions),0)
        self.assertEqual(self.sync(t,c)['records'],[])
        self.assertTrue(self.sync(t,{**c,'engineSequence':c['engineSequence']+1})['reset'])
        # Recreate repository, same durable SQLite journal.
        from online.dev113_repo import Dev113Repository
        self.s.dev113_repo=Dev113Repository(self.s)
        self.assertEqual(self.sync(t,start['cursor'])['records'],records)
        with self.s.read_db() as db:self.assertEqual(db.execute('SELECT COUNT(*) FROM battle_presentation_batch WHERE session_id=?',(t,)).fetchone()[0],3)
        # Simulate ticket created before the migration; no invented historical events.
        with self.s.txn() as db:
            db.execute('DELETE FROM battle_presentation_batch WHERE session_id=?',(t,));db.execute('DELETE FROM battle_presentation_checkpoint WHERE session_id=?',(t,))
        reset=self.sync(t,start['cursor']);self.assertTrue(reset['reset']);self.assertEqual(reset['cursor']['step'],3);self.assertEqual(reset['records'],[])
        four=self.action(t,3,old.WIN[3]);self.assertEqual(four['presentation']['fromCursor'],reset['cursor'])
        self.assertEqual(self.sync(t,reset['cursor'])['records'],[four['presentation']])

    def test_actual_online_adapter(self):
        r=subprocess.run(['node','tests/run-phase5a1-online.js'],input=json.dumps({'baseUrl':f'http://127.0.0.1:{self.server.server_address[1]}','token':self.tokens[0],'revision':self.rev()}),text=True,cwd=old.ROOT,capture_output=True,timeout=40)
        self.assertEqual(r.returncode,0,r.stdout+r.stderr);self.assertIn('PHASE5A1_CLIENT_PASS',r.stdout);print(r.stdout.strip())

if __name__=='__main__':unittest.main()

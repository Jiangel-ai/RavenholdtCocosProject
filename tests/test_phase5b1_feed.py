"""Storage/load tests exercise the real journal; long battle fixture is synthetic, not game-rule evidence."""
import json, sqlite3, unittest, time
from unittest.mock import patch
from server.src.online import battle_event_feed as f
from tests import test_dev113_server as base
from tests import test_dev112_server as old

canonical=lambda x:json.dumps(x,ensure_ascii=False,sort_keys=True,separators=(',',':'))
def state(n):
    events=[{'sequence':i,'eventId':f'e{i}','type':'damage.applied','payload':{'hpLoss':1,'detail':'authority-example'*16}} for i in range(1,n+1)]
    return {'state':{'phase':'battle','outcome':None,'battle':{'revision':n,'events':events,'units':[]}}}

class JournalTest(unittest.TestCase):
    def setUp(self):
        self.db=sqlite3.connect(':memory:');self.db.executescript(f.SCHEMA)
    def tearDown(self): self.db.close()
    def build(self,n,sid='s'):
        before=state(0);records=[]
        for i in range(1,n+1):
            after=state(i);records.append(f.append(self.db,sid,i,before,after,{},canonical));before=after
        return records
    def test_long_battle(self):
        t=time.perf_counter();records=self.build(256);elapsed=time.perf_counter()-t
        self.assertEqual(self.db.execute('select count(*) from battle_presentation_batch').fetchone()[0],64)
        boundary=records[191]['toCursor'];self.assertEqual(f.at(self.db,'s',192),boundary)
        self.assertIsNone(f.at(self.db,'s',191));self.assertIsNone(f.at(self.db,'s',0))
        calls=[]
        def final():calls.append(1);return state(256)
        reset=f.page(self.db,'s',256,final,records[190]['toCursor'],32);self.assertTrue(reset['reset']);self.assertEqual(reset['cursor'],records[-1]['toCursor'])
        calls.clear();c=boundary;received=[];pages=0
        while True:
            page=f.page(self.db,'s',256,final,c,32);pages+=1;received.extend(page['records']);c=page['cursor']
            if not page['hasMore']:break
            self.assertEqual(calls,[]);self.assertNotIn('battle',page)
        self.assertEqual(received,records[192:]);self.assertEqual(calls,[1]);self.assertEqual(page['battle'],state(256))
        self.assertEqual(c,records[-1]['toCursor'])
        all_bytes=sum(len(canonical(r).encode()) for r in records)
        retained_raw=sum(len(canonical(r).encode()) for r in records[192:]);stored=self.db.execute('select sum(length(batch_json)) from battle_presentation_batch').fetchone()[0]
        self.assertLess(stored,retained_raw)
        print('LONG_JOURNAL_METRICS',canonical({'steps':256,'retained':64,'pages':pages,'all_json_bytes':all_bytes,'retained_json_bytes':retained_raw,'stored_payload_bytes':stored,'append_seconds':round(elapsed,4),'final_replays':len(calls)}))
    def test_mixed_text_and_blob_and_rollback(self):
        r=self.build(3);self.db.execute('update battle_presentation_batch set batch_json=? where step=1',(canonical(r[0]),))
        page=f.page(self.db,'s',3,state(3),r[0]['fromCursor'],32);self.assertEqual(page['records'],r)
        self.assertEqual(self.db.execute('select typeof(batch_json) from battle_presentation_batch where step=1').fetchone()[0],'text')
        self.assertEqual(self.db.execute('select typeof(batch_json) from battle_presentation_batch where step=3').fetchone()[0],'blob')
        self.db.commit()
        with self.assertRaises(RuntimeError):
            with self.db:
                with patch.object(f,'RETAIN_STEPS',2):f.append(self.db,'s',4,state(3),state(4),{},canonical)
                raise RuntimeError('rollback')
        self.assertEqual(f.at(self.db,'s',0),r[0]['fromCursor']);self.assertIsNone(f.at(self.db,'s',4))
        self.assertEqual(f.page(self.db,'s',3,state(3),r[0]['fromCursor'],32)['records'],r)
    def test_byte_budget_and_corruption(self):
        r=self.build(4);c=r[0]['fromCursor']
        with patch.object(f,'PAGE_RECORD_BYTES',1):
            p=f.page(self.db,'s',4,state(4),c,32);self.assertEqual(p['records'],r[:1]);self.assertTrue(p['hasMore'])
        self.db.execute('update battle_presentation_batch set batch_json=? where step=2',(b'invalid',))
        with self.assertRaises(Exception):f.page(self.db,'s',4,state(4),c,32)
    def test_session_isolation_and_legacy_checkpoint(self):
        self.build(3,'other');f.checkpoint(self.db,'legacy',100,state(100))
        with patch.object(f,'RETAIN_STEPS',2):
            for i in range(101,104):f.append(self.db,'legacy',i,state(i-1),state(i),{},canonical)
        self.assertEqual(f.at(self.db,'legacy',101),f.cursor(101,101,0));self.assertEqual(self.db.execute('select count(*) from battle_presentation_batch where session_id="other"').fetchone()[0],3)
        self.assertTrue(f.page(self.db,'legacy',103,state(103),f.cursor(100,100,0),32)['reset'])

class HttpRetentionTest(unittest.TestCase):
    setUp=base.Dev113Test.setUp;tearDown=base.Dev113Test.tearDown
    pid=old.Dev112Test.pid;rev=old.Dev112Test.rev;call=old.Dev112Test.call;entry=old.Dev112Test.entry;action=old.Dev112Test.action;post=base.Dev113Test.post
    def test_retention_and_idempotency(self):
        # Override policy on the isolated HTTP fixture to reach rollover with actual approved V11 commands.
        from online import battle_event_feed as live
        with patch.object(live,'RETAIN_STEPS',2):
            e=self.entry();t=e['sessionId'];start=self.post('battle/presentation-sync',{'sessionId':t})['cursor'];rid=old.rid()
            a=self.action(t,0,old.WIN[0],request=rid);b=self.action(t,1,old.WIN[1]);c=self.action(t,2,old.WIN[2])
            reset=self.post('battle/presentation-sync',{'sessionId':t,'cursor':start});self.assertTrue(reset['reset']);self.assertEqual(reset['battle'],c['battle'])
            with patch.object(self.new,'_ticket_replay',wraps=self.new._ticket_replay) as replay:
                p=self.post('battle/presentation-sync',{'sessionId':t,'cursor':a['presentation']['toCursor'],'limit':1});self.assertTrue(p['hasMore']);self.assertEqual(p['records'],[b['presentation']]);self.assertEqual(replay.call_count,0)
                q=self.post('battle/presentation-sync',{'sessionId':t,'cursor':p['cursor'],'limit':1});self.assertEqual(q['battle'],c['battle']);self.assertEqual(q['records'],[c['presentation']]);self.assertEqual(replay.call_count,1)
            self.assertEqual(self.action(t,0,old.WIN[0],request=rid),a)
            self.assertEqual(self.post('battle/presentation-sync',{'sessionId':t,'cursor':q['cursor']})['records'],[])
            self.assertEqual(self.post('battle/presentation-sync',{'sessionId':t,'cursor':start},status=404,who=1),'BATTLE_NOT_FOUND')

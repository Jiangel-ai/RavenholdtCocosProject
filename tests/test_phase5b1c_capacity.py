"""Loopback HTTP capacity baseline using unmodified, approved story battle commands.
Not a production WAN benchmark. Metrics are observations, not hardware-specific pass thresholds.
"""
import http.client,json,statistics,time,unittest,subprocess,sys,hashlib
from tests import test_dev112_server as old
from tests import test_dev113_server as base

class CampaignCapacityTest(unittest.TestCase):
    setUp=base.Dev113Test.setUp;tearDown=base.Dev113Test.tearDown
    pid=old.Dev112Test.pid;rev=old.Dev112Test.rev;entry=old.Dev112Test.entry;action=old.Dev112Test.action;post=base.Dev113Test.post;settle=base.Dev113Test.settle
    def call(self,path,body=None,who=0,status=200):
        conn=http.client.HTTPConnection('127.0.0.1',self.server.server_address[1],timeout=30)
        headers={'Content-Type':'application/json'}
        if who is not None:headers['Authorization']='Bearer '+self.tokens[who]
        payload=None if body is None else json.dumps(body).encode('utf-8')
        start=time.perf_counter()
        try:
            conn.request('GET' if payload is None else 'POST',path,body=payload,headers=headers)
            response=conn.getresponse();raw=response.read();data=json.loads(raw)
            self.assertEqual(response.status,status,data)
            if hasattr(self,'measurements'):
                self.measurements.append({'route':path.rsplit('/',1)[-1],'ms':round((time.perf_counter()-start)*1000,3),'response_bytes':len(raw),'request_bytes':len(payload or b'')})
            return data['data'] if status==200 else data['msg']
        finally:conn.close()
    def db_stats(self):
        with self.s.read_db() as db:
            return {'allocated_bytes':db.execute('PRAGMA page_count').fetchone()[0]*db.execute('PRAGMA page_size').fetchone()[0], 'free_pages':db.execute('PRAGMA freelist_count').fetchone()[0], 'event_rows':db.execute('SELECT count(*) FROM battle_presentation_batch').fetchone()[0], 'event_payload_bytes':db.execute('SELECT coalesce(sum(length(batch_json)),0) FROM battle_presentation_batch').fetchone()[0], 'receipt_rows':db.execute('SELECT count(*) FROM battle_request_log').fetchone()[0], 'receipt_payload_bytes':db.execute('SELECT coalesce(sum(length(response_json)),0) FROM battle_request_log').fetchone()[0]}
    def test_two_approved_battles_and_paged_recovery(self):
        self.measurements=[];before=self.db_stats();cases=[]
        commands02=json.loads((old.ROOT/'tests/fixtures/dev112_story02_commands.json').read_text())
        for sid,commands in [('story.0-1',old.WIN),('story.0-2',commands02)]:
            entry=self.entry(sid);ticket=entry['sessionId'];cursor=self.post('battle/presentation-sync',{'sessionId':ticket})['cursor'];records=[];requests=[]
            for i,cmd in enumerate(commands):
                rid=old.rid();result=self.action(ticket,i,cmd,request=rid);records.append(result['presentation']);requests.append(rid)
            self.assertEqual(result['battle']['outcome'],'victory')
            # A fresh client behind by a whole battle gets every actual event batch, in order.
            received=[];pages=0
            while True:
                page=self.post('battle/presentation-sync',{'sessionId':ticket,'cursor':cursor,'limit':3});pages+=1
                self.assertFalse(page['reset']);self.assertNotEqual(cursor,page['cursor']);cursor=page['cursor'];received.extend(page['records'])
                if not page['hasMore']:break
                self.assertLess(pages,len(commands)+1)
            self.assertEqual(received,records);self.assertEqual(page['battle'],result['battle']);self.assertEqual(cursor,records[-1]['toCursor'])
            self.assertEqual(self.action(ticket,len(commands)-1,commands[-1],request=requests[-1]),result)
            self.settle(ticket,len(commands));cases.append({'scenario':sid,'commands':len(commands),'rounds':result['battle']['round'],'pages':pages})
        after=self.db_stats();self.assertEqual(after['event_rows'],sum(x['commands'] for x in cases));self.assertGreater(after['receipt_rows'],after['event_rows']);self.assertEqual(self.s.player_state(self.a)['progress']['clearedNodeIds'],['0-1','0-2'])
        # Inspect the isolated real database using the new read-only operator tool.
        dbpath=old.Path(self.cfg.db_path);before_hash=hashlib.sha256(dbpath.read_bytes()).hexdigest()
        audited=json.loads(subprocess.check_output([sys.executable,'tools/engineering/battle-storage-audit.py',str(dbpath)],cwd=old.ROOT,text=True))
        self.assertEqual(audited['integrity'],['ok']);self.assertEqual(audited['event_batches']['rows'],after['event_rows']);self.assertEqual(audited['receipts']['rows'],after['receipt_rows']);self.assertEqual(audited['allocated_bytes'],after['allocated_bytes']);self.assertEqual(hashlib.sha256(dbpath.read_bytes()).hexdigest(),before_hash)
        groups={}
        for m in self.measurements:groups.setdefault(m['route'],[]).append(m)
        by_route={k:{'requests':len(v),'median_ms':round(statistics.median(x['ms'] for x in v),3),'max_ms':max(x['ms'] for x in v),'total_response_bytes':sum(x['response_bytes'] for x in v),'max_response_bytes':max(x['response_bytes'] for x in v)} for k,v in groups.items()}
        print('CAMPAIGN_CAPACITY_METRICS '+json.dumps({'cases':cases,'database_before':before,'database_after':after,'storage_audit':audited,'routes':by_route,'http_requests':len(self.measurements),'scope':'isolated local HTTP, SQLite, actual V11 commands; no WAN or concurrency claim'},ensure_ascii=False),flush=True)

if __name__=='__main__':unittest.main()

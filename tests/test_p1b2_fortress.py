"""P1-B2: real SQLite transactions / service+authority integration tests.

Fixture grants are *test-only database setup*, not a user-accessible endpoint.
"""
import concurrent.futures
import hashlib
import json
import sqlite3
import sys
import tempfile
import unittest
import uuid
from pathlib import Path
from cryptography.fernet import Fernet

BASE=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(BASE/'server'/'src'))
from online.service import OnlineService,Config,ServiceError
from online.providers import CaptureSMS
from online.fortress_repo import FortressRepository
from fortress.content_validator import load_and_validate
from fortress.default_snapshot import create_default_offline_snapshot

SQL=BASE/'server'/'src'/'db'
FIX=BASE/'tests'/'fixtures'

class TestFortressTransactions(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.now=1795310000000
        self.cfg=Config(db_path=str(Path(self.temp.name)/'game.sqlite3'),
            pepper='x'*50,phone_key='y'*50,encryption_key=Fernet.generate_key().decode(),
            allow_test_auth=True)
        self.content=load_and_validate(str(FIX/'fortress_content.json'),str(FIX/'hotspots.json'))
        self.s=OnlineService(self.cfg,CaptureSMS(),clock=lambda:self.now)
        self.s.setup(FIX/'sqlite_schema_baseline.sql',SQL/'p1a_sqlite.sql',
                     SQL/'p1b_identity_sqlite.sql',SQL/'p1b2_fortress_sqlite.sql')
        self.repo=FortressRepository(self.s,self.content)
        self.s.fortress_repo=self.repo
        self.a=self.s.verify_access(self.s.dev_login('dev','alpha')['accessToken'])
        self.b=self.s.verify_access(self.s.dev_login('dev','bravo')['accessToken'])
        self.s.bootstrap(self.a);self.s.bootstrap(self.b)
    def tearDown(self): self.temp.cleanup()
    def err(self,code,action):
        with self.assertRaises(ServiceError) as ex: action()
        self.assertEqual(ex.exception.code,code)
    def initial_snapshot(self,starting_level=1):
        # Test fixture only, never valid as a product grant/official new player state.
        snap=create_default_offline_snapshot(self.content,self.now)
        snap['fortress']['level']=starting_level;snap['fortress']['version']=1
        snap['buildings']=[{'buildingId':b['id'],'level':(starting_level if b['id']=='HL01' else 1)}
            for b in self.content['buildings']
            if (b.get('unlockRequires') or {}).get('fortressLevel',0)<=starting_level]
        self.assertIn('HL01',[b['buildingId'] for b in snap['buildings']])
        snap['storageCap']={r['id']:r['capBase'] for r in self.content['resources']}
        snap['resources']={r['id']:100000 for r in self.content['resources']}
        return snap
    def unlock_and_provision(self,account_id,starting_level=1):
        # P2 will unlock and provision together in one privileged story transaction.
        with self.s.txn() as db:
            p=db.execute('SELECT player_id FROM player_profile WHERE account_id=?',(account_id,)).fetchone()[0]
            db.execute('UPDATE player_progress SET fortress_unlocked=1 WHERE player_id=?',(p,))
            db.execute('UPDATE player_state_head SET revision=revision+1 WHERE player_id=?',(p,))
        return self.repo.provision(account_id,self.initial_snapshot(starting_level))
    def cmd(self,account_id,path,kind,fields=None,rid=None,revision=None):
        return self.repo.write(account_id,path,{
          'requestId':rid or str(uuid.uuid4()),
          'expectedRevision':revision or self.s.player_state(account_id)['stateRevision'],
          'expectedContentVersion':self.content['version'],
          'cmd':{'kind':kind,**(fields or {})}})

    def test_upgrade_existing_p1b1_database_in_place(self):
        with tempfile.TemporaryDirectory() as folder:
            cfg=Config(db_path=str(Path(folder)/'legacy.sqlite3'),
                pepper='m'*50,phone_key='n'*50,encryption_key=Fernet.generate_key().decode(),
                allow_test_auth=True)
            previous=OnlineService(cfg,CaptureSMS(),clock=lambda:self.now)
            previous.setup(FIX/'sqlite_schema_baseline.sql',SQL/'p1a_sqlite.sql',SQL/'p1b_identity_sqlite.sql')
            account=previous.verify_access(previous.dev_login('dev','legacy-user')['accessToken'])
            state=previous.bootstrap(account)
            self.assertTrue(state['isNew'])
            upgraded=OnlineService(cfg,CaptureSMS(),clock=lambda:self.now)
            upgraded.setup(FIX/'sqlite_schema_baseline.sql',SQL/'p1a_sqlite.sql',
                           SQL/'p1b_identity_sqlite.sql',SQL/'p1b2_fortress_sqlite.sql')
            upgraded.setup(FIX/'sqlite_schema_baseline.sql',SQL/'p1a_sqlite.sql',
                           SQL/'p1b_identity_sqlite.sql',SQL/'p1b2_fortress_sqlite.sql')
            upgraded.fortress_repo=FortressRepository(upgraded,self.content)
            self.assertEqual(upgraded.player_state(account)['playerId'],state['playerId'])
            self.assertEqual(upgraded.player_state(account)['stateRevision'],state['stateRevision'])
            self.err('FEATURE_LOCKED',lambda:upgraded.fortress_repo.snapshot(account))

    def test_locked_and_no_implicit_dev_initial_snapshot(self):
        self.err('FEATURE_LOCKED',lambda:self.repo.snapshot(self.a))
        self.err('FEATURE_LOCKED',lambda:self.cmd(self.a,'/v1/fortress/production/claim','claimProduction'))
        with self.s.read_db() as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM fortress').fetchone()[0],0)
        self.unlock_and_provision(self.a)
        self.assertEqual(self.repo.snapshot(self.a)['snapshot']['fortress']['level'],1)
        self.err('FEATURE_LOCKED',lambda:self.repo.snapshot(self.b))
        self.err('FORTRESS_ALREADY_INITIALIZED',lambda:self.repo.provision(self.a,self.initial_snapshot()))

    def test_state_and_server_restart_and_account_isolation(self):
        self.unlock_and_provision(self.a)
        s=self.s.player_state(self.a)
        self.assertEqual(s['fortressSnapshot']['fortress']['level'],1)
        self.assertIsNone(self.s.player_state(self.b)['fortressSnapshot'])
        self.assertEqual(self.repo.snapshot(self.a)['stateRevision'],s['stateRevision'])
        restarted=OnlineService(self.cfg,CaptureSMS(),clock=lambda:self.now)
        restarted.fortress_repo=FortressRepository(restarted,self.content)
        self.assertEqual(restarted.player_state(self.a)['fortressSnapshot'],s['fortressSnapshot'])
        self.assertEqual(restarted.fortress_repo.snapshot(self.a)['stateRevision'],s['stateRevision'])

    def test_upgrade_ledger_queue_and_replay_after_restart(self):
        self.unlock_and_provision(self.a)
        before=self.s.player_state(self.a);rid=str(uuid.uuid4())
        path='/v1/fortress/upgrade'; body={'requestId':rid,'expectedRevision':before['stateRevision'],
            'expectedContentVersion':self.content['version'],'cmd':{'kind':'upgrade','buildingId':'HL01'}}
        one=self.repo.write(self.a,path,body)
        self.assertEqual(one['code'],0)
        self.assertEqual(int(one['stateRevision']),int(before['stateRevision'])+1)
        self.assertEqual(len(one['snapshot']['buildQueue']),1)
        self.assertIn('queueItem',one['payload'])
        # Snapshot cannot be silently overwritten by another device; retry returns original outcome.
        self.err('CONFLICT_VERSION',lambda:self.cmd(self.a,'/v1/fortress/production/claim',
                                                   'claimProduction',revision=before['stateRevision']))
        later=self.cmd(self.a,'/v1/fortress/production/claim','claimProduction')
        self.assertEqual(later['code'],0)
        new_s=OnlineService(self.cfg,CaptureSMS(),clock=lambda:self.now)
        new_repo=FortressRepository(new_s,self.content)
        replay=new_repo.write(self.a,path,body)
        self.assertTrue(replay['replayed'])
        self.assertEqual(replay['stateRevision'],later['stateRevision'])
        self.assertEqual(replay['payload'],one['payload'])
        self.assertEqual(replay['snapshot'],later['snapshot'])
        with self.s.read_db() as db:
            pid=int(before['playerId'])
            entries=db.execute('SELECT COUNT(*) FROM idempotency_log WHERE player_id=? AND idempotency_key=?',
                (pid,rid)).fetchone()[0]
            ledger=db.execute('SELECT resource_id,delta FROM resource_ledger WHERE player_id=? '
                'AND source=? AND ref_id=?',(pid,'fortress_command',rid)).fetchall()
            self.assertEqual(entries,1)
            self.assertTrue(ledger)
            self.assertTrue(all(row['delta']<0 for row in ledger))

    def test_full_fingerprint_tech_id_and_path_and_revision(self):
        self.unlock_and_provision(self.a)
        rid=str(uuid.uuid4());rev=self.s.player_state(self.a)['stateRevision']
        path='/v1/fortress/tech/research'
        body={'requestId':rid,'expectedRevision':rev,'expectedContentVersion':self.content['version'],
              'cmd':{'kind':'research','techId':'does-not-exist'}}
        failure=self.repo.write(self.a,path,body)
        self.assertFalse(failure['payload']['ok'])
        self.assertEqual(failure['stateRevision'],rev)
        self.assertEqual(self.repo.write(self.a,path,body)['payload'],failure['payload'])
        import copy
        different=copy.deepcopy(body);different['cmd']['techId']='another-tech'
        self.err('IDEMPOTENCY_KEY_REUSED',lambda:self.repo.write(self.a,path,different))
        different=copy.deepcopy(body);different['expectedRevision']=str(int(rev)+1)
        self.err('IDEMPOTENCY_KEY_REUSED',lambda:self.repo.write(self.a,path,different))
        other_path='/v1/fortress/upgrade';different=copy.deepcopy(body)
        different['cmd']={'kind':'upgrade','buildingId':'HL01'}
        self.err('IDEMPOTENCY_KEY_REUSED',lambda:self.repo.write(self.a,other_path,different))

    def test_concurrent_two_devices_same_revision_only_one_commit(self):
        self.unlock_and_provision(self.a)
        rev=self.s.player_state(self.a)['stateRevision']
        bodies=[{'requestId':str(uuid.uuid4()),'expectedRevision':rev,
                 'expectedContentVersion':self.content['version'],
                 'cmd':{'kind':'upgrade','buildingId':'HL01'}} for _ in range(2)]
        def run(body):
            try: return self.repo.write(self.a,'/v1/fortress/upgrade',body)['code']
            except ServiceError as ex:return ex.code
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as executor:
            outputs=list(executor.map(run,bodies))
        self.assertEqual(sorted(map(str,outputs)),['0','CONFLICT_VERSION'])
        with self.s.read_db() as db:
            pid=int(self.s.player_state(self.a)['playerId'])
            self.assertEqual(db.execute('SELECT COUNT(*) FROM build_queue WHERE player_id=?',(pid,)).fetchone()[0],1)

    def test_global_queue_id_two_players_and_malformed_requests(self):
        self.unlock_and_provision(self.a);self.unlock_and_provision(self.b)
        first=self.cmd(self.a,'/v1/fortress/upgrade','upgrade',{'buildingId':'HL01'})
        second=self.cmd(self.b,'/v1/fortress/upgrade','upgrade',{'buildingId':'HL01'})
        self.assertNotEqual(first['payload']['queueItem']['queueId'],second['payload']['queueItem']['queueId'])
        self.assertEqual(len(self.repo.snapshot(self.a)['snapshot']['buildQueue']),1)
        self.assertEqual(len(self.repo.snapshot(self.b)['snapshot']['buildQueue']),1)
        revision=self.s.player_state(self.a)['stateRevision']
        self.err('INVALID_REQUEST',lambda:self.repo.write(self.a,'/v1/fortress/upgrade',
            {'requestId':'frq-1','expectedRevision':revision,'expectedContentVersion':self.content['version'],
             'cmd':{'kind':'upgrade','buildingId':'HL01'}}))
        self.err('INVALID_REQUEST',lambda:self.repo.write(self.a,'/v1/fortress/upgrade',
            {'requestId':str(uuid.uuid4()),'expectedRevision':revision,
             'expectedContentVersion':self.content['version'],'playerId':'999',
             'cmd':{'kind':'upgrade','buildingId':'HL01'}}))

    def test_txn_rollback_after_forced_failure(self):
        self.unlock_and_provision(self.a)
        prior=self.s.player_state(self.a)
        original=self.repo._persist
        def bomb(db,*args,**kwargs):
            original(db,*args,**kwargs)
            raise RuntimeError('Injected failure after ledger and business-table writes')
        self.repo._persist=bomb
        with self.assertRaises(RuntimeError):
            self.cmd(self.a,'/v1/fortress/upgrade','upgrade',{'buildingId':'HL01'})
        self.repo._persist=original
        self.assertEqual(self.s.player_state(self.a),prior)
        with self.s.read_db() as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM idempotency_log").fetchone()[0],0)
            self.assertEqual(db.execute("SELECT COUNT(*) FROM build_queue").fetchone()[0],0)
            self.assertEqual(db.execute("SELECT COUNT(*) FROM resource_ledger WHERE source='fortress_command'").fetchone()[0],0)

    def test_read_does_not_commit_clock_advancement(self):
        self.unlock_and_provision(self.a)
        first=self.cmd(self.a,'/v1/fortress/upgrade','upgrade',{'buildingId':'HL01'})
        self.now=first['payload']['queueItem']['completeAt']+1
        rev=self.s.player_state(self.a)['stateRevision']
        projection=self.repo.snapshot(self.a)['snapshot']
        self.assertEqual(projection['buildQueue'][0]['status'],2)
        self.assertEqual(self.repo.snapshot(self.a)['stateRevision'],rev)
        with self.s.read_db() as db:
            self.assertEqual(db.execute('SELECT status FROM build_queue').fetchone()[0],0)
        claimed=self.cmd(self.a,'/v1/fortress/upgrade/claim','claim',
                {'queueId':first['payload']['queueItem']['queueId']})
        self.assertEqual(claimed['code'],0)
        self.assertEqual(claimed['snapshot']['fortress']['level'],2)
        self.assertEqual(claimed['stateRevision'],str(int(rev)+1))

    def test_collect_all_and_queue_origin_are_persisted(self):
        self.unlock_and_provision(self.a,starting_level=2)
        first=self.cmd(self.a,'/v1/fortress/upgrade','upgrade',{'buildingId':'HL01'})
        first_id=first['payload']['queueItem']['queueId']
        second=self.cmd(self.a,'/v1/fortress/upgrade','upgrade',{'buildingId':'PR01'})
        second_id=second['payload']['queueItem']['queueId']
        self.assertNotEqual(first_id,second_id)
        self.now=max(first['payload']['queueItem']['completeAt'],second['payload']['queueItem']['completeAt'])+1
        rev=self.s.player_state(self.a)['stateRevision']
        s=self.repo.snapshot(self.a)
        self.assertEqual([q['status'] for q in s['snapshot']['buildQueue']],[2,2])
        self.assertEqual(s['stateRevision'],rev)
        self.assertEqual([q['status'] for q in self.s.player_state(self.a)['fortressSnapshot']['buildQueue']],[2,2])
        collect=self.cmd(self.a,'/v1/fortress/collect','collect')
        self.assertEqual(collect['code'],0)
        self.assertEqual(len(collect['payload']['claimed']),2)
        self.assertEqual(collect['snapshot']['fortress']['level'],3)
        self.assertEqual([q['status'] for q in collect['snapshot']['buildQueue']],[1,1])
        with self.s.read_db() as db:
            p=int(self.s.player_state(self.a)['playerId'])
            pairs=db.execute('SELECT id,idempotency_key FROM build_queue WHERE player_id=? ORDER BY id',(p,)).fetchall()
            self.assertEqual([r['id'] for r in pairs],[first_id,second_id])
            self.assertNotEqual(pairs[0]['idempotency_key'],pairs[1]['idempotency_key'])
            self.assertTrue(all(r['idempotency_key']!=collect['requestId'] for r in pairs))

    def test_research_start_and_complete(self):
        # Only a privileged *test fixture* starts at level 5, enabling RE01.
        with self.s.txn() as db:
            p=db.execute('SELECT player_id FROM player_profile WHERE account_id=?',(self.a,)).fetchone()[0]
            db.execute('UPDATE player_progress SET fortress_unlocked=1 WHERE player_id=?',(p,))
            db.execute('UPDATE player_state_head SET revision=revision+1 WHERE player_id=?',(p,))
        snap=self.initial_snapshot()
        snap['fortress']['level']=5
        snap['buildings']=[{'buildingId':b['id'],'level':1} for b in self.content['buildings']
            if (b.get('unlockRequires') or {}).get('fortressLevel',0)<=5]
        for b in snap['buildings']:
            if b['buildingId']=='HL01': b['level']=5
        self.repo.provision(self.a,snap)
        start=self.cmd(self.a,'/v1/fortress/tech/research','research',{'techId':'cl_01'})
        self.assertEqual(start['code'],0)
        self.assertEqual(start['snapshot']['tech']['researching'][0]['techId'],'cl_01')
        self.now=start['payload']['completeAt']+1
        # Time-derived research completion becomes persistent on the *next write*.
        projected=self.repo.snapshot(self.a)['snapshot']
        self.assertIn('cl_01',projected['tech']['done'])
        self.assertEqual(len(projected['tech']['researching']),0)
        self.assertEqual(self.cmd(self.a,'/v1/fortress/production/claim','claimProduction')['code'],0)
        with self.s.read_db() as db:
            pid=int(self.s.player_state(self.a)['playerId'])
            row=db.execute('SELECT status FROM tech_node_state WHERE player_id=? AND tech_id=?',(pid,'cl_01')).fetchone()
            self.assertEqual(row['status'],1)

    def test_cancel_refund_and_provenance(self):
        self.unlock_and_provision(self.a)
        start=self.cmd(self.a,'/v1/fortress/upgrade','upgrade',{'buildingId':'HL01'})
        q=start['payload']['queueItem']['queueId']
        cancellation=self.cmd(self.a,'/v1/fortress/upgrade/cancel','cancel',{'queueId':q})
        self.assertEqual(cancellation['code'],0)
        self.assertEqual(cancellation['snapshot']['buildQueue'][0]['status'],3)
        with self.s.read_db() as db:
            p=int(self.s.player_state(self.a)['playerId'])
            row=db.execute('SELECT idempotency_key,status FROM build_queue WHERE player_id=? AND id=?',(p,q)).fetchone()
            self.assertEqual(row['status'],3)
            self.assertEqual(row['idempotency_key'],start['requestId'])

    def test_conflicts_are_player_scoped(self):
        self.unlock_and_provision(self.a);self.unlock_and_provision(self.b)
        sameid=str(uuid.uuid4())
        a=self.cmd(self.a,'/v1/fortress/upgrade','upgrade',{'buildingId':'HL01'},rid=sameid)
        b=self.cmd(self.b,'/v1/fortress/upgrade','upgrade',{'buildingId':'HL01'},rid=sameid)
        self.assertEqual(a['code'],b['code'])
        self.assertFalse(a['replayed'] or b['replayed'])

if __name__=='__main__': unittest.main()

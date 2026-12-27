"""P2 deterministic server-only V11 session/award reference integration tests."""
import concurrent.futures
import hashlib
import json
import os
import sqlite3
import sys
import tempfile
import threading
import unittest
import uuid
from pathlib import Path
from cryptography.fernet import Fernet

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'server'/'src'))
from online.service import OnlineService,Config,ServiceError
from online.providers import CaptureSMS
from online.battle_repo import BattleRepository

SQL=ROOT/'server'/'src'/'db'
CONTENT=ROOT/'assets'/'resources'/'v11packs'/'playtest-tactical.json'
DEV_MANIFEST=ROOT/'server'/'src'/'battle'/'scenarios.dev.json'
WIN=json.loads((ROOT/'tests/fixtures/p2_lab_victory_commands.json').read_text())


class BattleTest(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.now=1795310000000
        self.cfg=Config(db_path=str(Path(self.tmp.name)/'game.sqlite3'),
            pepper='p'*40,phone_key='k'*40,encryption_key=Fernet.generate_key().decode(),allow_test_auth=True)
        self.service=OnlineService(self.cfg,CaptureSMS(),clock=lambda:self.now)
        self.service.setup(SQL/'sqlite_schema.sql',SQL/'p1a_sqlite.sql',
            SQL/'p1b_identity_sqlite.sql',SQL/'p1b2_fortress_sqlite.sql',
            SQL/'p1b2c_content_sqlite.sql',SQL/'p2_battle_sqlite.sql')
        self.repo=BattleRepository(self.service,CONTENT,DEV_MANIFEST)
        self.service.battle_repo=self.repo
        with self.service.read_db() as db:self.repo.schema_ready(db)
        self.a=self.service.verify_access(self.service.dev_login('dev','battle-alpha')['accessToken'])
        self.b=self.service.verify_access(self.service.dev_login('dev','battle-bravo')['accessToken'])
        self.service.bootstrap(self.a);self.service.bootstrap(self.b)
        self.grant_test_heroes(self.a)
    def tearDown(self):self.tmp.cleanup()
    def grant_test_heroes(self,account):
        # Privileged TEST fixture only; production requires legitimate hero acquisition.
        with self.service.txn() as db:
            p=db.execute('SELECT player_id FROM player_profile WHERE account_id=?',(account,)).fetchone()[0]
            for instance,template in [('guardian.1','guardian'),('mage.1','mage')]:
                db.execute('INSERT INTO player_hero(hero_instance_id,player_id,hero_template_id,obtained_by,obtained_at,updated_at) '
                           'VALUES(?,?,?,?,?,?)',(instance,p,template,'p2_fixture',self.now,self.now))
    def err(self,code,fn):
        with self.assertRaises(ServiceError) as e:fn()
        self.assertEqual(e.exception.code,code)
    def entry(self,account=None,**extra):
        return self.repo.entry(account or self.a,{'requestId':str(uuid.uuid4()),
            'scenarioId':'scenario.v11-lab','expectedRevision':self.service.player_state(account or self.a)['stateRevision'],**extra})
    def action(self,ticket,step,command,account=None,request=None,**extra):
        return self.repo.action(account or self.a,{'sessionId':ticket,'requestId':request or str(uuid.uuid4()),
            'expectedStep':step,'command':command,**extra})
    def settle(self,ticket,steps,**extra):
        return self.repo.settle(self.a,{'sessionId':ticket,'requestId':str(uuid.uuid4()),'expectedStep':steps,**extra})

    def test_roster_ownership_and_dev_gate(self):
        self.err('BATTLE_ROSTER_NOT_OWNED',lambda:self.entry(self.b))
        self.cfg.allow_test_auth=False
        self.err('BATTLE_SCENARIO_UNKNOWN',lambda:self.entry())

    def test_development_entry_requires_version_and_does_not_grant_reward(self):
        self.err('CONFLICT_VERSION',lambda:self.repo.entry(self.a,{'requestId':str(uuid.uuid4()),
            'scenarioId':'scenario.v11-lab','expectedRevision':'0'}))
        before=self.service.player_state(self.a)
        initial=self.entry();self.assertEqual(initial['step'],0)
        self.assertEqual(initial['battle']['outcome'],None)
        self.assertEqual(self.repo.active(self.a)['session']['sessionId'],initial['sessionId'])
        self.assertEqual(self.service.player_state(self.a)['stateRevision'],before['stateRevision'])
        self.err('BATTLE_ALREADY_ACTIVE',lambda:self.entry())

    def test_forgeries_and_cross_account_denied(self):
        t=self.entry()['sessionId']
        self.err('INVALID_REQUEST',lambda:self.settle(t,0,outcome='victory',rewards={'dev.battle.token':999}))
        self.err('BATTLE_NOT_FINISHED',lambda:self.settle(t,0))
        self.err('BATTLE_NOT_FOUND',lambda:self.repo.forfeit(self.b,{'sessionId':t,'requestId':str(uuid.uuid4())}))
        self.err('BATTLE_ILLEGAL_ACTION',lambda:self.action(t,0,{'type':'act','unitId':'marauder.1',
                     'kind':'cast','options':{'skillId':'poison_strike','target':{'kind':'unit','unitId':'guardian.1'}}}))
        self.err('BATTLE_ILLEGAL_ACTION',lambda:self.action(t,0,{'type':'act','unitId':'mage.1',
                     'kind':'cast','options':{'skillId':'unknown-skill','target':{'kind':'unit','unitId':'marauder.1'}}}))
        self.assertEqual(self.repo.active(self.a)['session']['step'],0)

    def test_action_idempotency_step_and_reconnect(self):
        t=self.entry()['sessionId']
        rid=str(uuid.uuid4());cmd=WIN[0]
        one=self.action(t,0,cmd,request=rid)
        self.assertEqual(self.action(t,0,cmd,request=rid),one)
        self.err('BATTLE_IDEMPOTENCY_CONFLICT',lambda:self.action(t,0,WIN[1],request=rid))
        self.err('BATTLE_STEP_CONFLICT',lambda:self.action(t,0,WIN[1]))
        self.assertEqual(self.repo.active(self.a)['session']['step'],1)
        restarted=OnlineService(self.cfg,CaptureSMS(),clock=lambda:self.now)
        restarted.battle_repo=BattleRepository(restarted,CONTENT,DEV_MANIFEST)
        self.assertEqual(restarted.battle_repo.active(self.a)['session']['step'],1)
        self.assertEqual(restarted.battle_repo.action(self.a,{
            'sessionId':t,'requestId':rid,'expectedStep':0,'command':cmd}),one)

    def play_victory(self):
        ticket=self.entry()['sessionId']
        last=None
        for i,cmd in enumerate(WIN):last=self.action(ticket,i,cmd)
        self.assertEqual(last['battle']['outcome'],'victory')
        self.assertEqual(last['battle']['round'],4)
        return ticket

    def test_v11_victory_awards_only_once_and_receipt_persists(self):
        before=self.service.player_state(self.a)
        ticket=self.play_victory()
        self.assertEqual(self.service.player_state(self.a)['inventory']['account'],[])
        rid=str(uuid.uuid4());req={'sessionId':ticket,'requestId':rid,'expectedStep':len(WIN)}
        one=self.repo.settle(self.a,req)
        self.assertEqual(one['outcome'],'victory')
        self.assertEqual(one['credited']['accountItems'],{'dev.battle.token':3})
        self.assertEqual(int(one['stateRevision']),int(before['stateRevision'])+1)
        self.assertEqual(self.repo.settle(self.a,req),one)
        self.err('BATTLE_NOT_ACTIVE',lambda:self.settle(ticket,len(WIN)))
        self.assertEqual(self.service.player_state(self.a)['inventory']['account'],[
                        {'itemId':'dev.battle.token','quantity':3}])
        self.assertIsNone(self.repo.active(self.a)['session'])
        with self.service.read_db() as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM battle_settle_log WHERE ticket_id=?',(ticket,)).fetchone()[0],1)
            row=db.execute('SELECT * FROM battle_settle_log WHERE ticket_id=?',(ticket,)).fetchone()
            self.assertEqual(row['result'],'victory')
            self.assertEqual(row['actions_hash'],hashlib.sha256(json.dumps(WIN,sort_keys=True,
                ensure_ascii=False,separators=(',',':')).encode()).hexdigest())
        self.err('BATTLE_NOT_ACTIVE',lambda:self.action(ticket,len(WIN),{'type':'endHero','unitId':'guardian.1'}))

    def test_server_manifest_change_after_entry_does_not_change_approved_rewards(self):
        ticket=self.play_victory()
        # Even a mid-release server config change must not change this ticket's grant.
        self.repo.scenarios['scenario.v11-lab']['rewards']['accountItems']['dev.battle.token']=999999
        credited=self.settle(ticket,len(WIN))['credited']['accountItems']
        self.assertEqual(credited,{'dev.battle.token':3})

    def test_settlement_failure_rolls_back_rewards_and_receipt(self):
        ticket=self.play_victory()
        req={'sessionId':ticket,'requestId':str(uuid.uuid4()),'expectedStep':len(WIN)}
        remember=self.repo._remember
        def fail_after_award(db,p,rid,endpoint,fp,response):
            if endpoint=='/v1/battle/settle':raise RuntimeError('injected transient commit failure')
            return remember(db,p,rid,endpoint,fp,response)
        self.repo._remember=fail_after_award
        with self.assertRaises(RuntimeError):self.repo.settle(self.a,req)
        self.repo._remember=remember
        self.assertEqual(self.service.player_state(self.a)['inventory']['account'],[])
        with self.service.read_db() as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM battle_settle_log WHERE ticket_id=?',(ticket,)).fetchone()[0],0)
            self.assertEqual(db.execute('SELECT status FROM battle_session WHERE session_id=?',(ticket,)).fetchone()[0],'active')
        done=self.repo.settle(self.a,req)
        self.assertEqual(done['credited']['accountItems'],{'dev.battle.token':3})

    def test_forfeit_replay_no_credit_and_expiry(self):
        before=self.service.player_state(self.a)['stateRevision']
        ticket=self.entry()['sessionId']
        req={'sessionId':ticket,'requestId':str(uuid.uuid4())}
        result=self.repo.forfeit(self.a,req)
        self.assertEqual(result['outcome'],'defeat')
        self.assertEqual(self.repo.forfeit(self.a,req),result)
        self.assertEqual(int(self.service.player_state(self.a)['stateRevision']),int(before)+1)
        self.assertEqual(self.service.player_state(self.a)['inventory']['account'],[])
        new=self.entry()['sessionId'];self.now+=24*3600*1000+1
        self.assertIsNone(self.repo.active(self.a)['session'])
        self.err('BATTLE_NOT_ACTIVE',lambda:self.repo.action(self.a,{
            'sessionId':new,'requestId':str(uuid.uuid4()),'expectedStep':0,'command':WIN[0]}))

    def test_concurrent_entry_only_one_active(self):
        rev=self.service.player_state(self.a)['stateRevision']
        def go(_):
            try:return self.repo.entry(self.a,{'requestId':str(uuid.uuid4()),
                'scenarioId':'scenario.v11-lab','expectedRevision':rev})['sessionId']
            except ServiceError as ex:return ex.code
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            results=list(pool.map(go,[1,2]))
        self.assertEqual(len([x for x in results if x=='BATTLE_ALREADY_ACTIVE']),1)
        self.assertEqual(len([x for x in results if x!='BATTLE_ALREADY_ACTIVE']),1)

    def test_dev_manifest_can_be_replaced_with_story_fixture_not_live_content(self):
        # Not a real shipped 0-1 level; tests the *protocol* with a test-only mapping.
        spec={'schemaVersion':1,'scenarios':[{'scenarioId':'scenario.v11-lab','mode':'story','teamId':'blue',
              'storyNodeId':'0-1','nextNodeId':'0-2','rewards':{'accountItems':{'story.test':1}}}]}
        manifest=Path(self.tmp.name)/'test_story_manifest.json';manifest.write_text(json.dumps(spec))
        self.repo=BattleRepository(self.service,CONTENT,manifest);self.service.battle_repo=self.repo
        ticket=self.play_victory();self.settle(ticket,len(WIN))
        st=self.service.player_state(self.a)
        self.assertEqual(st['progress']['activeNodeId'],'0-2')
        self.assertEqual(st['progress']['clearedNodeIds'],['0-1'])
        self.assertEqual(st['inventory']['account'],[{'itemId':'story.test','quantity':1}])
        # P2-B: cleared chapters are replayable but never grant first-clear rewards twice.
        replay=self.play_victory()
        result=self.settle(replay,len(WIN))
        self.assertEqual(result['credited']['accountItems'],{})
        self.assertEqual(self.service.player_state(self.a)['progress']['activeNodeId'],'0-2')
        self.assertEqual(self.service.player_state(self.a)['inventory']['account'],
                         [{'itemId':'story.test','quantity':1}])

    def test_content_mutation_fails_closed(self):
        t=self.entry()['sessionId']
        self.repo.content_sha='0'*64
        self.err('BATTLE_CONTENT_CHANGED',lambda:self.action(t,0,WIN[0]))
        self.repo.content_sha=hashlib.sha256(CONTENT.read_bytes()).hexdigest()

    def test_idempotent_entry_and_cross_endpoint_conflict(self):
        req={'requestId':str(uuid.uuid4()),'scenarioId':'scenario.v11-lab',
            'expectedRevision':self.service.player_state(self.a)['stateRevision']}
        a=self.repo.entry(self.a,req)
        self.assertEqual(self.repo.entry(self.a,req),a)
        self.err('BATTLE_IDEMPOTENCY_CONFLICT',lambda:self.repo.forfeit(self.a,
            {'sessionId':a['sessionId'],'requestId':req['requestId']}))


if __name__=='__main__':unittest.main()

"""Real HTTP integration, isolated test identities and existing DEV9 training encounter."""
import json,unittest,subprocess,sqlite3,copy
from pathlib import Path
from tests import test_dev112_server as old
from online.dev113_training_repo import Dev113TrainingRepository,SID
from online.dev113_repo import Dev113Repository

class TrainingTest(unittest.TestCase):
    tearDown=old.Dev112Test.tearDown
    pid=old.Dev112Test.pid
    rev=old.Dev112Test.rev
    call=old.Dev112Test.call
    def setUp(self):
        old.Dev112Test.setUp(self)
        self.s.dev112_repo=None
        self.s.dev113_repo=Dev113Repository(self.s)
        self.repo=Dev113TrainingRepository(self.s);self.s.dev113_training_repo=self.repo
        self.deployment=[{'heroInstanceId':'a.'+h,'position':{'x':x,'y':y}} for h,x,y in [('lorn',0,1),('kai',0,2),('veil',0,3),('elia',1,4)]]
        chosen={'lorn':['rh.lorn.bash','rh.lorn.guard'],'kai':['rh.kai.barrage','rh.kai.raven_pierce'],'veil':['rh.veil.energy_blast','rh.veil.rust_weapon'],'elia':['rh.elia.heal','rh.elia.dispel']}
        # Server-owned fixture, not an exposed grant or stat-writing API.
        with self.s.txn() as db:
            p=self.pid(db,self.a)
            for h,ids in chosen.items():
                template=self.repo.templates['rh.'+h];owned=[s for s in template['skillIds'] if s!=template['basicAttackSkillId']]
                db.execute('INSERT INTO player_hero_global(hero_instance_id,player_id,star,unlocked_skills_json,equipped_skills_json,slot_count,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(hero_instance_id) DO UPDATE SET star=excluded.star,unlocked_skills_json=excluded.unlocked_skills_json,equipped_skills_json=excluded.equipped_skills_json,slot_count=excluded.slot_count',('a.'+h,p,3,json.dumps(owned),json.dumps(ids),2,self.now))
            db.execute('UPDATE player_hero SET level=2 WHERE hero_instance_id=?',('a.kai',))
            for i,h,t,l in [('sword','lorn','sword_1h',2),('shield','lorn','round_shield',1),('bow','kai','bow_2h',3)]:
                db.execute('INSERT INTO dev113p_equipment VALUES(?,?,?,?,?,?,?)',('eq.'+i,p,'rh.equipment.'+t,1,l,'legendary','a.'+h))
    def post(self,route,body,status=200,who=0):return self.call('/v1/dev113/training/'+route,body,who,status)
    def enter(self,deployment=None,status=200,who=0,**extra):
        return self.post('entry',{'requestId':old.rid(),'expectedRevision':self.rev(self.a if who==0 else self.b),'scenarioId':SID,'deployment':self.deployment if deployment is None else deployment,**extra},status,who)
    def act(self,t,step,cmd,status=200,who=0):return self.post('action',{'requestId':old.rid(),'sessionId':t,'expectedStep':step,'command':cmd},status,who)
    def test_projection_recovery_and_isolation(self):
        e=self.enter();t=e['sessionId'];self.assertTrue(e['trainingOnly']);self.assertEqual(e['participants'],[r['heroInstanceId'] for r in self.deployment]);self.assertEqual(len(e['deploymentSha256']),64)
        templates={u['id']:u for u in e['deploymentPack']['units']};self.assertEqual(templates['rh.lorn:instance:a.lorn']['weaponAttackBonus'],7);self.assertEqual(templates['rh.kai:instance:a.kai']['weaponAttackBonus'],12)
        self.assertEqual({u['instanceId'] for u in e['deploymentPack']['scenarios'][0]['units'] if u['teamId']=='blue'},set(e['participants']))
        self.assertEqual(self.call('/v1/dev113/battle/active',status=409),'BATTLE_CONTENT_CHANGED');self.assertEqual(self.call('/v1/dev113/training/active',who=1),{'session':None})
        self.assertEqual(self.act(t,0,old.cast('a.lorn','rh.lorn.bash','rh.training.marauder.1'),404,1),'BATTLE_NOT_FOUND')
        self.assertEqual(self.post('equip-skills',{'requestId':old.rid(),'expectedRevision':self.rev(),'heroInstanceId':'a.lorn','equippedSkillIds':[]},409),'BATTLE_ALREADY_ACTIVE')
        # Admin-side mutation must not change the pinned in-progress battle.
        with self.s.txn() as db:db.execute('UPDATE dev113p_equipment SET enhancement_level=0 WHERE instance_id=?',('eq.sword',))
        self.s.dev113_training_repo=Dev113TrainingRepository(self.s)
        again=self.call('/v1/dev113/training/active')['session'];self.assertEqual(again['deploymentSha256'],e['deploymentSha256']);self.assertEqual(again['battle'],e['battle']);self.assertEqual(again['deploymentPack'],e['deploymentPack'])
        self.assertEqual(self.post('settle',{'requestId':old.rid(),'sessionId':t,'expectedStep':0},409),'BATTLE_NOT_FINISHED')
        self.post('forfeit',{'requestId':old.rid(),'sessionId':t});self.assertIsNone(self.call('/v1/dev113/training/active')['session'])
    def test_invalid_deployments_and_equipment(self):
        self.assertEqual(self.enter(self.deployment[:1],400),'TRAINING_DEPLOYMENT_INVALID')
        self.assertEqual(self.enter([self.deployment[0],self.deployment[0]],400),'TRAINING_DEPLOYMENT_INVALID')
        self.assertEqual(self.enter([self.deployment[0],{**self.deployment[1],'position':self.deployment[0]['position']}],400),'TRAINING_DEPLOYMENT_INVALID')
        self.assertEqual(self.enter([self.deployment[0],{**self.deployment[1],'position':{'x':2,'y':1}}],400),'TRAINING_DEPLOYMENT_INVALID')
        self.assertEqual(self.enter([self.deployment[0],{**self.deployment[1],'stats':{'atk':99999}}],400),'TRAINING_DEPLOYMENT_INVALID')
        self.assertEqual(self.enter(status=403,who=1),'BATTLE_ROSTER_NOT_OWNED')
        self.assertEqual(self.enter(status=400,contentSha256='fake'),'INVALID_REQUEST')
        with self.s.txn() as db:db.execute('UPDATE player_hero_global SET equipped_skills_json=? WHERE hero_instance_id=?',(json.dumps(['rh.lorn.bash','rh.lorn.guard','rh.lorn.guard_oath']),'a.lorn'))
        self.assertEqual(self.enter(status=409),'HERO_SKILL_LOADOUT_INVALID')
        with self.s.txn() as db:
            db.execute('UPDATE player_hero_global SET equipped_skills_json=? WHERE hero_instance_id=?',(json.dumps(['rh.lorn.bash']),'a.lorn'))
            db.execute('UPDATE dev113p_equipment SET equipped_hero_id=? WHERE instance_id=?',('a.lorn','eq.bow'))
        self.assertEqual(self.enter(status=409),'TRAINING_BUILD_INVALID')
        with self.s.txn() as db:
            db.execute('UPDATE dev113p_equipment SET equipped_hero_id=? WHERE instance_id=?',('a.kai','eq.bow'))
            db.execute('UPDATE dev113p_equipment SET player_id=? WHERE instance_id=?',(self.pid(db,self.b),'eq.bow'))
        self.assertEqual(self.enter(status=403),'HERO_EQUIPMENT_NOT_OWNED')
        self.assertIsNone(self.call('/v1/dev113/training/active')['session'])
    def test_real_client_training_and_settlement(self):
        before=self.s.hero_roster(self.a);progress=self.s.player_state(self.a)['progress']
        report=subprocess.run(['node','tests/run-dev113p-training-client.js'],input=json.dumps({'baseUrl':f'http://127.0.0.1:{self.server.server_address[1]}','token':self.tokens[0],'deployment':self.deployment,'revision':self.rev()}),text=True,cwd=old.ROOT,capture_output=True,timeout=100)
        self.assertEqual(report.returncode,0,report.stdout+'\n'+report.stderr);print(report.stdout.strip());self.assertIn('DEV113P_CLIENT_PASS',report.stdout)
        self.assertEqual(self.s.player_state(self.a)['progress'],progress)
        oldheroes={h['instanceId']:h for h in before['heroes']};after=self.s.hero_roster(self.a)['heroes']
        for h in after:
            prior=oldheroes[h['instanceId']]
            if h['instanceId'] in {r['heroInstanceId'] for r in self.deployment}:
                self.assertEqual((h['level'],h['experience']),(3 if prior['level']==2 and prior['experience']+120>=150 else 2 if prior['level']==1 else prior['level'],120 if prior['level']==2 else 20))
            else:self.assertEqual(h,prior)
    def test_bench_three_slots_and_rollback(self):
        # Use an explicitly authorized third slot; this test does not add an unlock rule.
        with self.s.txn() as db:
            db.execute('UPDATE player_hero_global SET slot_count=3 WHERE hero_instance_id=?',('a.lorn',))
            db.execute('UPDATE player_hero_global SET unlocked_skills_json=?,equipped_skills_json=? WHERE hero_instance_id=?',(json.dumps(['rh.lorn.guard_oath']),json.dumps([]),'a.lorn'))
        request={'requestId':old.rid(),'expectedRevision':self.rev(),'heroInstanceId':'a.lorn'}
        migrated=self.post('migrate-skills',request);self.assertEqual(migrated['added'],['rh.lorn.guard','rh.lorn.bash']);self.assertEqual(migrated['skillSlots'],3);self.assertEqual(migrated,self.post('migrate-skills',request))
        self.assertEqual(self.post('migrate-skills',{**request,'requestId':old.rid(),'expectedRevision':self.rev()})['added'],[])
        self.assertEqual(self.post('equip-skills',{'requestId':old.rid(),'expectedRevision':self.rev(),'heroInstanceId':'a.lorn','equippedSkillIds':['rh.lorn.guard','rh.lorn.guard_oath','rh.lorn.bash']})['equippedSkillIds'],['rh.lorn.guard','rh.lorn.guard_oath','rh.lorn.bash'])
        self.assertEqual(self.post('equip-skills',{'requestId':old.rid(),'expectedRevision':self.rev(),'heroInstanceId':'a.lorn','equippedSkillIds':['rh.kai.barrage']},409),'HERO_SKILL_LOADOUT_INVALID')
        before=self.s.hero_roster(self.a);progress=self.s.player_state(self.a)['progress'];original=self.repo._settlement_extra;failed=[]
        def fail_once(*args):
            result=original(*args)
            if not failed:failed.append(True);raise RuntimeError('injected after all hero XP writes')
            return result
        self.repo._settlement_extra=fail_once
        report=subprocess.run(['node','tests/run-dev113p-training-client.js'],input=json.dumps({'baseUrl':f'http://127.0.0.1:{self.server.server_address[1]}','token':self.tokens[0],'deployment':self.deployment[:3],'revision':self.rev(),'failOnce':True}),text=True,cwd=old.ROOT,capture_output=True,timeout=100)
        self.assertEqual(report.returncode,0,report.stdout+'\n'+report.stderr);self.assertEqual(len(failed),1);print(report.stdout.strip())
        after=self.s.hero_roster(self.a);self.assertEqual(next(h for h in after['heroes'] if h['instanceId']=='a.elia'),next(h for h in before['heroes'] if h['instanceId']=='a.elia'));self.assertEqual(self.s.player_state(self.a)['progress'],progress)
        with self.s.read_db() as db:self.assertEqual(db.execute('SELECT COUNT(*) FROM battle_settle_log WHERE player_id=?',(self.pid(db,self.a),)).fetchone()[0],1)
    def test_actual_training_deployment_ui(self):
        report=subprocess.run(['node','tests/run-dev113p-training-ui.js'],input=json.dumps({'baseUrl':f'http://127.0.0.1:{self.server.server_address[1]}','token':self.tokens[0],'deployment':self.deployment}),text=True,cwd=old.ROOT,capture_output=True,timeout=90)
        self.assertEqual(report.returncode,0,report.stdout+'\n'+report.stderr);self.assertIn('DEV113P_UI_PASS',report.stdout);print(report.stdout.strip())
    def test_sqlite_backup_recovery(self):
        e=self.enter();t=e['sessionId'];backup=Path(self.tmp.name)/'backup.sqlite'
        # Use SQLite's backup API, not a raw copy of the WAL-mode database.
        with self.s.read_db() as src,sqlite3.connect(backup) as dest:src.backup(dest)
        cfg=copy.copy(self.cfg);cfg.db_path=str(backup)
        restored=old.OnlineService(cfg,old.CaptureSMS(),clock=lambda:self.now);other=Dev113TrainingRepository(restored)
        self.assertEqual(other.active(self.a)['session']['deploymentSha256'],e['deploymentSha256'])
        self.assertEqual(other.active(self.a)['session']['battle'],e['battle'])
        other.forfeit(self.a,{'sessionId':t,'requestId':old.rid()});self.assertIsNone(other.active(self.a)['session'])
        self.assertEqual(self.call('/v1/dev113/training/active')['session']['sessionId'],t)
    def test_pinned_corruption_rejected(self):
        e=self.enter();t=e['sessionId']
        with self.s.txn() as db:
            row=db.execute('SELECT reward_spec_json FROM battle_session WHERE session_id=?',(t,)).fetchone();v=json.loads(row[0]);v['training']['roster'][0]['level']=65
            db.execute('UPDATE battle_session SET reward_spec_json=? WHERE session_id=?',(json.dumps(v),t))
        self.assertEqual(self.call('/v1/dev113/training/active',status=409),'BATTLE_DEPLOYMENT_CHANGED')
        self.assertEqual(self.post('forfeit',{'requestId':old.rid(),'sessionId':t},409),'BATTLE_DEPLOYMENT_CHANGED')
if __name__=='__main__':unittest.main()

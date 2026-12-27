"""Actual HTTP/SQLite/Node authority tests, development-only content."""
import json, sys, tempfile, unittest, uuid, http.client, threading, hashlib
from pathlib import Path
from http.server import ThreadingHTTPServer
from cryptography.fernet import Fernet
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'server/src'))
from online.service import OnlineService,Config,ServiceError
from online.providers import CaptureSMS
from online.battle_repo import BattleRepository
from online.dev112_repo import Dev112Repository,CONTENT,MANIFEST
from online.http_server import Handler
from online.story_repo import StoryRepository

def rid():return str(uuid.uuid4())
def cast(u,skill,target):return {'type':'act','unitId':u,'kind':'cast','options':{'skillId':skill,'target':{'kind':'unit','unitId':target},'autoApproach':True}}
WIN=[cast('story.0-1.lorn','rh.lorn.bash','bandit.leader.1'),{'type':'act','unitId':'story.0-1.elia','kind':'move','options':{'destination':{'x':3,'y':4}}},{'type':'endHero','unitId':'story.0-1.elia'},{'type':'ackStory','presentationId':'round2'},cast('story.0-1.lorn','rh.basic.lorn','bandit.1')]
class Dev112Test(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.now=1795310000000
        self.cfg=Config(db_path=str(Path(self.tmp.name)/'db.sqlite'),pepper='x'*40,phone_key='y'*40,encryption_key=Fernet.generate_key().decode(),allow_test_auth=True)
        self.s=OnlineService(self.cfg,CaptureSMS(),clock=lambda:self.now)
        sql=ROOT/'server/src/db';self.s.setup(*(sql/x for x in ('sqlite_schema.sql','p1a_sqlite.sql','p1b_identity_sqlite.sql','p1b2_fortress_sqlite.sql','p1b2c_content_sqlite.sql','p2_battle_sqlite.sql','p3_hero_global_sqlite.sql')))
        self.repo=Dev112Repository(self.s);self.s.dev112_repo=self.repo
        self.legacy=BattleRepository(self.s,ROOT/'assets/resources/v11packs/playtest-tactical.json',ROOT/'server/src/battle/scenarios.dev.json');self.s.battle_repo=self.legacy
        self.s.story_repo=StoryRepository(self.s,ROOT/'assets/resources/story/story_catalog.json')
        self.tokens=[self.s.dev_login('dev','dev112-'+x)['accessToken'] for x in ['alpha','beta']]
        self.a,self.b=[self.s.verify_access(t) for t in self.tokens]
        self.s.bootstrap(self.a);self.s.bootstrap(self.b)
        with self.s.txn() as db:
            p=self.pid(db,self.a)
            for h in ('lorn','kai','veil','elia'):
                db.execute('INSERT INTO player_hero(hero_instance_id,player_id,hero_template_id,obtained_by,obtained_at,updated_at) VALUES(?,?,?,?,?,?)',('a.'+h,p,'rh.'+h,'test',self.now,self.now))
            db.execute('INSERT INTO player_hero_global(hero_instance_id,player_id,unlocked_skills_json,equipped_skills_json,slot_count,updated_at) VALUES(?,?,?,?,?,?)',('a.lorn',p,'["rh.lorn.guard_oath"]','[]',2,self.now))
        Handler.service=self.s; Handler.allowed_dev_cors_origin=None
        self.server=ThreadingHTTPServer(('127.0.0.1',0),Handler);self.thread=threading.Thread(target=self.server.serve_forever,daemon=True);self.thread.start()
    def tearDown(self):
        self.server.shutdown();self.server.server_close();self.thread.join(timeout=5);self.tmp.cleanup()
    def pid(self,db,account):return db.execute('SELECT player_id FROM player_profile WHERE account_id=?',(account,)).fetchone()[0]
    def rev(self,a=None):return self.s.player_state(a or self.a)['stateRevision']
    def call(self,path,body=None,who=0,status=200):
        c=http.client.HTTPConnection('127.0.0.1',self.server.server_address[1],timeout=15)
        headers={'Content-Type':'application/json'}
        if who is not None:headers['Authorization']='Bearer '+self.tokens[who]
        try:
            c.request('GET' if body is None else 'POST',path,body=None if body is None else json.dumps(body),headers=headers)
            r=c.getresponse();data=json.loads(r.read());self.assertEqual(r.status,status,data);return data['data'] if status==200 else data['msg']
        finally:c.close()
    def post(self,route,body,status=200,who=0):return self.call('/v1/dev112/'+route,body,who,status)
    def entry(self,sid='story.0-1',**extra):return self.post('battle/entry',dict(requestId=rid(),scenarioId=sid,expectedRevision=self.rev(),**extra))
    def action(self,t,step,cmd,status=200,who=0,request=None):return self.post('battle/action',dict(sessionId=t,expectedStep=step,command=cmd,requestId=request or rid()),status,who)
    def err(self,code,fn):
        with self.assertRaises(ServiceError) as e:fn()
        self.assertEqual(e.exception.code,code)
    def test_real_http_story_victory_no_rewards_reconnect_and_replay(self):
        before=self.s.player_state(self.a)
        self.assertEqual(self.post('battle/entry',{'requestId':rid(),'scenarioId':'story.0-2','expectedRevision':self.rev()},403),'BATTLE_STORY_LOCKED')
        e=self.entry();t=e['sessionId'];self.assertTrue(e['previewOnly']);self.assertEqual(e['contentSha256'],hashlib.sha256(CONTENT.read_bytes()).hexdigest());self.assertEqual(e['contentVersion'],'rh-v35-dev101-story-candidate-1')
        self.assertEqual(self.action(t,0,WIN[0],404,who=1),'BATTLE_NOT_FOUND')
        self.assertEqual(self.call('/v1/battle/active',status=409),'BATTLE_CONTENT_CHANGED')
        self.assertEqual(self.call('/v1/battle/forfeit',{'sessionId':t,'requestId':rid()},status=409),'BATTLE_CONTENT_CHANGED')
        self.assertEqual(self.post('battle/settle',{'sessionId':t,'requestId':rid(),'expectedStep':0,'outcome':'victory'},400),'INVALID_REQUEST')
        self.assertEqual(self.post('battle/settle',{'sessionId':t,'requestId':rid(),'expectedStep':0},409),'BATTLE_NOT_FINISHED')
        self.assertEqual(self.action(t,0,cast('bandit.leader.1','story.bandit.slash','story.0-1.lorn'),409),'BATTLE_ILLEGAL_ACTION')
        self.assertEqual(self.action(t,0,cast('story.0-1.lorn','rh.lorn.road_sunder','bandit.leader.1'),409),'BATTLE_ILLEGAL_ACTION')
        self.assertEqual(self.action(t,False,WIN[0],409),'BATTLE_STEP_CONFLICT')
        request=rid();one=self.action(t,0,WIN[0],request=request);self.assertEqual(one,self.action(t,0,WIN[0],request=request))
        self.assertEqual(self.action(t,0,WIN[1],409,request=request),'BATTLE_IDEMPOTENCY_CONFLICT')
        self.assertEqual(self.action(t,0,WIN[1],409),'BATTLE_STEP_CONFLICT')
        # Fresh service/repository objects, same SQLite file. No client snapshot input.
        new=OnlineService(self.cfg,CaptureSMS(),clock=lambda:self.now);new.dev112_repo=Dev112Repository(new);self.s.dev112_repo=new.dev112_repo
        active=self.call('/v1/dev112/battle/active')['session'];self.assertEqual(active['battle'],one['battle']);self.assertEqual(active['step'],1)
        self.assertEqual(self.action(t,0,WIN[0],request=request),one)
        for i,c in enumerate(WIN[1:],1):last=self.action(t,i,c)
        self.assertEqual(last['battle']['outcome'],'victory');self.assertEqual(last['battle']['round'],2)
        settle=dict(sessionId=t,requestId=rid(),expectedStep=len(WIN));result=self.post('battle/settle',settle)
        self.assertEqual(result['credited'],{'accountItems':{},'fortressResources':{}});self.assertEqual(result['heroProgress'],[]);self.assertEqual(self.post('battle/settle',settle),result)
        self.assertEqual(self.post('battle/settle',{**settle,'requestId':rid()},409),'BATTLE_NOT_ACTIVE');self.assertEqual(before,self.s.player_state(self.a));self.assertIsNone(self.call('/v1/dev112/battle/active')['session'])
        with self.s.read_db() as db:self.assertEqual(db.execute('SELECT COUNT(*) FROM battle_settle_log WHERE ticket_id=?',(t,)).fetchone()[0],1)
        out=ROOT/'tests/.build-reports/dev112';out.mkdir(parents=True,exist_ok=True);(out/'server-story01-trace.json').write_text(json.dumps({'commands':WIN,'entry':{k:e[k] for k in ('contentVersion','contentSha256','engineSha256','previewOnly')},'round':last['battle']['round'],'settlement':result,'accountUnchanged':True},indent=2,ensure_ascii=False)+'\n')
    def test_inventory_and_slot_guards(self):
        for h,expected in [('lorn',['rh.lorn.guard','rh.lorn.bash']),('kai',['rh.kai.shot','rh.kai.barrage']),('veil',['rh.veil.energy_blast','rh.veil.rust_weapon']),('elia',['rh.elia.heal','rh.elia.dispel'])]:
            b=dict(requestId=rid(),expectedRevision=self.rev(),heroInstanceId='a.'+h);one=self.post('heroes/migrate-skills',b);self.assertEqual(one['added'],expected);self.assertEqual(one['equippedSkillIds'],[]);self.assertEqual(one['skillSlots'],2);self.assertEqual(self.post('heroes/migrate-skills',b),one)
            again=self.post('heroes/migrate-skills',{**b,'requestId':rid(),'expectedRevision':self.rev()});self.assertEqual(again['added'],[]);self.assertEqual(again['stateRevision'],self.rev())
        def equip(ids,status=200):return self.post('heroes/equip-skills',dict(requestId=rid(),expectedRevision=self.rev(),heroInstanceId='a.lorn',equippedSkillIds=ids),status)
        for ids in [['rh.kai.shot'],['rh.basic.lorn'],['rh.lorn.road_sunder'],['rh.lorn.guard','rh.lorn.guard'],['rh.lorn.guard','rh.lorn.bash','rh.lorn.guard_oath'],[None,'rh.lorn.guard']]:self.assertEqual(equip(ids,409),'HERO_SKILL_LOADOUT_INVALID')
        self.assertEqual(equip(['rh.lorn.guard','rh.lorn.guard_oath'])['equippedSkillIds'],['rh.lorn.guard','rh.lorn.guard_oath'])
        self.assertEqual(self.post('heroes/migrate-skills',dict(requestId=rid(),expectedRevision=self.rev(self.b),heroInstanceId='a.lorn'),403,1),'BATTLE_ROSTER_NOT_OWNED')
        self.assertEqual(self.post('heroes/equip-skills',dict(requestId=rid(),expectedRevision='1',heroInstanceId='a.lorn',equippedSkillIds=[]),409),'CONFLICT_VERSION')
        t=self.entry()['sessionId'];self.assertEqual(equip([],409),'BATTLE_ALREADY_ACTIVE');self.post('battle/forfeit',dict(sessionId=t,requestId=rid()))
        self.assertEqual(self.s.hero_roster(self.a)['heroes'][0]['templateId'],'rh.elia') # sorted by same obtained time then ID
        lorn=next(x for x in self.s.hero_roster(self.a)['heroes'] if x['instanceId']=='a.lorn');self.assertEqual(lorn['equippedSkillIds'],['rh.lorn.guard','rh.lorn.guard_oath']);self.assertEqual(lorn['skillSlots'],2)
    def test_version_pins_and_opt_in(self):
        self.assertEqual(self.call('/v1/dev112/battle/active',who=None,status=401),'AUTH_REQUIRED')
        self.s.dev112_repo=None;self.assertEqual(self.call('/v1/dev112/battle/active',status=404),'NOT_FOUND');self.s.dev112_repo=self.repo
        self.cfg.allow_test_auth=False;self.assertEqual(self.call('/v1/dev112/battle/active',status=404),'NOT_FOUND');self.cfg.allow_test_auth=True
        with self.assertRaises(ValueError):BattleRepository(self.s,CONTENT,MANIFEST)
        e=self.entry();t=e['sessionId'];old=self.repo.engine_sha;self.repo.engine_sha='0'*64
        self.assertEqual(self.call('/v1/dev112/battle/active',status=409),'BATTLE_ENGINE_CHANGED');self.assertEqual(self.action(t,0,WIN[0],409),'BATTLE_ENGINE_CHANGED');self.repo.engine_sha=old
        with self.s.txn() as db:db.execute('UPDATE player_state_head SET content_release_id=? WHERE player_id=?',('changed',self.pid(db,self.a)))
        self.assertEqual(self.call('/v1/dev112/battle/active',status=409),'BATTLE_CONTENT_CHANGED');self.assertEqual(self.action(t,0,WIN[0],409),'BATTLE_CONTENT_CHANGED')
        with self.s.txn() as db:db.execute('UPDATE player_state_head SET content_release_id=? WHERE player_id=?',('p1b-dev',self.pid(db,self.a)))
        self.assertEqual(self.call('/v1/dev112/battle/active')['session']['step'],0)
        self.now+=24*3600*1000+1;self.tokens[0]=self.s.dev_login('dev','dev112-alpha')['accessToken'];self.assertIsNone(self.call('/v1/dev112/battle/active')['session'])
    def test_story02_ack_gate(self):
        with self.s.txn() as db:
            p=self.pid(db,self.a);db.execute('UPDATE player_progress SET active_node_id=? WHERE player_id=?',('0-2',p))
        e=self.entry('story.0-2');t=e['sessionId'];self.assertEqual(self.action(t,0,WIN[0],409),'BATTLE_ILLEGAL_ACTION')
        self.assertEqual(self.action(t,0,{'type':'ackStory','presentationId':'wrong'},409),'BATTLE_ILLEGAL_ACTION')
        queue=e['battle']['state']['storyState']['queue'];self.assertTrue(queue)
        step=0
        while queue:
            r=self.action(t,step,{'type':'ackStory','presentationId':queue[0]});step+=1;queue=r['battle']['state']['storyState']['queue']
        self.assertEqual(self.call('/v1/dev112/battle/active')['session']['step'],step)
        self.post('battle/forfeit',dict(sessionId=t,requestId=rid()))
    def test_story02_full_http_escape(self):
        with self.s.txn() as db:
            p=self.pid(db,self.a);db.execute('UPDATE player_progress SET active_node_id=? WHERE player_id=?',('0-2',p))
        before=self.s.player_state(self.a);e=self.entry('story.0-2');t=e['sessionId']
        commands=json.loads((ROOT/'tests/fixtures/dev112_story02_commands.json').read_text())
        for i,c in enumerate(commands):
            last=self.action(t,i,c)
            if i in (3,8,12):self.assertEqual(self.call('/v1/dev112/battle/active')['session']['battle'],last['battle'])
        self.assertEqual(last['battle']['outcome'],'victory');self.assertEqual(last['battle']['round'],4)
        for u in ('story.0-2.lorn','story.0-2.elia'):
            self.assertEqual(next(x for x in last['battle']['state']['battle']['units'] if x['unitId']==u)['storyPresence'],'withdrawn')
        receipt=self.post('battle/settle',dict(sessionId=t,requestId=rid(),expectedStep=len(commands)))
        self.assertEqual(receipt['outcome'],'victory');self.assertEqual(before,self.s.player_state(self.a))
        out=ROOT/'tests/.build-reports/dev112';out.mkdir(parents=True,exist_ok=True);(out/'server-story02-trace.json').write_text(json.dumps({'commands':commands,'round':last['battle']['round'],'outcome':receipt['outcome'],'escaped':2,'settlement':receipt,'accountUnchanged':True},indent=2,ensure_ascii=False)+'\n')
    def test_atomic_settlement_and_entry_concurrency(self):
        import concurrent.futures
        b={'scenarioId':'story.0-1','expectedRevision':self.rev()}
        def enter(_):
            try:return self.repo.entry(self.a,{**b,'requestId':rid()})
            except ServiceError as ex:return ex.code
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:results=list(pool.map(enter,[0,1]))
        self.assertEqual(results.count('BATTLE_ALREADY_ACTIVE'),1);t=next(x['sessionId'] for x in results if isinstance(x,dict))
        for i,c in enumerate(WIN):self.action(t,i,c)
        remember=self.repo._remember
        def crash(db,p,rid,endpoint,fp,response):
            if endpoint.endswith('/settle'):raise RuntimeError('injected commit failure')
            return remember(db,p,rid,endpoint,fp,response)
        self.repo._remember=crash;before=self.s.player_state(self.a);req={'requestId':rid(),'sessionId':t,'expectedStep':len(WIN)}
        with self.assertRaises(RuntimeError):self.repo.settle(self.a,req)
        self.repo._remember=remember
        with self.s.read_db() as db:
            self.assertEqual(db.execute('SELECT status FROM battle_session WHERE session_id=?',(t,)).fetchone()[0],'active');self.assertEqual(db.execute('SELECT COUNT(*) FROM battle_settle_log WHERE ticket_id=?',(t,)).fetchone()[0],0)
        self.assertEqual(self.repo.settle(self.a,req)['outcome'],'victory');self.assertEqual(self.s.player_state(self.a),before)
if __name__=='__main__':unittest.main()

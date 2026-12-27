"""P2 V11 server-authoritative battle sessions (SQLite development reference).

Players submit *intent actions*, not snapshots or victory declarations. Every
accepted command is replayed through the compiled original V11 TypeScript engine.
Financial awards and receipts commit in the SAME SQLite transaction.

This adapter intentionally only supports the fixed initial scenario deployment;
custom deployments/skills must pass a future authenticated roster validator.
Never deploy this SQLite/Node-per-action reference server as a public endpoint.
"""
from __future__ import annotations
import hashlib
import json
import re
import subprocess
import uuid
from pathlib import Path

from .service import ServiceError
from .runtime_fingerprint import legacy_engine_digest
from . import battle_event_feed as event_feed

ROOT=Path(__file__).resolve().parents[3]
RUNNER=ROOT/'server'/'src'/'battle'/'replay_v11.js'
UUID_PATTERN=re.compile(r'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$',re.I)
SHA=re.compile(r'^[0-9a-f]{64}$')
MAX_STEPS=256
SESSION_TTL_MS=24*60*60*1000


def canonical(obj):
    return json.dumps(obj,sort_keys=True,ensure_ascii=False,separators=(',',':'),allow_nan=False)


def fail(code,status=400):
    raise ServiceError(code,status)


class BattleRepository:
    endpoint_prefix = "/v1/battle"
    preview_only = False

    def _accept_development_pack(self,pack):
        return self.preview_only

    def __init__(self, service, content_path, manifest_path, *, node='node', runner=RUNNER):
        self.service=service
        self.content_path=Path(content_path).resolve()
        self.runner=Path(runner).resolve()
        self.node=node
        raw=self.content_path.read_bytes()
        self.content_sha=hashlib.sha256(raw).hexdigest()
        pack=json.loads(raw)
        if pack.get('ravenholdtProfile',{}).get('approval')=='development_only' and not self._accept_development_pack(pack):
            raise ValueError('Development-only pack requires isolated preview repository')
        self.content_version=pack.get('contentVersion')
        scenario_ids={s['id'] for s in pack['scenarios']}
        manifest=json.loads(Path(manifest_path).read_text(encoding='utf8'))
        curve=manifest.get('heroXpRequiredByLevel')
        self.hero_xp_curve=curve
        if curve is not None and (not isinstance(curve,list) or len(curve)!=64 or
            any(type(n)!=int or not 1<=n<=100000000 for n in curve)):
            raise ValueError('Invalid hero XP requirement table')
        if manifest.get('schemaVersion')!=1: raise ValueError('Invalid P2 manifest schema')
        self.scenarios={}
        for row in manifest['scenarios']:
            sid=row['scenarioId'];mode=row['mode']
            if sid not in scenario_ids or sid in self.scenarios or mode not in ('dev_test','story','repeat'):
                raise ValueError('Unknown/duplicate P2 scenario or invalid mode')
            if row.get('teamId')!='blue': raise ValueError('P2 fixed blue-team deployment only')
            if mode=='story' and (not row.get('storyNodeId') or not row.get('nextNodeId')):
                raise ValueError('Story node identifiers required')
            if mode=='repeat':
                raise ValueError('P2 repeat mode is disabled until stamina cost and expedition limits share the entry transaction')
            rewards=row.get('rewards',{})
            for kind in ('accountItems','fortressResources'):
                r=rewards.get(kind,{})
                if not isinstance(r,dict) or any(not isinstance(k,str) or not re.fullmatch(r'[A-Za-z0-9._-]{1,64}',k) or
                    type(v)!=int or not 0<=v<=1_000_000 for k,v in r.items()):
                    raise ValueError('Invalid server-controlled reward config')
            xp=row.get('heroExperience',{})
            if not isinstance(xp,dict) or any(k not in ('victory','defeat','draw') or
                type(v)!=int or not 0<=v<=100000 for k,v in xp.items()):
                raise ValueError('Invalid approved hero experience per outcome')
            if any(v>0 for v in xp.values()) and self.hero_xp_curve is None:
                raise ValueError('Approved hero XP curve required before awarding battle XP')
            self.scenarios[sid]=row
        if not self.runner.is_file(): raise ValueError('P2 engine adapter missing')
        compiled=ROOT/'tests' /'.build'/'assets'/'scripts'/'Battle'/'Engine'/'V11'/'TacticalPlaytestController.js'
        if not compiled.is_file():
            raise ValueError('V11 Node adapter missing: run tsc -p tests/tsconfig.core.json')
        self.engine_sha=self._engine_digest()
        with service.read_db() as db: db.executescript(event_feed.SCHEMA)
        # Production should require signed, immutable content releases and pinned compiled JS.

    def schema_ready(self, db):
        names={r['name'] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        needed={'battle_session','battle_request_log','battle_settle_log','player_state_head',
                'player_story_clear','player_item','player_hero','player_progress'}
        if not needed.issubset(names): raise RuntimeError('P2 DB incomplete: '+str(needed-names))

    def _engine_digest(self):
        return legacy_engine_digest(ROOT,self.runner)

    def _content_guard(self):
        if hashlib.sha256(self.content_path.read_bytes()).hexdigest()!=self.content_sha:
            fail('BATTLE_CONTENT_CHANGED',409)
        if self._engine_digest()!=self.engine_sha:
            fail('BATTLE_ENGINE_CHANGED',409)

    def _replay(self, scenario_id, steps):
        self._content_guard()
        payload=canonical({'contentPath':str(self.content_path),'scenarioId':scenario_id,'commands':steps})
        if len(payload)>250000: fail('BATTLE_TOO_MANY_ACTIONS',409)
        try:
            result=subprocess.run([self.node,str(self.runner)],input=payload,text=True,
                 capture_output=True,timeout=8,check=False,cwd=str(ROOT))
        except (OSError,subprocess.TimeoutExpired):
            fail('BATTLE_ENGINE_UNAVAILABLE',503)
        if result.returncode not in (0,2): fail('BATTLE_ENGINE_UNAVAILABLE',503)
        try: data=json.loads(result.stdout)
        except ValueError: fail('BATTLE_ENGINE_UNAVAILABLE',503)
        if result.returncode!=0 or not data.get('ok'): fail('BATTLE_ILLEGAL_ACTION',409)
        return {k:data[k] for k in ('phase','outcome','round','state')}

    @staticmethod
    def _uuid(value):
        if not isinstance(value,str) or not UUID_PATTERN.fullmatch(value): fail('BATTLE_INVALID_REQUEST_ID')
        return value.lower()

    def _player(self,db,account):
        self.service._require_account(db,account)
        row=db.execute('SELECT p.player_id,h.revision,h.content_release_id,g.active_node_id,'
             'g.repeat_expedition_unlocked,g.fortress_unlocked FROM player_profile p '
             'JOIN player_state_head h ON p.player_id=h.player_id '
             'JOIN player_progress g ON g.player_id=p.player_id WHERE p.account_id=?',(account,)).fetchone()
        if row is None: fail('PLAYER_NOT_BOOTSTRAPPED',404)
        return row

    def _request(self,db,p,endpoint,body):
        rid=self._uuid(body.get('requestId'))
        fingerprint=hashlib.sha256(canonical({'endpoint':endpoint,'body':body}).encode('utf8')).hexdigest()
        stored=db.execute('SELECT fingerprint,response_json FROM battle_request_log '
                         'WHERE player_id=? AND request_id=?',(p,rid)).fetchone()
        if stored:
            if stored['fingerprint']!=fingerprint: fail('BATTLE_IDEMPOTENCY_CONFLICT',409)
            return rid,fingerprint,event_feed.decode_receipt(stored['response_json'])
        return rid,fingerprint,None

    def _remember(self,db,p,rid,endpoint,fp,response):
        db.execute('INSERT INTO battle_request_log(player_id,request_id,endpoint,fingerprint,response_json,created_at) '
                   'VALUES(?,?,?,?,?,?)',(p,rid,endpoint,fp,event_feed.encode_receipt(response,canonical),self.service.now()))
        return response

    def _expiry(self,db,p):
        now=self.service.now()
        db.execute("UPDATE battle_session SET status='expired',updated_at=? "
                   "WHERE player_id=? AND status='active' AND expires_at<=?",(now,p,now))

    @staticmethod
    def _row(db,p,sid):
        row=db.execute('SELECT * FROM battle_session WHERE player_id=? AND session_id=?',(p,sid)).fetchone()
        if row is None: fail('BATTLE_NOT_FOUND',404)
        return row

    def _assert_ticket(self,row,player):
        if (row['content_sha256']!=self.content_sha or row['content_release_id']!=player['content_release_id']
            or row['scenario_id'] not in self.scenarios):
            fail('BATTLE_CONTENT_CHANGED',409)
        if row['engine_sha256']!=self.engine_sha:fail('BATTLE_ENGINE_CHANGED',409)
        self._content_guard()

    @staticmethod
    def _steps(row):
        steps=json.loads(row['steps_json'])
        if len(steps)!=row['step_count']: raise RuntimeError('Corrupted battle step count')
        return steps

    def _ownership(self,db,p,scenario_id):
        pack=json.loads(self.content_path.read_text(encoding='utf8'))
        scenario=next(s for s in pack['scenarios'] if s['id']==scenario_id)
        # Current P2 permits ONLY the author-defined initially placed heroes.
        owned={r['hero_instance_id']:r['hero_template_id'] for r in db.execute(
            'SELECT hero_instance_id,hero_template_id FROM player_hero WHERE player_id=?',(p,))}
        players=[u for u in scenario['units'] if u['teamId']=='blue']
        if len(players)<2 or any(owned.get(u['instanceId'])!=u['templateId'] for u in players):
            fail('BATTLE_ROSTER_NOT_OWNED',403)

    def _entry_fields(self):
        return {'requestId','scenarioId','expectedRevision'}

    def _prepare_entry(self,db,player,sid,body):
        self._ownership(db,player['player_id'],sid)
        return self._replay(sid,[]),{}

    def _ticket_replay(self,row,steps):
        return self._replay(row['scenario_id'],steps)

    def _ticket_view(self,config):
        return {}

    def entry(self,account,body):
        if set(body)-self._entry_fields(): fail('INVALID_REQUEST')
        sid=body.get('scenarioId')
        if not isinstance(sid,str) or sid not in self.scenarios: fail('BATTLE_SCENARIO_UNKNOWN',404)
        config=self.scenarios[sid]
        if self.preview_only and (config.get('mode')!='dev_test' or config.get('rewards') or config.get('heroExperience')):
            fail('BATTLE_PREVIEW_POLICY_INVALID',409)
        with self.service.txn() as db:
            player=self._player(db,account);p=player['player_id']
            rid,fp,cached=self._request(db,p,self.endpoint_prefix+'/entry',body)
            if cached is not None:return cached
            self._expiry(db,p)
            from ..battle.hero_session_lock_v1 import hero_active
            if hero_active(db,p,self.service.now()):fail('BATTLE_ALREADY_ACTIVE',409)
            if db.execute("SELECT 1 FROM battle_session WHERE player_id=? AND status='active'",(p,)).fetchone():
                fail('BATTLE_ALREADY_ACTIVE',409)
            if body.get('expectedRevision')!=str(player['revision']): fail('CONFLICT_VERSION',409)
            if config['mode']=='dev_test' and not self.service.cfg.allow_test_auth:
                fail('BATTLE_SCENARIO_UNKNOWN',404)
            if config['mode']=='story' and config['storyNodeId']!=player['active_node_id'] and not db.execute(
                    'SELECT 1 FROM player_story_clear WHERE player_id=? AND node_id=?',
                    (p,config['storyNodeId'])).fetchone():
                fail('BATTLE_STORY_LOCKED',403)
            if config['mode']=='repeat' and not player['repeat_expedition_unlocked']:
                fail('BATTLE_STORY_LOCKED',403)
            self._content_guard()
            result,entry_data=self._prepare_entry(db,player,sid,body)
            # Freeze the authoritative XP curve in the server-written ticket. A
            # deploy/restart changing the manifest cannot silently reprice an
            # already issued battle. Clients never provide this ticket field.
            ticket_config={**config,**entry_data}
            if any(v>0 for v in config.get('heroExperience',{}).values()):
                ticket_config['_heroXpRequiredByLevel']=list(self.hero_xp_curve or [])
            now=self.service.now();ticket=str(uuid.uuid4())
            db.execute('INSERT INTO battle_session(session_id,player_id,scenario_id,mode,story_node_id,content_sha256,'
                'engine_sha256,content_release_id,reward_spec_json,steps_json,step_count,status,created_at,expires_at,updated_at) '
                'VALUES(?,?,?,?,?,?,?,?,?,\'[]\',0,\'active\',?,?,?)',
                (ticket,p,sid,config['mode'],config.get('storyNodeId'),self.content_sha,
                 self.engine_sha,player['content_release_id'],canonical(ticket_config),now,now+SESSION_TTL_MS,now))
            event_feed.checkpoint(db,ticket,0,result)
            return self._remember(db,p,rid,self.endpoint_prefix+'/entry',fp,{'sessionId':ticket,'scenarioId':sid,
                'contentSha256':self.content_sha,'contentVersion':self.content_version,'engineSha256':self.engine_sha,
                'contentReleaseId':player['content_release_id'],'previewOnly':self.preview_only,'expiresAt':now+SESSION_TTL_MS,
                'step':0,'stateRevision':str(player['revision']),'battle':result,**self._ticket_view(ticket_config)})

    @staticmethod
    def _validate_action(cmd):
        if not isinstance(cmd,dict) or set(cmd)-{'type','unitId','kind','options'}:fail('INVALID_REQUEST')
        if cmd.get('type')=='endHero':
            if set(cmd)!={'type','unitId'}: fail('INVALID_REQUEST')
        elif cmd.get('type')=='act':
            if cmd.get('kind') not in ('move','cast','wait','continue','interact'):fail('INVALID_REQUEST')
            if not isinstance(cmd.get('options',{}),dict):fail('INVALID_REQUEST')
            options=cmd.get('options',{})
            if set(options)-{'destination','skillId','target','autoApproach','objectId','interactionActionId'}:
                fail('INVALID_REQUEST')
        else: fail('INVALID_REQUEST')
        if not isinstance(cmd.get('unitId'),str) or len(cmd['unitId'])>96: fail('INVALID_REQUEST')
        if len(canonical(cmd))>2048: fail('INVALID_REQUEST')

    def action(self,account,body):
        if set(body)-{'sessionId','requestId','expectedStep','command'}: fail('INVALID_REQUEST')
        cmd=body.get('command');self._validate_action(cmd)
        with self.service.txn() as db:
            player=self._player(db,account);p=player['player_id']
            rid,fp,cached=self._request(db,p,self.endpoint_prefix+'/action',body)
            if cached is not None:return cached
            self._expiry(db,p)
            row=self._row(db,p,body.get('sessionId'))
            if row['status']!='active': fail('BATTLE_NOT_ACTIVE',409)
            steps=self._steps(row)
            if type(body.get('expectedStep')) is not int or body['expectedStep']!=len(steps):fail('BATTLE_STEP_CONFLICT',409)
            if len(steps)>=MAX_STEPS:fail('BATTLE_TOO_MANY_ACTIONS',409)
            self._assert_ticket(row,player)
            before=self._ticket_replay(row,steps)
            result=self._ticket_replay(row,steps+[cmd]);now=self.service.now()
            record=event_feed.append(db,row['session_id'],len(steps)+1,before,result,cmd,canonical)
            db.execute('UPDATE battle_session SET steps_json=?,step_count=?,updated_at=? WHERE session_id=?',
                       (canonical(steps+[cmd]),len(steps)+1,now,row['session_id']))
            return self._remember(db,p,rid,self.endpoint_prefix+'/action',fp,{'sessionId':row['session_id'],
                      'step':len(steps)+1,'battle':result,'presentation':record})

    def active(self,account):
        with self.service.txn() as db:
            player=self._player(db,account);p=player['player_id'];self._expiry(db,p)
            row=db.execute("SELECT * FROM battle_session WHERE player_id=? AND status='active'",(p,)).fetchone()
            if row is None: return {'session':None}
            self._assert_ticket(row,player)
            return {'session':{'sessionId':row['session_id'],'scenarioId':row['scenario_id'],
                      'step':row['step_count'],'contentSha256':row['content_sha256'],
                      'contentVersion':self.content_version,'engineSha256':row['engine_sha256'],'contentReleaseId':row['content_release_id'],'previewOnly':self.preview_only,
                      'expiresAt':row['expires_at'],'battle':self._ticket_replay(row,self._steps(row)),**self._ticket_view(json.loads(row['reward_spec_json']))}}

    def presentation_sync(self,account,body):
        if set(body)-{'sessionId','cursor','limit'}:fail('INVALID_REQUEST')
        sid=body.get('sessionId'); requested=body.get('cursor');limit=body.get('limit',16)
        if not isinstance(sid,str) or len(sid)>96 or type(limit) is not int or not 1<=limit<=32:fail('INVALID_REQUEST')
        if requested is not None and (not isinstance(requested,dict) or set(requested)!={'step','engineSequence','sessionSequence'} or any(type(v) is not int or not 0<=v<=9007199254740991 for v in requested.values())):fail('INVALID_REQUEST')
        with self.service.txn() as db:
            player=self._player(db,account);p=player['player_id'];self._expiry(db,p)
            row=self._row(db,p,sid)
            if row['status']!='active':fail('BATTLE_NOT_ACTIVE',409)
            self._assert_ticket(row,player)
            return {'sessionId':sid,**event_feed.page(db,sid,row['step_count'],
                lambda: self._ticket_replay(row,self._steps(row)),requested,limit)}

    def _credit(self,db,p,config,session_id,now):
        rewards=config.get('rewards',{});credited={'accountItems':{},'fortressResources':{}}
        for item,quantity in rewards.get('accountItems',{}).items():
            if not quantity:continue
            db.execute('INSERT INTO player_item(player_id,item_id,quantity,updated_at) VALUES(?,?,?,?) '
                       'ON CONFLICT(player_id,item_id) DO UPDATE SET quantity=quantity+excluded.quantity,updated_at=excluded.updated_at',
                       (p,item,quantity,now))
            credited['accountItems'][item]=quantity
        for res,quantity in rewards.get('fortressResources',{}).items():
            if not quantity:continue
            unlocked=db.execute('SELECT g.fortress_unlocked FROM player_progress g JOIN fortress f ON f.player_id=g.player_id WHERE g.player_id=?',(p,)).fetchone()
            if not unlocked or not unlocked['fortress_unlocked']: fail('BATTLE_FORTRESS_REWARD_LOCKED',409)
            cap=db.execute('SELECT amount FROM fortress_storage_cap WHERE player_id=? AND resource_id=?',(p,res)).fetchone()
            bal=db.execute('SELECT amount FROM fortress_resource WHERE player_id=? AND resource_id=?',(p,res)).fetchone()
            if cap is None or bal is None:fail('BATTLE_FORTRESS_REWARD_LOCKED',409)
            applied=max(0,min(quantity,cap['amount']-bal['amount']))
            credited['fortressResources'][res]=applied
            if applied:
                db.execute('UPDATE fortress_resource SET amount=amount+?,updated_at=? WHERE player_id=? AND resource_id=?',
                           (applied,now,p,res))
                db.execute('UPDATE fortress SET version=version+1,updated_at=? WHERE player_id=?',(now,p))
                db.execute('INSERT INTO resource_ledger(player_id,resource_id,delta,balance_after,source,ref_id,created_at) '
                           'VALUES(?,?,?,?,?,?,?)',(p,res,applied,bal['amount']+applied,'battle_settle',session_id,now))
        return credited

    def _credit_hero_xp(self,db,p,config,scenario_id,outcome,now):
        """Never trust an XP value or hero ID supplied by the client.

        This legacy P2 engine still replays fixed author-scene stats, not account
        build snapshots. XP progress is safe to commit but battle stat scaling
        remains an M3 online authority integration gate.
        """
        amount=config.get('heroExperience',{}).get(outcome,0)
        if not amount:return []
        curve=config.get('_heroXpRequiredByLevel')
        if not isinstance(curve,list) or len(curve)!=64 or any(type(v)!=int or v<=0 for v in curve):
            fail('BATTLE_HERO_XP_CURVE_MISSING',409)
        table=db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='player_hero_global'").fetchone()
        if not table:fail('BATTLE_HERO_SCHEMA_MISSING',503)
        pack=json.loads(self.content_path.read_text(encoding='utf8'))
        scenario=next(s for s in pack['scenarios'] if s['id']==scenario_id)
        actors=[u for u in scenario['units'] if u['teamId']=='blue']
        awarded=[]
        for actor in actors:
            row=db.execute('SELECT h.hero_instance_id,h.level,g.experience '
                'FROM player_hero h LEFT JOIN player_hero_global g ON h.hero_instance_id=g.hero_instance_id '
                'WHERE h.player_id=? AND h.hero_instance_id=? AND h.hero_template_id=?',
                (p,actor['instanceId'],actor['templateId'])).fetchone()
            if row is None:fail('BATTLE_ROSTER_NOT_OWNED',403)
            lvl=row['level'];old=lvl;xp=row['experience'] or 0
            if lvl<65:
                xp+=amount
                while lvl<65 and xp>=curve[lvl-1]:
                    xp-=curve[lvl-1];lvl+=1
                if lvl==65:xp=0
            else:xp=0
            db.execute('INSERT OR IGNORE INTO player_hero_global(hero_instance_id,player_id,experience,updated_at) '
                'VALUES(?,?,0,?)',(row['hero_instance_id'],p,now))
            db.execute('UPDATE player_hero_global SET experience=?,updated_at=? WHERE hero_instance_id=? AND player_id=?',
                (xp,now,row['hero_instance_id'],p))
            db.execute('UPDATE player_hero SET level=?,updated_at=? WHERE hero_instance_id=? AND player_id=?',
                (lvl,now,row['hero_instance_id'],p))
            awarded.append({'heroInstanceId':row['hero_instance_id'],'experienceAwarded':amount,
                'oldLevel':old,'newLevel':lvl,'experienceRemaining':xp})
        return awarded

    def _settlement_extra(self,db,p,config,row,outcome,first_clear,now):
        return {}

    def settle(self,account,body):
        if set(body)-{'sessionId','requestId','expectedStep'}:fail('INVALID_REQUEST')
        with self.service.txn() as db:
            player=self._player(db,account);p=player['player_id']
            rid,fp,cached=self._request(db,p,self.endpoint_prefix+'/settle',body)
            if cached is not None:return cached
            self._expiry(db,p)
            row=self._row(db,p,body.get('sessionId'))
            if row['status']!='active':fail('BATTLE_NOT_ACTIVE',409)
            steps=self._steps(row)
            if type(body.get('expectedStep')) is not int or body['expectedStep']!=len(steps):fail('BATTLE_STEP_CONFLICT',409)
            self._assert_ticket(row,player)
            result=self._ticket_replay(row,steps)
            outcome=result['outcome']
            if outcome not in ('victory','defeat','draw'):fail('BATTLE_NOT_FINISHED',409)
            config=json.loads(row['reward_spec_json']) # Reward/plot policy pinned when ticket was issued.
            # Pinned content and intent are mandatory; never consult client-supplied outcome/rewards.
            if self.preview_only and (config.get('mode')!='dev_test' or config.get('rewards') or config.get('heroExperience')):
                fail('BATTLE_PREVIEW_POLICY_INVALID',409)
            now=self.service.now()
            rewards=config.get('rewards',{}) if outcome=='victory' else {'accountItems':{},'fortressResources':{}}
            already_cleared=(config['mode']=='story' and bool(db.execute(
                'SELECT 1 FROM player_story_clear WHERE player_id=? AND node_id=?',
                (p,config.get('storyNodeId'))).fetchone()))
            if already_cleared: rewards={'accountItems':{},'fortressResources':{}}
            credited=self._credit(db,p,config,row['session_id'],now) if outcome=='victory' and not already_cleared else {
                'accountItems':{},'fortressResources':{}}
            # Same transaction as rewards, story and the unique settlement receipt.
            hero_progress=[] if already_cleared else self._credit_hero_xp(db,p,config,row['scenario_id'],outcome,now)
            if outcome=='victory' and config['mode']=='story' and not already_cleared:
                if player['active_node_id']!=config['storyNodeId']:fail('BATTLE_STORY_LOCKED',409)
                db.execute('INSERT OR IGNORE INTO player_story_clear(player_id,node_id,first_cleared_at) VALUES(?,?,?)',
                           (p,config['storyNodeId'],now))
                db.execute('UPDATE player_progress SET active_node_id=?,updated_at=? WHERE player_id=?',
                           (config['nextNodeId'],now,p))
            extra=self._settlement_extra(db,p,config,row,outcome,config['mode']=='story' and outcome=='victory' and not already_cleared,now)
            actions_hash=hashlib.sha256(canonical(steps).encode('utf8')).hexdigest()
            db.execute('INSERT INTO battle_settle_log(ticket_id,player_id,scenario_id,result,rewards,credited,actions_hash,settled_at) '
                       'VALUES(?,?,?,?,?,?,?,?)',(row['session_id'],p,row['scenario_id'],outcome,
                         canonical(rewards),canonical(credited),actions_hash,now))
            db.execute("UPDATE battle_session SET status='settled',outcome=?,finished_at=?,updated_at=? WHERE session_id=?",
                       (outcome,now,now,row['session_id']))
            if not self.preview_only:
                db.execute('UPDATE player_state_head SET revision=revision+1,updated_at=? WHERE player_id=?',(now,p))
            response={'sessionId':row['session_id'],'outcome':outcome,'credited':credited,
                     'heroProgress':hero_progress,
                     'stateRevision':str(player['revision']+(0 if self.preview_only else 1)),'actionsHash':actions_hash,**extra}
            return self._remember(db,p,rid,self.endpoint_prefix+'/settle',fp,response)

    def forfeit(self,account,body):
        if set(body)-{'sessionId','requestId'}:fail('INVALID_REQUEST')
        with self.service.txn() as db:
            player=self._player(db,account);p=player['player_id']
            rid,fp,cached=self._request(db,p,self.endpoint_prefix+'/forfeit',body)
            if cached is not None:return cached
            self._expiry(db,p)
            row=self._row(db,p,body.get('sessionId'))
            if row['status']!='active':fail('BATTLE_NOT_ACTIVE',409)
            self._assert_ticket(row,player)
            now=self.service.now()
            db.execute("UPDATE battle_session SET status='forfeit',outcome='defeat',finished_at=?,updated_at=? WHERE session_id=?",
                       (now,now,row['session_id']))
            if not self.preview_only:
                db.execute('UPDATE player_state_head SET revision=revision+1,updated_at=? WHERE player_id=?',(now,p))
            return self._remember(db,p,rid,self.endpoint_prefix+'/forfeit',fp,{'sessionId':row['session_id'],
                    'outcome':'defeat','credited':{'accountItems':{},'fortressResources':{}},
                    'stateRevision':str(player['revision']+(0 if self.preview_only else 1))})

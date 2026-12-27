"""DEV113P free deployment acceptance. Test identities only; no story or production reward changes."""
import hashlib,json,re,subprocess
from .battle_repo import BattleRepository,ROOT,canonical,fail
from .runtime_fingerprint import legacy_engine_digest
from .dev112_repo import Dev112Repository
from .dev113_repo import CONTENT as APPROVED,APPROVAL

CONTENT=ROOT/'server/src/battle/training.dev113p.json'
MANIFEST=ROOT/'server/src/battle/scenarios.dev113p.json'
GROWTH=ROOT/'assets/resources/ravenholdt/hero-growth-v1.3.json'
XP=ROOT/'assets/resources/ravenholdt/m3-dev-experience-curve.json'
SOURCE=ROOT/'reference/RH35_DEV9_DOCS/original16.dev9.preview.pack.json'
SID='rh.dev9.original16.preview'
ID=re.compile(r'^[A-Za-z0-9._:-]{1,80}$')
def digest(x):return hashlib.sha256(canonical(x).encode('utf8')).hexdigest()

class Dev113TrainingRepository(Dev112Repository):
    endpoint_prefix='/v1/dev113/training'
    inventory_prefix=endpoint_prefix
    # Training rewards use the pre-existing dev-only XP table. No campaign or item rewards.
    preview_only=False
    def _accept_development_pack(self,pack):return pack.get('contentVersion')=='rh-v35-dev113-training-1'
    def __init__(self,service):
        if not service.cfg.allow_test_auth:raise ValueError('Training test auth required')
        self.input_hashes={p:hashlib.sha256(p.read_bytes()).hexdigest() for p in (GROWTH,XP,SOURCE,APPROVED,APPROVAL,MANIFEST)}
        BattleRepository.__init__(self,service,CONTENT,MANIFEST,runner=ROOT/'server/src/battle/replay_dev113p.js')
        self.pack=json.loads(CONTENT.read_text(encoding='utf8'))
        original=json.loads(SOURCE.read_text(encoding='utf8'));original['contentVersion']=self.content_version
        approved=json.loads(APPROVED.read_text(encoding='utf8'));approval=json.loads(APPROVAL.read_text(encoding='utf8'))
        if self.pack!=original or set(self.scenarios)!={SID} or self.scenarios[SID].get('mode')!='dev_test' or self.scenarios[SID].get('rewards') or self.scenarios[SID].get('heroExperience'):raise ValueError('Training source mismatch')
        if approval.get('status')!='DESIGN_APPROVED' or approval.get('productionEnabled') is not False or approval.get('packSha256')!=self.input_hashes[APPROVED] or approval.get('approvedDecisions')!=['J01','J02','J03','J04','J05','J06','J07']:raise ValueError('Approved source missing')
        for field in ('skills','effects','reactions','units'):
            a={x['id']:x for x in approved[field]}
            if any(x['id'] in a and x!=a[x['id']] for x in self.pack[field]):raise ValueError('Approved definitions differ')
        self.templates={u['id']:u for u in self.pack['units'] if u['id'] in ('rh.lorn','rh.kai','rh.veil','rh.elia')}
        self.xp=json.loads(XP.read_text(encoding='utf8'))
        curve=self.xp['requiredPerLevel'];awards=self.xp['heroExperienceByOutcome']
        if self.xp.get('devOnly') is not True or len(curve)!=64 or any(type(x)is not int or x<=0 for x in curve) or set(awards)!={'victory','defeat','draw'} or any(type(x)is not int or not 0<=x<=100000 for x in awards.values()):raise ValueError('Invalid training XP source')
        with service.read_db() as db:db.executescript((ROOT/'server/src/db/dev113p_equipment_sqlite.sql').read_text(encoding='utf8'))
    def _engine_digest(self):
        return legacy_engine_digest(ROOT,self.runner,training=True)

    def _content_guard(self):
        super()._content_guard()
        if any(hashlib.sha256(p.read_bytes()).hexdigest()!=v for p,v in self.input_hashes.items()):fail('BATTLE_CONTENT_CHANGED',409)
    def _entry_fields(self):return super()._entry_fields()|{'deployment'}
    def _run(self,sid,commands,**extra):
        self._content_guard();payload=canonical({'scenarioId':sid,'commands':commands,**extra})
        if len(payload)>350000:fail('BATTLE_TOO_MANY_ACTIONS',409)
        try:r=subprocess.run([self.node,str(self.runner)],input=payload,text=True,capture_output=True,timeout=8,cwd=str(ROOT))
        except (OSError,subprocess.TimeoutExpired):fail('BATTLE_ENGINE_UNAVAILABLE',503)
        if r.returncode not in (0,2):fail('BATTLE_ENGINE_UNAVAILABLE',503)
        try:d=json.loads(r.stdout)
        except ValueError:fail('BATTLE_ENGINE_UNAVAILABLE',503)
        if r.returncode or not d.get('ok'):fail('TRAINING_BUILD_INVALID' if 'roster' in extra else 'BATTLE_ILLEGAL_ACTION',409)
        return d
    def _prepare_entry(self,db,player,sid,body):
        p=player['player_id'];requested=body.get('deployment');scenario=self.pack['scenarios'][0];allowed={(x['x'],x['y']) for x in scenario['deployment']['allowedTiles']}
        if not isinstance(requested,list) or not 2<=len(requested)<=scenario['deployment']['maxUnits']:fail('TRAINING_DEPLOYMENT_INVALID')
        ids=set();tiles=set();roster=[]
        for row in requested:
            if not isinstance(row,dict) or set(row)!={'heroInstanceId','position'}:fail('TRAINING_DEPLOYMENT_INVALID')
            i=row['heroInstanceId'];tile=row['position']
            if not isinstance(i,str) or not ID.fullmatch(i) or i in ids or not isinstance(tile,dict) or set(tile)!={'x','y'} or any(type(v)is not int for v in tile.values()):fail('TRAINING_DEPLOYMENT_INVALID')
            pos=(tile['x'],tile['y'])
            if pos not in allowed or pos in tiles:fail('TRAINING_DEPLOYMENT_INVALID')
            ids.add(i);tiles.add(pos)
            h,skills,grants,owned,equipped,slots=self._hero(db,p,i)
            self._validate_loadout(equipped,owned,skills,slots)
            if not set(grants)<=set(owned):fail('HERO_PROFESSION_GRANTS_REQUIRED',409)
            g=db.execute('SELECT h.level,g.* FROM player_hero h JOIN player_hero_global g ON h.hero_instance_id=g.hero_instance_id AND h.player_id=g.player_id WHERE h.hero_instance_id=? AND h.player_id=?',(i,p)).fetchone()
            if g is None or g['injury']!='healthy' or g['expedition_id'] is not None or g['fatigue_until_ms']>self.service.now():fail('HERO_LOADOUT_LOCKED',409)
            lvl=g['level'];xp=g['experience']
            if type(lvl) is not int or not 1<=lvl<=65 or type(xp) is not int or not 0<=xp or (lvl==65 and xp!=0) or (lvl<65 and xp>=self.xp['requiredPerLevel'][lvl-1]):fail('TRAINING_BUILD_INVALID',409)
            if db.execute('SELECT 1 FROM dev113p_equipment WHERE equipped_hero_id=? AND player_id<>?',(i,p)).fetchone():fail('HERO_EQUIPMENT_NOT_OWNED',403)
            eq=[{'instanceId':e['instance_id'],'templateId':e['template_id'],'level':e['level'],'enhancementLevel':e['enhancement_level'],'quality':e['quality'],'equippedHeroId':i} for e in db.execute('SELECT * FROM dev113p_equipment WHERE player_id=? AND equipped_hero_id=? ORDER BY instance_id',(p,i))]
            if len(eq)>4:fail('TRAINING_BUILD_INVALID',409)
            try:tech=json.loads(g['class_tech_json']);breakthroughs=json.loads(g['breakthroughs_json']);legacy=json.loads(g['equipment_json'])
            except (TypeError,ValueError):fail('TRAINING_BUILD_INVALID',409)
            if not all(isinstance(x,list) for x in (tech,breakthroughs,legacy)) or any(type(v)is not int for v in tech+breakthroughs) or not isinstance(g['level'],int) or not 1<=g['level']<=65:fail('TRAINING_BUILD_INVALID',409)
            roster.append({'instanceId':i,'templateId':h['hero_template_id'],'position':tile,'level':g['level'],'star':g['star'],'experience':g['experience'],'classTechBonus':tech,'breakthroughs':breakthroughs,'legacyEquipment':legacy,'equipment':eq,'equippedSkillIds':equipped,'skillSlots':slots,'injury':g['injury']})
        d=self._run(sid,[],contentPath=str(self.content_path),growthPath=str(GROWTH),roster=roster)
        pinned={'pack':d['pack'],'roster':roster,'sources':d['sources'],'xp':self.xp,'inputHashes':{str(p.relative_to(ROOT)):v for p,v in self.input_hashes.items()}}
        return {k:d[k] for k in ('phase','outcome','round','state')},{'training':pinned,'trainingSha256':digest(pinned)}
    def _pinned(self,config):
        if {k:v for k,v in config.items() if k not in ('training','trainingSha256')}!=self.scenarios[SID]:fail('BATTLE_DEPLOYMENT_CHANGED',409)
        pinned=config.get('training');sha=config.get('trainingSha256')
        if not isinstance(pinned,dict) or digest(pinned)!=sha:fail('BATTLE_DEPLOYMENT_CHANGED',409)
        if pinned.get('pack',{}).get('contentVersion')!=self.content_version or pinned.get('xp')!=self.xp:fail('BATTLE_DEPLOYMENT_CHANGED',409)
        return pinned
    def _assert_ticket(self,row,player):
        super()._assert_ticket(row,player);self._pinned(json.loads(row['reward_spec_json']))
    def _ticket_replay(self,row,steps):
        pinned=self._pinned(json.loads(row['reward_spec_json']));d=self._run(row['scenario_id'],steps,pinnedPack=pinned['pack'])
        return {k:d[k] for k in ('phase','outcome','round','state')}
    def _ticket_view(self,config):
        p=self._pinned(config)
        return {'trainingOnly':True,'deploymentSha256':config['trainingSha256'],'deploymentPack':p['pack'],'participants':[r['instanceId'] for r in p['roster']],'statSources':p['sources']}
    def _settlement_extra(self,db,p,config,row,outcome,first_clear,now):
        pin=self._pinned(config);curve=pin['xp']['requiredPerLevel'];amount=pin['xp']['heroExperienceByOutcome'][outcome];changes=[]
        for h in pin['roster']:
            i=h['instanceId'];g=db.execute('SELECT h.level,h.hero_template_id,g.experience FROM player_hero h JOIN player_hero_global g ON h.hero_instance_id=g.hero_instance_id AND h.player_id=g.player_id WHERE h.hero_instance_id=? AND h.player_id=?',(i,p)).fetchone()
            if not g or (g['level'],g['hero_template_id'],g['experience'])!=(h['level'],h['templateId'],h['experience']):fail('HERO_PROGRESS_CHANGED',409)
            lvl=g['level'];xp=g['experience']+amount
            while lvl<65 and xp>=curve[lvl-1]:xp-=curve[lvl-1];lvl+=1
            if lvl==65:xp=0
            db.execute('UPDATE player_hero SET level=?,updated_at=? WHERE hero_instance_id=? AND player_id=?',(lvl,now,i,p))
            db.execute('UPDATE player_hero_global SET experience=?,updated_at=? WHERE hero_instance_id=? AND player_id=?',(xp,now,i,p))
            changes.append({'heroInstanceId':i,'oldLevel':g['level'],'newLevel':lvl,'experienceAwarded':amount,'experienceRemaining':xp})
        return {'heroProgress':changes,'trainingOnly':True,'deploymentSha256':config['trainingSha256']}

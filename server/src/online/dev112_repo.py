"""Opt-in local V3.5 candidate authority. No live rewards or story progression.
Fixed story deployment only. Inventory writes are explicit test-account actions;
not yet a custom account-build deployment service. Reuses the P2 session table.
"""
from .battle_repo import BattleRepository, ROOT, canonical, fail
import json

CONTENT=ROOT/'assets/resources/v11packs/story-dev101-candidate.json'
MANIFEST=ROOT/'server/src/battle/scenarios.dev112.json'

class Dev112Repository(BattleRepository):
    endpoint_prefix='/v1/dev112/battle'
    preview_only=True
    inventory_prefix='/v1/dev112/heroes'
    def __init__(self,service,content_path=CONTENT,manifest_path=MANIFEST):
        super().__init__(service,content_path,manifest_path,runner=ROOT/'server/src/battle/replay_dev112.js')
        self.pack=json.loads(self.content_path.read_text(encoding='utf8'))
        if (self.pack.get('ravenholdtProfile',{}).get('approval')!='development_only' or
            self.pack.get('contentVersion')!='rh-v35-dev101-story-candidate-1' or
            set(self.scenarios)!={'story.0-1','story.0-2'}):
            raise ValueError('DEV112 requires DEV101 candidate')
        for sid,cfg in self.scenarios.items():
            if cfg['mode']!='dev_test' or cfg.get('storyNodeId')!=sid[6:] or cfg.get('rewards') or cfg.get('heroExperience'):
                raise ValueError('DEV112 cannot issue rewarded tickets')
        expected={'warrior':['rh.lorn.guard','rh.lorn.bash'],'ranger':['rh.kai.shot','rh.kai.barrage'],'mage':['rh.veil.energy_blast','rh.veil.rust_weapon'],'priest':['rh.elia.heal','rh.elia.dispel']}
        if self.pack.get('professionSkillGrants')!=expected:raise ValueError('DEV112 invalid profession grants')
        self.templates={u['id']:u for u in self.pack['units'] if u['id'] in ('rh.lorn','rh.kai','rh.veil','rh.elia')}
        if len(self.templates)!=4:raise ValueError('Missing original templates')
    def _player(self,db,account):
        if not self.service.cfg.allow_test_auth:fail('NOT_FOUND',404)
        player=super()._player(db,account)
        if not db.execute("SELECT 1 FROM account_identity WHERE account_id=? AND provider='dev'",(account,)).fetchone():fail('NOT_FOUND',404)
        return player
    def _ownership(self,db,p,scenario_id):
        # Original plot actors are explicitly fixed, not account heroes. Refuse
        # any auto-deployed non-fixed actor; no arbitrary custom roster yet.
        scenario=next(s for s in self.pack['scenarios'] if s['id']==scenario_id)
        fixed=set(scenario.get('storyRules',{}).get('fixedUnitIds',[]))
        if any(u['teamId']=='blue' and u['instanceId'] not in fixed for u in scenario['units']):
            fail('BATTLE_ROSTER_NOT_OWNED',403)
        node=self.scenarios[scenario_id]['storyNodeId']
        player=db.execute('SELECT active_node_id FROM player_progress WHERE player_id=?',(p,)).fetchone()
        if player['active_node_id']!=node and not db.execute('SELECT 1 FROM player_story_clear WHERE player_id=? AND node_id=?',(p,node)).fetchone():
            fail('BATTLE_STORY_LOCKED',403)
    @staticmethod
    def _validate_action(cmd):
        if isinstance(cmd,dict) and cmd.get('type')=='ackStory':
            if set(cmd)!={'type','presentationId'} or not isinstance(cmd['presentationId'],str) or not 1<=len(cmd['presentationId'])<=128:
                fail('INVALID_REQUEST')
            return
        BattleRepository._validate_action(cmd)
        if cmd['type']=='act':
            opt=cmd.get('options',{})
            # Inputs are intent only; nested objects cannot carry state overrides.
            def tile(v):return isinstance(v,dict) and set(v)=={'x','y'} and all(type(x) is int and 0<=x<=10000 for x in v.values())
            if 'destination' in opt and not tile(opt['destination']):fail('INVALID_REQUEST')
            if 'target' in opt:
                t=opt['target']
                if not isinstance(t,dict) or not ((set(t)=={'kind','unitId'} and t['kind']=='unit' and isinstance(t['unitId'],str)) or (set(t) in ({'kind','x','y'},{'kind','x','y','direction'}) and t['kind']=='tile' and tile({'x':t['x'],'y':t['y']}) and ('direction' not in t or t['direction'] in ('north','east','south','west')))):fail('INVALID_REQUEST')
            if 'autoApproach' in opt and type(opt['autoApproach']) is not bool:fail('INVALID_REQUEST')
            for k in ('skillId','objectId','interactionActionId'):
                if k in opt and (not isinstance(opt[k],str) or not 1<=len(opt[k])<=128):fail('INVALID_REQUEST')
    def _inventory_player(self,db,account,body,endpoint):
        player=self._player(db,account);p=player['player_id']
        rid,fp,cached=self._request(db,p,endpoint,body)
        if cached is not None:return player,rid,fp,cached
        self._content_guard();self._expiry(db,p)
        if db.execute("SELECT 1 FROM battle_session WHERE player_id=? AND status='active'",(p,)).fetchone():fail('BATTLE_ALREADY_ACTIVE',409)
        if body.get('expectedRevision')!=str(player['revision']):fail('CONFLICT_VERSION',409)
        return player,rid,fp,None
    def _hero(self,db,p,instance):
        if not isinstance(instance,str) or not 1<=len(instance)<=128:fail('INVALID_REQUEST')
        row=db.execute('SELECT h.hero_instance_id,h.hero_template_id,g.unlocked_skills_json,g.equipped_skills_json,g.slot_count,g.expedition_id,g.injury FROM player_hero h LEFT JOIN player_hero_global g ON h.hero_instance_id=g.hero_instance_id AND h.player_id=g.player_id WHERE h.player_id=? AND h.hero_instance_id=?',(p,instance)).fetchone()
        if row is None:fail('BATTLE_ROSTER_NOT_OWNED',403)
        # Exact content template IDs, not client-supplied profession.
        template=self.templates.get(row['hero_template_id'])
        if template is None:fail('HERO_TEMPLATE_UNREVIEWED',409)
        if row['expedition_id'] is not None or row['injury']=='retired':fail('HERO_LOADOUT_LOCKED',409)
        if db.execute('SELECT 1 FROM player_hero_global WHERE hero_instance_id=? AND player_id<>?',(instance,p)).fetchone():fail('HERO_SKILL_DATA_INVALID',409)
        allowed=set(template['skillIds'])-{template['basicAttackSkillId']}
        grants=self.pack['professionSkillGrants'][template['professionId']]
        if not set(grants)<=allowed:fail('BATTLE_PREVIEW_POLICY_INVALID',409)
        try:
            owned=json.loads(row['unlocked_skills_json'] or '[]');equipped=json.loads(row['equipped_skills_json'] or '[]')
        except (ValueError,TypeError):fail('HERO_SKILL_DATA_INVALID',409)
        slots=row['slot_count'] or 2
        if not isinstance(owned,list) or any(not isinstance(x,str) for x in owned) or len(set(owned))!=len(owned) or not set(owned)<=allowed:fail('HERO_SKILL_DATA_INVALID',409)
        return row,allowed,grants,owned,equipped,slots
    @staticmethod
    def _validate_loadout(equipped,owned,allowed,slots):
        if not isinstance(equipped,list) or len(equipped)>slots or any(not isinstance(x,str) for x in equipped):fail('HERO_SKILL_LOADOUT_INVALID',409)
        used=[x for x in equipped if x is not None]
        if len(set(used))!=len(used) or not set(used)<=set(owned)&allowed:fail('HERO_SKILL_LOADOUT_INVALID',409)
    def migrate_skills(self,account,body):
        if set(body)!={'requestId','expectedRevision','heroInstanceId'}:fail('INVALID_REQUEST')
        endpoint=self.inventory_prefix+'/migrate-skills'
        with self.service.txn() as db:
            player,rid,fp,cached=self._inventory_player(db,account,body,endpoint)
            if cached is not None:return cached
            p=player['player_id'];row,allowed,grants,owned,equipped,slots=self._hero(db,p,body['heroInstanceId'])
            added=[g for g in grants if g not in owned];new=owned+added
            self._validate_loadout(equipped,new,allowed,slots)
            if added:
                now=self.service.now()
                db.execute('INSERT INTO player_hero_global(hero_instance_id,player_id,unlocked_skills_json,updated_at) VALUES(?,?,?,?) ON CONFLICT(hero_instance_id) DO UPDATE SET unlocked_skills_json=excluded.unlocked_skills_json,updated_at=excluded.updated_at',(row['hero_instance_id'],p,canonical(new),now))
                db.execute('UPDATE player_state_head SET revision=revision+1,updated_at=? WHERE player_id=?',(now,p))
            return self._remember(db,p,rid,endpoint,fp,{'heroInstanceId':row['hero_instance_id'],'added':added,'unlockedSkillIds':new,'equippedSkillIds':equipped,'skillSlots':slots,'stateRevision':str(player['revision']+bool(added))})
    def equip_skills(self,account,body):
        if set(body)!={'requestId','expectedRevision','heroInstanceId','equippedSkillIds'}:fail('INVALID_REQUEST')
        endpoint=self.inventory_prefix+'/equip-skills'
        with self.service.txn() as db:
            player,rid,fp,cached=self._inventory_player(db,account,body,endpoint)
            if cached is not None:return cached
            p=player['player_id'];row,allowed,grants,owned,equipped,slots=self._hero(db,p,body['heroInstanceId'])
            new=body['equippedSkillIds'];self._validate_loadout(new,owned,allowed,slots)
            # Global account roster uses compact ID arrays, not deployment slot arrays.
            changed=new!=equipped
            if changed:
                now=self.service.now()
                db.execute('UPDATE player_hero_global SET equipped_skills_json=?,updated_at=? WHERE hero_instance_id=? AND player_id=?',(canonical(new),now,row['hero_instance_id'],p))
                db.execute('UPDATE player_state_head SET revision=revision+1,updated_at=? WHERE player_id=?',(now,p))
            return self._remember(db,p,rid,endpoint,fp,{'heroInstanceId':row['hero_instance_id'],'equippedSkillIds':new,'stateRevision':str(player['revision']+changed)})

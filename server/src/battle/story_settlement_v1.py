"""A02-02: isolated local-test mainline progression; not a production reward service.
The existing A02/A05 preview paths remain no-reward. Never attach to live data.
"""
from __future__ import annotations
import json
from .authority_v1 import AuthorityPreview, PROFILE, ROUTES as PREVIEW_ROUTES, PREFIX as OLD_PREFIX
from ..online.battle_repo import ROOT, canonical, fail
from ..online.realm_boundary import RealmService
from ..economy.policy import load_policy, plan_story_preview
from ..economy.audit import MAX

PREFIX='/v1/preview/story-settlement-v1/battle'
RELEASE='a02-story-settlement-v1-local-test'
ROUTES={(method,path.replace(OLD_PREFIX,PREFIX,1)):handler for (method,path),handler in PREVIEW_ROUTES.items()}
ROUTES[('GET',PREFIX+'/progress')]='progress'
NEXT={'0-1':'0-2','0-2':'1-1'}
BINDING='rh_story_candidate_binding'
RECEIPT='rh_story_candidate_receipt'
XP_TABLE='dev113_account_story_xp'

class StorySettlementPreview(AuthorityPreview):
    endpoint_prefix=PREFIX
    progression_candidate=True
    reward_release_candidate=False

    def __init__(self,service):
        if (not isinstance(service,RealmService) or service.realm.environment!='local-test'
                or not service.cfg.allow_test_auth or service.cfg.content_release!=RELEASE):
            raise ValueError('Dedicated story settlement local-test service required')
        if any(getattr(service,k,None) is not None for k in ('fortress_repo','battle_repo','dev112_repo','dev113_repo','dev113_training_repo')):
            raise ValueError('Legacy writers not allowed in story settlement database')
        self.policy=load_policy()
        self._validate_rules()
        binding=(service.realm.id,RELEASE,self.policy['policyId'],self.policy['engineSha256'],self.policy['contentSha256'])
        # Claim only a freshly initialized identity database. Never adopt an existing
        # account, A02/A05 battle DB, legacy XP table, or asset/growth database.
        with service.txn() as db:
            names={r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            if ('rh_story_fortress_binding' in names) != bool(getattr(self,'joint_candidate',False)) or ('rh_fortress_economy_binding' in names and not getattr(self,'joint_candidate',False)):
                raise ValueError('Explicit joint story fortress mode required')
            if ('rh_story_reward_release_binding' in names) and not self.reward_release_candidate:
                raise ValueError('Reward release database requires explicit reward preview')
            if BINDING in names:
                rows=db.execute(f'SELECT realm_id,release_id,policy_id,engine_sha,content_sha FROM {BINDING}').fetchall()
                if len(rows)!=1 or tuple(rows[0])!=binding:
                    raise ValueError('Story settlement database binding mismatch')
                if not {XP_TABLE,RECEIPT,'battle_session'}.issubset(names):
                    raise ValueError('Incomplete story settlement database; restore or recreate')
            else:
                if ('account' not in names or db.execute('SELECT 1 FROM account LIMIT 1').fetchone()
                    or names & {'battle_session','rh_a05_preview_binding',XP_TABLE,RECEIPT,'rh_asset_receipt','rh_growth_receipt'}):
                    raise ValueError('Use a fresh dedicated identity database; no existing players or battle data')
                db.execute(f'CREATE TABLE {BINDING}(singleton INTEGER PRIMARY KEY CHECK(singleton=1), realm_id TEXT NOT NULL,release_id TEXT NOT NULL,policy_id TEXT NOT NULL,engine_sha TEXT NOT NULL,content_sha TEXT NOT NULL)')
                db.execute(f'INSERT INTO {BINDING} VALUES(1,?,?,?,?,?)',binding)
                db.execute(f'CREATE TABLE {XP_TABLE}(player_id INTEGER PRIMARY KEY REFERENCES player_profile(player_id),account_level INTEGER NOT NULL CHECK(account_level>=1),account_experience INTEGER NOT NULL CHECK(account_experience>=0 AND account_experience<100*account_level),updated_at INTEGER NOT NULL)')
                db.execute(f'CREATE TABLE {RECEIPT}(session_id TEXT PRIMARY KEY,player_id INTEGER NOT NULL REFERENCES player_profile(player_id),policy_id TEXT NOT NULL,node_id TEXT NOT NULL,first_clear INTEGER NOT NULL CHECK(first_clear IN (0,1)),xp_awarded INTEGER NOT NULL CHECK(xp_awarded>=0),result_json TEXT NOT NULL,created_at INTEGER NOT NULL)')
                db.execute(f'CREATE UNIQUE INDEX rh_story_first_once ON {RECEIPT}(player_id,node_id) WHERE first_clear=1')
        # Existing immutable engine/pack and session/presentation schema.
        # A failed first setup leaves an incomplete marker and requires explicit recovery.
        super().__init__(service)
        if (self.engine_sha,self.content_sha)!=(self.policy['engineSha256'],self.policy['contentSha256']):
            raise ValueError('Story settlement runtime does not match A08 policy')
        self.scenarios={sid:{**cfg,'storySettlementPolicy':self.policy['policyId'],
            'storyNodeId':self.policy['rules'][sid]['nodeId'],
            'nextNodeId':NEXT[self.policy['rules'][sid]['nodeId']]}
            for sid,cfg in self.scenarios.items()}

    def _validate_rules(self):
        p=self.policy
        if p['productionEnabled'] is not False or p['mutationEnabled'] is not False or set(p['rules'])!={'story.0-1','story.0-2'}:
            raise ValueError('Unexpected A08 candidate policy')
        catalog=json.loads((ROOT/'assets/resources/story/story_catalog.json').read_text(encoding='utf-8'))
        sections={s['id']:s for b in catalog['books'] for c in b['chapters'] for s in c['sections']}
        for sid,rule in p['rules'].items():
            node=rule['nodeId']; section=sections[node]
            if (sid!='story.'+node or rule['assetLines'] or rule['heroXp'] is not None
                or any(section.get('globalOnFirstClear',{}).values())
                or sections[NEXT[node]].get('unlockConditions')!=[{'kind':'storyCompleted','id':node}]):
                raise ValueError('Unsupported candidate asset/hero/global reward or story graph')

    def _player(self,db,account):
        row=super()._player(db,account)
        if row['content_release_id']!=RELEASE: fail('BATTLE_CONTENT_CHANGED',409)
        return row

    def _eligible(self,db,p,node,active):
        cleared=bool(db.execute('SELECT 1 FROM player_story_clear WHERE player_id=? AND node_id=?',(p,node)).fetchone())
        if (node!=active and not cleared) or (node=='0-2' and not db.execute('SELECT 1 FROM player_story_clear WHERE player_id=? AND node_id=?',(p,'0-1')).fetchone()):
            fail('BATTLE_STORY_LOCKED',403)
        return cleared

    def _prepare_entry(self,db,player,sid,body):
        self._eligible(db,player['player_id'],self.scenarios[sid]['storyNodeId'],player['active_node_id'])
        return super()._prepare_entry(db,player,sid,body)

    def _ticket_view(self,config):
        return {**super()._ticket_view(config),'rewardPolicy':'isolated-story-candidate',
                'policyId':self.policy['policyId'],'testProgressionEnabled':True,
                'storyNodeId':config['storyNodeId']}

    @staticmethod
    def _xp(db,p):
        row=db.execute(f'SELECT account_level,account_experience FROM {XP_TABLE} WHERE player_id=?',(p,)).fetchone()
        level,xp=tuple(row) if row else (1,0)
        if not 1<=level<=MAX//100 or not 0<=xp<100*level:
            fail('BATTLE_PREVIEW_POLICY_INVALID',409)
        return level,xp

    def progress(self,account):
        with self.service.txn() as db:
            player=self._player(db,account);p=player['player_id'];level,xp=self._xp(db,p)
            cleared=[r[0] for r in db.execute('SELECT node_id FROM player_story_clear WHERE player_id=? ORDER BY node_id',(p,))]
            return {'previewOnly':True,'productionEnabled':False,'policyId':self.policy['policyId'],
                    'stateRevision':str(player['revision']),'activeNodeId':player['active_node_id'],
                    'clearedNodeIds':cleared,'accountProgress':{'level':level,'experience':xp,'required':100*level},
                    'availableScenarios':[sid for sid,c in self.scenarios.items() if c['storyNodeId'] in cleared or c['storyNodeId']==player['active_node_id']],
                    'nextContentReady':player['active_node_id'] in NEXT}

    def _settlement_extra(self,db,p,config,row,outcome,first_clear,now):
        # Base settle has already verified owner, ticket, command count and real replay.
        # preview_only suppresses legacy asset credits and revision bump; this hook
        # owns exactly one revision update, in the same outer transaction.
        state=db.execute('SELECT g.active_node_id,h.revision FROM player_progress g JOIN player_state_head h USING(player_id) WHERE g.player_id=?',(p,)).fetchone()
        node=config['storyNodeId'];cleared=self._eligible(db,p,node,state['active_node_id'])
        try:
            plan=plan_story_preview(realm=self.service.realm.region,environment=self.service.realm.environment,
                runtime_profile=PROFILE,engine_sha256=self.engine_sha,content_sha256=self.content_sha,
                scenario_id=row['scenario_id'],session_id=row['session_id'],outcome=outcome,already_cleared=cleared)
        except (ValueError, OSError):
            fail('BATTLE_PREVIEW_POLICY_INVALID',409)
        if plan['policyId']!=self.policy['policyId'] or plan['assetLines'] or plan['heroXpPreview'] is not None:
            fail('BATTLE_PREVIEW_POLICY_INVALID',409)
        first=plan['firstClearCandidate'];amount=plan['accountXpPreview'];level,xp=self._xp(db,p)
        old_level,old_xp=level,xp;xp+=amount
        while xp>=100*level:
            xp-=100*level;level+=1
        if level>MAX//100 or state['revision']>=MAX:fail('BATTLE_PREVIEW_POLICY_INVALID',409)
        if amount:
            db.execute(f'INSERT INTO {XP_TABLE} VALUES(?,?,?,?) ON CONFLICT(player_id) DO UPDATE SET account_level=excluded.account_level,account_experience=excluded.account_experience,updated_at=excluded.updated_at',(p,level,xp,now))
        active=state['active_node_id']
        if first:
            if active!=node:fail('BATTLE_STORY_LOCKED',409)
            db.execute('INSERT INTO player_story_clear(player_id,node_id,first_cleared_at) VALUES(?,?,?)',(p,node,now))
            active=config['nextNodeId']
            db.execute('UPDATE player_progress SET active_node_id=?,updated_at=? WHERE player_id=?',(active,now,p))
        revision=state['revision']+1
        # The default candidate still has no asset or hero XP rewards. A future
        # reviewed batch coordinator must own this SAME revision bump, not add one.
        batch=self._commit_settlement_revision(db,p,row,state,plan,now)
        if db.execute('SELECT revision FROM player_state_head WHERE player_id=?',(p,)).fetchone()[0]!=revision:
            fail('CONFLICT_VERSION',409)
        result={'previewOnly':True,'productionEnabled':False,'testProgressionEnabled':True,'rewardPolicy':'isolated-story-candidate',
                'runtimeProfile':PROFILE,'policyId':plan['policyId'],'stateRevision':str(revision),
                'storyProgress':{'nodeId':node,'firstClear':first,'activeNodeId':active,'nextContentReady':active in NEXT},
                'accountProgress':{'oldLevel':old_level,'oldExperience':old_xp,'level':level,'experience':xp,'required':100*level,'awarded':amount},
                'assetRewardStatus':'not_configured','heroXpStatus':'not_configured'}
        if batch is not None:
            result['rewardBatch']=batch
            result['assetRewardStatus']='fixture_applied' if batch['assetReceipt'] is not None else 'not_configured'
            result['heroXpStatus']='fixture_applied' if batch['heroReceipts'] else 'not_configured'
        db.execute(f'INSERT INTO {RECEIPT} VALUES(?,?,?,?,?,?,?,?)',(row['session_id'],p,plan['policyId'],node,int(first),amount,canonical(result),now))
        return result

    def _commit_settlement_revision(self,db,p,row,state,plan,now):
        """Internal test seam: no reward configuration or activation in the normal listener.
        The caller has already checked authoritative replay and first-clear eligibility.
        Override only in an isolated fixture; failure must propagate to the outer txn.
        """
        rev=state['revision']
        if db.execute('UPDATE player_state_head SET revision=?,updated_at=? WHERE player_id=? AND revision=?',(rev+1,now,p,rev)).rowcount!=1:
            fail('CONFLICT_VERSION',409)
        return None

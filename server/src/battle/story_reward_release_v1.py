"""Explicit, isolated A05 -> A06 reward candidate. Never production or default.
Fixed story combat stats are unchanged. Ownership is reward eligibility only.
"""
from __future__ import annotations
import json
import re
import secrets
from pathlib import Path
from . import economy_studio as studio
from .story_settlement_v1 import StorySettlementPreview, RECEIPT, BINDING
from ..online.battle_repo import BattleRepository, canonical, fail
from ..assets.ledger import AssetLedger, Catalog
from ..assets.growth import GrowthService
from ..assets.reward_batch import RewardBatch
from ..economy.policy import local_test_catalog
from .runtime_v1 import sha

MARKER='rh_story_reward_release_binding'
ROLL='rh_story_reward_roll'
# Exact locked scenario + actor/template pair; never infer from client IDs or name suffixes.
ACTORS={
    'story.0-1': {'story.0-1.lorn':('rh.lorn','lorn'), 'story.0-1.elia':('rh.elia','elia')},
    'story.0-2': {'story.0-2.lorn':('rh.lorn__story__story.0-2.lorn','lorn'), 'story.0-2.elia':('rh.elia__story__story.0-2.elia','elia')},
}

class StoryRewardReleasePreview(StorySettlementPreview):
    reward_release_candidate=True
    joint_candidate=False

    def __init__(self,service,*,reward_file,expected_sha):
        if service.realm.environment!='local-test' or not service.cfg.allow_test_auth:
            raise ValueError('Explicit local-test reward preview required')
        if not isinstance(expected_sha,str) or not re.fullmatch('[a-f0-9]{64}',expected_sha):
            raise ValueError('Explicit reward SHA-256 required')
        c=studio.verify_file(Path(reward_file),studio.context())
        if sha(studio.canonical(c))!=expected_sha or c['draft']['binding']['kind']!='authority-default':
            raise ValueError('Reward candidate fingerprint mismatch')
        self._candidate_bytes=studio.canonical(c)
        self.reward_sha=expected_sha
        wanted=(service.realm.id,expected_sha)
        # Never adopt a default story database, even if currently empty.
        with service.txn() as db:
            names={r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            if ('rh_story_fortress_binding' in names)!=self.joint_candidate or ('rh_fortress_economy_binding' in names and not self.joint_candidate):
                raise ValueError('Explicit joint story fortress mode required')
            if MARKER in names:
                if [tuple(r) for r in db.execute(f'SELECT realm_id,reward_sha FROM {MARKER}')]!=[wanted] or not {BINDING,ROLL}.issubset(names):
                    raise ValueError('Reward release database binding mismatch or incomplete setup')
            elif BINDING in names or 'battle_session' in names or db.execute('SELECT 1 FROM account LIMIT 1').fetchone():
                raise ValueError('Fresh dedicated reward preview database required')
            else:
                db.execute(f'CREATE TABLE {MARKER}(singleton INTEGER PRIMARY KEY CHECK(singleton=1),realm_id TEXT NOT NULL,reward_sha TEXT NOT NULL)')
                db.execute(f'INSERT INTO {MARKER} VALUES(1,?,?)',wanted)
        super().__init__(service)
        for s in self.pack['scenarios']:
            expected=ACTORS[s['id']]; rules=s['storyRules']
            actual={u['instanceId']:u['templateId'] for u in s['units'] if u['teamId']=='blue' and u['instanceId'] not in rules.get('nonCombatantIds',[])}
            if actual!={k:v[0] for k,v in expected.items()} or not set(expected)<=set(rules['fixedUnitIds']):
                raise ValueError('Story actor mapping drift')
        base=local_test_catalog(environment='local-test')
        self.ledger=self._make_ledger(service,base,expected_sha)
        # Enhancement prices intentionally NOT activated by this reward listener.
        self.growth=GrowthService(self.ledger)
        self.batch=RewardBatch(self.growth,fixture_policy_id='a06-fixture-'+expected_sha)
        self.batch.install()
        with service.txn() as db:
            db.execute(f'''CREATE TABLE IF NOT EXISTS {ROLL}(
                session_id TEXT PRIMARY KEY REFERENCES battle_session(session_id),
                reward_sha TEXT NOT NULL, result_json TEXT NOT NULL,
                FOREIGN KEY(session_id) REFERENCES battle_settle_log(ticket_id) DEFERRABLE INITIALLY DEFERRED,
                FOREIGN KEY(session_id) REFERENCES {RECEIPT}(session_id) DEFERRABLE INITIALLY DEFERRED)''')

    def _make_ledger(self,service,base,expected_sha):
        return AssetLedger(service,Catalog('a06-reward-'+expected_sha,base.stacks,{'lorn','elia'},base.equipment))

    def _reward_result(self,db,p,row,plan,phase,config,now):
        return studio.preview(json.loads(self._candidate_bytes),row['scenario_id'],phase,config['rewardSeed'])

    def _prepare_entry(self,db,player,sid,body):
        result,data=super()._prepare_entry(db,player,sid,body)
        p=player['player_id']; mapping={}
        for actor,(_,template) in ACTORS[sid].items():
            owned=db.execute('SELECT hero_instance_id FROM player_hero WHERE player_id=? AND hero_template_id=? ORDER BY hero_instance_id',(p,template)).fetchall()
            if len(owned)>1:fail('REWARD_PARTICIPANT_AMBIGUOUS',409)
            if owned:
                iid=owned[0][0]; self.growth._available(self.growth._hero(db,p,iid));mapping[actor]=iid
        # Private per-ticket 256-bit CSPRNG entropy. Stable across rollback/restart;
        # never returned by ticket view or accepted from a request.
        return result,{**data,'rewardReleaseSha256':self.reward_sha,'rewardParticipants':mapping,'rewardSeed':secrets.token_hex(32)}

    def _ticket_extra_fields(self):
        return {'rewardReleaseSha256','rewardParticipants','rewardSeed'}

    def _assert_ticket(self,row,player):
        # AuthorityPreview's exact-config check does not allow additive ticket fields.
        BattleRepository._assert_ticket(self,row,player)
        config=json.loads(row['reward_spec_json'])
        extras=self._ticket_extra_fields()
        mapping=config.get('rewardParticipants')
        if (row['mode']!='dev_test' or {k:v for k,v in config.items() if k not in extras}!=self.scenarios[row['scenario_id']]
            or config.get('rewardReleaseSha256')!=self.reward_sha or not isinstance(mapping,dict)
            or not set(mapping)<=set(ACTORS[row['scenario_id']]) or any(not isinstance(v,str) for v in mapping.values())
            or len(set(mapping.values()))!=len(mapping) or not isinstance(config.get('rewardSeed'),str)
            or not re.fullmatch('[a-f0-9]{64}',config['rewardSeed'])):
            fail('REWARD_RELEASE_TICKET_MISMATCH',409)

    def _ticket_view(self,config):
        return {**super()._ticket_view(config),'rewardReleaseSha256':self.reward_sha,'rewardPreviewEnabled':True}

    def _commit_settlement_revision(self,db,p,row,state,plan,now):
        config=json.loads(row['reward_spec_json']); sid=row['scenario_id']; outcome=plan['outcome']
        phase=('first' if plan['firstClearCandidate'] else 'repeat') if outcome=='victory' else outcome
        result=self._reward_result(db,p,row,plan,phase,config,now)
        heroes=[]
        for actor,iid in sorted(config['rewardParticipants'].items()):
            h=self.growth._hero(db,p,iid)
            if h['hero_template_id']!=ACTORS[sid][actor][1]:fail('REWARD_PARTICIPANT_CHANGED',409)
            if result['heroXpPerParticipant']:
                heroes.append({'heroId':iid,'amount':result['heroXpPerParticipant']})
        account=db.execute('SELECT account_id FROM player_profile WHERE player_id=?',(p,)).fetchone()[0]
        if result['assetLines'] or heroes:
            batch=self.batch.apply_victory_in_txn(db,account,session_id=row['session_id'],expected_revision=str(state['revision']),outcome=outcome,asset_lines=result['assetLines'],hero_xp=heroes)
        else:
            batch=super()._commit_settlement_revision(db,p,row,state,plan,now)
        # Persist draws even when every pool misses. Deferred FK ties them to settlement.
        info={'rewardReleaseSha256':self.reward_sha,'phase':phase,'poolChoices':result.get('poolChoices',[]),
              'assetLines':result['assetLines'],'heroXp':heroes,'participants':config['rewardParticipants']}
        db.execute(f'INSERT INTO {ROLL} VALUES(?,?,?)',(row['session_id'],self.reward_sha,canonical(info)))
        return batch

    def _settlement_extra(self,db,p,config,row,outcome,first_clear,now):
        result=super()._settlement_extra(db,p,config,row,outcome,first_clear,now)
        result['rewardRelease']=json.loads(db.execute(f'SELECT result_json FROM {ROLL} WHERE session_id=?',(row['session_id'],)).fetchone()[0])
        db.execute(f'UPDATE {RECEIPT} SET result_json=? WHERE session_id=?',(canonical(result),row['session_id']))
        return result

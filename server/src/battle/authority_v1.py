"""Opt-in local-test preview. No progression, asset grant, or production routes."""
from __future__ import annotations
import json
from ..online.battle_repo import BattleRepository, ROOT, fail
from ..online.dev112_repo import Dev112Repository
from ..online.realm_boundary import RealmService
from ..online import battle_event_feed as feed
from .runtime_v1 import Runtime, IllegalIntent, RuntimeUnavailable, PROFILE

PREFIX='/v1/preview/authority-v1/battle'
ROUTES={('GET',PREFIX+'/active'):'active', **{('POST',PREFIX+'/'+path):method for path,method in [('entry','entry'),('action','action'),('presentation-sync','presentation_sync'),('settle','settle'),('forfeit','forfeit')]}}

class AuthorityPreview(BattleRepository):
    endpoint_prefix=PREFIX
    preview_only=True
    progression_candidate=False
    def __init__(self, service, *, runtime=None):
        if not isinstance(service,RealmService) or not service.cfg.allow_test_auth or service.realm.environment!='local-test':
            raise ValueError('A02 explicit realm test authentication required')
        with service.read_db() as db:
            bound=bool(db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='rh_story_candidate_binding'").fetchone())
            joint=bool(db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='rh_story_fortress_binding'").fetchone())
            if joint != bool(getattr(self,'joint_candidate',False)):
                raise ValueError('Joint story fortress candidate boundary mismatch')
            if bound != self.progression_candidate:
                raise ValueError('Story settlement candidate database boundary mismatch')
        if runtime is not None and type(self) is AuthorityPreview:
            raise ValueError('Custom runtime requires a dedicated preview subclass')
        self.service=service;self.runtime=Runtime() if runtime is None else runtime
        if runtime is None:self.runtime.verify_source()
        self.pack=self.runtime.pack()
        self.engine_sha=self.runtime.engine_sha;self.content_sha=self.runtime.content_sha
        self.content_version=self.pack['contentVersion'];self.hero_xp_curve=None
        self.scenarios={s['id']:{'scenarioId':s['id'],'mode':'dev_test','teamId':'blue','runtimeProfile':PROFILE} for s in self.pack['scenarios']}
        if (runtime is None and set(self.scenarios)!={'story.0-1','story.0-2'}) or self.pack.get('ravenholdtProfile',{}).get('approval')!='development_only':
            raise ValueError('Unexpected local-test story content')
        # Use the existing additive session schema and presentation journal, no legacy grants.
        # The opt-in listener serves ONLY this preview route family, never legacy battle routes.
        service.setup(ROOT/'server/src/db/sqlite_schema.sql', ROOT/'server/src/db/p1a_sqlite.sql', ROOT/'server/src/db/p1b_identity_sqlite.sql', p2_battle_ddl=ROOT/'server/src/db/p2_battle_sqlite.sql')
        with service.read_db() as db:
            db.executescript(feed.SCHEMA);self.schema_ready(db)
    def _player(self,db,account):
        if not self.service.cfg.allow_test_auth: fail('NOT_FOUND',404)
        p=super()._player(db,account)
        if not db.execute("SELECT 1 FROM account_identity WHERE account_id=? AND provider='dev'",(account,)).fetchone(): fail('NOT_FOUND',404)
        return p
    def _content_guard(self):
        # The archive is verified and copied to memory on construction. Each replay materializes exactly these bytes.
        return None
    def _ownership(self,db,p,scenario_id):
        s=next(s for s in self.pack['scenarios'] if s['id']==scenario_id)
        fixed=set(s.get('storyRules',{}).get('fixedUnitIds',[]))
        if any(u['teamId']=='blue' and u['instanceId'] not in fixed for u in s['units']):fail('BATTLE_ROSTER_NOT_OWNED',403)
    def _assert_ticket(self,row,player):
        super()._assert_ticket(row,player)
        if row['mode']!='dev_test' or json.loads(row['reward_spec_json'])!=self.scenarios[row['scenario_id']]:fail('BATTLE_PREVIEW_POLICY_INVALID',409)
    def _replay(self, scenario_id, steps):
        try: return self.runtime.replay(scenario_id,steps)
        except IllegalIntent:fail('BATTLE_ILLEGAL_ACTION',409)
        except RuntimeUnavailable:fail('BATTLE_ENGINE_UNAVAILABLE',503)
    @staticmethod
    def _validate_action(cmd):
        if isinstance(cmd,dict) and cmd.get('type')=='endFaction':
            if set(cmd)!={'type'}: fail('INVALID_REQUEST')
        else:Dev112Repository._validate_action(cmd)
    def _ticket_view(self,config):
        return {'runtimeProfile':PROFILE,'rewardPolicy':'none','productionEnabled':False}
    def _credit(self,*args):return {'accountItems':{},'fortressResources':{}}
    def _credit_hero_xp(self,*args):return []
    def _settlement_extra(self,db,p,config,row,outcome,first_clear,now):
        return {'previewOnly':True,'rewardPolicy':'none','runtimeProfile':PROFILE}

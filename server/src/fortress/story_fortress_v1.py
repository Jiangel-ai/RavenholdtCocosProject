"""A07-01-R1: explicit local-only joint story/fortress candidate; never migrate existing saves."""
from __future__ import annotations
import argparse, hashlib, json, re
from pathlib import Path
from .economy_bridge import (FortressEconomyRepository, FortressRepository, BINDING, LINK,
    LINK_DDL, RESOURCE_IDS, CONTENT, HOTSPOTS, rules, level_one_fixture)
from ..battle.story_reward_release_v1 import StoryRewardReleasePreview, MARKER as REWARD_MARKER, ROLL
from ..battle.story_settlement_v1 import RELEASE, BINDING as STORY_BINDING, RECEIPT
from ..battle import economy_studio as studio
from ..battle.studio_release import strict_json, read_regular
from ..assets.ledger import AssetLedger, Catalog
from ..online.http_server import DDL_BASE, DDL_P1A, DDL_P1B, DDL_P1B2
from ..online.service import ServiceError
from ..online.battle_repo import canonical, fail
from ..online.realm_boundary import RealmService

MARKER='rh_story_fortress_binding'
UNLOCK='rh_story_fortress_unlock'
REQUIRED={MARKER,BINDING,LINK,REWARD_MARKER,ROLL,STORY_BINDING,RECEIPT,'battle_session',
          'rh_asset_receipt','rh_asset_line','rh_reward_batch_receipt',UNLOCK}
UNLOCK_NODE='0-1'

def hashes():
    return {k:hashlib.sha256(p.read_bytes()).hexdigest() for k,p in [('fortressContentSha256',CONTENT),('hotspotsSha256',HOTSPOTS)]}

def manifest(region,reward_sha,*,fund_first_upgrade=False):
    if region not in ('cn','global') or not isinstance(reward_sha,str) or not re.fullmatch('[0-9a-f]{64}',reward_sha):
        raise ValueError('Invalid region or reward hash')
    grants={'story.0-1':{},'story.0-2':{}}
    if fund_first_upgrade:
        c=rules.load_and_validate(str(CONTENT),str(HOTSPOTS))
        grants['story.0-1']=next(b for b in c['buildings'] if b['id']=='HL01')['levels'][1]['cost']
    return {'schemaVersion':1,'purpose':'RH_JOINT_STORY_FORTRESS_CANDIDATE','productionEnabled':False,
            'region':region,'rewardSha256':reward_sha,**hashes(),'unlockOnFirstClear':UNLOCK_NODE,'firstClearResources':grants}

def validate_manifest(obj,region,reward_sha):
    wanted=manifest(region,reward_sha)
    if type(obj) is not dict or set(obj)!=set(wanted) or any(obj[k]!=v for k,v in wanted.items() if k!='firstClearResources') or type(obj['schemaVersion']) is not int:
        raise ValueError('Joint candidate binding mismatch')
    grants=obj['firstClearResources']
    if type(grants) is not dict or set(grants)!=set(wanted['firstClearResources']):raise ValueError('Invalid first clear resource nodes')
    for g in grants.values():
        if type(g) is not dict or not set(g)<=RESOURCE_IDS or any(type(n) is not int or not 1<=n<=1_000_000 for n in g.values()):
            raise ValueError('Invalid first clear resource quantities')
    return json.loads(studio.canonical(obj))

def check_marker(db,wanted):
    if [tuple(r) for r in db.execute(f'SELECT realm_id,reward_sha,manifest_sha FROM {MARKER}')]!=[wanted]:
        raise ValueError('Joint story fortress database binding mismatch')

def preflight(service, wanted=None):
    with service.read_db() as db:
        names={r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        if MARKER in names:
            if not REQUIRED<=names:raise ValueError('Incomplete joint candidate database; restore or recreate')
            if wanted is not None:check_marker(db,wanted)
        elif names & (REQUIRED-{MARKER}) or 'rh_a05_preview_binding' in names or ('account' in names and db.execute('SELECT 1 FROM account LIMIT 1').fetchone()):
            raise ValueError('Fresh dedicated joint candidate database required')

class JointFortressRepository(FortressEconomyRepository):
    def __init__(self,service,catalog,wanted,starter=None):
        if not isinstance(service,RealmService) or service.realm.environment!='local-test' or not service.cfg.allow_test_auth or service.cfg.content_release!=RELEASE or service.fortress_repo is not None:
            raise ValueError('Explicit joint candidate required')
        content=rules.load_and_validate(str(CONTENT),str(HOTSPOTS))
        FortressRepository.__init__(self,service,content,hotspots=json.loads(HOTSPOTS.read_text(encoding='utf-8')))
        self.asset_catalog=catalog;self.wanted=wanted;self.starter=starter
        from ..economy.policy import load_policy
        policy=load_policy();self.story_binding=(service.realm.id,RELEASE,policy['policyId'],policy['engineSha256'],policy['contentSha256'])
        h=hashes();self.binding=(service.realm.id,RELEASE,h['fortressContentSha256'],h['hotspotsSha256'],catalog.version)
        if {r['id'] for r in content['resources']}!=RESOURCE_IDS:raise ValueError('Resource set mismatch')
        with service.txn() as db:
            self.schema_ready(db);check_marker(db,wanted)
            names={r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            if BINDING not in names:
                if db.execute('SELECT 1 FROM account LIMIT 1').fetchone() or 'rh_asset_receipt' in names:raise ValueError('Cannot adopt existing player data')
                db.execute(f'CREATE TABLE {BINDING}(singleton INTEGER PRIMARY KEY CHECK(singleton=1),realm_id TEXT NOT NULL,release_id TEXT NOT NULL,content_sha TEXT NOT NULL,hotspots_sha TEXT NOT NULL,catalog_version TEXT NOT NULL)')
                db.execute(f'INSERT INTO {BINDING} VALUES(1,?,?,?,?,?)',self.binding);db.execute(LINK_DDL)
                db.execute(f'''CREATE TABLE {UNLOCK}(player_id INTEGER PRIMARY KEY REFERENCES player_profile(player_id),session_id TEXT NOT NULL UNIQUE REFERENCES battle_session(session_id),manifest_sha TEXT NOT NULL,
                    FOREIGN KEY(session_id) REFERENCES battle_settle_log(ticket_id) DEFERRABLE INITIALLY DEFERRED,
                    FOREIGN KEY(session_id) REFERENCES {RECEIPT}(session_id) DEFERRABLE INITIALLY DEFERRED)''')
                if self.starter: self.starter.install(db)
            self.check_binding(db)
        service.fortress_repo=self

    def _check_mode_schema(self,db):
        check_marker(db,self.wanted)
        from .starter_tasks import MARKER as STARTER_MARKER, CLAIM
        bound=bool(db.execute("SELECT 1 FROM sqlite_master WHERE name=?",(STARTER_MARKER,)).fetchone())
        if bound!=bool(self.starter): raise ValueError("Explicit starter policy binding required")
        if self.starter: self.starter.check(db)
        elif db.execute("SELECT 1 FROM sqlite_master WHERE name=?",(CLAIM,)).fetchone(): raise ValueError("Unexpected starter claims")
        if [tuple(r) for r in db.execute(f'SELECT realm_id,reward_sha FROM {REWARD_MARKER}')]!=[self.wanted[:2]]:
            raise ValueError('Joint reward binding mismatch')
        if [tuple(r) for r in db.execute(f'SELECT realm_id,release_id,policy_id,engine_sha,content_sha FROM {STORY_BINDING}')]!=[self.story_binding]:
            raise ValueError('Joint authority binding mismatch')
        if db.execute("SELECT 1 FROM sqlite_master WHERE name='rh_a05_preview_binding'").fetchone():raise ValueError('Other preview schema')
        if not db.execute('SELECT 1 FROM sqlite_master WHERE type=\'table\' AND name=?',(UNLOCK,)).fetchone():raise ValueError('Missing joint unlock schema')

    def provision_fixture(self,*args,**kwargs):raise ValueError('Joint mode unlocks only through story settlement')

    def _persist(self,db,player_id,before,after,now,*,source,ref):
        if source=='fortress_command' and db.execute("SELECT 1 FROM battle_session WHERE player_id=? AND status='active' AND expires_at>?",(player_id,now)).fetchone():
            raise ServiceError('BATTLE_BUILD_LOCKED',409)
        if self.starter and source=="fortress_command":
            from .starter_tasks import guard
            guard(self.content,before,after)
        return super()._persist(db,player_id,before,after,now,source=source,ref=ref)

    def change_resource_in_txn(self,db,account_id,p,now,tx,line_no,line):
        if self.starter and line['delta']<0:
            from .starter_tasks import guard
            import copy
            before=self._load(db,p);after=copy.deepcopy(before)
            after['resources'][line['templateId']]+=line['delta'];guard(self.content,before,after)
        return super().change_resource_in_txn(db,account_id,p,now,tx,line_no,line)

    def unlock_in_txn(self,db,p,session_id,now):
        if not db.in_transaction:raise ValueError('Outer settlement transaction required')
        self.check_binding(db)
        g=db.execute('SELECT fortress_unlocked FROM player_progress WHERE player_id=?',(p,)).fetchone()
        if not g or g[0] or db.execute('SELECT 1 FROM fortress WHERE player_id=?',(p,)).fetchone():fail('FORTRESS_ALREADY_INITIALIZED',409)
        ticket=db.execute('SELECT scenario_id,status FROM battle_session WHERE session_id=? AND player_id=?',(session_id,p)).fetchone()
        if not ticket or tuple(ticket)!=('story.0-1','active') or not db.execute('SELECT 1 FROM player_story_clear WHERE player_id=? AND node_id=?',(p,UNLOCK_NODE)).fetchone():fail('FORTRESS_UNLOCK_NOT_ELIGIBLE',409)
        snap=level_one_fixture(self);snap['fortress']['lastSettledAt']=now;snap['stamina']['lastRegenAt']=now
        db.execute('UPDATE player_progress SET fortress_unlocked=1,updated_at=? WHERE player_id=?',(now,p))
        self._persist(db,p,None,snap,now,source='story_unlock',ref=session_id)
        db.execute(f'INSERT INTO {UNLOCK} VALUES(?,?,?)',(p,session_id,self.wanted[2]))

class JointStoryFortressPreview(StoryRewardReleasePreview):
    joint_candidate=True
    def __init__(self,service,*,reward_file,expected_sha,manifest_file,manifest_sha,starter_review_file=None,starter_review_sha=None,gacha_r2=False):
        if not isinstance(service,RealmService) or service.realm.environment!='local-test' or not service.cfg.allow_test_auth or service.cfg.content_release!=RELEASE:
            raise ValueError('Explicit local-test joint candidate required')
        raw=read_regular(Path(manifest_file));obj=validate_manifest(strict_json(raw),service.realm.region,expected_sha)
        if not isinstance(manifest_sha,str) or studio.sha(studio.canonical(obj))!=manifest_sha:raise ValueError('Joint manifest SHA-256 mismatch')
        c=studio.verify_file(Path(reward_file),studio.context())
        if studio.sha(studio.canonical(c))!=expected_sha or c['draft']['binding']['kind']!='authority-default':raise ValueError('Reward candidate fingerprint mismatch')
        # Reserve room in the same 100-line A06 batch for the extra resource lines.
        def upper(rows):return sum(r['quantity'] if r['kind']=='equipmentGrant' else 1 for r in rows)
        for sid,grants in obj['firstClearResources'].items():
            phase=c['draft']['rules'][sid]['first']
            if len(grants)+upper(phase['fixed'])+sum(max(upper(e['rewards']) for e in pool['entries']) for pool in phase['pools'])>100:
                raise ValueError('Combined reward batch line limit')
        self._manifest_bytes=studio.canonical(obj);self.manifest_sha=manifest_sha
        self.wanted=(service.realm.id,expected_sha,manifest_sha)
        from .starter_tasks import StarterPolicy, MARKER as STARTER_MARKER
        if bool(starter_review_file)!=bool(starter_review_sha):raise ValueError('Starter review file and SHA required')
        self.starter=StarterPolicy(starter_review_file,starter_review_sha,reward_file,service.realm.region,manifest_sha,obj) if starter_review_file else None
        if type(gacha_r2) is not bool:raise ValueError('Explicit gacha mode required')
        self.gacha_r2=gacha_r2
        preflight(service,self.wanted)
        with service.read_db() as db:
            names={r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            if ('rh_gacha_binding' in names and gacha_r2) or ('rh_gacha_r2_binding' in names and not gacha_r2):raise ValueError('Gacha mode change requires a fresh database')
            if gacha_r2 and MARKER in names and 'rh_gacha_r2_binding' not in names:raise ValueError('R2 requires fresh or explicitly bound database')
            existing=bool(db.execute('SELECT 1 FROM sqlite_master WHERE name=?',(MARKER,)).fetchone())
            bound=bool(db.execute('SELECT 1 FROM sqlite_master WHERE name=?',(STARTER_MARKER,)).fetchone())
            if existing and bound!=bool(self.starter):raise ValueError('Cannot change starter mode of existing joint database')
            if bound:
                if not self.starter:raise ValueError('Explicit starter policy required')
                self.starter.check(db)
        with service.txn() as db:
            if not db.execute('SELECT 1 FROM sqlite_master WHERE name=?',(MARKER,)).fetchone():
                db.execute(f'CREATE TABLE {MARKER}(singleton INTEGER PRIMARY KEY CHECK(singleton=1),realm_id TEXT NOT NULL,reward_sha TEXT NOT NULL,manifest_sha TEXT NOT NULL)')
                db.execute(f'INSERT INTO {MARKER} VALUES(1,?,?,?)',self.wanted)
        super().__init__(service,reward_file=reward_file,expected_sha=expected_sha)
        self.fortress.ledger=self.ledger
        # A06-04: local-test-only gacha catalog extends the same A06 ledger with
        # a test ticket and the four existing growth templates; no grants are seeded.
        from ..assets.gacha import GachaService
        from ..assets.gacha_r2 import GachaR2
        self.gacha=(GachaR2 if self.gacha_r2 else GachaService)(self.ledger,self.growth,release_binding={
            'rewardSha256':expected_sha,'jointManifestSha256':manifest_sha})
        self.gacha.install()
        preflight(service,self.wanted)

    def _prepare_entry(self,db,player,sid,body):
        result,data=super()._prepare_entry(db,player,sid,body)
        return result,{**data,'jointManifestSha256':self.manifest_sha}

    def _ticket_extra_fields(self):
        return super()._ticket_extra_fields()|{'jointManifestSha256'}

    def _assert_ticket(self,row,player):
        super()._assert_ticket(row,player)
        if json.loads(row['reward_spec_json']).get('jointManifestSha256')!=self.manifest_sha:
            fail('JOINT_MANIFEST_TICKET_MISMATCH',409)

    def _make_ledger(self,service,base,expected_sha):
        service.setup(DDL_BASE,DDL_P1A,DDL_P1B,DDL_P1B2)
        from ..assets.gacha import GachaPolicy, TEST_TICKET_ID
        policy=GachaPolicy.load_test_only()
        stacks=dict(base.stacks);stacks[TEST_TICKET_ID]='item'
        heroes={entry.hero_template_id for entry in policy.entries}
        if self.gacha_r2:
            from ..assets.gacha_r2 import catalog_stacks,POLICY_SHA,RARITY
            stacks=catalog_stacks(base);heroes=set(RARITY);version='a07-joint-'+self.manifest_sha+'-gacha-r2-'+POLICY_SHA[:12]
        else:version='a07-joint-'+self.manifest_sha+'-a06-04-'+policy.sha256[:12]
        catalog=Catalog(version,stacks,heroes,base.equipment)
        self.fortress=JointFortressRepository(service,catalog,self.wanted,self.starter)
        return AssetLedger(service,catalog)

    def _player(self,db,account):
        self.fortress.check_binding(db)
        return super()._player(db,account)

    def _reward_result(self,db,p,row,plan,phase,config,now):
        result=super()._reward_result(db,p,row,plan,phase,config,now)
        if phase=='first':
            if row['scenario_id']=='story.0-1':self.fortress.unlock_in_txn(db,p,row['session_id'],now)
            grants=json.loads(self._manifest_bytes)['firstClearResources'][row['scenario_id']]
            result['assetLines'] += [{'kind':'fortressResource','templateId':k,'delta':v} for k,v in sorted(grants.items())]
        return result

    def _settlement_extra(self,db,p,config,row,outcome,first_clear,now):
        result=super()._settlement_extra(db,p,config,row,outcome,first_clear,now)
        unlocked=bool(db.execute('SELECT fortress_unlocked FROM player_progress WHERE player_id=?',(p,)).fetchone()[0])
        new=bool(db.execute(f'SELECT 1 FROM {UNLOCK} WHERE session_id=?',(row['session_id'],)).fetchone())
        result['fortressProgress']={'unlocked':unlocked,'newlyUnlocked':new,'jointManifestSha256':self.manifest_sha,
            'resources':self.fortress._load(db,p)['resources'] if unlocked else {}}
        db.execute(f'UPDATE {RECEIPT} SET result_json=? WHERE session_id=?',(canonical(result),row['session_id']))
        return result

    def _ticket_view(self,config):
        return {**super()._ticket_view(config),'jointManifestSha256':self.manifest_sha}

def main():
    ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('--region',required=True,choices=('cn','global'));ap.add_argument('--reward-sha',required=True);ap.add_argument('--out',required=True,type=Path);ap.add_argument('--fund-first-upgrade',action='store_true');a=ap.parse_args()
    obj=manifest(a.region,a.reward_sha,fund_first_upgrade=a.fund_first_upgrade)
    raw=studio.canonical(obj);a.out.write_bytes(raw);print(studio.sha(raw))
if __name__=='__main__':main()

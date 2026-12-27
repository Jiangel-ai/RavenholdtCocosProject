"""DEV113 approved-content acceptance, never production rewards. Isolated dev identities only."""
import hashlib,json
from .battle_repo import BattleRepository,ROOT,fail
from .dev112_repo import Dev112Repository
CONTENT=ROOT/'assets/resources/v11packs/story-dev113-approved.json'
MANIFEST=ROOT/'server/src/battle/scenarios.dev113.json'
APPROVAL=ROOT/'reference/RH35_DEV113_DOCS/release.dev113.manifest.json'
CATALOG=ROOT/'assets/resources/story/story_catalog.json'
class Dev113Repository(Dev112Repository):
    endpoint_prefix='/v1/dev113/battle'
    preview_only=False
    def _accept_development_pack(self,pack):
        return (self.content_sha==self.approval['packSha256'] and pack.get('contentVersion')==self.approval['contentVersion'])
    def __init__(self,service):
        if not service.cfg.allow_test_auth:raise ValueError('DEV113 test auth required')
        self.approval=json.loads(APPROVAL.read_text(encoding='utf8'))
        if self.approval.get('status')!='DESIGN_APPROVED' or self.approval.get('productionEnabled') is not False or self.approval.get('approvedDecisions')!=['J01','J02','J03','J04','J05','J06','J07']:
            raise ValueError('DEV113 approval missing')
        if hashlib.sha256(CATALOG.read_bytes()).hexdigest()!=self.approval['catalogSha256']:raise ValueError('DEV113 catalog changed')
        review=ROOT/'reference/RH35_DEV113_DOCS/review.dev113.approved.json'
        if hashlib.sha256(review.read_bytes()).hexdigest()!=self.approval['reviewSha256']:raise ValueError('DEV113 review changed')
        BattleRepository.__init__(self,service,CONTENT,MANIFEST,runner=ROOT/'server/src/battle/replay_dev112.js')
        self.pack=json.loads(CONTENT.read_text(encoding='utf8'))
        if self.content_version!='rh-v35-dev113-story-approved-1' or set(self.scenarios)!={'story.0-1','story.0-2'}:raise ValueError('DEV113 scenario mismatch')
        catalog=json.loads(CATALOG.read_text(encoding='utf8'));sections={s['id']:s for b in catalog['books'] for c in b['chapters'] for s in c['sections']}
        for sid,next_node in [('story.0-1','0-2'),('story.0-2','1-1')]:
            cfg=self.scenarios[sid]
            if cfg['mode']!='story' or cfg.get('storyNodeId')!=sid[6:] or cfg.get('nextNodeId')!=next_node or cfg.get('rewards') or cfg.get('heroExperience'):raise ValueError('DEV113 isolated progression policy invalid')
            reward=cfg.get('accountExperience');section=sections[sid[6:]]
            if reward!=section.get('accountExperience') or not isinstance(reward,dict) or set(reward)!={'base','firstClear'} or any(type(v) is not int or not 0<=v<=1000000 for v in reward.values()):raise ValueError('DEV113 authored XP mismatch')
            if any(section.get('globalOnFirstClear',{}).get(k) for k in ('events','variables')):raise ValueError('DEV113 global effects unsupported')
        with service.read_db() as db:db.executescript((ROOT/'server/src/db/dev113_account_xp_sqlite.sql').read_text(encoding='utf8'))
    def _ownership(self,db,p,scenario_id):
        super()._ownership(db,p,scenario_id)
        if scenario_id=='story.0-2' and not db.execute('SELECT 1 FROM player_story_clear WHERE player_id=? AND node_id=?',(p,'0-1')).fetchone():fail('BATTLE_STORY_LOCKED',403)
    def _content_guard(self):
        super()._content_guard()
        if hashlib.sha256(CATALOG.read_bytes()).hexdigest()!=self.approval['catalogSha256']:fail('BATTLE_CONTENT_CHANGED',409)
    def _settlement_extra(self,db,p,config,row,outcome,first_clear,now):
        # Match AccountStoryState.settleBattle exactly: base each settled battle,
        # first-clear bonus only on first victory. The ticket pins the source table.
        reward=config['accountExperience'];amount=reward['base']+(reward['firstClear'] if first_clear else 0)
        current=db.execute('SELECT account_level,account_experience FROM dev113_account_story_xp WHERE player_id=?',(p,)).fetchone()
        level,xp=(current['account_level'],current['account_experience']) if current else (1,0)
        xp+=amount
        while xp>=100*level:xp-=100*level;level+=1
        db.execute('INSERT INTO dev113_account_story_xp(player_id,account_level,account_experience,updated_at) VALUES(?,?,?,?) ON CONFLICT(player_id) DO UPDATE SET account_level=excluded.account_level,account_experience=excluded.account_experience,updated_at=excluded.updated_at',(p,level,xp,now))
        return {'accountProgress':{'level':level,'experience':xp,'required':100*level,'awarded':amount,'firstClear':first_clear}}
    # No inventory routes here: DEV112 endpoints remain unchanged.

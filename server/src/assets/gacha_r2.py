"""Explicit R2 test release: shared A06 inventory, no production activation.
Four existing growth templates are test fixtures, NOT the approved launch roster.
"""
import json,secrets
from ..battle.hero_session_lock_v1 import hero_active
from dataclasses import asdict
from .ledger import canonical,fail,revision,request_uuid,MAX,number
from .gacha import TEST_TICKET_ID
from .summon_rules.summon import Pity,plan_draw,draft_newbie,confirm_newbie,NewbieDraft,rates,DUPLICATE
from .summon_rules.catalog import Member,Period,digest

MEMBERS=(Member('kai','R'),Member('veil','S'),Member('lorn','SR'),Member('elia','SR'))
START=1577836800000; END=1893456000000; NEXT=2208988800000
IDS=tuple(h.id for h in MEMBERS)
PERIODS=(Period('test.standard.r2','standard',START,NEXT,IDS),Period('test.up.r2.1','up',START,END,IDS,('lorn',)),Period('test.up.r2.2','up',END,NEXT,IDS,('elia',)),Period('test.wish.r2.1','wish',START,END,IDS,wish_options=('lorn','elia')),Period('test.newbie.r2','newbie',START,NEXT,IDS))
BY_ID={p.id:p for p in PERIODS}; RARITY={m.id:m.rarity for m in MEMBERS}
SHARDS={h.id:'rh.material.soulfeather.'+h.id for h in MEMBERS}
UNIVERSAL='rh.test.universal_fragment'
POLICY={'id':'a06-04-r2-test','members':[asdict(m) for m in MEMBERS],'periods':[asdict(p) for p in PERIODS],'newbieClear':'0-2','productionEnabled':False,'rosterApproved':False,'universal':UNIVERSAL,'rules':'R2-confirmed-v1','maxTeam':4,'buildProjection':'growth-v1.3 plus confirmed worn equipment only'}
POLICY_SHA=digest(POLICY)
DDL=("CREATE TABLE rh_gacha_r2_binding (singleton INTEGER PRIMARY KEY CHECK(singleton=1), binding TEXT NOT NULL)",
"CREATE TABLE rh_gacha_r2_pool (player_id INTEGER NOT NULL REFERENCES player_profile(player_id), pool_id TEXT NOT NULL, misses INTEGER NOT NULL CHECK(misses BETWEEN 0 AND 235), featured INTEGER NOT NULL CHECK(featured IN (0,1)), wishes TEXT NOT NULL, locked INTEGER NOT NULL CHECK(locked IN (0,1)), PRIMARY KEY(player_id,pool_id))",
"CREATE TABLE rh_gacha_r2_newbie (player_id INTEGER PRIMARY KEY REFERENCES player_profile(player_id), draft_json TEXT NOT NULL, claimed INTEGER NOT NULL CHECK(claimed IN (0,1)))",
"CREATE TABLE rh_gacha_r2_receipt (player_id INTEGER NOT NULL REFERENCES player_profile(player_id), request_id TEXT NOT NULL, payload_sha TEXT NOT NULL, result_json TEXT NOT NULL, asset_tx TEXT UNIQUE REFERENCES rh_asset_receipt(transaction_id), created_at INTEGER NOT NULL, PRIMARY KEY(player_id,request_id))",
"CREATE TABLE rh_gacha_r2_team (player_id INTEGER NOT NULL REFERENCES player_profile(player_id), mode TEXT NOT NULL, slots TEXT NOT NULL, PRIMARY KEY(player_id,mode))")
TABLES={x.split()[2] for x in DDL}
FIELDS={'draw':{'poolId','poolVersion','count'},'wish':{'poolId','poolVersion','heroes'},'newbiePreview':{'poolId','poolVersion'},'newbieConfirm':{'poolId','poolVersion','draftId'},'unlock':{'heroTemplateId'},'ascend':{'heroId','universalCount'},'team':{'mode','slots'}}

def catalog_stacks(base):return {**base.stacks,TEST_TICKET_ID:'item',**{v:'item' for v in SHARDS.values()},UNIVERSAL:'item'}

class GachaR2:
    def __init__(self,ledger,growth,*,release_binding,randbelow=None):
        self.ledger,self.growth,self.service=ledger,growth,ledger.service
        if growth.ledger is not ledger or self.service.realm.environment!='local-test' or not self.service.cfg.allow_test_auth:raise ValueError('R2 local-test only')
        if not set(RARITY)<=ledger.catalog.heroes or not set(RARITY)<=set(growth.hero_defs) or not set([TEST_TICKET_ID,UNIVERSAL,*SHARDS.values()])<=set(ledger.catalog.stacks):raise ValueError('R2 catalog incomplete')
        if SHARDS['lorn']!=growth.fragments['id']:raise ValueError('Original Lorn fragment item mismatch')
        for p in PERIODS:p.validate(MEMBERS)
        self.binding=canonical({'realm':self.service.realm.id,'release':release_binding,'catalog':ledger.catalog.version,'policy':POLICY_SHA})
        self.randbelow=randbelow or secrets.randbelow
    def install(self):
        self.growth.install()
        with self.service.txn() as db:
            self.ledger._guard_db(db);names={r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            if 'rh_gacha_binding' in names:raise ValueError('Legacy gacha DB cannot be migrated implicitly')
            if names&TABLES:
                if names&TABLES!=TABLES:raise ValueError('R2 partial schema')
                for ddl in DDL:
                    sql=db.execute('SELECT sql FROM sqlite_master WHERE name=?',(ddl.split()[2],)).fetchone()[0]
                    if ' '.join(sql.split())!=' '.join(ddl.split()):raise ValueError('R2 schema mismatch')
                self.check(db);return
            for ddl in DDL:db.execute(ddl)
            db.execute('INSERT INTO rh_gacha_r2_binding VALUES(1,?)',(self.binding,))
    def check(self,db):
        row=db.execute('SELECT binding FROM rh_gacha_r2_binding WHERE singleton=1').fetchone()
        if not row or row[0]!=self.binding:raise ValueError('R2 release binding mismatch')
    def _state(self,db,p,pool):
        r=db.execute('SELECT misses,featured,wishes,locked FROM rh_gacha_r2_pool WHERE player_id=? AND pool_id=?',(p,pool.id)).fetchone()
        return (Pity(pool.id,r[0],bool(r[1])),tuple(json.loads(r[2])),bool(r[3])) if r else (Pity(pool.id),(),False)
    def _save(self,db,p,pity,wishes,locked):
        db.execute('INSERT INTO rh_gacha_r2_pool VALUES(?,?,?,?,?,?) ON CONFLICT(player_id,pool_id) DO UPDATE SET misses=excluded.misses,featured=excluded.featured,wishes=excluded.wishes,locked=excluded.locked',(p,pity.pool_id,pity.misses,int(pity.featured_next),canonical(wishes),int(locked)))
    def _balance(self,db,p,item):
        r=db.execute('SELECT quantity FROM player_item WHERE player_id=? AND item_id=?',(p,item)).fetchone();return number(r[0]) if r else 0
    def _owned(self,db,p):return {r[0] for r in db.execute('SELECT hero_template_id FROM player_hero WHERE player_id=?',(p,))}
    def _eligible(self,db,p):return bool(db.execute('SELECT 1 FROM player_story_clear WHERE player_id=? AND node_id=?',(p,POLICY['newbieClear'])).fetchone())
    def builds(self,db,p,growth):
        # Same 32-bit cyclic level masks as HeroGrowthResolver.ts. The A08
        # GrowthService constructor already verifies this exact source pack.
        from ..economy.audit import ROOT,H
        pack=json.loads((ROOT/H).read_text(encoding='utf8'));definitions={x['id']:x for x in pack['heroes']};rows=[]
        for hero in growth['heroes']:
            h=self.growth._hero(db,p,hero['instanceId']);definition=definitions[hero['templateId']];row=definition['stars'][str(hero['star'])];level=number(hero['level'],1,65);stats=list(row['initial'])
            for i,tid in enumerate(row['template_ids']):
                t=pack['templates'][tid];bits=t['bits']
                if len(bits)!=32 or set(bits)-{'0','1'} or bits.count('1')!=t['ones'] or row['level65'][i]!=stats[i]+2*t['ones']:raise ValueError('Hero growth projection contract mismatch')
                stats[i]+=sum(int(bits[j%32]) for j in range(level-1))
            base=stats[:];worn=[];blocked=False
            for eq in growth['equipment']:
                if eq['equippedHeroId']!=hero['instanceId']:continue
                if not eq['usable']:blocked=True;continue
                stats=[a+b for a,b in zip(stats,eq['stats'])];worn.append(eq['instanceId'])
            available=h['expedition_id'] is None and h['injury'] in (None,'healthy') and (h['fatigue_until_ms'] or 0)<=self.service.now()
            rows.append({**hero,'bareStats':base,'previewStats':stats,'equipmentIds':worn,'available':available,'provisional':blocked or definition['professionMigration']!='stable','battleReady':False})
        return rows
    def snapshot(self,account):
        with self.ledger._read() as db:
            p,rev=self.ledger._player(db,account);self.check(db);self.growth._guard(db,p);now=self.service.now();owned=self._owned(db,p);g=self.growth.snapshot_in_db(db,account)
            pools=[]
            for period in PERIODS:
                pity,wishes,locked=self._state(db,p,period);r,s,sr=rates(pity.misses)
                pools.append({'id':period.id,'kind':period.kind,'version':period.version,'open':period.starts<=now<period.ends,'starts':period.starts,'ends':period.ends,'misses':pity.misses,'featuredNext':pity.featured_next,'rates':{'R':r,'S':s,'SR':sr},'featured':period.featured,'wishOptions':period.wish_options,'wishes':wishes,'locked':locked,'members':period.members})
            n=db.execute('SELECT draft_json,claimed FROM rh_gacha_r2_newbie WHERE player_id=?',(p,)).fetchone();profile=db.execute('SELECT created_at FROM player_profile WHERE player_id=?',(p,)).fetchone()
            heroes=[{'id':h.id,'name':self.growth.hero_defs[h.id]['name'],'rarity':h.rarity,'owned':h.id in owned,'fragments':self._balance(db,p,SHARDS[h.id]),'unlockCost':DUPLICATE[h.rarity]} for h in MEMBERS]
            history=[json.loads(r[0]) for r in db.execute("SELECT result_json FROM rh_gacha_r2_receipt WHERE player_id=? AND json_extract(result_json,'$.type') IN ('draw','newbieConfirm','unlock') ORDER BY created_at DESC,rowid DESC LIMIT 30",(p,))];history=[x for x in history if x['type'] in ('draw','newbieConfirm','unlock')]
            return {'realmId':self.service.realm.id,'playerId':str(p),'profileCreatedAt':profile[0],'stateRevision':str(rev),'policySha256':POLICY_SHA,'previewOnly':True,'productionEnabled':False,'rosterApproved':False,'battleLocked':(hero_active(db,p,self.service.now()) or bool(db.execute("SELECT 1 FROM battle_session WHERE player_id=? AND status='active'",(p,)).fetchone())),'tickets':self._balance(db,p,TEST_TICKET_ID),'universal':self._balance(db,p,UNIVERSAL),'pools':pools,'heroes':heroes,'ownedHeroes':self.builds(db,p,g),'equipment':g['equipment'],'starCosts':self.growth.fragments['costByCurrentStar'],'newbie':{'eligible':self._eligible(db,p),'claimed':bool(n and n[1]),'draft':json.loads(n[0]) if n and not n[1] else None},'teams':{r[0]:json.loads(r[1]) for r in db.execute('SELECT mode,slots FROM rh_gacha_r2_team WHERE player_id=?',(p,))},'history':history,'battleInheritanceEnabled':False}
    def receipt(self,account,request_id):
        request_uuid(request_id)
        with self.ledger._read() as db:
            p,_=self.ledger._player(db,account);self.check(db);row=db.execute('SELECT result_json FROM rh_gacha_r2_receipt WHERE player_id=? AND request_id=?',(p,request_id)).fetchone()
            if not row:fail('GACHA_RECEIPT_NOT_FOUND',404)
            return json.loads(row[0])
    def intent(self,account,body):
        if not isinstance(body,dict) or set(body)!={'requestId','expectedRevision','policySha256','command'}:fail('GACHA_INVALID_REQUEST')
        q=request_uuid(body['requestId']);rev=revision(body['expectedRevision']);c=body['command'];typ=c.get('type') if isinstance(c,dict) else None
        if not isinstance(typ,str) or typ not in FIELDS or set(c)!=FIELDS[typ]|{'type'}:fail('GACHA_INVALID_REQUEST')
        if body['policySha256']!=POLICY_SHA:fail('GACHA_POLICY_MISMATCH',409)
        try:h=digest(body)
        except (TypeError,ValueError):fail('GACHA_INVALID_REQUEST')
        with self.service.txn() as db:
            p,current=self.ledger._player(db,account);self.check(db);self.growth._guard(db,p)
            old=db.execute('SELECT payload_sha,result_json FROM rh_gacha_r2_receipt WHERE player_id=? AND request_id=?',(p,q)).fetchone()
            if old:
                if old[0]!=h:fail('GACHA_IDEMPOTENCY_CONFLICT',409)
                return json.loads(old[1])
            if current!=rev:fail('CONFLICT_VERSION',409)
            if rev>=MAX:fail('ASSET_REVISION_OVERFLOW',409)
            if db.execute("SELECT 1 FROM rh_asset_receipt WHERE player_id=? AND source='gacha.r2' AND source_ref=?",(p,q)).fetchone():fail('GACHA_ORPHAN_RECEIPT',409)
            self.growth._guard(db,p,write=True);owned=self._owned(db,p);now=self.service.now();lines=[];detail={};grants=[];draws=()
            if 'poolId' in c:
                period=BY_ID.get(c['poolId']) if isinstance(c['poolId'],str) else None
                if not period:fail('GACHA_POOL_UNKNOWN',404)
                if c['poolVersion']!=period.version or not period.starts<=now<period.ends:fail('GACHA_POOL_CLOSED_OR_CHANGED',409)
                pity,wishes,locked=self._state(db,p,period);detail['poolId']=period.id
                if typ=='wish':
                    ids=c['heroes']
                    if period.kind!='wish' or locked or not isinstance(ids,list) or not all(isinstance(x,str) for x in ids):fail('GACHA_WISH_INVALID_OR_LOCKED',409)
                    try:period.pool(MEMBERS,tuple(ids))
                    except ValueError:fail('GACHA_WISH_INVALID_OR_LOCKED',409)
                    self._save(db,p,pity,tuple(ids),False);detail['wishes']=ids
                elif typ=='draw':
                    count=c['count']
                    if type(count) is not int or count not in (1,10) or period.kind=='newbie':fail('GACHA_DRAW_COUNT_INVALID')
                    if self._balance(db,p,TEST_TICKET_ID)<count:fail('GACHA_INSUFFICIENT_TICKETS',409)
                    try:pool=period.pool(MEMBERS,wishes)
                    except ValueError:fail('GACHA_WISH_INVALID_OR_LOCKED',409)
                    plan=plan_draw(pool,pity,owned,count,rng=self.randbelow);draws=plan.draws;grants=list(plan.newly_owned);lines=[{'kind':'stack','templateId':TEST_TICKET_ID,'delta':-count}];lines += [{'kind':'stack','templateId':SHARDS[k],'delta':v} for k,v in plan.fragment_delta];self._save(db,p,plan.next_pity,wishes,period.kind=='wish');detail.update(ticketCost=count,misses=plan.next_pity.misses,featuredNext=plan.next_pity.featured_next)
                else:
                    if period.kind!='newbie' or not self._eligible(db,p):fail('GACHA_NEWBIE_NOT_ELIGIBLE',409)
                    row=db.execute('SELECT draft_json,claimed FROM rh_gacha_r2_newbie WHERE player_id=?',(p,)).fetchone()
                    if row and row[1]:fail('GACHA_NEWBIE_ALREADY_CLAIMED',409)
                    pool=period.pool(MEMBERS)
                    if typ=='newbiePreview':
                        draft=asdict(draft_newbie(pool,rng=self.randbelow));db.execute('INSERT INTO rh_gacha_r2_newbie VALUES(?,?,0) ON CONFLICT(player_id) DO UPDATE SET draft_json=excluded.draft_json',(p,canonical(draft)));detail['draft']=draft
                    else:
                        if not row:fail('GACHA_NEWBIE_DRAFT_MISMATCH',409)
                        d=json.loads(row[0]);stored=NewbieDraft(d['pool_id'],d['draft_id'],tuple(d['hero_ids']),tuple(d['upgrades']))
                        if stored.draft_id!=c['draftId']:fail('GACHA_NEWBIE_DRAFT_MISMATCH',409)
                        draws,grants,delta=confirm_newbie(pool,stored,c['draftId'],owned);lines=[{'kind':'stack','templateId':SHARDS[k],'delta':v} for k,v in delta];db.execute('UPDATE rh_gacha_r2_newbie SET claimed=1 WHERE player_id=?',(p,));detail['ticketCost']=0
            elif typ=='unlock':
                hero=c['heroTemplateId']
                if not isinstance(hero,str) or hero not in RARITY:fail('HERO_TEMPLATE_UNCONFIGURED',409)
                if hero in owned:fail('GACHA_HERO_ALREADY_OWNED',409)
                lines=[{'kind':'stack','templateId':SHARDS[hero],'delta':-DUPLICATE[RARITY[hero]]}];grants=[hero]
            elif typ=='ascend':
                hero=self.growth._hero(db,p,c['heroId']);self.growth._available(hero);star=hero['star'] or 1;cost=self.growth.fragments['costByCurrentStar'].get(str(star)) if hero['hero_template_id']=='lorn' else None
                if not cost:fail('STAR_RULE_NOT_APPROVED',409)
                u=number(c['universalCount'],0,cost);lines=[{'kind':'stack','templateId':item,'delta':-n} for item,n in ((SHARDS['lorn'],cost-u),(UNIVERSAL,u)) if n];self.growth._write_hero(db,p,hero,level=hero['level'],experience=hero['experience'] or 0,star=star+1);detail.update(heroId=c['heroId'],star=star+1)
            elif typ=='team':
                mode,slots=c['mode'],c['slots']
                if mode not in ('story','expedition','pvp') or not isinstance(slots,list) or len(slots)>4 or any(not isinstance(x,str) for x in slots) or len(slots)!=len(set(slots)):fail('GACHA_TEAM_INVALID')
                templates=[]
                for iid in slots:
                    hero=self.growth._hero(db,p,iid);self.growth._available(hero);templates.append(hero['hero_template_id'])
                if len(templates)!=len(set(templates)):fail('GACHA_TEAM_INVALID')
                db.execute('INSERT INTO rh_gacha_r2_team VALUES(?,?,?) ON CONFLICT(player_id,mode) DO UPDATE SET slots=excluded.slots',(p,mode,canonical(slots)));detail.update(mode=mode,slots=slots,battleInheritanceEnabled=False)
            lines += [{'kind':'heroGrant','templateId':hero} for hero in grants];asset=None
            if lines:
                asset=self.ledger.apply_in_txn(db,account,operation='gacha.r2.'+typ,request_id=q,source='gacha.r2',source_ref=q,reason='gacha.r2.'+typ,content_version=self.ledger.catalog.version,expected_revision=body['expectedRevision'],lines=lines)
                for change in asset['changes']:
                    if change['kind']=='heroGrant':db.execute('INSERT INTO player_hero_global(hero_instance_id,player_id,star,experience,updated_at) VALUES(?,?,1,0,?)',(change['instanceId'],p,now))
            else:
                if db.execute('UPDATE player_state_head SET revision=?,updated_at=? WHERE player_id=? AND revision=?',(rev+1,now,p,rev)).rowcount!=1:fail('CONFLICT_VERSION',409)
            result={'realmId':self.service.realm.id,'playerId':str(p),'policySha256':POLICY_SHA,'requestId':q,'type':typ,'stateRevision':str(rev+1),'draws':[asdict(d) for d in draws],'assetReceipt':asset,'detail':detail,'productionEnabled':False}
            raw=canonical(result);db.execute('INSERT INTO rh_gacha_r2_receipt VALUES(?,?,?,?,?,?)',(p,q,h,raw,asset['transactionId'] if asset else None,now));return json.loads(raw)

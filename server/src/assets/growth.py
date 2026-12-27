"""A06-02 internal local-test growth port. Never expose trusted XP or costs to clients.
A06 ledger owns stack mutation; this module owns growth state and receipts.
"""
import hashlib
import json
import sqlite3
from types import MappingProxyType
from .ledger import AssetLedger, MAX, canonical, fail, ident, number, request_uuid, revision
from server.src.economy.policy import load_verified, hero_xp_projection
from server.src.economy.audit import ROOT

DDL = (
    '''CREATE TABLE rh_equipment_growth (
        instance_id TEXT PRIMARY KEY REFERENCES rh_owned_equipment(instance_id),
        enhancement_level INTEGER NOT NULL DEFAULT 0 CHECK(enhancement_level BETWEEN 0 AND 16),
        equipped_hero_id TEXT REFERENCES player_hero(hero_instance_id), updated_at INTEGER NOT NULL)''',
    '''CREATE TABLE rh_growth_receipt (
        player_id INTEGER NOT NULL REFERENCES player_profile(player_id),
        request_id TEXT NOT NULL, source TEXT NOT NULL, source_ref TEXT NOT NULL,
        payload_hash TEXT NOT NULL, result_json TEXT NOT NULL,
        cost_transaction_id TEXT REFERENCES rh_asset_receipt(transaction_id),
        created_at INTEGER NOT NULL, PRIMARY KEY(player_id,request_id), UNIQUE(player_id,source,source_ref))''',
    'CREATE INDEX rh_growth_worn_idx ON rh_equipment_growth(equipped_hero_id)',
    '''CREATE TRIGGER rh_growth_no_worn_consume BEFORE UPDATE OF consumed_at ON rh_owned_equipment
       WHEN NEW.consumed_at IS NOT NULL AND EXISTS (SELECT 1 FROM rh_equipment_growth g WHERE g.instance_id=OLD.instance_id AND g.equipped_hero_id IS NOT NULL)
       BEGIN SELECT RAISE(ABORT, 'GROWTH_EQUIPMENT_WORN'); END''',
)


def exists(db, name):
    return db.execute('SELECT 1 FROM sqlite_master WHERE name=? AND type=\'table\'', (name,)).fetchone() is not None


def conflicts(a, b):
    return (a['slot']==b['slot'] or a['kind']=='two_hand' and b['slot']=='offhand'
            or b['kind']=='two_hand' and a['slot']=='offhand')


class GrowthService:
    """Explicit opt-in, no HTTP routes. Costs injected by trusted test harness only.
    The default enhancement policy is unavailable. No starting grants or migration
    of historical demo inventory. The A08 audit is verified at construction.
    """
    def __init__(self, ledger, *, enhancement_costs=None):
        if not isinstance(ledger, AssetLedger) or not ledger.service.cfg.allow_test_auth:
            raise ValueError('Growth requires explicit A01 local-test authentication')
        self.ledger, self.service = ledger, ledger.service
        report=load_verified()
        self.audit_id=report['auditId']; self.curve=tuple(report['hero']['requiredPerLevel'])
        self.hero_defs={r['id']:r for r in report['hero']['templates']}
        self.equip_defs={r['id']:r for r in report['equipment']['templates']}
        self.caps=report['equipment']['qualityCaps']; self.essence=report['hero']['essence']
        self.fragments=report['hero']['lornFragments']
        allowed={r['id'] for r in report['resources'] if r['kind']=='item'} & set(ledger.catalog.stacks)
        costs={}
        for key, rows in (enhancement_costs or {}).items():
            if not isinstance(key,tuple) or len(key)!=3: raise ValueError('Invalid cost key')
            template,quality,level=key
            t=self.equip_defs.get(template,{})
            if not t.get('statsImplemented') or quality not in t['implementedQualities'] or quality not in ledger.catalog.equipment.get(template,()):
                raise ValueError('Unimplemented equipment cost')
            number(level,0,self.caps[quality]-1)
            if not isinstance(rows,dict) or not rows or set(rows)-allowed: raise ValueError('Unregistered or empty enhancement cost')
            costs[key]=tuple(sorted((item,number(n,1)) for item,n in rows.items()))
        self.costs=MappingProxyType(costs)
        self.policy_id='a06-growth-'+hashlib.sha256(canonical({'audit':self.audit_id,'catalog':ledger.catalog.version,'costs':[[list(k),list(v)] for k,v in sorted(costs.items())]}).encode()).hexdigest()[:24]

    def install(self):
        self.ledger.install()
        with self.service.txn() as db:
            self.ledger._guard_db(db)
            if not exists(db,'player_hero_global'):
                # Avoid executescript: it implicitly commits the surrounding transaction.
                text=(ROOT/'server/src/db/p3_hero_global_sqlite.sql').read_text(encoding='utf8')
                statement=''
                for line in text.splitlines(keepends=True):
                    statement+=line
                    if sqlite3.complete_statement(statement):
                        db.execute(statement); statement=''
                if statement.strip(): raise ValueError('Incomplete hero DDL')
            names={r[0] for r in db.execute('SELECT name FROM sqlite_master')}
            expected={s.split()[2]:s for s in DDL}
            if names & set(expected):
                if not set(expected)<=names: raise ValueError('Incomplete growth schema')
                for name,ddl in expected.items():
                    row=db.execute('SELECT sql FROM sqlite_master WHERE name=?',(name,)).fetchone()
                    if not row or ' '.join(row[0].split())!=' '.join(ddl.split()): raise ValueError('Growth schema mismatch: '+name)
            else:
                for ddl in DDL: db.execute(ddl)

    def _guard(self,db,p,*,write=False):
        self.ledger._guard_db(db)
        if not exists(db,'rh_growth_receipt') or not exists(db,'rh_equipment_growth') or not exists(db,'player_hero_global'):
            raise ValueError('Growth schema not installed')
        from ..battle.hero_session_lock_v1 import hero_active
        if write and hero_active(db,p,self.service.now()):fail('BATTLE_BUILD_LOCKED',409)
        if write and exists(db,'battle_session') and db.execute("SELECT 1 FROM battle_session WHERE player_id=? AND status='active'",(p,)).fetchone():
            fail('BATTLE_BUILD_LOCKED',409)

    def _hero(self,db,p,instance):
        request_uuid(instance)
        r=db.execute('SELECT h.hero_instance_id,h.hero_template_id,h.level,g.star,g.experience,g.expedition_id,g.injury,g.fatigue_until_ms,g.player_id AS ext_player FROM player_hero h LEFT JOIN player_hero_global g ON g.hero_instance_id=h.hero_instance_id WHERE h.player_id=? AND h.hero_instance_id=?',(p,instance)).fetchone()
        if not r: fail('HERO_NOT_OWNED',404)
        if r['ext_player'] is not None and r['ext_player']!=p: fail('GROWTH_OWNERSHIP_MISMATCH',409)
        if r['hero_template_id'] not in self.hero_defs: fail('HERO_TEMPLATE_UNCONFIGURED',409)
        return dict(r)

    def _available(self,h):
        if h['expedition_id'] is not None or h['injury'] not in (None,'healthy') or (h['fatigue_until_ms'] or 0)>self.service.now(): fail('HERO_BUILD_LOCKED',409)

    def _equipment(self,db,p,instance):
        request_uuid(instance)
        r=db.execute('SELECT e.*,COALESCE(g.enhancement_level,e.enhancement_level) AS effective_level,g.equipped_hero_id FROM rh_owned_equipment e LEFT JOIN rh_equipment_growth g ON g.instance_id=e.instance_id WHERE e.player_id=? AND e.instance_id=? AND e.consumed_at IS NULL',(p,instance)).fetchone()
        if not r: fail('ASSET_INSTANCE_UNAVAILABLE',404)
        t=self.equip_defs.get(r['template_id'])
        if not t or not t['statsImplemented'] or r['quality'] not in t['implementedQualities'] or r['quality'] not in self.ledger.catalog.equipment.get(r['template_id'],()): fail('EQUIPMENT_STATS_PENDING_APPROVAL',409)
        number(r['effective_level'],0,self.caps[r['quality']]); return dict(r),t

    def _write_hero(self,db,p,h,*,level,experience,star):
        now=self.service.now(); iid=h['hero_instance_id']
        db.execute('UPDATE player_hero SET level=?,updated_at=? WHERE player_id=? AND hero_instance_id=?',(level,now,p,iid))
        db.execute('INSERT INTO player_hero_global(hero_instance_id,player_id,star,experience,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(hero_instance_id) DO UPDATE SET star=excluded.star,experience=excluded.experience,updated_at=excluded.updated_at',(iid,p,star,experience,now))

    def _write_equipment(self,db,e,level,hero):
        db.execute('INSERT INTO rh_equipment_growth VALUES(?,?,?,?) ON CONFLICT(instance_id) DO UPDATE SET enhancement_level=excluded.enhancement_level,equipped_hero_id=excluded.equipped_hero_id,updated_at=excluded.updated_at',(e['instance_id'],level,hero,self.service.now()))

    def _stats(self,t,level):
        return [v+sum((t['growthMask16'][k]>>(15-i))&1 for i in range(level)) for k,v in zip(('hp','atk','pdef','mdef'),t['baseStats'])]

    def snapshot(self,account_id):
        with self.ledger._read() as db:
            return self.snapshot_in_db(db,account_id)

    def snapshot_in_db(self,db,account_id):
        p,rev=self.ledger._player(db,account_id); self._guard(db,p)
        heroes=[]; equipment=[]
        for r in db.execute('SELECT hero_instance_id FROM player_hero WHERE player_id=? ORDER BY hero_instance_id',(p,)):
            h=self._hero(db,p,r[0]); heroes.append({'instanceId':r[0],'templateId':h['hero_template_id'],'level':h['level'],'star':h['star'] if h['star'] is not None else 1,'experience':h['experience'] if h['experience'] is not None else 0})
        for r in db.execute('SELECT instance_id FROM rh_owned_equipment WHERE player_id=? AND consumed_at IS NULL ORDER BY instance_id',(p,)):
            # Unapproved legacy instances remain owned but are not usable here.
            raw=db.execute('SELECT e.*,COALESCE(g.enhancement_level,e.enhancement_level) AS effective_level,g.equipped_hero_id FROM rh_owned_equipment e LEFT JOIN rh_equipment_growth g ON g.instance_id=e.instance_id WHERE e.instance_id=?',(r[0],)).fetchone()
            t=self.equip_defs.get(raw['template_id'],{}); usable=bool(t.get('statsImplemented') and raw['quality'] in t.get('implementedQualities',[]) and raw['quality'] in self.ledger.catalog.equipment.get(raw['template_id'],()))
            equipment.append({'instanceId':r[0],'templateId':raw['template_id'],'quality':raw['quality'],'level':raw['level'],'enhancementLevel':raw['effective_level'],'equippedHeroId':raw['equipped_hero_id'],'usable':usable,'stats':self._stats(t,number(raw['effective_level'],0,self.caps[raw['quality']])) if usable else None})
        return {'realmId':self.service.realm.id,'stateRevision':str(rev),'policyId':self.policy_id,'heroes':heroes,'equipment':equipment}

    def apply(self,account_id,*,request_id,expected_revision,command):
        """Player-intent shaped internal API. No arbitrary grant or client cost fields."""
        with self.service.txn() as db:
            return self.apply_in_txn(db,account_id,request_id=request_id,expected_revision=expected_revision,command=command)

    def apply_in_txn(self,db,account_id,*,request_id,expected_revision,command):
        if not isinstance(command,dict): fail('GROWTH_INVALID_COMMAND')
        fields={'useEssence':{'type','heroId','count'},'ascend':{'type','heroId'},'equip':{'type','equipmentId','heroId'},'unequip':{'type','equipmentId'},'enhance':{'type','equipmentId'}}
        typ=command.get('type')
        if not isinstance(typ,str) or typ not in fields or set(command)!=fields[typ]: fail('GROWTH_INVALID_COMMAND')
        return self._apply(db,account_id,request_id,expected_revision,command,'growth.intent',request_id)

    def award_xp_in_txn(self,db,account_id,*,request_id,expected_revision,hero_id,amount,source_ref):
        """Trusted A02 future settlement only. Caller proves outcome and fixed event ID.
        Currently NOT connected to preview battle; no public XP award route.
        """
        number(amount,1,MAX); ident(source_ref)
        return self._apply(db,account_id,request_id,expected_revision,{'type':'awardXp','heroId':hero_id,'amount':amount},'growth.xp',source_ref)

    def _apply(self,db,account_id,request_id,expected_revision,cmd,source,source_ref):
        if not db.in_transaction: raise ValueError('Outer transaction required')
        request_uuid(request_id); rev=revision(expected_revision)
        for k in ('heroId','equipmentId'):
            if k in cmd: request_uuid(cmd[k])
        if cmd['type']=='useEssence': number(cmd['count'],1,MAX//self.essence['xp'])
        self.ledger._guard_db(db); p,current=self.ledger._player(db,account_id); self._guard(db,p)
        digest=hashlib.sha256(canonical({'revision':expected_revision,'command':cmd,'source':source,'sourceRef':source_ref}).encode()).hexdigest()
        old=db.execute('SELECT payload_hash,result_json FROM rh_growth_receipt WHERE player_id=? AND request_id=?',(p,request_id)).fetchone()
        if old:
            if old[0]!=digest: fail('GROWTH_IDEMPOTENCY_CONFLICT',409)
            return json.loads(old[1])
        if db.execute('SELECT 1 FROM rh_growth_receipt WHERE player_id=? AND source=? AND source_ref=?',(p,source,source_ref)).fetchone(): fail('GROWTH_SOURCE_ALREADY_SETTLED',409)
        # Canonical A02 single-XP source is sessionId:heroId. A completed batch
        # closes the entire session even if this particular hero had no XP line.
        if source=='growth.xp' and exists(db,'rh_reward_batch_receipt') and db.execute('SELECT 1 FROM rh_reward_batch_receipt WHERE player_id=? AND session_id=?',(p,source_ref.partition(':')[0])).fetchone():
            fail('GROWTH_SOURCE_ALREADY_SETTLED',409)
        if current!=rev: fail('CONFLICT_VERSION',409)
        if current>=MAX: fail('ASSET_REVISION_OVERFLOW',409)
        self._guard(db,p,write=True)
        db.execute('SAVEPOINT rh_growth_apply')
        try:
            change,costs=self._change(db,p,cmd)
            tx=None
            if costs:
                # Refuse orphaned/mismatched cost receipt; never replay it into a new mutation.
                if db.execute('SELECT 1 FROM rh_asset_receipt WHERE player_id=? AND source=? AND source_ref=?',(p,'growth.cost',request_id)).fetchone(): fail('GROWTH_COST_CONFLICT',409)
                r=self.ledger.apply_in_txn(db,account_id,operation='growth.cost',request_id=request_id,source='growth.cost',source_ref=request_id,reason='growth.'+cmd['type'],content_version=self.ledger.catalog.version,expected_revision=expected_revision,lines=[{'kind':'stack','templateId':k,'delta':-n} for k,n in costs])
                tx=r['transactionId']
            else:
                if db.execute('UPDATE player_state_head SET revision=?,updated_at=? WHERE player_id=? AND revision=?',(rev+1,self.service.now(),p,rev)).rowcount!=1: fail('CONFLICT_VERSION',409)
            result={'realmId':self.service.realm.id,'requestId':request_id,'policyId':self.policy_id,'source':source,'sourceRef':source_ref,'revisionBefore':expected_revision,'stateRevision':str(rev+1),'change':change,'costs':[{'itemId':k,'quantity':n} for k,n in costs],'costTransactionId':tx,'createdAt':self.service.now()}
            db.execute('INSERT INTO rh_growth_receipt VALUES(?,?,?,?,?,?,?,?)',(p,request_id,source,source_ref,digest,canonical(result),tx,self.service.now()))
            db.execute('RELEASE rh_growth_apply'); return result
        except BaseException:
            db.execute('ROLLBACK TO rh_growth_apply'); db.execute('RELEASE rh_growth_apply'); raise

    def _change(self,db,p,c):
        typ=c['type']; costs=[]
        if typ in ('useEssence','awardXp','ascend'):
            h=self._hero(db,p,c['heroId']); self._available(h)
            level=h['level']; xp=h['experience'] if h['experience'] is not None else 0; star=h['star'] if h['star'] is not None else 1
            number(star,1,6); before={'level':level,'experience':xp,'star':star}; after=dict(before)
            discarded=0
            if typ=='ascend':
                if star>=6: fail('HERO_STAR_MAX',409)
                cost=self.fragments['costByCurrentStar'].get(str(star)) if h['hero_template_id']=='lorn' else None
                if cost is None: fail('STAR_RULE_NOT_APPROVED',409)
                costs=[(self.fragments['id'],cost)]; after['star']=star+1
            else:
                if typ=='useEssence':
                    if level==len(self.curve)+1: fail('HERO_LEVEL_MAX',409)
                    costs=[(self.essence['id'],c['count'])]; amount=c['count']*self.essence['xp']
                else: amount=c['amount']
                projection=hero_xp_projection(level,xp,amount,self.curve)
                discarded=projection.pop('discardedXp'); after.update(projection)
            self._write_hero(db,p,h,**after)
            return {'type':typ,'heroId':c['heroId'],'before':before,'after':after,'discardedXp':discarded},costs
        e,t=self._equipment(db,p,c['equipmentId']); worn=e['equipped_hero_id']; lv=e['effective_level']; removed=[]
        if worn: self._available(self._hero(db,p,worn))
        if typ=='equip':
            h=self._hero(db,p,c['heroId']); self._available(h)
            if worn==c['heroId']: fail('EQUIPMENT_ALREADY_WORN',409)
            if worn is not None: fail('EQUIPMENT_WORN_BY_OTHER_HERO',409)
            if self.hero_defs[h['hero_template_id']]['professionId'] not in t['professions']: fail('EQUIPMENT_CLASS_MISMATCH',409)
            for r in db.execute('SELECT instance_id FROM rh_equipment_growth WHERE equipped_hero_id=? ORDER BY instance_id',(c['heroId'],)).fetchall():
                other,ot=self._equipment(db,p,r[0])
                if conflicts(t,ot): self._write_equipment(db,other,other['effective_level'],None); removed.append(r[0])
            new_worn=c['heroId']; new_lv=lv
        elif typ=='unequip':
            if not worn: fail('EQUIPMENT_NOT_WORN',409)
            new_worn=None; new_lv=lv
        else:
            if lv>=self.caps[e['quality']]: fail('EQUIPMENT_ENHANCEMENT_MAX',409)
            costs=self.costs.get((e['template_id'],e['quality'],lv))
            if not costs: fail('ENHANCEMENT_COST_NOT_APPROVED',409)
            new_worn=worn; new_lv=lv+1
        self._write_equipment(db,e,new_lv,new_worn)
        return {'type':typ,'equipmentId':e['instance_id'],'before':{'enhancementLevel':lv,'equippedHeroId':worn,'stats':self._stats(t,lv)},'after':{'enhancementLevel':new_lv,'equippedHeroId':new_worn,'stats':self._stats(t,new_lv)},'automaticallyUnequipped':removed},costs

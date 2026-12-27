"""A06-01. Internal server port, no player-facing grant API.
Uses A01 scoped SQLite transactions; never attach to legacy acceptance writers.
"""
from dataclasses import dataclass
from contextlib import contextmanager
import hashlib
import json
import re
from pathlib import Path
import uuid
from types import MappingProxyType
from server.src.online.realm_boundary import RealmService
from server.src.online.service import ServiceError

MAX = 2**53-1  # lossless integer in existing TS clients
ID = re.compile(r'[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}\Z')
QUALITIES = {'common', 'uncommon', 'rare', 'legendary'}
SCHEMA = (
    '''CREATE TABLE rh_asset_receipt (
        transaction_id TEXT PRIMARY KEY, realm_id TEXT NOT NULL,
        player_id INTEGER NOT NULL REFERENCES player_profile(player_id),
        operation TEXT NOT NULL, request_id TEXT NOT NULL,
        source TEXT NOT NULL, source_ref TEXT NOT NULL, reason TEXT NOT NULL,
        content_version TEXT NOT NULL, payload_hash TEXT NOT NULL,
        revision_before INTEGER NOT NULL, revision_after INTEGER NOT NULL,
        result_json TEXT NOT NULL, created_at INTEGER NOT NULL,
        UNIQUE(player_id,operation,request_id), UNIQUE(player_id,source,source_ref))''',
    '''CREATE TABLE rh_asset_line (
        transaction_id TEXT NOT NULL REFERENCES rh_asset_receipt(transaction_id),
        line_no INTEGER NOT NULL, kind TEXT NOT NULL, template_id TEXT NOT NULL,
        instance_id TEXT, delta INTEGER NOT NULL CHECK(delta<>0),
        before_quantity INTEGER NOT NULL CHECK(before_quantity>=0),
        after_quantity INTEGER NOT NULL CHECK(after_quantity>=0),
        CHECK(after_quantity=before_quantity+delta), PRIMARY KEY(transaction_id,line_no))''',
    '''CREATE TABLE rh_owned_equipment (
        instance_id TEXT PRIMARY KEY, player_id INTEGER NOT NULL REFERENCES player_profile(player_id),
        template_id TEXT NOT NULL, quality TEXT NOT NULL CHECK(quality IN ('common','uncommon','rare','legendary')),
        level INTEGER NOT NULL CHECK(level=1), enhancement_level INTEGER NOT NULL CHECK(enhancement_level=0),
        created_at INTEGER NOT NULL, consumed_at INTEGER)''',
    'CREATE INDEX rh_asset_player_idx ON rh_asset_receipt(player_id,created_at,transaction_id)',
    'CREATE INDEX rh_equipment_player_idx ON rh_owned_equipment(player_id,consumed_at,instance_id)',
)
TABLES = {'rh_asset_receipt','rh_asset_line','rh_owned_equipment'}


def fail(code, status=400):
    raise ServiceError(code, status)


def ident(value):
    if not isinstance(value,str) or not ID.fullmatch(value): fail('ASSET_INVALID_ID')
    return value


def number(value, low=0, high=MAX):
    if type(value) is not int or not low <= value <= high: fail('ASSET_INVALID_QUANTITY')
    return value


def revision(value):
    if not isinstance(value,str) or not re.fullmatch(r'[1-9][0-9]{0,15}',value): fail('ASSET_INVALID_REVISION')
    return number(int(value),1)


def request_uuid(value):
    try:
        if str(uuid.UUID(value)) != value: raise ValueError()
    except (TypeError, ValueError, AttributeError): fail('ASSET_INVALID_REQUEST_ID')
    return value


def canonical(data):
    return json.dumps(data,ensure_ascii=True,sort_keys=True,separators=(',',':'),allow_nan=False)


@dataclass(frozen=True)
class Catalog:
    """Injected trusted, versioned policy; no default economy or client supplied catalog."""
    version: str
    stacks: object  # template -> 'item' or 'currency'; same player_item storage
    heroes: object  # set of approved hero templates for caller's content
    equipment: object  # template -> set of allowed qualities

    def __post_init__(self):
        ident(self.version)
        stacks = dict(self.stacks)
        heroes = frozenset(self.heroes)
        equipment = {k:frozenset(v) for k,v in self.equipment.items()}
        for k in (*stacks,*heroes,*equipment): ident(k)
        if any(v not in ('item','currency') for v in stacks.values()) or any(not v or not v<=QUALITIES for v in equipment.values()):
            fail('ASSET_INVALID_CATALOG')
        if set(stacks)&heroes or set(stacks)&set(equipment) or heroes&set(equipment): fail('ASSET_INVALID_CATALOG')
        object.__setattr__(self,'stacks',MappingProxyType(stacks))
        object.__setattr__(self,'heroes',heroes)
        object.__setattr__(self,'equipment',MappingProxyType(equipment))


class AssetLedger:
    def __init__(self, service, catalog):
        if not isinstance(service,RealmService) or service.realm.environment!='local-test':
            raise ValueError('A06 candidate requires A01 realm local-test service')
        if not isinstance(catalog,Catalog): raise TypeError('Trusted Catalog required')
        self.service,self.catalog=service,catalog
        self._guard()

    def _guard(self):
        if any(getattr(self.service,k,None) is not None for k in ('battle_repo','dev112_repo','dev113_repo','dev113_training_repo')):
            raise ValueError('Legacy writers not migrated; cannot activate asset candidate')
        fortress=self.service.fortress_repo
        if fortress is not None:
            from server.src.fortress.economy_bridge import FortressEconomyRepository, RESOURCE_IDS
            from server.src.fortress.story_fortress_v1 import JointFortressRepository
            if type(fortress) not in (FortressEconomyRepository,JointFortressRepository) or fortress.service is not self.service:
                raise ValueError('Legacy writers not migrated; cannot activate asset candidate')
            if RESOURCE_IDS & (set(self.catalog.stacks)|self.catalog.heroes|set(self.catalog.equipment)):
                raise ValueError('Fortress resources cannot be inventory aliases')
            if self.catalog!=fortress.asset_catalog:
                raise ValueError('A07 requires its locked A08 catalog')

    def _guard_db(self,db):
        self._guard()
        main = next((r[2] for r in db.execute("PRAGMA database_list") if r[1]=="main"), None)
        if not main or Path(main).resolve()!=Path(self.service.cfg.db_path).resolve():
            raise ValueError("Transaction database does not match asset service")
        self.service._check_database_scope(db)
        fortress=self.service.fortress_repo
        bound=db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='rh_fortress_economy_binding'").fetchone()
        if bool(bound)!=bool(fortress): raise ValueError('A07 economy database requires explicit bridge')
        if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='rh_story_fortress_binding'").fetchone() and fortress is None:
            raise ValueError('Joint story fortress database requires explicit bridge')
        if fortress is not None: fortress.check_binding(db)
        # The old equipment table and embedded equipment are not silently merged.
        if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='dev113p_equipment'").fetchone():
            if db.execute('SELECT 1 FROM dev113p_equipment LIMIT 1').fetchone():
                raise ValueError('Legacy test equipment needs explicit reconciliation')
        if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='player_hero_global'").fetchone():
            if db.execute("SELECT 1 FROM player_hero_global WHERE equipment_json NOT IN ('[]') LIMIT 1").fetchone():
                raise ValueError('Embedded equipment needs explicit reconciliation')

    def install(self):
        """Explicit additive migration. No copies, starting grants, or revision changes."""
        with self.service.txn() as db:
            self._guard_db(db)
            names={r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            if not {'player_profile','player_state_head','player_item','player_hero'}<=names:
                raise ValueError('A01 player schema must be installed first')
            if names&TABLES:
                if not TABLES<=names: raise ValueError('Incomplete asset schema; explicit repair required')
                # Verify schema against our exact DDL rather than accepting partial/wrong tables.
                expected={s.split()[2]:s for s in SCHEMA}
                for name,ddl in expected.items():
                    row=db.execute('SELECT sql FROM sqlite_master WHERE name=?',(name,)).fetchone()
                    if not row or ' '.join(row[0].split())!=' '.join(ddl.split()):
                        raise ValueError('Asset schema mismatch: '+name)
                return
            for ddl in SCHEMA: db.execute(ddl)

    def _player(self,db,account_id):
        # account_id is from trusted A01 verified session, never client body.
        self.service._require_account(db,account_id)
        row=db.execute('SELECT p.player_id,h.revision FROM player_profile p JOIN player_state_head h '
                       'ON h.player_id=p.player_id WHERE p.account_id=?',(account_id,)).fetchone()
        if not row: fail('PLAYER_NOT_BOOTSTRAPPED',404)
        return row['player_id'],number(row['revision'],1)

    def _normalize(self, lines):
        if not isinstance(lines,(list,tuple)) or not 1<=len(lines)<=100: fail('ASSET_INVALID_LINES')
        result=[]; seen=set()
        for line in lines:
            if not isinstance(line,dict): fail('ASSET_INVALID_LINES')
            kind=line.get('kind'); template=ident(line.get('templateId'))
            if kind in ('stack','fortressResource'):
                if kind=='fortressResource' and self.service.fortress_repo is None: fail('ASSET_INVALID_KIND')
                if set(line)!={'kind','templateId','delta'}: fail('ASSET_INVALID_LINES')
                delta=number(line['delta'],-MAX,MAX)
                if not delta: fail('ASSET_INVALID_QUANTITY')
                normalized={'kind':kind,'templateId':template,'delta':delta}; key=(kind,template)
            elif kind=='heroGrant':
                if set(line)!={'kind','templateId'}: fail('ASSET_INVALID_LINES')
                normalized={'kind':kind,'templateId':template}; key=None
            elif kind=='equipmentGrant':
                if set(line)!={'kind','templateId','quality'} or not isinstance(line.get('quality'),str) or line['quality'] not in QUALITIES: fail('ASSET_INVALID_LINES')
                normalized={'kind':kind,'templateId':template,'quality':line['quality']}; key=None
            elif kind=='equipmentSpend':
                if set(line)!={'kind','templateId','instanceId'}: fail('ASSET_INVALID_LINES')
                instance=request_uuid(line['instanceId']); normalized={'kind':kind,'templateId':template,'instanceId':instance}; key=(kind,instance)
            else: fail('ASSET_INVALID_KIND')
            if key is not None:
                if key in seen: fail('ASSET_DUPLICATE_LINE')
                seen.add(key)
            result.append(normalized)
        return result

    def apply(self,account_id,*,operation,request_id,source,source_ref,reason,content_version,expected_revision,lines):
        """Trusted command handler only. All lines + revision + receipt commit together."""
        with self.service.txn() as db:
            return self.apply_in_txn(db,account_id,operation=operation,request_id=request_id,source=source,
                                     source_ref=source_ref,reason=reason,content_version=content_version,
                                     expected_revision=expected_revision,lines=lines)

    def apply_in_txn(self,db,account_id,*,operation,request_id,source,source_ref,reason,content_version,expected_revision,lines):
        """For future A02/A07 transaction composition. Caller owns outer BEGIN IMMEDIATE.
        Caller must gate source eligibility and commit domain state in same transaction.
        """
        if not db.in_transaction: raise ValueError('Outer write transaction required')
        self._guard_db(db)
        operation,source,source_ref,reason,content_version=map(ident,(operation,source,source_ref,reason,content_version))
        request_uuid(request_id); rev=revision(expected_revision); lines=self._normalize(lines)
        payload=canonical({'source':source,'sourceRef':source_ref,'reason':reason,'contentVersion':content_version,
                           'expectedRevision':expected_revision,'lines':lines})
        digest=hashlib.sha256(payload.encode()).hexdigest()
        p,current=self._player(db,account_id)
        old=db.execute('SELECT payload_hash,result_json FROM rh_asset_receipt WHERE player_id=? AND operation=? AND request_id=?',
                       (p,operation,request_id)).fetchone()
        if old:
            if old['payload_hash']!=digest: fail('ASSET_IDEMPOTENCY_CONFLICT',409)
            return json.loads(old['result_json'])
        if db.execute('SELECT 1 FROM rh_asset_receipt WHERE player_id=? AND source=? AND source_ref=?',(p,source,source_ref)).fetchone():
            fail('ASSET_SOURCE_ALREADY_SETTLED',409)
        # An XP-only A06-03 batch also closes the canonical story source. Do not
        # permit a legacy trusted caller to attach a second asset award afterwards.
        if source=='story.battle' and db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='rh_reward_batch_receipt'").fetchone() and db.execute('SELECT 1 FROM rh_reward_batch_receipt WHERE player_id=? AND session_id=?',(p,source_ref)).fetchone():
            fail('ASSET_SOURCE_ALREADY_SETTLED',409)
        if content_version!=self.catalog.version: fail('CONTENT_VERSION_MISMATCH',409)
        if current!=rev: fail('CONFLICT_VERSION',409)
        if current>=MAX: fail('ASSET_REVISION_OVERFLOW',409)
        # Pre-check catalog entries, never accept arbitrary IDs from a request.
        for line in lines:
            k,t=line['kind'],line['templateId']
            if k=='fortressResource':
                from server.src.fortress.economy_bridge import RESOURCE_IDS
                if t not in RESOURCE_IDS: fail('ASSET_TEMPLATE_NOT_ALLOWED')
            if (k=='stack' and t not in self.catalog.stacks or k=='heroGrant' and t not in self.catalog.heroes or
                k=='equipmentGrant' and line['quality'] not in self.catalog.equipment.get(t,()) or
                k=='equipmentSpend' and t not in self.catalog.equipment): fail('ASSET_TEMPLATE_NOT_ALLOWED')
        tx=str(uuid.uuid4()); now=self.service.now(); changes=[]
        # A savepoint prevents partial assets even if an outer caller catches ServiceError.
        db.execute('SAVEPOINT rh_asset_apply')
        try:
            for line_no,line in enumerate(lines):
                if line['kind']=='fortressResource':
                    changes.append(self.service.fortress_repo.change_resource_in_txn(db,account_id,p,now,tx,line_no,line))
                else: changes.append(self._change(db,p,now,source,line))
            if any(line['kind']=='fortressResource' for line in lines):
                self.service.fortress_repo.finish_resource_batch(db,p,now)
            changed=db.execute('UPDATE player_state_head SET revision=?,updated_at=? WHERE player_id=? AND revision=?',
                               (current+1,now,p,current))
            if changed.rowcount!=1: fail('CONFLICT_VERSION',409)
            receipt={'transactionId':tx,'realmId':self.service.realm.id,'requestId':request_id,'operation':operation,
                     'source':source,'sourceRef':source_ref,'reason':reason,'contentVersion':content_version,
                     'revisionBefore':str(current),'stateRevision':str(current+1),'createdAt':now,'changes':changes}
            db.execute('INSERT INTO rh_asset_receipt VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
                       (tx,self.service.realm.id,p,operation,request_id,source,source_ref,reason,content_version,digest,current,current+1,canonical(receipt),now))
            for n,c in enumerate(changes):
                db.execute('INSERT INTO rh_asset_line VALUES (?,?,?,?,?,?,?,?)',
                           (tx,n,c['kind'],c['templateId'],c.get('instanceId'),c['delta'],c['before'],c['after']))
            db.execute('RELEASE rh_asset_apply')
            return receipt
        except BaseException:
            db.execute('ROLLBACK TO rh_asset_apply'); db.execute('RELEASE rh_asset_apply'); raise

    def _change(self,db,p,now,source,line):
        kind,t=line['kind'],line['templateId']; instance=None
        if kind=='stack':
            row=db.execute('SELECT quantity FROM player_item WHERE player_id=? AND item_id=?',(p,t)).fetchone()
            before=number(row[0]) if row else 0; delta=line['delta']; after=before+delta
            if after<0: fail('ASSET_INSUFFICIENT',409)
            if after>MAX: fail('ASSET_OVERFLOW',409)
            db.execute('INSERT INTO player_item(player_id,item_id,quantity,updated_at) VALUES(?,?,?,?) '
                       'ON CONFLICT(player_id,item_id) DO UPDATE SET quantity=excluded.quantity,updated_at=excluded.updated_at',
                       (p,t,after,now))
        elif kind=='heroGrant':
            instance=str(uuid.uuid4()); before,delta,after=0,1,1
            db.execute('INSERT INTO player_hero(hero_instance_id,player_id,hero_template_id,level,obtained_by,obtained_at,updated_at) VALUES(?,?,?,1,?,?,?)',
                       (instance,p,t,source,now,now))
        elif kind=='equipmentGrant':
            instance=str(uuid.uuid4()); before,delta,after=0,1,1
            db.execute('INSERT INTO rh_owned_equipment(instance_id,player_id,template_id,quality,level,enhancement_level,created_at) VALUES(?,?,?,?,1,0,?)',
                       (instance,p,t,line['quality'],now))
        else:
            instance=line['instanceId']; before,delta,after=1,-1,0
            if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='rh_equipment_growth'").fetchone() and db.execute('SELECT 1 FROM rh_equipment_growth g JOIN rh_owned_equipment e ON e.instance_id=g.instance_id WHERE e.player_id=? AND g.instance_id=? AND g.equipped_hero_id IS NOT NULL',(p,instance)).fetchone():
                fail('GROWTH_EQUIPMENT_WORN',409)
            row=db.execute('UPDATE rh_owned_equipment SET consumed_at=? WHERE instance_id=? AND player_id=? AND template_id=? AND consumed_at IS NULL',
                           (now,instance,p,t))
            if row.rowcount!=1: fail('ASSET_INSTANCE_UNAVAILABLE',409)
        c={'kind':kind,'templateId':t,'delta':delta,'before':before,'after':after}
        if instance is not None: c['instanceId']=instance
        if kind=='equipmentGrant': c['quality']=line['quality']
        return c

    @contextmanager
    def _read(self):
        with self.service.read_db() as db:
            db.execute('BEGIN')
            try:
                self._guard_db(db); yield db
            finally: db.rollback()

    def snapshot(self,account_id):
        with self._read() as db:
            p,rev=self._player(db,account_id)
            growth=db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='rh_equipment_growth'").fetchone()
            eq_sql=('SELECT e.instance_id AS instanceId,e.template_id AS templateId,e.quality,e.level,COALESCE(g.enhancement_level,e.enhancement_level) AS enhancementLevel,g.equipped_hero_id AS equippedHeroId FROM rh_owned_equipment e LEFT JOIN rh_equipment_growth g ON g.instance_id=e.instance_id WHERE e.player_id=? AND e.consumed_at IS NULL ORDER BY e.instance_id' if growth else 'SELECT instance_id AS instanceId,template_id AS templateId,quality,level,enhancement_level AS enhancementLevel FROM rh_owned_equipment WHERE player_id=? AND consumed_at IS NULL ORDER BY instance_id')
            return {'realmId':self.service.realm.id,'stateRevision':str(rev),
                    'items':[dict(r) for r in db.execute('SELECT item_id AS itemId,quantity FROM player_item WHERE player_id=? ORDER BY item_id',(p,))],
                    'heroes':[dict(r) for r in db.execute('SELECT hero_instance_id AS instanceId,hero_template_id AS templateId,level FROM player_hero WHERE player_id=? ORDER BY hero_instance_id',(p,))],
                    'equipment':[dict(r) for r in db.execute(eq_sql,(p,))]}

    def receipt(self,account_id,operation,request_id):
        ident(operation); request_uuid(request_id)
        with self._read() as db:
            p,_=self._player(db,account_id)
            row=db.execute('SELECT result_json FROM rh_asset_receipt WHERE player_id=? AND operation=? AND request_id=?',(p,operation,request_id)).fetchone()
            if not row: fail('ASSET_RECEIPT_NOT_FOUND',404)
            return json.loads(row[0])

    def receipt_for_source(self,account_id,source,source_ref):
        """Recover committed result from stable domain event, even if caller lost request ID."""
        ident(source); ident(source_ref)
        with self._read() as db:
            p,_=self._player(db,account_id)
            row=db.execute('SELECT result_json FROM rh_asset_receipt WHERE player_id=? AND source=? AND source_ref=?',
                           (p,source,source_ref)).fetchone()
            if not row: fail('ASSET_RECEIPT_NOT_FOUND',404)
            return json.loads(row[0])

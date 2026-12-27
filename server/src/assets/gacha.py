"""A06-04 local-test-only hero shard summon authority.

This is an isolated candidate, not a production summon or monetization policy.
All random selection is server-side CSPRNG; player state, ticket spend, fragments,
hero unlocks, history and the single player revision commit in one SQLite transaction.
"""
from __future__ import annotations

from dataclasses import dataclass
import hashlib
import json
from pathlib import Path
import secrets
import re
import uuid

from .ledger import AssetLedger, canonical, fail, ident, number, request_uuid, revision
from .growth import GrowthService
from server.src.online.realm_boundary import RealmService

POLICY_FILE = Path(__file__).with_name('gacha-v1') / 'data' / 'test-pool.json'
TEST_TICKET_ID = 'rh.test.gacha_ticket'
TEST_POLICY_SHA256 = '7a0759f1203a9a8edc04264f7b7510051e0caf114acead19ef7ba31410349695'
HEX = re.compile(r'[0-9a-f]{64}\Z')

DDL = (
    '''CREATE TABLE rh_gacha_binding (
        singleton INTEGER PRIMARY KEY CHECK(singleton=1),
        realm_id TEXT NOT NULL, reward_sha256 TEXT NOT NULL,
        joint_manifest_sha256 TEXT NOT NULL, policy_id TEXT NOT NULL,
        policy_sha256 TEXT NOT NULL, catalog_version TEXT NOT NULL,
        production_enabled INTEGER NOT NULL CHECK(production_enabled=0))''',
    '''CREATE TABLE rh_hero_fragment_balance (
        player_id INTEGER NOT NULL REFERENCES player_profile(player_id),
        hero_template_id TEXT NOT NULL,
        quantity INTEGER NOT NULL CHECK(quantity>0),
        updated_at INTEGER NOT NULL,
        PRIMARY KEY(player_id,hero_template_id))''',
    '''CREATE TABLE rh_gacha_receipt (
        player_id INTEGER NOT NULL REFERENCES player_profile(player_id),
        request_id TEXT NOT NULL, pool_id TEXT NOT NULL,
        payload_hash TEXT NOT NULL,
        asset_transaction_id TEXT NOT NULL UNIQUE REFERENCES rh_asset_receipt(transaction_id),
        result_json TEXT NOT NULL, created_at INTEGER NOT NULL,
        PRIMARY KEY(player_id,request_id))''',
    '''CREATE TABLE rh_gacha_history (
        draw_id TEXT PRIMARY KEY,
        player_id INTEGER NOT NULL REFERENCES player_profile(player_id),
        request_id TEXT NOT NULL, draw_index INTEGER NOT NULL CHECK(draw_index BETWEEN 0 AND 9),
        pool_id TEXT NOT NULL, hero_template_id TEXT NOT NULL,
        roll_value INTEGER NOT NULL CHECK(roll_value>=0),
        fragment_delta INTEGER NOT NULL CHECK(fragment_delta>0),
        fragment_balance INTEGER NOT NULL CHECK(fragment_balance>=0),
        result_kind TEXT NOT NULL CHECK(result_kind IN ('hero_unlocked','hero_fragment')),
        hero_instance_id TEXT REFERENCES player_hero(hero_instance_id),
        created_at INTEGER NOT NULL,
        UNIQUE(player_id,request_id,draw_index),
        FOREIGN KEY(player_id,request_id) REFERENCES rh_gacha_receipt(player_id,request_id)
            DEFERRABLE INITIALLY DEFERRED)''',
    'CREATE INDEX rh_gacha_history_player_idx ON rh_gacha_history(player_id,created_at,draw_id)',
)
TABLES = {'rh_gacha_binding','rh_hero_fragment_balance','rh_gacha_receipt','rh_gacha_history'}


def _strict_json(raw: bytes):
    def unique(pairs):
        obj = {}
        for key, value in pairs:
            if key in obj:
                raise ValueError('GACHA_DUPLICATE_JSON_KEY')
            obj[key] = value
        return obj
    return json.loads(raw.decode('utf-8'), object_pairs_hook=unique,
                      parse_constant=lambda _: (_ for _ in ()).throw(ValueError('GACHA_NONFINITE_JSON')))


@dataclass(frozen=True)
class GachaEntry:
    hero_template_id: str
    weight: int


class GachaPolicy:
    """Only the pinned, unapproved local test pool is loadable in this task."""
    def __init__(self, data: dict, raw_sha256: str):
        if not isinstance(data, dict) or set(data) != {'schemaVersion','policyId','approvalStatus','productionEnabled','pool'}:
            raise ValueError('GACHA_POLICY_SCHEMA')
        if (type(data['schemaVersion']) is not int or data['schemaVersion'] != 1 or
                data['policyId'] != 'a06-04-test-gacha-v1' or
                data['approvalStatus'] != 'test_only_unapproved' or data['productionEnabled'] is not False):
            raise ValueError('GACHA_POLICY_NOT_TEST_ONLY')
        pool = data['pool']
        required = {'id','name','drawCounts','currencyItemId','costPerDraw','fragmentsPerDraw',
                    'unlockFragments','pity','directHeroDrop','entries'}
        if not isinstance(pool, dict) or set(pool) != required:
            raise ValueError('GACHA_POOL_SCHEMA')
        if (pool['id'] != 'test.standard' or pool['name'] != '测试标准召唤池' or
                pool['drawCounts'] != [1,10] or pool['currencyItemId'] != TEST_TICKET_ID or
                type(pool['costPerDraw']) is not int or pool['costPerDraw'] != 1 or
                type(pool['fragmentsPerDraw']) is not int or pool['fragmentsPerDraw'] != 10 or
                type(pool['unlockFragments']) is not int or pool['unlockFragments'] != 30 or
                pool['pity'] is not None or pool['directHeroDrop'] is not False):
            raise ValueError('GACHA_TEST_POLICY_CHANGED')
        entries = pool['entries']
        if not isinstance(entries, list) or len(entries) != 4:
            raise ValueError('GACHA_ENTRY_SET_INVALID')
        parsed = []
        seen = set()
        for row in entries:
            if not isinstance(row, dict) or set(row) != {'heroTemplateId','weight'}:
                raise ValueError('GACHA_ENTRY_INVALID')
            hero = ident(row['heroTemplateId'])
            weight = number(row['weight'], 1, 10000)
            if hero in seen:
                raise ValueError('GACHA_DUPLICATE_HERO')
            seen.add(hero)
            parsed.append(GachaEntry(hero, weight))
        if seen != {'lorn','kai','veil','elia'} or sum(e.weight for e in parsed) != 10000:
            raise ValueError('GACHA_ENTRY_SET_INVALID')
        if not isinstance(raw_sha256, str) or not HEX.fullmatch(raw_sha256):
            raise ValueError('GACHA_POLICY_HASH_INVALID')
        self.policy_id = data['policyId']
        self.pool_id = pool['id']
        self.pool_name = pool['name']
        self.draw_counts = tuple(pool['drawCounts'])
        self.currency_item_id = pool['currencyItemId']
        self.cost_per_draw = pool['costPerDraw']
        self.fragments_per_draw = pool['fragmentsPerDraw']
        self.unlock_fragments = pool['unlockFragments']
        self.entries = tuple(parsed)
        self.total_weight = sum(e.weight for e in parsed)
        self.sha256 = raw_sha256
        self.production_enabled = False

    @classmethod
    def load_test_only(cls, path: Path = POLICY_FILE):
        path=Path(path)
        if path.is_symlink() or not path.is_file() or path.stat().st_size>65536:
            raise ValueError('GACHA_TEST_POLICY_FILE_INVALID')
        raw = path.read_bytes()
        actual = hashlib.sha256(raw).hexdigest()
        if actual != TEST_POLICY_SHA256:
            raise ValueError('GACHA_TEST_POLICY_HASH_MISMATCH')
        return cls(_strict_json(raw), actual)


class GachaService:
    """Local-test hero shard summons, backed by the A06 asset ledger."""
    def __init__(self, ledger: AssetLedger, growth: GrowthService, *, release_binding: dict,
                 randbelow=None):
        if not isinstance(ledger, AssetLedger) or not isinstance(growth, GrowthService) or growth.ledger is not ledger:
            raise TypeError('A06 AssetLedger and matching GrowthService required')
        self.ledger, self.growth, self.service = ledger, growth, ledger.service
        if (not isinstance(self.service, RealmService) or self.service.realm.environment != 'local-test' or
                not self.service.cfg.allow_test_auth):
            raise ValueError('Gacha is local-test only; production is disabled')
        if not isinstance(release_binding, dict) or set(release_binding) != {'rewardSha256','jointManifestSha256'}:
            raise ValueError('Explicit reward and joint manifest binding required')
        self.reward_sha = release_binding['rewardSha256']
        self.joint_sha = release_binding['jointManifestSha256']
        if not isinstance(self.reward_sha,str) or not HEX.fullmatch(self.reward_sha) or not isinstance(self.joint_sha,str) or not HEX.fullmatch(self.joint_sha):
            raise ValueError('Invalid release binding')
        self.policy = GachaPolicy.load_test_only()
        if self.policy.currency_item_id not in ledger.catalog.stacks:
            raise ValueError('Gacha ticket must be registered in the trusted A06 catalog')
        if ledger.catalog.stacks[self.policy.currency_item_id] != 'item':
            raise ValueError('Gacha test ticket must be an item stack')
        if {e.hero_template_id for e in self.policy.entries} != set(growth.hero_defs):
            raise ValueError('Gacha pool must cover the current approved hero growth templates')
        if not set(growth.hero_defs) <= ledger.catalog.heroes:
            raise ValueError('Gacha unlock heroes are not registered in the trusted A06 catalog')
        if ledger.catalog.version.startswith('a07-joint-'):
            if getattr(self.service.fortress_repo,'asset_catalog',None) != ledger.catalog:
                raise ValueError('Gacha catalog must match the joint fortress ledger')
        self.randbelow = randbelow or secrets.randbelow
        self._binding = (self.service.realm.id, self.reward_sha, self.joint_sha,
                         self.policy.policy_id, self.policy.sha256, self.ledger.catalog.version, 0)

    def install(self):
        """Explicit additive schema install; never grants tickets, shards or heroes."""
        self.growth.install()
        with self.service.txn() as db:
            self.ledger._guard_db(db)
            names = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            present = names & TABLES
            if present:
                if present != TABLES:
                    raise ValueError('Incomplete gacha schema; explicit repair required')
                expected = {s.split()[2]:s for s in DDL}
                for name, ddl in expected.items():
                    row = db.execute('SELECT sql FROM sqlite_master WHERE name=?',(name,)).fetchone()
                    if not row or ' '.join(row[0].split()) != ' '.join(ddl.split()):
                        raise ValueError('Gacha schema mismatch: '+name)
                row = db.execute('SELECT realm_id,reward_sha256,joint_manifest_sha256,policy_id,policy_sha256,catalog_version,production_enabled FROM rh_gacha_binding WHERE singleton=1').fetchone()
                if not row or tuple(row) != self._binding:
                    raise ValueError('Gacha release binding mismatch')
                return
            for ddl in DDL:
                db.execute(ddl)
            db.execute('INSERT INTO rh_gacha_binding VALUES(1,?,?,?,?,?,?,?)', self._binding)

    def _guard(self, db, player_id, *, write=False):
        self.ledger._guard_db(db)
        names = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        if not TABLES <= names:
            raise ValueError('Gacha schema not installed')
        self.growth._guard(db, player_id, write=write)
        row = db.execute('SELECT realm_id,reward_sha256,joint_manifest_sha256,policy_id,policy_sha256,catalog_version,production_enabled FROM rh_gacha_binding WHERE singleton=1').fetchone()
        if not row or tuple(row) != self._binding:
            raise ValueError('Gacha binding mismatch')

    def _catalog_data(self):
        entries=[]
        for e in self.policy.entries:
            hero=self.growth.hero_defs[e.hero_template_id]
            entries.append({'heroTemplateId':e.hero_template_id,'name':hero['name'],
                            'professionId':hero['professionId'],'weight':e.weight,
                            'rateBasisPoints':e.weight})
        return {'poolId':self.policy.pool_id,'name':self.policy.pool_name,
                'drawCounts':list(self.policy.draw_counts),
                'currencyItemId':self.policy.currency_item_id,'costPerDraw':self.policy.cost_per_draw,
                'fragmentsPerDraw':self.policy.fragments_per_draw,
                'unlockFragments':self.policy.unlock_fragments,'pity':None,
                'directHeroDrop':False,'entries':entries,
                'policyId':self.policy.policy_id,'policySha256':self.policy.sha256,
                'approvalStatus':'test_only_unapproved','previewOnly':True,'productionEnabled':False}

    def catalog(self, account_id):
        with self.ledger._read() as db:
            player_id,_=self.ledger._player(db,account_id)
            self._guard(db,player_id)
            return {'realmId':self.service.realm.id,'pool':self._catalog_data(),
                    'stateRevision':str(self.ledger._player(db,account_id)[1])}

    def snapshot(self, account_id):
        with self.ledger._read() as db:
            player_id,rev=self.ledger._player(db,account_id)
            self._guard(db,player_id)
            pool=self._catalog_data()
            ticket=db.execute('SELECT quantity FROM player_item WHERE player_id=? AND item_id=?',(player_id,self.policy.currency_item_id)).fetchone()
            ticket_quantity=number(ticket[0],0) if ticket else 0
            fragments={r['hero_template_id']:number(r['quantity'],0) for r in db.execute(
                'SELECT hero_template_id,quantity FROM rh_hero_fragment_balance WHERE player_id=?',(player_id,))}
            owned={r['hero_template_id'] for r in db.execute(
                'SELECT hero_template_id FROM player_hero WHERE player_id=?',(player_id,))}
            hero_rows=[]
            for entry in self.policy.entries:
                hero=self.growth.hero_defs[entry.hero_template_id]
                hero_rows.append({'heroTemplateId':entry.hero_template_id,'name':hero['name'],
                    'professionId':hero['professionId'],'fragments':fragments.get(entry.hero_template_id,0),
                    'unlockFragments':self.policy.unlock_fragments,'owned':entry.hero_template_id in owned})
            history=[dict(r) for r in db.execute('''SELECT draw_id AS drawId,request_id AS requestId,draw_index AS drawIndex,
                pool_id AS poolId,hero_template_id AS heroTemplateId,roll_value AS rollValue,
                fragment_delta AS fragmentDelta,fragment_balance AS fragmentBalance,result_kind AS resultKind,
                hero_instance_id AS heroInstanceId,created_at AS createdAt FROM rh_gacha_history
                WHERE player_id=? ORDER BY created_at DESC,request_id DESC,draw_index DESC LIMIT 50''',(player_id,))]
            return {'realmId':self.service.realm.id,'stateRevision':str(rev),'previewOnly':True,'productionEnabled':False,
                    'pool':pool,'currency':{'itemId':self.policy.currency_item_id,'quantity':ticket_quantity},
                    'heroes':hero_rows,'history':history}

    def receipt(self, account_id, request_id):
        request_uuid(request_id)
        with self.ledger._read() as db:
            player_id,_=self.ledger._player(db,account_id)
            self._guard(db,player_id)
            row=db.execute('SELECT result_json FROM rh_gacha_receipt WHERE player_id=? AND request_id=?',(player_id,request_id)).fetchone()
            if not row: fail('GACHA_RECEIPT_NOT_FOUND',404)
            return json.loads(row[0])

    def draw(self, account_id, *, request_id, expected_revision, pool_id, count):
        request_uuid(request_id)
        rev=revision(expected_revision)
        if pool_id != self.policy.pool_id:
            fail('GACHA_POOL_UNKNOWN',404)
        if type(count) is not int or count not in self.policy.draw_counts:
            fail('GACHA_DRAW_COUNT_INVALID')
        payload={'requestId':request_id,'expectedRevision':expected_revision,'poolId':pool_id,'count':count,
                 'policyId':self.policy.policy_id,'policySha256':self.policy.sha256}
        payload_hash=hashlib.sha256(canonical(payload).encode('ascii')).hexdigest()
        with self.service.txn() as db:
            player_id,current=self.ledger._player(db,account_id)
            self._guard(db,player_id)
            old=db.execute('SELECT payload_hash,result_json FROM rh_gacha_receipt WHERE player_id=? AND request_id=?',(player_id,request_id)).fetchone()
            if old:
                if old['payload_hash'] != payload_hash:
                    fail('GACHA_IDEMPOTENCY_CONFLICT',409)
                return json.loads(old['result_json'])
            if current != rev:
                fail('CONFLICT_VERSION',409)
            self.growth._guard(db,player_id,write=True)
            ticket=db.execute('SELECT quantity FROM player_item WHERE player_id=? AND item_id=?',(player_id,self.policy.currency_item_id)).fetchone()
            ticket_balance=number(ticket[0],0) if ticket else 0
            total_cost=self.policy.cost_per_draw*count
            if ticket_balance < total_cost:
                fail('GACHA_INSUFFICIENT_TICKETS',409)
            balances={r['hero_template_id']:r['quantity'] for r in db.execute(
                'SELECT hero_template_id,quantity FROM rh_hero_fragment_balance WHERE player_id=?',(player_id,))}
            owned={r['hero_template_id'] for r in db.execute(
                'SELECT hero_template_id FROM player_hero WHERE player_id=?',(player_id,))}
            rolls=[];hero_grants=[]
            for index in range(count):
                roll=self.randbelow(self.policy.total_weight)
                if type(roll) is not int or not 0 <= roll < self.policy.total_weight:
                    raise ValueError('CSPRNG returned out-of-range value')
                cursor=0;selected=None
                for entry in self.policy.entries:
                    cursor += entry.weight
                    if roll < cursor:
                        selected=entry;break
                if selected is None:
                    raise RuntimeError('Gacha weighted selection failed')
                hero_id=selected.hero_template_id
                before=number(balances.get(hero_id,0),0)
                after=number(before+self.policy.fragments_per_draw,0)
                unlocked=False
                if hero_id not in owned and after >= self.policy.unlock_fragments:
                    after -= self.policy.unlock_fragments
                    unlocked=True
                    owned.add(hero_id)
                    hero_grants.append(hero_id)
                balances[hero_id]=after
                rolls.append({'drawIndex':index,'heroTemplateId':hero_id,'rollValue':roll,
                    'fragmentDelta':self.policy.fragments_per_draw,'fragmentBalance':after,
                    'resultKind':'hero_unlocked' if unlocked else 'hero_fragment',
                    'heroUnlocked':unlocked,'heroInstanceId':None})
            lines=[{'kind':'stack','templateId':self.policy.currency_item_id,'delta':-total_cost}]
            lines.extend({'kind':'heroGrant','templateId':hero_id} for hero_id in hero_grants)
            asset=self.ledger.apply_in_txn(db,account_id,operation='gacha.draw',request_id=request_id,
                source='gacha.draw',source_ref=request_id,reason='gacha.test.standard',
                content_version=self.ledger.catalog.version,expected_revision=expected_revision,lines=lines)
            instance_by_template={c['templateId']:c['instanceId'] for c in asset['changes'] if c['kind']=='heroGrant'}
            now=self.service.now()
            for roll in rolls:
                if roll['heroUnlocked']:
                    roll['heroInstanceId']=instance_by_template[roll['heroTemplateId']]
                    db.execute('INSERT INTO player_hero_global(hero_instance_id,player_id,star,experience,updated_at) VALUES(?,?,1,0,?)',
                               (roll['heroInstanceId'],player_id,now))
            for hero_id,quantity in balances.items():
                if quantity:
                    db.execute('INSERT INTO rh_hero_fragment_balance(player_id,hero_template_id,quantity,updated_at) VALUES(?,?,?,?) '
                        'ON CONFLICT(player_id,hero_template_id) DO UPDATE SET quantity=excluded.quantity,updated_at=excluded.updated_at',
                        (player_id,hero_id,quantity,now))
                else:
                    db.execute('DELETE FROM rh_hero_fragment_balance WHERE player_id=? AND hero_template_id=?',(player_id,hero_id))
            result={'previewOnly':True,'productionEnabled':False,'realmId':self.service.realm.id,
                'policyId':self.policy.policy_id,'policySha256':self.policy.sha256,'requestId':request_id,
                'poolId':pool_id,'count':count,'currencyCost':total_cost,
                'currencyAfter':ticket_balance-total_cost,'revisionBefore':str(current),
                'stateRevision':asset['stateRevision'],'assetTransactionId':asset['transactionId'],
                'draws':rolls,'createdAt':now}
            db.execute('INSERT INTO rh_gacha_receipt VALUES(?,?,?,?,?,?,?)',
                (player_id,request_id,pool_id,payload_hash,asset['transactionId'],canonical(result),now))
            for roll in rolls:
                db.execute('INSERT INTO rh_gacha_history VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
                    (str(uuid.uuid4()),player_id,request_id,roll['drawIndex'],pool_id,roll['heroTemplateId'],
                     roll['rollValue'],roll['fragmentDelta'],roll['fragmentBalance'],roll['resultKind'],
                     roll['heroInstanceId'],now))
            return result


__all__=['GachaService','GachaPolicy','GachaEntry','TEST_TICKET_ID','TEST_POLICY_SHA256','POLICY_FILE']

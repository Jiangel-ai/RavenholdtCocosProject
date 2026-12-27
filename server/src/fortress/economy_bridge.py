"""A07-01 dedicated local-test fortress + A06 integration. No client grant route."""
from __future__ import annotations
import copy
import hashlib
import json
from server.src.online.fortress_repo import FortressRepository, rules
from server.src.online.realm_boundary import RealmService
from server.src.online.service import ServiceError
from server.src.economy.policy import local_test_catalog
from server.src.assets.ledger import AssetLedger, MAX, number
from server.src.online.http_server import CONTENT, HOTSPOTS

RELEASE='a07-fortress-economy-v1-local-test'
BINDING='rh_fortress_economy_binding'
LINK='rh_fortress_asset_link'
LINK_DDL=f"""CREATE TABLE {LINK}(transaction_id TEXT NOT NULL,line_no INTEGER NOT NULL,
    resource_ledger_id INTEGER NOT NULL UNIQUE REFERENCES resource_ledger(id),
    PRIMARY KEY(transaction_id,line_no),
    FOREIGN KEY(transaction_id,line_no) REFERENCES rh_asset_line(transaction_id,line_no) DEFERRABLE INITIALLY DEFERRED)"""
RESOURCE_IDS=frozenset(('wood','stone','material','soul','gold'))
OTHER_MODES={'battle_session','rh_story_candidate_binding','rh_story_reward_release_binding','rh_a05_preview_binding'}

def preflight_database(service):
    """Before additive schema setup, reject incompatible populated test databases."""
    with service.read_db() as db:
        names={r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        if names & (OTHER_MODES|{'rh_story_fortress_binding'}):
            raise ValueError('A07 cannot share existing battle database')
        if BINDING not in names and ('rh_asset_receipt' in names or
                ('account' in names and db.execute('SELECT 1 FROM account LIMIT 1').fetchone())):
            raise ValueError('A07 requires fresh dedicated database')

class FortressEconomyRepository(FortressRepository):
    """Reuse original authority/normalized persistence; resource balance has one owner."""
    def __init__(self, service):
        if (not isinstance(service,RealmService) or service.realm.environment!='local-test'
                or not service.cfg.allow_test_auth or service.cfg.content_release!=RELEASE):
            raise ValueError('Dedicated A07 test service required')
        if any(getattr(service,k,None) is not None for k in ('fortress_repo','battle_repo','dev112_repo','dev113_repo','dev113_training_repo')):
            raise ValueError('Existing writer not allowed in A07 mode')
        content=rules.load_and_validate(str(CONTENT),str(HOTSPOTS))
        catalog=local_test_catalog(environment='local-test')
        super().__init__(service,content,hotspots=json.loads(HOTSPOTS.read_text(encoding='utf-8')))
        if {r['id'] for r in content['resources']}!=RESOURCE_IDS or RESOURCE_IDS & set(catalog.stacks):
            raise ValueError('A07 resource catalog mismatch')
        self.asset_catalog=catalog
        self.binding=(service.realm.id,RELEASE,hashlib.sha256(CONTENT.read_bytes()).hexdigest(),
                      hashlib.sha256(HOTSPOTS.read_bytes()).hexdigest(),catalog.version)
        with service.txn() as db:
            self.schema_ready(db)
            names={r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            if names & (OTHER_MODES|{'rh_story_fortress_binding'}): raise ValueError('A07 cannot share existing battle database')
            if BINDING not in names:
                if db.execute('SELECT 1 FROM account LIMIT 1').fetchone() or 'rh_asset_receipt' in names:
                    raise ValueError('A07 requires fresh dedicated database')
                db.execute(f'CREATE TABLE {BINDING}(singleton INTEGER PRIMARY KEY CHECK(singleton=1),realm_id TEXT NOT NULL,release_id TEXT NOT NULL,content_sha TEXT NOT NULL,hotspots_sha TEXT NOT NULL,catalog_version TEXT NOT NULL)')
                db.execute(f'INSERT INTO {BINDING} VALUES(1,?,?,?,?,?)',self.binding)
                db.execute(LINK_DDL)
            self.check_binding(db)
        service.fortress_repo=self
        try:
            self.ledger=AssetLedger(service,catalog);self.ledger.install()
        except BaseException:
            service.fortress_repo=None;raise

    def check_binding(self,db):
        rows=db.execute(f'SELECT realm_id,release_id,content_sha,hotspots_sha,catalog_version FROM {BINDING}').fetchall()
        if len(rows)!=1 or tuple(rows[0])!=self.binding: raise ValueError('A07 database binding mismatch')
        link=db.execute('SELECT sql FROM sqlite_master WHERE name=?',(LINK,)).fetchone()
        if not link or ' '.join(link[0].split())!=' '.join(LINK_DDL.split()): raise ValueError('A07 link schema mismatch')
        self._check_mode_schema(db)
        if db.execute('SELECT 1 FROM player_item WHERE item_id IN (?,?,?,?,?) LIMIT 1',tuple(sorted(RESOURCE_IDS))).fetchone():
            raise ValueError('Duplicate fortress resource in inventory; reconciliation required')

    def _check_mode_schema(self,db):
        if any(db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?",(name,)).fetchone() for name in OTHER_MODES|{'rh_story_fortress_binding'}):
            raise ValueError('A07 database contains other mode schema')

    def _player(self,db,account_id):
        self.service._require_account(db,account_id)
        self.check_binding(db)
        if not db.execute("SELECT 1 FROM account_identity WHERE account_id=? AND provider='dev'",(account_id,)).fetchone():
            raise ServiceError('NOT_FOUND',404)
        row=super()._player(db,account_id)
        if db.execute('SELECT content_release_id FROM player_state_head WHERE player_id=?',(row['player_id'],)).fetchone()[0]!=self.binding[1]:
            raise ServiceError('CONTENT_VERSION_MISMATCH',409)
        return row

    def catalog(self,account_id):
        with self.service.read_db() as db:
            self._player(db,account_id)
        return super().catalog(account_id)

    def _load(self,db,player_id):
        self.check_binding(db)
        snap=super()._load(db,player_id)
        if db.execute('SELECT content_version FROM fortress WHERE player_id=?',(player_id,)).fetchone()[0]!=self.content['version']:
            raise ServiceError('CONTENT_VERSION_MISMATCH',409)
        self._validate_balances(snap)
        return snap

    @staticmethod
    def _validate_balances(snap):
        for name in ('resources','storageCap'):
            if set(snap[name])!=RESOURCE_IDS: raise ValueError('A07 resource set mismatch')
            for value in snap[name].values(): number(value)

    def _clock_guard(self,db,p,now):
        f=db.execute('SELECT updated_at,last_settled_at,version,content_version FROM fortress WHERE player_id=?',(p,)).fetchone()
        if f and (now<max(f['updated_at'],f['last_settled_at']) or f['version']>=MAX):
            raise ServiceError('CONFLICT_VERSION',409)
        if f and f['content_version']!=self.content['version']:
            raise ServiceError('CONTENT_VERSION_MISMATCH',409)
        return f

    def _persist(self,db,player_id,before,after,now,*,source,ref):
        self._validate_balances(after)
        self._clock_guard(db,player_id,now)
        number(after['fortress']['version']);number(after['fortress']['lastSettledAt'])
        if db.execute('SELECT revision FROM player_state_head WHERE player_id=?',(player_id,)).fetchone()[0]>=MAX:
            raise ServiceError('ASSET_REVISION_OVERFLOW',409)
        return super()._persist(db,player_id,before,after,now,source=source,ref=ref)

    def snapshot(self,account_id):
        # Keep head and resource rows on one SQLite read snapshot.
        with self.service.read_db() as db:
            db.execute('BEGIN')
            try:
                row=self._require_unlocked(db,account_id)
                snap=self._load(db,row['player_id'])
                return {'snapshot':rules.advance_queue(snap,self.service.now()),'settleDelta':{},
                        'contentVersion':self.content['version'],'stateRevision':str(row['revision'])}
            finally: db.rollback()

    def player_state(self,account_id):
        with self.service.read_db() as db:
            db.execute('BEGIN')
            try:
                row=self._player(db,account_id)
                return self.service._get_state(db,row['player_id'])
            finally: db.rollback()

    def _validate(self,path,body):
        from uuid import UUID
        rid,cmd=super()._validate(path,body)
        if rid!=str(UUID(rid)): raise ServiceError('INVALID_REQUEST',400)
        return rid,cmd

    def provision_fixture(self,account_id,snapshot):
        """Explicit trusted test fixture only, no HTTP or automatic player grant."""
        now=self.service.now()
        with self.service.txn() as db:
            row=self._player(db,account_id);p=row['player_id']
            if row['fortress_unlocked'] or db.execute('SELECT 1 FROM fortress WHERE player_id=?',(p,)).fetchone():
                raise ServiceError('FORTRESS_ALREADY_INITIALIZED',409)
            snap=copy.deepcopy(snapshot);self._ensure_integrity(snap)
            if snap['buildQueue'] or snap['tech']['done'] or snap['tech']['researching']:
                raise ValueError('A07 initial fixture must be fresh, no history')
            # Operator fixture clocks always anchor to the authoritative transaction time.
            snap['fortress']['lastSettledAt']=now;snap['stamina']['lastRegenAt']=now
            db.execute('UPDATE player_progress SET fortress_unlocked=1,updated_at=? WHERE player_id=?',(now,p))
            self._persist(db,p,None,snap,now,source='a07_fixture',ref='initial_fortress')
            db.execute('UPDATE player_state_head SET revision=revision+1,updated_at=? WHERE player_id=?',(now,p))
            return {'stateRevision':str(row['revision']+1),'snapshot':snap}

    def change_resource_in_txn(self,db,account_id,p,now,tx,line_no,line):
        """Only called by A06 trusted internal asset transaction; no client amounts."""
        if not db.in_transaction or self._require_unlocked(db,account_id)['player_id']!=p:
            raise ValueError('A07 requires owned fortress in current transaction')
        if not self._clock_guard(db,p,now): raise ServiceError('FORTRESS_NOT_INITIALIZED',503)
        rid=line['templateId'];delta=line['delta']
        if rid not in RESOURCE_IDS: raise ServiceError('ASSET_TEMPLATE_NOT_ALLOWED',400)
        row=db.execute('SELECT amount FROM fortress_resource WHERE player_id=? AND resource_id=?',(p,rid)).fetchone()
        if row is None: raise ValueError('Missing fortress balance')
        before=number(row[0]);after=before+delta
        if after<0: raise ServiceError('ASSET_INSUFFICIENT',409)
        if after>MAX: raise ServiceError('ASSET_OVERFLOW',409)
        db.execute('UPDATE fortress_resource SET amount=?,updated_at=? WHERE player_id=? AND resource_id=?',(after,now,p,rid))
        entry=db.execute('INSERT INTO resource_ledger(player_id,resource_id,delta,balance_after,source,ref_id,created_at) VALUES(?,?,?,?,?,?,?)',
                   (p,rid,delta,after,'asset_transaction',tx,now))
        db.execute(f'INSERT INTO {LINK} VALUES(?,?,?)',(tx,line_no,entry.lastrowid))
        return {'kind':'fortressResource','templateId':rid,'delta':delta,'before':before,'after':after}

    def finish_resource_batch(self,db,p,now):
        # One fortress version bump per mixed transaction; production cursor unchanged.
        self._clock_guard(db,p,now)
        db.execute('UPDATE fortress SET version=version+1,updated_at=? WHERE player_id=?',(now,p))

    def reconcile(self,account_id):
        """Trusted read-only per-player audit. Does not silently repair discrepancies."""
        with self.service.read_db() as db:
            db.execute('BEGIN')
            try:
                row=self._require_unlocked(db,account_id);p=row['player_id']
                snap=self._load(db,p); balances=dict.fromkeys(RESOURCE_IDS,0); counts=dict.fromkeys(RESOURCE_IDS,0)
                entries=db.execute('SELECT * FROM resource_ledger WHERE player_id=? ORDER BY id',(p,)).fetchall()
                for r in entries:
                    rid=r['resource_id']
                    if rid not in balances: raise ValueError('Unknown resource ledger entry')
                    balances[rid]+=r['delta'];counts[rid]+=1
                    if balances[rid]<0 or balances[rid]!=r['balance_after']: raise ValueError('Resource ledger continuity mismatch')
                    if r['source']=='asset_transaction':
                        linked=db.execute(f'''SELECT a.kind,a.template_id,a.delta,a.before_quantity,a.after_quantity,b.player_id,b.transaction_id
                            FROM {LINK} l JOIN rh_asset_line a ON a.transaction_id=l.transaction_id AND a.line_no=l.line_no
                            JOIN rh_asset_receipt b ON b.transaction_id=a.transaction_id WHERE l.resource_ledger_id=?''',(r['id'],)).fetchone()
                        if not linked or tuple(linked)!=('fortressResource',rid,r['delta'],r['balance_after']-r['delta'],r['balance_after'],p,r['ref_id']):
                            raise ValueError('A07 asset/resource receipt mismatch')
                if balances!=snap['resources']: raise ValueError('Resource balance differs from ledger')
                missing=db.execute(f'''SELECT 1 FROM rh_asset_line a JOIN rh_asset_receipt b ON b.transaction_id=a.transaction_id
                    LEFT JOIN {LINK} l ON l.transaction_id=a.transaction_id AND l.line_no=a.line_no
                    LEFT JOIN resource_ledger r ON r.id=l.resource_ledger_id
                    WHERE b.player_id=? AND a.kind='fortressResource' AND (r.id IS NULL OR r.player_id<>? OR r.source<>'asset_transaction') LIMIT 1''',(p,p)).fetchone()
                if missing: raise ValueError('Missing resource ledger link')
                return {'stateRevision':str(row['revision']),'resources':[{'resourceId':r,'balance':balances[r],'ledgerEntries':counts[r]} for r in sorted(balances)]}
            finally: db.rollback()


def level_one_fixture(repo, *, fund_first_upgrade=False):
    """Synthetic operator fixture; never used for normal player bootstrap."""
    from server.src.fortress.default_snapshot import create_default_offline_snapshot, round5
    c=repo.content;snap=create_default_offline_snapshot(c,repo.service.now())
    snap['fortress'].update(level=1,version=1)
    snap['buildings']=[{'buildingId':b['id'],'level':1} for b in c['buildings']
        if (b.get('unlockRequires') or {}).get('fortressLevel',0)<=1]
    snap['storageCap']={r['id']:round5(r['capBase']) for r in c['resources']}
    snap['resources']=dict.fromkeys(sorted(RESOURCE_IDS),0)
    if fund_first_upgrade:
        hall=next(b for b in c['buildings'] if b['id']=='HL01')
        snap['resources'].update(hall['levels'][1]['cost'])
    return snap


def main(argv=None):
    import argparse
    import re
    from pathlib import Path
    from server.src.online.realm_boundary import Realm,config_from_env
    from server.src.online.account_service import AccountService
    from server.src.online.providers import DisabledSMS
    from server.src.online.http_server import DDL_BASE,DDL_P1A,DDL_P1B,DDL_P1B2
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('action',choices=('seed','audit'))
    ap.add_argument('--region',required=True,choices=('cn','global'))
    ap.add_argument('--db',required=True)
    ap.add_argument('--subject',required=True,help='Explicit dev test identity')
    ap.add_argument('--confirm-test-fixture',action='store_true')
    ap.add_argument('--fund-first-upgrade',action='store_true',help='Synthetic initial stock equal to existing HL01 Lv2 cost')
    args=ap.parse_args(argv)
    if not re.fullmatch(r'[A-Za-z0-9._-]{3,60}',args.subject):ap.error('Invalid dev subject')
    if args.action=='seed' and not args.confirm_test_fixture:ap.error('Explicit fixture confirmation required')
    if args.action=='audit' and (args.fund_first_upgrade or args.confirm_test_fixture or not Path(args.db).is_file()):ap.error('Audit requires an existing dedicated test DB')
    try:
        realm=Realm(args.region);cfg=config_from_env(realm,args.db,test_auth=True);cfg.content_release=RELEASE
        service=AccountService(realm,cfg,DisabledSMS())
        if args.action=='audit':
            with service.read_db() as db:
                names={r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
                if not {BINDING,LINK,'rh_asset_receipt','rh_asset_line','rh_owned_equipment'}.issubset(names):
                    raise ValueError('Audit requires complete existing A07 binding')
        else:
            preflight_database(service)
            service.setup(DDL_BASE,DDL_P1A,DDL_P1B,DDL_P1B2)
        repo=FortressEconomyRepository(service)
        if args.action=='seed':
            account=service.verify_access(service.dev_login('dev',args.subject)['accessToken']);service.bootstrap(account)
            repo.provision_fixture(account,level_one_fixture(repo,fund_first_upgrade=args.fund_first_upgrade))
        else:
            with service.read_db() as db:
                row=db.execute("SELECT account_id FROM account_identity WHERE provider='dev' AND provider_subject=?",(args.subject,)).fetchone()
                if not row: raise ValueError('Unknown test identity')
                account=row[0]
        print(json.dumps(repo.reconcile(account),ensure_ascii=False,sort_keys=True))
    except (ValueError,ServiceError,OSError) as exc:ap.error(str(exc))
    return 0

if __name__=='__main__':
    from server.src.fortress.economy_bridge import main as canonical_main
    raise SystemExit(canonical_main())

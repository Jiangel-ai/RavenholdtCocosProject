"""A01-03 offline rehearsal for the realm-bound SQLite reference, not a live DB adapter.

No command overwrites a database or activates a deployment. Backups are sensitive,
not encrypted by this module; use a private encrypted filesystem. HMAC protects
integrity, not confidentiality or against an operator with access to the keys.
"""
from __future__ import annotations
import argparse
import base64
from contextlib import closing, contextmanager
import hashlib
import hmac
import json
import os
from pathlib import Path
import sqlite3
import time

from server.src.online.realm_boundary import Realm, config_from_env, verify_managed_scope
from server.src.online.account_service import SCHEMA as ACCOUNT_SCHEMA
from server.src.assets.ledger import SCHEMA as ASSET_SCHEMA

FORMAT = 'rh-realm-snapshot-v1'
ACCOUNT_VERSION = 'a01-02-account-v1'
MIGRATION_DDL = 'CREATE TABLE rh_schema_migration (version TEXT PRIMARY KEY, ddl_sha256 TEXT NOT NULL, applied_at INTEGER NOT NULL)'
MAX_MANIFEST = 8 * 1024 * 1024
REQUIRED = {'rh_realm_binding', 'account', 'account_identity', 'player_profile',
            'player_state_head', 'player_progress', 'player_story_clear', 'player_hero',
            'player_item', 'account_phone', 'auth_session', 'trusted_device',
            'sms_challenge', 'sms_send_audit', 'security_event', 'security_sms_outbox',
            'fortress', 'building_instance', 'build_queue', 'fortress_resource',
            'resource_ledger', 'tech_node_state', 'production_settle_log',
            'battle_settle_log', 'idempotency_log', 'player_entitlement'}


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':'), ensure_ascii=True, allow_nan=False).encode('ascii')


def sha(path):
    with path.open('rb') as stream:
        digest = hashlib.sha256()
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(chunk)
        return digest.hexdigest()


def quote(name):
    return '"' + name.replace('"', '""') + '"'


def value(v):
    # Preserve types and exact bytes, including 64-bit integers and binary ciphertext.
    if v is None: return ['null']
    if isinstance(v, bytes): return ['blob', base64.b64encode(v).decode('ascii')]
    if type(v) is int: return ['int', str(v)]
    if type(v) is float: return ['real', v.hex()]
    if type(v) is str: return ['text', v]
    raise ValueError('Unsupported SQLite value')


def file_path(path):
    p = Path(path)
    if not p.is_absolute() or p.is_symlink() or not p.is_file():
        raise ValueError('Existing absolute regular file required')
    if p.resolve() != p: raise ValueError('Symlink or noncanonical path forbidden')
    return p


def private_dir(path):
    p = Path(path)
    if not p.is_absolute() or p.resolve() != p or not p.is_dir():
        raise ValueError('Existing absolute private directory required')
    if os.name == 'posix' and p.stat().st_mode & 0o077:
        raise ValueError('Private directory permissions required (0700)')
    return p


def new_dir(path):
    p = Path(path)
    if not p.is_absolute() or p.resolve() != p:
        raise ValueError('Absolute canonical output path required')
    private_dir(p.parent)
    p.mkdir(mode=0o700, exist_ok=False)
    return p


def write_new(path, data):
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, 'wb') as stream:
        stream.write(data); stream.flush(); os.fsync(stream.fileno())


@contextmanager
def read_db(path):
    p = file_path(path)
    with closing(sqlite3.connect(p.as_uri()+'?mode=ro', uri=True, isolation_level=None, timeout=10)) as db:
        db.execute('PRAGMA query_only=ON')
        db.execute('PRAGMA trusted_schema=OFF')
        db.execute('PRAGMA foreign_keys=ON')
        yield db


def verify_binding(db, realm, cfg):
    if getattr(cfg, 'realm_id', None) != realm.id: raise ValueError('Configuration realm mismatch')
    verify_managed_scope(db, cfg)
    try:
        rows = db.execute('SELECT realm_id,shard_id,auth_check,phone_check,test_auth,enc_check FROM rh_realm_binding').fetchall()
        expected = (realm.id, realm.shard_id,
                    hmac.new(cfg.pepper, ('realm-binding:'+realm.id).encode(), hashlib.sha256).hexdigest(),
                    hmac.new(cfg.phone_key, realm.id.encode(), hashlib.sha256).hexdigest(), int(cfg.allow_test_auth))
        if len(rows) != 1 or tuple(rows[0][:5]) != expected:
            raise ValueError('Wrong binding')
        if cfg.fernet.decrypt(rows[0][5]).decode('ascii') != realm.id: raise ValueError('Wrong encryption key')
    except Exception as exc:
        raise ValueError('Database realm or keys invalid; no automatic rebinding') from exc


def schema(db):
    return [list(r) for r in db.execute("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY type,name")]


def expected_objects(ddls):
    with closing(sqlite3.connect(':memory:')) as db:
        for ddl in ddls: db.execute(ddl)
        return {r[1]:r for r in schema(db)}


def account_objects():
    return expected_objects(ACCOUNT_SCHEMA)


def schema_guard(db):
    objects = schema(db)
    by_name = {r[1]:r for r in objects}
    tables = {r[1] for r in objects if r[0]=='table'}
    if not REQUIRED <= tables: raise ValueError('Incomplete baseline schema')
    expected = account_objects()
    present = set(expected) & set(by_name)
    if present and (present != set(expected) or any(by_name[n]!=expected[n] for n in present)):
        raise ValueError('Partial or divergent A01-02 schema; manual review required')
    assets = expected_objects(ASSET_SCHEMA)
    asset_present = set(assets) & set(by_name)
    if asset_present and (asset_present != set(assets) or any(by_name[n]!=assets[n] for n in asset_present)):
        raise ValueError('Incomplete or divergent asset schema')
    if 'rh_schema_migration' in tables:
        if by_name['rh_schema_migration'] != expected_objects((MIGRATION_DDL,))['rh_schema_migration']:
            raise ValueError('Unexpected migration table schema')
        actual = db.execute('SELECT version,ddl_sha256 FROM rh_schema_migration ORDER BY version').fetchall()
        if actual != [(ACCOUNT_VERSION, account_ddl_sha())] or present != set(expected):
            raise ValueError('Unknown or inconsistent migration history')
    # Unknown ordinary tables are preserved and fingerprinted; virtual tables require bespoke export.
    if any(r[0]=='table' and r[3].lstrip().upper().startswith('CREATE VIRTUAL TABLE') for r in objects):
        raise ValueError('Virtual table needs separate review')
    return objects, tables


def account_ddl_sha():
    return hashlib.sha256(canonical(list(ACCOUNT_SCHEMA))).hexdigest()


def inventory(db, realm, cfg):
    verify_binding(db, realm, cfg)
    if db.execute('PRAGMA integrity_check').fetchall() != [('ok',)]: raise ValueError('SQLite integrity check failed')
    if db.execute('PRAGMA foreign_key_check').fetchone() is not None: raise ValueError('Foreign key check failed')
    objects,tables = schema_guard(db)
    result = {}
    for table in sorted(tables):
        columns = [r[1] for r in db.execute('PRAGMA table_info('+quote(table)+')')]
        if not columns: raise ValueError('Unexpected column layout')
        # Sort fixed-length per-row digests, independent of row/PK/collation order.
        # Offline reference only; memory is O(rows per table), production use external sort.
        rows = sorted(hashlib.sha256(canonical([value(v) for v in row])).digest()
                      for row in db.execute('SELECT '+','.join(map(quote,columns))+' FROM '+quote(table)))
        digest = hashlib.sha256(canonical(columns))
        for row in rows: digest.update(row)
        result[table] = {'columns':columns, 'rows':len(rows), 'sha256':digest.hexdigest()}
    return {'schemaSha256':hashlib.sha256(canonical(objects)).hexdigest(), 'tables':result}


def backup_key(realm, secret):
    if not isinstance(secret,str) or len(secret.encode())<32: raise ValueError('Independent backup secret of at least 32 bytes required')
    # Domain separation; raw secret independence is an operator requirement.
    return hmac.new(secret.encode(), ('RH/A01-03/backup/'+realm.id+'/'+realm.shard_id).encode(), hashlib.sha256).digest()


def signature(payload, key):
    return hmac.new(key, canonical(payload), hashlib.sha256).hexdigest()


def inspect(path, realm, cfg):
    with read_db(path) as db:
        db.execute('BEGIN')
        return inventory(db,realm,cfg)


def backup(source, output, realm, cfg, secret, timeout=60):
    source = file_path(source)
    private_dir(source.parent)
    key = backup_key(realm, secret)
    # Read a coherent committed snapshot, including WAL. Never copy the live main file.
    with read_db(source) as src:
        src.execute('BEGIN')
        expected = inventory(src,realm,cfg)
        out = new_dir(output); target=out/'snapshot.sqlite3'
        write_new(target,b'')
        deadline=time.monotonic()+timeout
        def progress(status, remaining, total):
            if time.monotonic()>deadline: raise TimeoutError('Snapshot timed out')
        with closing(sqlite3.connect(target,isolation_level=None)) as dst:
            src.backup(dst,pages=128,progress=progress,sleep=0.05)
            dst.execute('PRAGMA journal_mode=DELETE')
        if inspect(target,realm,cfg)!=expected: raise ValueError('Snapshot inventory mismatch')
        with target.open('rb') as stream: os.fsync(stream.fileno())
        payload={'format':FORMAT,'realmId':realm.id,'shardId':realm.shard_id,'createdAtMs':int(time.time()*1000),
                 'bytes':target.stat().st_size,'sha256':sha(target),'inventory':expected}
        # Manifest is written last. Incomplete directories are not restorable.
        write_new(out/'manifest.json',canonical({'payload':payload,'hmacSha256':signature(payload,key)}))
    return payload


def verified_manifest(folder, realm, cfg, secret):
    folder=private_dir(folder)
    manifest=file_path(folder/'manifest.json'); snapshot=file_path(folder/'snapshot.sqlite3')
    if manifest.stat().st_size>MAX_MANIFEST: raise ValueError('Manifest too large')
    envelope=json.loads(manifest.read_bytes()); p=envelope['payload']
    if not hmac.compare_digest(envelope['hmacSha256'],signature(p,backup_key(realm,secret))):
        raise ValueError('Manifest authentication failed')
    if (p['format'],p['realmId'],p['shardId'])!=(FORMAT,realm.id,realm.shard_id): raise ValueError('Snapshot scope mismatch')
    if snapshot.stat().st_size!=p['bytes'] or sha(snapshot)!=p['sha256']: raise ValueError('Snapshot byte checksum failed')
    # Do not accept stray WAL/journal overlays on a self-contained snapshot.
    if any((folder/('snapshot.sqlite3'+s)).exists() for s in ('-wal','-shm','-journal')):
        raise ValueError('Unexpected snapshot sidecar')
    if inspect(snapshot,realm,cfg)!=p['inventory']: raise ValueError('Snapshot data mismatch')
    return p


@contextmanager
def transaction(path):
    with closing(sqlite3.connect(path,isolation_level=None,timeout=10)) as db:
        db.execute('PRAGMA foreign_keys=ON'); db.execute('BEGIN IMMEDIATE')
        try:
            yield db
            db.execute('COMMIT')
        except BaseException:
            if db.in_transaction: db.execute('ROLLBACK')
            raise


def migrate_account(db):
    """Add or adopt exact A01-02 DDL, with immutable migration digest. Inside caller txn."""
    if not db.in_transaction: raise ValueError('Migration transaction required')
    _, tables=schema_guard(db)
    if 'rh_schema_migration' in tables: return False
    if 'rh_account_email' not in tables:
        for ddl in ACCOUNT_SCHEMA: db.execute(ddl)
    db.execute(MIGRATION_DDL)
    db.execute('INSERT INTO rh_schema_migration VALUES(?,?,?)',(ACCOUNT_VERSION,account_ddl_sha(),int(time.time()*1000)))
    return True


def invalidate_auth(db, now):
    counts={}
    for table,column in (('auth_session','revoked_at'),('sms_challenge','consumed_at'),('rh_account_challenge','consumed_at')):
        counts[table]=db.execute(f'UPDATE {table} SET {column}=? WHERE {column} IS NULL',(now,)).rowcount
    # Old verification records cannot authorize new sensitive operations.
    counts['rh_verified_session']=db.execute('DELETE FROM rh_verified_session').rowcount
    return counts


def rehearse(folder, output, realm, cfg, secret):
    """Restore to NEW isolated directory, migrate and revoke auth atomically.
    Never replace a running DB. Must reconcile external transactions before activation.
    """
    p=verified_manifest(folder,realm,cfg,secret)
    out=new_dir(output); target=out/'candidate.incomplete.sqlite3'
    fd=os.open(target,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
    with os.fdopen(fd,'wb') as dst, (Path(folder)/'snapshot.sqlite3').open('rb') as src:
        for chunk in iter(lambda:src.read(1024*1024),b''): dst.write(chunk)
        dst.flush(); os.fsync(dst.fileno())
    if sha(target)!=p['sha256'] or inspect(target,realm,cfg)!=p['inventory']:
        raise ValueError('Copy changed during recovery')
    before=p['inventory']; now=int(time.time()*1000)
    with transaction(target) as db:
        verify_binding(db,realm,cfg)
        old_objects={r[1]:r for r in schema(db)}
        applied=migrate_account(db)
        revoked=invalidate_auth(db,now)
        after=inventory(db,realm,cfg)
        new_objects={r[1]:r for r in schema(db)}
        if any(new_objects.get(n)!=r for n,r in old_objects.items()):
            raise ValueError('Unexpected change to existing schema')
        allowed=set(revoked)
        for table,record in before['tables'].items():
            if table not in after['tables'] or (table not in allowed and after['tables'][table]!=record):
                raise ValueError('Unexpected business data change: '+table)
        if set(after['tables'])-set(before['tables'])-set(account_objects())-{'rh_schema_migration'}:
            raise ValueError('Unexpected table created')
    if inspect(target,realm,cfg)!=after: raise ValueError('Post-commit verification failed')
    final=out/'candidate.sqlite3'
    target.rename(final); target=final
    report={'realmId':realm.id,'sourceSha256':p['sha256'],'candidateSha256':sha(target),
            'migrationApplied':applied,'invalidatedAuth':revoked,'before':before,'after':after,
            'productionReady':False,'activationAllowed':False,'reconciliationRequired':True}
    write_new(out/'rehearsal.json',canonical(report))
    return report


def main(argv=None):
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--region',required=True,choices=('cn','global'))
    ap.add_argument('--test-auth',action='store_true',help='Must match original database binding')
    ap.add_argument('--confirm-private-storage',action='store_true',help='Confirm ACLs, encryption at rest and offline maintenance')
    subs=ap.add_subparsers(dest='command',required=True)
    i=subs.add_parser('inspect'); i.add_argument('--db',required=True)
    b=subs.add_parser('backup'); b.add_argument('--db',required=True); b.add_argument('--out',required=True)
    v=subs.add_parser('verify'); v.add_argument('--backup',required=True)
    r=subs.add_parser('rehearse'); r.add_argument('--backup',required=True); r.add_argument('--out',required=True)
    args=ap.parse_args(argv)
    if not args.confirm_private_storage: ap.error('Explicit private-storage confirmation required')
    try:
        realm=Realm(args.region)
        db_path=args.db if args.command in ('inspect','backup') else str(Path(args.backup)/'snapshot.sqlite3')
        cfg=config_from_env(realm,db_path,test_auth=args.test_auth)
        secret=os.environ.get('RH_'+args.region.upper()+'_BACKUP_SECRET','')
        if args.command=='inspect': result=inspect(args.db,realm,cfg)
        elif args.command=='backup': result=backup(args.db,args.out,realm,cfg,secret)
        elif args.command=='verify': result=verified_manifest(args.backup,realm,cfg,secret)
        else: result=rehearse(args.backup,args.out,realm,cfg,secret)
        print(json.dumps(result,ensure_ascii=False,indent=2))
    except (OSError,ValueError,sqlite3.Error,KeyError,TypeError,TimeoutError) as exc:
        ap.exit(1,'Recovery rejected: '+str(exc)+'\n')
    return 0


if __name__=='__main__': raise SystemExit(main())

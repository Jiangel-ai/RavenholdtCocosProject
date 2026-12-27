"""A01-01: local-test reference boundary; not a production database adapter."""
from __future__ import annotations
import base64
from dataclasses import dataclass
import hashlib
import hmac
import os
from pathlib import Path
import sqlite3

from .service import Config, OnlineService


@dataclass(frozen=True)
class Realm:
    region: str
    environment: str = 'local-test'

    def __post_init__(self):
        if self.region not in ('cn', 'global'):
            raise ValueError('Unknown region')
        if self.environment != 'local-test':
            raise ValueError('Production/staging deployment not implemented; local-test only')

    @property
    def id(self):
        return f'{self.region}.{self.environment}'

    @property
    def shard_id(self):
        return 's01'  # One shard per reference deployment, not a live shard directory.

    def public(self):
        return {'region': self.region, 'environment': self.environment,
                'realmId': self.id, 'shardId': self.shard_id,
                'apiVersion': 1, 'productionReady': False}


def _derive(secret, realm, purpose):
    if not isinstance(secret, str) or len(secret.encode('utf8')) < 32:
        raise ValueError('Each input secret must contain at least 32 bytes')
    return hmac.new(secret.encode('utf8'),
                    f'RH/A01/v1/{realm.id}/{purpose}'.encode('ascii'), hashlib.sha256).digest()


def realm_config(realm, db_path, *, auth_secret, phone_secret, encryption_secret, test_auth=False):
    if len({auth_secret, phone_secret, encryption_secret}) != 3:
        raise ValueError('Use distinct secrets for auth, lookup and encryption')
    if type(test_auth) is not bool:
        raise ValueError('test_auth must be boolean')
    path = Path(db_path).expanduser()
    if not path.is_absolute() or not path.parent.is_dir() or path.is_symlink():
        raise ValueError('Use an explicit absolute database file path in an existing private directory')
    if path.exists() and not path.is_file():
        raise ValueError('Database path is not a regular file')
    cfg = Config(db_path=path.resolve(),
                  pepper=_derive(auth_secret, realm, 'auth').hex(),
                  phone_key=_derive(phone_secret, realm, 'phone-lookup').hex(),
                  encryption_key=base64.urlsafe_b64encode(_derive(encryption_secret, realm, 'phone-encryption')).decode('ascii'),
                  content_release='a01-local-test', allow_test_auth=test_auth)
    cfg.realm_id = realm.id
    return cfg


def config_from_env(realm, db_path, *, test_auth=False):
    prefix = f'RH_{realm.region.upper()}_'
    return realm_config(realm, db_path, test_auth=test_auth,
                        auth_secret=os.environ.get(prefix+'AUTH_SECRET', ''),
                        phone_secret=os.environ.get(prefix+'PHONE_SECRET', ''),
                        encryption_secret=os.environ.get(prefix+'ENCRYPTION_SECRET', ''))


def verify_managed_scope(db, cfg):
    """Managed releases are opt-in and cannot be reopened by the legacy runner."""
    expected = getattr(cfg, 'managed_scope', None)
    present = db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='rh_managed_scope'").fetchone()
    if present:
        rows = db.execute('SELECT scope FROM rh_managed_scope').fetchall()
        if expected is None or len(rows) != 1 or rows[0][0] != expected:
            raise ValueError('Managed database scope mismatch')
    elif expected is not None:
        raise ValueError('Managed database binding missing')


class RealmService(OnlineService):
    def __init__(self, realm, cfg, sms_provider, **kwargs):
        if getattr(cfg, 'realm_id', None) != realm.id:
            raise ValueError('Configuration realm mismatch')
        super().__init__(cfg, sms_provider, **kwargs)
        self.realm = realm
        # Verifier detects accidental key substitution (including encryption key).
        # It is not a secret store, a rotation protocol or a defense against a DBA.
        self._binding = (realm.id, realm.shard_id,
                         self.digest('realm-binding', realm.id),
                         hmac.new(cfg.phone_key, realm.id.encode(), hashlib.sha256).hexdigest(),
                         int(cfg.allow_test_auth))
        self._claim_empty_database()

    def _verify_binding(self, db):
        verify_managed_scope(db, self.cfg)
        try:
            rows = db.execute('SELECT realm_id, shard_id, auth_check, phone_check, test_auth, enc_check FROM rh_realm_binding').fetchall()
            if len(rows) != 1 or tuple(rows[0])[:5] != self._binding:
                raise ValueError('Database realm or key mismatch')
            if self.cfg.fernet.decrypt(rows[0][5]).decode('ascii') != self.realm.id:
                raise ValueError('Database encryption key mismatch')
        except Exception as exc:
            raise ValueError('Invalid realm binding or keys; refusing database') from exc

    def _claim_empty_database(self):
        # Do not label/import legacy databases or cross-realm backups automatically.
        # The scope marker is committed before existing additive local schema setup.
        # New database permissions on POSIX; directory/ACL isolation is an operator duty.
        if not Path(self.cfg.db_path).exists():
            try:
                fd = os.open(self.cfg.db_path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
                os.close(fd)
            except FileExistsError:
                pass
        db = sqlite3.connect(self.cfg.db_path, timeout=20, isolation_level=None)
        try:
            db.execute('BEGIN IMMEDIATE')
            names = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'")}
            if 'rh_realm_binding' in names:
                self._verify_binding(db)
            elif names:
                raise ValueError('Unbound nonempty database; explicit migration required')
            else:
                db.execute('CREATE TABLE rh_realm_binding (singleton INTEGER PRIMARY KEY CHECK(singleton=1), '
                           'realm_id TEXT NOT NULL, shard_id TEXT NOT NULL, auth_check TEXT NOT NULL, '
                           'phone_check TEXT NOT NULL, test_auth INTEGER NOT NULL CHECK(test_auth IN (0,1)), enc_check BLOB NOT NULL)')
                db.execute('INSERT INTO rh_realm_binding VALUES (1,?,?,?,?,?,?)',
                           (*self._binding, self.cfg.fernet.encrypt(self.realm.id.encode('ascii'))))
                if getattr(self.cfg, 'managed_scope', None) is not None:
                    db.execute('CREATE TABLE rh_managed_scope (singleton INTEGER PRIMARY KEY CHECK(singleton=1), scope TEXT NOT NULL)')
                    db.execute('INSERT INTO rh_managed_scope VALUES (1,?)', (self.cfg.managed_scope,))
            db.execute('COMMIT')
        except Exception:
            if db.in_transaction:
                db.execute('ROLLBACK')
            raise
        finally:
            db.close()

    def _check_database_scope(self, conn):
        self._verify_binding(conn)

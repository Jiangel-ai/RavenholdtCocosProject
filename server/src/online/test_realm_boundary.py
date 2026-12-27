"""Run from project root: python -m unittest server.src.online.test_realm_boundary -v."""
import hashlib
from contextlib import closing
import http.client
import json
from pathlib import Path
import sqlite3
import tempfile
import threading
import unittest

from .http_server import DDL_BASE, DDL_P1A, DDL_P1B
from .providers import CaptureSMS
from .realm_boundary import Realm, RealmService, realm_config
from .realm_server import create_server
from .service import OnlineService, ServiceError, SIGNALS, ACCESS_TTL_MS


def signals(label):
    d = {k: hashlib.sha256((label if k == 'installIdHash' else k).encode()).hexdigest() for k in SIGNALS}
    d['fingerprintHash'] = hashlib.sha256(json.dumps(d, sort_keys=True, separators=(',', ':')).encode()).hexdigest()
    return d


class BoundaryTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.now = 1795310000000
        # Deliberately reuse synthetic inputs across realms to test scope separation.
        # Real deployments must provision independent random secrets.
        self.secrets = dict(auth_secret='a'*48, phone_secret='b'*48, encryption_secret='c'*48)
        self.cn = self.build('cn')
        self.gl = self.build('global')

    def build(self, region, file=None, enabled=True, **overrides):
        realm = Realm(region)
        cfg = realm_config(realm, file or self.root/(region+'.db'), test_auth=enabled,
                           **{**self.secrets, **overrides})
        service = RealmService(realm, cfg, CaptureSMS(), clock=lambda: self.now)
        service.setup(DDL_BASE, DDL_P1A, DDL_P1B)
        return service

    def denied(self, code, fn):
        with self.assertRaises(ServiceError) as err:
            fn()
        self.assertEqual(err.exception.code, code)

    def login(self, s):
        token = s.dev_login('dev', 'same-subject')['accessToken']
        return token, s.verify_access(token)

    def phone_session(self, s):
        token, aid = self.login(s)
        phone = '+8613800001234'
        ip = '127.0.0.1'
        s.issue_otp('bind', phone, ip, aid)
        s.bind_phone(aid, phone, s.sms.sent[-1]['code'])
        s.issue_otp('login', phone, ip)
        return s.phone_login(phone, s.sms.sent[-1]['code'], signals('device'), ip)

    def http(self, service):
        server = create_server(service)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        def close():
            server.shutdown(); server.server_close(); thread.join(5)
        self.addCleanup(close)
        return server.server_address[1]

    def call(self, port, method, path, scope=None, token=None, body=None):
        headers = {'Content-Type': 'application/json'}
        if scope is not None: headers['X-RH-Realm'] = scope
        if token: headers['Authorization'] = 'Bearer '+token
        with closing(http.client.HTTPConnection('127.0.0.1', port, timeout=5)) as c:
            c.request(method, path, None if body is None else json.dumps(body), headers)
            r = c.getresponse(); out = json.loads(r.read())
            self.assertEqual(r.getheader('Cache-Control'), 'no-store')
            self.assertIsInstance(out['serverTime'], int)
            return r.status, out

    def test_same_subject_and_ids_independent(self):
        ct, ca = self.login(self.cn); gt, ga = self.login(self.gl)
        self.assertEqual(ca, ga)  # Numeric IDs are realm-local, never global identity.
        self.assertNotEqual(ct, gt)
        self.assertTrue(self.cn.bootstrap(ca)['isNew'])
        self.denied('PLAYER_NOT_BOOTSTRAPPED', lambda: self.gl.player_state(ga))
        self.assertTrue(self.gl.bootstrap(ga)['isNew'])
        self.assertFalse(self.cn.bootstrap(ca)['isNew'])

    def test_cross_token_and_expiry(self):
        ct, ca = self.login(self.cn); gt, ga = self.login(self.gl)
        self.denied('AUTH_REQUIRED', lambda: self.cn.verify_access(gt))
        self.denied('AUTH_REQUIRED', lambda: self.gl.verify_access(ct))
        self.now += ACCESS_TTL_MS
        self.denied('AUTH_REQUIRED', lambda: self.cn.verify_access(ct))

    def test_database_rebind_and_wrong_secrets_denied(self):
        for changed in ('auth_secret', 'phone_secret', 'encryption_secret'):
            with self.subTest(changed=changed), self.assertRaises(ValueError):
                self.build('cn', **{changed: 'z'*48})
        with self.assertRaises(ValueError): self.build('global', self.root/'cn.db')
        with self.assertRaises(ValueError): OnlineService(self.cn.cfg, CaptureSMS()).connect()
        token, aid = self.login(self.cn)
        self.assertEqual(self.build('cn').verify_access(token), aid)

    def test_legacy_nonempty_not_claimed(self):
        p = self.root/'legacy.db'
        with closing(sqlite3.connect(p)) as db, db: db.execute('CREATE TABLE old_player (id INTEGER)')
        with self.assertRaises(ValueError): self.build('cn', p)
        with closing(sqlite3.connect(p)) as db:
            self.assertEqual(db.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall(), [('old_player',)])

    def test_backup_isolation_and_same_realm_restore(self):
        token, aid = self.login(self.cn)
        self.cn.bootstrap(aid)
        backup = self.root/'backup.db'
        with self.cn.read_db() as src, closing(sqlite3.connect(backup)) as dest: src.backup(dest)
        with self.assertRaises(ValueError): self.build('global', backup)
        restored = self.build('cn', backup)
        self.assertEqual(restored.player_state(restored.verify_access(token))['progress']['activeNodeId'], '0-1')
        # Other realm remains unaffected by restore.
        gt, ga = self.login(self.gl)
        self.assertEqual(self.gl.verify_access(gt), ga)

    def test_phone_hashes_and_refresh_isolation(self):
        ct = self.phone_session(self.cn); gt = self.phone_session(self.gl)
        self.assertNotEqual(self.cn.phone_digest('+8613800001234'), self.gl.phone_digest('+8613800001234'))
        self.denied('AUTH_REQUIRED', lambda: self.gl.refresh(ct['refreshToken'], signals('device'), '127.0.0.1'))
        fresh = self.cn.refresh(ct['refreshToken'], signals('device'), '127.0.0.1')
        self.denied('AUTH_REQUIRED', lambda: self.cn.refresh(ct['refreshToken'], signals('device'), '127.0.0.1'))
        self.denied('AUTH_REQUIRED', lambda: self.cn.verify_access(ct['accessToken']))
        aid = self.cn.verify_access(fresh['accessToken'])
        self.cn.revoke_device(aid, ct['deviceId'])
        self.denied('AUTH_REQUIRED', lambda: self.cn.verify_access(fresh['accessToken']))
        self.denied('AUTH_REQUIRED', lambda: self.cn.refresh(fresh['refreshToken'], signals('device'), '127.0.0.1'))
        self.gl.verify_access(gt['accessToken'])

    def test_http_two_listeners_scope_and_routes(self):
        cp, gp = self.http(self.cn), self.http(self.gl)
        cs, gs = self.cn.realm.id, self.gl.realm.id
        self.assertEqual(self.call(cp,'GET','/v1/realm')[1]['data']['realmId'], cs)
        self.assertEqual(self.call(gp,'GET','/v1/realm')[1]['data']['realmId'], gs)
        body = {'provider':'dev','subject':'same-subject'}
        self.assertEqual(self.call(cp,'POST','/v1/dev/test-login',body=body)[1]['code'],4600)
        self.assertEqual(self.call(cp,'POST','/v1/dev/test-login',gs,body=body)[1]['code'],4601)
        ct = self.call(cp,'POST','/v1/dev/test-login',cs,body=body)[1]['data']['accessToken']
        gt = self.call(gp,'POST','/v1/dev/test-login',gs,body=body)[1]['data']['accessToken']
        self.assertEqual(self.call(cp,'POST','/v1/player/bootstrap',cs,ct,{})[0],200)
        self.assertEqual(self.call(gp,'GET','/v1/player/state',gs,ct)[0],401)
        self.assertEqual(self.call(gp,'GET','/v1/player/state',gs,gt)[0],404)
        self.assertEqual(self.call(gp,'POST','/v1/player/bootstrap',gs,gt,{'region':'cn'})[0],400)
        self.assertEqual(self.call(gp,'POST','/v1/player/bootstrap',gs,gt,{'accountId':'1'})[0],400)
        self.assertEqual(self.call(cp,'POST','/v1/battle/entry',cs,ct,{})[0],404)

    def test_concurrent_bootstrap_is_idempotent(self):
        from concurrent.futures import ThreadPoolExecutor
        _, aid = self.login(self.cn)
        with ThreadPoolExecutor(max_workers=6) as pool:
            results = list(pool.map(lambda _: self.cn.bootstrap(aid), range(12)))
        self.assertEqual(sum(r['isNew'] for r in results), 1)
        self.assertEqual(len({r['playerId'] for r in results}), 1)
        self.assertEqual({r['stateRevision'] for r in results}, {'1'})

    def test_closed_modes_and_test_login_default_off(self):
        for env in ('production','staging','prod'):
            with self.assertRaises(ValueError): Realm('cn',env)
        with self.assertRaises(ValueError): Realm('elsewhere')
        with self.assertRaises(ValueError): self.build('cn', self.root/'bad.db', auth_secret='short')
        with self.assertRaises(ValueError): self.build('cn', self.root/'bad.db', phone_secret=self.secrets['auth_secret'])
        with self.assertRaises(ValueError): self.build('cn', enabled=False)
        locked = self.build('cn',self.root/'locked.db',enabled=False)
        self.denied('NOT_FOUND',lambda:locked.dev_login('dev','test-user'))
        p = self.http(locked)
        self.assertEqual(self.call(p,'POST','/v1/dev/test-login',locked.realm.id,body={'provider':'dev','subject':'test-user'})[0],404)
        self.assertEqual(self.call(p,'POST','/v1/auth/sdk/exchange',locked.realm.id,body={})[0],501)


if __name__ == '__main__': unittest.main()

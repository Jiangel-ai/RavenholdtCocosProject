"""A01-02 local tests: synthetic contacts, in-process delivery only."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
import http.client
import json
from pathlib import Path
import tempfile
import threading
import unittest
from .account_service import AccountService, FRESH_MS
from .http_server import DDL_BASE, DDL_P1A, DDL_P1B
from .providers import CaptureSMS, DisabledSMS
from .realm_boundary import Realm, RealmService, realm_config
from .realm_server import create_server
from .service import ServiceError
from .test_realm_boundary import signals

class CaptureEmail:
    def __init__(self): self.sent=[]
    def send_code(self, address, code, purpose): self.sent.append((address,code,purpose))

class AccountTest(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory(); self.addCleanup(tmp.cleanup); self.root=Path(tmp.name)
        self.now=1795310000000
        self.cn=self.build('cn'); self.gl=self.build('global')
    def build(self, region, name=None, cls=AccountService, disabled=False):
        realm=Realm(region); cfg=realm_config(realm,self.root/(name or region+'.db'),auth_secret='a'*48,
            phone_secret='b'*48,encryption_secret='c'*48,test_auth=False)
        args=[realm,cfg,DisabledSMS() if disabled else CaptureSMS()]
        if cls is AccountService and not disabled: args.append(CaptureEmail())
        s=cls(*args,clock=lambda:self.now); s.setup(DDL_BASE,DDL_P1A,DDL_P1B); return s
    def deny(self, reason, fn):
        with self.assertRaises(ServiceError) as e: fn()
        self.assertEqual(e.exception.code,reason)
    def issue(self,s,channel='email',purpose='register',identifier='player@example.test',token=None,ip='ip'):
        c=s.request_challenge(channel,purpose,identifier,ip,token)
        code=s.email.sent[-1][1] if channel=='email' else s.sms.sent[-1]['code']
        self.assertNotIn('code',c)
        return c['challengeId'],code
    def verify(self,s,proof,channel='email',purpose='register',identifier='player@example.test',device='a',token=None):
        return s.verify_challenge(channel,purpose,identifier,*proof,signals(device),'ip',token)
    def register(self,s=None,**kwargs):
        s=s or self.cn; proof=self.issue(s,**kwargs); return self.verify(s,proof,**kwargs)
    def test_email_register_login_and_cross_device_state(self):
        t=self.register(identifier='Player@EXAMPLE.TEST'); a=self.cn.verify_access(t['accessToken']); state=self.cn.bootstrap(a)
        self.now+=60001
        p=self.issue(self.cn,purpose='login'); other=self.verify(self.cn,p,purpose='login',device='b')
        self.assertEqual(self.cn.verify_access(other['accessToken']),a)
        self.assertEqual(self.cn.bootstrap(a)['playerId'],state['playerId'])
        self.assertFalse(self.cn.bootstrap(a)['isNew']); self.assertEqual(len(self.cn.list_devices(a)),2)
        self.assertTrue(self.cn.account_status(other['accessToken'])['emailBound'])
    def test_phone_register_bind_email_and_login(self):
        phone='+8613800001234'; t=self.register(channel='phone',identifier=phone); token=t['accessToken']
        p=self.issue(self.cn,purpose='bind',token=token); self.verify(self.cn,p,purpose='bind',token=token)
        status=self.cn.account_status(token); self.assertTrue(status['emailBound']); self.assertEqual(status['maskedPhone'],'****1234')
        self.now+=60001
        other=self.verify(self.cn,self.issue(self.cn,purpose='login'),purpose='login',device='b')
        self.assertEqual(self.cn.verify_access(token),self.cn.verify_access(other['accessToken']))
    def test_bind_phone_conflict_no_account_merge(self):
        phone='+8613800001234'; first=self.register(); second=self.register(channel='phone',identifier=phone)
        self.now+=60001
        p=self.issue(self.cn,channel='phone',purpose='bind',identifier=phone,token=first['accessToken'])
        self.deny('CONTACT_BIND_CONFLICT',lambda:self.verify(self.cn,p,channel='phone',purpose='bind',identifier=phone,token=first['accessToken']))
        self.assertNotEqual(self.cn.verify_access(first['accessToken']),self.cn.verify_access(second['accessToken']))
        self.assertFalse(self.cn.account_status(first['accessToken'])['phoneBound'])
        self.deny('INVALID_VERIFICATION',lambda:self.verify(self.cn,p,channel='phone',purpose='bind',identifier=phone,token=first['accessToken']))
    def test_bind_requires_recent_verified_session_and_same_session(self):
        t=self.register(); token=t['accessToken']; phone='+8613800001234'
        p=self.issue(self.cn,channel='phone',purpose='bind',identifier=phone,token=token)
        self.now+=60001
        other=self.verify(self.cn,self.issue(self.cn,purpose='login'),purpose='login',device='b')['accessToken']
        self.deny('INVALID_VERIFICATION',lambda:self.verify(self.cn,p,channel='phone',purpose='bind',identifier=phone,token=other))
        self.now+=FRESH_MS
        self.deny('RECENT_VERIFICATION_REQUIRED',lambda:self.issue(self.cn,channel='phone',purpose='bind',identifier=phone,token=other))
        self.deny('RECENT_VERIFICATION_REQUIRED',lambda:self.cn.logout(other,True))
    def test_expiry_attempts_and_replay(self):
        cid,code=self.issue(self.cn); wrong='000000' if code!='000000' else '111111'
        for _ in range(5): self.deny('INVALID_VERIFICATION',lambda:self.verify(self.cn,(cid,wrong)))
        self.deny('INVALID_VERIFICATION',lambda:self.verify(self.cn,(cid,code)))
        self.now+=60001; p=self.issue(self.cn); self.now+=300000
        self.deny('INVALID_VERIFICATION',lambda:self.verify(self.cn,p))
        p=self.issue(self.cn); self.verify(self.cn,p); self.deny('INVALID_VERIFICATION',lambda:self.verify(self.cn,p))
        with self.cn.read_db() as db: self.assertEqual(db.execute('SELECT attempts FROM rh_account_challenge WHERE challenge_id=?',(cid,)).fetchone()[0],5)
    def test_rate_and_purpose_isolation(self):
        p=self.issue(self.cn); self.deny('OTP_COOLDOWN',lambda:self.issue(self.cn,purpose='login'))
        self.deny('INVALID_VERIFICATION',lambda:self.verify(self.cn,p,purpose='login'))
        for _ in range(4): self.now+=60001; self.issue(self.cn)
        self.now+=60001; self.deny('RATE_LIMITED',lambda:self.issue(self.cn))
        self.deny('INVALID_VERIFICATION',lambda:self.verify(self.cn,p))
    def test_ip_rate_limit(self):
        for i in range(20): self.issue(self.cn,identifier=f'user{i}@example.test')
        self.deny('RATE_LIMITED',lambda:self.issue(self.cn,identifier='last@example.test'))
    def test_duplicate_registration_and_missing_login(self):
        first=self.register(); self.now+=60001; p=self.issue(self.cn)
        self.deny('CONTACT_REGISTER_CONFLICT',lambda:self.verify(self.cn,p))
        self.deny('INVALID_VERIFICATION',lambda:self.verify(self.cn,self.issue(self.cn,purpose='login',identifier='missing@example.test'),purpose='login',identifier='missing@example.test'))
        with self.cn.read_db() as db: self.assertEqual(db.execute('SELECT count(*) FROM account').fetchone()[0],1)
        self.cn.verify_access(first['accessToken'])
    def test_concurrent_proof_only_once(self):
        p=self.issue(self.cn)
        def attempt(_):
            try: return self.verify(self.cn,p)
            except ServiceError as e: return e.code
        with ThreadPoolExecutor(max_workers=6) as pool: out=list(pool.map(attempt,range(12)))
        self.assertEqual(sum(isinstance(x,dict) for x in out),1)
        self.assertEqual(out.count('INVALID_VERIFICATION'),11)
        with self.cn.read_db() as db: self.assertEqual(db.execute('SELECT count(*) FROM account').fetchone()[0],1)
    def test_region_isolation(self):
        p=self.issue(self.cn); self.deny('INVALID_VERIFICATION',lambda:self.verify(self.gl,p))
        a=self.verify(self.cn,p); b=self.register(self.gl)
        self.deny('AUTH_REQUIRED',lambda:self.gl.account_status(a['accessToken']))
        self.deny('AUTH_REQUIRED',lambda:self.cn.refresh(b['refreshToken'],signals('a'),'ip'))
        self.assertEqual(self.gl.account_status(b['accessToken'])['realmId'],'global.local-test')
    def test_refresh_logout_devices_and_relogin(self):
        t=self.register(); refreshed=self.cn.refresh(t['refreshToken'],signals('a'),'ip')
        self.deny('AUTH_REQUIRED',lambda:self.cn.verify_access(t['accessToken']))
        self.deny('AUTH_REQUIRED',lambda:self.cn.refresh(t['refreshToken'],signals('a'),'ip'))
        self.now+=60001; b=self.verify(self.cn,self.issue(self.cn,purpose='login'),purpose='login',device='b')
        self.cn.logout(refreshed['accessToken']); self.deny('AUTH_REQUIRED',lambda:self.cn.refresh(refreshed['refreshToken'],signals('a'),'ip'))
        self.cn.verify_access(b['accessToken']); self.cn.logout(b['accessToken'],True)
        self.deny('AUTH_REQUIRED',lambda:self.cn.verify_access(b['accessToken']))
    def test_logout_all_revokes_both_and_refresh_does_not_renew_freshness(self):
        a=self.register(); self.now+=60001; b=self.verify(self.cn,self.issue(self.cn,purpose='login'),purpose='login',device='b')
        self.cn.logout(b['accessToken'],True)
        for t in (a,b): self.deny('AUTH_REQUIRED',lambda:self.cn.verify_access(t['accessToken']))
        self.now+=60001; c=self.verify(self.cn,self.issue(self.cn,purpose='login'),purpose='login')
        self.now+=FRESH_MS; d=self.cn.refresh(c['refreshToken'],signals('a'),'ip')
        self.deny('RECENT_VERIFICATION_REQUIRED',lambda:self.cn.logout(d['accessToken'],True))
    def test_closure_request_cancel_idempotent_no_assets_deleted(self):
        token=self.register()['accessToken']; aid=self.cn.verify_access(token); state=self.cn.bootstrap(aid)
        for _ in range(2): self.assertFalse(self.cn.closure(token)['deletionPerformed'])
        self.assertTrue(self.cn.account_status(token)['closureRequested'])
        for _ in range(2): self.cn.closure(token,True)
        self.assertFalse(self.cn.account_status(token)['closureRequested']); self.assertEqual(self.cn.bootstrap(aid)['playerId'],state['playerId'])
        with self.cn.read_db() as db: self.assertEqual(db.execute("SELECT count(*) FROM rh_account_audit WHERE kind LIKE 'closure_%'").fetchone()[0],2)
    def test_disabled_delivery_no_fake_auth_and_no_dev_login(self):
        s=self.build('cn','disabled.db',disabled=True)
        for channel,identifier in [('email','player@example.test'),('phone','+8613800001234')]:
            self.deny('CONTACT_DELIVERY_UNAVAILABLE',lambda:s.request_challenge(channel,'register',identifier,'ip'))
        self.deny('NOT_FOUND',lambda:s.dev_login('dev','not-enabled'))
        with s.read_db() as db:
            self.assertEqual(db.execute('SELECT count(*) FROM account').fetchone()[0],0)
            self.assertEqual(db.execute("SELECT count(*) FROM rh_account_challenge WHERE delivery='failed'").fetchone()[0],2)
    def test_restart_and_legacy_phone_migration(self):
        s=self.build('cn','old.db',cls=RealmService)
        phone='+8613800001234'
        with s.txn() as db:
            aid=db.execute('INSERT INTO account(status,created_at,updated_at) VALUES(1,?,?)',(self.now,self.now)).lastrowid
            db.execute('INSERT INTO account_phone VALUES(?,?,?,?,?,?)',(aid,s.phone_digest(phone),s.cfg.fernet.encrypt(phone.encode()).decode(),phone[-4:],self.now,self.now))
        state=s.bootstrap(aid); new=self.build('cn','old.db')
        t=self.verify(new,self.issue(new,channel='phone',purpose='login',identifier=phone),channel='phone',purpose='login',identifier=phone)
        restarted=self.build('cn','old.db'); self.assertEqual(restarted.verify_access(t['accessToken']),aid)
        self.assertEqual(restarted.bootstrap(aid)['playerId'],state['playerId'])
        with restarted.read_db() as db:
            self.assertNotIn(phone,db.execute('SELECT phone_ciphertext FROM account_phone').fetchone()[0])
    def test_disabled_account_cannot_login(self):
        t=self.register(); aid=self.cn.verify_access(t['accessToken'])
        with self.cn.txn() as db: db.execute('UPDATE account SET status=2 WHERE account_id=?',(aid,))
        self.deny('AUTH_REQUIRED',lambda:self.cn.account_status(t['accessToken']))
        self.now+=60001
        self.deny('INVALID_VERIFICATION',lambda:self.verify(self.cn,self.issue(self.cn,purpose='login'),purpose='login'))
    def test_invalid_contacts(self):
        for val in ['a..b@example.test','a@localhost','x@-a.test','a\n@x.test','é@example.test']:
            self.deny('INVALID_CONTACT',lambda:self.issue(self.cn,identifier=val))
        self.deny('INVALID_PHONE',lambda:self.issue(self.cn,channel='phone',identifier='1234'))
    def test_access_expiry_and_device_mismatch(self):
        t=self.register()
        self.deny('DEVICE_REVERIFY_REQUIRED',lambda:self.cn.refresh(t['refreshToken'],signals('wrong-device'),'ip'))
        self.now+=15*60*1000
        self.deny('AUTH_REQUIRED',lambda:self.cn.account_status(t['accessToken']))
        new=self.cn.refresh(t['refreshToken'],signals('a'),'ip')
        self.cn.account_status(new['accessToken'])
    def test_same_device_login_revokes_old_session(self):
        t=self.register(); self.now+=60001
        newer=self.verify(self.cn,self.issue(self.cn,purpose='login'),purpose='login')
        self.assertEqual(t['deviceId'],newer['deviceId'])
        self.deny('AUTH_REQUIRED',lambda:self.cn.refresh(t['refreshToken'],signals('a'),'ip'))
        self.cn.verify_access(newer['accessToken'])
    def test_encrypted_email_and_digest_only(self):
        identifier='player@example.test'; p=self.issue(self.cn); self.verify(self.cn,p)
        with self.cn.read_db() as db:
            email=db.execute('SELECT * FROM rh_account_email').fetchone()
            otp=db.execute('SELECT * FROM rh_account_challenge').fetchone()
            self.assertEqual(self.cn.cfg.fernet.decrypt(email['ciphertext']).decode(),identifier)
            self.assertNotIn(identifier.encode(),email['ciphertext'])
            self.assertNotEqual(email['lookup_hash'],identifier)
            self.assertEqual(len(otp['digest']),64); self.assertNotEqual(otp['digest'],p[1])
    def test_register_and_login_send_response_shape_same(self):
        self.register(); self.now+=60001
        existing=self.cn.request_challenge('email','login','player@example.test','ip')
        absent=self.cn.request_challenge('email','login','missing@example.test','ip')
        self.assertEqual({k:v for k,v in existing.items() if k!='challengeId'},
                         {k:v for k,v in absent.items() if k!='challengeId'})
    def test_http_contract_and_legacy_bypass_blocked(self):
        server=create_server(self.cn); thread=threading.Thread(target=server.serve_forever,daemon=True); thread.start()
        def close(): server.shutdown(); server.server_close(); thread.join(3)
        self.addCleanup(close)
        def call(method,path,body=None,token=None,scope='cn.local-test'):
            headers={'Content-Type':'application/json','X-RH-Realm':scope}
            if token: headers['Authorization']='Bearer '+token
            with closing(http.client.HTTPConnection('127.0.0.1',server.server_address[1],timeout=5)) as c:
                c.request(method,path,json.dumps(body) if body is not None else None,headers); r=c.getresponse()
                self.assertEqual(r.getheader('Cache-Control'),'no-store'); return r.status,json.loads(r.read())
        body={'channel':'email','purpose':'register','identifier':'player@example.test'}
        self.assertEqual(call('POST','/v1/auth/contact/request',body,scope='global.local-test')[0],403)
        self.assertEqual(call('POST','/v1/auth/contact/request',{**body,'accountId':1})[0],400)
        st,r=call('POST','/v1/auth/contact/request',body); self.assertEqual(st,202); self.assertNotIn('code',r['data'])
        body.update(challengeId=r['data']['challengeId'],code=self.cn.email.sent[-1][1],device=signals('a'))
        st,r=call('POST','/v1/auth/contact/verify',body); self.assertEqual(st,200); token=r['data']['accessToken']
        self.assertEqual(call('GET','/v1/account/status',token=token)[0],200)
        self.assertEqual(call('POST','/v1/player/bootstrap',{},token)[0],200)
        self.assertEqual(call('POST','/v1/account/phone/bind',{},token)[0],410)
        self.assertEqual(call('POST','/v1/auth/session/logout',{},token)[0],200)
        self.assertEqual(call('GET','/v1/account/status',token=token)[0],401)

if __name__=='__main__': unittest.main()

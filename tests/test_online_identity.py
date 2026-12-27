import hashlib
import json
import os
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path
from cryptography.fernet import Fernet

BASE=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(BASE/'server'/'src'))
from online.service import Config, OnlineService,ServiceError,SIGNALS
from online.providers import CaptureSMS, DisabledSMS

SQL=BASE/'server'/'src'/'db'

def signals(marker='a',network='wifi'):
    inputs={'osVersionHash':'ios18','appPackageHash':'com.example.ravenholdt',
       'appVersionHash':'1.0','screenHash':'1024x768','networkTypeHash':network,
       'firstInstallAtHash':'2026-11-22','installIdHash':marker}
    digests={k:hashlib.sha256(v.encode()).hexdigest() for k,v in inputs.items()}
    encoded=json.dumps({k:digests[k] for k in sorted(SIGNALS)},sort_keys=True,separators=(',',':'))
    digests['fingerprintHash']=hashlib.sha256(encoded.encode()).hexdigest()
    return digests

class Geo:
    def region_for_ip(self,ip): return {'10.0.0.1':'Chicago','10.1.2.3':'Tokyo'}.get(ip)

class TestOnlineIdentity(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.now=1795310000000
        self.sms=CaptureSMS()
        self.cfg=Config(db_path=str(Path(self.tmp.name)/'test.sqlite3'),
           pepper='a'*50,phone_key='b'*50,encryption_key=Fernet.generate_key().decode(),
           allow_test_auth=True)
        self.s=OnlineService(self.cfg,self.sms,clock=lambda:self.now,geoip=Geo())
        self.s.setup(BASE/'tests'/'fixtures'/'sqlite_schema_baseline.sql',SQL/'p1a_sqlite.sql',SQL/'p1b_identity_sqlite.sql')
        self.phone='+8613800001234'
        self.a=self.s.dev_login('dev','alpha')['accessToken']
        self.aid=self.s.verify_access(self.a)
        self.b=self.s.dev_login('dev','bravo')['accessToken']
        self.bid=self.s.verify_access(self.b)
    def tearDown(self): self.tmp.cleanup()
    def advance(self,ms): self.now+=ms
    def issue(self,purpose,aid=None,phone=None):
        number=phone or self.phone
        self.s.issue_otp(purpose,number,'10.0.0.1',aid)
        return self.sms.sent[-1]['code']
    def bind(self):
        return self.s.bind_phone(self.aid,self.phone,self.issue('bind',self.aid))
    def eqcode(self,code,fn):
        with self.assertRaises(ServiceError) as e: fn()
        self.assertEqual(e.exception.code,code)

    def test_bootstrap_persist_reload_isolated_and_revision(self):
        a1=self.s.bootstrap(self.aid)
        self.assertTrue(a1['isNew']);self.assertEqual(a1['stateRevision'],'1')
        self.assertEqual(a1['progress']['activeNodeId'],'0-1')
        self.assertFalse(self.s.bootstrap(self.aid)['isNew'])
        self.assertEqual(a1['playerId'],self.s.player_state(self.aid)['playerId'])
        self.assertNotEqual(a1['playerId'],self.s.bootstrap(self.bid)['playerId'])
        self.bind()
        self.assertEqual(self.s.player_state(self.aid)['stateRevision'],'2')
        self.assertEqual(self.s.player_state(self.bid)['stateRevision'],'1')
        reload=OnlineService(self.cfg,self.sms,clock=lambda:self.now,geoip=Geo())
        self.assertEqual(reload.player_state(self.aid)['playerId'],a1['playerId'])
        self.assertEqual(reload.verify_access(self.a),self.aid)
    def test_phone_otp_once_and_expiry(self):
        code=self.issue('bind',self.aid)
        self.eqcode('INVALID_VERIFICATION',lambda:self.s.bind_phone(self.aid,self.phone,'000000' if code!='000000' else '999999'))
        self.assertTrue(self.s.bind_phone(self.aid,self.phone,code)['bound'])
        self.eqcode('INVALID_VERIFICATION',lambda:self.s.bind_phone(self.aid,self.phone,code))
        self.advance(61000)
        other='+8613900005678'; exp=self.issue('bind',self.aid,phone=other)
        self.advance(300001)
        self.eqcode('INVALID_VERIFICATION',lambda:self.s.bind_phone(self.aid,other,exp))
    def test_rate_limits_and_five_attempts(self):
        code=self.issue('bind',self.aid)
        self.eqcode('OTP_COOLDOWN',lambda:self.s.issue_otp('bind',self.phone,'10.0.0.1',self.aid))
        for _ in range(5):
            self.eqcode('INVALID_VERIFICATION',lambda:self.s.bind_phone(self.aid,self.phone,'000000' if code!='000000' else '999999'))
        self.eqcode('INVALID_VERIFICATION',lambda:self.s.bind_phone(self.aid,self.phone,code))
        self.advance(61000)
        for i in range(4): self.issue('bind',self.aid);self.advance(61000)
        self.eqcode('RATE_LIMITED',lambda:self.s.issue_otp('bind',self.phone,'10.0.0.1',self.aid))
    def test_sms_disabled_fails_closed(self):
        offline=OnlineService(self.cfg,DisabledSMS(),clock=lambda:self.now,geoip=Geo())
        self.eqcode('SMS_DELIVERY_UNAVAILABLE',lambda:offline.issue_otp('bind',self.phone,'10.0.0.1',self.aid))
        with self.s.read_db() as db:
            row=db.execute("SELECT delivery_status FROM sms_challenge WHERE purpose='bind' ORDER BY issued_at DESC LIMIT 1").fetchone()
            self.assertEqual(row['delivery_status'],'failed')

    def test_unique_phone(self):
        self.bind();self.advance(61000)
        code=self.issue('bind',self.bid)
        self.eqcode('PHONE_ALREADY_BOUND',lambda:self.s.bind_phone(self.bid,self.phone,code))
    def test_device_login_and_refresh_rotation_revocation(self):
        self.bind();dev=signals('device-1')
        self.advance(61000)
        otp=self.issue('login')
        res=self.s.phone_login(self.phone,otp,dev,'10.0.0.1')
        self.assertEqual(res['riskLevel'],'medium')
        self.assertEqual(self.s.verify_access(res['accessToken']),self.aid)
        self.assertEqual(len(self.s.list_devices(self.aid)),1)
        self.assertEqual(self.s.dispatch_alerts(),1)
        self.assertEqual(self.sms.sent[-1]['alert'],'new_device_login')
        new=self.s.refresh(res['refreshToken'],dev,'10.0.0.1')
        self.assertEqual(new['riskLevel'],'low')
        self.eqcode('AUTH_REQUIRED',lambda:self.s.refresh(res['refreshToken'],dev,'10.0.0.1'))
        self.eqcode('AUTH_REQUIRED',lambda:self.s.verify_access(res['accessToken']))
        self.eqcode('DEVICE_REVERIFY_REQUIRED',lambda:self.s.refresh(new['refreshToken'],signals('other'),'10.0.0.1'))
        self.assertTrue(self.s.revoke_device(self.aid,res['deviceId'])['revoked'])
        self.eqcode('AUTH_REQUIRED',lambda:self.s.refresh(new['refreshToken'],dev,'10.0.0.1'))
        self.eqcode('DEVICE_NOT_FOUND',lambda:self.s.revoke_device(self.bid,res['deviceId']))
    def test_geo_plus_compromised_blocked_and_no_code_consume(self):
        self.bind(); dev=signals('device-1');self.advance(61000)
        first=self.issue('login'); self.s.phone_login(self.phone,first,dev,'10.0.0.1')
        self.advance(61000); next_code=self.issue('login')
        self.eqcode('REVIEW_REQUIRED',lambda:self.s.phone_login(self.phone,next_code,
                                               signals('new-device'),'10.1.2.3','compromised'))
        with self.s.read_db() as db:
            r=db.execute("SELECT consumed_at FROM sms_challenge WHERE purpose='login' ORDER BY issued_at DESC LIMIT 1").fetchone()
            self.assertIsNone(r['consumed_at'])
    def test_device_bind_sms_plus_refresh(self):
        self.bind();self.advance(61000)
        dev=signals('d3');code=self.issue('device_bind',self.aid)
        res=self.s.bind_device(self.aid,self.phone,code,dev,'10.0.0.1')
        self.assertEqual(self.s.verify_access(res['accessToken']),self.aid)
        self.assertEqual(self.s.refresh(res['refreshToken'],dev,'10.0.0.1')['riskLevel'],'low')
    def test_invalid_fingerprint_and_raw_signal(self):
        self.bind(); d=signals('dev');d['osVersionHash']='iOS 18'
        self.eqcode('INVALID_DEVICE_SIGNALS',lambda:self.s.phone_login(self.phone,'123456',d,'10.0.0.1'))
        d=signals('dev');d['fingerprintHash']='a'*64
        self.eqcode('INVALID_DEVICE_FINGERPRINT',lambda:self.s.phone_login(self.phone,'123456',d,'10.0.0.1'))
    def test_high_risk_block_creates_auditable_alert(self):
        self.bind(); d=signals('old-device')
        self.advance(61000)
        self.s.phone_login(self.phone,self.issue('login'),d,'10.0.0.1')
        self.advance(61000)
        code=self.issue('login')
        self.eqcode('REVIEW_REQUIRED',lambda:self.s.phone_login(self.phone,code,
                 signals('attack-device'),'10.1.2.3','compromised'))
        with self.s.read_db() as db:
            self.assertEqual(db.execute("SELECT COUNT(*) AS n FROM security_event WHERE kind='blocked_high_risk_login'").fetchone()['n'],1)
        self.s.dispatch_alerts()
        self.assertIn('blocked_high_risk_login',[entry.get('alert') for entry in self.sms.sent])
        self.eqcode('REVIEW_REQUIRED',lambda:self.s.phone_login(self.phone,code,
                 signals('attack-device'),'10.1.2.3','compromised'))
        with self.s.read_db() as db:
            self.assertEqual(db.execute("SELECT COUNT(*) AS n FROM security_event WHERE kind='blocked_high_risk_login'").fetchone()['n'],1)

    def test_sqlite_base_to_p1b1_additive(self):
        import sqlite3
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/'existing.sqlite3'
            db=sqlite3.connect(path)
            db.executescript((BASE/'tests'/'fixtures'/'sqlite_schema_baseline.sql').read_text())
            db.close()
            cfg=Config(db_path=str(path),pepper='c'*50,phone_key='d'*50,
                       encryption_key=Fernet.generate_key().decode(),allow_test_auth=True)
            srv=OnlineService(cfg,CaptureSMS())
            srv.setup(BASE/'tests'/'fixtures'/'sqlite_schema_baseline.sql',SQL/'p1a_sqlite.sql',SQL/'p1b_identity_sqlite.sql')
            srv.setup(BASE/'tests'/'fixtures'/'sqlite_schema_baseline.sql',SQL/'p1a_sqlite.sql',SQL/'p1b_identity_sqlite.sql')
            with srv.read_db() as conn:
                self.assertEqual(conn.execute("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name='trusted_device'").fetchone()['n'],1)
                self.assertEqual(conn.execute("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name='fortress'").fetchone()['n'],1)

    def test_password_provider_not_live_and_no_raw_phone_in_db(self):
        self.bind()
        with self.s.read_db() as db:
            row=db.execute('SELECT * FROM account_phone WHERE account_id=?',(self.aid,)).fetchone()
            self.assertNotIn(self.phone,json.dumps(dict(row)))
            self.assertEqual(len(row['phone_lookup_hash']),64)
            self.assertEqual(row['phone_last4'],self.phone[-4:])
        self.assertEqual(self.s.bootstrap(self.aid)['fortressSnapshot'],None)

if __name__=='__main__': unittest.main()

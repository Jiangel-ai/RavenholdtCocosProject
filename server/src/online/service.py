"""P1-B1: online account/phone/device core for a runnable SQLite prototype.

Not a production auth deployment. Production requires audited MySQL repository,
HTTPS gateway, GeoIP/attestation/CAPTCHA providers, credential rotation and monitoring.
"""
from __future__ import annotations
import contextlib
import hashlib
import hmac
import json
import re
import secrets
import sqlite3
import time
import uuid
from pathlib import Path
from cryptography.fernet import Fernet

HASH_RE = re.compile(r'^[0-9a-f]{64}$')
PHONE_RE = re.compile(r'^\+[1-9][0-9]{7,14}$')
SIGNALS = ('osVersionHash','appPackageHash','appVersionHash','screenHash',
           'networkTypeHash','firstInstallAtHash','installIdHash')
OTP_TTL_MS = 5 * 60 * 1000
OTP_COOLDOWN_MS = 60 * 1000
OTP_MAX_ATTEMPTS = 5
ACCESS_TTL_MS = 15 * 60 * 1000
REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000

class ServiceError(Exception):
    def __init__(self, code, status=400, public_message=None):
        super().__init__(code)
        self.code, self.status = code, status
        self.public_message = public_message or code

class Config:
    def __init__(self, *, db_path, pepper, phone_key, encryption_key, content_release='p1b-dev',
                 fortress_content_version=2, allow_test_auth=False):
        if len(pepper) < 32 or len(phone_key) < 32: raise ValueError('Pepper and phone HMAC key must be >= 32 bytes')
        self.db_path = str(db_path)
        self.pepper = pepper.encode('utf8')
        self.phone_key = phone_key.encode('utf8')
        self.fernet = Fernet(encryption_key.encode('ascii'))
        self.content_release = content_release
        self.fortress_content_version = fortress_content_version
        self.allow_test_auth = allow_test_auth

class GeoIPProvider:
    """Trusted server-side resolver; no implementation in this phase."""
    def region_for_ip(self, ip): return None

class OnlineService:
    def __init__(self, cfg: Config, sms_provider, *, clock=None, geoip=None):
        self.cfg = cfg
        self.sms = sms_provider
        self.clock = clock or (lambda:int(time.time()*1000))
        self.geoip = geoip or GeoIPProvider()
        self.fortress_repo = None  # Injected after schema/content validation in P1-B2
        self.battle_repo = None  # P2 injected server-owned battle service
        self.dev112_repo = None  # explicit opt-in, local candidate only
        self.dev113_training_repo = None
        self.dev113_repo = None  # isolated approved-content acceptance only

    def now(self): return int(self.clock())
    def connect(self):
        conn = sqlite3.connect(self.cfg.db_path, timeout=20, isolation_level=None)
        conn.row_factory = sqlite3.Row
        try:
            self._check_database_scope(conn)
            conn.execute('PRAGMA foreign_keys=ON')
            conn.execute('PRAGMA busy_timeout=20000')
            return conn
        except Exception:
            conn.close()
            raise

    def _check_database_scope(self, conn):
        # The legacy runner must not silently open a realm-bound database.
        if conn.execute("SELECT 1 FROM sqlite_master WHERE name='rh_realm_binding'").fetchone():
            raise ValueError('Realm-bound database requires the scoped service')

    @contextlib.contextmanager
    def read_db(self):
        db=self.connect()
        try: yield db
        finally: db.close()

    def setup(self, existing_ddl, p1a_ddl, p1b_ddl, p1b2_ddl=None, p1b2c_ddl=None, p2_battle_ddl=None,
              p3_hero_ddl=None):
        # SQLite local-only additive initialization. Production migrations are separate.
        with self.read_db() as db:
            present={r['name'] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            legacy={'fortress','building_instance','build_queue','fortress_resource'}
            p1a={'account','account_identity','player_profile','player_state_head',
                 'player_progress','player_story_clear','player_hero','player_item'}
            p1b={'account_phone','sms_challenge','sms_send_audit','trusted_device',
                 'auth_session','security_event','security_sms_outbox'}
            if not (present & legacy):
                if present & (p1a|p1b):
                    raise ValueError('Partial baseline schema: manual migration required')
                db.executescript(Path(existing_ddl).read_text(encoding='utf8'))
            elif not legacy.issubset(present):
                raise ValueError('Incomplete legacy fortress schema: refusing migration')
            if not (present & p1a):
                db.executescript(Path(p1a_ddl).read_text(encoding='utf8'))
            elif not p1a.issubset(present):
                raise ValueError('Incomplete P1-A schema: refusing migration')
            if not (present & p1b):
                db.executescript(Path(p1b_ddl).read_text(encoding='utf8'))
            elif not p1b.issubset(present):
                raise ValueError('Incomplete P1-B1 schema: refusing migration')
            if p1b2_ddl is not None:
                b2={'fortress_runtime','fortress_storage_cap'}
                have={r['name'] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
                if not (have & b2): db.executescript(Path(p1b2_ddl).read_text(encoding='utf8'))
                elif not b2.issubset(have): raise ValueError('Incomplete P1-B2 schema: refusing migration')
            if p1b2c_ddl is not None:
                ext={'fortress_content_migration'}
                have={r['name'] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
                if not (have & ext): db.executescript(Path(p1b2c_ddl).read_text(encoding='utf8'))
                elif not ext.issubset(have): raise ValueError('Incomplete P1-B2C schema')
            if p2_battle_ddl is not None:
                expected={'battle_session','battle_request_log'}
                have={r['name'] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
                if not (have & expected): db.executescript(Path(p2_battle_ddl).read_text(encoding='utf8'))
                elif not expected.issubset(have): raise ValueError('Incomplete P2 battle schema')
            if p3_hero_ddl is not None:
                have={r['name'] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
                if 'player_hero_global' not in have:
                    db.executescript(Path(p3_hero_ddl).read_text(encoding='utf8'))
            db.execute('PRAGMA journal_mode=WAL')

    @contextlib.contextmanager
    def txn(self):
        db = self.connect()
        try:
            db.execute('BEGIN IMMEDIATE')
            yield db
            db.execute('COMMIT')
        except Exception:
            if db.in_transaction: db.execute('ROLLBACK')
            raise
        finally: db.close()

    def digest(self, label, value):
        return hmac.new(self.cfg.pepper, (label+':'+value).encode('utf8'),hashlib.sha256).hexdigest()
    def phone_digest(self, phone): return hmac.new(self.cfg.phone_key,phone.encode('ascii'),hashlib.sha256).hexdigest()
    def phone(self, phone):
        if not isinstance(phone,str) or not PHONE_RE.fullmatch(phone):
            raise ServiceError('INVALID_PHONE')
        return phone
    def _require_account(self, db, account_id):
        a = db.execute('SELECT account_id FROM account WHERE account_id=? AND status=1',(account_id,)).fetchone()
        if not a: raise ServiceError('ACCOUNT_DISABLED',403)

    def verify_access(self, bearer):
        if not isinstance(bearer,str) or len(bearer)<32: raise ServiceError('AUTH_REQUIRED',401)
        with self.read_db() as db:
            row = db.execute('SELECT s.account_id FROM auth_session s JOIN account a ON a.account_id=s.account_id '
              'WHERE s.access_token_hash=? AND s.revoked_at IS NULL AND s.access_expires_at>? AND a.status=1',
              (self.digest('access',bearer),self.now())).fetchone()
            if not row: raise ServiceError('AUTH_REQUIRED',401)
            return row['account_id']

    def _make_tokens(self, db, account_id, device_id=None):
        now=self.now(); access=secrets.token_urlsafe(48)
        refresh=secrets.token_urlsafe(48) if device_id else None
        db.execute('INSERT INTO auth_session(session_id,account_id,device_id,access_token_hash,refresh_token_hash,'
           'access_expires_at,refresh_expires_at,created_at) VALUES (?,?,?,?,?,?,?,?)',
           (str(uuid.uuid4()),account_id,device_id,self.digest('access',access),
            self.digest('refresh',refresh) if refresh else None,now+ACCESS_TTL_MS,
            now+REFRESH_TTL_MS if refresh else None,now))
        return {'accessToken':access,'expiresInSec':ACCESS_TTL_MS//1000,
                'refreshToken':refresh,'refreshExpiresInSec':REFRESH_TTL_MS//1000 if refresh else None}

    def dev_login(self, provider, subject):
        """Explicitly test-only, server must listen on loopback. Never expose on public network."""
        if not self.cfg.allow_test_auth: raise ServiceError('NOT_FOUND',404)
        if not provider=='dev' or not isinstance(subject,str) or not re.fullmatch(r'[A-Za-z0-9._-]{3,60}',subject):
            raise ServiceError('INVALID_REQUEST')
        now=self.now()
        with self.txn() as db:
            row=db.execute('SELECT account_id FROM account_identity WHERE provider=? AND provider_subject=?',
                           (provider,subject)).fetchone()
            if row: account=row['account_id']
            else:
                cur=db.execute('INSERT INTO account(status,created_at,updated_at) VALUES(1,?,?)',(now,now))
                account=cur.lastrowid
                db.execute('INSERT INTO account_identity(account_id,provider,provider_subject,created_at) VALUES (?,?,?,?)',
                           (account,provider,subject,now))
            return self._make_tokens(db,account)

    def bootstrap(self, account_id):
        now=self.now()
        with self.txn() as db:
            self._require_account(db,account_id)
            row=db.execute('SELECT player_id FROM player_profile WHERE account_id=?',(account_id,)).fetchone()
            created=not bool(row)
            if created:
                p=db.execute('INSERT INTO player_profile(account_id,created_at,updated_at) VALUES(?,?,?)',
                             (account_id,now,now)).lastrowid
                db.execute('INSERT INTO player_state_head(player_id,revision,schema_version,content_release_id,updated_at) '
                           'VALUES (?,1,1,?,?)',(p,self.cfg.content_release,now))
                db.execute('INSERT INTO player_progress(player_id,active_node_id,fortress_unlocked,repeat_expedition_unlocked,updated_at) '
                           'VALUES (?,?,0,0,?)',(p,'0-1',now))
            else: p=row['player_id']
            return self._get_state(db,p,is_new=created)

    def player_state(self, account_id):
        with self.read_db() as db:
            row=db.execute('SELECT player_id FROM player_profile WHERE account_id=?',(account_id,)).fetchone()
            if not row: raise ServiceError('PLAYER_NOT_BOOTSTRAPPED',404)
            return self._get_state(db,row['player_id'])

    def _get_state(self, db, player_id, is_new=None):
        row=db.execute('SELECT p.player_id,p.created_at,p.display_name,h.revision,h.schema_version,h.content_release_id,'
                       'g.active_node_id,g.fortress_unlocked,g.repeat_expedition_unlocked '
                       'FROM player_profile p JOIN player_state_head h ON p.player_id=h.player_id '
                       'JOIN player_progress g ON p.player_id=g.player_id WHERE p.player_id=?',(player_id,)).fetchone()
        cleared=[r['node_id'] for r in db.execute('SELECT node_id FROM player_story_clear WHERE player_id=? '
                                                  'ORDER BY first_cleared_at,node_id',(player_id,))]
        heroes=[{'heroInstanceId':r['hero_instance_id'],'templateId':r['hero_template_id'],'level':r['level']}
                 for r in db.execute('SELECT * FROM player_hero WHERE player_id=? ORDER BY obtained_at,hero_instance_id',(player_id,))]
        items=[{'itemId':r['item_id'],'quantity':r['quantity']} for r in
               db.execute('SELECT item_id,quantity FROM player_item WHERE player_id=? ORDER BY item_id',(player_id,))]
        state={'playerId':str(row['player_id']),'stateRevision':str(row['revision']),
          'schemaVersion':row['schema_version'],'contentReleaseId':row['content_release_id'],
          'profile':{'displayName':row['display_name'],'createdAt':row['created_at']},
          'progress':{'activeNodeId':row['active_node_id'],'clearedNodeIds':cleared,
          'featureGates':{'fortress':bool(row['fortress_unlocked']),
                          'repeatExpedition':bool(row['repeat_expedition_unlocked'])}},
          'heroes':heroes,'inventory':{'account':items},'fortressSnapshot':(
            self.fortress_repo.player_snapshot_in_txn(db,player_id)
            if row['fortress_unlocked'] and self.fortress_repo is not None else None),
          'fortressContentVersion':self.cfg.fortress_content_version}
        if is_new is not None: state['isNew']=is_new
        return state

    def hero_roster(self, account_id):
        """Global hero read model for fortress/preparation screens; never grant in GET."""
        with self.read_db() as db:
            self._require_account(db, account_id)
            player=db.execute('SELECT player_id FROM player_profile WHERE account_id=?',(account_id,)).fetchone()
            if not player: raise ServiceError('PLAYER_NOT_BOOTSTRAPPED',404)
            pid=player['player_id']
            has_ext=bool(db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='player_hero_global'").fetchone())
            if has_ext:
                rows=db.execute('SELECT h.*,g.star,g.experience,g.unlocked_skills_json,g.equipped_skills_json,'
                    'g.slot_count,g.equipment_json,g.class_tech_json,g.breakthroughs_json,g.expedition_id,g.injury,'
                    'g.recover_world_turn,g.light_injury_count,g.retirement_count,g.fatigue_until_ms '
                    'FROM player_hero h LEFT JOIN player_hero_global g '
                    'ON h.hero_instance_id=g.hero_instance_id AND h.player_id=g.player_id '
                    'WHERE h.player_id=? ORDER BY h.obtained_at,h.hero_instance_id',(pid,)).fetchall()
            else:
                rows=db.execute('SELECT * FROM player_hero WHERE player_id=? '
                    'ORDER BY obtained_at,hero_instance_id',(pid,)).fetchall()
            heroes=[]
            for r in rows:
                ext=has_ext and r['star'] is not None
                heroes.append({'instanceId':r['hero_instance_id'],'templateId':r['hero_template_id'],
                    'level':r['level'],'star':r['star'] if ext else 1,
                    'experience':r['experience'] if ext else 0,
                    'unlockedSkillIds':json.loads(r['unlocked_skills_json']) if ext else [],
                    'equippedSkillIds':json.loads(r['equipped_skills_json']) if ext else [],
                    'skillSlots':r['slot_count'] if ext else 2,
                    'equipment':json.loads(r['equipment_json']) if ext else [],
                    'classTechBonus':json.loads(r['class_tech_json']) if ext else [0,0,0,0],
                    'completedBreakthroughLevels':json.loads(r['breakthroughs_json']) if ext else [],
                    'expedition':{'expeditionId':r['expedition_id'] if ext else None,
                      'injury':r['injury'] if ext else 'healthy',
                      'recoverAfterWorldTurn':r['recover_world_turn'] if ext else None,
                      'lightInjuryCount':r['light_injury_count'] if ext else 0,
                      'retirementCount':r['retirement_count'] if ext else 0,
                      'fatigueUntilMs':r['fatigue_until_ms'] if ext else 0}})
            return {'heroes':heroes}

    def issue_otp(self, purpose, phone, ip, account_id=None):
        if purpose not in ('bind','login','device_bind','password_reset'): raise ServiceError('INVALID_PURPOSE')
        if purpose == 'password_reset': raise ServiceError('PASSWORD_SDK_NOT_CONFIGURED',501)
        phone=self.phone(phone); now=self.now(); pkey=self.phone_digest(phone)
        ip_hash=self.digest('ip',str(ip))
        if purpose in ('bind','device_bind') and account_id is None: raise ServiceError('AUTH_REQUIRED',401)
        if purpose=='device_bind':
            with self.read_db() as db:
                cur=db.execute('SELECT phone_lookup_hash FROM account_phone WHERE account_id=?',(account_id,)).fetchone()
                if not cur or cur['phone_lookup_hash']!=pkey: raise ServiceError('PHONE_NOT_BOUND',403)
        with self.txn() as db:
            if account_id is not None: self._require_account(db,account_id)
            latest=db.execute('SELECT issued_at FROM sms_challenge WHERE phone_lookup_hash=? AND purpose=? '
                              'AND delivery_status IN (\'pending\',\'sent\') ORDER BY issued_at DESC LIMIT 1',
                              (pkey,purpose)).fetchone()
            if latest and now-latest['issued_at'] < OTP_COOLDOWN_MS: raise ServiceError('OTP_COOLDOWN',429)
            count_phone=db.execute('SELECT COUNT(*) AS n FROM sms_send_audit WHERE phone_lookup_hash=? AND created_at>?',
                                    (pkey,now-3600000)).fetchone()['n']
            count_ip=db.execute('SELECT COUNT(*) AS n FROM sms_send_audit WHERE ip_lookup_hash=? AND created_at>?',
                                 (ip_hash,now-3600000)).fetchone()['n']
            if count_phone>=5 or count_ip>=20: raise ServiceError('RATE_LIMITED',429)
            code=f'{secrets.randbelow(1000000):06d}'
            cid=str(uuid.uuid4())
            digest=self.digest('otp', f'{purpose}:{pkey}:{cid}:{code}')
            db.execute('INSERT INTO sms_challenge(challenge_id,purpose,phone_lookup_hash,target_account_id,'
                       'code_digest,issued_at,expires_at,delivery_status) VALUES (?,?,?,?,?,?,?,\'pending\')',
                       (cid,purpose,pkey,account_id,digest,now,now+OTP_TTL_MS))
            db.execute('INSERT INTO sms_send_audit(phone_lookup_hash,ip_lookup_hash,purpose,created_at) VALUES(?,?,?,?)',
                       (pkey,ip_hash,purpose,now))
        # Intentionally no OTP in API response, DB logs, or server console.
        try:
            self.sms.send_code(phone,code,purpose)
        except Exception as exc:
            with self.txn() as db:
                db.execute("UPDATE sms_challenge SET delivery_status='failed' WHERE challenge_id=?",(cid,))
            raise ServiceError('SMS_DELIVERY_UNAVAILABLE',503) from exc
        with self.txn() as db:
            db.execute("UPDATE sms_challenge SET delivery_status='sent' WHERE challenge_id=?",(cid,))
        return {'accepted':True,'expiresInSec':300,'retryAfterSec':60}

    def _consume_otp(self,db,purpose,phone,code,account_id=None):
        if not isinstance(code,str) or not re.fullmatch(r'[0-9]{6}',code):
            raise ServiceError('INVALID_VERIFICATION',403)
        key=self.phone_digest(self.phone(phone)); now=self.now()
        row=db.execute("SELECT * FROM sms_challenge WHERE phone_lookup_hash=? AND purpose=? AND delivery_status='sent' "
                       'ORDER BY issued_at DESC LIMIT 1',(key,purpose)).fetchone()
        if not row or row['consumed_at'] is not None or row['expires_at']<=now or row['attempts']>=OTP_MAX_ATTEMPTS:
            raise ServiceError('INVALID_VERIFICATION',403)
        if row['target_account_id'] != account_id:
            raise ServiceError('INVALID_VERIFICATION',403)
        candidate=self.digest('otp',f"{purpose}:{key}:{row['challenge_id']}:{code}")
        if not hmac.compare_digest(candidate,row['code_digest']):
            db.execute('UPDATE sms_challenge SET attempts=attempts+1 WHERE challenge_id=?',(row['challenge_id'],))
            # DO NOT raise here: caller transaction must commit the failed attempt count.
            return False
        db.execute('UPDATE sms_challenge SET consumed_at=? WHERE challenge_id=?',(now,row['challenge_id']))
        return True

    def bind_phone(self,account_id,phone,code):
        phone=self.phone(phone); pkey=self.phone_digest(phone); now=self.now()
        with self.txn() as db:
            self._require_account(db,account_id)
            success=self._consume_otp(db,'bind',phone,code,account_id)
            if not success: result=False
            else:
                result=True
                existing=db.execute('SELECT phone_lookup_hash FROM account_phone WHERE account_id=?',(account_id,)).fetchone()
                if existing and existing['phone_lookup_hash']!=pkey: raise ServiceError('PHONE_CHANGE_REQUIRES_SEPARATE_FLOW',409)
                owner=db.execute('SELECT account_id FROM account_phone WHERE phone_lookup_hash=?',(pkey,)).fetchone()
                if owner and owner['account_id']!=account_id: raise ServiceError('PHONE_ALREADY_BOUND',409)
                if not existing:
                    cipher=self.cfg.fernet.encrypt(phone.encode('ascii')).decode('ascii')
                    db.execute('INSERT INTO account_phone(account_id,phone_lookup_hash,phone_ciphertext,'
                               'phone_last4,verified_at,updated_at) VALUES(?,?,?,?,?,?)',
                               (account_id,pkey,cipher,phone[-4:],now,now))
                    self._revision_if_bootstrapped(db,account_id)
        if not result: raise ServiceError('INVALID_VERIFICATION',403)
        return {'bound':True,'maskedPhone':phone[:3]+'****'+phone[-4:]}

    def _revision_if_bootstrapped(self,db,account_id):
        db.execute('UPDATE player_state_head SET revision=revision+1,updated_at=? WHERE player_id='
                   '(SELECT player_id FROM player_profile WHERE account_id=?)',(self.now(),account_id))

    def _parse_device(self,device):
        if not isinstance(device,dict) or set(device)!=set(SIGNALS)|{'fingerprintHash'}:
            raise ServiceError('INVALID_DEVICE_SIGNALS')
        for k in (*SIGNALS,'fingerprintHash'):
            if not isinstance(device.get(k),str) or not HASH_RE.fullmatch(device[k]):
                raise ServiceError('INVALID_DEVICE_SIGNALS')
        canonical=json.dumps({k:device[k] for k in sorted(SIGNALS)},sort_keys=True,separators=(',',':'))
        calculated=hashlib.sha256(canonical.encode('utf8')).hexdigest()
        if not hmac.compare_digest(calculated,device['fingerprintHash']):
            raise ServiceError('INVALID_DEVICE_FINGERPRINT')
        return calculated, device['installIdHash'],hashlib.sha256(canonical.encode('utf8')).hexdigest()

    def _risk(self,db,account_id,device,ip,integrity='unknown'):
        _,installation,_=self._parse_device(device)
        row=db.execute('SELECT device_id,last_geo_region FROM trusted_device WHERE account_id=? AND install_id_hash=? '
                        'AND revoked_at IS NULL',(account_id,installation)).fetchone()
        region=self.geoip.region_for_ip(ip) # server-side, may be None when provider not configured
        last_region=row['last_geo_region'] if row else None
        if not last_region:
            latest=db.execute('SELECT last_geo_region FROM trusted_device WHERE account_id=? '
                              'AND last_geo_region IS NOT NULL AND revoked_at IS NULL '
                              'ORDER BY last_seen_at DESC LIMIT 1',(account_id,)).fetchone()
            last_region=latest['last_geo_region'] if latest else None
        changed_geo=bool(last_region and region and last_region!=region)
        # Self-reported compromise can escalate, never downgrade. Reliable platform attestation is future work.
        compromised=(integrity=='compromised')
        if changed_geo and compromised: level='high'
        elif row is None or changed_geo or compromised: level='medium'
        else: level='low'
        return level, (row['device_id'] if row else None), region

    def _bind_verified_device(self,db,account_id,device,region):
        fp,install,signals=self._parse_device(device); now=self.now()
        row=db.execute('SELECT device_id FROM trusted_device WHERE account_id=? AND install_id_hash=?',
                       (account_id,install)).fetchone()
        if row:
            device_id=row['device_id']
            db.execute('UPDATE trusted_device SET fingerprint_hash=?,signals_hash=?,revoked_at=NULL,last_seen_at=?,'
                       'last_geo_region=COALESCE(?,last_geo_region),trusted_at=? WHERE device_id=?',
                       (fp,signals,now,region,now,device_id))
        else:
            device_id=str(uuid.uuid4())
            db.execute('INSERT INTO trusted_device(device_id,account_id,fingerprint_hash,install_id_hash,signals_hash,'
                       'trusted_at,last_seen_at,last_geo_region) VALUES (?,?,?,?,?,?,?,?)',
                       (device_id,account_id,fp,install,signals,now,now,region))
        return device_id

    def _security_event(self,db,account_id,kind,device_id,level):
        now=self.now()
        if kind=='blocked_high_risk_login':
            recent=db.execute('SELECT 1 FROM security_event WHERE account_id=? AND kind=? AND created_at>? LIMIT 1',
                              (account_id,kind,now-3600000)).fetchone()
            if recent: return
        event_id=str(uuid.uuid4())
        db.execute('INSERT INTO security_event(event_id,account_id,kind,device_id,risk_level,details_json,created_at) '
                   'VALUES (?,?,?,?,?,?,?)',(event_id,account_id,kind,device_id,level,'{}',now))
        db.execute('INSERT INTO security_sms_outbox(event_id,account_id,kind,updated_at) VALUES (?,?,?,?)',
                   (event_id,account_id,kind,now))

    def phone_login(self,phone,code,device,ip,integrity='unknown'):
        phone=self.phone(phone); self._parse_device(device)
        if integrity not in ('unknown','compromised'): raise ServiceError('INVALID_REQUEST')
        with self.txn() as db:
            row=db.execute('SELECT account_id FROM account_phone WHERE phone_lookup_hash=?',
                           (self.phone_digest(phone),)).fetchone()
            if not row: raise ServiceError('INVALID_VERIFICATION',403)
            aid=row['account_id']; self._require_account(db,aid)
            level,old_device,region=self._risk(db,aid,device,ip,integrity)
            blocked=level=='high'
            if blocked:
                # Persist anomaly alert, but do not consume SMS OTP or create session.
                self._security_event(db,aid,'blocked_high_risk_login',old_device,level)
                auth=False
            else:
                valid=self._consume_otp(db,'login',phone,code,None)
                if not valid: auth=False
                else:
                    auth=True
                    did=self._bind_verified_device(db,aid,device,region)
                    tokens=self._make_tokens(db,aid,did)
                    if not old_device or level!='low':
                        self._security_event(db,aid,'new_device_login' if not old_device else 'unusual_login',did,level)
        if blocked: raise ServiceError('REVIEW_REQUIRED',403)
        if not auth: raise ServiceError('INVALID_VERIFICATION',403)
        return {'riskLevel':level,'deviceId':did,**tokens}

    def bind_device(self,account_id,phone,code,device,ip,integrity='unknown'):
        phone=self.phone(phone); self._parse_device(device)
        with self.txn() as db:
            self._require_account(db,account_id)
            owner=db.execute('SELECT phone_lookup_hash FROM account_phone WHERE account_id=?',(account_id,)).fetchone()
            if not owner or owner['phone_lookup_hash']!=self.phone_digest(phone): raise ServiceError('PHONE_NOT_BOUND',403)
            level,old_device,region=self._risk(db,account_id,device,ip,integrity)
            if level=='high': raise ServiceError('REVIEW_REQUIRED',403)
            valid=self._consume_otp(db,'device_bind',phone,code,account_id)
            if not valid: auth=False
            else:
                auth=True
                did=self._bind_verified_device(db,account_id,device,region)
                tokens=self._make_tokens(db,account_id,did)
                if not old_device: self._security_event(db,account_id,'device_bound',did,level)
        if not auth: raise ServiceError('INVALID_VERIFICATION',403)
        return {'deviceId':did,'riskLevel':level,**tokens}

    def refresh(self,refresh_token,device,ip,integrity='unknown'):
        self._parse_device(device)
        if not isinstance(refresh_token,str) or len(refresh_token)<32:
            raise ServiceError('AUTH_REQUIRED',401)
        with self.txn() as db:
            row=db.execute('SELECT * FROM auth_session WHERE refresh_token_hash=? AND revoked_at IS NULL '
                           'AND refresh_expires_at>?',(self.digest('refresh',refresh_token),self.now())).fetchone()
            if not row or not row['device_id']: raise ServiceError('AUTH_REQUIRED',401)
            self._require_account(db,row['account_id'])
            trusted=db.execute('SELECT * FROM trusted_device WHERE device_id=? AND account_id=? AND revoked_at IS NULL',
                               (row['device_id'],row['account_id'])).fetchone()
            if not trusted or not hmac.compare_digest(trusted['install_id_hash'],device['installIdHash']):
                raise ServiceError('DEVICE_REVERIFY_REQUIRED',403)
            level,device_id,region=self._risk(db,row['account_id'],device,ip,integrity)
            if level=='high': raise ServiceError('REVIEW_REQUIRED',403)
            if level!='low': raise ServiceError('DEVICE_REVERIFY_REQUIRED',403)
            now=self.now();new_access=secrets.token_urlsafe(48);new_refresh=secrets.token_urlsafe(48)
            db.execute('UPDATE auth_session SET access_token_hash=?,refresh_token_hash=?,access_expires_at=?, '
                       'refresh_expires_at=? WHERE session_id=?',
                       (self.digest('access',new_access),self.digest('refresh',new_refresh),
                        now+ACCESS_TTL_MS,now+REFRESH_TTL_MS,row['session_id']))
            db.execute('UPDATE trusted_device SET last_seen_at=?,last_geo_region=COALESCE(?,last_geo_region) '
                       'WHERE device_id=?',(now,region,device_id))
            return {'accessToken':new_access,'refreshToken':new_refresh,'expiresInSec':900,
                    'refreshExpiresInSec':REFRESH_TTL_MS//1000,'riskLevel':level}

    def list_devices(self,account_id):
        with self.read_db() as db:
            rows=db.execute('SELECT device_id,trusted_at,last_seen_at,revoked_at FROM trusted_device '
                            'WHERE account_id=? ORDER BY trusted_at DESC',(account_id,))
            return [{'deviceId':r['device_id'],'trustedAt':r['trusted_at'],
                     'lastSeenAt':r['last_seen_at'],'revoked':r['revoked_at'] is not None} for r in rows]

    def revoke_device(self,account_id,device_id):
        if not isinstance(device_id,str) or len(device_id)>64: raise ServiceError('INVALID_REQUEST')
        with self.txn() as db:
            now=self.now()
            changed=db.execute('UPDATE trusted_device SET revoked_at=? WHERE device_id=? AND account_id=? '
                               'AND revoked_at IS NULL',(now,device_id,account_id)).rowcount
            if not changed: raise ServiceError('DEVICE_NOT_FOUND',404)
            db.execute('UPDATE auth_session SET revoked_at=? WHERE account_id=? AND device_id=? AND revoked_at IS NULL',
                       (now,account_id,device_id))
            return {'revoked':True}

    def dispatch_alerts(self,limit=20):
        """At-least-once worker: claim pending outbox rows before calling SMS provider.

        Crash recovery for stuck 'sending' rows needs a scheduled lease repair job.
        """
        with self.txn() as db:
            queue=[dict(r) for r in db.execute("SELECT o.event_id,o.kind,p.phone_ciphertext FROM security_sms_outbox o "
               "JOIN account_phone p ON p.account_id=o.account_id "
               "WHERE o.delivery_state='pending' ORDER BY o.updated_at LIMIT ?",(limit,))]
            for row in queue:
                db.execute("UPDATE security_sms_outbox SET delivery_state='sending',attempts=attempts+1,updated_at=? "
                           "WHERE event_id=? AND delivery_state='pending'",(self.now(),row['event_id']))
        sent=0
        for row in queue:
            try:
                phone=self.cfg.fernet.decrypt(row['phone_ciphertext'].encode('ascii')).decode('ascii')
                self.sms.send_alert(phone,row['kind'])
            except Exception:
                with self.txn() as db:
                    db.execute("UPDATE security_sms_outbox SET delivery_state='pending',updated_at=? "
                               "WHERE event_id=? AND delivery_state='sending'",(self.now(),row['event_id']))
                continue
            with self.txn() as db:
                db.execute("UPDATE security_sms_outbox SET delivery_state='sent',updated_at=? "
                           "WHERE event_id=? AND delivery_state='sending'",(self.now(),row['event_id']))
            sent+=1
        return sent

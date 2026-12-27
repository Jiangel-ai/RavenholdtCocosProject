"""A01-02 candidate account lifecycle, realm-bound SQLite, loopback only.
No real delivery provider, public deployment or destructive deletion worker.
"""
from __future__ import annotations
import hmac
import re
import secrets
import uuid
from typing import Protocol

from .realm_boundary import RealmService
from .service import ServiceError, OTP_TTL_MS, OTP_COOLDOWN_MS, OTP_MAX_ATTEMPTS

# Explicit candidate policy: ASCII mailbox, case-insensitive, no alias folding.
EMAIL = re.compile(r"[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", re.ASCII)
FRESH_MS = 5 * 60 * 1000
HOUR = 3600000
SCHEMA = (
    '''CREATE TABLE IF NOT EXISTS rh_account_email (
        account_id INTEGER PRIMARY KEY REFERENCES account(account_id),
        lookup_hash TEXT NOT NULL UNIQUE, ciphertext BLOB NOT NULL, verified_at INTEGER NOT NULL)''',
    '''CREATE TABLE IF NOT EXISTS rh_account_challenge (
        challenge_id TEXT PRIMARY KEY, channel TEXT NOT NULL CHECK(channel IN ('email','phone')),
        purpose TEXT NOT NULL CHECK(purpose IN ('register','login','bind')),
        lookup_hash TEXT NOT NULL, ip_hash TEXT NOT NULL, target_session TEXT REFERENCES auth_session(session_id),
        digest TEXT NOT NULL, issued_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5), consumed_at INTEGER,
        delivery TEXT NOT NULL CHECK(delivery IN ('pending','sent','failed')))''',
    'CREATE INDEX IF NOT EXISTS rh_challenge_target_time ON rh_account_challenge(channel,lookup_hash,issued_at)',
    'CREATE INDEX IF NOT EXISTS rh_challenge_ip_time ON rh_account_challenge(ip_hash,issued_at)',
    '''CREATE TABLE IF NOT EXISTS rh_verified_session (
        session_id TEXT PRIMARY KEY REFERENCES auth_session(session_id), verified_at INTEGER NOT NULL)''',
    '''CREATE TABLE IF NOT EXISTS rh_account_closure (
        account_id INTEGER PRIMARY KEY REFERENCES account(account_id),
        requested_at INTEGER NOT NULL, cancelled_at INTEGER)''',
    '''CREATE TABLE IF NOT EXISTS rh_account_audit (
        event_id TEXT PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES account(account_id),
        kind TEXT NOT NULL, created_at INTEGER NOT NULL)''',
)

class ContactCodeDelivery(Protocol):
    """Provider port: deliver the exact one-time code or raise; never return it to HTTP callers.

    A real adapter must use approved templates, region-specific credentials, bounded network
    timeouts and safe logging. Treat the code and address as sensitive. No delivery bypass.
    """
    def send_code(self, address: str, code: str, purpose: str) -> None: ...

class DisabledEmail:
    def send_code(self, address, code, purpose):
        raise RuntimeError('Email provider not configured')

class AccountService(RealmService):
    def __init__(self, realm, cfg, sms_provider, email_provider: ContactCodeDelivery | None = None, **kwargs):
        super().__init__(realm, cfg, sms_provider, **kwargs)
        self.email = email_provider if email_provider is not None else DisabledEmail()

    def setup(self, *args, **kwargs):
        super().setup(*args, **kwargs)
        with self.txn() as db:
            for ddl in SCHEMA:
                db.execute(ddl)

    def _contact(self, channel, identifier):
        if channel == 'phone':
            value = self.phone(identifier)
            return value, self.phone_digest(value)
        if channel != 'email' or not isinstance(identifier, str) or not identifier.isascii() or any(ord(c)<32 or ord(c)==127 for c in identifier):
            raise ServiceError('INVALID_CONTACT')
        value = identifier.strip().lower()
        if len(value) > 254 or len(value.split('@')[0]) > 64 or not EMAIL.fullmatch(value):
            raise ServiceError('INVALID_CONTACT')
        return value, self.digest('email-lookup', value)

    def _session(self, db, token, fresh=False):
        if not isinstance(token, str) or not 32 <= len(token) <= 256:
            raise ServiceError('AUTH_REQUIRED', 401)
        row = db.execute('''SELECT s.*,v.verified_at FROM auth_session s
            JOIN account a ON a.account_id=s.account_id
            LEFT JOIN rh_verified_session v ON v.session_id=s.session_id
            WHERE s.access_token_hash=? AND s.revoked_at IS NULL AND s.access_expires_at>?
            AND a.status=1''', (self.digest('access', token), self.now())).fetchone()
        if row is None:
            raise ServiceError('AUTH_REQUIRED', 401)
        if fresh and (row['verified_at'] is None or self.now()-row['verified_at'] >= FRESH_MS):
            raise ServiceError('RECENT_VERIFICATION_REQUIRED', 403)
        return row

    def _audit(self, db, aid, kind):
        db.execute('INSERT INTO rh_account_audit VALUES(?,?,?,?)', (str(uuid.uuid4()), aid, kind, self.now()))

    def _owner(self, db, channel, key):
        sql = ('SELECT account_id FROM account_phone WHERE phone_lookup_hash=?' if channel == 'phone'
               else 'SELECT account_id FROM rh_account_email WHERE lookup_hash=?')
        row = db.execute(sql, (key,)).fetchone()
        return row['account_id'] if row else None

    def _store_contact(self, db, aid, channel, value, key):
        cipher = self.cfg.fernet.encrypt(value.encode('ascii'))
        now = self.now()
        if channel == 'phone':
            db.execute('INSERT INTO account_phone VALUES(?,?,?,?,?,?)',
                       (aid, key, cipher.decode('ascii'), value[-4:], now, now))
        else:
            db.execute('INSERT INTO rh_account_email VALUES(?,?,?,?)', (aid, key, cipher, now))

    def request_challenge(self, channel, purpose, identifier, ip, token=None):
        if purpose not in ('register','login','bind'):
            raise ServiceError('INVALID_PURPOSE')
        value, key = self._contact(channel, identifier)
        now = self.now(); ip_hash = self.digest('account-ip', str(ip))
        cid = str(uuid.uuid4()); code = f'{secrets.randbelow(1000000):06d}'
        with self.txn() as db:
            sid = self._session(db, token, fresh=True)['session_id'] if purpose == 'bind' else None
            counts = db.execute('''SELECT count(*) AS n,max(issued_at) AS latest FROM rh_account_challenge
                WHERE channel=? AND lookup_hash=? AND issued_at>?''', (channel,key,now-HOUR)).fetchone()
            if counts['latest'] is not None and now-counts['latest'] < OTP_COOLDOWN_MS:
                raise ServiceError('OTP_COOLDOWN',429)
            if counts['n'] >= 5 or db.execute('SELECT count(*) FROM rh_account_challenge WHERE ip_hash=? AND issued_at>?',
                                               (ip_hash, now-HOUR)).fetchone()[0] >= 20:
                raise ServiceError('RATE_LIMITED',429)
            # Invalidate older challenges even across purposes; failed delivery counts toward limits.
            db.execute('UPDATE rh_account_challenge SET consumed_at=? WHERE channel=? AND lookup_hash=? AND consumed_at IS NULL',
                       (now,channel,key))
            digest = self.digest('account-otp', f'{channel}:{purpose}:{key}:{cid}:{code}')
            db.execute('''INSERT INTO rh_account_challenge(challenge_id,channel,purpose,lookup_hash,ip_hash,target_session,
                digest,issued_at,expires_at,delivery) VALUES(?,?,?,?,?,?,?,?,?,'pending')''',
                (cid,channel,purpose,key,ip_hash,sid,digest,now,now+OTP_TTL_MS))
        try:
            (self.sms if channel == 'phone' else self.email).send_code(value,code,purpose)
        except Exception:
            with self.txn() as db:
                db.execute("UPDATE rh_account_challenge SET delivery='failed' WHERE challenge_id=?",(cid,))
            raise ServiceError('CONTACT_DELIVERY_UNAVAILABLE',503) from None
        with self.txn() as db:
            db.execute("UPDATE rh_account_challenge SET delivery='sent' WHERE challenge_id=?",(cid,))
        return {'challengeId':cid,'accepted':True,'expiresInSec':300,'retryAfterSec':60}

    def verify_challenge(self, channel, purpose, identifier, challenge_id, code, device, ip, token=None, integrity='unknown'):
        value, key = self._contact(channel, identifier)
        if purpose not in ('register','login','bind') or not isinstance(challenge_id,str) or len(challenge_id)>64:
            raise ServiceError('INVALID_REQUEST')
        if not isinstance(code,str) or not re.fullmatch('[0-9]{6}',code):
            raise ServiceError('INVALID_VERIFICATION',403)
        if purpose != 'bind':
            self._parse_device(device)
            if integrity not in ('unknown','compromised'):
                raise ServiceError('INVALID_REQUEST')
        error = 'INVALID_VERIFICATION'; result = None
        with self.txn() as db:
            session = self._session(db, token, fresh=True) if purpose == 'bind' else None
            sid = session['session_id'] if session else None
            now = self.now()
            row = db.execute('SELECT * FROM rh_account_challenge WHERE challenge_id=?',(challenge_id,)).fetchone()
            if (not row or row['channel']!=channel or row['purpose']!=purpose or row['lookup_hash']!=key or
                row['target_session']!=sid or row['delivery']!='sent' or row['consumed_at'] is not None or
                row['expires_at']<=now or row['attempts']>=OTP_MAX_ATTEMPTS):
                raise ServiceError('INVALID_VERIFICATION',403)
            expected = self.digest('account-otp',f'{channel}:{purpose}:{key}:{challenge_id}:{code}')
            if not hmac.compare_digest(expected,row['digest']):
                db.execute('UPDATE rh_account_challenge SET attempts=attempts+1 WHERE challenge_id=?',(challenge_id,))
            else:
                # Consume successful proof even if the requested business operation cannot proceed.
                db.execute('UPDATE rh_account_challenge SET consumed_at=? WHERE challenge_id=?',(now,challenge_id))
                owner = self._owner(db,channel,key)
                if purpose == 'bind':
                    aid = session['account_id']
                    table = 'account_phone' if channel=='phone' else 'rh_account_email'
                    existing = db.execute(f'SELECT 1 FROM {table} WHERE account_id=?',(aid,)).fetchone()
                    if owner == aid:
                        result = {'bound':True,'channel':channel}
                    elif owner is not None or existing:
                        error = 'CONTACT_BIND_CONFLICT'
                    else:
                        self._store_contact(db,aid,channel,value,key)
                        self._revision_if_bootstrapped(db,aid)
                        self._audit(db,aid,'bind_'+channel)
                        result = {'bound':True,'channel':channel}
                elif purpose == 'register' and owner is not None:
                    error = 'CONTACT_REGISTER_CONFLICT'
                elif purpose == 'login' and owner is None:
                    error = 'INVALID_VERIFICATION'
                else:
                    aid = owner
                    if aid is None:
                        aid = db.execute('INSERT INTO account(status,created_at,updated_at) VALUES(1,?,?)',(now,now)).lastrowid
                        self._store_contact(db,aid,channel,value,key)
                    enabled = db.execute('SELECT status FROM account WHERE account_id=?',(aid,)).fetchone()[0] == 1
                    level, _, region = self._risk(db,aid,device,ip,integrity)
                    if not enabled:
                        error = 'INVALID_VERIFICATION'
                    elif level == 'high':
                        error = 'REVIEW_REQUIRED'
                        self._audit(db,aid,'blocked_login')
                    else:
                        did = self._bind_verified_device(db,aid,device,region)
                        # Keep other devices; replace old credentials for this installation.
                        db.execute('UPDATE auth_session SET revoked_at=? WHERE account_id=? AND device_id=? AND revoked_at IS NULL',(now,aid,did))
                        tokens = self._make_tokens(db,aid,did)
                        sid = db.execute('SELECT session_id FROM auth_session WHERE access_token_hash=?',
                                         (self.digest('access',tokens['accessToken']),)).fetchone()[0]
                        db.execute('INSERT INTO rh_verified_session VALUES(?,?)',(sid,now))
                        self._audit(db,aid,purpose+'_'+channel)
                        result = {'deviceId':did,'riskLevel':level,**tokens}
        if result is None:
            raise ServiceError(error,409 if error.endswith('CONFLICT') else 403)
        return result

    def account_status(self, token):
        with self.read_db() as db:
            s = self._session(db,token); aid=s['account_id']
            phone = db.execute('SELECT phone_last4 FROM account_phone WHERE account_id=?',(aid,)).fetchone()
            email = db.execute('SELECT 1 FROM rh_account_email WHERE account_id=?',(aid,)).fetchone()
            closure = db.execute('SELECT requested_at,cancelled_at FROM rh_account_closure WHERE account_id=?',(aid,)).fetchone()
            return {'realmId':self.realm.id,'phoneBound':bool(phone),'maskedPhone':'****'+phone[0] if phone else None,
                    'emailBound':bool(email),'closureRequested':bool(closure and closure['cancelled_at'] is None)}

    def logout(self, token, all_devices=False):
        with self.txn() as db:
            s=self._session(db,token,fresh=all_devices)
            column, value = ('account_id',s['account_id']) if all_devices else ('session_id',s['session_id'])
            db.execute(f'UPDATE auth_session SET revoked_at=? WHERE {column}=? AND revoked_at IS NULL',(self.now(),value))
            self._audit(db,s['account_id'],'logout_all' if all_devices else 'logout')
        return {'revoked':True}

    def closure(self, token, cancel=False):
        # Request workflow only. No implicit disable, deletion or asset movement.
        with self.txn() as db:
            aid=self._session(db,token,fresh=True)['account_id']; now=self.now()
            row=db.execute('SELECT * FROM rh_account_closure WHERE account_id=?',(aid,)).fetchone()
            pending=bool(row and row['cancelled_at'] is None)
            if cancel and pending:
                db.execute('UPDATE rh_account_closure SET cancelled_at=? WHERE account_id=?',(now,aid))
                self._audit(db,aid,'closure_cancel')
            elif not cancel and not pending:
                db.execute('INSERT INTO rh_account_closure VALUES(?,?,NULL) ON CONFLICT(account_id) DO UPDATE SET requested_at=excluded.requested_at,cancelled_at=NULL',(aid,now))
                self._audit(db,aid,'closure_request')
        return {'closureRequested':not cancel,'deletionPerformed':False}

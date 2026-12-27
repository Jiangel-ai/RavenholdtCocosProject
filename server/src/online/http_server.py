"""Ravenholdt P1-B1 local identity HTTP server.

Standalone listener on 127.0.0.1 only. Do not expose this demo HTTP server publicly.
"""
import argparse
import json
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse
from .service import Config, OnlineService, ServiceError
from .providers import create_provider

SRC = Path(__file__).resolve().parents[1]
ROOT = SRC.parents[1]
DDL_BASE = SRC / 'db' / 'sqlite_schema.sql'
DDL_P1A = SRC / 'db' / 'p1a_sqlite.sql'
DDL_P1B = SRC / 'db' / 'p1b_identity_sqlite.sql'
DDL_P1B2 = SRC / 'db' / 'p1b2_fortress_sqlite.sql'
DDL_P1B2C = SRC / 'db' / 'p1b2c_content_sqlite.sql'
DDL_P2 = SRC / 'db' / 'p2_battle_sqlite.sql'
DDL_P3_HERO = SRC / 'db' / 'p3_hero_global_sqlite.sql'
BATTLE_CONTENT = ROOT / 'assets' / 'resources' / 'v11packs' / 'playtest-tactical.json'
BATTLE_MANIFEST = SRC / 'battle' / 'scenarios.dev.json'
CONTENT = ROOT / 'assets' / 'resources' / 'fortress' / 'fortress_content.json'
HOTSPOTS = ROOT / 'assets' / 'resources' / 'fortress' / 'hotspots.json'
STORY_CATALOG = ROOT / 'assets' / 'resources' / 'story' / 'story_catalog.json'

# New identity error codes are provisional and require P1 contract freeze.
# Keep integer code envelopes compatible with P1-A and FortressContracts.
ERROR_CODE_MAP = {
    'AUTH_REQUIRED':1001, 'ACCOUNT_DISABLED':1101,
    'INVALID_CONTACT':1120, 'RECENT_VERIFICATION_REQUIRED':1121,
    'CONTACT_BIND_CONFLICT':1122, 'CONTACT_REGISTER_CONFLICT':1123,
    'CONTACT_DELIVERY_UNAVAILABLE':5302,
    'INVALID_PHONE':1102, 'INVALID_VERIFICATION':1103,
    'PHONE_ALREADY_BOUND':1104, 'DEVICE_REVERIFY_REQUIRED':1105,
    'REVIEW_REQUIRED':1106, 'PHONE_NOT_BOUND':1107,
    'PHONE_CHANGE_REQUIRES_SEPARATE_FLOW':1108,
    'PLAYER_NOT_BOOTSTRAPPED':1109, 'DEVICE_NOT_FOUND':1110,
    'INVALID_DEVICE_SIGNALS':1111, 'INVALID_DEVICE_FINGERPRINT':1112,
    'INVALID_PURPOSE':1113, 'OTP_COOLDOWN':3002, 'RATE_LIMITED':3002,
    'INVALID_REQUEST':3003, 'INVALID_JSON':3003, 'IDENTITY_FROM_TOKEN_ONLY':3003,
    'REQUEST_TOO_LARGE':3003, 'NOT_FOUND':3404,
    'LOGIN_SDK_NOT_CONFIGURED':5101, 'PASSWORD_SDK_NOT_CONFIGURED':5102,
    'FORTRESS_TXN_NOT_IMPLEMENTED':5103,
    'FEATURE_LOCKED':2006, 'FORTRESS_NOT_INITIALIZED':5104,
    'FORTRESS_ALREADY_INITIALIZED':5105, 'CONFLICT_VERSION':3001,
    'BATTLE_SCENARIO_UNKNOWN':4404, 'BATTLE_NOT_FOUND':4404,
    'BATTLE_ALREADY_ACTIVE':4409, 'BATTLE_NOT_ACTIVE':4409,
    'BATTLE_STEP_CONFLICT':4410, 'BATTLE_ILLEGAL_ACTION':4411,
    'BATTLE_NOT_FINISHED':4412, 'BATTLE_ROSTER_NOT_OWNED':4413,
    'BATTLE_STORY_LOCKED':4414, 'BATTLE_CONTENT_CHANGED':4415,
    'BATTLE_IDEMPOTENCY_CONFLICT':4416, 'BATTLE_INVALID_REQUEST_ID':4417,
    'BATTLE_TOO_MANY_ACTIONS':4418, 'BATTLE_ENGINE_CHANGED':4419, 'BATTLE_ENGINE_UNAVAILABLE':5501,
    'BATTLE_FORTRESS_REWARD_LOCKED':4420,
    'BATTLE_PREVIEW_POLICY_INVALID':4421, 'HERO_TEMPLATE_UNREVIEWED':4422,
    'HERO_LOADOUT_LOCKED':4423, 'HERO_SKILL_DATA_INVALID':4424, 'HERO_SKILL_LOADOUT_INVALID':4425,
    'STORY_NODE_LOCKED':4503, 'STORY_NODE_UNKNOWN':4504,
    'GACHA_INVALID_REQUEST':4700, 'GACHA_POOL_UNKNOWN':4701, 'GACHA_DRAW_COUNT_INVALID':4702,
    'GACHA_INSUFFICIENT_TICKETS':4703, 'GACHA_IDEMPOTENCY_CONFLICT':4704,
    'GACHA_RECEIPT_NOT_FOUND':4705,
    'CONTENT_VERSION_MISMATCH':1002,'IDEMPOTENCY_KEY_REUSED':2023, 'SMS_DELIVERY_UNAVAILABLE':5301,
}

class Handler(BaseHTTPRequestHandler):
    service=None
    protocol_version='HTTP/1.1'
    allowed_dev_cors_origin=None
    def log_message(self,fmt,*args):
        # Do not log sensitive tokens, phone or OTP; production requires safe structured logging.
        pass
    def _maybe_cors(self):
        origin=self.headers.get('Origin','')
        if origin and origin==self.allowed_dev_cors_origin:
            self.send_header('Access-Control-Allow-Origin',origin)
            self.send_header('Vary','Origin')
    def do_OPTIONS(self):
        origin=self.headers.get('Origin','')
        if not self.allowed_dev_cors_origin or origin!=self.allowed_dev_cors_origin:
            self.send_response(403)
            self.send_header('Content-Length','0')
            self.end_headers()
            return
        self.send_response(204)
        self._maybe_cors()
        self.send_header('Access-Control-Allow-Methods','GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers','Authorization, Content-Type')
        self.send_header('Access-Control-Max-Age','600')
        self.send_header('Content-Length','0')
        self.end_headers()
    def _json(self,status,data):
        payload=json.dumps(data,ensure_ascii=False,separators=(',',':')).encode('utf8')
        self.send_response(status)
        self.send_header('Content-Type','application/json; charset=utf-8')
        self._maybe_cors()
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Content-Length',str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)
    def _read(self, max_bytes=4096):
        try: length=int(self.headers.get('Content-Length','0'))
        except ValueError: raise ServiceError('INVALID_REQUEST')
        if length<0 or length>max_bytes: raise ServiceError('REQUEST_TOO_LARGE',413)
        raw=self.rfile.read(length) if length else b'{}'
        try: body=json.loads(raw)
        except (ValueError,UnicodeDecodeError): raise ServiceError('INVALID_JSON')
        if not isinstance(body,dict): raise ServiceError('INVALID_JSON')
        return body
    def _account(self):
        auth=self.headers.get('Authorization','')
        if not auth.startswith('Bearer '): raise ServiceError('AUTH_REQUIRED',401)
        return self.service.verify_access(auth[7:])
    def _result(self, method):
        path=urlparse(self.path).path
        body=self._read() if method=='POST' else {}
        s=self.service
        # Always reject any externally supplied playerId/accountId on new API.
        if 'playerId' in body or 'accountId' in body: raise ServiceError('IDENTITY_FROM_TOKEN_ONLY',400)
        ip=self.client_address[0]  # Never trust X-Forwarded-For in this standalone server.
        if (method,path)==('POST','/v1/dev/test-login'):
            return 200,s.dev_login(body.get('provider'),body.get('subject'))
        if (method,path)==('POST','/v1/auth/sdk/exchange'):
            raise ServiceError('LOGIN_SDK_NOT_CONFIGURED',501)
        if (method,path)==('POST','/v1/auth/sms/request'):
            purpose=body.get('purpose')
            aid=self._account() if purpose in ('bind','device_bind') else None
            return 202,s.issue_otp(purpose,body.get('phoneE164'),ip,aid)
        if (method,path)==('POST','/v1/account/phone/bind'):
            return 200,s.bind_phone(self._account(),body.get('phoneE164'),body.get('code'))
        if (method,path)==('POST','/v1/auth/phone/login'):
            return 200,s.phone_login(body.get('phoneE164'),body.get('code'),body.get('device'),ip,
                                     body.get('integrity','unknown'))
        if (method,path)==('POST','/v1/account/device/bind'):
            return 200,s.bind_device(self._account(),body.get('phoneE164'),body.get('code'),
                                     body.get('device'),ip,body.get('integrity','unknown'))
        if (method,path)==('POST','/v1/auth/session/refresh'):
            return 200,s.refresh(body.get('refreshToken'),body.get('device'),ip,body.get('integrity','unknown'))
        if (method,path)==('GET','/v1/account/device/list'):
            return 200,{'devices':s.list_devices(self._account())}
        if (method,path)==('POST','/v1/account/device/revoke'):
            return 200,s.revoke_device(self._account(),body.get('deviceId'))
        if (method,path)==('POST','/v1/player/bootstrap'):
            return 200,s.bootstrap(self._account())
        if (method,path)==('GET','/v1/player/state'):
            return 200,s.player_state(self._account())
        if (method,path)==('GET','/v1/heroes/roster'):
            return 200,s.hero_roster(self._account())
        if (method,path)==('POST','/v1/auth/password/reset/confirm'):
            raise ServiceError('PASSWORD_SDK_NOT_CONFIGURED',501)
        if (method,path)==('GET','/v1/story/catalog'):
            return 200,s.story_repo.catalog_for(self._account())
        if (method,path)==('POST','/v1/story/authorize'):
            if set(body)!={'nodeId'}: raise ServiceError('INVALID_REQUEST')
            return 200,s.story_repo.authorize(self._account(),body['nodeId'])
        if path.startswith('/v1/dev113/training/'):
            account=self._account();repo=s.dev113_training_repo
            if repo is None or not s.cfg.allow_test_auth:raise ServiceError('NOT_FOUND',404)
            prefix='/v1/dev113/training'
            if method=='GET' and path==prefix+'/active':return 200,repo.active(account)
            routes={prefix+'/presentation-sync':repo.presentation_sync,prefix+'/entry':repo.entry,prefix+'/action':repo.action,prefix+'/settle':repo.settle,prefix+'/forfeit':repo.forfeit,
                    prefix+'/migrate-skills':repo.migrate_skills,prefix+'/equip-skills':repo.equip_skills}
            if method!='POST' or path not in routes:raise ServiceError('NOT_FOUND',404)
            return 200,routes[path](account,body)
        if path.startswith('/v1/dev113/'):
            account=self._account();repo=s.dev113_repo
            if repo is None or not s.cfg.allow_test_auth:raise ServiceError('NOT_FOUND',404)
            if (method,path)==('GET','/v1/dev113/battle/active'):return 200,repo.active(account)
            routes={'/v1/dev113/battle/presentation-sync':repo.presentation_sync,'/v1/dev113/battle/entry':repo.entry,'/v1/dev113/battle/action':repo.action,'/v1/dev113/battle/settle':repo.settle,'/v1/dev113/battle/forfeit':repo.forfeit}
            if method!='POST' or path not in routes:raise ServiceError('NOT_FOUND',404)
            return 200,routes[path](account,body)
        if path.startswith('/v1/dev112/'):
            account=self._account()
            repo=s.dev112_repo
            if repo is None or not s.cfg.allow_test_auth:raise ServiceError('NOT_FOUND',404)
            routes={('POST','/v1/dev112/battle/presentation-sync'):repo.presentation_sync,('POST','/v1/dev112/battle/entry'):repo.entry,
                    ('POST','/v1/dev112/battle/action'):repo.action,
                    ('POST','/v1/dev112/battle/settle'):repo.settle,
                    ('POST','/v1/dev112/battle/forfeit'):repo.forfeit,
                    ('POST','/v1/dev112/heroes/migrate-skills'):repo.migrate_skills,
                    ('POST','/v1/dev112/heroes/equip-skills'):repo.equip_skills}
            if (method,path)==('GET','/v1/dev112/battle/active'):return 200,repo.active(account)
            handler=routes.get((method,path))
            if handler is None:raise ServiceError('NOT_FOUND',404)
            return 200,handler(account,body)
        if (method,path)==('POST','/v1/battle/presentation-sync'):
            if s.battle_repo is None: raise ServiceError('BATTLE_ENGINE_UNAVAILABLE',503)
            return 200,s.battle_repo.presentation_sync(self._account(),body)
        if (method,path)==('POST','/v1/battle/entry'):
            if s.battle_repo is None: raise ServiceError('BATTLE_ENGINE_UNAVAILABLE',503)
            return 200,s.battle_repo.entry(self._account(),body)
        if (method,path)==('POST','/v1/battle/action'):
            if s.battle_repo is None: raise ServiceError('BATTLE_ENGINE_UNAVAILABLE',503)
            return 200,s.battle_repo.action(self._account(),body)
        if (method,path)==('POST','/v1/battle/settle'):
            if s.battle_repo is None: raise ServiceError('BATTLE_ENGINE_UNAVAILABLE',503)
            return 200,s.battle_repo.settle(self._account(),body)
        if (method,path)==('POST','/v1/battle/forfeit'):
            if s.battle_repo is None: raise ServiceError('BATTLE_ENGINE_UNAVAILABLE',503)
            return 200,s.battle_repo.forfeit(self._account(),body)
        if (method,path)==('GET','/v1/battle/active'):
            if s.battle_repo is None: raise ServiceError('BATTLE_ENGINE_UNAVAILABLE',503)
            return 200,s.battle_repo.active(self._account())
        if (method,path)==('GET','/v1/fortress/catalog'):
            if s.fortress_repo is None: raise ServiceError('FORTRESS_TXN_NOT_IMPLEMENTED',501)
            return 200,s.fortress_repo.catalog(self._account())
        if (method,path)==('GET','/v1/fortress/snapshot'):
            if s.fortress_repo is None: raise ServiceError('FORTRESS_TXN_NOT_IMPLEMENTED',501)
            return 200,s.fortress_repo.snapshot(self._account())
        if method=='POST' and path.startswith('/v1/fortress/'):
            if s.fortress_repo is None: raise ServiceError('FORTRESS_TXN_NOT_IMPLEMENTED',501)
            ack=s.fortress_repo.write(self._account(),path,body)
            from .fortress_repo import ERROR_TO_HTTP
            return (200 if ack['code']==0 else ERROR_TO_HTTP.get(ack['code'],409)),ack
        raise ServiceError('NOT_FOUND',404)
    def _run(self,method):
        try:
            status, data=self._result(method)
            business_code=(data.get('code',0) if isinstance(data,dict) and
                           isinstance(data.get('requestId'),str) else 0)
            self._json(status,{'code':business_code,
                               'msg':data.get('message','ok') if business_code else 'ok',
                               'data':data,'serverTime':self.service.now()})
        except ServiceError as ex:
            self._json(ex.status,{'code':ERROR_CODE_MAP.get(ex.code,5000),
                                  'msg':ex.public_message,'data':None,
                                  'serverTime':self.service.now()})
        except Exception:
            # Never expose exception text / sensitive request data to the caller.
            self._json(500,{'code':5000,'msg':'internal error','data':None,
                            'serverTime':self.service.now()})
    def do_GET(self): self._run('GET')
    def do_POST(self): self._run('POST')

def main(argv=None):
    ap=argparse.ArgumentParser(description='Ravenholdt P2 battle + fortress SQLite local prototype (loopback only)')
    ap.add_argument('--db',default='p1b-local.sqlite3')
    ap.add_argument('--port',type=int,default=8877)
    ap.add_argument('--dev113',action='store_true',help='isolated approved-content acceptance, test database only')
    ap.add_argument('--dev112',action='store_true',help='enable isolated DEV101 candidate authority, test DB only')
    ap.add_argument('--test-auth',action='store_true',help='dev test-login only; never use on public server')
    ap.add_argument('--drain-alerts',action='store_true',help='send queued security SMS and exit')
    ap.add_argument('--dev-cors-origin',default=None,help='exact local Creator web preview Origin; local only')
    args=ap.parse_args(argv)
    if args.dev113 and (not args.test_auth or args.db=='p1b-local.sqlite3' or args.dev112):
        ap.error('--dev113 requires --test-auth, an explicit test --db, and no --dev112')
    if args.dev112 and (not args.test_auth or args.db=='p1b-local.sqlite3'):
        ap.error('--dev112 requires --test-auth and an explicit separate test --db')
    required=('RAVENHOLDT_OTP_PEPPER','RAVENHOLDT_PHONE_HMAC_KEY','RAVENHOLDT_PHONE_ENC_KEY')
    if not all(os.getenv(k) for k in required):
        ap.error('Set RAVENHOLDT_OTP_PEPPER, RAVENHOLDT_PHONE_HMAC_KEY, RAVENHOLDT_PHONE_ENC_KEY')
    cfg=Config(db_path=args.db,pepper=os.environ[required[0]],phone_key=os.environ[required[1]],
               encryption_key=os.environ[required[2]],allow_test_auth=args.test_auth)
    provider=create_provider(os.getenv('RAVENHOLDT_SMS_PROVIDER','disabled'))
    srv=OnlineService(cfg,provider)
    srv.setup(DDL_BASE,DDL_P1A,DDL_P1B,DDL_P1B2,DDL_P1B2C,DDL_P2,DDL_P3_HERO)
    from .fortress_repo import FortressRepository
    from server.src.fortress.content_validator import load_and_validate
    content=load_and_validate(str(CONTENT),str(HOTSPOTS))
    srv.fortress_repo=FortressRepository(srv,content,hotspots=json.loads(HOTSPOTS.read_text(encoding='utf8')))
    with srv.read_db() as db:
        srv.fortress_repo.schema_ready(db)
    from .battle_repo import BattleRepository
    srv.battle_repo=BattleRepository(srv,BATTLE_CONTENT,BATTLE_MANIFEST)
    if args.dev112:
        from .dev112_repo import Dev112Repository
        srv.dev112_repo=Dev112Repository(srv)
    if args.dev113:
        from .dev113_repo import Dev113Repository
        srv.dev113_repo=Dev113Repository(srv)
        from .dev113_training_repo import Dev113TrainingRepository
        srv.dev113_training_repo=Dev113TrainingRepository(srv)
    from .story_repo import StoryRepository
    srv.story_repo=StoryRepository(srv,STORY_CATALOG, acceptance_scenarios={'0-1':'story.0-1','0-2':'story.0-2'} if args.dev113 else None)
    with srv.read_db() as db:
        srv.battle_repo.schema_ready(db)
    if args.drain_alerts:
        print(f'[P1-B1] delivered security alerts={srv.dispatch_alerts()}',flush=True)
        return 0
    if args.dev_cors_origin:
        parsed=urlparse(args.dev_cors_origin)
        if (parsed.scheme!='http' or parsed.hostname not in ('localhost','127.0.0.1') or
            parsed.port is None or parsed.path or parsed.query or parsed.fragment or parsed.username):
            ap.error('--dev-cors-origin accepts exact loopback Origin (http://localhost:PORT) only')
    Handler.allowed_dev_cors_origin=args.dev_cors_origin
    Handler.service=srv
    server=ThreadingHTTPServer(('127.0.0.1',args.port),Handler)
    print(f'[P2] local-only listener http://127.0.0.1:{server.server_address[1]} '
          f'testAuth={args.test_auth} SMS={type(provider).__name__}',flush=True)
    try: server.serve_forever()
    except KeyboardInterrupt: pass
    finally: server.server_close()
    return 0

if __name__=='__main__':
    raise SystemExit(main())

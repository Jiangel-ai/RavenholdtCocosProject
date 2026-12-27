"""Loopback-only A01 realm reference listener. No production mode. Optional A02 no-reward battle preview."""
from __future__ import annotations
import argparse
import re
from http.server import ThreadingHTTPServer
from urllib.parse import urlsplit

from .http_server import Handler, DDL_BASE, DDL_P1A, DDL_P1B, DDL_P1B2
from .providers import DisabledSMS
from .realm_boundary import Realm, RealmService, config_from_env
from .account_service import AccountService
from .service import ServiceError

# Identity and player bootstrap routes are enabled by default; preview is opt-in.
ROUTES = frozenset({
    ('POST', '/v1/dev/test-login'), ('POST', '/v1/auth/sdk/exchange'),
    ('POST', '/v1/auth/sms/request'), ('POST', '/v1/account/phone/bind'),
    ('POST', '/v1/auth/phone/login'), ('POST', '/v1/account/device/bind'),
    ('POST', '/v1/auth/session/refresh'), ('GET', '/v1/account/device/list'),
    ('POST', '/v1/account/device/revoke'), ('POST', '/v1/player/bootstrap'),
    ('GET', '/v1/player/state'), ('POST', '/v1/auth/password/reset/confirm'),
})
DISCOVERY = ('GET', '/v1/realm')
ACCOUNT_ROUTES = frozenset({
    ('POST','/v1/auth/contact/request'), ('POST','/v1/auth/contact/verify'),
    ('GET','/v1/account/status'), ('POST','/v1/auth/session/logout'),
    ('POST','/v1/auth/session/logout-all'), ('POST','/v1/account/closure/request'),
    ('POST','/v1/account/closure/cancel'),
})
# Do not permit legacy OTP routes to bypass the new recent-verification policy.
LEGACY_OTP = frozenset({('POST','/v1/auth/sms/request'),('POST','/v1/account/phone/bind'),
    ('POST','/v1/auth/phone/login'),('POST','/v1/account/device/bind')})



def handler_for(service, battle_preview=None, *, browser_origin=None, hero_battle_preview=False):
    with service.read_db() as db:
        reward_bound=bool(db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='rh_story_reward_release_binding'").fetchone())
        fortress_bound=bool(db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='rh_fortress_economy_binding'").fetchone())
        joint_bound=bool(db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='rh_story_fortress_binding'").fetchone())
    if joint_bound:
        from ..fortress.story_fortress_v1 import JointStoryFortressPreview, JointFortressRepository
        if type(battle_preview) is not JointStoryFortressPreview or type(service.fortress_repo) is not JointFortressRepository or battle_preview.service is not service or battle_preview.fortress is not service.fortress_repo:
            raise ValueError('Joint database requires explicit joint preview')
    FORTRESS_ROUTES=set()
    if fortress_bound or service.fortress_repo is not None:
        from ..fortress.economy_bridge import FortressEconomyRepository
        from .fortress_repo import ROUTES as FORTRESS_COMMANDS
        if not fortress_bound or (not joint_bound and (type(service.fortress_repo) is not FortressEconomyRepository or battle_preview is not None)):
            raise ValueError('A07 database requires explicit dedicated fortress preview')
        FORTRESS_ROUTES={('GET','/v1/fortress/catalog'),('GET','/v1/fortress/snapshot')} | {('POST',p) for p in FORTRESS_COMMANDS}
    fortress_client = None
    if joint_bound:
        from ..fortress.client_preview import FortressClientPreview, PATH
        fortress_client = FortressClientPreview(battle_preview)
        FORTRESS_ROUTES.add(('GET',PATH))
    if reward_bound and not getattr(battle_preview,'reward_release_candidate',False):
        raise ValueError('Reward release database requires explicit reward preview')
    BATTLE_ROUTES = {}
    if battle_preview is not None:
        from ..battle.authority_v1 import ROUTES as BATTLE_ROUTES, AuthorityPreview
        if not isinstance(battle_preview, AuthorityPreview) or battle_preview.service is not service:
            raise ValueError("Preview must be bound to this realm service")
        if battle_preview.progression_candidate:
            from ..battle.story_settlement_v1 import StorySettlementPreview, ROUTES as STORY_ROUTES
            if not isinstance(battle_preview, StorySettlementPreview):
                raise ValueError("Unknown progression candidate")
            BATTLE_ROUTES = STORY_ROUTES
    GROWTH_ROUTES = {}
    growth_preview = None
    GACHA_ROUTES = {}
    gacha_preview = None
    if reward_bound:
        from ..assets.growth_preview import GrowthPreview, ROUTES as GROWTH_ROUTES
        growth_preview = GrowthPreview(battle_preview)
    if getattr(battle_preview,'gacha',None) is not None:
        if getattr(battle_preview,'gacha_r2',False):
            from ..assets.gacha_r2_preview import GachaR2Preview, ROUTES as GACHA_ROUTES
            gacha_preview=GachaR2Preview(battle_preview)
        else:
            from ..assets.gacha_preview import GachaPreview, ROUTES as GACHA_ROUTES
            gacha_preview = GachaPreview(battle_preview)
    HERO_ROUTES={}
    hero_http=None
    if hero_battle_preview:
        from ..battle.hero_session_http_v1 import HeroSessionHTTP, ROUTES as HERO_ROUTES
        hero_http=HeroSessionHTTP(battle_preview)
    TASK_ROUTES={}
    task_preview=None
    if joint_bound and battle_preview.fortress.starter:
        from ..fortress.starter_tasks import StarterTasks, ROUTES as TASK_ROUTES
        task_preview=StarterTasks(battle_preview)
    # Creator browser preview uses a separate loopback origin. Opt in to exactly one
    # origin only for the isolated progression listener; no wildcard, cookies or production.
    if browser_origin is not None:
        match = re.fullmatch(r'http://(?:127\.0\.0\.1|localhost):([1-9]\d{0,4})', browser_origin)
        if (not match or int(match[1]) > 65535 or battle_preview is None
                or not battle_preview.progression_candidate or not service.cfg.allow_test_auth):
            raise ValueError('A03 browser origin requires an exact loopback origin and story settlement test mode')
    deployment_scope=getattr(service.cfg,'managed_scope',None)
    allowed_headers={'authorization','content-type','x-rh-realm'} | ({'x-rh-deployment'} if deployment_scope else set())
    # Per-listener subclass avoids the legacy Handler.service global assignment.
    class ScopedHandler(Handler):
        allowed_dev_cors_origin = browser_origin
        def do_OPTIONS(self):
            if browser_origin is None:
                return super().do_OPTIONS()
            origins=self.headers.get_all('Origin', [])
            method=self.headers.get('Access-Control-Request-Method','')
            headers={v.strip().lower() for v in self.headers.get('Access-Control-Request-Headers','').split(',') if v.strip()}
            route=(method,self.path)
            if (origins!=[browser_origin] or method not in ('GET','POST') or
                    not headers <= allowed_headers or
                    not (route==DISCOVERY or route in ROUTES or route in ACCOUNT_ROUTES or route in BATTLE_ROUTES or route in GROWTH_ROUTES or route in GACHA_ROUTES or route in FORTRESS_ROUTES or route in TASK_ROUTES or route in HERO_ROUTES)):
                return self._reject(403,4601,'PREVIEW_ORIGIN_REJECTED')
            self.send_response(204);self._maybe_cors()
            self.send_header('Access-Control-Allow-Methods','GET, POST, OPTIONS')
            self.send_header('Access-Control-Allow-Headers','Authorization, Content-Type, X-RH-Realm'+(', X-RH-Deployment' if deployment_scope else ''))
            self.send_header('Access-Control-Max-Age','300')
            self.send_header('Content-Length','0');self.end_headers()
        def _reject(self, status, code, msg):
            # An early rejection may leave unread POST bytes; close the connection.
            self.close_connection = True
            self._json(status, {'code': code, 'msg': msg, 'data': None,
                                'serverTime': service.now()})

        def _run(self, method):
            origins=self.headers.get_all('Origin', [])
            if battle_preview is not None and battle_preview.progression_candidate and origins and origins!=[browser_origin]:
                return self._reject(403,4601,'PREVIEW_ORIGIN_REJECTED')
            try:
                target = urlsplit(self.path)
                if target.scheme or target.netloc or target.query or target.fragment or not self.path.startswith('/'):
                    return self._reject(400, 3003, 'INVALID_REQUEST')
            except ValueError:
                return self._reject(400, 3003, 'INVALID_REQUEST')
            # Reject ambiguous framing; standalone reference listener does not support chunked bodies.
            lengths = self.headers.get_all('Content-Length', [])
            if self.headers.get_all('Transfer-Encoding', []) or len(lengths)>1 or (lengths and
                    (not lengths[0].isascii() or not lengths[0].isdigit() or len(lengths[0])>9)):
                return self._reject(400, 3003, 'INVALID_REQUEST')
            if method == 'GET' and lengths and int(lengths[0]) != 0:
                return self._reject(400, 3003, 'INVALID_REQUEST')
            route = (method, target.path)
            scopes = self.headers.get_all('X-RH-Realm', [])
            deployments=self.headers.get_all('X-RH-Deployment', [])
            if (route != DISCOVERY and deployments != ([deployment_scope] if deployment_scope else [])) or (route == DISCOVERY and deployments and deployments != [deployment_scope]):
                return self._reject(403,4601,'DEPLOYMENT_MISMATCH')
            if route == DISCOVERY:
                if scopes and scopes != [service.realm.id]:
                    return self._reject(403, 4601, 'REALM_MISMATCH')
                self._json(200, {'code': 0, 'msg': 'ok', 'data': {**service.realm.public(), **({'deploymentScope':deployment_scope} if deployment_scope else {}), **({'heroBattlePreviewEnabled':True} if hero_http is not None else {}), **({'gachaR2Enabled':True} if getattr(battle_preview,'gacha_r2',False) else {})},
                                 'serverTime': service.now()})
                return
            if not scopes:
                return self._reject(400, 4600, 'REALM_REQUIRED')
            if scopes != [service.realm.id]:
                return self._reject(403, 4601, 'REALM_MISMATCH')
            if isinstance(service, AccountService) and route in LEGACY_OTP:
                return self._reject(410, 4610, 'USE_CONTACT_AUTH')
            if route not in ROUTES and not (isinstance(service, AccountService) and route in ACCOUNT_ROUTES) and not (battle_preview is not None and route in BATTLE_ROUTES) and route not in FORTRESS_ROUTES and route not in GROWTH_ROUTES and route not in GACHA_ROUTES and route not in TASK_ROUTES and route not in HERO_ROUTES:
                return self._reject(404, 3404, 'NOT_FOUND')
            # No caller-selectable region, forwarded identity, or automatic routing.
            return super()._run(method)

        def _result(self, method):
            path = urlsplit(self.path).path
            if fortress_client is not None and (method,path)==('GET',PATH):
                return 200, fortress_client.snapshot(self._account())
            if FORTRESS_ROUTES and (method,path)==('GET','/v1/player/state'):
                return 200, service.fortress_repo.player_state(self._account())
            if battle_preview is not None and (method,path) in BATTLE_ROUTES:
                body=self._read() if method=='POST' else {}
                account=self._account()
                operation=getattr(battle_preview,BATTLE_ROUTES[(method,path)])
                return 200, operation(account,body) if method=='POST' else operation(account)
            if (method,path) in HERO_ROUTES:
                return 200, hero_http.dispatch(self._account(),HERO_ROUTES[(method,path)],self._read(400000 if HERO_ROUTES[(method,path)]=='audit' else 4096))
            if (method,path) in TASK_ROUTES:
                operation=getattr(task_preview,TASK_ROUTES[(method,path)])
                account=self._account()
                return 200, operation(account,self._read()) if method=='POST' else operation(account)
            if (method,path) in GROWTH_ROUTES:
                operation=getattr(growth_preview,GROWTH_ROUTES[(method,path)])
                account=self._account()
                return 200, operation(account,self._read()) if method=='POST' else operation(account)
            if (method,path) in GACHA_ROUTES:
                operation=getattr(gacha_preview,GACHA_ROUTES[(method,path)])
                account=self._account()
                return 200, operation(account,self._read()) if method=='POST' else operation(account)
            if (method,path) not in ACCOUNT_ROUTES:
                return super()._result(method)
            body = self._read() if method == 'POST' else {}
            auth = self.headers.get('Authorization','')
            token = auth[7:] if auth.startswith('Bearer ') else None
            ip = self.client_address[0]
            if path == '/v1/auth/contact/request':
                if set(body) != {'channel','purpose','identifier'}:
                    raise ServiceError('INVALID_REQUEST')
                return 202, service.request_challenge(body['channel'],body['purpose'],body['identifier'],ip,token)
            if path == '/v1/auth/contact/verify':
                required={'channel','purpose','identifier','challengeId','code'}
                if body.get('purpose') != 'bind':
                    required.add('device')
                if not required.issubset(body) or set(body)-required-{'integrity'}:
                    raise ServiceError('INVALID_REQUEST')
                return 200, service.verify_challenge(body['channel'],body['purpose'],body['identifier'],body['challengeId'],
                    body['code'],body.get('device'),ip,token,body.get('integrity','unknown'))
            if body:
                raise ServiceError('INVALID_REQUEST')
            if path == '/v1/account/status':
                return 200, service.account_status(token)
            if path.startswith('/v1/auth/session/logout'):
                return 200, service.logout(token,path.endswith('-all'))
            return 200, service.closure(token,path.endswith('/cancel'))

        def _read(self, max_bytes=4096):
            from .service import ServiceError
            # JSON bodies must not carry identity/realm routing overrides.
            try:
                data = super()._read(max_bytes)
            except ServiceError:
                self.close_connection = True
                raise
            if {'realmId', 'region', 'environment', 'shardId', 'serverId'} & data.keys():
                raise ServiceError('INVALID_REQUEST')
            return data
    ScopedHandler.service = service
    return ScopedHandler


def create_server(service, port=0, *, battle_preview=None, browser_origin=None, hero_battle_preview=False):
    if not isinstance(service, RealmService):
        raise TypeError('RealmService required')
    return ThreadingHTTPServer(('127.0.0.1', port), handler_for(service, battle_preview, browser_origin=browser_origin, hero_battle_preview=hero_battle_preview))


def main(argv=None, *, _config_factory=None, _server_factory=None):
    managed = _config_factory is not None
    _config_factory = _config_factory or config_from_env
    _server_factory = _server_factory or create_server
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--region', required=True, choices=('cn', 'global'))
    ap.add_argument('--environment', default='local-test')
    ap.add_argument('--db', required=True, help='Absolute new or matching realm-bound DB path')
    ap.add_argument('--port', type=int, required=True)
    ap.add_argument('--test-auth', action='store_true', help='Explicit loopback test identity only')
    mode = ap.add_mutually_exclusive_group()
    mode.add_argument('--fortress-economy-preview', action='store_true', help='A07 dedicated local-test fortress + asset ledger; requires --test-auth')
    mode.add_argument('--battle-preview', action='store_true', help='A02 local-test no-reward battle routes; requires --test-auth')
    mode.add_argument('--story-settlement-preview', action='store_true', help='A02-02 isolated progression candidate; requires --test-auth and dedicated new database')
    ap.add_argument('--story-reward-file', help='Explicit compiled A05 reward candidate; dedicated fresh local-test DB only')
    ap.add_argument('--story-reward-sha', help='Expected SHA-256 of the compiled candidate')
    ap.add_argument('--story-fortress-file', help='Explicit joint story fortress candidate manifest')
    ap.add_argument('--story-fortress-sha', help='Expected canonical joint manifest SHA-256')
    ap.add_argument('--starter-review-file', help='Explicit starter task and reserve candidate')
    ap.add_argument('--starter-review-sha', help='Canonical review SHA-256')
    ap.add_argument('--gacha-r2', action='store_true', help='Explicit R2 local-test summon release; fresh joint DB only')
    ap.add_argument('--story-preview-origin', help='Exact Creator browser loopback origin; story settlement test only')
    args = ap.parse_args(argv)
    if args.story_preview_origin is not None and not args.story_settlement_preview:
        ap.error('--story-preview-origin requires --story-settlement-preview')
    if bool(args.story_reward_file)!=bool(args.story_reward_sha) or (args.story_reward_file and not args.story_settlement_preview):
        ap.error('--story-reward-file and --story-reward-sha require --story-settlement-preview')
    if bool(args.story_fortress_file)!=bool(args.story_fortress_sha) or (args.story_fortress_file and not (args.story_settlement_preview and args.story_reward_file)):
        ap.error('Joint manifest requires --story-settlement-preview and reward candidate')
    if bool(args.starter_review_file)!=bool(args.starter_review_sha) or (args.starter_review_file and not args.story_fortress_file):
        ap.error('Starter review requires joint candidate and review SHA')
    if args.gacha_r2 and not args.story_fortress_file:ap.error('--gacha-r2 requires joint candidate')
    try:
        realm = Realm(args.region, args.environment)
        cfg = _config_factory(realm, args.db, test_auth=args.test_auth)
        if args.story_settlement_preview:
            from ..battle.story_settlement_v1 import StorySettlementPreview, RELEASE
            if not args.test_auth: raise ValueError('Story settlement requires --test-auth')
            cfg.content_release=RELEASE
        if args.fortress_economy_preview:
            from ..fortress.economy_bridge import FortressEconomyRepository, RELEASE as FORTRESS_RELEASE, preflight_database
            if not args.test_auth: raise ValueError('Fortress economy requires --test-auth')
            cfg.content_release=FORTRESS_RELEASE
        service = AccountService(realm, cfg, DisabledSMS())
        # Do not attach or migrate the legacy fortress schema in other listeners.
        with service.read_db() as db:
            fortress_bound=db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='rh_fortress_economy_binding'").fetchone()
            joint_bound=db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='rh_story_fortress_binding'").fetchone()
        if joint_bound and not args.story_fortress_file: raise ValueError('Joint database requires explicit joint manifest')
        if fortress_bound and not (args.fortress_economy_preview or args.story_fortress_file): raise ValueError('A07 database requires fortress economy mode')
        if args.story_fortress_file:
            from ..fortress.story_fortress_v1 import preflight
            preflight(service)
        if args.fortress_economy_preview: preflight_database(service)
        service.setup(DDL_BASE, DDL_P1A, DDL_P1B, DDL_P1B2 if args.fortress_economy_preview else None)
        if args.fortress_economy_preview: FortressEconomyRepository(service)
        preview = None
        if args.battle_preview:
            from ..battle.authority_v1 import AuthorityPreview
            preview = AuthorityPreview(service)
        elif args.story_settlement_preview:
            if args.story_fortress_file:
                from ..fortress.story_fortress_v1 import JointStoryFortressPreview
                preview=JointStoryFortressPreview(service,reward_file=args.story_reward_file,expected_sha=args.story_reward_sha,manifest_file=args.story_fortress_file,manifest_sha=args.story_fortress_sha,starter_review_file=args.starter_review_file,starter_review_sha=args.starter_review_sha,gacha_r2=args.gacha_r2)
            elif args.story_reward_file:
                from ..battle.story_reward_release_v1 import StoryRewardReleasePreview
                preview = StoryRewardReleasePreview(service,reward_file=args.story_reward_file,expected_sha=args.story_reward_sha)
            else:
                preview = StorySettlementPreview(service)
        server = _server_factory(service, args.port, battle_preview=preview, browser_origin=args.story_preview_origin)
    except (ValueError, OSError) as exc:
        ap.error('Managed startup refused' if managed else str(exc))
    print(f'{realm.id}: loopback-only port {server.server_address[1]}; testAuth={args.test_auth}', flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == '__main__':
    raise SystemExit(main())

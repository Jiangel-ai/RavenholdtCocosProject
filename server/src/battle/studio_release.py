"""A05-01: immutable, operator-controlled, local-test-only studio publication.

No executable files from the studio are ever run by this module. The A02
trusted archive is used for all validation and battle replay.
"""
from __future__ import annotations
import argparse
from contextlib import contextmanager, closing
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import tempfile

from .runtime_v1 import ARCHIVES, BUILD, NAME, Runtime, IllegalIntent, RuntimeUnavailable, canonical, sha
from .authority_v1 import AuthorityPreview
from ..online.realm_boundary import Realm, config_from_env
from ..online.battle_repo import fail
from ..online.account_service import AccountService
from ..online.providers import DisabledSMS
from ..online.realm_server import create_server
from ..online.http_server import DDL_BASE, DDL_P1A, DDL_P1B

ID = re.compile(r'[a-f0-9]{64}\Z')
SCENARIO = re.compile(r'story\.(?:\d+-\d+|side\.[a-z0-9]+(?:-[a-z0-9]+)*\.[1-9]\d*)\Z')
MAX_RELEASE = 16 * 1024 * 1024
# The exact current DEV123 dependency closure, a subset of the A02 build.
EXTRA_STUDIO = {'Battle/Engine/BattleAuthorityContracts.js', 'Battle/Engine/StoryBattleContracts.js'}
EXTRA_AUTHORITY = {'HeroBattleAssemblerRH.js', 'HeroGrowthResolver.js', 'StoryAccountSnapshot.js', 'TagRegistry.js', 'index.js'}
FROZEN_KEYS = {'formation', 'formationId', 'skillReplacement', 'formSwitch', 'followup', 'followupSegments',
               '__proto__', 'constructor', 'prototype', 'script', 'code', 'eval'}


def need(ok, msg):
    if not ok:
        raise ValueError(msg)


def identifier(value):
    need(isinstance(value, str) and ID.fullmatch(value), 'INVALID_RELEASE_ID')
    return value


def strict_json(raw):
    def pairs(items):
        result = {}
        for k, v in items:
            need(k not in result, 'DUPLICATE_JSON_KEY')
            result[k] = v
        return result
    def constant(_):
        raise ValueError('INVALID_JSON_NUMBER')
    return json.loads(raw, object_pairs_hook=pairs, parse_constant=constant)


def read_regular(path, limit=MAX_RELEASE):
    need(not path.is_symlink() and path.is_file(), 'UNSAFE_RELEASE_FILE')
    need(path.stat().st_size <= limit, 'RELEASE_FILE_TOO_LARGE')
    raw = path.read_bytes()
    need(len(raw) <= limit, 'RELEASE_FILE_TOO_LARGE')
    return raw


def directory(path):
    need(path.is_dir() and not path.is_symlink(), 'UNSAFE_RELEASE_DIRECTORY')
    return path


def tree_hashes(root):
    out = {}
    directory(root)
    for folder, dirs, files in os.walk(root, followlinks=False):
        for n in dirs:
            directory(Path(folder)/n)
        for n in files:
            p = Path(folder)/n
            rel = p.relative_to(root).as_posix()
            need(rel.endswith('.js') and len(out) < 100, 'UNEXPECTED_STUDIO_RUNTIME_FILE')
            out[rel] = sha(read_regular(p, 4 * 1024 * 1024))
    return out


def expected_studio_hashes(runtime):
    files = runtime.manifest['files']
    return {k[len(BUILD):]: h for k, h in files.items() if k.startswith(BUILD) and (
        k[len(BUILD):] in EXTRA_STUDIO or
        k.startswith(BUILD+'Battle/Engine/V11/') and Path(k).name not in EXTRA_AUTHORITY)}


def frozen_guard(value, depth=0):
    need(depth <= 80, 'CONTENT_TOO_DEEP')
    if isinstance(value, dict):
        for k, v in value.items():
            need(k not in FROZEN_KEYS and k.lower() not in {'followup','followupsegments','pursuit','formationswitch','skillreplacement','formswitch'}, 'FROZEN_MECHANISM_FIELD: '+k)
            frozen_guard(v, depth+1)
    elif isinstance(value, list):
        for v in value:
            frozen_guard(v, depth+1)
    elif isinstance(value, str):
        need(value.lower() != 'followup', 'FOLLOWUP_DISABLED')


def check_release(raw, runtime):
    b = strict_json(raw)
    need(isinstance(b, dict) and b.get('schemaVersion') == 1 and b.get('purpose') == 'LOCAL_STUDIO_RELEASE'
         and b.get('productionEnabled') is False, 'NOT_LOCAL_STUDIO_RELEASE')
    need(b.get('runtimeFiles') == expected_studio_hashes(runtime), 'STUDIO_AUTHORITY_RUNTIME_MISMATCH')
    p = b['storyPack']
    need(p.get('ravenholdtProfile', {}).get('approval') == 'development_only', 'NOT_DEVELOPMENT_CONTENT')
    need(isinstance(p.get('contentVersion'), str) and p['contentVersion'].endswith('-story'), 'INVALID_CONTENT_VERSION')
    frozen_guard(p); frozen_guard(b['trainingPack'])
    scenarios = p['scenarios']
    ids = [s['id'] for s in scenarios]
    need(0 < len(ids) <= 128 and len(ids) == len(set(ids)) and all(SCENARIO.fullmatch(x) for x in ids), 'INVALID_STORY_SCENARIOS')
    need(isinstance(b['story']['catalog'], dict) and isinstance(b['story']['scripts'], dict), 'INVALID_STORY_SNAPSHOT')
    for s in scenarios:
        fixed = set(s.get('storyRules', {}).get('fixedUnitIds', []))
        need(all(u['instanceId'] in fixed for u in s['units'] if u['teamId'] == 'blue'), 'ONLY_FIXED_STORY_ROSTER_SUPPORTED')
        need(isinstance(b['mapRegistry'].get(s['id']), str), 'MISSING_MAP_REGISTRY')
    return b


class ReleaseRuntime:
    """Same engine, separate content fingerprint; only trusted disk input."""
    def __init__(self, runtime, raw):
        self._runtime = runtime
        self._pack_bytes = canonical(check_release(raw, runtime)['storyPack'])
        self.engine_sha = runtime.engine_sha
        self.content_sha = sha(self._pack_bytes)

    def pack(self):
        return json.loads(self._pack_bytes)

    def replay(self, scenario, commands):
        return self._runtime.replay(scenario, commands, fixture=self.pack())


class Store:
    def __init__(self, root, region):
        self.realm = Realm(region)
        root = Path(root).expanduser().absolute()
        # Store is an operator-owned directory, never a web-upload endpoint.
        root.mkdir(parents=True, exist_ok=True, mode=0o700)
        directory(root)
        self.root = root / region
        self.root.mkdir(exist_ok=True, mode=0o700); directory(self.root)
        for name in ('versions', 'sessions'):
            (self.root/name).mkdir(exist_ok=True, mode=0o700); directory(self.root/name)
        self.pointer = self.root/'active.json'

    @contextmanager
    def lock(self):
        path = self.root/'publish.lock'
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        try:
            os.write(fd, str(os.getpid()).encode()); yield
        finally:
            os.close(fd); path.unlink()

    def active(self):
        if not self.pointer.exists() and not self.pointer.is_symlink():
            return None
        data = strict_json(read_regular(self.pointer, 1024))
        need(set(data) == {'region', 'id'} and data['region'] == self.realm.region, 'INVALID_ACTIVE_POINTER')
        return identifier(data['id'])

    def stage(self, source):
        source = directory(Path(source).absolute())
        source_id = identifier(source.name)
        raw = read_regular(source/'release.json')
        need(sha(raw) == source_id, 'STUDIO_RELEASE_HASH_MISMATCH')
        runtime = Runtime(); runtime.verify_source()
        b = check_release(raw, runtime)
        need(tree_hashes(source/'runtime') == b['runtimeFiles'], 'STUDIO_RUNTIME_FILE_MISMATCH')
        candidate = ReleaseRuntime(runtime, raw)
        # Real pinned authority validates AND starts every scenario before staging.
        smoke = []
        for s in candidate.pack()['scenarios']:
            r = candidate.replay(s['id'], [])
            smoke.append({'scenarioId': s['id'], 'turnMode': r['turnMode'], 'round': r['round'], 'pendingStory': r['pendingStory']})
        archive = read_regular(ARCHIVES/(NAME+'.zip'))
        manifest = read_regular(ARCHIVES/(NAME+'.json'))
        # Guard against changes during stage, including the trusted archive.
        need(sha(archive) == runtime.manifest['archiveSha256'] and strict_json(manifest) == runtime.manifest, 'AUTHORITY_CHANGED_DURING_STAGE')
        record = {'schemaVersion': 1, 'purpose': 'RH_LOCAL_TEST_CONTENT', 'productionEnabled': False,
                  'region': self.realm.region, 'studioReleaseId': source_id, 'engineSha256': candidate.engine_sha,
                  'contentSha256': candidate.content_sha, 'runtimeArchiveSha256': sha(archive),
                  'runtimeManifestSha256': sha(manifest), 'contentVersion': b['storyPack']['contentVersion'], 'smoke': smoke,
                  'rulesChangedFromA02': b['storyPack']['rules'] != runtime.pack()['rules'],
                  'candidateCounts': {key:len(b['storyPack'][key]) for key in ('skills','effects','reactions','scenarios')}}
        rid = sha(canonical(record)); dest = self.root/'versions'/rid
        with self.lock():
            if dest.exists() or dest.is_symlink():
                self.load(rid)
            else:
                staging = Path(tempfile.mkdtemp(prefix='.stage-', dir=dest.parent))
                try:
                    for n, data in [('manifest.json', canonical(record)), ('release.json', raw), ('authority.zip', archive), ('authority.json', manifest)]:
                        with (staging/n).open('xb') as f:
                            f.write(data); f.flush(); os.fsync(f.fileno())
                    staging.rename(dest)
                    try:
                        self.load(rid)
                    except Exception:
                        shutil.rmtree(dest); raise
                finally:
                    if staging.exists(): shutil.rmtree(staging)
        return {'id': rid, **record}

    def load(self, rid):
        rid = identifier(rid); folder = directory(self.root/'versions'/rid)
        raw_m = read_regular(folder/'manifest.json'); m = strict_json(raw_m)
        need(sha(canonical(m)) == rid and m['schemaVersion'] == 1 and m['purpose'] == 'RH_LOCAL_TEST_CONTENT'
             and m['productionEnabled'] is False and m['region'] == self.realm.region, 'RELEASE_MANIFEST_MISMATCH')
        raw = read_regular(folder/'release.json')
        need(sha(raw) == m['studioReleaseId'], 'STUDIO_RELEASE_HASH_MISMATCH')
        archive = read_regular(folder/'authority.zip'); manifest = read_regular(folder/'authority.json')
        need(sha(archive) == m['runtimeArchiveSha256'] and sha(manifest) == m['runtimeManifestSha256'], 'AUTHORITY_ARCHIVE_MISMATCH')
        # Use the bytes that passed verification, not a second read from the store.
        with tempfile.TemporaryDirectory(prefix='rh-a05-runtime-') as t:
            z=Path(t)/'authority.zip'; j=Path(t)/'authority.json'; z.write_bytes(archive); j.write_bytes(manifest)
            rt=ReleaseRuntime(Runtime(z,j),raw)
        need(rt.engine_sha == m['engineSha256'] and rt.content_sha == m['contentSha256'] and
             rt.pack()['contentVersion'] == m['contentVersion'], 'RELEASE_IDENTITY_MISMATCH')
        return m, rt, raw

    def activate(self, rid, expected, confirm=False):
        need(confirm is True, 'CONFIRM_REQUIRED')
        with self.lock():
            need(self.active() == expected, 'ACTIVE_RELEASE_CHANGED')
            self.load(rid)
            fd, tmp = tempfile.mkstemp(prefix='.active-', dir=self.root)
            try:
                with os.fdopen(fd,'wb') as f:
                    f.write(canonical({'region': self.realm.region, 'id': rid})); f.flush(); os.fsync(f.fileno())
                os.replace(tmp,self.pointer)
            finally:
                if os.path.exists(tmp): os.unlink(tmp)
        return {'active': rid, 'previous': expected, 'productionEnabled': False}

    def status(self):
        active = self.active()
        versions = []
        for p in sorted((self.root/'versions').iterdir()):
            if ID.fullmatch(p.name):
                try:
                    m, _, _ = self.load(p.name); versions.append({'id': p.name, **m})
                except (ValueError, KeyError, OSError, TypeError) as e:
                    versions.append({'id': p.name, 'error': str(e)})
        return {'region':self.realm.region,'active':active,'history':versions,'productionEnabled':False}

    def export(self, rid, out):
        m, rt, raw = self.load(rid)
        b = strict_json(raw); out=Path(out).absolute()
        need(not out.exists() and not out.is_symlink(), 'EXPORT_DESTINATION_EXISTS')
        out.parent.mkdir(parents=True,exist_ok=True)
        files = {'story-battles.json':canonical(rt.pack()), 'story_catalog.json':canonical(b['story']['catalog']),
                 'dialogue_scripts.json':canonical(b['story']['scripts']), 'map-registry.json':canonical(b['mapRegistry']),
                 'scenario-manifest.json':canonical(b['scenarioManifest'])}
        manifest = {'id':rid, **m, 'exportFiles':{n:sha(v) for n,v in files.items()}, 'visualAssetsIncluded':False}
        staging=Path(tempfile.mkdtemp(prefix='.export-',dir=out.parent))
        try:
            for name,data in {**files,'manifest.json':canonical(manifest)}.items(): (staging/name).write_bytes(data)
            need(not out.exists() and not out.is_symlink(), 'EXPORT_DESTINATION_EXISTS')
            staging.rename(out)
        finally:
            if staging.exists(): shutil.rmtree(staging)
        return {'id':rid,'out':str(out),'productionEnabled':False,'visualAssetsIncluded':False}

    def database(self, rid):
        return directory(self.root/'sessions')/(identifier(rid)+'.sqlite')


class StudioPreview(AuthorityPreview):
    def __init__(self, service, store, rid):
        need(service.realm == store.realm and Path(service.cfg.db_path) == store.database(rid).resolve(), 'PREVIEW_DATABASE_SCOPE_MISMATCH')
        need(service.cfg.content_release == rid, 'PREVIEW_CONTENT_SCOPE_MISMATCH')
        self.release_id = rid
        self.store = store
        _, runtime, _ = store.load(rid)
        super().__init__(service, runtime=runtime)
        # Bind the database to this immutable release; do not migrate player data.
        with service.txn() as db:
            db.execute('CREATE TABLE IF NOT EXISTS rh_a05_preview_binding (release_id TEXT PRIMARY KEY, region TEXT NOT NULL)')
            rows=db.execute('SELECT release_id,region FROM rh_a05_preview_binding').fetchall()
            if not rows:
                need(not db.execute('SELECT 1 FROM player_profile LIMIT 1').fetchone(), 'UNBOUND_NONEMPTY_PREVIEW_DATABASE')
                db.execute('INSERT INTO rh_a05_preview_binding VALUES (?,?)',(rid,store.realm.region))
            else:
                need(len(rows)==1 and tuple(rows[0])==(rid,store.realm.region), 'PREVIEW_DATABASE_RELEASE_MISMATCH')

    def entry(self, account, body):
        # Serialize new entries against activation. A previously issued request
        # can still return its cached receipt on a draining old listener.
        try:
            with self.store.lock():
                return super().entry(account, body)
        except FileExistsError:
            fail('BATTLE_CONTENT_CHANGED',409)

    def _prepare_entry(self, db, player, sid, body):
        if self.store.active() != self.release_id:
            fail('BATTLE_CONTENT_CHANGED',409)
        return super()._prepare_entry(db,player,sid,body)

    def _player(self, db, account):
        player=super()._player(db,account)
        if player['content_release_id'] != self.release_id: fail('BATTLE_CONTENT_CHANGED',409)
        return player

    def _ticket_view(self, config):
        return {**super()._ticket_view(config), 'studioTestReleaseId':self.release_id}

    def _settlement_extra(self,*args):
        return {**super()._settlement_extra(*args), 'studioTestReleaseId':self.release_id}


def open_preview(store, rid, cfg, sms=None):
    """Preflight an existing DB without writes; no reuse/import across releases."""
    dbpath=store.database(rid)
    need(Path(cfg.db_path) == dbpath.resolve() and cfg.content_release == rid and not dbpath.is_symlink(), 'PREVIEW_DATABASE_SCOPE_MISMATCH')
    store.load(rid)
    if dbpath.exists():
        try:
            with closing(sqlite3.connect(dbpath.as_uri()+'?mode=ro',uri=True)) as db:
                rows=db.execute('SELECT release_id,region FROM rh_a05_preview_binding').fetchall()
                need(rows==[(rid,store.realm.region)], 'PREVIEW_DATABASE_RELEASE_MISMATCH')
        except sqlite3.Error as e:
            raise ValueError('UNBOUND_PREVIEW_DATABASE') from e
    service=AccountService(store.realm,cfg,sms if sms is not None else DisabledSMS())
    service.setup(DDL_BASE,DDL_P1A,DDL_P1B)
    return StudioPreview(service,store,rid)

def main(argv=None):
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--store',required=True);parser.add_argument('--region',choices=('cn','global'),required=True)
    sub=parser.add_subparsers(dest='command',required=True)
    p=sub.add_parser('stage');p.add_argument('--source',required=True)
    p=sub.add_parser('activate');p.add_argument('--id',required=True);p.add_argument('--expected',required=True);p.add_argument('--confirm',action='store_true')
    sub.add_parser('status')
    p=sub.add_parser('export');p.add_argument('--id',required=True);p.add_argument('--out',required=True)
    p=sub.add_parser('serve');p.add_argument('--port',type=int,required=True);p.add_argument('--test-auth',action='store_true');p.add_argument('--id',help='Historical release ID; new entries allowed only for active release')
    a=parser.parse_args(argv)
    try:
        store=Store(a.store,a.region)
        if a.command=='stage': result=store.stage(a.source)
        elif a.command=='activate': result=store.activate(a.id,None if a.expected=='none' else identifier(a.expected),a.confirm)
        elif a.command=='status': result=store.status()
        elif a.command=='export': result=store.export(a.id,a.out)
        else:
            need(a.test_auth,'EXPLICIT_TEST_AUTH_REQUIRED');rid=identifier(a.id if a.id is not None else store.active());store.load(rid)
            cfg=config_from_env(store.realm,store.database(rid),test_auth=True);cfg.content_release=rid
            preview=open_preview(store,rid,cfg);server=create_server(preview.service,a.port,battle_preview=preview)
            print(json.dumps({'region':a.region,'releaseId':rid,'port':server.server_address[1],'productionEnabled':False}),flush=True)
            try: server.serve_forever()
            except KeyboardInterrupt: pass
            finally: server.server_close()
            return 0
        print(json.dumps(result,ensure_ascii=False,indent=2)); return 0
    except (ValueError, KeyError, TypeError, OSError, IllegalIntent, RuntimeUnavailable) as e:
        parser.exit(2,str(e)+'\n')

if __name__=='__main__':
    raise SystemExit(main())

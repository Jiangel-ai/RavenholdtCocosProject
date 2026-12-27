#!/usr/bin/env python3
"""Approved A/B/C cleanup only. Dry-run, external verified backup, optional restore.
Stop Creator, Node/Python services and all writers before apply or restore.
Does not rewrite local source baseline: A00 must review local differences.
"""
import argparse
import hashlib
import json
import os
import stat
import sys
import zipfile
from pathlib import Path

DEFAULT_ROOT = Path(__file__).resolve().parents[2]
A_DIRS = ('tests/.build', 'tests/.build-view-run', 'tests/__pycache__', 'server/__pycache__', 'server/src/online/__pycache__', 'server/src/fortress/__pycache__', 'server/src/assets/__pycache__', 'tools/__pycache__', 'tools/launch-management/__pycache__', 'tools/story-studio/__pycache__')
DIRS = A_DIRS + ('library', 'temp', 'node_modules', '.story-studio/backups',
        '.story-studio/conflict-backups', '.story-studio/scenario-backups')
FILES = ('assets/scripts/BattleView/presentation/Dev1220ActorInspector.ts1',
         'assets/scripts/BattleView/presentation/Dev1220ActorInspector.ts1.meta',
         'resource_check.json')
MANIFEST = 'cleanup-manifest.json'


def sha_stream(stream):
    h = hashlib.sha256()
    for chunk in iter(lambda: stream.read(1024 * 1024), b''):
        h.update(chunk)
    return h.hexdigest()


def sha(path):
    with path.open('rb') as f:
        return sha_stream(f)


def allowed(s):
    return (isinstance(s, str) and not any(x in ('', '.', '..') for x in s.split('/'))
            and '\\' not in s and ':' not in s and
            (s in FILES or any(s == d or s.startswith(d + '/') for d in DIRS)))


def no_links(path):
    # Reject symlinks and Windows junction/reparse points, including ancestors.
    for p in (path, *path.parents):
        try:
            st = p.lstat()
        except FileNotFoundError:
            continue
        if stat.S_ISLNK(st.st_mode) or getattr(st, 'st_file_attributes', 0) & 0x400:
            raise ValueError('symlink/reparse point: ' + str(p))


def root_check(root):
    root = root.absolute()
    no_links(root)
    if not all((root / p).is_file() for p in ('project.json', 'package.json', 'assets/scripts/BattleView/presentation/Dev1220ActorInspector.ts')):
        raise ValueError('not the expected Ravenholdt project root')
    return root


def scan(root):
    entries = {}
    directories = set()
    def visit(p):
        no_links(p)
        if not p.exists():
            return
        rel = p.relative_to(root).as_posix()
        if not allowed(rel):
            raise ValueError('not approved: ' + rel)
        if p.is_dir():
            directories.add(rel)
            for child in sorted(p.iterdir()):
                visit(child)
        elif p.is_file():
            if p.stat().st_nlink != 1:
                raise ValueError('hard-linked file requires manual review: ' + rel)
            entries[rel] = {'size': p.stat().st_size, 'sha256': sha(p)}
        else:
            raise ValueError('not regular file or directory: ' + rel)
    for name in DIRS + FILES:
        p = root / name
        no_links(p)
        if p.exists() and ((name in DIRS and not p.is_dir()) or (name in FILES and not p.is_file())):
            raise ValueError('unexpected path type: ' + name)
        visit(p)
    return {'schemaVersion': 1, 'scope': 'A/B/C user-approved 2026-12-13',
            'files': dict(sorted(entries.items())), 'directories': sorted(directories)}


def digest(plan):
    return hashlib.sha256(json.dumps(plan, sort_keys=True, separators=(',', ':'), ensure_ascii=False).encode()).hexdigest()


def validate_manifest(m):
    if m.get('schemaVersion') != 1 or m.get('scope') != 'A/B/C user-approved 2026-12-13':
        raise ValueError('unsupported manifest')
    dirs = m['directories']; files = m['files']
    if len(set(dirs)) != len(dirs) or set(dirs) & set(files):
        raise ValueError('duplicate/overlap manifest')
    for n in list(files) + dirs:
        if not allowed(n):
            raise ValueError('unapproved manifest path: ' + str(n))
    if any(n in FILES for n in dirs) or any(n in DIRS for n in files):
        raise ValueError('invalid manifest path type')
    for n, info in files.items():
        if not isinstance(info['size'], int) or info['size'] < 0 or len(info['sha256']) != 64:
            raise ValueError('invalid file metadata: ' + n)
        int(info['sha256'], 16)


def verify_backup(archive):
    with zipfile.ZipFile(archive) as z:
        m = json.loads(z.read(MANIFEST))
        validate_manifest(m)
        expected = set(m['files']) | {d + '/' for d in m['directories']} | {MANIFEST}
        names = z.namelist()
        if len(names) != len(set(n.casefold() for n in names)) or set(names) != expected:
            raise ValueError('unexpected or duplicate backup members')
        for i in z.infolist():
            if stat.S_ISLNK(i.external_attr >> 16):
                raise ValueError('symlink in backup')
        for name, info in m['files'].items():
            if z.getinfo(name).file_size != info['size']:
                raise ValueError('backup size mismatch: ' + name)
            with z.open(name) as f:
                if sha_stream(f) != info['sha256']:
                    raise ValueError('backup hash mismatch: ' + name)
        return m


def external_backup(root, archive):
    archive = archive.absolute()
    no_links(archive)
    if archive == root or root in archive.parents:
        raise ValueError('backup must be outside project root')
    return archive


def create_backup(root, archive, plan):
    archive = external_backup(root, archive)
    archive.parent.mkdir(parents=True, exist_ok=True)
    # Exclusive creation; never overwrite a previous backup.
    with zipfile.ZipFile(archive, 'x', zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        z.writestr(MANIFEST, json.dumps(plan, ensure_ascii=False, indent=2))
        for name in plan['directories']:
            z.writestr(name + '/', b'')
        for name in plan['files']:
            no_links(root / name)
            z.write(root / name, name)
    if verify_backup(archive) != plan:
        raise ValueError('backup manifest mismatch')
    return archive


def apply(root, archive, expected_digest):
    plan = scan(root)
    if digest(plan) != expected_digest:
        raise ValueError('plan changed: run plan again; no deletion performed')
    if not plan['files'] and not plan['directories']:
        return {'status': 'nothing to clean'}
    archive = create_backup(root, archive, plan)
    # Recheck the entire approved tree before any deletion.
    if scan(root) != plan:
        raise ValueError('files changed during backup; no deletion performed')
    for name, info in plan['files'].items():
        p = root / name
        no_links(p)
        if not p.is_file() or sha(p) != info['sha256']:
            raise ValueError('concurrent edit; stopped; verified backup retained: ' + name)
        p.unlink()
    # No recursive rmtree: unexpected files cause rmdir to fail, not be deleted.
    for name in sorted(plan['directories'], key=lambda n: (-n.count('/'), n)):
        p = root / name
        no_links(p)
        p.rmdir()
    if scan(root)['files'] or scan(root)['directories']:
        raise ValueError('approved paths recreated during cleanup; stop services')
    return {'status': 'cleaned', 'files': len(plan['files']),
            'bytes': sum(x['size'] for x in plan['files'].values()),
            'backup': str(archive), 'backupSha256': sha(archive), 'planDigest': digest(plan),
            'baseline': 'not automatically rewritten; request A00 review for local differences'}


def restore(root, archive):
    archive = external_backup(root, archive)
    m = verify_backup(archive)
    # Check every destination before writing; never overwrite changed data.
    for n in m['directories']:
        p = root / n; no_links(p)
        if p.exists() and not p.is_dir():
            raise ValueError('restore directory conflict: ' + n)
    for n, info in m['files'].items():
        p = root / n; no_links(p)
        if p.exists() and (not p.is_file() or sha(p) != info['sha256']):
            raise ValueError('restore conflict: ' + n)
    with zipfile.ZipFile(archive) as z:
        for n in sorted(m['directories'], key=lambda n: (n.count('/'), n)):
            p = root / n; no_links(p); p.mkdir(parents=True, exist_ok=True)
        for n, info in m['files'].items():
            p = root / n; no_links(p)
            if p.exists():
                if not p.is_file() or sha(p) != info['sha256']:
                    raise ValueError('concurrent restore conflict: ' + n)
                continue
            p.parent.mkdir(parents=True, exist_ok=True)
            with z.open(n) as src, p.open('xb') as dst:
                for chunk in iter(lambda: src.read(1024 * 1024), b''):
                    dst.write(chunk)
            if sha(p) != info['sha256']:
                raise ValueError('restore verification failed: ' + n)
    return {'status': 'restored', 'files': len(m['files']), 'baseline': 'A00 review required; no automatic hash rewrite'}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--root', type=Path, default=DEFAULT_ROOT)
    sub = p.add_subparsers(dest='command', required=True)
    preview = sub.add_parser('plan'); preview.add_argument('--details', action='store_true')
    run = sub.add_parser('apply'); run.add_argument('--backup', type=Path, required=True); run.add_argument('--expect', required=True)
    run.add_argument('--confirm-stopped', action='store_true'); run.add_argument('--confirm-assets-backed-up', action='store_true')
    recover = sub.add_parser('restore'); recover.add_argument('--backup', type=Path, required=True); recover.add_argument('--confirm-stopped', action='store_true')
    a = p.parse_args(); root = root_check(a.root)
    if a.command == 'plan':
        m = scan(root); result = {'planDigest': digest(m), 'files': len(m['files']), 'bytes': sum(x['size'] for x in m['files'].values()), 'approvedPaths': DIRS + FILES}
        if a.details: result['manifest'] = m
    elif a.command == 'apply':
        if not (a.confirm_stopped and a.confirm_assets_backed_up):
            raise ValueError('confirm stopped writers and backed-up original assets/caches first')
        result = apply(root, a.backup, a.expect)
    else:
        if not a.confirm_stopped: raise ValueError('stop writers before restore')
        result = restore(root, a.backup)
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    try:
        main()
    except (OSError, ValueError, KeyError, zipfile.BadZipFile) as e:
        print('STOP: ' + str(e), file=sys.stderr)
        sys.exit(2)

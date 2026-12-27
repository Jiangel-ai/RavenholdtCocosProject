#!/usr/bin/env python3
"""Unified opt-in staging for the four tested candidate rigs. Not a native test."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import tempfile

ROOT = Path(__file__).resolve().parents[1]
HEROES = ('lorn', 'elia', 'kai', 'veil')
GROUPS = {
    'lorn': ('reference/RH35_DEV1163_LORN_REFINEMENT_DOCS', 'battle-spine-dev1163'),
    **{hero: ('reference/RH35_DEV1164_TEAM_PARTS_DOCS', 'battle-spine-dev1164') for hero in HEROES[1:]},
}
REG = Path('assets/resources/story/character_presentations.json')
STATIC = {'kind': 'static'}


def read(path):
    return json.loads(path.read_text(encoding='utf-8'))


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def profile(data, hero):
    matches = [x['slots'] for x in data['characters'] if x['id'] == hero]
    if len(matches) != 1:
        raise ValueError('invalid hero registry: ' + hero)
    return matches[0]


def inspect_candidates(root, heroes):
    data = read(root / REG)
    rows = []
    for hero in heroes:
        docname, folder = GROUPS[hero]
        doc = root / docname
        new = profile(read(doc / 'candidate_registry.json'), hero)['battle']
        old = profile(data, hero)['battle']
        target = root / 'assets/resources/ravenholdt' / folder / hero
        expected_model = f'ravenholdt/{folder}/{hero}/{hero}.json'
        if new.get('kind') != 'spine' or new.get('model') != expected_model:
            raise ValueError('invalid candidate model: ' + hero)
        if old not in (STATIC, new):
            raise ValueError('unknown current battle profile: ' + hero)
        metrics = next(x for x in read(doc / 'rig_metrics.json') if x['hero'] == hero)
        digests = metrics['files']
        names = {hero + ext for ext in ('.json', '.atlas', '.png')}
        if set(digests) != names:
            raise ValueError('invalid candidate inventory: ' + hero)
        source = doc / 'rigs' / hero
        animations = set(read(source / (hero + '.json'))['animations'])
        motions = set(new['motions'].values())
        if animations != motions or new['defaultMotion'] not in animations:
            raise ValueError('motion contract mismatch: ' + hero)
        files = []
        imported = True
        for name in sorted(names):
            src, dst = source / name, target / name
            if sha(src) != digests[name]:
                raise ValueError('candidate hash mismatch: ' + str(src))
            if dst.exists() and (not dst.is_file() or sha(dst) != digests[name]):
                raise ValueError('refusing to overwrite: ' + str(dst))
            meta = dst.with_name(dst.name + '.meta')
            info = read(meta) if meta.is_file() else {}
            ready = (dst.is_file() and bool(info.get('uuid')) and bool(info.get('imported'))
                     and (dst.suffix != '.json' or 'spine' in str(info.get('importer', '')).lower()))
            imported = imported and ready
            files.append((src, dst))
        rows.append({'hero': hero, 'active': old['kind'], 'staged': all(dst.is_file() for _, dst in files),
                     'imported_metadata': imported, 'files': files, 'profile': new})
    return data, rows


def replace_registry(path, original, data):
    fd, temp = tempfile.mkstemp(dir=path.parent, prefix='.spine-activation-')
    try:
        with os.fdopen(fd, 'w', encoding='utf-8') as f:
            f.write(json.dumps(data, ensure_ascii=False, indent=2) + '\n')
            f.flush()
            os.fsync(f.fileno())
        os.chmod(temp, path.stat().st_mode)
        if path.read_bytes() != original:
            raise ValueError('registry changed during preflight; retry with editor closed')
        os.replace(temp, path)
    finally:
        if os.path.exists(temp):
            os.unlink(temp)


def operate(root, action, heroes=HEROES, verified=False):
    root = Path(root).resolve()
    heroes = tuple(dict.fromkeys(heroes))
    if not heroes or any(h not in HEROES for h in heroes):
        raise ValueError('invalid heroes')
    if action not in ('check', 'stage', 'enable', 'disable'):
        raise ValueError('invalid action')
    path = root / REG
    original = path.read_bytes()
    if action == 'disable':
        # Recovery must not depend on intact candidate files or imported metadata.
        data = json.loads(original)
        for hero in heroes:
            slots = profile(data, hero)
            _, folder = GROUPS[hero]
            old = slots['battle']
            if old != STATIC and (old.get('kind') != 'spine' or old.get('model') != f'ravenholdt/{folder}/{hero}/{hero}.json'):
                raise ValueError('refusing to replace unrelated profile: ' + hero)
            slots['battle'] = STATIC.copy()
        if data != json.loads(original):
            replace_registry(path, original, data)
        return [{'hero': hero, 'active': 'static'} for hero in heroes]
    if action == 'enable' and not verified:
        raise ValueError('manual native editor verification required; use --verified-in-editor only after actual import and playback')
    data, rows = inspect_candidates(root, heroes)
    if action == 'stage':
        # All candidates and conflicts are checked before copying any files.
        for row in rows:
            for src, dst in row['files']:
                if not dst.exists():
                    dst.parent.mkdir(parents=True, exist_ok=True)
                    with src.open('rb') as s, dst.open('xb') as d:
                        shutil.copyfileobj(s, d)
        _, rows = inspect_candidates(root, heroes)
    elif action == 'enable':
        if any(not row['imported_metadata'] for row in rows):
            raise ValueError('all selected assets must be staged and imported in Cocos before enable')
        for row in rows:
            profile(data, row['hero'])['battle'] = row['profile']
        if data != json.loads(original):
            replace_registry(path, original, data)
        for row in rows:
            row['active'] = 'spine'
    return [{k: v for k, v in row.items() if k not in ('files', 'profile')} for row in rows]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=('check', 'stage', 'enable', 'disable'))
    parser.add_argument('--hero', choices=HEROES, action='append', help='default: all four heroes')
    parser.add_argument('--verified-in-editor', action='store_true')
    args = parser.parse_args()
    try:
        rows = operate(ROOT, args.action, args.hero or HEROES, args.verified_in_editor)
    except (OSError, ValueError, KeyError, StopIteration) as exc:
        parser.exit(1, f'BLOCKED: {exc}\n')
    print(json.dumps({'action': args.action, 'heroes': rows, 'native_acceptance': 'NOT_MEASURED_BY_THIS_TOOL'}, indent=2))


if __name__ == '__main__':
    main()

"""Check the explicitly versioned live runtime without overwriting the DEV133 baseline.

Historical archive is separately verified by tools/runtime-archive.py; --profile
historical deliberately compares the *current build* against the old byte set.
"""
import argparse
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
HISTORY = ROOT / 'reference/RH35_DEV133_DOCS/runtime-baseline.json'
CURRENT = ROOT / 'tools/engineering/runtime-current-dev1143.json'


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def check_map(label, actual, expected):
    if actual != expected:
        raise SystemExit(f'{label}: mismatch {sorted(k for k in set(actual) | set(expected) if actual.get(k) != expected.get(k))}')


def verify(profile):
    manifest = json.loads(CURRENT.read_text(encoding='utf8'))
    if manifest['schemaVersion'] != 1 or manifest['profile'] != 'DEV1143_OPERATOR_CURRENT' or manifest['compiler'] != '5.8.2':
        raise SystemExit('CURRENT_RUNTIME_MANIFEST_INVALID')
    if sha(HISTORY) != manifest['historicalBaselineSha256']:
        raise SystemExit('HISTORICAL_BASELINE_CHANGED')
    if profile == 'current':
        source = ROOT / 'assets/scripts/Battle/Engine/V11'
        check_map('current source', {p.relative_to(ROOT).as_posix(): sha(p) for p in source.rglob('*') if p.is_file()}, manifest['sourceFiles'])
        check_map('current replay runners', {name: sha(ROOT / name) for name in manifest['runnerFiles']}, manifest['runnerFiles'])
        base = manifest['builds']
    else:
        base = json.loads(HISTORY.read_text(encoding='utf8'))
    for folder, expected in base.items():
        d = ROOT / folder
        actual = {p.relative_to(d).as_posix(): sha(p) for p in d.rglob('*.js')}
        if folder.endswith('/scripts'):
            actual = {k: v for k, v in actual.items() if k.startswith('Battle/Engine/V11/') or k in ('HeroState/EquipmentCatalogRH.js', 'HeroState/EquipmentGrowth16RH.js')}
        check_map(folder, actual, expected)
        print(f'RUNTIME_BYTES_OK {profile} {folder}: {len(actual)}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--profile', choices=['current', 'historical'], default='current')
    verify(parser.parse_args().profile)

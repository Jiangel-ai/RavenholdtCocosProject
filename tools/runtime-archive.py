#!/usr/bin/env python3
"""Operator-only immutable legacy replay. Not an HTTP route or a settlement authority."""
import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath, PureWindowsPath
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
ARCHIVE = ROOT / 'server/runtime-archives/dev131-v11.zip'
MANIFEST = ARCHIVE.with_suffix('.json')

def sha(raw):
    return hashlib.sha256(raw).hexdigest()

def verify(archive=ARCHIVE, manifest=MANIFEST):
    m = json.loads(Path(manifest).read_text(encoding='utf8'))
    if m.get('schemaVersion') != 1 or m.get('purpose') != 'OFFLINE_LEGACY_REPLAY_ONLY':
        raise ValueError('ARCHIVE_MANIFEST_INVALID')
    if sha(Path(archive).read_bytes()) != m['archiveSha256']:
        raise ValueError('ARCHIVE_HASH_MISMATCH')
    with zipfile.ZipFile(archive) as z:
        names = z.namelist()
        if len(names) != len(set(names)) or set(names) != set(m['files']):
            raise ValueError('ARCHIVE_FILE_SET_MISMATCH')
        for name in names:
            p = PurePosixPath(name)
            if p.is_absolute() or '..' in p.parts or '\\' in name or ':' in name or not name.endswith('.js'):
                raise ValueError('ARCHIVE_UNSAFE_PATH')
            if not (name.startswith('tests/.build/assets/scripts/') or name in ('server/src/battle/replay_v11.js','server/src/battle/replay_dev112.js','server/src/battle/replay_dev113p.js')):
                raise ValueError('ARCHIVE_UNSAFE_PATH')
            if sha(z.read(name)) != m['files'][name]:
                raise ValueError('ARCHIVE_FILE_HASH_MISMATCH')
        # Recompute the original server fingerprints from the archive bytes, not merely its labels.
        actual = {}
        v11 = [name for name in names if name.startswith('tests/.build/assets/scripts/Battle/Engine/V11/')]
        for runner in ('server/src/battle/replay_v11.js','server/src/battle/replay_dev112.js','server/src/battle/replay_dev113p.js'):
            for style in (PurePosixPath, PureWindowsPath):
                h = hashlib.sha256()
                for name in sorted(v11,key=style)+[runner]:
                    h.update(str(style(name)).encode());h.update(z.read(name))
                training=runner.endswith('dev113p.js')
                if training:
                    h=hashlib.sha256(h.hexdigest().encode())
                    for name in ('EquipmentCatalogRH.js','EquipmentGrowth16RH.js'):
                        h.update(name.encode());h.update(z.read('tests/.build/assets/scripts/HeroState/'+name))
                actual[h.hexdigest()]={'runner':runner,'pathStyle':'windows' if style is PureWindowsPath else 'posix','training':training}
        if actual != m['engineIds']:
            raise ValueError('ARCHIVE_ENGINE_FINGERPRINT_MISMATCH')
    return m

def replay(engine_sha, payload, content_sha, growth_sha=None, *, archive=ARCHIVE, manifest=MANIFEST):
    m = verify(archive, manifest)
    row = m['engineIds'].get(engine_sha)
    if row is None:
        raise ValueError('UNKNOWN_ENGINE_FINGERPRINT')
    # Trusted operator must supply the original ticket's exact content hash. Do not accept client-authored snapshots.
    data = dict(payload)
    if row['training'] and 'pinnedPack' in data:
        if any(k in data for k in ('roster','contentPath','growthPath')):
            raise ValueError('AMBIGUOUS_TRAINING_INPUT')
        canonical = json.dumps(data['pinnedPack'],sort_keys=True,ensure_ascii=False,separators=(',',':'),allow_nan=False).encode('utf8')
        if sha(canonical) != content_sha:
            raise ValueError('CONTENT_HASH_MISMATCH')
    else:
        raw = Path(data['contentPath']).read_bytes()
        if sha(raw) != content_sha:
            raise ValueError('CONTENT_HASH_MISMATCH')
    with tempfile.TemporaryDirectory(prefix='rh-legacy-replay-') as tmp:
        dest = Path(tmp)
        with zipfile.ZipFile(archive) as z:
            for name in m['files']:
                p = dest / name
                p.parent.mkdir(parents=True,exist_ok=True)
                raw_js = z.read(name)
                if sha(raw_js) != m['files'][name]:
                    raise ValueError('ARCHIVE_FILE_HASH_MISMATCH')
                p.write_bytes(raw_js)
        # Use a verified immutable copy of content (no path change during replay).
        if not (row['training'] and 'pinnedPack' in data):
            p=dest/'content.json';p.write_bytes(raw);data['contentPath']=str(p)
        if 'growthPath' in data:
            growth=Path(data['growthPath']).read_bytes()
            if sha(growth)!=growth_sha:raise ValueError('GROWTH_HASH_MISMATCH')
            p=dest/'growth.json';p.write_bytes(growth);data['growthPath']=str(p)
        runner=dest/row['runner']
        body=json.dumps(data,ensure_ascii=False,allow_nan=False).encode('utf8')
        if len(body)>400000:raise ValueError('INPUT_TOO_LARGE')
        result=subprocess.run(['node',str(runner)],input=body,capture_output=True,timeout=15,cwd=dest)
        if result.returncode not in (0,2):raise ValueError('ARCHIVE_REPLAY_FAILED')
        return json.loads(result.stdout)

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('command',choices=['verify','replay']);p.add_argument('--engine-sha');p.add_argument('--content-sha');p.add_argument('--growth-sha');p.add_argument('--input',type=Path)
    a=p.parse_args()
    if a.command=='verify':
        m=verify();print(json.dumps({'verifiedFiles':len(m['files']),'engineIds':m['engineIds']},indent=2));return
    if not (a.engine_sha and a.content_sha and a.input):p.error('replay requires --engine-sha, --content-sha, --input')
    print(json.dumps(replay(a.engine_sha,json.loads(a.input.read_text(encoding='utf8')),a.content_sha,a.growth_sha),ensure_ascii=False))

if __name__=='__main__':main()

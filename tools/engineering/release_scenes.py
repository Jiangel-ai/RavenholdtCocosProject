"""Build an isolated Cocos scene-input tree, not a production build or approval."""
import argparse
import base64
import hashlib
import json
import shutil
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
POLICY = Path(__file__).with_name('release-scenes.json')
INPUTS = ('assets', 'settings', '.creator', 'package.json', 'package-lock.json', 'project.json', 'tsconfig.json')
TEXT_EXT = {'.scene', '.prefab', '.json', '.meta', '.ts', '.js', '.xml', '.tmx', '.tsx', '.atlas', '.txt'}


def need(ok, message):
    if not ok:
        raise ValueError(message)


def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def compact(uuid):
    h = uuid.replace('-', '')
    alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
    return h[:5] + ''.join(alphabet[int(h[i:i+3], 16) >> 6] + alphabet[int(h[i:i+3], 16) & 63] for i in range(5, 32, 3))


def policy():
    d = json.loads(POLICY.read_text(encoding='utf8'))
    need(d.get('schemaVersion') == 1 and d.get('productionApproved') is False, 'SCENE_POLICY_INVALID')
    return d


def inventory(root, names):
    all_files = {}
    for n in names:
        p = root/n
        need(p.exists() and not p.is_symlink(), 'MISSING_OR_SYMLINK: '+n)
        if p.is_dir():
            for f in p.rglob('*'):
                need(not f.is_symlink(), 'SYMLINK_INPUT: '+str(f))
                if f.is_file():
                    all_files[f.relative_to(root).as_posix()] = f
                else:
                    need(f.is_dir(), 'SPECIAL_INPUT: '+str(f))
        else:
            need(p.is_file(), 'SPECIAL_INPUT: '+str(p))
            all_files[n] = p
    return all_files


def inspect(root, profile):
    root = Path(root)
    p = policy()
    expected = dict(p['official'])
    if profile == 'development':
        expected.update(p['developmentOnly'])
    elif profile != 'release-input':
        raise ValueError('UNKNOWN_SCENE_PROFILE')
    files = inventory(root, ('assets',))
    actual = {k for k in files if k.lower().endswith('.scene')}
    need(actual == set(expected), 'SCENE_SET_MISMATCH: '+str(sorted(actual ^ set(expected))))
    need({k for k in files if k.lower().endswith('.scene.meta')} == {k+'.meta' for k in expected}, 'SCENE_META_SET_MISMATCH')
    for n, uid in expected.items():
        meta = json.loads(files[n+'.meta'].read_text(encoding='utf8'))
        scene = json.loads(files[n].read_text(encoding='utf8'))
        need(meta.get('uuid') == uid and scene[1].get('_id') == uid and scene[0].get('_name') == Path(n).stem and scene[1].get('_name') == Path(n).stem, 'SCENE_IDENTITY_MISMATCH: '+n)
    # The scene name in debug script identifiers/comments is not a scene UUID reference.
    # Check serialized UUIDs and literal loadScene('DEV1220') calls; actual packaged JS still needs device QA.
    import re
    excluded = set(p['developmentOnly']) | {k+'.meta' for k in p['developmentOnly']}
    tokens = [v for uid in p['developmentOnly'].values() for v in (uid, compact(uid), uid.replace('-', ''), base64.b64encode(bytes.fromhex(uid.replace('-', ''))).decode().rstrip('='))]
    for n, f in files.items():
        if n in excluded or f.suffix.lower() not in TEXT_EXT:
            continue
        text = f.read_text(encoding='utf8', errors='replace')
        need(not any(t in text for t in tokens), 'DEVELOPMENT_SCENE_UUID_REFERENCE: '+n)
        for d in p['developmentOnly']:
            need(not re.search(r'\bloadScene\s*\(\s*[\'\"]'+re.escape(Path(d).stem)+r'[\'\"]', text), 'DEVELOPMENT_SCENE_ROUTE: '+n)
    return {'profile':profile,'scenes':expected,'productionApproved':False}


def stage(root, out):
    root, out = Path(root).resolve(), Path(out).absolute()
    need(not out.exists() and not out.is_symlink(), 'DESTINATION_MUST_NOT_EXIST')
    need(not out.resolve().is_relative_to(root), 'DESTINATION_INSIDE_SOURCE')
    inspect(root, 'development')
    files = inventory(root, INPUTS)
    omitted = set(policy()['developmentOnly']) | {k+'.meta' for k in policy()['developmentOnly']}
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='.rh-scene-stage-', dir=out.parent) as t:
        dest = Path(t)/'source';dest.mkdir()
        manifest = {}
        for n, p in sorted(files.items()):
            if n in omitted:
                continue
            q = dest/n;q.parent.mkdir(parents=True, exist_ok=True)
            before = sha(p);shutil.copyfile(p, q)
            need(sha(q) == before and sha(p) == before, 'SOURCE_CHANGED: '+n)
            manifest[n] = before
        info = inspect(dest, 'release-input')
        info.update({'omitted':sorted(omitted),'files':manifest,'kind':'SOURCE_ONLY_NOT_INSTALLABLE'})
        (dest/'SCENE_INPUT_MANIFEST.json').write_text(json.dumps(info,indent=2)+'\n',encoding='utf8')
        need(not out.exists() and not out.is_symlink(), 'DESTINATION_MUST_NOT_EXIST')
        dest.rename(out)
    return info


def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('command',choices=['inspect','stage']);p.add_argument('--root',type=Path,default=ROOT);p.add_argument('--profile',choices=['development','release-input'],default='development');p.add_argument('--out',type=Path);a=p.parse_args()
    info=inspect(a.root,a.profile) if a.command=='inspect' else stage(a.root,a.out) if a.out else p.error('stage requires --out')
    print(json.dumps({**info,'files':len(info.get('files',{}))},indent=2))

if __name__=='__main__':main()

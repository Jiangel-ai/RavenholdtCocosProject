"""Immutable A02 local-test runtime. Never selects runtime/content from HTTP input."""
from __future__ import annotations
import argparse, hashlib, io, json, subprocess, tempfile, zipfile
from pathlib import Path, PurePosixPath

ROOT=Path(__file__).resolve().parents[3]
ARCHIVES=ROOT/'server/runtime-archives'
NAME='a02-authority-v1'
RUNNER='server/src/battle/replay_authority_v1.js'
PACK='assets/resources/v11packs/story-battles.json'
BUILD='tests/.build/assets/scripts/'
PROFILE='RH-A02-AUTHORITY-V1-CANDIDATE'

def sha(data): return hashlib.sha256(data).hexdigest()
def canonical(data): return json.dumps(data,sort_keys=True,separators=(',',':'),ensure_ascii=False,allow_nan=False).encode('utf8')

def allowed(name):
    p=PurePosixPath(name)
    return (not p.is_absolute() and '..' not in p.parts and str(p)==name and '\\' not in name and ':' not in name and
            (name in (RUNNER,PACK) or name.startswith(BUILD) and name.endswith('.js')))

class IllegalIntent(Exception): pass
class RuntimeUnavailable(Exception): pass

class Runtime:
    def __init__(self, archive=ARCHIVES/(NAME+'.zip'), manifest=ARCHIVES/(NAME+'.json')):
        m=json.loads(Path(manifest).read_text(encoding='utf8')); raw=Path(archive).read_bytes()
        if m.get('schemaVersion')!=1 or m.get('profile')!=PROFILE or m.get('productionEnabled') is not False or m.get('compiler')!='5.8.2':
            raise ValueError('RUNTIME_MANIFEST_INVALID')
        if sha(raw)!=m['archiveSha256']: raise ValueError('RUNTIME_ARCHIVE_HASH')
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            names=z.namelist()
            if len(names)!=len(set(names)) or set(names)!=set(m['files']) or not {RUNNER,PACK}.issubset(names) or any(not allowed(n) for n in names):
                raise ValueError('RUNTIME_ARCHIVE_PATHS')
            if sum(i.file_size for i in z.infolist())>20_000_000: raise ValueError('RUNTIME_ARCHIVE_SIZE')
            self._files={n:z.read(n) for n in names}
        if {n:sha(v) for n,v in self._files.items()}!=m['files']: raise ValueError('RUNTIME_FILE_HASH')
        self.engine_sha=sha(canonical({n:h for n,h in m['files'].items() if n!=PACK}))
        self.content_sha=sha(self._files[PACK]);self.manifest=m
        if (self.engine_sha,self.content_sha)!=(m['engineSha256'],m['contentSha256']): raise ValueError('RUNTIME_ID_MISMATCH')
    def pack(self): return json.loads(self._files[PACK])
    def verify_source(self, root=ROOT):
        for n,h in self.manifest['sources'].items():
            if sha((root/n).read_bytes())!=h: raise ValueError('RUNTIME_SOURCE_CHANGED: '+n)
        actual={p.relative_to(root).as_posix() for p in (root/'assets/scripts/Battle/Engine/V11').rglob('*.ts')}
        expected={n for n in self.manifest['sources'] if n.startswith('assets/scripts/Battle/Engine/V11/') and n.endswith('.ts')}
        if actual!=expected: raise ValueError('RUNTIME_SOURCE_SET_CHANGED')
    def replay(self, scenario, commands, *, fixture=None):
        # fixture is a trusted test-only Python argument; never mapped to a route.
        with tempfile.TemporaryDirectory(prefix='rh-a02-replay-') as tmp:
            dest=Path(tmp)
            for n,raw in self._files.items():
                p=dest/n;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(raw)
            if fixture is not None: (dest/PACK).write_bytes(canonical(fixture))
            body=canonical({'contentPath':str(dest/PACK),'scenarioId':scenario,'commands':commands})
            if len(body)>400000: raise IllegalIntent()
            try: p=subprocess.run(['node',str(dest/RUNNER)],input=body,capture_output=True,timeout=12,cwd=dest)
            except (OSError,subprocess.TimeoutExpired) as exc: raise RuntimeUnavailable() from exc
            try: result=json.loads(p.stdout)
            except (ValueError,UnicodeError) as exc: raise RuntimeUnavailable() from exc
            if p.returncode==2 and result=={'ok':False}: raise IllegalIntent()
            if p.returncode!=0 or result.pop('ok',False) is not True: raise RuntimeUnavailable()
            return result

def build(out, compiler):
    # Isolated compiler output; no modification of old archives or baseline.
    out=Path(out);out.mkdir(parents=True,exist_ok=True)
    if any(out.iterdir()): raise ValueError('OUTPUT_MUST_BE_EMPTY')
    compiler=Path(compiler).resolve()
    if subprocess.check_output(['node',str(compiler),'--version'],text=True).strip()!='Version 5.8.2': raise ValueError('COMPILER_VERSION')
    with tempfile.TemporaryDirectory(prefix='rh-a02-build-') as temp:
        dest=Path(temp)
        subprocess.run(['node',str(compiler),'-p',str(ROOT/'tests/tsconfig.core.json'),'--outDir',str(dest),'--pretty','false'],check=True,cwd=ROOT)
        files={BUILD+p.relative_to(dest/'assets/scripts').as_posix():p.read_bytes() for p in (dest/'assets/scripts').rglob('*.js')}
    files.update({n:(ROOT/n).read_bytes() for n in (RUNNER,PACK)})
    sources={n:(ROOT/n).read_bytes() for n in (RUNNER,PACK,'tests/tsconfig.core.json','package-lock.json')}
    for n in files:
        if n.startswith(BUILD):
            src='assets/scripts/'+n[len(BUILD):-3]+'.ts'
            if not (ROOT/src).is_file(): raise ValueError('SOURCE_MISSING: '+src)
            sources[src]=(ROOT/src).read_bytes()
    for p in (ROOT/'assets/scripts/Battle/Engine/V11').rglob('*.ts'): sources[p.relative_to(ROOT).as_posix()]=p.read_bytes()
    archive=out/(NAME+'.zip')
    with zipfile.ZipFile(archive,'w',zipfile.ZIP_DEFLATED,compresslevel=9) as z:
        for n,raw in sorted(files.items()):
            info=zipfile.ZipInfo(n,date_time=(1980,1,1,0,0,0));info.compress_type=zipfile.ZIP_DEFLATED;z.writestr(info,raw,compresslevel=9)
    hashes={n:sha(v) for n,v in files.items()}
    m={'schemaVersion':1,'profile':PROFILE,'productionEnabled':False,'compiler':'5.8.2','nodeTested':subprocess.check_output(['node','--version'],text=True).strip(),'archiveSha256':sha(archive.read_bytes()),'engineSha256':sha(canonical({n:h for n,h in hashes.items() if n!=PACK})),'contentSha256':hashes[PACK],'files':hashes,'sources':{n:sha(v) for n,v in sources.items()}}
    (out/(NAME+'.json')).write_text(json.dumps(m,indent=2,sort_keys=True)+'\n',encoding='utf8')
    return Runtime(archive,out/(NAME+'.json'))

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('command',choices=['verify','build']);p.add_argument('--out');p.add_argument('--compiler',default=str(ROOT/'node_modules/typescript/bin/tsc'));a=p.parse_args()
    r=build(a.out,a.compiler) if a.command=='build' and a.out else Runtime() if a.command=='verify' else p.error('build requires --out')
    r.verify_source();print(json.dumps({'engineSha256':r.engine_sha,'contentSha256':r.content_sha,'files':len(r.manifest['files']),'productionEnabled':False}))

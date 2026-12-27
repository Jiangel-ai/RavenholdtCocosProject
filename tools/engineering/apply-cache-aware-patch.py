#!/usr/bin/env python3
"""Apply DEV133 patch to a stopped, backed-up DEV132 project. Preflight before any write."""
import argparse,hashlib,json,os,tempfile,zipfile
from pathlib import Path,PurePosixPath

def sha(b):return hashlib.sha256(b).hexdigest()
def safe(root,rel):
    p=PurePosixPath(rel)
    if not p.parts or p.is_absolute() or '..' in p.parts or '\\' in rel or ':' in rel or str(p)!=rel:raise ValueError('unsafe path: '+rel)
    f=root.joinpath(*p.parts)
    if any(q.is_symlink() for q in (f,*f.parents) if q==root or root in q.parents):raise ValueError('symlink: '+rel)
    return f

def apply(root,archive,dry=False):
    root=root.resolve(); assert (root/'package.json').is_file(),'project root required'
    with zipfile.ZipFile(archive) as z:
        if len(z.namelist())!=len(set(z.namelist())):raise ValueError('duplicate ZIP entry')
        m=json.loads(z.read('PATCH_MANIFEST.json'))
        if m.get('from')!='DEV132' or m.get('to')!='DEV133':raise ValueError('unsupported patch')
        rows=m['files']; seen=set(); payload={}
        for r in rows:
            rel=r['path'];f=safe(root,rel)
            if rel in seen:raise ValueError('duplicate path: '+rel)
            seen.add(rel); op=r['operation']
            if op not in ('modify','add','delete'):raise ValueError('unknown operation')
            if op=='delete' and not (rel.startswith(('library/','temp/programming/','temp/asset-db/')) or rel.startswith('tools/') and '/__pycache__/' in rel):raise ValueError('deletion outside cache allowlist')
            old=r['beforeSha256'];new=r['afterSha256']
            if op=='add':
                if f.exists() or old is not None:raise ValueError('new path already exists: '+rel)
            elif not f.is_file() or sha(f.read_bytes())!=old:raise ValueError('baseline mismatch: '+rel)
            if op!='delete':
                data=z.read('RavenholdtCocosProject1/'+rel)
                if sha(data)!=new:raise ValueError('patch payload mismatch: '+rel)
                payload[rel]=data
            elif new is not None:raise ValueError('invalid delete hash')
        print('PATCH_PREFLIGHT_OK',len(rows))
        if dry:return
        # Each write uses a local atomic replace; whole operation is not a transactional filesystem swap.
        for rel,data in payload.items():
            f=safe(root,rel);f.parent.mkdir(parents=True,exist_ok=True)
            fd,tmp=tempfile.mkstemp(prefix='.dev133-',dir=f.parent)
            try:
                with os.fdopen(fd,'wb') as out:out.write(data)
                if f.exists():os.chmod(tmp,f.stat().st_mode)
                os.replace(tmp,f)
            finally:
                if os.path.exists(tmp):os.unlink(tmp)
        for r in rows:
            if r['operation']=='delete':safe(root,r['path']).unlink()
        # Keep unrelated extra local files; no recursive directory deletion.
        print('PATCH_APPLIED',len(rows))
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('project',type=Path);p.add_argument('archive',type=Path);p.add_argument('--dry-run',action='store_true');a=p.parse_args();apply(a.project,a.archive,a.dry_run)

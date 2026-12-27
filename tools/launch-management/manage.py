#!/usr/bin/env python3
"""Read-only engineering baseline, ownership and task registration checks (Python 3.8+)."""
import argparse, hashlib, json, sys, re, os
from pathlib import Path, PurePosixPath
from fnmatch import fnmatchcase
ROOT = Path(__file__).resolve().parents[2]
DOC = 'docs/launch-management/'
MEDIA = {'.png','.jpg','.jpeg','.webp','.gif','.bmp','.tga','.psd','.svg','.mp3','.ogg','.wav','.m4a','.aac','.flac','.mp4','.webm','.ttf','.otf','.woff','.woff2'}
ROOTS = ['assets','tools','server','tests','reference','settings','.creator','docs']
TOP = ['project.json','package.json','package-lock.json','tsconfig.json','README.md','.gitignore','.gitattributes','Ravenholdt.tiled-project','start_story_studio.bat','DEV1220_check_resources.py','resource_check.json']
SKIP_DIRS = {'node_modules','library','temp','build','dist','__pycache__','.git','.story-studio','.pytest_cache'}

def load(p): return json.loads(p.read_text(encoding='utf-8'))
def dump(p,x):
    p.parent.mkdir(parents=True,exist_ok=True); p.write_text(json.dumps(x,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
def sha(p):
    h=hashlib.sha256()
    with p.open('rb') as f:
        for b in iter(lambda:f.read(1024*1024),b''):h.update(b)
    return h.hexdigest()
def normalized(s):
    if not isinstance(s,str) or not s or '\\' in s or ':' in s or s.startswith('/') or any(x in ('','.','..') for x in s.split('/')):raise ValueError('invalid project-relative path: '+str(s))
    return s

def tracked(root):
    result={}
    for name in TOP:
        p=root/name
        if p.is_file():result[name]=sha(p)
    for name in ROOTS:
        for directory,dirs,files in os.walk(root/name):
            d=Path(directory)
            dirs[:]=[x for x in dirs if x not in SKIP_DIRS and not x.startswith('.build') and not (d/x).is_symlink() and (d/x).relative_to(root).as_posix() not in ('docs/launch-management','tools/launch-management')]
            for file in files:
                p=d/file
                if p.is_symlink() or p.suffix.lower() in MEDIA or p.suffix.lower() in {'.pyc','.log','.sqlite','.db'}:continue
                result[p.relative_to(root).as_posix()]=sha(p)
    return dict(sorted(result.items()))

def digest(entries):return hashlib.sha256(json.dumps(entries,sort_keys=True,separators=(',',':'),ensure_ascii=False).encode()).hexdigest()
def compare(expected,actual):return {'missing':sorted(expected.keys()-actual.keys()),'added':sorted(actual.keys()-expected.keys()),'changed':sorted(k for k in expected.keys()&actual.keys() if expected[k]!=actual[k])}

def owner(path,rules):
    path=normalized(path)
    # Cocos sidecars follow their source, including directory sidecars.
    matchpath=path[:-5] if path.endswith('.meta') else path
    for r in rules:
        if any(fnmatchcase(matchpath,p) for p in r['patterns']):return r
    return {'owner':'UNASSIGNED','domain':'登记后再修改','consult':[]}

def validate_ledger(ledger,rules,baseline):
    errors=[]; tasks=ledger['tasks']; ids={t['id'] for t in tasks}; claims={}
    if len(ids)!=len(tasks):errors.append('duplicate task id')
    if ledger['baselineId']!=baseline['baselineId']:errors.append('ledger baseline mismatch')
    for t in tasks:
        tid=t['id']
        if tid.split('-')[0]!=t['owner']:errors.append(tid+': incorrect owner')
        for dep in t['dependencies']:
            if dep not in ids or dep==tid:errors.append(tid+': invalid dependency '+dep)
        if tid.startswith('A10-') and t['status']!='deferred':errors.append(tid+': PVP requires recorded scope approval and ledger policy change')
        if t['status'] not in {'ready','queued','deferred','in_progress','review','blocked','accepted'}:errors.append(tid+': unknown status')
        if t['status']=='in_progress' and not t['writeFiles']:errors.append(tid+': active task needs exact writeFiles')
        for f in t['writeFiles']:
            try:rule=owner(f,rules);o=rule['owner']
            except ValueError as e:errors.append(str(e));continue
            if o!=t['owner'] and f not in t.get('approvedCrossOwnerFiles',[]):errors.append(tid+': cross-owner/unassigned '+f+' ('+o+')')
            if t['status']=='in_progress':
                if rule.get('protected') and f not in t.get('approvedProtectedFiles',[]):errors.append(tid+': protected file needs explicit approval '+f)
                if f in claims:errors.append('active write collision: '+f+' '+claims[f]+' / '+tid)
                claims[f]=tid
    graph={t['id']:t['dependencies'] for t in tasks};visiting=set();seen=set()
    def visit(k):
        if k in visiting:errors.append('dependency cycle: '+k);return
        if k in seen or k not in graph:return
        visiting.add(k)
        for d in graph[k]:visit(d)
        visiting.remove(k);seen.add(k)
    for k in graph:visit(k)
    return errors

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--root',type=Path,default=ROOT); sub=p.add_subparsers(dest='cmd',required=True)
    v=sub.add_parser('verify');v.add_argument('--details',action='store_true'); sub.add_parser('ledger');o=sub.add_parser('owner');o.add_argument('paths',nargs='+'); c=sub.add_parser('preflight');c.add_argument('task');c.add_argument('paths',nargs='+',help='Exact proposed project-relative files'); z=sub.add_parser('check-patch');z.add_argument('task');z.add_argument('zip',type=Path)
    args=p.parse_args();root=args.root.resolve();b=load(root/DOC/'baseline.json');r=load(root/DOC/'ownership.json')['rules'];l=load(root/DOC/'tasks.json')
    if args.cmd=='verify':
        if digest(b['files'])!=b['sourceDigest']:print('INVALID_MANIFEST');return 2
        actual=tracked(root);d=compare(b['files'],actual); print(json.dumps({'baseline':b['baselineId'],'expected':len(b['files']),'actual':len(actual),'diff':{k:len(v) for k,v in d.items()},**({'paths':d} if args.details else {})},ensure_ascii=False,indent=2));return int(any(d.values()))
    if args.cmd=='owner':
        for f in args.paths:print(json.dumps({'path':f,**owner(f,r)},ensure_ascii=False))
        return 0 if all(owner(f,r)['owner']!='UNASSIGNED' for f in args.paths) else 1
    errors=validate_ledger(l,r,b)
    if args.cmd=='ledger':print(json.dumps({'tasks':len(l['tasks']),'errors':errors},ensure_ascii=False));return int(bool(errors))
    t=next((x for x in l['tasks'] if x['id']==args.task),None)
    merging=args.cmd=='check-patch'
    if merging:
        import zipfile, stat
        with zipfile.ZipFile(args.zip) as z:
            paths=[];seen=set()
            for item in z.infolist():
                if item.is_dir():continue
                f=normalized(item.filename)
                if f.casefold() in seen or stat.S_ISLNK(item.external_attr>>16):errors.append('duplicate or symlink ZIP entry: '+f)
                seen.add(f.casefold());paths.append(f)
            if not paths:errors.append('empty ZIP')
    else:paths=args.paths
    if not t:errors.append('unknown task')
    else:
        if t['status'] not in (('review','in_progress') if merging else ('in_progress',)):errors.append('task status not allowed: '+t['status'])
        status={x['id']:x['status'] for x in l['tasks']}
        for d in t['dependencies']:
            if status.get(d)!='accepted':errors.append('dependency not accepted: '+d)
        for f in paths:
            rule=owner(f,r);o=rule['owner']
            if rule.get('protected') and f not in t.get('approvedProtectedFiles',[]):errors.append('protected file approval required: '+f)
            if o!=t['owner'] and f not in t.get('approvedCrossOwnerFiles',[]):errors.append('owner approval required: '+f+' ('+o+')')
            if f not in t['writeFiles']:errors.append('not registered: '+f)
            for other in l['tasks']:
                if other['id']!=t['id'] and other['status']=='in_progress' and f in other['writeFiles']:errors.append('collision: '+f+' '+other['id'])
        if compare(b['files'],tracked(root))!={'missing':[],'added':[],'changed':[]}:errors.append('baseline drift: run verify --details; do not overwrite')
    print(json.dumps({'task':args.task,'ok':not errors,'errors':errors},ensure_ascii=False,indent=2));return int(bool(errors))
if __name__=='__main__':
    try:sys.exit(main())
    except (ValueError,KeyError,OSError) as e:print(str(e),file=sys.stderr);sys.exit(2)

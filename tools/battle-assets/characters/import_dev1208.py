#!/usr/bin/env python3
"""DEV1208: guarded raw asset installation, pre-Creator rollback, metadata/approval audit.
Run with Creator CLOSED and exclusive access to a fresh project copy. Never creates meta,
changes authority, or edits binding source. Metadata audit is not native render proof.
"""
import argparse, hashlib, json, re, shutil, uuid
from pathlib import Path

ROOT=Path(__file__).resolve().parents[3]
MANIFEST='tools/battle-assets/candidates/DEV1207-integration/registration_manifest.json'
APPROVAL='tools/battle-assets/candidates/DEV1207-integration/approval_template.json'
JOURNAL='tools/battle-assets/candidates/DEV1208-import-journal.json'
LEGACY={'rh.lorn','rh.elia','rh.kai','rh.veil','story.bandit','story.bandit.leader','story.s33.archer','story.s33.pursuer','story.driver'}
def read(p): return json.loads(p.read_text(encoding='utf-8'))
def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
def need(cond,msg):
    if not cond: raise ValueError(msg)
def safe(root,rel):
    need(isinstance(rel,str) and re.fullmatch(r'[A-Za-z0-9_.\-/]+',rel) and all(x not in ('','.','..') for x in rel.split('/')), 'unsafe path '+str(rel))
    p=root
    for part in rel.split('/'):
        p=p/part; need(not p.is_symlink(),'symlink prohibited '+str(p))
    return p

def contract(root):
    m=read(root/MANIFEST); rows=m['actors']; files={}
    need(m['variant']=='hd' and len(rows)==28 and len({a['actor'] for a in rows})==28,'invalid baseline manifest')
    for a in rows:
        actor=a['actor']; need(re.fullmatch('[a-z][a-z0-9_]*',actor) and a['templateId'] is None and a['registered'] is False,'invalid actor')
        pref='ravenholdt/battle-cutout-characters/'+actor+'/'
        extra={f'ravenholdt/{d}/{actor}.png' for d in ('battle-art/actor','character-avatars','portraits')}
        need(extra<=set(a['files']) and pref+'rig.json' in a['files'] and len(a['files'])==a['parts']+4,'file contract')
        for p,h in a['files'].items():
            need(p in extra or (p.startswith(pref) and re.fullmatch(r'(rig\.json|[a-zA-Z0-9_]+\.png)',p[len(pref):])),'resource outside scope')
            need(p not in files and re.fullmatch('[0-9a-f]{64}',h),'duplicate or invalid hash');files[p]=h
    need(len(files)==601,'file total');return m,files

def validate_payload(root,payload):
    m,files=contract(root); need(read(payload/'registration_manifest.json')==m,'payload manifest differs from pinned project manifest')
    src=payload/'resources';need(src.is_dir() and not src.is_symlink(),'missing resources')
    need({p.relative_to(src).as_posix() for p in src.rglob('*') if p.is_file()}==set(files),'payload file set mismatch')
    for rel,h in files.items(): need(sha(safe(src,rel))==h,'payload hash '+rel)
    return files

def preflight(root,payload):
    files=validate_payload(root,payload); base=root/'assets/resources'; need(base.is_dir() and not base.is_symlink(),'invalid project resources')
    need(not (root/JOURNAL).exists(),'install journal already exists')
    for rel in files:
        dest=safe(base,rel);need(not dest.exists() and not dest.with_name(dest.name+'.meta').exists(),'destination collision '+rel)
        for parent in dest.parents:
            if parent==base: break
            need(not parent.exists() or parent.is_dir(),'parent collision '+str(parent))
    return files

def install(root,payload):
    files=preflight(root,payload);base=root/'assets/resources';created=[];dirs=[];journal=root/JOURNAL;journal_created=False
    try:
        for rel,h in files.items():
            dst=safe(base,rel); missing=[];parent=dst.parent
            while not parent.exists(): missing.append(parent);parent=parent.parent
            for d in reversed(missing):
                d.mkdir();dirs.append(d)
            with dst.open('xb') as out:
                created.append(dst)
                with safe(payload/'resources',rel).open('rb') as inp: shutil.copyfileobj(inp,out)
            need(sha(dst)==h,'postcopy hash '+rel)
        with journal.open('x',encoding='utf8') as out:
            journal_created=True;json.dump({'version':'DEV1208','files':files,'createdDirs':[d.relative_to(base).as_posix() for d in dirs]},out,indent=2)
    except Exception:
        if journal_created: journal.unlink()
        for p in reversed(created): p.unlink()
        for d in reversed(dirs): d.rmdir()
        raise
    return {'installed':len(created),'newDirectories':len(dirs),'creatorMetaGenerated':0}

def rollback(root):
    _,files=contract(root);base=root/'assets/resources';journal=root/JOURNAL;j=read(journal)
    need(j['files']==files,'journal mismatch');dirs=[safe(base,d) for d in j['createdDirs']]
    permitted={p for rel in files for p in safe(base,rel).parents if p!=base and p.is_relative_to(base)}
    need(len(dirs)==len(set(dirs)) and set(dirs)<=permitted,'invalid directory journal')
    for rel,h in files.items():
        p=safe(base,rel);need(p.is_file() and sha(p)==h and not p.with_name(p.name+'.meta').exists(),'rollback blocked by missing, edited or imported resource '+rel)
    for d in dirs:
        need(not d.with_name(d.name+'.meta').exists() and all(p in dirs or p.relative_to(base).as_posix() in files for p in d.iterdir()),'rollback blocked by imported or extra directory contents')
    for rel in files: safe(base,rel).unlink()
    for d in sorted(dirs,key=lambda p:len(p.parts),reverse=True): d.rmdir()
    journal.unlink();return {'removed':len(files),'preservedExistingAssets':True}

def authority(root):
    packs={}
    for p in sorted((root/'assets/resources/v11packs').glob('*.json')):
        packs[p.name]=[{'id':u['id'],'name':u.get('name','')} for u in read(p)['units']]
    return packs

def audit(root,approval=None):
    m,files=contract(root);base=root/'assets/resources';packs=authority(root);units={u['id'] for rows in packs.values() for u in rows}; names={u['name'] for rows in packs.values() for u in rows}
    app=read(approval or root/APPROVAL)['actors']; need(len(app)==28 and {a['actorId'] for a in app}=={a['actor'] for a in m['actors']},'approval row set mismatch')
    by={a['actorId']:a for a in app}; declared=[a['templateId'] for a in app if a['templateId'] is not None]; need(all(isinstance(x,str) for x in declared),'invalid templateId type')
    # UUID uniqueness against all existing resources (including directory and submeta UUIDs).
    uuids={}; metadata={}
    for p in base.rglob('*.meta'):
        try:
            v=read(p)
            if not isinstance(v,dict) or not isinstance(v.get('subMetas',{}),dict) or not all(isinstance(x,dict) for x in v.get('subMetas',{}).values()): continue
            metadata[p]=v
            for x in [v,*v.get('subMetas',{}).values()]:
                if isinstance(x.get('uuid'),str): uuids.setdefault(x['uuid'],[]).append(p)
        except (ValueError,TypeError,AttributeError): pass
    def meta_ok(p):
        v=metadata.get(p.with_name(p.name+'.meta'),{}); u=v.get('uuid','')
        try: uuid.UUID(u)
        except (ValueError,TypeError,AttributeError): return False
        if len(uuids.get(u,[]))!=1 or v.get('imported') is not True: return False
        if p.suffix=='.json': return v.get('importer')=='json'
        frames=[x for x in v.get('subMetas',{}).values() if x.get('importer')=='sprite-frame' and x.get('name')=='spriteFrame' and x.get('imported') is True and isinstance(x.get('uuid'),str) and x['uuid'].startswith(u+'@') and len(uuids.get(x['uuid'],[]))==1]
        return v.get('importer')=='image' and len(frames)==1
    rows=[]; bindings=[]
    for a in m['actors']:
        ap=by[a['actor']]; tid=ap['templateId']; actual=0; imported=0
        for rel,h in a['files'].items():
            p=safe(base,rel)
            if p.is_file() and sha(p)==h:
                actual+=1; imported+=int(meta_ok(p))
        reasons=[]
        if tid is None: reasons.append('authority_id_missing')
        elif tid not in units or '__story__' in tid or '__loadout__' in tid or tid in LEGACY or declared.count(tid)!=1: reasons.append('authority_id_invalid_or_reserved')
        if tid is not None and any(u['name']!=a['name'] for entries in packs.values() for u in entries if u['id']==tid): reasons.append('authority_identity_name_mismatch')
        # Metadata alone cannot attest native rendering or authorize a production identity.
        reasons.append('native_render_and_authority_signoff_required')
        if ap.get('conceptApproved') is not True or ap.get('visualApproved') is not True or not str(ap.get('reviewNote','')).strip(): reasons.append('review_pending')
        if ap.get('creatorImported') is not True or imported!=len(a['files']): reasons.append('creator_metadata_pending')
        if actual!=len(a['files']): reasons.append('raw_assets_missing_or_modified')
        if type(ap.get('initialFacing')) is not int or ap['initialFacing'] not in (-1,1): reasons.append('facing_pending')
        rows.append({'actor':a['actor'],'name':a['name'],'conceptReview':a['conceptReview'],'templateId':tid,'exactIdMatches':sorted({a['actor'],'rh.'+a['actor']}&units),'exactNameMatch':a['name'] in names,'expectedFiles':len(a['files']),'rawVerified':actual,'metadataVerified':imported,'blockers':reasons})
        if not reasons: bindings.append({'templateId':tid,'actorId':a['actor'],'initialFacing':ap['initialFacing'],'conceptApproved':True,'visualApproved':True,'creatorImported':True})
    return {'version':'DEV1208','authorityPacks':packs,'distinctTemplateIds':len(units),'actors':rows,'rawVerified':sum(a['rawVerified'] for a in rows),'metadataVerified':sum(a['metadataVerified'] for a in rows),'bindingCandidates':bindings,'nativeRenderVerified':False,'note':'Read-only audit. Metadata structure is not proof of native import/render. Binding candidates are never applied automatically.'}

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('command',choices=['preflight','install','rollback','audit']);p.add_argument('--project',type=Path,default=ROOT);p.add_argument('--payload',type=Path);p.add_argument('--approval',type=Path);a=p.parse_args();root=a.project.resolve()
    if a.command in ('install','preflight'): need(a.payload is not None,'--payload required')
    result=({'readyFiles':len(preflight(root,a.payload.resolve()))} if a.command=='preflight' else install(root,a.payload.resolve()) if a.command=='install' else rollback(root) if a.command=='rollback' else audit(root,a.approval))
    print(json.dumps(result,ensure_ascii=False,indent=2))
if __name__=='__main__':main()

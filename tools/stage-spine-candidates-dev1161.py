#!/usr/bin/env python3
"""Opt-in import/activation helper. Never marks Cocos/Spine as validated itself."""
import argparse, hashlib, json, os, shutil, tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
DOC='reference/RH35_DEV1161_SPINE_CANDIDATE_DOCS'
HEROES=('lorn','elia','kai','veil')
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def read(p):return json.loads(p.read_text(encoding='utf-8'))
def atomic_json(p,data):
 fd,tmp=tempfile.mkstemp(dir=p.parent,prefix='.dev1161-')
 try:
  with os.fdopen(fd,'w',encoding='utf-8') as f:f.write(json.dumps(data,ensure_ascii=False,indent=2)+'\n')
  os.chmod(tmp,p.stat().st_mode);os.replace(tmp,p)
 finally:
  if os.path.exists(tmp):os.unlink(tmp)
def operate(root, action, heroes, verified=False):
 root=root.resolve();docs=root/DOC;reg=root/'assets/resources/story/character_presentations.json';res=root/'assets/resources/ravenholdt/battle-spine-dev1161';candidate=read(docs/'candidate_registry.json');base=read(reg);metrics={r['hero']:r for r in read(docs/'rig_metrics.json')}
 if action=='enable' and not verified:raise ValueError('Cocos import/preview must be manually verified before enable')
 tasks=[]
 for hero in heroes:
  if hero not in HEROES:raise ValueError(hero)
  old=next(c for c in base['characters'] if c['id']==hero)['slots'];new=next(c for c in candidate['characters'] if c['id']==hero)['slots']['battle']
  if old.get('battle') not in ({'kind':'static'},new):raise ValueError('Unexpected current battle profile: '+hero)
  if action in ('stage','enable'):
   for filename,digest in metrics[hero]['files'].items():
    if filename not in (hero+'.json',hero+'.png',hero+'.atlas'):raise ValueError('unexpected resource')
    src=docs/'rigs'/hero/filename;dst=res/hero/filename
    if sha(src)!=digest:raise ValueError('candidate digest mismatch: '+filename)
    if dst.exists() and sha(dst)!=digest:raise ValueError('refusing to overwrite: '+str(dst))
    if action=='enable':
     if not dst.is_file():raise ValueError('stage first: '+str(dst))
     meta=dst.with_name(dst.name+'.meta')
     if not meta.is_file():raise ValueError('import via Cocos first: '+str(dst))
     info=read(meta)
     if not info.get('uuid') or not info.get('imported'):raise ValueError('not imported: '+str(dst))
     if filename.endswith('.json') and 'spine' not in str(info.get('importer','')).lower():raise ValueError('JSON not imported as Spine: '+str(dst))
    tasks.append((src,dst))
  if action=='enable':old['battle']=new
  elif action=='disable':old['battle']={'kind':'static'}
 if action=='stage':
  for src,dst in tasks:
   dst.parent.mkdir(parents=True,exist_ok=True)
   if not dst.exists():shutil.copyfile(src,dst)
 else:atomic_json(reg,base)
 print('SPINE_CANDIDATE',action,','.join(heroes),'(manual native validation required)')
if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('action',choices=['stage','enable','disable']);p.add_argument('--hero',choices=HEROES,action='append',required=True);p.add_argument('--verified-in-editor',action='store_true');a=p.parse_args();operate(ROOT,a.action,list(dict.fromkeys(a.hero)),a.verified_in_editor)

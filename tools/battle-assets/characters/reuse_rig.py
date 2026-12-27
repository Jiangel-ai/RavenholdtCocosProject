#!/usr/bin/env python3
"""Build an offline skin from existing motions, never author new animation tracks.
Input: prepared independent art + explicit local setup/slot geometry + RGBA parts.
Only the character production workspace may be changed; no runtime registration.
"""
import argparse, copy, hashlib, importlib.util, json, math, re, shutil, tempfile
from pathlib import Path
from PIL import Image
HERE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('compiler',HERE.parent/'compile.py');c=importlib.util.module_from_spec(spec);spec.loader.exec_module(c)

def read(p): return json.loads(p.read_text(encoding='utf8'))
def write(p,d): p.write_text(json.dumps(d,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
def digest(d): return hashlib.sha256(json.dumps(d,sort_keys=True,separators=(',',':'),ensure_ascii=False).encode()).hexdigest()
def require(ok,message):
 if not ok: raise ValueError(message)
def donor_for(ref):
 kind,sep,id=ref.partition(':');require(sep and re.fullmatch('[a-z][a-z0-9_]*',id),'use runtime:<id> or draft:<id>')
 if kind=='runtime': source=HERE.parent/'motions.json'
 elif kind=='draft': source=HERE/id/'rig_draft/motions.json'
 else: raise ValueError('unknown donor kind')
 a=next((a for a in read(source)['actors'] if a['id']==id),None);require(a is not None,'unknown donor');c.validate(a);return a

def retarget(actor_id,donor,geometry):
 """Only setup offsets and visible attachments change; all donor tracks remain exact."""
 require(re.fullmatch('[a-z][a-z0-9_]*',actor_id) and actor_id!=donor['id'],'distinct valid target id required')
 require(set(geometry)=={'bones','slots','jointPairs'},'geometry requires bones, slots, jointPairs only')
 bones=copy.deepcopy(geometry['bones']);slots=copy.deepcopy(geometry['slots']);pairs=geometry['jointPairs']
 require([(b['name'],b.get('parent')) for b in bones]==[(b['name'],b.get('parent')) for b in donor['bones']],'donor hierarchy/order must be preserved; unused bones may have no slots')
 require(all(math.isfinite(b.get(k,0)) for b in bones for k in ('x','y')),'nonfinite setup offset')
 require(bones[0]['name']=='root' and not bones[0].get('x',0) and not bones[0].get('y',0),'root must remain at foot anchor')
 names={s['name'] for s in slots};require(isinstance(pairs,list) and pairs,'explicit joint pairs required')
 require(all(isinstance(p,list) and len(p)==2 and p[0]!=p[1] and set(p)<=names for p in pairs),'invalid joint pair')
 require(len({tuple(sorted(p)) for p in pairs})==len(pairs),'duplicate joint pair')
 require(set().union(*(set(p) for p in pairs))==names,'each visible slot needs a joint check')
 a=dict(id=actor_id,cutout='battle-cutout-dev1177/'+actor_id,native=None,bones=bones,slots=slots,animations=copy.deepcopy(donor['animations']));c.validate(a);return a

def build(actor_id,ref,geometry_path,parts_dir):
 require(re.fullmatch('[a-z][a-z0-9_]*',actor_id),'invalid target id')
 cat_path=HERE/'catalog.json';cat=read(cat_path);row=next((r for r in cat['actors'] if r['id']==actor_id),None)
 require(row and row['conceptReview']=='approved' and row['static']=='prepared' and row['rig']=='missing' and row['runtime']=='unregistered' and row['templateId'] is None,'target must be approved, static prepared, unregistered, without draft')
 p=HERE/actor_id;out=p/'rig_draft';require(not out.exists(),'no overwrite')
 manifest=read(p/'static_manifest.json');require(manifest['id']==actor_id and manifest['facing']=='right','invalid static manifest')
 for f in manifest['files']:
  name=Path(f['file']).name;require(f['file']==actor_id+'/'+name and hashlib.sha256((p/name).read_bytes()).hexdigest()==f['sha256'],'static hash mismatch')
 donor=donor_for(ref);geometry=read(geometry_path);a=retarget(actor_id,donor,geometry)
 slots=a['slots'];rig=dict(version=1,hero=actor_id,slots=[{k:s[k] for k in ('name','width','height')} for s in slots],animations={n:c.sample(a['bones'],slots,m['bones'],m['duration'],m['steps']) for n,m in a['animations'].items()})
 # Reuse the existing checker at its original canvas scale and alpha threshold.
 spec=importlib.util.spec_from_file_location("reuse_checker",HERE/"check.py");check=importlib.util.module_from_spec(spec);spec.loader.exec_module(check)
 ims={}
 for s in slots:
  f=parts_dir/(s['name']+'.png');im=Image.open(f);require(im.mode=='RGBA' and im.getchannel('A').getbbox(),'nonempty RGBA part required: '+s['name']);ims[s['name']]=im.getchannel('A').copy()
 mins={tuple(p):10**9 for p in geometry['jointPairs']};frames=0
 for n,m in rig['animations'].items():
  fs=m['frames'];frames+=len(fs)
  if n in ('idle','move'): require(fs[0]==fs[-1],'loop mismatch: '+n)
  for i,frame in enumerate(fs):
   masks={s['name']:check.alpha_mask(ims[s['name']],s,frame[j*5:j*5+5]) for j,s in enumerate(slots)}
   for pair in mins:
    overlap=check.overlap(masks[pair[0]],masks[pair[1]]);require(overlap>0,f'disconnected: {n} frame {i} {pair}');mins[pair]=min(mins[pair],overlap)
 with tempfile.TemporaryDirectory(dir=p) as tmp:
  staged=Path(tmp)/'rig_draft';staged.mkdir()
  for s in slots: shutil.copyfile(parts_dir/(s['name']+'.png'),staged/(s['name']+'.png'))
  write(staged/'motions.json',dict(schemaVersion=1,status='offline_draft',actors=[a]));write(staged/'rig.json',rig)
  write(staged/'review.json',dict(status='offline_draft',donor=ref,donorAnimationSHA256=digest(donor['animations']),animationReuse='exact',jointPairs=geometry['jointPairs'],frames=frames,minimumJointOverlap={'+'.join(k):v for k,v in mins.items()},sourceCoverage='not_measured_external_parts',notes=['No new tracks; geometry/parts only.','Source coverage and visual acceptance still require review.','No runtime binding.']))
  write(staged/'reuse_geometry.json',geometry)
  staged.rename(out)
  row['rig']='draft';row['notes']='复用 '+ref+' 全部动作轨道；分件覆盖、视觉及实机待验收'
  try: write(cat_path,cat)
  except Exception:
   shutil.rmtree(out);raise
 print('REUSED_DRAFT',actor_id,ref,len(a['animations']),frames)

if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--actor',required=True);p.add_argument('--donor',required=True);p.add_argument('--geometry',required=True,type=Path);p.add_argument('--parts',required=True,type=Path);a=p.parse_args();build(a.actor,a.donor,a.geometry,a.parts)

#!/usr/bin/env python3
"""Compile the canonical authored bone tracks into native Spine and sampled Cocos cutout JSON.
Only animation JSON is written. Never touches textures, UUIDs, registry or gameplay.
"""
import argparse, json, math, re, hashlib
import numpy as np
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
RES=ROOT/'assets/resources/ravenholdt'
SOURCE=Path(__file__).with_name('motions.json')
MOTIONS='idle move attack attack_heavy cast hit hit_heavy displaced guard reaction heal status death spawn withdraw interact'.split()
def read(p):return json.loads(p.read_text(encoding='utf-8'))
def dump(d):return json.dumps(d,ensure_ascii=False,indent=2)+'\n'
def interp(keys,t,k,default):
 if not keys:return default
 if t<=keys[0]['time']:return keys[0].get(k,default)
 for a,b in zip(keys,keys[1:]):
  if t<=b['time']:
   q=(t-a['time'])/(b['time']-a['time']);return a.get(k,default)*(1-q)+b.get(k,default)*q
 return keys[-1].get(k,default)
def matrices(bones,tracks,t):
 # affine (a,b,c,d,x,y), Y up, no shear, setup translation only.
 out={}
 for b in bones:
  tr=tracks.get(b['name'],{});r=math.radians(interp(tr.get('rotate'),t,'angle',0));sx=interp(tr.get('scale'),t,'x',1);sy=interp(tr.get('scale'),t,'y',1)
  x=b.get('x',0)+interp(tr.get('translate'),t,'x',0);y=b.get('y',0)+interp(tr.get('translate'),t,'y',0)
  m=np.array([[math.cos(r)*sx,-math.sin(r)*sy,x],[math.sin(r)*sx,math.cos(r)*sy,y],[0,0,1]])
  out[b['name']]=out[b['parent']]@m if b.get('parent') else m
 return {n:(m[0,0],m[0,1],m[1,0],m[1,1],m[0,2],m[1,2]) for n,m in out.items()}

def sample(bones,slots,tracks,duration,steps):
 frames=[]
 for i in range(steps+1):
  m=matrices(bones,tracks,duration*i/steps);f=[]
  for s in slots:
   a,b,c,d,x,y=m[s['bone']];sx=math.hypot(a,c);sy=(a*d-b*c)/sx;u,v=s['x'],s['y'];f.extend(round(float(z),5) for z in (a*u+b*v+x,c*u+d*v+y,math.degrees(math.atan2(c,a)),sx,sy))
  frames.append(f)
 return dict(duration=duration,frames=frames)
def validate(actor):
 assert re.fullmatch(r'[a-z][a-z0-9_]*',actor['id'])
 h=actor['id'];assert re.fullmatch(r'battle-cutout-(?:dev[0-9]+|characters)/'+h,actor['cutout'])
 if actor.get('native'):assert re.fullmatch(r'battle-spine-dev[0-9]+/'+h+'/'+h+r'\.json',actor['native'])
 names=set()
 for b in actor['bones']:
  assert re.fullmatch(r'[A-Za-z0-9_]+',b['name']) and b['name'] not in names and (not b.get('parent') or b['parent'] in names),b
  assert set(b)<= {'name','parent','x','y'},b
  names.add(b['name'])
 assert set(actor['animations'])==set(MOTIONS)
 assert 1<=len(actor['slots'])<=32 and len({s['name'] for s in actor['slots']})==len(actor['slots'])
 for s in actor['slots']:assert re.fullmatch(r'[A-Za-z0-9_]+',s['name']) and s['bone'] in names and all(math.isfinite(s[k]) for k in ('x','y','width','height')) and 0<s['width']<512 and 0<s['height']<512
 for n,m in actor['animations'].items():
  d=m['duration'];assert 0<d<=5 and 2<=m['steps']<=399 and m['bones'],n
  for bone,tr in m['bones'].items():
   assert bone in names and tr,n
   for kind,keys in tr.items():
    assert kind in ('rotate','translate','scale') and len(keys)>=2 and keys[0]['time']==0 and abs(keys[-1]['time']-d)<1e-6,(n,bone,kind)
    assert all(a['time']<b['time'] for a,b in zip(keys,keys[1:])),(n,bone,kind)
    if kind=='rotate':assert all(abs(a['angle']-b['angle'])<180 for a,b in zip(keys,keys[1:])),(n,bone,'rotation jump')
    fields={'rotate':{'time','angle'},'translate':{'time','x','y'},'scale':{'time','x','y'}}[kind]
    for k in keys:
     assert set(k)==fields and all(math.isfinite(v) for v in k.values()),k
     if kind=='scale':assert k['x']>0 and k['y']>0 and k['x']==k['y'],'uniform scale only'
def outputs(actor):
 validate(actor);h=actor['id'];cut=RES/actor['cutout']/'rig.json';r=read(cut)
 assert r['hero']==h and r['slots']==[{k:s[k] for k in ('name','width','height')} for s in actor['slots']]
 for s in r['slots']:assert (cut.parent/(s['name']+'.png')).is_file()
 r['animations']={n:sample(actor['bones'],actor['slots'],m['bones'],m['duration'],m['steps']) for n,m in actor['animations'].items()}
 yield cut,r
 if actor.get('native'):
  p=RES/actor['native'];d=read(p);assert d['bones']==actor['bones']
  att=d['skins'][0]['attachments'];assert [s['name'] for s in d['slots']]==[s['name'] for s in actor['slots']]
  for s,slot in zip(actor['slots'],d['slots']):
   a=att[slot['name']][slot['attachment']];assert s['bone']==slot['bone'] and all(s[k]==a[k] for k in ('x','y','width','height'))
  d['animations']={n:{'bones':m['bones']} for n,m in actor['animations'].items()};yield p,d
def main():
 p=argparse.ArgumentParser();p.add_argument('--check',action='store_true');p.add_argument('--actor',action='append');p.add_argument('--roster',action='store_true',help='Also compile the repaired DEV1220 roster');a=p.parse_args();src=read(SOURCE);assert src['schemaVersion']==1
 actors=src['actors'];
 if a.roster or (a.actor and any(x not in {b['id'] for b in actors} for x in a.actor)):actors=actors+read(SOURCE.with_name('motion-overrides-dev1220.json'))['actors']
 assert len({x['id'] for x in actors})==len(actors)
 selected=[x for x in actors if not a.actor or x['id'] in a.actor];assert selected and (not a.actor or set(a.actor)=={x['id'] for x in selected})
 # Official visual approval freezes the sampled rig, including hand-authored post-compile fixes.
 # Legacy source tracks are not a lossless representation of the approved revision.
 catalog=ROOT/'assets/resources/story/approved_actor_catalog.json'
 approved={a['actor']:a for a in read(catalog)['actors']} if catalog.is_file() else {}
 frozen=[a for a in selected if a['id'] in approved and 'ravenholdt/'+a['cutout']+'/rig.json'==approved[a['id']]['model']]
 for actor in frozen:
  entry=approved[actor['id']];rig=ROOT/'assets/resources'/entry['model']
  assert hashlib.sha256(rig.read_bytes()).hexdigest()==entry['rigSha256'],'approved rig differs from reviewed revision: '+str(rig)
  print('APPROVED_RIG_PRESERVED',actor['id'])
 # Validate every non-approved actor before any write.
 results=[(p,d) for actor in selected if actor not in frozen for p,d in outputs(actor)]
 for p,d in results:
  if a.check:assert read(p)==d,'stale generated file: '+str(p)
  else:p.write_text(dump(d),encoding='utf-8')
 print('BATTLE_ASSETS_'+('CHECK' if a.check else 'COMPILE')+'_OK',len(selected),'actors',len(results),'outputs')
if __name__=='__main__':main()

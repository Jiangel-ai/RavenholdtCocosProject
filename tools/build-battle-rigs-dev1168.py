#!/usr/bin/env python3
"""Stage original Spine sources and generate standard Cocos cutout assets from the same rig.
No native importer metadata is fabricated. Run only on a clean source tree.
"""
import json, math, re, shutil, uuid, importlib.util
from pathlib import Path
from PIL import Image
ROOT=Path(__file__).resolve().parents[1]
HEROES=('lorn','elia','kai','veil')
GROUPS={h:('reference/RH35_DEV1163_LORN_REFINEMENT_DOCS','battle-spine-dev1163') if h=='lorn' else ('reference/RH35_DEV1164_TEAM_PARTS_DOCS','battle-spine-dev1164') for h in HEROES}
RES=ROOT/'assets/resources/ravenholdt'
REG=ROOT/'assets/resources/story/character_presentations.json'
def read(p):return json.loads(p.read_text())
def write(p,d):p.write_text(json.dumps(d,ensure_ascii=False,indent=2)+'\n')
def uid(p):return str(uuid.uuid5(uuid.NAMESPACE_URL,'ravenholdt-dev1168/'+p.relative_to(ROOT).as_posix()))
def meta(p,importer,ver,files):
 write(Path(str(p)+'.meta'),dict(ver=ver,importer=importer,imported=True,uuid=uid(p),files=files,subMetas={},userData={}))
def directory(p):
 p.mkdir(parents=True,exist_ok=True)
 meta(p,'directory','1.2.0',[])
def image_meta(p,w,h):
 # Standard image metadata, derived from existing project sprite settings, not a Spine import record.
 d=read(RES/'portraits/lorn.png.meta');old=d['uuid'];new=uid(p)
 d=json.loads(json.dumps(d).replace(old,new));d['uuid']=new
 for s in d['subMetas'].values():
  s['displayName']=p.stem
  u=s['userData']
  if s['importer']=='sprite-frame':
   u.update(trimThreshold=1,rotated=False,offsetX=0,offsetY=0,trimX=0,trimY=0,width=w,height=h,rawWidth=w,rawHeight=h)
   v=u.get('vertices',{});v.update(rawPosition=[-w/2,-h/2,0,w/2,-h/2,0,-w/2,h/2,0,w/2,h/2,0],uv=[0,h,w,h,0,0,w,0],nuv=[0,0,1,0,0,1,1,1],minPos=[-w/2,-h/2,0],maxPos=[w/2,h/2,0])
  elif s['importer']=='texture':u.update(wrapModeS='clamp-to-edge',wrapModeT='clamp-to-edge')
 write(Path(str(p)+'.meta'),d)
def main():
 spec=importlib.util.spec_from_file_location('rig',ROOT/'tools/build-lorn-parts-dev1162.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
 reg=read(REG);base=RES/'battle-cutout-dev1168';directory(base)
 for h,(doc,folder) in GROUPS.items():
  src=ROOT/doc/'rigs'/h;native=RES/folder/h;native.mkdir(parents=True,exist_ok=True)
  # Native source files intentionally have no .meta until Creator imports them.
  for ext in ('.json','.atlas','.png'):shutil.copyfile(src/(h+ext),native/(h+ext))
  data=read(src/(h+'.json'));out=base/h;directory(out)
  atlas=Image.open(src/(h+'.png')).convert('RGBA');lines=(src/(h+'.atlas')).read_text().splitlines();regions={}
  for i,line in enumerate(lines):
   if i>=5 and line and not line.startswith(' '):
    x,y=map(int,lines[i+2].split(':')[1].split(','));w,hh=map(int,lines[i+3].split(':')[1].split(','));regions[line]=(x,y,w,hh)
  slots=[];attachments=data['skins'][0]['attachments']
  for s in data['slots']:
   n=s['name'];a=attachments[n][s['attachment']];x,y,w,hh=regions[a['path']];p=out/(n+'.png');atlas.crop((x,y,x+w,y+hh)).save(p);image_meta(p,w,hh)
   slots.append(dict(name=n,bone=s['bone'],x=a['x'],y=a['y'],width=a['width'],height=a['height']))
  # Use sampled world poses from the same Spine timelines, not synthetic whole-image motion.
  animations={}
  for name,anim in data['animations'].items():
   duration=max(k['time'] for tracks in anim['bones'].values() for frames in tracks.values() for k in frames);steps=max(2,math.ceil(duration*60));poses=[]
   for i in range(steps+1):
    matrices=m.transforms(data,name,duration*i/steps);frame=[]
    for s in slots:
     mat=matrices[s['bone']];a,b,c,d=mat[0,0],mat[0,1],mat[1,0],mat[1,1];x=a*s['x']+b*s['y']+mat[0,2];y=c*s['x']+d*s['y']+mat[1,2];sx=math.hypot(a,c);sy=(a*d-b*c)/sx
     frame.extend(round(float(v),5) for v in (x,y,math.degrees(math.atan2(c,a)),sx,sy))
    poses.append(frame)
   animations[name]=dict(duration=duration,frames=poses)
  p=out/'rig.json';write(p,dict(version=1,hero=h,slots=[{k:s[k] for k in ('name','width','height')} for s in slots],animations=animations));meta(p,'json','2.0.1',['.json'])
  profile=next(c['slots']['battle'] for c in read(ROOT/doc/'candidate_registry.json')['characters'] if c['id']==h)
  next(c for c in reg['characters'] if c['id']==h)['slots']['battle']=profile
 write(REG,reg)
if __name__=='__main__':main()

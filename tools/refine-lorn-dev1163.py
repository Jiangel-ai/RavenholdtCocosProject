#!/usr/bin/env python3
"""Compact region atlas and bounded sampled foot-contact correction, not native IK.
Preserves source art, attachment world geometry, root and all non-move animations.
"""
import importlib.util, json, math, hashlib
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.spatial import ConvexHull
ROOT=Path(__file__).resolve().parents[1]
BASE=ROOT/'reference/RH35_DEV1162_LORN_PARTS_DOCS'; OUT=ROOT/'reference/RH35_DEV1163_LORN_REFINEMENT_DOCS'; RIG=OUT/'rigs/lorn'
spec=importlib.util.spec_from_file_location('base_builder',ROOT/'tools/build-lorn-parts-dev1162.py'); base=importlib.util.module_from_spec(spec);spec.loader.exec_module(base)
def read(p):return json.loads(p.read_text(encoding='utf8'))
def dump(p,obj):p.write_text(json.dumps(obj,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def boot_points(data,parts):
 result={}
 for n in ('boot_l','boot_r'):
  im=parts[n];w,h=im.size;a=data['skins'][0]['attachments'][n][n]; yy,xx=np.where(np.asarray(im)[:,:,3]>127)
  pts=np.column_stack((a['x']-a['width']/2+(xx+.5)*a['width']/w,a['y']+a['height']/2-(yy+.5)*a['height']/h)); pts=pts[ConvexHull(pts).vertices];result[n]=np.column_stack((pts,np.ones(len(pts)))).T
 return result
def floor(data,points,name,t):
 mats=base.transforms(data,name,t)
 return min(float((mats[n]@p)[1].min()) for n,p in points.items())
def main():
 RIG.mkdir(parents=True,exist_ok=True); data=read(BASE/'rigs/lorn/lorn.json'); manifest=read(BASE/'part_manifest.json'); order=manifest['draw_order']; originals={n:Image.open(BASE/'parts'/f'{n}.png').convert('RGBA') for n in order}
 # Downsample each region independently, with two extruded pixels to guard bilinear sampling.
 parts={n:im.resize(((im.width+1)//2,(im.height+1)//2),Image.Resampling.LANCZOS) for n,im in originals.items()}
 atlas=Image.new('RGBA',(1024,512)); x=y=2;row=0;loc={}
 for n in sorted(order,key=lambda n:parts[n].height,reverse=True):
  im=parts[n];w,h=im.size
  if x+w+2>atlas.width:x=2;y+=row+4;row=0
  if y+h+2>atlas.height:raise ValueError('atlas overflow')
  atlas.paste(Image.fromarray(np.pad(np.array(im),((2,2),(2,2),(0,0)),mode='edge')),(x-2,y-2));loc[n]=(x,y);x+=w+4;row=max(row,h)
 records={}
 for n in order:
  x,y=loc[n];w,h=parts[n].size;records[n]={'atlas_xy':[x,y],'size':[w,h],'source_size':list(originals[n].size)}
 atlas.save(RIG/'lorn.png');(RIG/'lorn.atlas').write_text('lorn.png\nsize: 1024,512\nformat: RGBA8888\nfilter: Linear,Linear\nrepeat: none\n'+''.join(f'{n}\n  rotate: false\n  xy: {loc[n][0]}, {loc[n][1]}\n  size: {parts[n].width}, {parts[n].height}\n  orig: {parts[n].width}, {parts[n].height}\n  offset: 0, 0\n  index: -1\n' for n in order))
 # Keep root fixed; use pelvis vertical offset to pin the lower boot to the setup support plane.
 points=boot_points(data,originals); reference=floor(data,points,'setup',0); dur=base.DUR['move']; ts=np.linspace(0,dur,101); before=[floor(data,points,'move',float(t))-reference for t in ts]
 tr=data['animations']['move']['bones']['pelvis']['translate']; frames=[]
 for t in np.linspace(0,dur,21):
  t=round(float(t),6); y0=base.sample(tr,t,'y',0); error=floor(data,points,'move',t)-reference
  frames.append({'time':t,'x':0,'y':round(y0-error,6)})
 data['animations']['move']['bones']['pelvis']['translate']=frames
 after=[floor(data,points,'move',float(t))-reference for t in ts];assert max(map(abs,after))<.3
 dump(RIG/'lorn.json',data);dump(OUT/'atlas_regions.json',records)
 profile=read(BASE/'candidate_registry.json');next(c for c in profile['characters'] if c['id']=='lorn')['slots']['battle']['model']='ravenholdt/battle-spine-dev1163/lorn/lorn.json';dump(OUT/'candidate_registry.json',profile)
 metrics={'hero':'lorn','atlas_size':[1024,512],'previous_atlas_size':[2048,1024],'parts':len(order),'bones':len(data['bones']),'animations':len(data['animations']),'sampling_count':len(ts),'support_plane':reference,'before_max_abs_error':max(map(abs,before)),'after_max_abs_error':max(map(abs,after)),'before_min_error':min(before),'after_min_error':min(after),'before_max_error':max(before),'after_max_error':max(after),'files':{p.name:sha(p) for p in sorted(RIG.iterdir())}}
 dump(OUT/'rig_metrics.json',[metrics]);
 # Preview uses actual regions and JSON at reference scale, not a native screenshot.
 old=read(BASE/'rigs/lorn/lorn.json'); sheet=Image.new('RGB',(960,490),'#292b31');d=ImageDraw.Draw(sheet);font=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',16)
 for row,(label,rig,images) in enumerate([('DEV1162 original',old,originals),('DEV1163 compact + contact correction',data,parts)]):
  d.text((12,row*245+5),label,font=font,fill='#e8d5b4')
  for i,t in enumerate([0,.05,.1,.15]):
   im=base.render(rig,images,{},'move',t,1);im=im.crop((35,25,265,240));xx=i*240;yy=row*245+25;sheet.paste(im,(xx,yy),im);d.line((xx+10,yy+175,xx+220,yy+175),fill='#776b52');d.text((xx+10,yy+190),f'{t:.2f}s',font=font,fill='#e8d5b4')
 sheet.save(OUT/'motion_preview.png');print(json.dumps(metrics,ensure_ascii=False))
if __name__=='__main__':main()

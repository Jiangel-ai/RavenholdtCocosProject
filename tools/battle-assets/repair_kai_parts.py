#!/usr/bin/env python3
"""One-time deterministic Kai leg ownership/overlap repair from archived full-res parts.
Preserves all slot names and existing UUIDs; native atlas and cutout share pixels.
Run before authoring/compiling motions; updates canonical geometry if present.
"""
import json, importlib.util
from pathlib import Path
import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt
ROOT=Path(__file__).resolve().parents[2];RES=ROOT/'assets/resources/ravenholdt';SRC=ROOT/'reference/RH35_DEV1164_TEAM_PARTS_DOCS/parts/kai';CUT=RES/'battle-cutout-dev1168/kai';NATIVE=RES/'battle-spine-dev1164/kai';S=150/718
read=lambda p:json.loads(p.read_text());write=lambda p,d:p.write_text(json.dumps(d,ensure_ascii=False,indent=2)+'\n')
def main():
 records=read(SRC/'manifest.json')['parts'];d=read(NATIVE/'kai.json');r=read(CUT/'rig.json');names=[s['name'] for s in r['slots']];legs=['thigh_l','shin_l','boot_l','thigh_r','shin_r','boot_r'];full={}
 for n in names:
  x,y,x1,y1=records[n]['bbox'];a=np.zeros((780,500,4),np.uint8);a[y:y1,x:x1]=np.array(Image.open(SRC/(n+'.png')).convert('RGBA'));full[n]=a
 yy,xx=np.indices((780,500));cape=full['cape'];dist=np.stack([distance_transform_edt(full[n][:,:,3]<32) for n in legs]);nearest=dist.argmin(0)
 # Reassign the residual lower-leg fragments accidentally attached to the torso/cape.
 mask=(cape[:,:,3]>0)&(yy>=450)&(xx>=155)&(xx<=397)&(dist.min(0)<=40)
 for i,n in enumerate(legs):
  take=mask&(nearest==i);a=full[n];take&=a[:,:,3]<cape[:,:,3];a[take]=cape[take]
 cape[mask]=0
 # Add small hidden overlap at knee/ankle from adjacent original texture, not detached islands.
 for side in ('l','r'):
  for parent,child in [('thigh_'+side,'shin_'+side),('shin_'+side,'boot_'+side)]:
   px,py=records[child]['pivot_px'];near=(xx-px)**2+(yy-py)**2<=18**2
   a,b=full[parent],full[child];am=a[:,:,3]>32;bm=b[:,:,3]>32
   da,ia=distance_transform_edt(~am,return_indices=True);db,ib=distance_transform_edt(~bm,return_indices=True)
   # extend each part into the adjacent part only within a small joint disk.
   ma=near&bm&~am&(da<=12);mb=near&am&~bm&(db<=12)
   a[ma]=a[ia[0][ma],ia[1][ma]];b[mb]=b[ib[0][mb],ib[1][mb]]
 # Repack all regions with 2px extruded borders; preserve unrelated pixels and metadata.
 images={};attachments=d['skins'][0]['attachments'];changed=set(legs+['cape'])
 for n in names:
  if n in changed:
   im=Image.fromarray(full[n]);box=im.getbbox();im=im.crop(box);w,h=im.size;im=im.resize(((w+1)//2,(h+1)//2),Image.Resampling.LANCZOS);px,py=records[n]['pivot_px'];a=attachments[n][n];a.update(x=round(((box[0]+box[2])/2-px)*S,7),y=round((py-(box[1]+box[3])/2)*S,7),width=round(w*S,7),height=round(h*S,7));images[n]=im
  else:images[n]=Image.open(CUT/(n+'.png')).convert('RGBA')
 atlas=Image.new('RGBA',(1024,512));regions={};x=y=2;row=0
 for n in sorted(names,key=lambda n:images[n].height,reverse=True):
  im=images[n];w,h=im.size
  if x+w+2>1024:x=2;y+=row+4;row=0
  assert y+h+2<=512
  atlas.paste(Image.fromarray(np.pad(np.asarray(im),((2,2),(2,2),(0,0)),mode='edge')),(x-2,y-2));regions[n]=(x,y,w,h);x+=w+4;row=max(row,h)
 lines=[]
 for n in names:
  x,y,w,h=regions[n];lines.append(f'{n}\n  rotate: false\n  xy: {x}, {y}\n  size: {w}, {h}\n  orig: {w}, {h}\n  offset: 0, 0\n  index: -1\n')
  if n in changed:
   p=CUT/(n+'.png');images[n].save(p);mp=Path(str(p)+'.meta');m=read(mp)
   for sub in m['subMetas'].values():
    if sub['importer']=='sprite-frame':
     u=sub['userData'];u.update(width=w,height=h,rawWidth=w,rawHeight=h,trimX=0,trimY=0,offsetX=0,offsetY=0);u['vertices'].update(rawPosition=[-w/2,-h/2,0,w/2,-h/2,0,-w/2,h/2,0,w/2,h/2,0],uv=[0,h,w,h,0,0,w,0],nuv=[0,0,1,0,0,1,1,1],minPos=[-w/2,-h/2,0],maxPos=[w/2,h/2,0])
   write(mp,m)
  a=attachments[n][n];slot=next(s for s in r['slots'] if s['name']==n);slot.update(width=a['width'],height=a['height'])
 atlas.save(NATIVE/'kai.png');(NATIVE/'kai.atlas').write_text('kai.png\nsize: 1024,512\nformat: RGBA8888\nfilter: Linear,Linear\nrepeat: none\n'+''.join(lines));write(NATIVE/'kai.json',d);write(CUT/'rig.json',r)
 src=Path(__file__).with_name('motions.json')
 if src.exists():
  data=read(src);actor=next(a for a in data['actors'] if a['id']=='kai')
  for s in actor['slots']:
   a=attachments[s['name']][s['name']];s.update({k:a[k] for k in ('x','y','width','height')})
  write(src,data)
 print('KAI_PART_REPAIR',int(mask.sum()),'residual pixels reassigned')
if __name__=='__main__':main()

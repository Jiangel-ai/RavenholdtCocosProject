#!/usr/bin/env python3
"""Prepare a new approved actor from an already isolated full-body RGBA PNG.
No background removal or invented pixels. Explicit foot midpoint and avatar crop.
Writes only the production workspace, never Cocos runtime assets.
"""
import argparse,hashlib,json,re,tempfile,os
from pathlib import Path
import numpy as np
from PIL import Image
HERE=Path(__file__).resolve().parent

def prepare(source,actor_id,foot_x,avatar_box):
 if not re.fullmatch('[a-z][a-z0-9_]*',actor_id):raise ValueError('invalid actor id')
 cat=json.loads((HERE/'catalog.json').read_text(encoding='utf8'));row=next((r for r in cat['actors'] if r['id']==actor_id),None)
 if not row or row['conceptReview']!='approved':raise ValueError('concept must be approved')
 if row['static']!='missing' or (HERE/actor_id).exists():raise ValueError('existing resource; no overwrite')
 src=Image.open(source)
 if src.mode!='RGBA' or src.size!=(1024,1536):raise ValueError('source must be 1024x1536 RGBA')
 a=np.array(src);a[:,:,3][a[:,:,3]<=3]=0;a[a[:,:,3]==0,:3]=0
 clean=Image.fromarray(a);box=clean.getchannel('A').getbbox()
 if not box or box[3]-box[1]<1000 or not (box[0]<foot_x<box[2]) or clean.getchannel('A').getextrema()[0]!=0:raise ValueError('invalid full-body alpha or foot anchor')
 x0,y0,x1,y1=avatar_box
 if not (0<=x0<x1<=1024 and 0<=y0<y1<=1536 and x1-x0==y1-y0):raise ValueError('avatar crop must be square and inside source')
 def frame(size,height,baseline):
  cut=clean.crop(box);ratio=height/cut.height;cut=cut.resize((round(cut.width*ratio),height),Image.Resampling.LANCZOS);x=round(size/2-(foot_x-box[0])*ratio);y=baseline-cut.getchannel('A').getbbox()[3]+1
  if not (0<=x and x+cut.width<=size and 0<=y and y+cut.height<=size):raise ValueError('body does not fit target canvas')
  out=Image.new('RGBA',(size,size));out.paste(cut,(x,y));return out
 images={'portrait_source.png':src,'portrait.png':clean,'avatar.png':clean.crop(avatar_box).resize((512,512),Image.Resampling.LANCZOS),'battle_master.png':frame(1024,900,930),'battle_static.png':frame(256,208,232)}
 with tempfile.TemporaryDirectory(dir=HERE) as tmp:
  p=Path(tmp)/actor_id;p.mkdir();files=[]
  for name,im in sorted(images.items()):
   f=p/name;im.save(f,optimize=True);al=im.getchannel('A');files.append(dict(file=actor_id+'/'+name,width=im.width,height=im.height,mode=im.mode,alpha_bbox=al.getbbox(),transparent_pixels=int((np.asarray(al)==0).sum()),sha256=hashlib.sha256(f.read_bytes()).hexdigest()))
  m=dict(id=actor_id,status='static_art_prepared_not_integrated',facing='right',static_foot_anchor_px=[128,232],master_foot_anchor_px=[512,930],source_foot_midpoint_x=foot_x,files=files)
  (p/'static_manifest.json').write_text(json.dumps(m,ensure_ascii=False,indent=2)+'\n',encoding='utf8');os.rename(p,HERE/actor_id)
 row['static']='prepared';(HERE/'catalog.json').write_text(json.dumps(cat,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
 print('STATIC_PREPARED',actor_id)
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('source',type=Path);p.add_argument('--actor',required=True);p.add_argument('--foot-x',type=int,required=True);p.add_argument('--avatar-box',type=int,nargs=4,required=True);a=p.parse_args();prepare(a.source,a.actor,a.foot_x,tuple(a.avatar_box))

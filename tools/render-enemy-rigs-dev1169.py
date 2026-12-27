#!/usr/bin/env python3
"""Render the shipped fallback pose data and textures to an animated review GIF; not Cocos output."""
import json, math, sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import numpy as np
ROOT=Path(__file__).resolve().parents[1];RES=ROOT/'assets/resources/ravenholdt/battle-cutout-dev1169'
HEROES=('enemy','bandit_leader','archer','pursuer','driver');MOTIONS=('idle','move','attack','hit','death');W,H=200,205
FONT=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',13) if Path('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf').exists() else ImageFont.load_default()
def main(output):
 rigs={h:json.loads((RES/h/'rig.json').read_text()) for h in HEROES};parts={h:[Image.open(RES/h/(s['name']+'.png')).convert('RGBA') for s in rigs[h]['slots']] for h in HEROES}
 frames=[]
 for motion in MOTIONS:
  for i in range(12):
   q=i/11;canvas=Image.new('RGBA',(W*len(HEROES),H+45),(29,28,32,255));draw=ImageDraw.Draw(canvas);draw.text((12,9),'DEV1169 | '+motion.upper()+' | shipped cutout poses (offline render)',font=FONT,fill='#e7d4b0')
   for j,h in enumerate(HEROES):
    r=rigs[h];f=r['animations'][motion]['frames'];p=q*(len(f)-1);k=int(p);a,b=f[k],f[min(k+1,len(f)-1)];t=p-k;pose=[x+(y-x)*t for x,y in zip(a,b)]
    cell=Image.new('RGBA',(W,H));d=ImageDraw.Draw(cell);d.line((12,180,W-12,180),fill='#655b4c',width=1)
    for z,(s,im) in enumerate(zip(r['slots'],parts[h])):
     x,y,ang,sx,sy=pose[z*5:z*5+5];ang=math.radians(a[z*5+2]+((b[z*5+2]-a[z*5+2]+540)%360-180)*t);c,sn=math.cos(ang),math.sin(ang);w,hh=im.size
     mat=np.array([[c*sx,-sn*sy,x],[sn*sx,c*sy,y],[0,0,1]])@np.array([[s['width']/w,0,-s['width']/2],[0,-s['height']/hh,s['height']/2],[0,0,1]])
     world=np.array([[1,0,W/2],[0,-1,180],[0,0,1]])@mat;inv=np.linalg.inv(world);cell.alpha_composite(im.transform((W,H),Image.Transform.AFFINE,tuple(inv[:2].ravel()),Image.Resampling.BICUBIC))
    canvas.alpha_composite(cell,(j*W,28));draw.text((j*W+12,H+29),h.upper(),font=FONT,fill='#e7d4b0')
   frames.append(canvas.convert('RGB'))
 frames[0].save(output,save_all=True,append_images=frames[1:],duration=65,loop=0,optimize=True)
if __name__=='__main__':main(Path(sys.argv[1]))

#!/usr/bin/env python3
"""Offline review of actual runtime textures/poses. Not a Creator render."""
import argparse,json,math
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
import numpy as np
from importlib.util import spec_from_file_location,module_from_spec
s=spec_from_file_location('compiler',Path(__file__).with_name('compile.py'));c=module_from_spec(s);s.loader.exec_module(c)
FONT=ImageFont.truetype('DejaVuSans.ttf',14)
def load(a):
 p=c.RES/a['cutout'];r=c.read(p/'rig.json');return r,[Image.open(p/(s['name']+'.png')).convert('RGBA') for s in r['slots']]
def render(r,parts,motion,q,w=240,h=230,zoom=1):
 frames=r['animations'][motion]['frames'];p=q*(len(frames)-1);i=int(p);a,b=frames[i],frames[min(i+1,len(frames)-1)];t=p-i;out=Image.new('RGBA',(w,h),(35,34,39,255));draw=ImageDraw.Draw(out);draw.line((0,h-30,w,h-30),fill='#6b6257')
 for j,(slot,im) in enumerate(zip(r['slots'],parts)):
  k=j*5;x,y,_,sx,sy=[a[k+z]+(b[k+z]-a[k+z])*t for z in range(5)];ang=math.radians(a[k+2]+((b[k+2]-a[k+2]+540)%360-180)*t);co,si=math.cos(ang),math.sin(ang);iw,ih=im.size
  m=np.array([[zoom,0,w*.45],[0,-zoom,h-30],[0,0,1]])@np.array([[co*sx,-si*sy,x],[si*sx,co*sy,y],[0,0,1]])@np.array([[slot['width']/iw,0,-slot['width']/2],[0,-slot['height']/ih,slot['height']/2],[0,0,1]])
  out.alpha_composite(im.transform((w,h),Image.Transform.AFFINE,tuple(np.linalg.inv(m)[:2].ravel()),Image.Resampling.BICUBIC))
 return out

def main():
 p=argparse.ArgumentParser();p.add_argument('output',type=Path);p.add_argument('--actors',nargs='+');p.add_argument('--motions',nargs='+',default=['move','attack','attack_heavy','cast','hit_heavy','guard','heal','death']);p.add_argument('--gif',action='store_true');a=p.parse_args();actors=[x for x in c.read(c.SOURCE)['actors'] if not a.actors or x['id'] in a.actors];rs=[load(x) for x in actors];w,h=200,205
 if a.gif:
  frames=[]
  for motion in a.motions:
   for i in range(13):
    q=i/12;cols=min(5,len(actors));rows=math.ceil(len(actors)/cols);im=Image.new('RGB',(w*cols,(h+20)*rows+26),'#232227');d=ImageDraw.Draw(im);d.text((8,5),f'{motion.upper()} | offline pose review | {q:.0%}',font=FONT,fill='#e7d4b0')
    for j,(r,parts) in enumerate(rs):
     x=j%cols*w;y=j//cols*(h+20)+26;im.paste(render(r,parts,motion,q,w,h),(x,y));d.text((x+8,y+h),r['hero'],font=FONT,fill='#e7d4b0')
    frames.append(im)
  frames[0].save(a.output,save_all=True,append_images=frames[1:],duration=90,loop=0,optimize=True)
 else:
  im=Image.new('RGB',(w*len(actors),(h+20)*len(a.motions)),'#232227');d=ImageDraw.Draw(im)
  for i,motion in enumerate(a.motions):
   for j,(r,parts) in enumerate(rs):
    q=1 if motion=='death' else .6 if motion in ('attack','attack_heavy','reaction') else .5 if motion not in ('hit','hit_heavy','displaced') else .28
    im.paste(render(r,parts,motion,q,w,h),(j*w,i*(h+20)));d.text((j*w+5,i*(h+20)+h),r['hero']+' '+motion,font=FONT,fill='#e7d4b0')
  im.save(a.output)
if __name__=='__main__':main()

#!/usr/bin/env python3
"""Offline actual sampled cutout preview. Output goes outside assets."""
import argparse,importlib.util,json,math
from pathlib import Path
from PIL import Image,ImageDraw
HERE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('review',HERE.parent/'review.py');r=importlib.util.module_from_spec(spec);spec.loader.exec_module(r)
def main():
 p=argparse.ArgumentParser();p.add_argument('output',type=Path);p.add_argument('--actor',default='eli');p.add_argument('--motions',nargs='+');p.add_argument('--gif',action='store_true');a=p.parse_args();rows=json.loads((HERE/'catalog.json').read_text())['actors'];assert any(x['id']==a.actor and x['rig']=='draft' for x in rows)
 folder=HERE/a.actor/'rig_draft';rig=json.loads((folder/'rig.json').read_text());parts=[Image.open(folder/(s['name']+'.png')).convert('RGBA') for s in rig['slots']];motions=a.motions or list(rig['animations']);assert set(motions)<=set(rig['animations'])
 if a.gif:
  frames=[]
  for m in motions:
   for i in range(13):
    q=i/12;im=Image.new('RGB',(800,350),'#232227');d=ImageDraw.Draw(im);d.text((10,8),f'{a.actor.upper()} | {m.upper()} | {q:.0%} | OFFLINE DRAFT',fill='#e7d4b0',font=r.FONT)
    im.paste(r.render(rig,parts,m,q,320,260,1),(0,28));im.paste(r.render(rig,parts,m,q,480,300,1.65),(320,28));d.text((10,325),'150px reference',fill='#e7d4b0',font=r.FONT);d.text((330,325),'1.65x inspection',fill='#e7d4b0',font=r.FONT);frames.append(im.quantize(colors=128))
  frames[0].save(a.output,save_all=True,append_images=frames[1:],duration=110,loop=0,optimize=True)
 else:
  w,h=240,250;cols=4;im=Image.new('RGB',(w*cols,h*math.ceil(len(motions)/cols)),'#232227');d=ImageDraw.Draw(im)
  for i,m in enumerate(motions):
   q=1 if m=='death' else .6 if m in ('attack','attack_heavy','guard','reaction') else .25 if m in ('move','hit','hit_heavy','displaced') else .5;x=i%cols*w;y=i//cols*h;im.paste(r.render(rig,parts,m,q,w,h-20),(x,y));d.text((x+8,y+h-19),m,fill='#e7d4b0',font=r.FONT)
  im.save(a.output)
if __name__=='__main__':main()

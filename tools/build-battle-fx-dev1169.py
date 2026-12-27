#!/usr/bin/env python3
"""Small transparent, procedural effect textures for the existing presentation cues."""
import importlib.util,math,uuid
from pathlib import Path
from PIL import Image,ImageDraw,ImageFilter
ROOT=Path(__file__).resolve().parents[1];spec=importlib.util.spec_from_file_location('base',ROOT/'tools/build-battle-rigs-dev1168.py');b=importlib.util.module_from_spec(spec);spec.loader.exec_module(b)
b.uid=lambda p:str(uuid.uuid5(uuid.NAMESPACE_URL,'ravenholdt-dev1169/'+p.relative_to(ROOT).as_posix()))
OUT=b.RES/'battle-fx-dev1169';b.directory(OUT)
N=256
for name in ['arrow','slash','blood_slash','arcane','flame','ward','spark']:
 im=Image.new('RGBA',(N,N));d=ImageDraw.Draw(im)
 if name=='arrow':
  d.line((18,128,226,128),fill=(210,183,126,255),width=7);d.polygon([(226,128),(193,116),(200,128),(193,140)],fill=(245,234,204,255));d.polygon([(18,128),(44,112),(68,128),(44,144)],fill=(155,124,84,255));d.line((60,125,196,125),fill=(255,237,186,255),width=2)
 elif name in ('slash','blood_slash'):
  col=(230,104,84,230) if name=='blood_slash' else (234,212,158,230)
  for offset in [0,17]:
   pts=[]
   for i in range(41):
    t=i/40;a=math.radians(205+130*t);r=100-offset;pts.append((128+r*math.cos(a),128+r*math.sin(a)))
   for i in range(40,-1,-1):
    t=i/40;a=math.radians(205+130*t);r=100-offset-18*math.sin(math.pi*t);pts.append((128+r*math.cos(a),128+r*math.sin(a)))
   d.polygon(pts,fill=col);d.line(pts[:41],fill=(255,236,195,255),width=2)
 elif name=='flame':
  for i in range(5):
   x=45+i*42;h=[85,125,160,115,75][i];d.polygon([(x-25,205),(x-21,150),(x+5,205-h),(x+15,155),(x+27,205)],fill=(240,100+12*i,43,210));d.polygon([(x-9,205),(x+5,205-h*.62),(x+13,205)],fill=(255,218,137,245))
 elif name in ('arcane','ward'):
  col=(177,149,239,225) if name=='arcane' else (238,211,136,225)
  for r in [95,78,40]:d.ellipse((128-r,128-r,128+r,128+r),outline=col,width=4 if r!=78 else 2)
  for i in range(8):
   a=i*math.pi/4;x=128+86*math.cos(a);y=128+86*math.sin(a);d.polygon([(x,y-7),(x+5,y),(x,y+7),(x-5,y)],fill=col)
  d.polygon([(128,75),(169,128),(128,181),(87,128)],outline=col,width=3)
 else:
  for i in range(8):
   a=i*math.pi/4;d.line((128+16*math.cos(a),128+16*math.sin(a),128+90*math.cos(a),128+90*math.sin(a)),fill=(255,220,155,235),width=5)
  d.ellipse((113,113,143,143),fill=(255,244,206,255))
 if name!='arrow':
  glow=im.filter(ImageFilter.GaussianBlur(8));glow.alpha_composite(im);im=glow
 p=OUT/(name+'.png');im.save(p);b.image_meta(p,N,N)

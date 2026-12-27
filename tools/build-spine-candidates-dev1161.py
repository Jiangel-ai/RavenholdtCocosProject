#!/usr/bin/env python3
"""Generate Spine 3.8-format weighted-mesh *candidates*, not Spine Editor exports.
No change to assets/ or the production registry. Pillow + numpy + OpenCV for previews.
"""
import argparse, hashlib, json, math, shutil
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont
import cv2
ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'reference/RH35_DEV1161_SPINE_CANDIDATE_DOCS'
SOURCE=ROOT/'assets/resources/ravenholdt/battle-art/actor'
# pixel coordinates in the existing 256 canvas. Artistic control points, not independent cutouts.
HEROES={
 'lorn':[(124,146),(126,101),(133,58),(103,178),(155,181),(100,111),(165,115),(87,103)],
 'elia':[(130,146),(130,103),(133,57),(111,181),(151,182),(111,121),(166,113),(95,100)],
 'kai':[(128,146),(128,101),(131,57),(102,181),(154,181),(103,111),(165,115),(87,103)],
 'veil':[(130,146),(130,101),(132,57),(112,181),(151,181),(112,109),(166,109),(96,102)]}
NAMES=['root','pelvis','torso','head','leg_l','leg_r','arm_l','arm_r','cape']
PARENTS=[None,0,1,2,1,1,2,2,2]
S=150/207
ORIGIN=(128,232)
GRID=16
# 16 mapped semantics including idle; none deliberately omitted.
DUR={'idle':1.2,'move':.20,'attack':.24,'attack_heavy':.32,'cast':.24,'hit':.16,'hit_heavy':.22,'displaced':.20,'guard':.32,'reaction':.32,'heal':.48,'status':.32,'death':.55,'spawn':.45,'withdraw':.45,'interact':.32}
# Rotations in degrees at middle pose; modest because source art is a fused painting.
POSE={
 'idle':{'torso':1.4,'head':-1.1,'cape':2.5},'move':{'torso':-3,'leg_l':4,'leg_r':-4,'arm_l':-3,'arm_r':3,'cape':4},
 'attack':{'torso':-5,'arm_l':-8,'arm_r':-9,'head':2,'cape':4},'attack_heavy':{'torso':-8,'arm_l':-12,'arm_r':-11,'head':3,'cape':6},
 'cast':{'torso':3,'arm_r':8,'arm_l':-3,'head':-2},'hit':{'torso':5,'head':4,'cape':-4},'hit_heavy':{'torso':8,'head':5,'cape':-6},
 'displaced':{'torso':5,'leg_l':-3,'leg_r':3},'guard':{'torso':-3,'arm_r':7,'head':-2},'reaction':{'torso':-4,'arm_l':-6,'arm_r':-5},
 'heal':{'torso':2,'arm_r':7,'head':-2},'status':{'torso':2,'head':-2},'death':{'root':-52,'torso':5,'head':-5},
 'spawn':{'torso':-3,'cape':4},'withdraw':{'torso':4,'cape':-4},'interact':{'torso':-3,'arm_r':6}}

def dump(p,o): p.parent.mkdir(parents=True,exist_ok=True);p.write_text(json.dumps(o,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
def local(p): return np.array([(p[0]-128)*S,(232-p[1])*S])
def smooth(a,b,x):
 t=max(0,min(1,(x-a)/(b-a)));return t*t*(3-2*t)
def weights(x,y,pts):
 # Gaussian anatomical control regions; foot contact fades to root. No semantic material masking.
 sig=[(36,28),(35,32),(27,25),(19,29),(19,29),(19,22),(21,24),(22,37)]
 w=np.array([math.exp(-.5*(((x-p[0])/s[0])**2+((y-p[1])/s[1])**2)) for p,s in zip(pts,sig)])
 # head/feet protection, cape & arm controls are restrained by weight rather than hard seams.
 w[2]*=1+4*(1-smooth(47,85,y));w[1]*=1.7
 w[5:7]*=.65;w[7]*=.8
 ids=np.argsort(w)[-3:]; v=w[ids];v/=sum(v)
 foot=smooth(207,232,y)
 result=[(0,foot)] if foot>1e-6 else []
 result.extend((int(i)+1,float(z*(1-foot))) for i,z in zip(ids,v) if z*(1-foot)>1e-6)
 total=sum(z for _,z in result);return [(i,z/total) for i,z in result]
def make(hero,pts):
 d=OUT/'rigs'/hero;d.mkdir(parents=True,exist_ok=True);shutil.copyfile(SOURCE/f'{hero}.png',d/f'{hero}.png')
 bones=[];orig=[np.array([0.,0.])]+[local(p) for p in pts]
 for i,name in enumerate(NAMES):
  b={'name':name}
  if i:
   b.update(parent=NAMES[PARENTS[i]],x=round(float((orig[i]-orig[PARENTS[i]])[0]),8),y=round(float((orig[i]-orig[PARENTS[i]])[1]),8))
  bones.append(b)
 # Spine requires hull vertices first; use clockwise pixel-space perimeter, then interior.
 n=GRID;perim=[(x,0) for x in range(n+1)]+[(n,y) for y in range(1,n+1)]+[(x,n) for x in range(n-1,-1,-1)]+[(0,y) for y in range(n-1,0,-1)]
 keys=perim+[(x,y) for y in range(1,n) for x in range(1,n)]
 idx={k:i for i,k in enumerate(keys)};uv=[];verts=[];tri=[]
 for ix,iy in keys:
  x,y=ix*256/n,iy*256/n;uv.extend([ix/n,iy/n]);p=local((x,y));w=weights(x,y,pts);verts.append(len(w))
  for bi,z in w: verts.extend([bi,round(float(p[0]-orig[bi][0]),8),round(float(p[1]-orig[bi][1]),8),round(z,10)])
 for y in range(n):
  for x in range(n):
   a,b,c,e=[idx[k] for k in [(x,y),(x+1,y),(x+1,y+1),(x,y+1)]];tri.extend([a,e,b,b,e,c])
 mesh={'type':'mesh','path':'body','uvs':uv,'triangles':tri,'vertices':verts,'hull':len(perim),'width':round(256*S,8),'height':round(256*S,8)}
 animations={}
 for name,dur in DUR.items():
  pose=dict(POSE[name]);tracks={}
  if name in ('attack','attack_heavy','reaction'):
   if hero=='kai':pose.update(arm_l=6,arm_r=-9,torso=-3)
   elif hero in ('elia','veil'):pose.update(arm_l=-3,arm_r=8,torso=2)
  for bone,angle in pose.items():
   if name=='death':frames=[{'angle':0},{'time':round(dur*.65,4),'angle':angle},{'time':dur,'angle':angle}]
   elif name=='move':frames=[{'angle':0},{'time':dur*.25,'angle':angle},{'time':dur*.5,'angle':0},{'time':dur*.75,'angle':-angle},{'time':dur,'angle':0}]
   else:frames=[{'angle':0},{'time':round(dur*.5,4),'angle':angle},{'time':dur,'angle':0}]
   tracks[bone]={'rotate':frames}
  if name=='move':tracks.setdefault('torso',{})['translate']=[{'x':0,'y':0},{'time':dur*.25,'x':0,'y':1.8},{'time':dur*.5,'x':0,'y':0},{'time':dur*.75,'x':0,'y':1.8},{'time':dur,'x':0,'y':0}]
  if name in ('spawn','withdraw'):
   tracks['root']={'scale':[{'x':.94 if name=='spawn' else 1,'y':.94 if name=='spawn' else 1},{'time':dur,'x':1 if name=='spawn' else .94,'y':1 if name=='spawn' else .94}]}
  animations[name]={'bones':tracks}
 data={'skeleton':{'spine':'3.8.99','x':-128*S,'y':-24*S,'width':256*S,'height':256*S},'bones':bones,'slots':[{'name':'body','bone':'root','attachment':'body'}],'skins':[{'name':'default','attachments':{'body':{'body':mesh}}}],'animations':animations}
 # Use a broadly supported 3.8 version label; no claim of editor export.
 data['skeleton']['spine']='3.8.24'
 dump(d/f'{hero}.json',data)
 (d/f'{hero}.atlas').write_text(f'{hero}.png\nsize: 256,256\nformat: RGBA8888\nfilter: Linear,Linear\nrepeat: none\nbody\n  rotate: false\n  xy: 0, 0\n  size: 256, 256\n  orig: 256, 256\n  offset: 0, 0\n  index: -1\n',encoding='utf-8')
 return data

def sample(frames,t,k,default):
 if not frames:return default
 if t<=frames[0].get('time',0):return frames[0].get(k,default)
 for a,b in zip(frames,frames[1:]):
  x,y=a.get('time',0),b['time']
  if t<=y:return a.get(k,default)+(b.get(k,default)-a.get(k,default))*(t-x)/(y-x)
 return frames[-1].get(k,default)
def evaluate(data,motion=None,t=0):
 bones=data['bones'];tracks=data['animations'][motion]['bones'] if motion else {}; transforms=[]
 for i,b in enumerate(bones):
  tr=tracks.get(b['name'],{});ang=math.radians(sample(tr.get('rotate'),t,'angle',0));x=sample(tr.get('scale'),t,'x',1);y=sample(tr.get('scale'),t,'y',1)
  c,s=math.cos(ang),math.sin(ang);m=np.array([[c*x,-s*y,b.get('x',0)+sample(tr.get('translate'),t,'x',0)],[s*x,c*y,b.get('y',0)+sample(tr.get('translate'),t,'y',0)],[0,0,1]])
  transforms.append(m if i==0 else transforms[PARENTS[i]]@m)
 mesh=data['skins'][0]['attachments']['body']['body'];v=mesh['vertices'];out=[];i=0
 while i<len(v):
  count=v[i];i+=1;p=np.zeros(2)
  for _ in range(count):
   bi,x,y,w=v[i:i+4];i+=4;p+=(transforms[bi]@np.array([x,y,1]))[:2]*w
  out.append(p)
 return np.array(out)
def render(data,img,motion,t):
 # Independent linear mesh visualization; NOT a Spine runtime render.
 mesh=data['skins'][0]['attachments']['body']['body'];uv=np.array(mesh['uvs']).reshape(-1,2)*256
 dst=evaluate(data,motion,t);dst=dst*np.array([1,-1])+np.array([140 if motion=='death' else 160,235]);src=np.asarray(img)
 h,w=264,320;mx=np.full((h,w),-1,np.float32);my=mx.copy()
 for tri in np.array(mesh['triangles']).reshape(-1,3):
  p=dst[tri];q=uv[tri];x0=max(0,math.floor(p[:,0].min()));x1=min(w,math.ceil(p[:,0].max())+1);y0=max(0,math.floor(p[:,1].min()));y1=min(h,math.ceil(p[:,1].max())+1)
  if x1<=x0 or y1<=y0:continue
  a=np.vstack((p.T,np.ones(3)));inv=np.linalg.inv(a);xx,yy=np.meshgrid(np.arange(x0,x1),np.arange(y0,y1));b=inv@np.stack((xx.ravel()+.5,yy.ravel()+.5,np.ones(xx.size)));valid=(b>=-1e-6).all(axis=0).reshape(xx.shape);mapped=(q.T@b).reshape(2,*xx.shape)-.5
  mx[y0:y1,x0:x1][valid]=mapped[0][valid];my[y0:y1,x0:x1][valid]=mapped[1][valid]
 rgba=cv2.remap(src,mx,my,cv2.INTER_LINEAR,borderMode=cv2.BORDER_CONSTANT);return Image.fromarray(rgba)
def main():
 rows=[];profile=json.loads((ROOT/'assets/resources/story/character_presentations.json').read_text());frames=['idle','move','attack_heavy','cast','guard','hit_heavy','death'];sheet=Image.new('RGB',(len(frames)*260,4*225+42),'#27292d');draw=ImageDraw.Draw(sheet);font=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',14)
 for c,m in enumerate(frames):draw.text((c*260+12,12),m,fill='#e8d8ae',font=font)
 for r,(hero,pts) in enumerate(HEROES.items()):
  data=make(hero,pts);d=OUT/'rigs'/hero;img=Image.open(d/f'{hero}.png').convert('RGBA');mesh=data['skins'][0]['attachments']['body']['body'];setup=evaluate(data);uv=np.array(mesh['uvs']).reshape(-1,2)*256;expected=(uv-np.array(ORIGIN))*np.array([S,-S]);err=float(np.max(np.abs(setup-expected)));assert err<1e-6,(hero,err)
  triangles=np.array(mesh['triangles']).reshape(-1,3);base=setup[triangles];area=lambda a: (a[:,1,0]-a[:,0,0])*(a[:,2,1]-a[:,0,1])-(a[:,1,1]-a[:,0,1])*(a[:,2,0]-a[:,0,0]);sign=area(base);min_ratio=1.;samples=0
  for m,dur in DUR.items():
   for t in np.linspace(0,dur,11):
    a=area(evaluate(data,m,float(t))[triangles]);ratio=a/sign;min_ratio=min(min_ratio,float(ratio.min()));assert np.isfinite(ratio).all() and (ratio>0).all(),(hero,m,t,ratio.min());samples+=1
  for c,m in enumerate(frames):
   t=DUR[m]*(.75 if m=='death' else .25 if m=='move' else .5);im=render(data,img,m,t);im=im.crop((30,65,290,264));draw.line((c*260+20,r*225+42+170,c*260+240,r*225+42+170),fill='#70634a',width=1);sheet.paste(im,(c*260,r*225+42),im)
  draw.text((8,r*225+240),hero,fill='#e8d8ae',font=font)
  rows.append({'hero':hero,'bones':len(NAMES),'vertices':len(uv),'triangles':len(triangles),'animations':len(DUR),'sampled_poses':samples,'setup_max_error':err,'min_area_ratio':min_ratio,'files':{p.name:sha(p) for p in sorted(d.iterdir())}})
  entry=next(c for c in profile['characters'] if c['id']==hero);entry['slots']['battle']={'kind':'spine','model':f'ravenholdt/battle-spine-dev1161/{hero}/{hero}.json','defaultMotion':'idle','motions':{m:m for m in DUR}}
 dump(OUT/'candidate_registry.json',profile);dump(OUT/'rig_metrics.json',rows);sheet.save(OUT/'motion_preview.png');print('RIG_CANDIDATES_OK',len(rows),'heroes',sum(r['sampled_poses'] for r in rows),'sampled poses',min(r['min_area_ratio'] for r in rows))
if __name__=='__main__':main()

#!/usr/bin/env python3
"""Build lightweight enemy cutout rigs from the shipped 256px actor paintings.
No native Spine metadata; each articulated part uses a standard Cocos SpriteFrame.
Hidden pixels behind the weapon/arm are approximate nearest-body texture, not new art.
"""
import importlib.util,json,math
from pathlib import Path
from PIL import Image,ImageDraw,ImageFilter
import numpy as np
from scipy.ndimage import distance_transform_edt
ROOT=Path(__file__).resolve().parents[1]
def load(name,file):
 s=importlib.util.spec_from_file_location(name,ROOT/'tools'/file);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
base=load('base','build-battle-rigs-dev1168.py');rig=load('rig','build-lorn-parts-dev1162.py')
base.uid=lambda p: __import__('uuid').uuid5(__import__('uuid').NAMESPACE_URL,'ravenholdt-dev1169/'+p.relative_to(ROOT).as_posix()).__str__()
RES=base.RES;OUT=RES/'battle-cutout-dev1169';S=150/208
# source-space pivots and foreground polygons, in priority order. Arms include attached weapons.
CONFIG={
 'enemy':dict(hip=(127,158),head=(139,66),arm=(107,87),legL=(110,163),legR=(148,163),kneeL=(105,195),kneeR=(153,195),split=129,cut=162,headpoly=[(119,19),(176,19),(174,64),(158,73),(125,66),(113,52)],weapon=[(102,77),(119,86),(118,122),(121,143),(174,183),(167,194),(104,158),(96,147),(94,120),(95,97)],torso=(92,66,173,164)),
 'bandit_leader':dict(hip=(128,160),head=(136,65),arm=(90,88),legL=(96,166),legR=(145,166),kneeL=(88,198),kneeR=(150,198),split=121,cut=167,headpoly=[(111,20),(155,20),(160,57),(144,71),(119,65),(108,47)],weapon=[(76,80),(105,82),(108,108),(119,123),(170,105),(176,87),(193,80),(223,101),(223,128),(195,139),(173,129),(115,149),(90,147),(78,125),(74,103)],torso=(78,66,163,164)),
 'archer':dict(hip=(128,159),head=(136,67),arm=(157,96),legL=(102,164),legR=(143,164),kneeL=(99,197),kneeR=(147,197),split=126,cut=166,headpoly=[(111,21),(153,21),(155,61),(143,72),(115,67),(104,47)],weapon=[(148,92),(158,104),(180,68),(196,49),(210,48),(210,61),(201,74),(202,103),(200,121),(186,135),(181,153),(172,174),(158,193),(158,198),(164,203),(154,206),(148,198),(150,183),(163,169),(168,153),(168,140),(152,131)],torso=(92,67,170,164)),
 'pursuer':dict(hip=(129,159),head=(136,72),arm=(155,91),legL=(104,165),legR=(145,165),kneeL=(103,195),kneeR=(147,195),split=126,cut=164,headpoly=[(113,30),(157,30),(158,65),(143,80),(115,72)],weapon=[(145,87),(164,91),(171,109),(177,109),(183,65),(177,58),(189,22),(199,22),(200,61),(193,65),(185,111),(191,117),(188,130),(181,132),(168,225),(159,225),(173,130),(160,129),(148,116)],torso=(92,72,169,163)),
 'driver':dict(hip=(128,157),head=(136,66),arm=(105,80),legL=(110,160),legR=(145,160),kneeL=(104,193),kneeR=(150,193),split=129,cut=160,headpoly=[(116,20),(156,20),(160,56),(146,70),(120,65),(111,48)],weapon=[(92,72),(113,72),(114,100),(113,121),(119,141),(110,152),(96,151),(91,133),(87,106)],torso=(93,66,165,161)),
}
DUR=rig.DUR

def polygon(points):
 m=Image.new('L',(256,256));ImageDraw.Draw(m).polygon(points,fill=255);return np.asarray(m)>0

def build(hero,c):
 src=np.array(Image.open(RES/'battle-art/actor'/f'{hero}.png').convert('RGBA'));alpha=src[:,:,3]>0;yy,xx=np.indices(alpha.shape);remain=alpha.copy();masks={}
 def take(name,mask):
  masks[name]=remain&mask;remain[masks[name]]=False
 take('head',polygon(c['headpoly']));take('weapon_arm',polygon(c['weapon']))
 for side,cond in [('L',xx<c['split']),('R',xx>=c['split'])]:
  knee=c['knee'+side][1];take('shin'+side,cond&(yy>=knee));take('thigh'+side,cond&(yy>=c['cut']))
 masks['body']=remain
 # Fill small occluded torso area behind the arm; keep silhouette, never invent an entire hidden limb.
 x0,y0,x1,y1=c['torso'];hidden=masks['weapon_arm']&(xx>=x0)&(xx<x1)&(yy>=y0)&(yy<y1)
 nearest=distance_transform_edt(~masks['body'],return_distances=False,return_indices=True);filled=src[nearest[0],nearest[1],:3]
 # Draw order: rear leg, front leg, torso, head, weapon. The torso has an occlusion underlay.
 order=['thighR','shinR','thighL','shinL','body','head','weapon_arm'];out=OUT/hero;base.directory(out)
 pts={'root':(128,233),'body':c['hip'],'head':c['head'],'weapon_arm':c['arm'],'thighL':c['legL'],'thighR':c['legR'],'shinL':c['kneeL'],'shinR':c['kneeR']}
 parents={'body':'root','head':'body','weapon_arm':'body','thighL':'root','thighR':'root','shinL':'thighL','shinR':'thighR'}
 bones=[{'name':'root'}]+[dict(name=n,parent=p,x=(pts[n][0]-pts[p][0])*S,y=(pts[p][1]-pts[n][1])*S) for n,p in parents.items()]
 slots=[];records={}
 for n in order:
  mask=masks[n].copy();arr=src.copy()
  if n.startswith('thigh'):
   side=n[-1];cond=xx<c['split'] if side=='L' else xx>=c['split'];mask|=masks['body']&cond&(yy>=c['cut']-6)&(yy<c['cut'])
  if n.startswith('shin'):
   side=n[-1];knee=c['knee'+side][1];mask|=masks['thigh'+side]&(yy>=knee-5)&(yy<knee)
  if n=='body':
   # Underlay only behind arm in torso. Approximate region is hidden in setup pose.
   mask|=hidden;arr[hidden,:3]=filled[hidden]
  arr[:,:,3]=np.where(mask,src[:,:,3],0);im=Image.fromarray(arr);box=im.getbbox();assert box,n
  im=im.crop(box);p=out/(n+'.png');im.save(p);base.image_meta(p,*im.size)
  cx=(box[0]+box[2])/2;cy=(box[1]+box[3])/2;px,py=pts[n]
  slots.append(dict(name=n,width=im.width*S,height=im.height*S));records[n]=((cx-px)*S,(py-cy)*S)
 animations={}
 for name,d in DUR.items():
  tracks={}
  def rot(n,values):tracks.setdefault(n,{})['rotate']=[dict(time=d*t,angle=v) for t,v in values]
  def move(n,values):tracks.setdefault(n,{})['translate']=[dict(time=d*t,x=x,y=y) for t,x,y in values]
  def scale(n,values):tracks.setdefault(n,{})['scale']=[dict(time=d*t,x=x,y=y) for t,x,y in values]
  if name=='idle':rot('body',[(0,0),(.5,1.3),(1,0)]);rot('head',[(0,0),(.5,-2),(1,0)]);rot('weapon_arm',[(0,0),(.5,2),(1,0)])
  elif name=='move':
   for side,sign in [('L',1),('R',-1)]:
    rot('thigh'+side,[(0,0),(.25,sign*13),(.5,0),(.75,-sign*13),(1,0)]);rot('shin'+side,[(0,0),(.25,max(0,-sign)*-12),(.5,0),(.75,max(0,sign)*-12),(1,0)])
   rot('body',[(0,0),(.5,-4),(1,0)]);rot('weapon_arm',[(0,0),(.25,8),(.75,-8),(1,0)])
  elif name in ('attack','attack_heavy','cast','reaction'):
   heavy=name=='attack_heavy';swing=32 if hero=='archer' else 48 if heavy else 36
   rot('weapon_arm',[(0,0),(.25,-20),(.58,swing),(1,0)]);rot('body',[(0,0),(.25,7),(.58,-8),(1,0)]);move('root',[(0,0,0),(.25,-3,0),(.58,7,0),(1,0,0)])
  elif name in ('hit','hit_heavy','displaced'):
   rot('body',[(0,0),(.35,15 if name=='hit_heavy' else 9),(1,0)]);rot('head',[(0,0),(.35,8),(1,0)]);move('root',[(0,0,0),(.35,-5,1),(1,0,0)])
  elif name=='death':rot('root',[(0,0),(.5,25),(1,80)]);move('root',[(0,0,0),(1,-12,2)])
  elif name in ('spawn','withdraw'):scale('root',[(0,.9,.9),(1,1,1)] if name=='spawn' else [(0,1,1),(1,.9,.9)])
  else:rot('weapon_arm',[(0,0),(.5,14),(1,0)]);rot('body',[(0,0),(.5,-4),(1,0)])
  data=dict(bones=bones,animations={name:{'bones':tracks}});frames=[];steps=max(2,math.ceil(d*60))
  for i in range(steps+1):
   mats=rig.transforms(data,name,d*i/steps);frame=[]
   for n in order:
    mat=mats[n];a,b,c1,d1=mat[0,0],mat[0,1],mat[1,0],mat[1,1];x,y=records[n];sx=math.hypot(a,c1);sy=(a*d1-b*c1)/sx
    frame.extend(round(float(v),5) for v in (a*x+b*y+mat[0,2],c1*x+d1*y+mat[1,2],math.degrees(math.atan2(c1,a)),sx,sy))
   frames.append(frame)
  animations[name]=dict(duration=d,frames=frames)
 p=out/'rig.json';base.write(p,dict(version=1,hero=hero,slots=slots,animations=animations));base.meta(p,'json','2.0.1',['.json'])
 return dict(hero=hero,parts=len(slots),bones=len(bones),motions=len(animations))
if __name__=='__main__':
 base.directory(OUT);print(json.dumps([build(h,c) for h,c in CONFIG.items()]))

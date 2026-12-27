#!/usr/bin/env python3
"""Rebuild only the move timeline for the nine shipped actors; no texture or UUID changes.
Hero native Spine and cutout are sampled from identical authored timelines.
Enemy geometry is reconstructed from the DEV1169 builder and unchanged idle setup pose.
"""
import importlib.util, json, math
from pathlib import Path
import numpy as np
ROOT=Path(__file__).resolve().parents[1]
RES=ROOT/'assets/resources/ravenholdt'
DURATION=.36
STEPS=24
# stride is the target half excursion in reference pixels, not grid displacement.
PROFILES={'lorn':(15,9,10,12),'kai':(17,10,12,13),'elia':(12,7,9,10),'veil':(12,7,9,11),
          'enemy':(15,9,12,0),'bandit_leader':(17,9,10,0),'archer':(16,9,12,0),'pursuer':(16,9,10,0),'driver':(15,8,9,0)}
def load(name,file):
 s=importlib.util.spec_from_file_location(name,ROOT/'tools'/file);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
rig=load('rig','build-lorn-parts-dev1162.py');enemy=load('enemy','build-enemy-rigs-dev1169.py')
def read(p):return json.loads(p.read_text())
def write(p,d):p.write_text(json.dumps(d,ensure_ascii=False,indent=2)+'\n')
def wrap(a):return (a+math.pi)%(2*math.pi)-math.pi
def ik(v1,v2,target):
 """Two-bone solve in parent space, preserving setup bend side and lengths."""
 a,b=np.linalg.norm(v1),np.linalg.norm(v2);u=math.atan2(v1[1],v1[0]);v=math.atan2(v2[1],v2[0]);delta=wrap(v-u)
 length=min(a+b-.03,max(abs(a-b)+.03,np.linalg.norm(target)))
 bend=math.copysign(math.acos(np.clip((length*length-a*a-b*b)/(2*a*b),-1,1)),delta if abs(delta)>.025 else 1)
 first=math.atan2(target[1],target[0])-math.atan2(b*math.sin(bend),a+b*math.cos(bend))
 return math.degrees(wrap(first-u)),math.degrees(wrap(bend-delta))
def tracks_for(hero,bones,enemy_ends=None):
 stride,lift,arm,cape=PROFILES[hero];bs={b['name']:b for b in bones};out={}
 def vec(n):return np.array([bs[n].get('x',0),bs[n].get('y',0)])
 def key(n,kind,t,**values):out.setdefault(n,{}).setdefault(kind,[]).append(dict(time=round(t,6),**{k:round(float(v),6) for k,v in values.items()}))
 for i in range(STEPS+1):
  q=2*math.pi*(i%STEPS)/STEPS;t=DURATION*i/STEPS;wave=math.sin(q);bob=-2.4+1.6*math.cos(2*q)
  # Parent shift is compensated in each foot target; the map root remains authoritative.
  parent='root' if enemy_ends else 'pelvis';key(parent,'translate',t,x=0,y=bob)
  body='body' if enemy_ends else 'torso';key(body,'rotate',t,angle=-3+3*wave);key('head','rotate',t,angle=2-2*wave)
  for side,sign in [('l',1),('r',-1)]:
   phase=q+(0 if sign==1 else math.pi);dx=stride*math.sin(phase);dy=lift*max(0,math.cos(phase))**1.5
   if enemy_ends:
    thigh='thigh'+side.upper();shin='shin'+side.upper();v1=vec(shin);v2=enemy_ends[shin]
    a,b=ik(v1,v2,v1+v2+np.array([dx,dy-bob]));key(thigh,'rotate',t,angle=a);key(shin,'rotate',t,angle=b)
   elif 'thigh_'+side in bs:
    thigh='thigh_'+side;shin='shin_'+side;boot='boot_'+side;v1=vec(shin);v2=vec(boot)
    a,b=ik(v1,v2,v1+v2+np.array([dx,dy-bob]));key(thigh,'rotate',t,angle=a);key(shin,'rotate',t,angle=b)
    key(boot,'rotate',t,angle=-a-b+5*math.sin(phase))
   else:
    # Robes conceal the leg joints: translate the existing separate boot at its ankle.
    boot='boot_'+side;key(boot,'translate',t,x=dx,y=dy-bob);key(boot,'rotate',t,angle=7*math.sin(phase))
  if enemy_ends:key('weapon_arm','rotate',t,angle=arm*wave)
  else:
   for n,s in [('upper_l',-1),('upper_r',1)]:
    if n in bs:key(n,'rotate',t,angle=s*arm*wave)
   if 'upper_r' not in bs:key('forearm_r','rotate',t,angle=5*wave)
   if 'cape' in bs:key('cape','rotate',t,angle=3+cape*math.sin(q-.65))
   for n in ['robe','skirt']:
    if n in bs:key(n,'rotate',t,angle=4*wave)
 return out

def sample(data,slots):
 poses=[]
 for i in range(STEPS+1):
  mats=rig.transforms(data,'move',DURATION*i/STEPS);frame=[]
  for bone,x,y in slots:
   mat=mats[bone];a,b,c,d=mat[0,0],mat[0,1],mat[1,0],mat[1,1];sx=math.hypot(a,c);sy=(a*d-b*c)/sx
   frame.extend(round(float(v),5) for v in (a*x+b*y+mat[0,2],c*x+d*y+mat[1,2],math.degrees(math.atan2(c,a)),sx,sy))
  poses.append(frame)
 return dict(duration=DURATION,frames=poses)
def hero_update(h):
 folder='battle-spine-dev1163' if h=='lorn' else 'battle-spine-dev1164';p=RES/folder/h/(h+'.json');d=read(p);rpath=RES/'battle-cutout-dev1168'/h/'rig.json';r=read(rpath)
 d['animations']['move']={'bones':tracks_for(h,d['bones'])};attachments=d['skins'][0]['attachments'];slots=[]
 for s in d['slots']:
  a=attachments[s['name']][s['attachment']];slots.append((s['bone'],a['x'],a['y']))
 assert [s['name'] for s in d['slots']]==[s['name'] for s in r['slots']]
 r['animations']['move']=sample(d,slots);write(p,d);write(rpath,r)
def enemy_update(h,c):
 p=RES/'battle-cutout-dev1169'/h/'rig.json';r=read(p);S=enemy.S
 pts={'root':(128,233),'body':c['hip'],'head':c['head'],'weapon_arm':c['arm'],'thighL':c['legL'],'thighR':c['legR'],'shinL':c['kneeL'],'shinR':c['kneeR']}
 parents={'body':'root','head':'body','weapon_arm':'body','thighL':'root','thighR':'root','shinL':'thighL','shinR':'thighR'}
 bones=[{'name':'root'}]+[dict(name=n,parent=par,x=(pts[n][0]-pts[par][0])*S,y=(pts[par][1]-pts[n][1])*S) for n,par in parents.items()]
 idle=r['animations']['idle']['frames'][0];slots=[];ends={}
 for i,s in enumerate(r['slots']):
  n=s['name'];px,py=pts[n];x=idle[i*5]-(px-128)*S;y=idle[i*5+1]-(233-py)*S;slots.append((n,x,y))
  if n.startswith('shin'):ends[n]=np.array([x,y-s['height']/2])
 d=dict(bones=bones,animations={'move':{'bones':tracks_for(h,bones,ends)}});r['animations']['move']=sample(d,slots);write(p,r)
if __name__=='__main__':
 for h in ('lorn','elia','kai','veil'):hero_update(h)
 for h,c in enemy.CONFIG.items():enemy_update(h,c)

#!/usr/bin/env python3
"""DEV1174 offline prototype. Explicit visible-part masks; approximate hidden fills.
No runtime files or gameplay mappings are touched. Coordinates are on a 768px
review canvas derived from the approved C1 master. Not a final painted rig.
"""
from pathlib import Path
import importlib.util,json,math
import numpy as np
from PIL import Image,ImageDraw
from scipy.ndimage import distance_transform_edt
HERE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('compiler',HERE.parent/'compile.py');c=importlib.util.module_from_spec(spec);spec.loader.exec_module(c)
P=HERE/'eli'; OUT=P/'rig_draft';OUT.mkdir(exist_ok=True)
# Draw order is back-to-front. Overlap priority is explicit below.
POLY={
'cape':[(252,130),(342,113),(350,171),(318,204),(300,250),(268,294),(244,294),(246,190)],
'upper_r':[(432,138),(475,146),(484,235),(487,265),(461,279),(438,236)],
'forearm_r':[(461,266),(485,259),(500,315),(493,337),(473,331),(466,305)],
'hand_r':[(475,324),(503,320),(517,365),(502,392),(482,388),(482,356)],
'pelvis':[(330,245),(452,244),(470,281),(472,350),(452,397),(430,354),(403,355),(383,353),(360,369),(308,354),(304,302)],
 'thigh_r':[(398,340),(454,340),(468,380),(460,425),(451,470),(434,498),(389,497),(386,448),(389,390)],
 'shin_r':[(386,478),(445,478),(453,531),(439,565),(435,641),(392,648),(388,597),(384,553),(386,512)],
 'boot_r':[(389,626),(435,624),(448,647),(490,658),(490,687),(386,690)],
 'thigh_l':[(329,337),(405,344),(395,397),(382,437),(357,476),(347,497),(303,495),(300,465),(320,410)],
 'shin_l':[(301,478),(352,475),(355,510),(337,550),(328,595),(330,642),(286,646),(286,597),(290,554),(286,530)],
 'boot_l':[(289,628),(332,626),(341,671),(343,699),(286,703),(285,662)],
 'torso':[(343,100),(411,100),(446,130),(464,169),(454,244),(443,270),(334,273),(319,244),(319,196),(315,148)],
 'upper_l':[(316,124),(349,126),(349,170),(333,209),(315,252),(285,262),(268,245),(278,206),(288,171)],
 'forearm_l':[(283,244),(319,243),(319,267),(305,316),(278,322),(274,299)],
 'hand_l':[(277,309),(305,307),(308,345),(300,371),(274,375),(260,354),(263,331)],
 'head':[(347,18),(441,18),(444,82),(423,101),(411,124),(380,127),(368,104),(354,95),(346,67)],
 'sword':[(264,388),(291,363),(302,352),(322,349),(325,356),(306,371),(318,394),(361,506),(362,516),(349,502),(294,397),(286,383),(270,398)],
}
# Label all visible pixels, preserving source coverage. Small unassigned fringes
# are assigned to the nearest explicitly masked part, never to a generic cape.
ORDER=['cape','thigh_r','shin_r','boot_r','thigh_l','shin_l','boot_l','pelvis','torso','upper_r','forearm_r','hand_r','upper_l','forearm_l','hand_l','head','sword']
DRAW=['cape','upper_r','forearm_r','hand_r','thigh_r','shin_r','boot_r','thigh_l','shin_l','boot_l','pelvis','torso','upper_l','forearm_l','head','sword','hand_l']
# World reference coordinates: source feet (384,696), 150px body height.
PIVOTS={'root':(384,696),'pelvis':(388,285),'torso':(388,255),'head':(394,111),'cape':(326,136),'upper_l':(326,147),'forearm_l':(298,249),'hand_l':(287,321),'sword':(291,369),'upper_r':(449,160),'forearm_r':(472,267),'hand_r':(489,333),'thigh_l':(365,355),'shin_l':(335,478),'boot_l':(310,635),'thigh_r':(423,355),'shin_r':(416,478),'boot_r':(413,635)}
PARENTS={'pelvis':'root','torso':'pelvis','head':'torso','cape':'torso','upper_l':'torso','forearm_l':'upper_l','hand_l':'forearm_l','sword':'hand_l','upper_r':'torso','forearm_r':'upper_r','hand_r':'forearm_r','thigh_l':'pelvis','shin_l':'thigh_l','boot_l':'shin_l','thigh_r':'pelvis','shin_r':'thigh_r','boot_r':'shin_r'}
# Joint overlaps: approximate hidden material, no claim of artist-painted backs.
JOINTS=[('torso','head',11),('torso','upper_l',14),('upper_l','forearm_l',12),('forearm_l','hand_l',10),('torso','upper_r',12),('upper_r','forearm_r',11),('forearm_r','hand_r',9),('pelvis','thigh_l',15),('pelvis','thigh_r',15),('thigh_l','shin_l',14),('thigh_r','shin_r',14),('shin_l','boot_l',12),('shin_r','boot_r',12),('hand_l','sword',7)]
S=150/672

def write_json(p,d):p.write_text(json.dumps(d,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
def mask(poly):
 im=Image.new('L',(768,768));ImageDraw.Draw(im).polygon(poly,fill=255);return np.asarray(im)>0

def build():
 src=np.array(Image.open(P/'battle_master.png').convert('RGBA').resize((768,768),Image.Resampling.LANCZOS));src[src[:,:,3]<5]=0
 visible=src[:,:,3]>0;labels=np.zeros((768,768),np.int16);masks={n:mask(POLY[n]) for n in ORDER}
 for i,n in enumerate(ORDER,1):labels[masks[n]&visible]=i
 _,near=distance_transform_edt(labels==0,return_indices=True);labels[visible&(labels==0)]=labels[near[0],near[1]][visible&(labels==0)]
 assert np.all(labels[visible]>0)
 yy,xx=np.ogrid[:768,:768];slots=[];parts={};filled={}
 for n in DRAW:
  owned=labels==ORDER.index(n)+1;assert owned.any(),n
  arr=np.zeros_like(src);arr[owned]=src[owned]
  _,idx=distance_transform_edt(~owned,return_indices=True)
  fill=np.zeros_like(owned)
  for a,b,r in JOINTS:
   if n in (a,b):
    x,y=PIVOTS[b];fill|=(xx-x)**2+(yy-y)**2<=r*r
  # Restore the approximate cloth under the sword where it crosses the near leg.
  if n in ('thigh_l','shin_l'):fill|=(labels==ORDER.index('sword')+1)&masks[n]
  fill &= ~owned
  arr[fill]=src[idx[0],idx[1]][fill];arr[fill,3]=255
  filled[n]=int(fill.sum());im=Image.fromarray(arr);bbox=im.getchannel('A').getbbox();im=im.crop(bbox);parts[n]=im;im.save(OUT/(n+'.png'),optimize=True)
  x,y=PIVOTS[n];x0,y0,x1,y1=bbox;slots.append(dict(name=n,bone=n,x=round(((x0+x1)/2-x)*S,6),y=round((y-(y0+y1)/2)*S,6),width=round((x1-x0)*S,6),height=round((y1-y0)*S,6)))
 bones=[dict(name='root')]
 for n,p in PARENTS.items():
  x,y=PIVOTS[n];u,v=PIVOTS[p];bones.append(dict(name=n,parent=p,x=round((x-u)*S,6),y=round((v-y)*S,6)))
 # Deliberately authored for a one-handed sword and no shield. No game skill is assigned.
 duration={'idle':1.2,'move':.36,'attack':.24,'attack_heavy':.32,'cast':.24,'hit':.16,'hit_heavy':.22,'displaced':.2,'guard':.32,'reaction':.32,'heal':.48,'status':.32,'death':.55,'spawn':.45,'withdraw':.45,'interact':.32}
 animations={}
 def motion(name,rot,trans=None,phase=(0,.25,.6,.8,1),scale=None):
  d=duration[name];tr={}
  for b,vals in rot.items():tr.setdefault(b,{})['rotate']=[dict(time=round(d*t,8),angle=v) for t,v in zip(phase,vals)]
  for b,vals in (trans or {}).items():tr.setdefault(b,{})['translate']=[dict(time=round(d*t,8),x=v[0],y=v[1]) for t,v in zip(phase,vals)]
  for b,vals in (scale or {}).items():tr.setdefault(b,{})['scale']=[dict(time=round(d*t,8),x=v,y=v) for t,v in zip(phase,vals)]
  animations[name]=dict(duration=d,steps=24 if name in ('idle','move','death') else 16,bones=tr)
 z=(0,0)
 motion('idle',{'torso':[0,1.8,0,-1.8,0],'head':[0,-2,0,2,0],'cape':[0,3,0,-3,0]}, {'torso':[z,(0,.8),z,(0,-.5),z]},phase=(0,.25,.5,.75,1))
 # Two-bone IK is baked at 25 samples. Both knees bend forward; the
 # target is an ankle position, with a flat boot and a planted stance.
 # This is local gait only, not world foot-lock or tactical movement.
 tracks={}
 def rotkey(b,t,a):tracks.setdefault(b,{}).setdefault('rotate',[]).append(dict(time=t,angle=round(a,6)))
 def transkey(b,t,x,y):tracks.setdefault(b,{}).setdefault('translate',[]).append(dict(time=t,x=round(x,6),y=round(y,6)))
 def ang(v):return math.atan2(v[1],v[0])
 def wrap(a):return (math.degrees(a)+180)%360-180
 for i in range(25):
  q=(i%24)/24;theta=2*math.pi*q;t=round(.36*i/24,8);bob=-1.3+.8*abs(math.sin(theta));transkey('pelvis',t,0,bob)
  for side,phase in [('l',0),('r',math.pi)]:
   th,sh,bt=[n+'_'+side for n in ('thigh','shin','boot')]
   h,k,a=[np.array([PIVOTS[n][0]*S,-PIVOTS[n][1]*S]) for n in (th,sh,bt)]
   v1=k-h;v2=a-k;l1=np.linalg.norm(v1);l2=np.linalg.norm(v2);ph=theta+phase
   # Elliptic alternating stride, with the stance ankle near its original height.
   target=a-h+np.array([9*math.sin(ph),6*max(0,math.cos(ph))-bob])
   dist=np.linalg.norm(target);dist=min(dist,l1+l2-.35);dist=max(dist,abs(l1-l2)+.1)
   direction=ang(target);offset=math.acos(np.clip((l1*l1+dist*dist-l2*l2)/(2*l1*dist),-1,1));upper=direction+offset
   knee=h+l1*np.array([math.cos(upper),math.sin(upper)]);ankle=h+dist*np.array([math.cos(direction),math.sin(direction)]);lower=ang(ankle-knee)
   r1=wrap(upper-ang(v1));r2=wrap(lower-ang(v2))-r1
   rotkey(th,t,r1);rotkey(sh,t,r2);rotkey(bt,t,-r1-r2)
  for b,a in [('upper_l',-14),('upper_r',14),('forearm_l',7),('cape',7)]:rotkey(b,t,a*math.sin(theta))
 animations['move']=dict(duration=.36,steps=24,bones=tracks)
 motion('attack',{'torso':[0,10,-10,-4,0],'upper_l':[0,-25,57,27,0],'forearm_l':[0,25,20,12,0],'sword':[0,18,5,0,0],'upper_r':[0,13,-17,-6,0],'head':[0,-5,5,2,0],'cape':[0,5,-8,-4,0]}, {'pelvis':[z,(-3,-2),(4,-1),(2,-1),z]})
 motion('attack_heavy',{'torso':[0,16,-17,-6,0],'upper_l':[0,-39,76,36,0],'forearm_l':[0,42,28,12,0],'sword':[0,32,8,0,0],'upper_r':[0,24,-25,-10,0],'head':[0,-8,9,4,0],'cape':[0,9,-13,-6,0]}, {'pelvis':[z,(-5,-4),(7,-2),(3,-1),z]})
 motion('cast',{'torso':[0,5,-7,-3,0],'upper_r':[0,20,60,30,0],'forearm_r':[0,25,45,20,0],'hand_r':[0,-8,-15,-6,0],'head':[0,0,7,3,0],'upper_l':[0,-8,-14,-7,0]},phase=(0,.25,.5,.8,1))
 for n,f in [('hit',1),('hit_heavy',1.6),('displaced',1.4)]:
  motion(n,{'torso':[0,14*f,8*f,3,0],'head':[0,10*f,4*f,0,0],'upper_l':[0,-18*f,-10*f,-4,0],'upper_r':[0,16*f,10*f,4,0],'cape':[0,10*f,4*f,0,0]}, {'pelvis':[z,(-4*f,-2*f),(-2*f,-1),z,z]},phase=(0,.25,.5,.8,1))
 motion('guard',{'torso':[0,-6,-9,-5,0],'upper_l':[0,22,46,25,0],'forearm_l':[0,30,45,22,0],'sword':[0,-15,-30,-15,0],'upper_r':[0,18,30,14,0],'thigh_l':[0,4,7,3,0],'thigh_r':[0,4,7,3,0],'shin_l':[0,-8,-14,-6,0],'shin_r':[0,-8,-14,-6,0]}, {'pelvis':[z,(0,-2),(0,-4),(0,-2),z]})
 motion('reaction',{'torso':[0,7,-9,-4,0],'upper_l':[0,-15,50,22,0],'forearm_l':[0,18,25,10,0],'upper_r':[0,12,-15,-5,0],'head':[0,-4,5,2,0]})
 motion('heal',{'torso':[0,3,7,3,0],'head':[0,3,10,4,0],'upper_l':[0,-10,-22,-10,0],'upper_r':[0,12,26,12,0],'forearm_r':[0,8,20,8,0]}, {'torso':[z,(0,1),(0,2),(0,1),z]})
 motion('status',{'torso':[0,7,-5,3,0],'head':[0,-8,7,-3,0],'upper_l':[0,10,-12,5,0],'upper_r':[0,-10,12,-5,0]})
 motion('death',{'root':[0,8,-35,-68,-79],'torso':[0,12,5,0,0],'upper_l':[0,-12,24,30,30],'upper_r':[0,15,-20,-30,-30],'shin_l':[0,-10,-25,-18,-18],'shin_r':[0,-8,-15,-10,-10]}, {'root':[z,(-3,0),(-20,0),(-53,7),(-64,13)]})
 motion('spawn',{'torso':[-10,-5,2,0,0],'upper_l':[-15,-8,3,0,0],'cape':[15,8,-3,0,0]}, {'root':[(-10,0),(-5,0),(0,0),z,z]},scale={'root':[.88,.94,1.02,1,1]})
 motion('withdraw',{'torso':[0,2,5,8,12],'upper_l':[0,-3,-8,-12,-15],'cape':[0,4,8,12,15]}, {'root':[z,(-2,0),(-5,0),(-8,0),(-10,0)]},scale={'root':[1,1,.96,.92,.88]})
 motion('interact',{'torso':[0,-6,-12,-5,0],'head':[0,-4,-8,-4,0],'upper_r':[0,20,54,26,0],'forearm_r':[0,18,35,15,0],'hand_r':[0,-6,-12,-5,0]}, {'torso':[z,(1,-1),(3,-2),(1,-1),z]})
 actor=dict(id='eli',cutout='battle-cutout-dev1174/eli',native=None,bones=bones,slots=slots,animations=animations)
 c.validate(actor)
 # The cutout field is a prospective path for schema validation only. No file at
 # that path is created, and the actor is NOT appended to the runtime motions.json.
 write_json(OUT/'motions.json',dict(schemaVersion=1,status='offline_draft',actors=[actor]))
 rig=dict(version=1,hero='eli',slots=[{k:s[k] for k in ('name','width','height')} for s in slots],animations={n:c.sample(bones,slots,m['bones'],m['duration'],m['steps']) for n,m in animations.items()})
 write_json(OUT/'rig.json',rig)
 write_json(OUT/'review.json',dict(status='offline_draft',sourceCanvas=768,sourceVisiblePixels=int(visible.sum()),unassignedVisiblePixels=int((visible&(labels==0)).sum()),approximateFillPixels=filled,slots=len(slots),bones=len(bones),motions=len(animations),notes=['Hidden pixels are nearest-part approximations, not artist-painted.','Sword and hip cloth need visual review.','No runtime binding, no Spine import, no gameplay change.']))
 print('ELI_DRAFT',len(slots),'slots',len(bones),'bones',len(animations),'motions')
if __name__=='__main__':build()

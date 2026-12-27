#!/usr/bin/env python3
"""DEV1175 Hector offline prototype. Explicit visible-part masks; approximate hidden fills.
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
P=HERE/'hector'; OUT=P/'rig_draft';OUT.mkdir(exist_ok=True)
# Hector-specific masks measured on his independent 768px master.
POLY={
 'pack':[(265,115),(346,108),(368,170),(325,222),(285,278),(260,274),(263,190)],
 'coat_r':[(438,270),(490,265),(505,350),(510,450),(520,555),(490,583),(470,631),(448,608),(444,508),(430,420)],
 'coat_l':[(307,273),(385,286),(414,362),(378,435),(337,478),(309,512),(285,602),(257,630),(240,568),(236,520),(263,457),(277,387)],
 'thigh_l':[(334,356),(407,365),(411,418),(378,482),(359,510),(306,510),(309,461),(320,414)],
 'shin_l':[(309,486),(363,483),(359,541),(337,584),(335,642),(291,647),(289,603),(292,556)],
 'boot_l':[(291,624),(337,624),(339,665),(345,697),(288,699),(288,665)],
 'thigh_r':[(397,359),(455,359),(471,420),(465,474),(457,510),(403,510),(398,461)],
 'shin_r':[(401,485),(462,485),(460,541),(447,584),(444,643),(398,643),(395,590),(395,540)],
 'boot_r':[(398,624),(446,624),(453,647),(495,664),(502,686),(397,689)],
 'pelvis':[(317,266),(463,260),(491,306),(492,354),(465,385),(436,410),(399,409),(370,402),(333,389),(302,368),(293,315)],
 'torso':[(343,104),(432,105),(468,138),(483,194),(468,259),(459,283),(343,290),(312,253),(303,194),(307,148)],
 'upper_l':[(307,143),(350,151),(360,191),(352,240),(337,258),(306,259),(288,236),(286,200)],
 'forearm_l':[(307,241),(340,238),(353,270),(367,294),(353,310),(330,298),(316,276)],
 'hand_l':[(345,282),(370,280),(389,302),(379,327),(359,332),(345,311)],
 'upper_r':[(449,149),(477,153),(490,199),(518,220),(519,245),(499,257),(473,244),(453,214)],
 'forearm_r':[(500,219),(520,216),(541,198),(555,201),(554,224),(532,244),(514,252),(501,245)],
 'staff':[(563,24),(577,24),(577,40),(601,52),(610,77),(597,104),(577,121),(572,169),(560,265),(550,365),(538,472),(527,572),(520,657),(523,684),(503,689),(499,671),(509,568),(521,465),(532,360),(543,263),(550,165),(551,121),(532,110),(521,85),(522,61),(542,42),(562,36)],
 'hand_r':[(542,174),(566,173),(576,187),(572,208),(558,218),(540,210),(536,193)],
 'head':[(369,24),(445,22),(455,62),(443,93),(430,109),(429,128),(396,130),(379,110),(374,89),(361,65)]}
ORDER=['pack','coat_r','coat_l','thigh_r','shin_r','boot_r','thigh_l','shin_l','boot_l','pelvis','torso','upper_l','forearm_l','hand_l','upper_r','forearm_r','staff','hand_r','head']
DRAW=['pack','thigh_r','shin_r','boot_r','thigh_l','shin_l','boot_l','coat_r','coat_l','pelvis','torso','upper_l','forearm_l','hand_l','upper_r','forearm_r','head','staff','hand_r']
PIVOTS={'root':(384,696),'pelvis':(398,286),'torso':(398,263),'head':(411,112),'pack':(330,147),'coat_l':(333,287),'coat_r':(459,284),'upper_l':(329,158),'forearm_l':(327,248),'hand_l':(356,294),'upper_r':(462,167),'forearm_r':(511,235),'hand_r':(550,201),'staff':(557,195),'thigh_l':(365,381),'shin_l':(337,502),'boot_l':(313,637),'thigh_r':(429,381),'shin_r':(430,502),'boot_r':(422,637)}
PARENTS={'pelvis':'root','torso':'pelvis','head':'torso','pack':'torso','coat_l':'pelvis','coat_r':'pelvis','upper_l':'torso','forearm_l':'upper_l','hand_l':'forearm_l','upper_r':'torso','forearm_r':'upper_r','hand_r':'forearm_r','staff':'hand_r','thigh_l':'pelvis','shin_l':'thigh_l','boot_l':'shin_l','thigh_r':'pelvis','shin_r':'thigh_r','boot_r':'shin_r'}
JOINTS=[('torso','head',12),('torso','upper_l',16),('upper_l','forearm_l',13),('forearm_l','hand_l',11),('torso','upper_r',15),('upper_r','forearm_r',13),('forearm_r','hand_r',10),('hand_r','staff',7),('pelvis','thigh_l',17),('pelvis','thigh_r',17),('thigh_l','shin_l',15),('thigh_r','shin_r',15),('shin_l','boot_l',13),('shin_r','boot_r',13),('torso','pack',15),('pelvis','coat_l',15),('pelvis','coat_r',15)]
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
  # Approximate hidden trouser material where the long coat crosses the legs.
  if n.startswith(('thigh_','shin_')):fill|=np.isin(labels,[ORDER.index('coat_l')+1,ORDER.index('coat_r')+1,ORDER.index('pelvis')+1])&masks[n]
  if n=='staff':fill|=(yy>=176)&(yy<=218)&(np.abs(xx-(557-(yy-195)*.09))<=5)
  fill &= ~owned
  arr[fill]=src[idx[0],idx[1]][fill];arr[fill,3]=255
  filled[n]=int(fill.sum());im=Image.fromarray(arr);bbox=im.getchannel('A').getbbox();im=im.crop(bbox);parts[n]=im;im.save(OUT/(n+'.png'),optimize=True)
  x,y=PIVOTS[n];x0,y0,x1,y1=bbox;slots.append(dict(name=n,bone=n,x=round(((x0+x1)/2-x)*S,6),y=round((y-(y0+y1)/2)*S,6),width=round((x1-x0)*S,6),height=round((y1-y0)*S,6)))
 bones=[dict(name='root')]
 for n,p in PARENTS.items():
  x,y=PIVOTS[n];u,v=PIVOTS[p];bones.append(dict(name=n,parent=p,x=round((x-u)*S,6),y=round((v-y)*S,6)))
 duration={'idle':1.2,'move':.36,'attack':.24,'attack_heavy':.32,'cast':.24,'hit':.16,'hit_heavy':.22,'displaced':.2,'guard':.32,'reaction':.32,'heal':.48,'status':.32,'death':.55,'spawn':.45,'withdraw':.45,'interact':.32}
 animations={}
 def motion(name,rot,trans=None,phase=(0,.25,.6,.8,1),scale=None):
  d=duration[name];tr={}
  for b,vals in rot.items():tr.setdefault(b,{})['rotate']=[dict(time=round(d*t,8),angle=v) for t,v in zip(phase,vals)]
  for b,vals in (trans or {}).items():tr.setdefault(b,{})['translate']=[dict(time=round(d*t,8),x=v[0],y=v[1]) for t,v in zip(phase,vals)]
  for b,vals in (scale or {}).items():tr.setdefault(b,{})['scale']=[dict(time=round(d*t,8),x=v,y=v) for t,v in zip(phase,vals)]
  animations[name]=dict(duration=d,steps=24 if name in ('idle','move','death') else 16,bones=tr)
 z=(0,0)
 motion('idle',{'torso':[0,1.8,0,-1.8,0],'head':[0,-2,0,2,0],'coat_l':[0,3,0,-3,0],'coat_r':[0,-2,0,2,0]}, {'torso':[z,(0,.8),z,(0,-.5),z]},phase=(0,.25,.5,.75,1))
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
   target=a-h+np.array([10*math.sin(ph),7*max(0,math.cos(ph))-bob])
   dist=np.linalg.norm(target);dist=min(dist,l1+l2-.35);dist=max(dist,abs(l1-l2)+.1)
   direction=ang(target);offset=math.acos(np.clip((l1*l1+dist*dist-l2*l2)/(2*l1*dist),-1,1));upper=direction+offset
   knee=h+l1*np.array([math.cos(upper),math.sin(upper)]);ankle=h+dist*np.array([math.cos(direction),math.sin(direction)]);lower=ang(ankle-knee)
   r1=wrap(upper-ang(v1));r2=wrap(lower-ang(v2))-r1
   rotkey(th,t,r1);rotkey(sh,t,r2);rotkey(bt,t,-r1-r2)
  for b,a in [('upper_l',-13),('upper_r',5),('forearm_l',7),('forearm_r',-5),('coat_l',8),('coat_r',-7)]:rotkey(b,t,a*math.sin(theta))
 animations['move']=dict(duration=.36,steps=24,bones=tracks)
 # Researcher-specific staff actions; no authority skill or profession assignment.
 motion('attack',{'torso':[0,8,-9,-3,0],'upper_r':[0,18,-24,-10,0],'forearm_r':[0,15,-18,-8,0],'staff':[0,14,-22,-10,0],'upper_l':[0,14,-14,-6,0],'coat_l':[0,5,-7,-3,0]}, {'pelvis':[z,(-3,-2),(4,-1),(2,-1),z]})
 motion('attack_heavy',{'torso':[0,13,-15,-5,0],'upper_r':[0,30,-34,-14,0],'forearm_r':[0,18,-25,-10,0],'staff':[0,22,-28,-12,0],'upper_l':[0,20,-22,-8,0],'coat_l':[0,8,-12,-5,0]}, {'pelvis':[z,(-4,-3),(6,-2),(2,-1),z]})
 motion('cast',{'torso':[0,4,-6,-2,0],'upper_r':[0,8,19,9,0],'forearm_r':[0,10,20,8,0],'staff':[0,-14,-29,-12,0],'upper_l':[0,-12,-42,-18,0],'forearm_l':[0,-12,-25,-10,0],'head':[0,3,9,3,0]},phase=(0,.25,.5,.8,1))
 for n,f in [('hit',1),('hit_heavy',1.6),('displaced',1.4)]:
  motion(n,{'torso':[0,13*f,7*f,3,0],'head':[0,8*f,4*f,0,0],'upper_l':[0,-17*f,-9*f,-4,0],'upper_r':[0,12*f,6*f,3,0],'staff':[0,-12*f,-6*f,-3,0],'coat_r':[0,9*f,4*f,0,0]}, {'pelvis':[z,(-4*f,-2*f),(-2*f,-1),z,z]},phase=(0,.25,.5,.8,1))
 motion('guard',{'torso':[0,-5,-9,-4,0],'upper_r':[0,-8,-22,-10,0],'forearm_r':[0,12,25,12,0],'staff':[0,-25,-52,-22,0],'upper_l':[0,-15,-34,-16,0],'forearm_l':[0,-12,-25,-12,0],'thigh_l':[0,4,7,3,0],'thigh_r':[0,4,7,3,0],'shin_l':[0,-8,-14,-6,0],'shin_r':[0,-8,-14,-6,0]}, {'pelvis':[z,(0,-2),(0,-4),(0,-2),z]})
 motion('reaction',{'torso':[0,6,-8,-3,0],'upper_r':[0,15,-26,-12,0],'forearm_r':[0,10,-16,-7,0],'staff':[0,15,-22,-9,0],'upper_l':[0,10,-14,-5,0]})
 motion('heal',{'torso':[0,3,7,3,0],'head':[0,3,10,4,0],'upper_l':[0,-10,-25,-10,0],'forearm_l':[0,-8,-18,-8,0],'upper_r':[0,6,14,6,0],'staff':[0,-9,-20,-9,0]}, {'torso':[z,(0,1),(0,2),(0,1),z]})
 motion('status',{'torso':[0,7,-5,3,0],'head':[0,-8,7,-3,0],'upper_l':[0,10,-12,5,0],'upper_r':[0,-10,12,-5,0],'staff':[0,10,-12,5,0]})
 motion('death',{'root':[0,8,-35,-68,-79],'torso':[0,12,5,0,0],'upper_l':[0,-12,24,30,30],'upper_r':[0,12,-15,-20,-20],'staff':[0,-10,15,20,20],'shin_l':[0,-10,-25,-18,-18],'shin_r':[0,-8,-15,-10,-10]}, {'root':[z,(-3,0),(-20,0),(-53,7),(-64,13)]})
 motion('spawn',{'torso':[-10,-5,2,0,0],'upper_l':[-15,-8,3,0,0],'coat_l':[15,8,-3,0,0]}, {'root':[(-10,0),(-5,0),(0,0),z,z]},scale={'root':[.88,.94,1.02,1,1]})
 motion('withdraw',{'torso':[0,2,5,8,12],'upper_l':[0,-3,-8,-12,-15],'coat_r':[0,4,8,12,15]}, {'root':[z,(-2,0),(-5,0),(-8,0),(-10,0)]},scale={'root':[1,1,.96,.92,.88]})
 motion('interact',{'torso':[0,-6,-12,-5,0],'head':[0,-4,-8,-4,0],'upper_l':[0,-18,-48,-23,0],'forearm_l':[0,-15,-30,-12,0],'staff':[0,6,12,5,0]}, {'torso':[z,(1,-1),(3,-2),(1,-1),z]})
 actor=dict(id='hector',cutout='battle-cutout-dev1175/hector',native=None,bones=bones,slots=slots,animations=animations)
 c.validate(actor)
 # The cutout field is a prospective path for schema validation only. No file at
 # that path is created, and the actor is NOT appended to the runtime motions.json.
 write_json(OUT/'motions.json',dict(schemaVersion=1,status='offline_draft',actors=[actor]))
 rig=dict(version=1,hero='hector',slots=[{k:s[k] for k in ('name','width','height')} for s in slots],animations={n:c.sample(bones,slots,m['bones'],m['duration'],m['steps']) for n,m in animations.items()})
 write_json(OUT/'rig.json',rig)
 write_json(OUT/'review.json',dict(status='offline_draft',sourceCanvas=768,sourceVisiblePixels=int(visible.sum()),unassignedVisiblePixels=int((visible&(labels==0)).sum()),approximateFillPixels=filled,slots=len(slots),bones=len(bones),motions=len(animations),notes=['Hidden pixels are nearest-part approximations, not artist-painted.','Staff grip, coat and occluded legs need visual review.','No runtime binding, no Spine import, no gameplay change.']))
 print('HECTOR_DRAFT',len(slots),'slots',len(bones),'bones',len(animations),'motions')
if __name__=='__main__':build()

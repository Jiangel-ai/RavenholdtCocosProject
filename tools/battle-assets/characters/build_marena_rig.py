#!/usr/bin/env python3
"""DEV1176 Marena offline prototype. Explicit visible-part masks; approximate hidden fills.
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
P=HERE/'marena'; OUT=P/'rig_draft';OUT.mkdir(exist_ok=True)
# Marena-specific masks measured on his independent 768px master.
POLY={
 'coat_back':[(333,317),(447,317),(461,460),(470,590),(342,602),(307,577)],
 'coat_l':[(326,264),(369,280),(367,350),(348,391),(329,446),(312,499),(282,536),(267,629),(242,581),(248,546),(230,535),(250,488),(258,451),(291,397),(302,352)],
 'coat_r':[(428,266),(472,277),(484,349),(489,405),(510,462),(535,516),(553,558),(545,594),(515,570),(492,592),(448,599),(446,544),(449,476),(440,404)],
 'thigh_l':[(341,337),(390,343),(389,391),(372,438),(354,483),(318,489),(318,444),(328,394)],
 'shin_l':[(318,474),(355,474),(352,519),(333,560),(324,605),(324,652),(284,653),(287,605),(291,552),(305,512)],
 'boot_l':[(284,634),(326,634),(328,670),(329,696),(285,697),(283,670)],
 'thigh_r':[(387,336),(449,336),(450,394),(443,444),(443,488),(392,490),(388,449),(389,401)],
 'shin_r':[(391,478),(445,478),(443,520),(432,565),(431,650),(392,650),(392,603),(389,556)],
 'boot_r':[(391,633),(431,633),(442,652),(471,668),(479,685),(392,690)],
 'pelvis':[(326,253),(455,250),(477,279),(486,333),(470,355),(438,352),(420,381),(394,370),(367,357),(335,362),(313,345),(311,299)],
 'torso':[(346,104),(415,104),(446,124),(465,158),(460,213),(454,264),(419,278),(356,276),(326,252),(326,199),(314,164),(321,132)],
 'upper_l':[(319,129),(355,130),(366,158),(350,194),(327,219),(315,245),(301,275),(274,270),(277,244),(288,215),(284,191),(295,165)],
 'forearm_l':[(279,260),(308,265),(305,286),(292,317),(282,342),(260,344),(254,327),(263,296)],
 'hand_l':[(263,334),(281,331),(289,345),(285,365),(273,376),(260,365),(255,351)],
 'upper_r':[(440,143),(462,149),(469,178),(475,214),(490,240),(501,264),(478,281),(460,264),(451,233),(445,203)],
 'forearm_r':[(476,270),(495,269),(505,293),(514,326),(518,344),(501,351),(491,327),(485,301)],
 'hand_r':[(500,334),(516,335),(525,351),(523,372),(514,385),(500,378),(498,361)],
 'sword':[(293,310),(304,314),(305,325),(290,340),(275,367),(280,375),(284,390),(279,399),(266,386),(256,397),(170,574),(168,568),(241,389),(243,379),(234,375),(236,368),(249,367),(261,372),(280,331),(286,316)],
 'head':[(349,27),(393,22),(417,31),(425,54),(422,77),(411,92),(407,111),(418,126),(386,133),(363,120),(359,102),(338,93),(334,66),(339,45)]}
ORDER=['coat_back','thigh_r','shin_r','boot_r','thigh_l','shin_l','boot_l','coat_r','coat_l','pelvis','torso','upper_l','forearm_l','upper_r','forearm_r','sword','hand_l','hand_r','head']
DRAW=['coat_back','thigh_r','shin_r','boot_r','thigh_l','shin_l','boot_l','coat_r','coat_l','pelvis','torso','upper_r','forearm_r','hand_r','upper_l','forearm_l','head','sword','hand_l']
PIVOTS={'root':(384,696),'pelvis':(391,278),'torso':(391,255),'head':(389,113),'coat_back':(391,302),'coat_l':(340,285),'coat_r':(452,286),'upper_l':(335,150),'forearm_l':(291,269),'hand_l':(270,343),'upper_r':(453,167),'forearm_r':(486,274),'hand_r':(508,344),'sword':(271,358),'thigh_l':(359,347),'shin_l':(335,480),'boot_l':(305,644),'thigh_r':(418,347),'shin_r':(417,480),'boot_r':(413,644)}
PARENTS={'pelvis':'root','torso':'pelvis','head':'torso','coat_back':'pelvis','coat_l':'pelvis','coat_r':'pelvis','upper_l':'torso','forearm_l':'upper_l','hand_l':'forearm_l','upper_r':'torso','forearm_r':'upper_r','hand_r':'forearm_r','sword':'hand_l','thigh_l':'pelvis','shin_l':'thigh_l','boot_l':'shin_l','thigh_r':'pelvis','shin_r':'thigh_r','boot_r':'shin_r'}
JOINTS=[('torso','head',12),('torso','upper_l',16),('upper_l','forearm_l',13),('forearm_l','hand_l',11),('torso','upper_r',15),('upper_r','forearm_r',13),('forearm_r','hand_r',10),('hand_l','sword',8),('pelvis','thigh_l',17),('pelvis','thigh_r',17),('thigh_l','shin_l',15),('thigh_r','shin_r',15),('shin_l','boot_l',13),('shin_r','boot_r',13),('pelvis','coat_back',15),('pelvis','coat_l',15),('pelvis','coat_r',15)]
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
  if n.startswith(('thigh_','shin_')):fill|=np.isin(labels,[ORDER.index('coat_l')+1,ORDER.index('coat_r')+1,ORDER.index('coat_back')+1,ORDER.index('pelvis')+1])&masks[n]
  if n=='sword':fill|=(yy>=337)&(yy<=367)&(np.abs(xx-(271-(yy-358)*.47))<=4)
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
  if 'coat_l' in rot and 'coat_r' not in rot:
   rot=dict(rot,coat_r=[round(-.65*v,4) for v in rot['coat_l']],coat_back=[round(.3*v,4) for v in rot['coat_l']])
  for b,vals in rot.items():tr.setdefault(b,{})['rotate']=[dict(time=round(d*t,8),angle=v) for t,v in zip(phase,vals)]
  for b,vals in (trans or {}).items():tr.setdefault(b,{})['translate']=[dict(time=round(d*t,8),x=v[0],y=v[1]) for t,v in zip(phase,vals)]
  for b,vals in (scale or {}).items():tr.setdefault(b,{})['scale']=[dict(time=round(d*t,8),x=v,y=v) for t,v in zip(phase,vals)]
  animations[name]=dict(duration=d,steps=24 if name in ('idle','move','death') else 16,bones=tr)
 z=(0,0)
 motion('idle',{'torso':[0,1.8,0,-1.8,0],'head':[0,-2,0,2,0],'coat_l':[0,3,0,-3,0],'coat_r':[0,-2,0,2,0],'coat_back':[0,1,0,-1,0]}, {'torso':[z,(0,.8),z,(0,-.5),z]},phase=(0,.25,.5,.75,1))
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
  for b,a in [('upper_l',-14),('upper_r',14),('forearm_l',7),('coat_l',9),('coat_r',-7),('coat_back',4)]:rotkey(b,t,a*math.sin(theta))
 animations['move']=dict(duration=.36,steps=24,bones=tracks)
 motion('attack',{'torso':[0,10,-10,-4,0],'upper_l':[0,-32,66,29,0],'forearm_l':[0,25,20,12,0],'sword':[0,18,5,0,0],'upper_r':[0,13,-17,-6,0],'head':[0,-5,5,2,0],'coat_l':[0,5,-8,-4,0]}, {'pelvis':[z,(-3,-2),(4,-1),(2,-1),z]})
 motion('attack_heavy',{'torso':[0,16,-17,-6,0],'upper_l':[0,-45,80,34,0],'forearm_l':[0,42,28,12,0],'sword':[0,32,8,0,0],'upper_r':[0,24,-25,-10,0],'head':[0,-8,9,4,0],'coat_l':[0,9,-13,-6,0]}, {'pelvis':[z,(-5,-4),(7,-2),(3,-1),z]})
 motion('cast',{'torso':[0,5,-7,-3,0],'upper_r':[0,22,68,28,0],'forearm_r':[0,25,45,20,0],'hand_r':[0,-8,-15,-6,0],'head':[0,0,7,3,0],'upper_l':[0,-8,-14,-7,0]},phase=(0,.25,.5,.8,1))
 for n,f in [('hit',1),('hit_heavy',1.6),('displaced',1.4)]:
  motion(n,{'torso':[0,14*f,8*f,3,0],'head':[0,10*f,4*f,0,0],'upper_l':[0,-18*f,-10*f,-4,0],'upper_r':[0,16*f,10*f,4,0],'coat_l':[0,10*f,4*f,0,0]}, {'pelvis':[z,(-4*f,-2*f),(-2*f,-1),z,z]},phase=(0,.25,.5,.8,1))
 motion('guard',{'torso':[0,-6,-9,-5,0],'upper_l':[0,22,46,25,0],'forearm_l':[0,30,45,22,0],'sword':[0,-15,-30,-15,0],'upper_r':[0,18,30,14,0],'thigh_l':[0,4,7,3,0],'thigh_r':[0,4,7,3,0],'shin_l':[0,-8,-14,-6,0],'shin_r':[0,-8,-14,-6,0]}, {'pelvis':[z,(0,-2),(0,-4),(0,-2),z]})
 motion('reaction',{'torso':[0,7,-9,-4,0],'upper_l':[0,-15,50,22,0],'forearm_l':[0,18,25,10,0],'upper_r':[0,12,-15,-5,0],'head':[0,-4,5,2,0]})
 motion('heal',{'torso':[0,3,7,3,0],'head':[0,3,10,4,0],'upper_l':[0,-10,-22,-10,0],'upper_r':[0,12,26,12,0],'forearm_r':[0,8,20,8,0]}, {'torso':[z,(0,1),(0,2),(0,1),z]})
 motion('status',{'torso':[0,7,-5,3,0],'head':[0,-8,7,-3,0],'upper_l':[0,10,-12,5,0],'upper_r':[0,-10,12,-5,0]})
 motion('death',{'root':[0,8,-35,-68,-79],'torso':[0,12,5,0,0],'upper_l':[0,-12,24,30,30],'upper_r':[0,15,-20,-30,-30],'shin_l':[0,-10,-25,-18,-18],'shin_r':[0,-8,-15,-10,-10]}, {'root':[z,(-3,0),(-20,0),(-53,7),(-64,13)]})
 motion('spawn',{'torso':[-10,-5,2,0,0],'upper_l':[-15,-8,3,0,0],'coat_l':[15,8,-3,0,0]}, {'root':[(-10,0),(-5,0),(0,0),z,z]},scale={'root':[.88,.94,1.02,1,1]})
 motion('withdraw',{'torso':[0,2,5,8,12],'upper_l':[0,-3,-8,-12,-15],'coat_l':[0,4,8,12,15]}, {'root':[z,(-2,0),(-5,0),(-8,0),(-10,0)]},scale={'root':[1,1,.96,.92,.88]})
 motion('interact',{'torso':[0,-6,-12,-5,0],'head':[0,-4,-8,-4,0],'upper_r':[0,24,70,28,0],'forearm_r':[0,18,35,15,0],'hand_r':[0,-6,-12,-5,0]}, {'torso':[z,(1,-1),(3,-2),(1,-1),z]})
 actor=dict(id='marena',cutout='battle-cutout-dev1176/marena',native=None,bones=bones,slots=slots,animations=animations)
 c.validate(actor)
 # The cutout field is a prospective path for schema validation only. No file at
 # that path is created, and the actor is NOT appended to the runtime motions.json.
 write_json(OUT/'motions.json',dict(schemaVersion=1,status='offline_draft',actors=[actor]))
 rig=dict(version=1,hero='marena',slots=[{k:s[k] for k in ('name','width','height')} for s in slots],animations={n:c.sample(bones,slots,m['bones'],m['duration'],m['steps']) for n,m in animations.items()})
 write_json(OUT/'rig.json',rig)
 write_json(OUT/'review.json',dict(status='offline_draft',sourceCanvas=768,sourceVisiblePixels=int(visible.sum()),unassignedVisiblePixels=int((visible&(labels==0)).sum()),approximateFillPixels=filled,slots=len(slots),bones=len(bones),motions=len(animations),notes=['Hidden pixels are nearest-part approximations, not artist-painted.','Sword grip, coat and occluded legs need visual review.','No runtime binding, no Spine import, no gameplay change.']))
 print('MARENA_DRAFT',len(slots),'slots',len(bones),'bones',len(animations),'motions')
if __name__=='__main__':build()

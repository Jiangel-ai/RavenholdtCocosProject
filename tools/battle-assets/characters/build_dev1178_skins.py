#!/usr/bin/env python3
"""DEV1178 offline skin build: explicit silhouettes, joint positions and masks.
Only uses independently generated Marlow art and the isolated Serin concept draft.
No new animation keys. Hidden overlap pixels are nearest-owned approximations.
Run only on a DEV1177 copy with missing target rows; refuses overwrite.
"""
import argparse, json, hashlib, tempfile, shutil
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt
import prepare_static as prep
import reuse_rig as reuse
HERE=Path(__file__).resolve().parent
# Source coordinates: Marlow original 1024x1536, Serin 522x1104 working crop
# (native 174x368; the 3x review canvas is an interpolation, not native detail).
M=dict(donor='runtime:lorn',root=(490,1511),
 pivots=dict(pelvis=(485,563),torso=(484,505),head=(490,196),cape=(350,240),upper_l=(327,264),forearm_l=(241,472),hand_l=(225,688),sword=(244,767),upper_r=(605,280),forearm_r=(644,461),hand_r=(677,550),shield=(698,561),thigh_l=(406,700),shin_l=(349,1005),boot_l=(287,1352),thigh_r=(592,700),shin_r=(610,1005),boot_r=(609,1352)),
 poly={
 'thigh_l':[(305,627),(484,637),(483,850),(425,949),(415,1030),(285,1041),(269,913)],
 'thigh_r':[(493,637),(641,620),(685,870),(684,1020),(542,1039),(531,881)],
 'shin_l':[(288,946),(421,945),(421,1075),(390,1190),(337,1395),(243,1395),(241,1230),(257,1080)],
 'shin_r':[(540,945),(684,946),(680,1088),(651,1210),(652,1393),(548,1393),(540,1200),(519,1088)],
 'boot_l':[(243,1314),(338,1310),(344,1519),(222,1521),(219,1420)],
 'boot_r':[(549,1310),(652,1310),(673,1378),(776,1427),(775,1498),(548,1497),(537,1405)],
 'pelvis':[(359,493),(631,490),(655,602),(636,720),(548,737),(441,715),(320,693),(295,620)],
 'skirt':[(478,583),(611,582),(621,816),(606,950),(501,990),(485,886)],
 'upper_r':[(565,235),(636,243),(671,315),(696,404),(675,467),(621,460),(590,401)],
 'forearm_r':[(615,431),(682,427),(718,539),(709,582),(641,587),(621,522)],
 'hand_r':[(650,529),(696,522),(723,550),(712,627),(657,620),(645,575)],
 'torso':[(399,177),(568,181),(620,241),(640,353),(625,476),(603,538),(371,549),(330,492),(327,358),(364,266)],
 'upper_l':[(227,238),(306,182),(371,186),(425,235),(428,303),(361,329),(329,417),(296,482),(177,486),(169,441),(216,389),(220,321)],
 'forearm_l':[(173,445),(238,413),(294,435),(311,494),(283,555),(275,684),(184,711),(173,625),(184,552),(168,509)],
 'head':[(399,8),(569,4),(588,60),(580,129),(556,174),(531,213),(466,222),(420,199),(406,161),(396,107)],
 'sword':[(137,685),(167,667),(185,681),(197,705),(182,720),(251,780),(321,724),(343,733),(338,754),(296,779),(324,804),(379,862),(435,922),(492,982),(510,1002),(548,1042),(583,1082),(610,1128),(607,1130),(585,1119),(540,1083),(493,1040),(440,990),(386,940),(334,890),(269,827),(232,870),(215,865),(214,849),(253,797),(175,725),(152,721),(138,705)],
 'hand_l':[(177,672),(266,673),(291,720),(278,775),(255,807),(223,818),(191,798),(175,763)],
 'shield':[(657,435),(692,398),(720,363),(777,345),(801,366),(820,417),(838,503),(836,622),(821,720),(792,826),(754,943),(714,892),(694,811),(680,709),(673,580)],
 },
 draw=['thigh_r','shin_r','boot_r','thigh_l','shin_l','boot_l','upper_r','forearm_r','hand_r','pelvis','skirt','torso','upper_l','forearm_l','head','sword','hand_l','shield'],
 labels=['thigh_r','thigh_l','shin_r','shin_l','boot_r','boot_l','upper_r','forearm_r','hand_r','torso','pelvis','skirt','upper_l','forearm_l','head','sword','hand_l','shield'],
 attachments={'skirt':'pelvis'},
 pairs=[('pelvis','torso',52),('pelvis','skirt',47),('torso','head',40),('torso','upper_l',54),('upper_l','forearm_l',46),('forearm_l','hand_l',38),('torso','upper_r',37),('upper_r','forearm_r',35),('forearm_r','hand_r',28),('hand_l','sword',25),('hand_r','shield',28),('pelvis','thigh_l',52),('pelvis','thigh_r',51),('thigh_l','shin_l',44),('thigh_r','shin_r',44),('shin_l','boot_l',37),('shin_r','boot_r',37)],
 hidden=['thigh_l','thigh_r','shin_l','shin_r','forearm_r','hand_r','torso','pelvis'])
S=dict(donor='draft:hector',root=(264,1076),
 pivots=dict(pelvis=(280,435),torso=(275,376),head=(251,174),pack=(196,484),coat_l=(205,428),coat_r=(347,428),upper_l=(164,250),forearm_l=(151,403),hand_l=(265,249),upper_r=(347,253),forearm_r=(390,436),hand_r=(358,347),staff=(352,339),thigh_l=(225,563),shin_l=(202,790),boot_l=(177,974),thigh_r=(325,563),shin_r=(312,790),boot_r=(312,973)),
 poly={
 'thigh_l':[(186,525),(272,521),(260,820),(177,820)],'thigh_r':[(279,523),(360,522),(356,821),(280,821)],
 'shin_l':[(176,762),(256,763),(220,1000),(153,1000)],'shin_r':[(276,763),(357,765),(350,1000),(273,1000)],
 'boot_l':[(140,916),(221,914),(223,1080),(138,1083)],'boot_r':[(277,910),(355,910),(396,1059),(266,1064)],
 'coat_l':[(111,320),(241,382),(268,579),(264,900),(217,950),(85,901),(80,836),(43,763),(76,655),(46,619)],
 'coat_r':[(316,382),(400,382),(480,683),(451,728),(465,810),(448,879),(395,922),(347,903),(269,875),(270,592)],
 'pelvis':[(207,374),(347,369),(376,440),(372,494),(350,526),(250,534),(209,483),(198,433)],
 'torso':[(213,170),(280,170),(336,189),(365,233),(378,282),(351,365),(351,394),(220,413),(201,360),(208,292),(147,307),(137,267),(159,201)],
 'upper_l':[(143,218),(203,224),(221,293),(199,371),(189,435),(121,463),(105,421),(112,345)],
 'forearm_l':[(119,376),(181,353),(230,268),(252,251),(274,279),(246,320),(212,394),(187,469),(155,490),(119,477)],
 'hand_l':[(240,248),(242,232),(270,217),(291,235),(286,260),(263,284),(247,276)],
 'upper_r':[(316,212),(368,233),(384,300),(406,385),(404,428),(365,424),(343,360)],
 'forearm_r':[(369,393),(407,381),(421,443),(413,488),(381,500),(356,449),(340,383)],
 'book':[(249,337),(277,294),(346,283),(363,296),(429,258),(445,264),(436,282),(399,343),(363,366),(252,372)],
 'hand_r':[(326,326),(342,325),(351,340),(378,326),(387,336),(381,365),(355,380),(333,363)],
 'head':[(172,91),(190,63),(224,45),(269,43),(302,61),(319,105),(315,147),(287,169),(273,185),(218,187),(201,167),(174,165),(166,141)],
 'satchel':[(146,494),(175,475),(233,481),(252,523),(243,586),(215,590),(143,565),(143,533)],
 },
 draw=['thigh_r','shin_r','boot_r','thigh_l','shin_l','boot_l','coat_r','coat_l','pelvis','torso','satchel','upper_l','forearm_l','upper_r','forearm_r','head','book','hand_r','hand_l'],
 labels=['coat_l','coat_r','thigh_l','thigh_r','shin_l','shin_r','boot_l','boot_r','torso','pelvis','satchel','upper_l','forearm_l','upper_r','forearm_r','head','book','hand_r','hand_l'],
 attachments={'book':'staff','satchel':'pack'},
 pairs=[('pelvis','torso',37),('torso','head',25),('torso','upper_l',29),('upper_l','forearm_l',28),('forearm_l','hand_l',19),('torso','upper_r',26),('upper_r','forearm_r',24),('forearm_r','hand_r',17),('hand_r','book',17),('torso','satchel',25),('pelvis','coat_l',29),('pelvis','coat_r',29),('pelvis','thigh_l',28),('pelvis','thigh_r',28),('thigh_l','shin_l',25),('thigh_r','shin_r',25),('shin_l','boot_l',22),('shin_r','boot_r',22)],
 hidden=['thigh_l','thigh_r','shin_l','shin_r','torso','upper_r','forearm_r','pelvis'])
# Polygon encloses only the Serin figure, never report labels or floor shadow.
SERIN_OUTLINE=[(166,137),(167,113),(188,89),(194,72),(222,51),(242,45),(270,43),(298,57),(313,80),(318,107),(313,139),(293,161),(276,177),(275,190),(303,190),(326,192),(340,207),(357,215),(370,240),(376,280),(412,268),(433,257),(446,265),(439,284),(399,343),(403,378),(407,414),(420,468),(419,485),(435,544),(480,684),(451,721),(464,782),(463,809),(448,831),(452,878),(431,901),(395,920),(383,902),(343,916),(347,950),(349,985),(379,1027),(391,1042),(389,1056),(349,1063),(306,1057),(277,1044),(274,1028),(275,977),(282,910),(219,943),(209,947),(205,977),(202,1000),(213,1038),(214,1060),(206,1073),(176,1077),(154,1068),(143,1052),(141,1028),(149,983),(150,937),(114,923),(88,903),(88,883),(99,837),(79,831),(49,782),(44,762),(64,710),(78,661),(46,620),(55,592),(76,525),(92,465),(105,405),(102,375),(112,340),(125,280),(138,232),(153,209),(170,191),(199,189),(215,190),(215,173),(190,168),(177,161)]
def mask(size,poly):
 im=Image.new('L',size);ImageDraw.Draw(im).polygon(poly,fill=255);return np.asarray(im)>0

def make_serin(board):
 # Board has 1536x1024 pixels; source selection is a native 174x368 region.
 original=Image.open(board).convert('RGB');native=original.crop((1190,61,1364,429)) if original.size==(1536,1024) else original;assert native.size==(174,368),'Serin requires the exact 174x368 crop or original generated board';im=native.resize((522,1104),Image.Resampling.LANCZOS);a=np.asarray(im);p=mask(im.size,SERIN_OUTLINE)
 # Conservative manual outline + local GrabCut edge refinement (opaque pixels only).
 import cv2
 u=p.astype(np.uint8);k=np.ones((9,9),np.uint8);inner=cv2.erode(u,k);outer=cv2.dilate(u,k);g=np.zeros(u.shape,np.uint8);g[outer>0]=cv2.GC_PR_BGD;g[u>0]=cv2.GC_PR_FGD;g[inner>0]=cv2.GC_FGD
 cv2.setRNGSeed(1178);cv2.grabCut(cv2.cvtColor(a,cv2.COLOR_RGB2BGR),g,None,np.zeros((1,65),np.float64),np.zeros((1,65),np.float64),3,cv2.GC_INIT_WITH_MASK)
 alpha=np.where(np.isin(g,[cv2.GC_FGD,cv2.GC_PR_FGD]),255,0).astype('uint8');n,lab,stats,_=cv2.connectedComponentsWithStats((alpha>0).astype('uint8'));ix=1+int(np.argmax(stats[1:,cv2.CC_STAT_AREA]));alpha[lab!=ix]=0
 rgba=Image.fromarray(np.dstack((a,alpha)));rgba_native=rgba.resize(native.size,Image.Resampling.LANCZOS)
 # Preserve native-resolution isolated source separately; working pixels are interpolated.
 return rgba,rgba_native,native

def canonical_portrait(im,root):
 # Normalized transparent 1024x1536 canvas, exact uniform scale, foot center at x512.
 box=im.getchannel('A').getbbox();cut=im.crop(box);factor=min(1420/cut.height,960/cut.width);cut=cut.resize((round(cut.width*factor),round(cut.height*factor)),Image.Resampling.LANCZOS);x=round(512-(root[0]-box[0])*factor);y=1480-cut.height;out=Image.new('RGBA',(1024,1536));out.paste(cut,(x,y));return out

def build_parts(im,conf,target,work):
 src=np.array(im);src[src[:,:,3]<=3]=0;visible=src[:,:,3]>0;names=conf['labels'];pivots={'root':conf['root'],**conf['pivots']};mapping=conf['attachments'];polys=conf['poly'];masks={n:mask(im.size,polys[n]) for n in names};labels=np.zeros(visible.shape,np.int16)
 # Assign original visible pixels to exactly one part. For Serin, robe owns the
 # occluded legs: hidden thigh/shin fills never steal visible robe pixels.
 for i,n in enumerate(names,1):
  if (target=='serin' or conf.get('occluded_legs',False)) and n.startswith(('thigh_','shin_')):continue
  labels[masks[n]&visible]=i
 if target=='marlow':
  # Blade and guard are in front of thigh/greave; keep actual glove on top of
  # the occluded grip but assign the exposed brass guard to the weapon.
  edge=mask(im.size,[(255,776),(321,720),(344,730),(342,754),(297,781),(327,810),(617,1135),(599,1132),(267,830),(234,871),(212,866),(211,847)])
  labels[masks['sword']&edge&visible]=names.index('sword')+1
 before=int((visible&(labels==0)).sum());_,near=distance_transform_edt(labels==0,return_indices=True);labels[visible&(labels==0)]=labels[near[0],near[1]][visible&(labels==0)]
 assert not (visible&(labels==0)).any()
 # Fill missing/occluded regions from that part's own visible pixels. Long-robe
 # internal leg material is sampled from actual dark boot material, not kneecaps.
 yy,xx=np.ogrid[:im.height,:im.width];bbox=im.getchannel('A').getbbox();scale=150/(bbox[3]-bbox[1]);donor=reuse.donor_for(conf['donor']);bones=[]
 for b in donor['bones']:
  nm=b['name'];new={'name':nm}
  if 'parent' in b:
   pn=b['parent'];p,q=pivots[nm],pivots[pn];new.update(parent=pn,x=round((p[0]-q[0])*scale,6),y=round((q[1]-p[1])*scale,6))
  bones.append(new)
 slots=[];fillstats={};originalstats={};work.mkdir(parents=True,exist_ok=True)
 for n in conf['draw']:
  bn=mapping.get(n,n);owned=labels==names.index(n)+1;arr=np.zeros_like(src);arr[owned]=src[owned];fill=np.zeros_like(visible)
  for a,b,r in conf['pairs']:
   if n in (a,b):
    px,py=conf.get('joint_centers',{}).get((a,b),pivots[mapping.get(b,b)]);fill|=(xx-px)**2+(yy-py)**2<=r*r
  # Fill only source-occluded pixels within measured part silhouette. Never extend
  # full polygons outside original body (except small joint overlap discs).
  if n in conf['hidden']:fill|=masks[n]&visible&~owned
  if n in ('sword','shield','book'):fill|=masks[n]&visible&~owned
  if not owned.any():
   assert (target=='serin' or conf.get('occluded_legs',False)) and n.startswith(('thigh_','shin_')),n
   side=n[-1];seed=labels==names.index('boot_'+side)+1;assert seed.any();_,idx=distance_transform_edt(~seed,return_indices=True)
   fill|=masks[n];fill &= ~owned;arr[fill]=src[idx[0],idx[1]][fill]
  else:
   _,idx=distance_transform_edt(~owned,return_indices=True);fill &= ~owned;arr[fill]=src[idx[0],idx[1]][fill]
  arr[fill,3]=255;fillstats[n]=int(fill.sum());originalstats[n]=int(owned.sum());part=Image.fromarray(arr);box=part.getchannel('A').getbbox();assert box,n;part.crop(box).save(work/(n+'.png'),optimize=True);x0,y0,x1,y1=box;px,py=pivots[bn];slots.append(dict(name=n,bone=bn,x=round(((x0+x1)/2-px)*scale,6),y=round((py-(y0+y1)/2)*scale,6),width=round((x1-x0)*scale,6),height=round((y1-y0)*scale,6)))
 geometry=dict(bones=bones,slots=slots,jointPairs=[[a,b] for a,b,r in conf['pairs']]);reuse.write(work/'geometry.json',geometry)
 return dict(sourceCanvas=list(im.size),sourceVisiblePixels=int(visible.sum()),beforeNearestAssignment=before,unassignedVisiblePixels=int((visible&(labels==0)).sum()),ownedPixels=originalstats,approximateFillPixels=fillstats,sourceCoverage='all_visible_pixels_assigned_before_overlap_fill',referenceScale=scale,root=list(conf['root']))

def build(actor,source):
 conf=M if actor=='marlow' else S;assert not (HERE/actor).exists(),'refuse overwrite'
 if actor=='marlow':
  im=Image.open(source).convert('RGBA');assert im.size==(1024,1536);portrait=im;foot=conf['root'][0];avatar=(330,0,650,320);native=None;notes={'kind':'independent_generated_full_body','originalSize':[1024,1536],'artReview':'pending','description':'Dark steel, bronze trim, burgundy tabard; original sword and shield.'}
 else:
  im,native,raw_crop=make_serin(source);portrait=canonical_portrait(im,conf['root']);foot=512;avatar=(336,30,688,382);notes={'kind':'isolated_generated_board_figure_provisional','originalCrop':[1190,61,1364,429],'nativeSize':[174,368],'workingSize':[522,1104],'artReview':'pending_low_resolution','description':'Purple-gray archive coat, cream robe, satchel and open book. Interpolated canvas; not an independent high-resolution illustration. Report panels and example sprites excluded.'}
 with tempfile.TemporaryDirectory() as td:
  w=Path(td);portrait.save(w/'portrait.png');prep.prepare(w/'portrait.png',actor,foot,avatar);p=HERE/actor
  if native is not None:
   native.save(p/'concept_extract.png',optimize=True);im.save(p/'concept_working.png',optimize=True);raw_crop.save(p/'concept_input_crop.png',optimize=True);notes['inputCropSHA256']=hashlib.sha256((p/'concept_input_crop.png').read_bytes()).hexdigest()
  notes['sourceSHA256']=hashlib.sha256(Path(source).read_bytes()).hexdigest();notes['roleApproval']='catalog role approved; new visual design not user-reviewed';reuse.write(p/'concept_provenance.json',notes)
  report=build_parts(im,conf,actor,w/'parts');reuse.build(actor,conf['donor'],w/'parts/geometry.json',w/'parts');reuse.write(p/'rig_draft/part_review.json',report)
  cat=reuse.read(HERE/'catalog.json');row=next(x for x in cat['actors'] if x['id']==actor);row['notes']='DEV1178 原创美术原型；复用 '+conf['donor']+' 全部16动作，分件补绘与视觉待审核' if actor=='marlow' else 'DEV1178 概念展示图提取低分辨率临时美术；复用 '+conf['donor']+' 全部16动作，独立高清母图及视觉待审核';reuse.write(HERE/'catalog.json',cat)
if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--actor',choices=['marlow','serin'],required=True);p.add_argument('source',type=Path);a=p.parse_args();build(a.actor,a.source)

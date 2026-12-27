#!/usr/bin/env python3
"""Hand-marked cutout prototype from DEV1158 fused painting. Not a Spine Editor export.
Pillow/NumPy/SciPy/OpenCV; hidden pixels are texture approximations, not original art.
"""
from pathlib import Path
import json, math, hashlib
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import distance_transform_edt
import cv2
ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'reference/RH35_DEV1162_LORN_PARTS_DOCS'; PARTS=OUT/'parts'; RIG=OUT/'rigs/lorn'
W,H=516,800; ORIGIN=(258,799); S=150/799
# Pixel coordinates on normalized source. Polygons are deliberately editable art masks.
POLY={
 'shield':[(434,275),(447,280),(464,298),(500,326),(515,372),(515,469),(504,522),(489,577),(470,580),(432,541),(404,497),(383,450),(369,400),(368,352),(393,337),(414,310)],
 'sword':[(93,435),(108,433),(125,449),(157,478),(175,480),(185,469),(199,459),(211,466),(207,481),(195,497),(218,521),(262,561),(312,607),(354,646),(381,684),(359,670),(316,637),(265,598),(219,557),(178,524),(161,526),(146,535),(136,530),(131,519),(141,506),(154,496),(137,477),(113,455),(94,451)],
 'head':[(153,151),(168,120),(177,69),(184,35),(231,0),(313,0),(349,19),(369,44),(381,75),(362,112),(345,153),(338,175),(307,182),(258,172),(215,161)],
 'hand_l':[(116,433),(161,430),(177,452),(174,482),(159,501),(135,502),(119,489),(110,466)],
 'forearm_l':[(114,319),(163,315),(184,343),(172,382),(166,438),(118,447),(106,412),(107,361)],
 'upper_l':[(150,208),(207,211),(249,225),(249,246),(210,272),(189,307),(179,333),(151,345),(106,334),(116,292),(126,260)],
 'boot_l':[(128,714),(170,715),(182,746),(186,786),(181,799),(119,799),(117,776)],
 'shin_l':[(163,573),(224,576),(239,601),(217,650),(190,703),(176,739),(125,739),(135,704),(145,650)],
 'thigh_l':[(205,445),(272,447),(281,490),(254,546),(245,586),(218,611),(164,604),(152,581),(169,538),(190,494)],
 'boot_r':[(350,717),(395,714),(417,743),(451,756),(472,770),(474,786),(349,786),(345,756)],
 'shin_r':[(351,580),(417,570),(435,600),(420,644),(408,690),(403,739),(347,739),(345,696),(339,648)],
 'thigh_r':[(308,444),(369,435),(395,472),(415,522),(433,577),(419,610),(354,612),(329,583),(313,525)],
 'skirt':[(206,355),(344,347),(378,368),(389,460),(395,524),(367,567),(354,598),(302,607),(270,576),(252,516),(208,506),(185,460),(186,402)],
 'torso':[(159,153),(215,145),(280,166),(338,174),(368,182),(395,209),(408,260),(402,309),(387,353),(367,391),(307,410),(240,400),(196,385),(178,333),(174,288),(128,256),(116,221),(125,185)],
 'cape':[(155,152),(196,150),(225,171),(326,183),(364,180),(403,211),(414,281),(437,395),(481,571),(476,623),(448,651),(397,682),(318,702),(277,663),(194,702),(107,725),(54,735),(23,700),(0,646),(0,568),(15,493),(0,439),(69,359),(94,263),(116,202)],
}
# Ownership precedence (front to back). Left hand covers the hilt; shield occludes right arm.
FRONT=['shield','hand_l','sword','head','forearm_l','upper_l','boot_l','shin_l','skirt','thigh_l','boot_r','shin_r','thigh_r','torso','cape']
BONES=[('root',None,ORIGIN),('pelvis','root',(274,365)),('torso','pelvis',(275,245)),('head','torso',(280,152)),('cape','torso',(161,191)),('upper_l','torso',(177,251)),('forearm_l','upper_l',(143,340)),('hand_l','forearm_l',(140,445)),('sword','hand_l',(142,466)),('upper_r','torso',(371,262)),('forearm_r','upper_r',(391,326)),('hand_r','forearm_r',(407,365)),('shield','hand_r',(423,399)),('thigh_l','pelvis',(233,475)),('shin_l','thigh_l',(195,602)),('boot_l','shin_l',(152,735)),('thigh_r','pelvis',(345,475)),('shin_r','thigh_r',(385,602)),('boot_r','shin_r',(379,735))]
ORDER=['cape','upper_r','forearm_r','hand_r']+list(reversed(FRONT[:-1]))
DUR={'idle':1.2,'move':.20,'attack':.24,'attack_heavy':.32,'cast':.24,'hit':.16,'hit_heavy':.22,'displaced':.20,'guard':.32,'reaction':.32,'heal':.48,'status':.32,'death':.55,'spawn':.45,'withdraw':.45,'interact':.32}
# Only presentation, no gameplay event timelines. Motion timing compatible with previous adapter.
POSE={'idle':{'torso':1,'head':-1,'cape':3},'attack':{'torso':-6,'upper_l':23,'forearm_l':20,'sword':-20,'cape':8},'attack_heavy':{'torso':-8,'upper_l':42,'forearm_l':22,'sword':-26,'cape':12,'thigh_l':-7,'shin_l':10},'cast':{'upper_l':-8,'forearm_l':18,'sword':12,'head':-2},'hit':{'torso':8,'head':4,'cape':-6},'hit_heavy':{'torso':12,'head':5,'cape':-10,'upper_l':8},'displaced':{'torso':9,'thigh_l':9,'shin_l':-8},'guard':{'torso':-5,'upper_r':22,'forearm_r':18,'shield':-23,'head':-3},'reaction':{'upper_l':-18,'forearm_l':32,'sword':40,'torso':-5},'heal':{'torso':2,'upper_l':-5,'forearm_l':12,'head':-2},'status':{'torso':2,'head':-2},'death':{'root':-72,'torso':10,'thigh_l':12,'shin_l':-16,'upper_l':-12,'sword':-18},'spawn':{'cape':8,'torso':-4},'withdraw':{'cape':-8,'torso':4},'interact':{'upper_l':-14,'forearm_l':20,'sword':10}}
def dump(p,o):p.write_text(json.dumps(o,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def mask(points):
 im=Image.new('L',(W,H));ImageDraw.Draw(im).polygon(points,fill=255);return np.array(im)>0

def extract():
 src=Image.open(ROOT/'reference/RH35_DEV1158_ART_DOCS/Lorn_proportion_study.png').convert('RGBA').resize((W,H),Image.Resampling.LANCZOS)
 a=np.array(src);visible=a[:,:,3]>0;owned=np.zeros((H,W),bool);parts={};meta={};polys={n:mask(v) for n,v in POLY.items()}
 # Remove blade-edge contamination from underlayers, not from the independent sword.
 blade=polys['sword'].copy();blade[:496]=False
 blade=cv2.dilate(blade.astype('uint8'),np.ones((11,11),np.uint8)).astype(bool)
 clean=cv2.inpaint(a[:,:,:3],blade.astype('uint8')*255,5,cv2.INPAINT_TELEA)
 # Assign source pixels once. The residual is attached to cloak, so no visible source pixel is dropped.
 for n in FRONT:
  m=polys[n]&visible&~owned
  if n=='cape':m=visible&~owned
  owned|=m
  assert m.any(),n
  # Expand only beneath occluding pieces / at joint seams. Never invent outer silhouette here.
  # Preserve the original front pixels and use nearest visible color in covered strips.
  desired=m.copy()
  if n=='cape':
   # Back cloth under the torso and legs; do not include the head, shield outer rim or boots.
   desired |= polys['cape'] & visible & (np.indices((H,W))[0] < 710)
  if n not in ('shield','sword','head','cape','hand_l'):
   expanded=cv2.dilate(m.astype('uint8'),np.ones((19,19),np.uint8)).astype(bool)
   desired |= expanded&visible&~m & (polys[n]|cv2.dilate(polys[n].astype('uint8'),np.ones((7,7),np.uint8)).astype(bool))
  # fill sword crossing along legs, and covered torso/arm strips; limit to 34px from known region
  if n in ('thigh_l','thigh_r','shin_l','shin_r','skirt','torso','forearm_l','upper_l'):
   dist,indices=distance_transform_edt(~m,return_indices=True)
   desired |= polys[n]&visible&~m&(dist<34)&(polys['sword']|polys['shield']|polys['hand_l'])
  else:dist,indices=distance_transform_edt(~m,return_indices=True)
  # nearest-color fill, with local Telea smoothing in hidden portion only; source pixels remain untouched
  rgba=np.zeros_like(a);rgba[m]=a[m];fill=desired&~m
  if n not in ('sword','shield','hand_l','head'):
   rgba[m&blade,:3]=clean[m&blade]
  if fill.any():
   rgba[fill,:3]=clean[indices[0][fill],indices[1][fill],:3];rgba[fill,3]=255
   if n=='cape':
    yy,xx=np.indices((H,W));patch=a[470:515,48:82,:3];cloth=patch[(yy%45),(xx%34)].astype(float);shade=(.75+.13*np.sin(xx/16)+.06*np.cos(yy/37))[:,:,None];rgba[fill,:3]=np.clip(cloth*shade,0,255).astype('uint8')[fill]
   sm=cv2.GaussianBlur(rgba[:,:,:3],(5,5),0);rgba[fill,:3]=sm[fill]
  parts[n]=rgba;meta[n]={'source_pixels':int(m.sum()),'approx_hidden_pixels':int(fill.sum()),'blade_edge_retouch_pixels':int((m&blade).sum()) if n not in ('sword','shield','hand_l','head') else 0,'method':'polygon / nearest texture seam fill + blade inpaint' if n!='cape' else 'cloth patch approximation + visible residual'}
 assert np.array_equal(owned,visible)
 # Approximate the completely hidden shield arm using mirrored armor pieces; visible quality needs repaint.
 for old,new,target,scale in [('upper_l','upper_r',(375,295),.78),('forearm_l','forearm_r',(395,348),.72),('hand_l','hand_r',(407,368),.65)]:
  im=Image.fromarray(parts[old]);im=im.crop(im.getbbox()).transpose(Image.Transpose.FLIP_LEFT_RIGHT);im=im.resize((max(1,round(im.width*scale)),max(1,round(im.height*scale))),Image.Resampling.LANCZOS)
  canvas=Image.new('RGBA',(W,H));canvas.paste(im,(round(target[0]-im.width/2),round(target[1]-im.height/2)));parts[new]=np.array(canvas);meta[new]={'source_pixels':0,'approx_hidden_pixels':int((parts[new][:,:,3]>0).sum()),'blade_edge_retouch_pixels':0,'method':'mirrored armor prototype; not painted hidden anatomy'}
 # Fill the hidden hilt across the glove using a narrow leather shaft. The glove is above it.
 sword=Image.fromarray(parts['sword']);grip=Image.new('RGBA',(W,H));g=ImageDraw.Draw(grip);g.line([(107,445),(172,492)],fill=(47,34,26,255),width=13);g.line([(108,442),(171,489)],fill=(107,76,53,255),width=5);grip.alpha_composite(sword);parts['sword']=np.array(grip);meta['sword']['approx_hidden_pixels']=int(((np.array(grip)[:,:,3]>0)&(sword.getchannel('A').getextrema()[1]>0)&(np.array(sword)[:,:,3]==0)).sum())
 return src,parts,meta

def animation_data():
 out={}
 for name,d in DUR.items():
  tracks={}
  if name=='move':
   for b,angles in {'thigh_l':[-12,0,12,0,-12],'shin_l':[13,4,-10,4,13],'boot_l':[-1,-4,2,-4,-1],'thigh_r':[12,0,-12,0,12],'shin_r':[-10,4,13,4,-10],'boot_r':[2,-4,-1,-4,2],'upper_l':[7,0,-7,0,7],'upper_r':[-5,0,5,0,-5],'cape':[5,-3,5,-3,5]}.items():
    tracks[b]={'rotate':[{'time':round(d*i/4,5),'angle':v} for i,v in enumerate(angles)]}
   tracks['pelvis']={'translate':[{'time':round(d*i/4,5),'x':0,'y':v} for i,v in enumerate([0,1.8,0,1.8,0])]}
  else:
   for bone,angle in POSE[name].items():
    if name=='death': frames=[{'time':0,'angle':0},{'time':round(d*.8,5),'angle':angle},{'time':d,'angle':angle}]
    elif name in ('attack','attack_heavy','reaction'):
     frames=[{'time':0,'angle':0},{'time':round(d*.25,5),'angle':{'upper_l':-16,'forearm_l':35,'sword':45}.get(bone,round(-angle*.35,3))},{'time':round(d*.6,5),'angle':angle},{'time':d,'angle':0}]
    else:frames=[{'time':0,'angle':0},{'time':round(d*.5,5),'angle':angle},{'time':d,'angle':0}]
    tracks[bone]={'rotate':frames}
   if name in ('spawn','withdraw'):
    tracks['root']={'scale':[{'time':0,'x':.95 if name=='spawn' else 1,'y':.95 if name=='spawn' else 1},{'time':d,'x':1 if name=='spawn' else .95,'y':1 if name=='spawn' else .95}]}
  out[name]={'bones':tracks}
 return out

def sample(fr,t,k,default):
 if not fr:return default
 if t<=fr[0]['time']:return fr[0].get(k,default)
 for a,b in zip(fr,fr[1:]):
  if t<=b['time']:
   q=(t-a['time'])/(b['time']-a['time']);return a.get(k,default)*(1-q)+b.get(k,default)*q
 return fr[-1].get(k,default)

def transforms(data,name,t):
 result={};tr=data['animations'].get(name,{}).get('bones',{})
 for b in data['bones']:
  tracks=tr.get(b['name'],{});r=math.radians(sample(tracks.get('rotate'),t,'angle',0));sx=sample(tracks.get('scale'),t,'x',1);sy=sample(tracks.get('scale'),t,'y',1)
  x=b.get('x',0)+sample(tracks.get('translate'),t,'x',0);y=b.get('y',0)+sample(tracks.get('translate'),t,'y',0)
  m=np.array([[math.cos(r)*sx,-math.sin(r)*sy,x],[math.sin(r)*sx,math.cos(r)*sy,y],[0,0,1]])
  result[b['name']]=result[b['parent']]@m if 'parent' in b else m
 return result

def render(data,parts,records,name,t,scale=2):
 # Independent affine region renderer: uses exported JSON slots, attachment offsets and atlas regions.
 # Y-up rig -> pixel coordinates. Canvas deliberately large for death/sword swings.
 sz=(int(300*scale),int(260*scale));out=Image.new('RGBA',sz);world_to_px=np.array([[scale,0,150*scale],[0,-scale,200*scale],[0,0,1]])
 mats=transforms(data,name,t);skins=data['skins'][0]['attachments']
 for slot in data['slots']:
  n=slot['name'];a=skins[n][n];im=parts[n];w,h=im.size
  m=world_to_px@mats[slot['bone']]@np.array([[a['width']/w,0,a['x']-a['width']/2],[0,-a['height']/h,a['y']+a['height']/2],[0,0,1]])
  inv=np.linalg.inv(m);layer=im.transform(sz,Image.Transform.AFFINE,tuple(inv[:2].ravel()),Image.Resampling.BICUBIC);out.alpha_composite(layer)
 return out

def main():
 PARTS.mkdir(parents=True,exist_ok=True);RIG.mkdir(parents=True,exist_ok=True)
 src,full,meta=extract();pts={n:p for n,_,p in BONES};bones=[]
 for n,parent,p in BONES:
  b={'name':n}
  if parent:b.update(parent=parent,x=round((p[0]-pts[parent][0])*S,7),y=round((pts[parent][1]-p[1])*S,7))
  bones.append(b)
 atlas=Image.new('RGBA',(2048,1024));x=y=2;row=0;regions=[];records={};parts={};slots=[];skins={};locations={}
 for n in ORDER:
  im=Image.fromarray(full[n]);parts[n]=im.crop(im.getbbox())
 for n in sorted(ORDER,key=lambda n:parts[n].height,reverse=True):
  im=parts[n];w,h=im.size
  if x+w+2>2048:x=2;y+=row+4;row=0
  if y+h+2>1024:raise ValueError('atlas overflow')
  locations[n]=(x,y);atlas.paste(im,(x,y));x+=w+4;row=max(row,h)
 for n in ORDER:
  im=Image.fromarray(full[n]);box=im.getbbox();im=im.crop(box);parts[n]=im;im.save(PARTS/(n+'.png'));w,h=im.size
  x,y=locations[n]
  regions.append(f'{n}\n  rotate: false\n  xy: {x}, {y}\n  size: {w}, {h}\n  orig: {w}, {h}\n  offset: 0, 0\n  index: -1\n')
  bone='pelvis' if n=='skirt' else n;p=pts[bone];cx=(box[0]+box[2])/2;cy=(box[1]+box[3])/2
  slots.append({'name':n,'bone':bone,'attachment':n});skins[n]={n:{'type':'region','path':n,'x':round((cx-p[0])*S,7),'y':round((p[1]-cy)*S,7),'width':round(w*S,7),'height':round(h*S,7)}}
  records[n]={'bbox':list(box),'bone':bone,'pivot_px':list(p),'atlas_xy':[x,y],'size':[w,h],**meta[n]}
 atlas.save(RIG/'lorn.png');(RIG/'lorn.atlas').write_text('lorn.png\nsize: 2048,1024\nformat: RGBA8888\nfilter: Linear,Linear\nrepeat: none\n'+''.join(regions))
 data={'skeleton':{'spine':'3.8.24','x':-W/2*S,'y':0,'width':W*S,'height':H*S},'bones':bones,'slots':slots,'skins':[{'name':'default','attachments':skins}],'animations':animation_data()};
 # Clamp death root translation upward based on transformed alpha bounds at keyframes.
 death=data['animations']['death']['bones'];floor_frames=[]
 for t in [0,.11,.22,.33,.44,.55]:
  mats=transforms(data,'death',t);ys=[]
  for slot in data['slots']:
   n=slot['name'];at=skins[n][n];yy,xx=np.where(np.array(parts[n])[:,:,3]>127);xx=xx[::8];yy=yy[::8];w,h=parts[n].size;loc=np.vstack((at['x']-at['width']/2+xx*at['width']/w,at['y']+at['height']/2-yy*at['height']/h,np.ones(len(xx))));ys.extend((mats[slot['bone']]@loc)[1])
  floor_frames.append({'time':t,'x':0,'y':round(max(0,-min(ys)),4)})
 death['root']['translate']=floor_frames
 dump(RIG/'lorn.json',data)
 dump(OUT/'part_manifest.json',{'source':'reference/RH35_DEV1158_ART_DOCS/Lorn_proportion_study.png','canvas':[W,H],'origin':ORIGIN,'world_scale':S,'draw_order':ORDER,'polygons':POLY,'parts':records})
 profile=json.loads((ROOT/'assets/resources/story/character_presentations.json').read_text());next(c for c in profile['characters'] if c['id']=='lorn')['slots']['battle']={'kind':'spine','model':'ravenholdt/battle-spine-dev1162/lorn/lorn.json','defaultMotion':'idle','motions':{m:m for m in DUR}};dump(OUT/'candidate_registry.json',profile)
 # Preview assembled poses plus extracted pieces. No native runtime claims.
 labels=[('setup',0),('idle',.6),('move',0),('move',.1),('attack_heavy',.08),('attack_heavy',.192),('guard',.16),('death',.55)]
 sheet=Image.new('RGB',(4*300,2*285),'#292b31');d=ImageDraw.Draw(sheet);font=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',15)
 for i,(name,t) in enumerate(labels):
  im=render(data,parts,records,name,t,1);xx=i%4*300;yy=i//4*285;sheet.paste(im,(xx,yy+20),im);d.text((xx+12,yy+5),f'{name} · {t:.2f}s',font=font,fill='#e8d5b4');d.line((xx+28,yy+220,xx+272,yy+220),fill='#776b52')
 sheet.save(OUT/'motion_preview.png')
 grid=Image.new('RGB',(6*180,3*220),'#292b31');d=ImageDraw.Draw(grid)
 for i,n in enumerate(ORDER):
  im=parts[n].copy();im.thumbnail((158,184));xx=i%6*180;yy=i//6*220;grid.paste(im,(xx+(180-im.width)//2,yy+10),im);d.text((xx+8,yy+194),n,font=font,fill='#e8d5b4')
 grid.save(OUT/'parts_preview.png')
 dump(OUT/'rig_metrics.json',[{'hero':'lorn','bones':len(bones),'parts':len(slots),'animations':len(DUR),'atlas_size':[2048,1024],'files':{p.name:sha(p) for p in sorted(RIG.iterdir())},'source_pixels':sum(v['source_pixels'] for v in records.values()),'approx_hidden_pixels':sum(v['approx_hidden_pixels'] for v in records.values())}])
 print('LORN_PARTS_CANDIDATE',len(bones),'bones',len(slots),'parts',len(DUR),'animations')
if __name__=='__main__':main()

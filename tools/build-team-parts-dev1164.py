#!/usr/bin/env python3
"""Lightweight cutout candidates from DEV1159 paintings; no native Spine export.
Coordinates are on 500x780 review canvases. Covered seams are approximated, not painted.
"""
from pathlib import Path
import importlib.util, json, hashlib, math
import numpy as np
from PIL import Image,ImageDraw,ImageFont
from scipy.ndimage import distance_transform_edt,binary_dilation
ROOT=Path(__file__).resolve().parents[1]; OUT=ROOT/'reference/RH35_DEV1164_TEAM_PARTS_DOCS'
spec=importlib.util.spec_from_file_location('lorn',ROOT/'tools/build-lorn-parts-dev1162.py'); base=importlib.util.module_from_spec(spec);spec.loader.exec_module(base)
W,H=500,780
# Ownership precedence: front hand, weapon, other front arm, head, feet, clothing; residual cloak.
CONFIG={
'elia': dict(size=(490,756), x=5, origin=(260,754),
 polys={
 'hand_r':[(390,194),(418,201),(422,230),(412,244),(391,235),(387,217)],
 'weapon':[(350,66),(380,42),(403,35),(428,0),(440,12),(438,35),(468,47),(489,72),(481,98),(458,119),(435,145),(418,178),(414,210),(403,330),(396,450),(386,590),(369,735),(353,751),(344,738),(349,700),(367,565),(380,431),(389,318),(395,245),(394,184),(397,152),(380,125),(373,102),(352,86)],
 'hand_l':[(190,386),(223,392),(230,420),(218,450),(194,446),(186,415)],
 'forearm_l':[(168,274),(209,277),(232,315),(248,375),(231,397),(193,390),(155,390),(159,340)],
 'upper_l':[(215,160),(260,177),(278,216),(258,258),(222,298),(194,282),(190,240)],
 'forearm_r':[(345,242),(385,239),(402,252),(396,286),(376,301),(351,286),(342,265)],
 'head':[(182,22),(224,0),(285,0),(322,36),(325,81),(321,119),(348,157),(349,180),(310,185),(264,169),(213,179),(168,160),(143,164),(159,115)],
 'boot_l':[(200,651),(242,642),(267,691),(274,730),(268,754),(207,754),(188,735),(191,696)],
 'boot_r':[(253,646),(289,643),(308,698),(325,729),(314,742),(261,740),(251,700)],
 'robe':[(220,268),(277,258),(338,266),(368,316),(365,410),(382,502),(400,615),(369,682),(304,672),(251,653),(215,696),(162,730),(124,691),(150,586),(171,475),(191,390)],
 'torso':[(192,144),(263,141),(319,161),(353,185),(368,229),(351,274),(334,319),(276,329),(219,309),(196,274),(173,223)]},
 pivots={'pelvis':(282,305),'torso':(282,231),'head':(275,140),'cape':(193,162),'robe':(280,310),'upper_l':(239,195),'forearm_l':(205,283),'hand_l':(207,394),'forearm_r':(355,273),'hand_r':(403,223),'weapon':(403,223),'boot_l':(228,665),'boot_r':(276,668)}),
'kai':dict(size=(490,718), x=5, origin=(235,718),
 polys={
 'hand_r':[(379,324),(407,321),(422,335),(419,353),(399,367),(381,354)],
 'weapon':[(454,116),(477,107),(495,109),(492,122),(476,130),(459,153),(451,184),(454,223),(462,247),(462,273),(448,304),(437,321),(426,333),(417,359),(404,385),(379,413),(359,430),(349,416),(361,392),(379,369),(394,341),(410,311),(431,285),(447,252),(445,220),(438,189),(438,160),(448,137)],
 'hand_l':[(137,357),(176,358),(189,379),(188,409),(158,422),(139,410),(128,389)],
 'forearm_l':[(112,267),(160,261),(177,283),(172,326),(179,366),(135,378),(114,348)],
 'upper_l':[(128,150),(177,144),(216,160),(219,195),(197,237),(165,273),(114,272),(108,230)],
 'forearm_r':[(322,267),(350,273),(374,302),(393,321),(393,350),(371,354),(340,331),(316,310)],
 'upper_r':[(287,179),(322,187),(343,222),(352,272),(325,298),(309,273),(287,241)],
 'head':[(188,11),(239,0),(285,17),(307,49),(304,84),(290,123),(255,144),(210,128),(188,101),(181,53)],
 'boot_l':[(109,643),(150,639),(167,669),(173,713),(105,718),(95,702),(100,674)],
 'shin_l':[(126,544),(176,552),(174,590),(155,640),(155,669),(104,670),(101,630),(114,586)],
 'thigh_l':[(158,385),(207,390),(225,446),(205,491),(177,542),(155,565),(114,551),(111,519),(136,465)],
 'boot_r':[(264,642),(304,640),(328,662),(374,680),(393,695),(395,705),(274,705),(264,687)],
 'shin_r':[(251,541),(327,537),(334,571),(318,613),(308,660),(271,668),(262,638),(252,595)],
 'thigh_r':[(241,383),(302,389),(338,447),(347,503),(331,555),(274,563),(251,536),(235,475)],
 'skirt':[(173,283),(293,281),(327,312),(351,416),(350,450),(307,441),(270,457),(230,462),(201,445),(157,455),(134,423),(150,350)],
 'torso':[(117,129),(192,113),(271,134),(311,156),(328,202),(332,244),(321,288),(305,333),(229,347),(165,329),(125,291),(102,232)]},
 pivots={'pelvis':(235,306),'torso':(230,204),'head':(246,124),'cape':(138,150),'skirt':(235,316),'upper_l':(165,185),'forearm_l':(143,274),'hand_l':(155,370),'upper_r':(307,209),'forearm_r':(332,285),'hand_r':(399,343),'weapon':(399,343),'thigh_l':(191,418),'shin_l':(145,548),'boot_l':(131,659),'thigh_r':(279,420),'shin_r':(289,550),'boot_r':(290,660)}),
'veil':dict(size=(430,780), x=35, origin=(252,780),
 polys={
 'hand_r':[(366,232),(389,234),(408,246),(411,263),(402,282),(379,287),(368,271)],
 'hand_l':[(283,256),(315,257),(353,252),(370,267),(361,284),(321,296),(289,287)],
 'weapon':[(306,200),(352,177),(380,184),(403,191),(434,172),(462,169),(466,184),(439,211),(412,237),(396,266),(365,274),(327,271),(295,260)],
 'forearm_l':[(219,245),(254,244),(284,252),(299,284),(276,306),(244,312),(219,290)],
 'upper_l':[(182,180),(225,179),(256,205),(258,248),(227,278),(192,271),(168,234)],
 'forearm_r':[(372,274),(405,268),(417,284),(405,326),(385,353),(366,344),(362,307)],
 'head':[(146,44),(176,12),(220,0),(277,0),(318,28),(330,66),(320,106),(300,132),(305,154),(275,174),(233,157),(191,151),(150,178),(115,171),(117,124)],
 'boot_l':[(177,664),(215,663),(231,711),(236,759),(231,779),(181,779),(169,756),(171,711)],
 'boot_r':[(283,666),(318,665),(339,710),(361,737),(391,755),(390,767),(287,767),(275,738)],
 'robe':[(232,322),(306,315),(348,351),(374,426),(396,525),(418,624),(407,682),(352,693),(307,684),(269,673),(230,687),(178,716),(130,728),(108,695),(145,587),(179,489),(195,411)],
 'torso':[(162,143),(220,131),(277,148),(310,167),(341,218),(339,267),(359,314),(333,361),(280,365),(221,350),(186,327),(149,286),(139,221)]},
 pivots={'pelvis':(278,348),'torso':(261,226),'head':(263,145),'cape':(172,167),'robe':(280,350),'upper_l':(211,203),'forearm_l':(238,276),'hand_l':(303,275),'forearm_r':(382,329),'hand_r':(388,264),'weapon':(325,276),'boot_l':(203,691),'boot_r':(304,689)})}
DUR=base.DUR
# Use known semantic durations; small gestures keep approximate seam areas mostly covered.
def animations(hero,bones):
 def keep(d):return {k:v for k,v in d.items() if k in bones}
 gesture={
 'elia':{'torso':-3,'forearm_r':12,'hand_r':-4,'weapon':-10,'head':-3,'cape':5,'upper_l':-7,'forearm_l':12},
 'kai':{'torso':-5,'upper_r':12,'forearm_r':-14,'weapon':12,'upper_l':20,'forearm_l':-25,'head':-2,'cape':5},
 'veil':{'torso':-3,'upper_l':8,'forearm_l':-8,'weapon':6,'hand_r':-7,'forearm_r':5,'head':-3,'cape':4}}[hero]
 out={}
 for name,d in DUR.items():
  tracks={}
  if name=='move':
   move={'thigh_l':[-9,0,9,0,-9],'shin_l':[10,3,-7,3,10],'boot_l':[-1,-3,1,-3,-1],'thigh_r':[9,0,-9,0,9],'shin_r':[-7,3,10,3,-7],'boot_r':[1,-3,-1,-3,1],'cape':[3,-2,3,-2,3],'robe':[2,-2,2,-2,2],'upper_l':[3,0,-3,0,3]}
   if hero!='kai':move.update(boot_l=[-5,0,5,0,-5],boot_r=[5,0,-5,0,5])
   for b,angles in move.items():
    if b in bones:tracks[b]={'rotate':[{'time':round(d*i/4,6),'angle':v} for i,v in enumerate(angles)]}
  else:
   pose={'idle':{'torso':1,'head':-1,'cape':2},'attack':gesture,'attack_heavy':{k:round(v*1.35,2) for k,v in gesture.items()},'cast':gesture,'heal':gesture if hero!='kai' else {'torso':2,'head':-2},'reaction':gesture,'hit':{'torso':6,'head':3,'cape':-4},'hit_heavy':{'torso':10,'head':4,'cape':-7},'displaced':{'torso':7,'cape':-4,'robe':-3},'guard':{'torso':-4,'forearm_l':10,'head':-2},'status':{'torso':2,'head':-2},'death':{'root':-68,'torso':6,'cape':-4},'spawn':{'torso':-3,'cape':4},'withdraw':{'torso':3,'cape':-4},'interact':{'upper_l':-7,'forearm_l':12,'head':-2}}[name]
   for b,v in keep(pose).items():
    frames=[{'time':0,'angle':0},{'time':round(d*.5,6),'angle':v},{'time':d,'angle':0}] if name!='death' else [{'time':0,'angle':0},{'time':round(d*.8,6),'angle':v},{'time':d,'angle':v}]
    if name in ('attack','attack_heavy','reaction'):frames=[{'time':0,'angle':0},{'time':round(d*.25,6),'angle':round(-v*.35,3)},{'time':round(d*.60,6),'angle':v},{'time':d,'angle':0}]
    tracks[b]={'rotate':frames}
   if name in ('spawn','withdraw'):tracks['root']={'scale':[{'time':0,'x':.95 if name=='spawn' else 1,'y':.95 if name=='spawn' else 1},{'time':d,'x':1 if name=='spawn' else .95,'y':1 if name=='spawn' else .95}]}
  out[name]={'bones':tracks}
 return out

def build(hero,c):
 dest=OUT/'rigs'/hero;dest.mkdir(parents=True,exist_ok=True);partdir=OUT/'parts'/hero;partdir.mkdir(parents=True,exist_ok=True)
 src=Image.open(ROOT/f'reference/RH35_DEV1159_ART_TEAM_DOCS/{hero}_proportion.png').convert('RGBA').resize(c['size'],Image.Resampling.LANCZOS);canvas=Image.new('RGBA',(W,H));canvas.paste(src,(c['x'],0));a=np.asarray(canvas);visible=a[:,:,3]>0;used=np.zeros((H,W),bool);parts={};records={};piv=c['pivots'];S=150/c['size'][1]; origin=c['origin'];piv={'root':origin,**piv}
 # Assign each original visible pixel once; extend small seams only under other opaque parts.
 order=list(c['polys'])+['cape']; source_count=0
 for n in order:
  poly=Image.new('L',(W,H));
  if n!='cape':ImageDraw.Draw(poly).polygon(c['polys'][n],fill=255)
  m=visible&~used if n=='cape' else (np.asarray(poly)>0)&visible&~used
  if not m.any():raise ValueError((hero,n))
  prior=used.copy();used|=m; source_count+=int(m.sum());rgba=np.zeros_like(a);rgba[m]=a[m]
  extra=np.zeros_like(m)
  if n not in ('weapon','head','hand_l','hand_r','cape'):
   extra=binary_dilation(m,iterations=6)&prior&(a[:,:,3]>240)
   if extra.any():
    _,idx=distance_transform_edt(~m,return_indices=True);rgba[extra,:3]=a[idx[0][extra],idx[1][extra],:3];rgba[extra,3]=255
  im=Image.fromarray(rgba);box=im.getbbox();im=im.crop(box);im.save(partdir/(n+'.png'));parts[n]=im.resize(((im.width+1)//2,(im.height+1)//2),Image.Resampling.LANCZOS)
  records[n]={'bbox':list(box),'source_size':list(im.size),'source_pixels':int(m.sum()),'approx_hidden_pixels':int(extra.sum())}
 assert np.array_equal(used,visible)
 # All slots use their named bone except clothing attached to pelvis. Arms with invisible upper segments attach to torso.
 parents={'root':None,'pelvis':'root','torso':'pelvis','head':'torso','cape':'torso','robe':'pelvis','skirt':'pelvis','upper_l':'torso','forearm_l':'upper_l','hand_l':'forearm_l','upper_r':'torso','forearm_r':'upper_r' if 'upper_r' in piv else 'torso','hand_r':'forearm_r','weapon':'hand_l' if hero=='veil' else 'hand_r','thigh_l':'pelvis','shin_l':'thigh_l','boot_l':'shin_l' if 'shin_l' in piv else 'pelvis','thigh_r':'pelvis','shin_r':'thigh_r','boot_r':'shin_r' if 'shin_r' in piv else 'pelvis'}
 bones=[]
 for n,parent in parents.items():
  if n not in piv:continue
  b={'name':n};p=piv[n]
  if parent:b.update(parent=parent,x=round((p[0]-piv[parent][0])*S,7),y=round((piv[parent][1]-p[1])*S,7))
  bones.append(b)
 atlas=Image.new('RGBA',(1024,512));x=y=2;row=0;regions={}
 for n in sorted(parts,key=lambda n:parts[n].height,reverse=True):
  im=parts[n];w,h=im.size
  if x+w+2>1024:x=2;y+=row+4;row=0
  if y+h+2>512:raise ValueError((hero,'atlas overflow'))
  atlas.paste(Image.fromarray(np.pad(np.asarray(im),((2,2),(2,2),(0,0)),mode='edge')),(x-2,y-2));regions[n]=(x,y,w,h);x+=w+4;row=max(row,h)
 slots=[];skins={};lines=[]
 for n in reversed(order):
  b=n;p=piv[b];box=records[n]['bbox'];sw,sh=records[n]['source_size'];x,y,w,h=regions[n];records[n].update(bone=b,atlas_xy=[x,y],size=[w,h],pivot_px=list(p))
  slots.append({'name':n,'bone':b,'attachment':n});skins[n]={n:{'type':'region','path':n,'x':round(((box[0]+box[2])/2-p[0])*S,7),'y':round((p[1]-(box[1]+box[3])/2)*S,7),'width':round(sw*S,7),'height':round(sh*S,7)}}
  lines.append(f'{n}\n  rotate: false\n  xy: {x}, {y}\n  size: {w}, {h}\n  orig: {w}, {h}\n  offset: 0, 0\n  index: -1\n')
 rig={'skeleton':{'spine':'3.8.24','x':-origin[0]*S,'y':0,'width':W*S,'height':c['size'][1]*S},'bones':bones,'slots':slots,'skins':[{'name':'default','attachments':skins}],'animations':animations(hero,piv)}
 # Pin lowest visible boot at sampled move points, same bounded strategy as DEV1163.
 def lower(motion,t,which):
  matrices=base.transforms(rig,motion,t);ys=[]
  for n in which:
   im=parts[n];at=skins[n][n];yy,xx=np.where(np.asarray(im)[:,:,3]>127);loc=np.vstack((at['x']-at['width']/2+(xx+.5)*at['width']/im.width,at['y']+at['height']/2-(yy+.5)*at['height']/im.height,np.ones(len(xx))));ys.append(float((matrices[n]@loc)[1].min()))
  return min(ys)
 boots=['boot_l','boot_r'];plane=lower('setup',0,boots);d=DUR['move'];rig['animations']['move']['bones']['pelvis']={'translate':[{'time':round(float(t),6),'x':0,'y':round(plane-lower('move',float(t),boots),6)} for t in np.linspace(0,d,21)]}
 error=max(abs(lower('move',float(t),boots)-plane) for t in np.linspace(0,d,101))
 rig['animations']['death']['bones']['root']['translate']=[{'time':round(float(t),6),'x':0,'y':round(max(0,plane-lower('death',float(t),parts)),5)} for t in np.linspace(0,DUR['death'],11)]
 atlas.save(dest/(hero+'.png'));(dest/(hero+'.atlas')).write_text(f'{hero}.png\nsize: 1024,512\nformat: RGBA8888\nfilter: Linear,Linear\nrepeat: none\n'+''.join(lines));base.dump(dest/(hero+'.json'),rig)
 base.dump(partdir/'manifest.json',{'source':f'reference/RH35_DEV1159_ART_TEAM_DOCS/{hero}_proportion.png','source_pixels':source_count,'origin':origin,'scale':S,'parts':records,'polygons':c['polys']})
 return rig,parts,{'hero':hero,'parts':len(parts),'bones':len(bones),'animations':len(DUR),'atlas_size':[1024,512],'source_pixels':source_count,'approx_hidden_pixels':sum(v['approx_hidden_pixels'] for v in records.values()),'max_sampled_foot_error':error,'files':{p.name:base.sha(p) for p in sorted(dest.iterdir())}}

def main():
 OUT.mkdir(exist_ok=True);profile=json.loads((ROOT/'assets/resources/story/character_presentations.json').read_text());metrics=[];sheet=Image.new('RGB',(1100,720),'#292b31');draw=ImageDraw.Draw(sheet);font=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',15)
 for row,(hero,c) in enumerate(CONFIG.items()):
  rig,parts,metric=build(hero,c);metrics.append(metric);next(p for p in profile['characters'] if p['id']==hero)['slots']['battle']={'kind':'spine','model':f'ravenholdt/battle-spine-dev1164/{hero}/{hero}.json','defaultMotion':'idle','motions':{n:n for n in DUR}}
  for i,(n,t) in enumerate([('setup',0),('move',.1),('attack_heavy',.192),('cast',.12),('hit',.08)]):
   im=base.render(rig,parts,{},n,t,1).crop((40,0,260,230));x=i*220;y=row*240;sheet.paste(im,(x,y+5),im);draw.text((x+8,y+3),f'{hero} / {n}',font=font,fill='#e8d5b4');draw.line((x+18,y+205,x+202,y+205),fill='#776b52')
 base.dump(OUT/'rig_metrics.json',metrics);base.dump(OUT/'candidate_registry.json',profile);sheet.save(OUT/'motion_preview.png');print(json.dumps(metrics,ensure_ascii=False))
if __name__=='__main__':main()

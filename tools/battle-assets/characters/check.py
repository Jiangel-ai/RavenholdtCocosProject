#!/usr/bin/env python3
"""Check the production catalog, static art, canonical draft rig and sampled joints."""
import argparse,hashlib,importlib.util,json,math,re
from pathlib import Path
import numpy as np
from PIL import Image
HERE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('compiler',HERE.parent/'compile.py');c=importlib.util.module_from_spec(spec);spec.loader.exec_module(c)
SIZE={'avatar.png':(512,512),'battle_master.png':(1024,1024),'battle_static.png':(256,256),'portrait.png':(1024,1536),'portrait_source.png':(1024,1536)}
PAIRS=[('thigh_l','shin_l'),('shin_l','boot_l'),('thigh_r','shin_r'),('shin_r','boot_r'),('upper_l','forearm_l'),('forearm_l','hand_l'),('upper_r','forearm_r'),('forearm_r','hand_r'),('sword','hand_l'),('torso','head'),('torso','upper_l'),('torso','upper_r'),('pelvis','thigh_l'),('pelvis','thigh_r')]
HECTOR_PAIRS=[p for p in PAIRS if p!=('sword','hand_l')]+[('staff','hand_r'),('torso','pack'),('pelvis','coat_l'),('pelvis','coat_r')]
MARENA_PAIRS=PAIRS+[('pelvis','coat_back'),('pelvis','coat_l'),('pelvis','coat_r')]
JOINT_PAIRS={'eli':PAIRS,'hector':HECTOR_PAIRS,'marena':MARENA_PAIRS}
def read(p):return json.loads(p.read_text(encoding='utf8'))
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def alpha_mask(im,s,f):
 # Rasterize only the transformed bounding rectangle, preserving the original
 # 600x500 canvas coordinates and threshold. Avoid allocating a full canvas
 # for every slot in every frame as the catalog grows.
 x,y,a,sx,sy=f;co,si=math.cos(math.radians(a)),math.sin(math.radians(a));iw,ih=im.size
 mat=np.array([[2,0,300],[0,-2,400],[0,0,1]])@np.array([[co*sx,-si*sy,x],[si*sx,co*sy,y],[0,0,1]])@np.array([[s['width']/iw,0,-s['width']/2],[0,-s['height']/ih,s['height']/2],[0,0,1]])
 corners=mat@np.array([[0,iw,0,iw],[0,0,ih,ih],[1,1,1,1]])
 x0=max(0,math.floor(corners[0].min())-2);x1=min(600,math.ceil(corners[0].max())+2)
 y0=max(0,math.floor(corners[1].min())-2);y1=min(500,math.ceil(corners[1].max())+2)
 if x1<=x0 or y1<=y0:return (0,0,0,0,np.zeros((0,0),bool))
 inv=np.linalg.inv(mat)@np.array([[1,0,x0],[0,1,y0],[0,0,1]])
 mask=np.asarray(im.transform((x1-x0,y1-y0),Image.Transform.AFFINE,tuple(inv[:2].ravel()),Image.Resampling.BILINEAR))>64
 return x0,y0,x1,y1,mask

def overlap(a,b):
 ax,ay,ar,ab,am=a;bx,by,br,bb,bm=b
 x=max(ax,bx);y=max(ay,by);r=min(ar,br);bot=min(ab,bb)
 if r<=x or bot<=y:return 0
 return int((am[y-ay:bot-ay,x-ax:r-ax]&bm[y-by:bot-by,x-bx:r-bx]).sum())

def validate():
 cat=read(HERE/'catalog.json');assert cat['schemaVersion']==1;rows=cat['actors'];assert [a['number'] for a in rows]==list(range(1,29));assert len({a['id'] for a in rows})==28
 runtime_ids={a['id'] for a in c.read(c.SOURCE)['actors']};assert not runtime_ids.intersection(a['id'] for a in rows)
 report=dict(catalogActors=len(rows),approved=sum(a['conceptReview']=='approved' for a in rows),staticActors=0,draftActors=0,registeredActors=0,staticFiles=0,drafts=[])
 for a in rows:
  id=a['id'];assert re.fullmatch('[a-z][a-z0-9_]*',id);assert a['conceptReview'] in ('approved','pending');assert a['runtime']=='unregistered' and a['templateId'] is None
  p=HERE/id
  if a['static']=='missing':assert not p.exists() and a['rig']=='missing';continue
  assert a['static']=='prepared' and a['conceptReview']=='approved';report['staticActors']+=1
  m=read(p/'static_manifest.json');assert m['id']==id and m['facing']=='right';assert m['static_foot_anchor_px']==[128,232] and m['master_foot_anchor_px']==[512,930]
  assert {r['file'] for r in m['files']}=={id+'/'+n for n in SIZE}
  for row in m['files']:
   n=row['file'].split('/')[1];f=p/n;assert sha(f)==row['sha256'];im=Image.open(f);assert im.mode=='RGBA' and im.size==SIZE[n];al=im.getchannel('A');assert list(al.getbbox())==row['alpha_bbox'];assert al.getextrema()[0]==0 and al.getextrema()[1]>=250;assert int((np.asarray(al)==0).sum())==row['transparent_pixels'];report['staticFiles']+=1
  assert Image.open(p/'battle_static.png').getchannel('A').getbbox()[3]==233
  if a['rig']=='missing':continue
  assert a['rig']=='draft';report['draftActors']+=1;d=p/'rig_draft';src=read(d/'motions.json');assert src['status']=='offline_draft' and len(src['actors'])==1;actor=src['actors'][0];assert actor['id']==id and actor['native'] is None;c.validate(actor)
  rig=read(d/'rig.json');assert rig['hero']==id and rig['version']==1;assert rig['slots']==[{k:s[k] for k in ('name','width','height')} for s in actor['slots']];assert set(rig['animations'])==set(c.MOTIONS)
  slots=rig['slots'];ims=[]
  for s in slots:
   im=Image.open(d/(s['name']+'.png'));assert im.mode=='RGBA' and im.getchannel('A').getbbox();ims.append(im.getchannel('A'))
  review=read(d/'review.json')
  if review.get('animationReuse')=='exact':
   import importlib.util as iu
   sp=iu.spec_from_file_location('reuse_rig',HERE/'reuse_rig.py');reuse=iu.module_from_spec(sp);sp.loader.exec_module(reuse)
   donor=reuse.donor_for(review['donor']);assert actor['animations']==donor['animations'] and review['donorAnimationSHA256']==reuse.digest(donor['animations'])
   geometry=read(d/'reuse_geometry.json');assert actor==reuse.retarget(id,donor,geometry);assert review['jointPairs']==geometry['jointPairs']
   pairs=[tuple(p) for p in review['jointPairs']]
  else:pairs=JOINT_PAIRS[id]
  assert all(x in {s['name'] for s in slots} for pair in pairs for x in pair)
  mins={pair:1000000 for pair in pairs};frames=0;excursions={}
  for n,m in actor['animations'].items():
   generated=c.sample(actor['bones'],actor['slots'],m['bones'],m['duration'],m['steps']);assert generated==rig['animations'][n];fs=generated['frames'];frames+=len(fs)
   if n in ('idle','move'):assert fs[0]==fs[-1]
   if n=='death':assert fs[0]!=fs[-1]
   f=np.array(fs).reshape(-1,len(slots),5);delta=(f[:,:,2]-f[0,:,2]+180)%360-180;rad=np.array([min(s['width'],s['height'])/2 for s in slots]);excursions[n]=round(float(np.max(np.hypot(np.linalg.norm(f[:,:,:2]-f[0,:,:2],axis=2),np.deg2rad(delta)*rad))),2);assert excursions[n]>0
   for frame in fs:
    masks={s['name']:alpha_mask(im,s,frame[j*5:j*5+5]) for j,(s,im) in enumerate(zip(slots,ims))}
    for pair in pairs:
     v=overlap(masks[pair[0]],masks[pair[1]]);assert v>0,(n,pair);mins[pair]=min(mins[pair],v)
  if review.get('animationReuse')=='exact':assert review['sourceCoverage']=='not_measured_external_parts'
  else:assert review['unassignedVisiblePixels']==0
  report['drafts'].append(dict(id=id,slots=len(slots),bones=len(actor['bones']),motions=len(actor['animations']),frames=frames,jointChecks=frames*len(pairs),minimumJointOverlap={a+'+'+b:v for (a,b),v in mins.items()},excursionPx=excursions))
 return report
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--report',type=Path);a=p.parse_args();r=validate();s=json.dumps(r,ensure_ascii=False,indent=2)+'\n';print(s,end='');
 if a.report:a.report.write_text(s,encoding='utf8')

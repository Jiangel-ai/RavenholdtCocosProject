"""Structural/pixel checks, not a human legibility test or native Cocos rendering.
Run from any directory; requires Pillow and numpy. --report optional JSON output.
"""
import argparse, json, itertools
from pathlib import Path
from PIL import Image
import numpy as np
P=argparse.ArgumentParser();P.add_argument('--report',type=Path);args=P.parse_args()
root=Path(__file__).resolve().parents[1];base=root/'assets/resources/ravenholdt/battle-art'
keys={'ground':'holy blood abyss fire bone neutral','motif':'thorn broken_sword fang drop shield cross gargoyle chain web nail raven rose candle chalice wing bat cat branch mirror','frame':'common','ornament':'gargoyle vault thorn wing rose'}
images={};rows=[];checks=0
def check(value,msg):
 global checks
 assert value,msg;checks+=1
for kind,names in keys.items():
 for k in names.split():
  p=base/kind/(k+'.png');im=Image.open(p);a=np.array(im.getchannel('A'));mask=a>=16;ys,xs=np.where(mask)
  check(im.mode=='RGBA' and im.size==(256,256),p);check(a.min()==0 and a.max()==255,p);check(not mask[0,:].any() and not mask[-1,:].any() and not mask[:,0].any() and not mask[:,-1].any(),f'visible edge clip {p}');check(p.with_suffix('.png.meta').is_file(),p)
  if kind=='motif':
   rgb=np.array(im)[:,:,:3].astype(float);check(float((rgb.max(axis=2)-rgb.min(axis=2))[a>=128].mean())<18,f'non neutral motif {k}')
  sym=None
  if kind=='ornament':
   sym=float(np.abs(a.astype(float)-a[:,::-1]).mean());check(sym<1,f'ornament silhouette not mirrored {k}')
  if kind=='frame':check(a[64:192,64:192].max()==0,'frame covers motif')
  images[(kind,k)]=im;rows.append(dict(kind=kind,id=k,width=256,height=256,alpha_bbox=[int(xs.min()),int(ys.min()),int(xs.max())+1,int(ys.max())+1],mirror_alpha_mean=sym))
check(len(images)==31,'asset count')
# Verify the actual 16 bindings, not new skill behavior; dynamic palette remains dynamic.
catalog=json.loads((base.parent/'battle-skill-presentations.json').read_text())['profiles'];check(len(catalog)==16,'profile count')
bindings=[]
for id,p in catalog.items():
 m=p['iconAsset'].split('/')[-1];check(('motif',m) in images,id);check(p['palette'] in keys['ground'].split()+['caster_effective'],id);bindings.append(dict(skillId=id,label=p['label'],palette=p['palette'],motif=m))
# Composite in same order as BattleHUD. At all sizes each motif must measurably
# alter the background within center region. This measures visible contribution,
# NOT ability of a person to identify a symbol.
size_rows=[]
for g,m in itertools.product(keys['ground'].split(),keys['motif'].split()):
 ground=images['ground',g];motif=images['motif',m];frame=images['frame','common'];bg=Image.alpha_composite(ground,frame);art=Image.alpha_composite(Image.alpha_composite(ground,motif),frame)
 for size in (20,24,32,80):
  b=np.array(bg.resize((size,size),Image.Resampling.LANCZOS)).astype(float)[:,:,:3];a=np.array(art.resize((size,size),Image.Resampling.LANCZOS)).astype(float)[:,:,:3];delta=np.abs(a-b).mean(axis=2);fraction=float((delta>=18).mean());check(fraction>.06,f'{g}/{m}/{size} weak pixel contribution {fraction}');size_rows.append(dict(ground=g,motif=m,size=size,changed_fraction=round(fraction,5)))
# Actual overhead status uses motif-only on opaque badge; test 20px on both tones.
status_rows=[]
for m in keys['motif'].split():
 for tone in ('#35584B','#66383C'):
  bg=Image.new('RGBA',(20,20),tone);a=Image.alpha_composite(bg,images['motif',m].resize((20,20),Image.Resampling.LANCZOS));delta=np.abs(np.array(a).astype(float)[:,:,:3]-np.array(bg).astype(float)[:,:,:3]).mean(axis=2);fraction=float((delta>=18).mean());check(fraction>.06,(m,tone));status_rows.append(dict(motif=m,tone=tone,size=20,changed_fraction=round(fraction,5)))
report=dict(checks=checks,assets=rows,bindings=bindings,composites=size_rows,status=status_rows,min_composite_fraction=min(x['changed_fraction'] for x in size_rows),min_status_fraction=min(x['changed_fraction'] for x in status_rows))
if args.report:args.report.write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
print(f'DEV1160_ART_VERIFY_OK {checks} checks; {len(size_rows)} composite samples; {len(status_rows)} status samples; 16 bindings; min fraction {report["min_composite_fraction"]:.3f}')

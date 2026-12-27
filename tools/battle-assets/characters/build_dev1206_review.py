#!/usr/bin/env python3
"""Read-only resource audit, replacement readiness and actual render gallery (no approval or registration)."""
import argparse, json, hashlib, importlib.util, os, html
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
from stage_skin_upgrade import sha,tree_hashes
HERE=Path(__file__).resolve().parent; ROOT=HERE.parents[2]; C=HERE.parent/'candidates'
read=lambda p:json.loads(p.read_text(encoding='utf8'))
def write(p,o):p.write_text(json.dumps(o,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
spec=importlib.util.spec_from_file_location('rv',HERE.parent/'review.py');rv=importlib.util.module_from_spec(spec);spec.loader.exec_module(rv)

def audit():
 idx=read(C/'DEV1205-resource-inventory.json');cat=read(HERE/'catalog.json'); rows={r['id']:r for r in cat['actors']};assert sha(HERE/'catalog.json')==idx['baseCatalogSHA256'];assert len(idx['actors'])==len(rows)==28
 out=[];static_n=0;parts_n=0;manifests=0
 for old in idx['actors']:
  x=dict(old);id=x['actor'];p=ROOT/x['path'];r=rows[id];assert (x['conceptReview'],x['runtime'],x['templateId'])==(r['conceptReview'],r['runtime'],r['templateId'])
  if id=='ossuary_physician':
   p=C/'DEV1206-ossuary-physician-hd'/id;x.update(path=p.relative_to(ROOT).as_posix(),artStatus='independent_hd_pending_visual_review',motionSourceSHA256=sha(p/'rig_draft/motions.json'),portraitSourceSHA256=sha(p/'portrait_source.png'))
  assert sha(p/'portrait_source.png')==x['portraitSourceSHA256'] and sha(p/'rig_draft/motions.json')==x['motionSourceSHA256']
  d=p/'rig_draft';a=read(d/'motions.json')['actors'][0];g=read(d/'rig.json');assert a['id']==id and set(a['animations'])==set(g['animations']) and len(a['animations'])==16
  assert len(a['bones'])==x['bones'] and len(a['slots'])==x['parts'] and sum(len(q['frames']) for q in g['animations'].values())==x['frames'];assert [{k:s[k] for k in ('name','width','height')} for s in a['slots']]==g['slots']
  names={s['name'] for s in a['slots']};assert names=={q.stem for q in d.glob('*.png')};assert all(s['bone'] in {b['name'] for b in a['bones']} for s in a['slots'])
  for name in names:
   with Image.open(d/(name+'.png')) as im:assert im.mode=='RGBA' and im.getchannel('A').getbbox() is not None
   parts_n+=1
  fs=read(p/'static_manifest.json')['files'];assert {Path(f['file']).name for f in fs}=={'portrait_source.png','portrait.png','avatar.png','battle_master.png','battle_static.png'}
  for f in fs:
   q=p/Path(f['file']).name;assert sha(q)==f['sha256']
   with Image.open(q) as im:assert im.mode=='RGBA' and im.size==(f['width'],f['height']) and list(im.getchannel('A').getbbox())==f['alpha_bbox']
   static_n+=1
  if x['resourceStatus']=='candidate_not_applied':
   m=p.parent/('upgrade_manifest.json' if id=='serin' else 'candidate_manifest.json');m=read(m);assert m['baseCatalogSHA256']==idx['baseCatalogSHA256'] and m['candidateFiles']==tree_hashes(p) and m['runtime']=='unregistered';manifests+=1
  # Keep concept eligibility and visual signoff distinct. No implicit approval.
  x.update(visualReview='pending',technicalInventory='pass',registrationReady=False,reviewChecklist=['silhouette_and_palette','weapon_or_attachment','joints_and_occlusion','death_grounding','native_runtime'],preview='motions/'+id+'.png');out.append(x)
 swaps=[]
 for id,old,new in [('serin',HERE/'serin',C/'DEV1193-serin/serin'),('ossuary_physician',C/'DEV1203-ossuary-physician/ossuary_physician',C/'DEV1206-ossuary-physician-hd/ossuary_physician')]:
  a=read(old/'rig_draft/motions.json')['actors'][0];b=read(new/'rig_draft/motions.json')['actors'][0];assert a['animations']==b['animations'];assert [(s['name'],s['bone']) for s in a['slots']]==[(s['name'],s['bone']) for s in b['slots']];assert [(q['name'],q.get('parent')) for q in a['bones']]==[(q['name'],q.get('parent')) for q in b['bones']]
  oldhash=tree_hashes(old);newhash=tree_hashes(new)
  swaps.append(dict(actor=id,status='prepared_not_applied',visualApproval='pending',conceptApproval=rows[id]['conceptReview'],priorPath=old.relative_to(ROOT).as_posix(),candidatePath=new.relative_to(ROOT).as_posix(),priorFiles=oldhash,candidateFiles=newhash,obsoleteFiles=sorted(set(oldhash)-set(newhash)),motionContract='exact',slots=len(a['slots']),bones=len(a['bones']),motions=len(a['animations']),frames=sum(len(q['frames']) for q in read(new/'rig_draft/rig.json')['animations'].values()),rollback='prior directory preserved; no promotion or runtime registration performed'))
 return dict(version='DEV1206',baseline='DEV1205',status='offline_review_pending_not_registration',baseCatalogSHA256=idx['baseCatalogSHA256'],actors=out,totals=dict(actors=len(out),hd=sum(x['artStatus']=='independent_hd_pending_visual_review' for x in out),motions=sum(x['motions'] for x in out),frames=sum(x['frames'] for x in out),registered=0,staticChecks=static_n,partChecks=parts_n,candidateManifestChecks=manifests,preparedSwaps=len(swaps))),swaps

def render_gallery(output,idx,swaps):
 output.mkdir(parents=True,exist_ok=False);(output/'motions').mkdir();write(output/'resource_inventory.json',idx);write(output/'replacement_readiness.json',dict(status='no_auto_promotion',replacements=swaps))
 esc=html.escape; rel=lambda p:esc(os.path.relpath(p,output).replace(os.sep,'/'),quote=True)
 cards=[]; fontpath='/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'; font=ImageFont.truetype(fontpath,19,index=2) if Path(fontpath).exists() else ImageFont.load_default(); small=ImageFont.truetype(fontpath,14,index=2) if Path(fontpath).exists() else font
 for offset in range(0,28,7):
  board=Image.new('RGB',(1260,910),'#20262c');draw=ImageDraw.Draw(board);draw.text((20,12),f'DEV1206 · 角色资源审阅 {offset+1:02d}–{offset+7:02d} | 离线 / 待视觉审核',font=font,fill='#f3e8d2')
  for j,x in enumerate(idx['actors'][offset:offset+7]):
   id=x['actor'];p=ROOT/x['path'];d=p/'rig_draft';rig=read(d/'rig.json');parts=[Image.open(d/(s['name']+'.png')).convert('RGBA') for s in rig['slots']]
   # Actual production renderer, 16 representative sampled poses.
   w,h=240,250;im=Image.new('RGB',(960,1000),'#232227');dr=ImageDraw.Draw(im)
   for i,m in enumerate(rig['animations']):
    q=1 if m=='death' else .6 if m in ('attack','attack_heavy','guard','reaction') else .25 if m in ('move','hit','hit_heavy','displaced') else .5;xx=i%4*w;yy=i//4*h;im.paste(rv.render(rig,parts,m,q,w,h-20),(xx,yy));dr.text((xx+8,yy+h-19),m,font=rv.FONT,fill='#e7d4b0')
   im.save(output/x['preview']);[z.close() for z in parts]
   xx=(j%4)*310+10;yy=(j//4)*425+55;draw.rounded_rectangle((xx,yy,xx+300,yy+410),radius=8,fill='#303840');draw.text((xx+10,yy+7),f"{x['number']:02d} {x['name']}",font=font,fill='#fff0d2');draw.text((xx+10,yy+33),id,font=small,fill='#c6d0d7')
   with Image.open(p/'portrait.png') as raw:
    a=raw.copy();a.thumbnail((188,286));board.paste(a,(xx+4+(188-a.width)//2,yy+56),a)
   with Image.open(p/'battle_static.png') as raw:
    a=raw.copy();a.thumbnail((108,108));board.paste(a,(xx+186,yy+128),a)
   draw.text((xx+10,yy+350),f"{x['motions']}动作 / {x['frames']}帧 · {x['parts']}分件",font=small,fill='#dde6e9');draw.text((xx+10,yy+375),'身份'+('已审' if x['conceptReview']=='approved' else '待审')+' / 美术待审',font=small,fill='#e4b987')
   cards.append(f'<article><h2>{x["number"]:02d} {esc(x["name"])}</h2><p>{esc(id)} · {esc(x["visualRole"])}</p><p>身份：{esc(x["conceptReview"])}　美术：待审　注册：无</p><div class="art"><a href="{rel(p/"portrait_source.png")}"><img src="{rel(p/"portrait.png")}" alt="立绘"></a><a href="{rel(p/"battle_static.png")}"><img src="{rel(p/"battle_static.png")}" alt="战场静态"></a></div><p>{x["bones"]}骨骼 / {x["parts"]}分件 / {x["motions"]}动作 / {x["frames"]}帧</p><a href="{esc(x["preview"])}">16动作实际渲染</a> · <a href="{rel(p/"rig_draft/review.json")}">技术报告</a><p>检查：造型、挂点、接缝、死亡贴地、原生渲染。</p></article>')
  board.save(output/f'overview_{offset+1:02d}-{offset+7:02d}.png')
 htmltext='<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>DEV1206 角色审核</title><style>body{background:#20262c;color:#e8e4da;font:16px system-ui;margin:24px}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:16px}article{background:#303840;padding:16px;border-radius:8px}h2{font-size:18px}a{color:#b6d6ee}.art{display:flex;align-items:center}.art a:first-child{width:65%}.art a:last-child{width:35%}img{width:100%;height:auto;object-fit:contain}p{margin:.6em 0}</style><h1>DEV1206 · 28类角色审核资料</h1><p>全部资源为离线原型。身份审核与美术确认分开；未经审核不注册。点击角色查看原画、战场静态及16动作实际渲染。</p><p>替换准备：瑟琳、亡骸医师。保留旧资源，未自动覆盖。</p><a href="replacement_readiness.json">替换合同与回滚文件哈希</a> · <a href="resource_inventory.json">统一资源索引</a><main>'+''.join(cards)+'</main></html>'
 (output/'index.html').write_text(htmltext,encoding='utf8')
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('output',type=Path);a=p.parse_args();idx,swaps=audit();render_gallery(a.output.resolve(),idx,swaps);print(json.dumps(idx['totals'],ensure_ascii=False))

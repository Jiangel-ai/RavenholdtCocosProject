"""DEV1212: rasterize actual idle samples and compare against static sprite at cell=128.
Common foot origin, no independent image fitting. PIL is not Creator pixel rendering.
"""
import hashlib, json, math
from pathlib import Path
from PIL import Image, ImageDraw
ROOT=Path(__file__).resolve().parents[3]
BASE=ROOT/'assets/resources'; DIR=Path(__file__).resolve().parent/'compare'
M=ROOT/'tools/battle-assets/candidates/DEV1207-integration/registration_manifest.json'
S=1.6; Z=150/207; W,H=400,360; OX,OY=200,305

def bbox(im):
    b=im.getchannel('A').point(lambda a:255 if a>=32 else 0).getbbox()
    assert b and b[0]>0 and b[1]>0 and b[2]<W and b[3]<H, b
    return [round((b[0]-OX)/S,3),round((OY-b[3])/S,3),round((b[2]-OX)/S,3),round((OY-b[1])/S,3)]

def render(rig,frame,folder):
    out=Image.new('RGBA',(W,H))
    for i,slot in enumerate(rig['slots']):
        x,y,rot,sx,sy=frame[i*5:i*5+5]; c=math.cos(math.radians(rot));t=math.sin(math.radians(rot))
        im=Image.open(folder/(slot['name']+'.png')).convert('RGBA'); pw,ph=im.size
        # world transform is R*(local x,y up), display y down. Invert display to source pixels.
        kx=pw/(slot['width']*sx*S); ky=ph/(slot['height']*sy*S); cx=OX+S*x;cy=OY-S*y
        coeff=(kx*c,-kx*t,pw/2-kx*c*cx+kx*t*cy,ky*t,ky*c,ph/2-ky*t*cx-ky*c*cy)
        out.alpha_composite(im.transform((W,H),Image.Transform.AFFINE,coeff,Image.Resampling.BICUBIC))
    return out

def render_static(path):
    im=Image.open(path).convert('RGBA');assert im.size==(256,256)
    q=1/(S*Z)
    return im.transform((W,H),Image.Transform.AFFINE,(q,0,128-OX*q,0,q,232-OY*q),Image.Resampling.BICUBIC)

def panel(dst, im, x,y):
    d=ImageDraw.Draw(dst);d.rectangle((x,y,x+W-1,y+H-1),fill='#202a32');d.line((x,y+OY,x+W-1,y+OY),fill='#b89b63',width=1);d.line((x+OX,y,x+OX,y+H-1),fill='#3e505c');dst.paste(im,(x,y),im)

def main():
    DIR.mkdir(exist_ok=True); rows=[]; panels=[]
    anchors=json.loads((DIR.parent/'refine-report.json').read_text())['shaftAnchors']
    for actor,(a,b) in anchors.items():
        im=Image.open(BASE/'ravenholdt/battle-cutout-characters'/actor/'axe.png').convert('RGBA'); w,h=im.size
        for i in range(101):
            x=(.5+a[0]+(b[0]-a[0])*i/100)*w; y=(.5-a[1]-(b[1]-a[1])*i/100)*h
            assert im.getpixel((int(x),int(y)))[3]>=32, (actor,i)
    print('303 shaft annotation alpha samples verified')
    for a in json.loads(M.read_text())['actors']:
        rp=BASE/a['model']; rig=json.loads(rp.read_text()); sp=BASE/a['static']; assert hashlib.sha256(sp.read_bytes()).hexdigest()==a['files'][a['static']]
        d=render(rig,rig['animations']['idle']['frames'][0],rp.parent);s=render_static(sp);db=bbox(d);sb=bbox(s);dh=db[3]-db[1];sh=sb[3]-sb[1]
        rows.append(dict(actor=a['actor'],name=a['name'],staticBounds=sb,idleBounds=db,staticFloor=sb[1],idleFloor=db[1],floorDelta=round(db[1]-sb[1],3),heightRatio=round(dh/sh,4),method='alpha>=32 raster bounds, includes equipment'))
        panels.append((a,s,d,rows[-1]))
    for start in range(0,28,7):
        # Two role pairs per row; last row has one pair. Same scale, grid and foot anchor throughout.
        sheet=Image.new('RGB',(2*(2*W+30),4*(H+65)+48),'#12191f'); dr=ImageDraw.Draw(sheet)
        dr.text((15,12),f'DEV1212  |  STATIC vs IDLE  |  roles {start+1:02d}-{start+7:02d}  |  same cell=128, foot origin, 1.6 px/unit',fill='#e5c68e')
        for i,(a,s,d,r) in enumerate(panels[start:start+7]):
            x=(i%2)*(2*W+30)+7;y=(i//2)*(H+65)+48
            dr.text((x,y),f"{a['number']:02d} {a['actor']}  |  floor delta {r['floorDelta']:+.2f}  |  height ratio {r['heightRatio']:.3f}",fill='#ffffff')
            dr.text((x,y+16),'STATIC',fill='#9cd4ce');dr.text((x+W+8,y+16),'IDLE / FRAME 0',fill='#9cd4ce');panel(sheet,s,x,y+35);panel(sheet,d,x+W+8,y+35)
        sheet.save(DIR/f'compare_{start+1:02d}-{start+7:02d}.png',optimize=True)
    report=dict(version='DEV1212',actors=rows,method='Actual PNGs and idle frame 0. cell=128 static scale=150/207; Cutout scale=1. Shared foot=(128,232) in static texture. PIL raster alpha>=32, includes equipment; not Cocos or browser acceptance.')
    (DIR/'static-dynamic-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
    (DIR/'index.html').write_text('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>DEV1212 静态与待机对照</title><body style="background:#15191e;color:white;font:16px system-ui;margin:24px"><h1>28类角色静态／待机对照</h1><p>实际分件与原始待机首帧；统一128格、同地线、同显示比例。Pillow离线渲染，不是Creator验收。</p><p><a style="color:#d9b97f" href="../">返回检视器</a> · <a style="color:#d9b97f" href="static-dynamic-report.json">轮廓数据</a></p>'+''.join(f'<h2>{i+1:02d}–{i+7:02d}</h2><img style="width:100%;max-width:1660px" loading="lazy" src="compare_{i+1:02d}-{i+7:02d}.png" alt="同尺度静态与待机对照">' for i in range(0,28,7))+'</body></html>')
    render_examples()
    print('28 actual pairs rendered; no alpha clipping; floor delta >1:',sum(abs(r['floorDelta'])>1 for r in rows),'height ratios outside 0.9..1.1:',sum(not .9<=r['heightRatio']<=1.1 for r in rows))
def render_examples():
    global S,W,H,OX,OY
    # Larger shared viewport for attack/death examples. Use same scale within every pair.
    S,W,H,OX,OY=1.35,520,410,260,280
    ex=json.loads((DIR/'refine-examples.json').read_text())['examples']; assert len(ex)==7
    for group,items in [('grip',[e for e in ex if e['gripBefore'] is not None]),('seam',[e for e in ex if e['gripBefore'] is None])]:
        assert len(items)==(3 if group=='grip' else 4)
        sheet=Image.new('RGB',(2*W+26,len(items)*(H+55)+45),'#12191f');dr=ImageDraw.Draw(sheet)
        dr.text((12,12),f'DEV1212  |  {group.upper()}  |  same-scale actual worst sampled pose / bounded preview',fill='#e5c68e')
        for i,e in enumerate(items):
            rp=BASE/'ravenholdt/battle-cutout-characters'/e['actor']/'rig.json';rig=json.loads(rp.read_text());a=render(rig,e['raw'],rp.parent);b=render(rig,e['corrected'],rp.parent);bbox(a);bbox(b)
            y=42+i*(H+55);metric=(e['gripBefore'],e['gripAfter']) if group=='grip' else (e['seamBefore'],e['seamAfter']);dr.text((10,y),f"{e['actor']} / {e['motion']} / t={e['progress']:.3f} / proxy {metric[0]:.2f} -> {metric[1]:.2f}",fill='white');dr.text((10,y+18),'ORIGINAL',fill='#9cd4ce');dr.text((W+18,y+18),'PREVIEW ONLY',fill='#9cd4ce');panel(sheet,a,10,y+35);panel(sheet,b,W+18,y+35)
        sheet.save(DIR/f'refine_{group}.png',optimize=True)
    page=DIR/'index.html';page.write_text(page.read_text().replace('</body>', '<h2>局部补偿前后（同尺度，仍待人工视觉确认）</h2><img style="width:100%;max-width:1066px" src="refine_grip.png" alt="三名重武器角色补偿前后"><img style="width:100%;max-width:1066px" src="refine_seam.png" alt="四名衣摆角色补偿前后"></body>'))
if __name__=='__main__':main()

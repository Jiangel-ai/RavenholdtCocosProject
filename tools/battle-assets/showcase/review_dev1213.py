"""Re-evaluate worst DEV1212 seam poses with actual alpha masks; bounded sample-only candidates.
No source PNG or runtime rig is modified. Raster proxy, not final texture/visual sign-off.
"""
import json, math, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
import build_compare as c
DIR=Path(__file__).resolve().parent; OUT=DIR/'compare'/'dev1213'; BASE=c.BASE
COATS={'hector':'coat_l','marena':'coat_back','crimson_duelist':'coat_back','greymoor':'coat_r'}
S=4; W=1440;H=1440;OX=720;OY=900

def mask(rig,frame,folder,name):
    i=next(i for i,s in enumerate(rig['slots']) if s['name']==name)
    c.S,c.W,c.H,c.OX,c.OY=S,W,H,OX,OY
    im=c.render({'slots':[rig['slots'][i]]},frame[i*5:i*5+5],folder)
    return np.asarray(im.getchannel('A'))>=32

def count(a,b):return int(np.count_nonzero(a & b))
def shifted_overlap(a,b,dx,dy):
    # Use exact translated raster indices; zero padding, no wraparound.
    x0=max(0,dx);x1=min(a.shape[1],a.shape[1]+dx);y0=max(0,dy);y1=min(a.shape[0],a.shape[0]+dy)
    return count(a[y0:y1,x0:x1],b[y0-dy:y1-dy,x0-dx:x1-dx])

def main():
    OUT.mkdir(parents=True,exist_ok=True)
    examples=json.loads((DIR/'compare/refine-examples.json').read_text())['examples']; rows=[]; images=[]
    for e in examples:
        actor=e['actor'];coat=COATS.get(actor)
        if not coat:continue
        folder=BASE/'ravenholdt/battle-cutout-characters'/actor;rig=json.loads((folder/'rig.json').read_text());raw=e['raw'];prior=e['corrected'];k=next(i*5 for i,s in enumerate(rig['slots']) if s['name']==coat)
        a=mask(rig,raw,folder,'torso');b=mask(rig,raw,folder,coat);p=mask(rig,prior,folder,coat)
        # Crop common region with a generous 4-unit margin; each candidate within 4 units of original.
        yy,xx=np.where(a|b|p); y0=max(0,int(yy.min())-20);y1=min(H,int(yy.max())+21);x0=max(0,int(xx.min())-20);x1=min(W,int(xx.max())+21);a=a[y0:y1,x0:x1];b=b[y0:y1,x0:x1];p=p[y0:y1,x0:x1]
        original=count(a,b);previous=count(a,p); target=16
        candidates=sorted((dx*dx+dy*dy,dx,dy) for dx in range(-16,17) for dy in range(-16,17) if dx*dx+dy*dy<=256)
        # Minimize displacement among candidates with >=1 unit² mask intersection, otherwise maximize overlap.
        best=(original,0,0);chosen=None
        for _,dx,dy in candidates:
            n=shifted_overlap(a,b,dx,dy)
            if n>best[0]:best=(n,dx,dy)
            if n>=target:chosen=(n,dx,dy);break
        _,dx,dy=chosen or best;f=raw.copy();f[k]+=dx/S;f[k+1]-=dy/S
        # Re-rasterization verifies the selected offset, not just a mask shift assumption.
        q=mask(rig,f,folder,coat)[y0:y1,x0:x1]; actual=count(a,q)
        assert math.hypot(dx/S,dy/S)<=4+1e-9
        assert all(v==raw[i] for i,v in enumerate(f) if i not in (k,k+1))
        if actual<previous:
            f=prior.copy();actual=previous
        disp=math.hypot(f[k]-raw[k],f[k+1]-raw[k+1]);assert disp<=4+1e-8
        rows.append(dict(actor=actor,motion=e['motion'],progress=e['progress'],coat=coat,originalPixels=original,previousPixels=previous,candidatePixels=actual,offsetX=f[k]-raw[k],offsetY=f[k+1]-raw[k+1],offsetLength=disp,contactTargetMet=actual>=target,frame=f))
        # Full actual character renders, common scale within every row.
        c.S,c.W,c.H,c.OX,c.OY=1.6,460,410,230,300
        images.append((rows[-1],*[c.render(rig,v,folder) for v in [raw,prior,f]]))
    sheet=Image.new('RGB',(3*460+40,4*465+45),'#151c22');d=ImageDraw.Draw(sheet);d.text((12,10),'DEV1213 | GARMENT CONTACT | actual alpha masks, sample-only candidate',fill='#e6c88a')
    for i,(r,*imgs) in enumerate(images):
        y=45+i*465;d.text((10,y),f"{r['actor']} / {r['motion']} / overlap pixels {r['originalPixels']} -> {r['previousPixels']} -> {r['candidatePixels']}",fill='white')
        for j,(im,label) in enumerate(zip(imgs,['ORIGINAL','DEV1212 PREVIEW','DEV1213 SAMPLE'])):
            x=10+j*470;d.text((x,y+18),label,fill='#a6d6d3');c.panel(sheet,im,x,y+35)
    sheet.save(OUT/'seam_contact.png',optimize=True)
    report={'version':'DEV1213','method':'alpha>=32; 4 px/unit; four worst sampled poses only, target 16 overlapping pixels; offset <=4 units, no texture or animation edits; not final visual acceptance','actors':rows}
    (OUT/'seam-contact.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
    print(json.dumps([{k:v for k,v in r.items() if k!='frame'} for r in rows],ensure_ascii=False))
if __name__=='__main__':main()

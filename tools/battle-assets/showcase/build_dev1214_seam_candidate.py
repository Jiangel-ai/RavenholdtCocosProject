"""Isolated Marena coat edge candidate: bounded nearest-color fill at worst DEV1213 pose.
Do not replace runtime texture or rig. Requires numpy, scipy, Pillow.
"""
import hashlib, json, math, tempfile
from pathlib import Path
import numpy as np
from scipy.ndimage import distance_transform_edt
from PIL import Image,ImageDraw
import build_compare as c
import review_dev1213 as prior
D=Path(__file__).resolve().parent; OUT=D/'compare/dev1214'; F=c.BASE/'ravenholdt/battle-cutout-characters/marena'; SRC=F/'coat_back.png'
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
def main():
    OUT.mkdir(parents=True,exist_ok=True)
    entry=next(x for x in json.loads((D/'compare/dev1213/seam-contact.json').read_text())['actors'] if x['actor']=='marena')
    rig=json.loads((F/'rig.json').read_text()); frame=entry['frame']; j=next(i for i,s in enumerate(rig['slots']) if s['name']=='coat_back'); slot=rig['slots'][j]
    torso=prior.mask(rig,frame,F,'torso'); original=prior.mask(rig,frame,F,'coat_back'); before=int(np.count_nonzero(torso&original)); assert before==entry['candidatePixels']
    im=np.array(Image.open(SRC).convert('RGBA')); h,w=im.shape[:2]; solid=im[:,:,3]>=32; dist,idx=distance_transform_edt(~solid,return_indices=True)
    # Project source pixel centers to the same stage raster; extend only near the torso silhouette.
    y,x=np.mgrid[:h,:w]; px=((x+.5)/w-.5)*slot['width']*frame[j*5+3]; py=(.5-(y+.5)/h)*slot['height']*frame[j*5+4]; a=math.radians(frame[j*5+2]); X=np.rint(prior.OX+prior.S*(frame[j*5]+px*math.cos(a)-py*math.sin(a))).astype(int); Y=np.rint(prior.OY-prior.S*(frame[j*5+1]+px*math.sin(a)+py*math.cos(a))).astype(int)
    stage_dist=distance_transform_edt(~torso); near=stage_dist[np.clip(Y,0,prior.H-1),np.clip(X,0,prior.W-1)]<=4
    with tempfile.TemporaryDirectory() as tmp:
        tmp=Path(tmp)
        for s in rig['slots']:
            name=s['name']+'.png'
            if name!='coat_back.png':(tmp/name).symlink_to(F/name)
        best=None
        for radius in range(1,9):
            mask=(~solid)&(dist<=radius)&near
            candidate=im.copy(); candidate[mask]=im[idx[0][mask],idx[1][mask]]
            Image.fromarray(candidate).save(tmp/'coat_back.png'); pixels=int(np.count_nonzero(torso&prior.mask(rig,frame,tmp,'coat_back')))
            result=(pixels,radius,int(mask.sum()),candidate)
            if best is None or pixels>best[0]:best=result
            if pixels>=16:break
        pixels,radius,added,candidate=best
        assert np.array_equal(candidate[solid],im[solid]); assert candidate.shape==im.shape
        assert pixels>=before
        Image.fromarray(candidate).save(OUT/'marena_coat_back_candidate.png',optimize=True)
        Image.fromarray(candidate).save(tmp/'coat_back.png')
        # Full actual compositing, same stage scale in both panels. No auto rescale between views.
        c.S,c.W,c.H,c.OX,c.OY=2.0,540,420,270,315
        base=c.render(rig,frame,F); upgraded=c.render(rig,frame,tmp)
        sheet=Image.new('RGB',(2*c.W+32,c.H+75),'#12191f');d=ImageDraw.Draw(sheet)
        d.text((12,12),'DEV1214 | Marena coat edge candidate | heal t=0.5625',fill='#e5c68e')
        d.text((12,37),f'BASE (DEV1213 pose) | contact {before} px',fill='white');d.text((c.W+22,37),f'ISOLATED TEXTURE | contact {pixels} px',fill='white');c.panel(sheet,base,10,60);c.panel(sheet,upgraded,c.W+20,60)
        sheet.save(OUT/'marena_seam_compare.png',optimize=True)
    report=dict(version='DEV1214',actor='marena',motion=entry['motion'],progress=entry['progress'],width=w,height=h,sourceSHA256=sha(SRC),candidateSHA256=sha(OUT/'marena_coat_back_candidate.png'),rigSHA256=sha(F/'rig.json'),sourceAlphaThreshold=32,stagePixelsPerUnit=4,stageNearRadiusPixels=4,textureRadiusPixels=radius,texturePixelsChanged=added,contactBefore=before,contactAfter=pixels,target=16,targetMet=pixels>=16,runtimeApplied=False,method='Nearest existing opaque pixel color, bounded in source space and limited to torso contact neighborhood at the selected pose; all source opaque pixels unchanged; candidate only, no original rig/PNG edits.')
    (OUT/'marena_seam_candidate.json').write_text(json.dumps(report,indent=2)+'\n');print(json.dumps(report))
if __name__=='__main__':main()

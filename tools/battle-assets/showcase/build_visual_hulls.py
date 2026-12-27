"""DEV1211: extract convex hull of alpha>=32 pixel cells; never rewrite textures."""
import json, hashlib
from pathlib import Path
from PIL import Image
ROOT=Path(__file__).resolve().parents[3]
BASE=ROOT/'assets/resources'
MANIFEST=ROOT/'tools/battle-assets/candidates/DEV1207-integration/registration_manifest.json'
OUT=Path(__file__).with_name('visual-hulls.json')
def hull(points):
    p=sorted(set(points))
    def cross(a,b,c): return (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
    def half(seq):
        h=[]
        for v in seq:
            while len(h)>1 and cross(h[-2],h[-1],v)<=0: h.pop()
            h.append(v)
        return h
    return half(p)[:-1]+half(reversed(p))[:-1]
def build():
    data={'version':1,'alphaThreshold':32,'actors':{}}
    for a in json.loads(MANIFEST.read_text())['actors']:
        path=BASE/a['model']; rig=json.loads(path.read_text()); slots={}
        for s in rig['slots']:
            png=path.parent/(s['name']+'.png'); im=Image.open(png).convert('RGBA').getchannel('A').point(lambda v:255 if v>=32 else 0); w,h=im.size; points=[]
            for y in range(h):
                box=im.crop((0,y,w,y+1)).getbbox()
                if box:
                    l,_,r,_=box; points.extend([(l,y),(l,y+1),(r,y),(r,y+1)])
            if not points: raise ValueError(f'empty alpha: {png}')
            slots[s['name']]={'sha256':hashlib.sha256(png.read_bytes()).hexdigest(),'hull':[[round(x/w-.5,8),round(.5-y/h,8)] for x,y in hull(points)]}
        data['actors'][a['actor']]={'rigSha256':hashlib.sha256(path.read_bytes()).hexdigest(),'slots':slots}
    return data
if __name__=='__main__':
    import argparse
    p=argparse.ArgumentParser();p.add_argument('--check',action='store_true'); args=p.parse_args(); text=json.dumps(build(),ensure_ascii=False,separators=(',',':'))+'\n'
    if args.check: assert OUT.read_text()==text,'visual hull index differs'
    else: OUT.write_text(text)
    print('28 actors: alpha hull index '+('verified' if args.check else 'built'))

"""DEV1173: canonical data, geometry and actual sampled-pose validation, not native rendering."""
import importlib.util,json,math,unittest
from pathlib import Path
import numpy as np
from PIL import Image
ROOT=Path(__file__).resolve().parents[1];spec=importlib.util.spec_from_file_location('compiler',ROOT/'tools/battle-assets/compile.py');c=importlib.util.module_from_spec(spec);spec.loader.exec_module(c)
ACTORS=c.read(c.SOURCE)['actors'];BASE=c.read(ROOT/'tests/fixtures/battle_motion_baseline_dev1172.json')
def excursion(a,slots):
 f=np.array(a['frames']).reshape(-1,len(slots),5);ang=(f[:,:,2]-f[0,:,2]+180)%360-180;rad=np.array([min(s['width'],s['height'])/2 for s in slots]);return float(np.max(np.hypot(np.linalg.norm(f[:,:,:2]-f[0,:,:2],axis=2),np.deg2rad(ang)*rad)))
class Pipeline(unittest.TestCase):
 def test_canonical_outputs(self):
  self.assertEqual(len(ACTORS),9)
  for a in ACTORS:
   with self.subTest(actor=a['id']):
    for p,d in c.outputs(a):self.assertEqual(c.read(p),d)
 def test_action_readability(self):
  for a in ACTORS:
   r=c.read(c.RES/a['cutout']/'rig.json')
   for n,m in r['animations'].items():
    if n=='move':continue
    with self.subTest(actor=a['id'],motion=n):
     e=excursion(m,r['slots']);old=BASE[a['id']]['excursion'][n]
     if n=='death':
      # Death deliberately rotates about feet and recenters rather than flying out of tile.
      self.assertGreater(e,65);self.assertLess(e,old);self.assertEqual(a['animations'][n]['bones']['root']['rotate'][-1]['angle'],-79)
     else:self.assertGreater(e,old);self.assertGreater(e,5)
     if n=='idle':self.assertEqual(m['frames'][0],m['frames'][-1])
     if n in ('attack','attack_heavy','cast','reaction'):
      phase=.6 if n=='reaction' or (a['native'] and n!='cast') else .5 if a['native'] else .58
      track=a['animations'][n]['bones'];self.assertTrue(any(abs(k['time']/m['duration']-phase)<1e-5 for b in track.values() for k in b.get('rotate',[])))
 def test_kai_knees_and_texture_overlap(self):
  a=next(a for a in ACTORS if a['id']=='kai');r=c.read(c.RES/a['cutout']/'rig.json');bones={b['name']:b for b in a['bones']};tr=a['animations']['move']['bones'];parts={s['name']:Image.open(c.RES/a['cutout']/(s['name']+'.png')).getchannel('A') for s in r['slots']}
  for side in ('l','r'):
   th,sh,bt=[n+'_'+side for n in ('thigh','shin','boot')];v1=bones[sh];v2=bones[bt];setup=math.degrees(math.atan2(v2['y'],v2['x'])-math.atan2(v1['y'],v1['x']))
   for k in tr[sh]['rotate']:self.assertTrue(-55.001<=setup+k['angle']<=-7.999)
   for n1,n2 in [(th,sh),(sh,bt)]:
    for f in r['animations']['move']['frames']:
     masks=[]
     for n in (n1,n2):
      j=next(i for i,s in enumerate(r['slots']) if s['name']==n);s=r['slots'][j];im=parts[n];x,y,ang,sx,sy=f[j*5:j*5+5];co,si=math.cos(math.radians(ang)),math.sin(math.radians(ang));iw,ih=im.size;mat=np.array([[2,0,200],[0,-2,340],[0,0,1]])@np.array([[co*sx,-si*sy,x],[si*sx,co*sy,y],[0,0,1]])@np.array([[s['width']/iw,0,-s['width']/2],[0,-s['height']/ih,s['height']/2],[0,0,1]]);masks.append(np.asarray(im.transform((400,400),Image.Transform.AFFINE,tuple(np.linalg.inv(mat)[:2].ravel()),Image.Resampling.BILINEAR))>64)
     self.assertGreaterEqual(int((masks[0]&masks[1]).sum()),80,(n1,n2))
if __name__=='__main__':unittest.main(verbosity=2)

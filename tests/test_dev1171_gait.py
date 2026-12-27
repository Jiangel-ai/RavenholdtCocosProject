"""Gait bounds, baseline isolation and native/cutout parity; offline, not Creator."""
import hashlib,importlib.util,json,math,unittest
from pathlib import Path
import numpy as np
ROOT=Path(__file__).resolve().parents[1];RES=ROOT/'assets/resources/ravenholdt'
spec=importlib.util.spec_from_file_location('gait',ROOT/'tools/strengthen-walk-dev1171.py');g=importlib.util.module_from_spec(spec);spec.loader.exec_module(g)
read=g.read
sha=lambda d:hashlib.sha256(json.dumps(d,sort_keys=True,separators=(',',':')).encode()).hexdigest()
class Gait(unittest.TestCase):
 def test_nine_gaits(self):
  baseline=read(ROOT/'reference/RH35_DEV1171_GAIT_DOCS/baseline_gait.json');prior=read(ROOT/'tests/fixtures/battle_motion_baseline_dev1172.json');seen=set()
  for p in RES.glob('battle-cutout*/*/rig.json'):
   r=read(p);h=r['hero'];seen.add(h)
   with self.subTest(hero=h):
    a=r['animations']['move'];
    if h!='kai':self.assertEqual(sha(a),prior[h]['move_sha256'])
    self.assertEqual(a['duration'],.36);self.assertEqual(len(a['frames']),25)
    f=np.array(a['frames']).reshape(-1,len(r['slots']),5);self.assertTrue(np.isfinite(f).all());self.assertTrue(np.allclose(f[0],f[-1],atol=1e-5));self.assertTrue(np.allclose(f[:,:,3:],1,atol=1e-5));spans=[];feet=[]
    for i,s in enumerate(r['slots']):
     if s['name'].startswith('boot') or (h in g.enemy.CONFIG and s['name'].startswith('shin')):
      ang=np.deg2rad(f[:,i,2]);x=f[:,i,0]+np.sin(ang)*s['height']/2;y=f[:,i,1]-np.cos(ang)*s['height']/2;spans.append((np.ptp(x),np.ptp(y)));feet.append((x,y));self.assertGreater(np.ptp(y),5);self.assertLess(np.ptp(y),18);self.assertLess(np.ptp(x),48)
    self.assertEqual(len(feet),2);self.assertLess(np.corrcoef(feet[0][0],feet[1][0])[0,1],-.5);self.assertLess(np.corrcoef(feet[0][1],feet[1][1])[0,1],-.15)
    new=np.mean(spans,axis=0);old=baseline[h]['old_span'];self.assertGreater(new[0],old[0]);self.assertGreater(new[1],old[1]*1.3)
  self.assertEqual(seen,set(baseline))
 def test_native_cutout_parity(self):
  for h in ('lorn','elia','kai','veil'):
   with self.subTest(hero=h):
    folder='battle-spine-dev1163' if h=='lorn' else 'battle-spine-dev1164';d=read(RES/folder/h/(h+'.json'));r=read(RES/'battle-cutout-dev1168'/h/'rig.json');slots=[];attachments=d['skins'][0]['attachments']
    for s in d['slots']:
     a=attachments[s['name']][s['attachment']];slots.append((s['bone'],a['x'],a['y']))
    self.assertEqual(g.sample(d,slots),r['animations']['move']);
    if h!='kai':self.assertEqual(d['animations']['move']['bones'],g.tracks_for(h,d['bones']))
if __name__=='__main__':unittest.main(verbosity=2)

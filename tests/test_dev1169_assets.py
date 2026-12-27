"""Validate shipped enemy parts, effect images and all sampled motions (not native rendering)."""
import json,math,unittest
from pathlib import Path
from PIL import Image
ROOT=Path(__file__).resolve().parents[1];RES=ROOT/'assets/resources/ravenholdt'
ROLES=['enemy','bandit_leader','archer','pursuer','driver']
class Assets(unittest.TestCase):
 def test_rigs(self):
  for h in ROLES:
   d=RES/'battle-cutout-dev1169'/h;r=json.loads((d/'rig.json').read_text());self.assertEqual(r['hero'],h);self.assertEqual(len(r['slots']),7);self.assertEqual(len(r['animations']),16)
   for s in r['slots']:
    p=d/(s['name']+'.png');im=Image.open(p).convert('RGBA');self.assertTrue(im.getchannel('A').getbbox());self.assertAlmostEqual(s['width'],im.width*150/208);self.assertAlmostEqual(s['height'],im.height*150/208)
    m=json.loads(Path(str(p)+'.meta').read_text());self.assertEqual(m['subMetas']['f9941']['userData']['rawWidth'],im.width)
   for n,a in r['animations'].items():
    self.assertTrue(a['duration']>0);self.assertTrue(all(len(f)==35 and all(math.isfinite(v) for v in f) for f in a['frames']));self.assertTrue(any(f!=a['frames'][0] for f in a['frames'][1:]),h+' '+n)
 def test_effects(self):
  for n in ['arrow','slash','blood_slash','arcane','flame','ward','spark']:
   p=RES/'battle-fx-dev1169'/(n+'.png');im=Image.open(p).convert('RGBA');self.assertEqual(im.size,(256,256));self.assertTrue(im.getchannel('A').getbbox());self.assertEqual(im.getchannel('A').getextrema()[0],0);self.assertTrue(Path(str(p)+'.meta').exists())
if __name__=='__main__':unittest.main(verbosity=2)

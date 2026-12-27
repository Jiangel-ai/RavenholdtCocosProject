"""Verify selected HD resources, audit gallery and non-applied swaps."""
import sys, unittest
from pathlib import Path
from html.parser import HTMLParser
from PIL import Image
HERE=Path(__file__).resolve().parents[1]/'tools/battle-assets/characters'
sys.path.insert(0,str(HERE))
import build_dev1206_review as review
import reuse_rig as reuse
C=HERE.parent/'candidates'; G=C/'DEV1206-review'
class Links(HTMLParser):
 def __init__(self):super().__init__();self.paths=[]
 def handle_starttag(self,tag,attrs):self.paths.extend(v for k,v in attrs if k in ('href','src'))
class ReviewTests(unittest.TestCase):
 def test_inventory_and_swaps(self):
  idx,swaps=review.audit();self.assertEqual(idx,review.read(G/'resource_inventory.json'));self.assertEqual(swaps,review.read(G/'replacement_readiness.json')['replacements']);self.assertEqual(idx['totals'],dict(actors=28,hd=28,motions=448,frames=9268,registered=0,staticChecks=140,partChecks=489,candidateManifestChecks=11,preparedSwaps=2));self.assertTrue(all(not x['registrationReady'] and x['visualReview']=='pending' for x in idx['actors']));self.assertEqual({x['actor'] for x in swaps},{'serin','ossuary_physician'})
 def test_gallery_paths(self):
  parser=Links();parser.feed((G/'index.html').read_text());self.assertTrue(all((G/p).is_file() for p in parser.paths));self.assertEqual(len(list((G/'motions').glob('*.png'))),28);self.assertEqual(len(list(G.glob('overview_*.png'))),4)
  for p in (G/'motions').glob('*.png'):
   with Image.open(p) as im:self.assertEqual(im.size,(960,1000));im.verify()
 def test_physician_donor_and_native_source(self):
  p=C/'DEV1206-ossuary-physician-hd/ossuary_physician';a=review.read(p/'rig_draft/motions.json')['actors'][0];g=review.read(p/'rig_draft/reuse_geometry.json');self.assertEqual(a,reuse.retarget('ossuary_physician',reuse.donor_for('draft:hector'),g));self.assertEqual(a['animations'],reuse.donor_for('draft:hector')['animations']);self.assertEqual(len(a['slots']),19)
  with Image.open(p/'concept_original.png') as im:self.assertEqual(im.size,(1024,1536))
  for name,y in [('battle_static.png',232),('battle_master.png',930)]:
   with Image.open(p/name) as im:self.assertEqual(im.getchannel('A').getbbox()[3]-1,y)
if __name__=='__main__':unittest.main()

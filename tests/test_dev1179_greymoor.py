"""DEV1179 Greymoor: independent art and unchanged Marena action tracks."""
import importlib.util, json, unittest, hashlib
from pathlib import Path
from PIL import Image
ROOT=Path(__file__).resolve().parents[1];F=ROOT/'tools/battle-assets/characters';D=F/'greymoor/rig_draft'
spec=importlib.util.spec_from_file_location('reuse',F/'reuse_rig.py');r=importlib.util.module_from_spec(spec);spec.loader.exec_module(r)
class Greymoor(unittest.TestCase):
 def test_exact_donor_tracks_and_geometry(self):
  a=r.read(D/'motions.json')['actors'][0];donor=r.donor_for('draft:marena');rev=r.read(D/'review.json')
  self.assertEqual(a,r.retarget('greymoor',donor,r.read(D/'reuse_geometry.json')));self.assertEqual(a['animations'],donor['animations']);self.assertEqual(rev['donorAnimationSHA256'],r.digest(donor['animations']));self.assertEqual(len(a['animations']),16);self.assertEqual(rev['frames'],296);self.assertIsNone(a['native'])
 def test_part_coverage_and_art_provenance(self):
  rev=r.read(D/'part_review.json');a=r.read(D/'motions.json')['actors'][0];names={s['name'] for s in a['slots']}
  self.assertEqual(len(names),19);self.assertEqual(rev['unassignedVisiblePixels'],0);self.assertEqual(sum(rev['ownedPixels'].values()),rev['sourceVisiblePixels']);self.assertEqual(set(rev['ownedPixels']),names);self.assertEqual({p.stem for p in D.glob('*.png')},names)
  for name in names:
   with Image.open(D/(name+'.png')) as im:self.assertEqual(im.mode,'RGBA');self.assertTrue(im.getchannel('A').getbbox())
  self.assertTrue({'sword','coat_back','coat_l','coat_r'}<=names)
  provenance=r.read(F/'greymoor/concept_provenance.json');self.assertEqual(provenance['originalSize'],[1024,1536]);self.assertEqual(provenance['artReview'],'pending');self.assertEqual(provenance['kind'],'independent_generated_full_body')
  with Image.open(F/'greymoor/portrait_source.png') as im:self.assertEqual(im.size,(1024,1536));self.assertEqual(im.mode,'RGBA')
  row=next(x for x in r.read(F/'catalog.json')['actors'] if x['id']=='greymoor');self.assertEqual((row['static'],row['rig'],row['runtime'],row['templateId']),('prepared','draft','unregistered',None))
if __name__=='__main__':unittest.main()

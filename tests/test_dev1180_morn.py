"""Morn has independent art, exact Hector tracks, and robe-owned visible legs."""
import hashlib, importlib.util, unittest
from pathlib import Path
from PIL import Image
F=Path(__file__).resolve().parents[1]/'tools/battle-assets/characters'; D=F/'morn/rig_draft'
spec=importlib.util.spec_from_file_location('reuse',F/'reuse_rig.py');r=importlib.util.module_from_spec(spec);spec.loader.exec_module(r)
class Morn(unittest.TestCase):
 def test_exact_reuse(self):
  a=r.read(D/'motions.json')['actors'][0];donor=r.donor_for('draft:hector');rev=r.read(D/'review.json')
  self.assertEqual(a,r.retarget('morn',donor,r.read(D/'reuse_geometry.json')));self.assertEqual(a['animations'],donor['animations']);self.assertEqual(rev['donorAnimationSHA256'],r.digest(donor['animations']));self.assertEqual((len(a['animations']),rev['frames']),(16,296));self.assertIsNone(a['native'])
 def test_art_provenance_and_robe(self):
  p=r.read(F/'morn/concept_provenance.json');rev=r.read(D/'part_review.json');names={s['name'] for s in r.read(D/'rig.json')['slots']}
  self.assertEqual(p['sourceSHA256'],hashlib.sha256((F/'morn/portrait_source.png').read_bytes()).hexdigest())
  self.assertEqual(p['artReview'],'pending');self.assertEqual(len(names),19);self.assertEqual(names,{f.stem for f in D.glob('*.png')});self.assertEqual(sum(rev['ownedPixels'].values()),rev['sourceVisiblePixels']);self.assertEqual(rev['unassignedVisiblePixels'],0)
  for n in ('thigh_l','thigh_r','shin_l','shin_r'):self.assertEqual(rev['ownedPixels'][n],0);self.assertGreater(rev['approximateFillPixels'][n],0)
  for n in names:
   with Image.open(D/(n+'.png')) as im:self.assertEqual(im.mode,'RGBA');self.assertTrue(im.getchannel('A').getbbox())
  row=next(x for x in r.read(F/'catalog.json')['actors'] if x['id']=='morn');self.assertEqual((row['static'],row['rig'],row['runtime'],row['templateId']),('prepared','draft','unregistered',None))
if __name__=='__main__':unittest.main()

"""Surveyor independent survey instrument art using the exact Hector action tracks."""
import hashlib, importlib.util, unittest
from pathlib import Path
from PIL import Image
F=Path(__file__).resolve().parents[1]/'tools/battle-assets/characters'; D=F/'greycrest_surveyor/rig_draft'
spec=importlib.util.spec_from_file_location('reuse',F/'reuse_rig.py');r=importlib.util.module_from_spec(spec);spec.loader.exec_module(r)
class Surveyor(unittest.TestCase):
 def test_exact_motion_and_instrument_attachment(self):
  a=r.read(D/'motions.json')['actors'][0];donor=r.donor_for('draft:hector');rev=r.read(D/'review.json')
  self.assertEqual(a,r.retarget('greycrest_surveyor',donor,r.read(D/'reuse_geometry.json')));self.assertEqual(a['animations'],donor['animations']);self.assertEqual(rev['donorAnimationSHA256'],r.digest(donor['animations']));self.assertEqual((len(a['animations']),rev['frames']),(16,296));self.assertIsNone(a['native'])
  self.assertIn('staff',{b['name'] for b in a['bones']});self.assertIn('staff',{s['bone'] for s in a['slots']});self.assertEqual(len(a['slots']),19)
 def test_source_and_catalog(self):
  p=r.read(F/'greycrest_surveyor/concept_provenance.json');rev=r.read(D/'part_review.json');names={s['name'] for s in r.read(D/'rig.json')['slots']}
  self.assertEqual(p['sourceSHA256'],hashlib.sha256((F/'greycrest_surveyor/portrait_source.png').read_bytes()).hexdigest());self.assertEqual(p['artReview'],'pending');self.assertEqual(names,{f.stem for f in D.glob('*.png')});self.assertEqual(sum(rev['ownedPixels'].values()),rev['sourceVisiblePixels']);self.assertEqual(rev['unassignedVisiblePixels'],0)
  for n in names:
   with Image.open(D/(n+'.png')) as im:self.assertEqual(im.mode,'RGBA');self.assertTrue(im.getchannel('A').getbbox())
  row=next(x for x in r.read(F/'catalog.json')['actors'] if x['id']=='greycrest_surveyor');self.assertEqual((row['visualRole'],row['static'],row['rig'],row['runtime'],row['templateId']),('勘探装置','prepared','draft','unregistered',None))
if __name__=='__main__':unittest.main()

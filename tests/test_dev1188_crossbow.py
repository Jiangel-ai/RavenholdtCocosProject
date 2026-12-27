"""Greymoor crossbow art and exact Archer animation contract."""
import hashlib, importlib.util, unittest
from pathlib import Path
from PIL import Image
F=Path(__file__).resolve().parents[1]/'tools/battle-assets/characters'; P=F/'greymoor_crossbow'; D=P/'rig_draft'
spec=importlib.util.spec_from_file_location('reuse',F/'reuse_rig.py');r=importlib.util.module_from_spec(spec);spec.loader.exec_module(r)
class GreymoorCrossbow(unittest.TestCase):
 def test_exact_tracks_and_equipment(self):
  a=r.read(D/'motions.json')['actors'][0];donor=r.donor_for('runtime:archer');review=r.read(D/'review.json');self.assertEqual(a,r.retarget('greymoor_crossbow',donor,r.read(D/'reuse_geometry.json')));self.assertEqual(a['animations'],donor['animations']);self.assertEqual(review['donorAnimationSHA256'],r.digest(donor['animations']));self.assertEqual((len(a['animations']),review['frames'],len(a['bones'])),(16,394,8));self.assertIsNone(a['native']);slots={s['name']:s['bone'] for s in a['slots']};self.assertEqual(slots['crossbow'],'weapon_arm');self.assertEqual(slots['support_hand'],'weapon_arm');self.assertEqual(len(slots),9)
 def test_source_and_catalog(self):
  p=r.read(P/'concept_provenance.json');review=r.read(D/'part_review.json');names={s['name'] for s in r.read(D/'rig.json')['slots']};self.assertEqual(p['sourceSHA256'],hashlib.sha256((P/'portrait_source.png').read_bytes()).hexdigest());self.assertEqual(p['artReview'],'pending');self.assertEqual(names,{f.stem for f in D.glob('*.png')});self.assertEqual(sum(review['ownedPixels'].values()),review['sourceVisiblePixels']);self.assertEqual(review['unassignedVisiblePixels'],0)
  for name in names:
   with Image.open(D/(name+'.png')) as im:self.assertEqual(im.mode,'RGBA');self.assertTrue(im.getchannel('A').getbbox())
  row=next(x for x in r.read(F/'catalog.json')['actors'] if x['id']=='greymoor_crossbow');self.assertEqual((row['visualRole'],row['static'],row['rig'],row['runtime'],row['templateId']),('弩','prepared','draft','unregistered',None))
if __name__=='__main__':unittest.main()

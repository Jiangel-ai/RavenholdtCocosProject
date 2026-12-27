"""DEV1178 delivery checks: actual art sources and exact donor track preservation."""
import importlib.util,json,hashlib,unittest
from pathlib import Path
from PIL import Image
ROOT=Path(__file__).resolve().parents[1];F=ROOT/'tools/battle-assets/characters'
spec=importlib.util.spec_from_file_location('reuse',F/'reuse_rig.py');r=importlib.util.module_from_spec(spec);spec.loader.exec_module(r)
class Dev1178Skins(unittest.TestCase):
 def test_donor_tracks_and_hierarchy(self):
  for target,ref in [('marlow','runtime:lorn'),('serin','draft:hector')]:
   with self.subTest(target=target):
    p=F/target/'rig_draft';a=r.read(p/'motions.json')['actors'][0];d=r.donor_for(ref);review=r.read(p/'review.json');self.assertEqual(a['animations'],d['animations']);self.assertEqual(review['donorAnimationSHA256'],r.digest(d['animations']));self.assertEqual([(b['name'],b.get('parent')) for b in a['bones']],[(b['name'],b.get('parent')) for b in d['bones']]);self.assertEqual(a['bones'][0],{'name':'root'});self.assertIsNone(a['native']);self.assertEqual(a,r.retarget(target,d,r.read(p/'reuse_geometry.json')))
 def test_visible_source_coverage_and_parts(self):
  for target in ['marlow','serin']:
   with self.subTest(target=target):
    p=F/target/'rig_draft';review=r.read(p/'part_review.json');a=r.read(p/'motions.json')['actors'][0];names={s['name'] for s in a['slots']};self.assertEqual(review['unassignedVisiblePixels'],0);self.assertEqual(sum(review['ownedPixels'].values()),review['sourceVisiblePixels']);self.assertEqual(set(review['ownedPixels']),names);self.assertEqual(set(review['approximateFillPixels']),names);self.assertEqual({x.stem for x in p.glob('*.png')},names);self.assertEqual(review['sourceCoverage'],'all_visible_pixels_assigned_before_overlap_fill')
    for n in names:
     with Image.open(p/(n+'.png')) as im:self.assertEqual(im.mode,'RGBA');self.assertTrue(im.getchannel('A').getbbox())
    if target=='marlow':self.assertTrue({'sword','shield'}<=names);self.assertNotIn('cape',names)
    else:self.assertTrue({'book','satchel'}<=names);self.assertNotIn('staff',names);self.assertEqual(review['ownedPixels']['thigh_l'],0);self.assertEqual(review['ownedPixels']['thigh_r'],0)
 def test_source_provenance_not_formal_approval(self):
  a=r.read(F/'marlow/concept_provenance.json');b=r.read(F/'serin/concept_provenance.json');self.assertEqual(a['kind'],'independent_generated_full_body');self.assertEqual(a['originalSize'],[1024,1536]);self.assertEqual(a['artReview'],'pending');self.assertEqual(b['kind'],'isolated_generated_board_figure_provisional');self.assertEqual(b['nativeSize'],[174,368]);self.assertEqual(b['artReview'],'pending_low_resolution');self.assertEqual(b['inputCropSHA256'],hashlib.sha256((F/'serin/concept_input_crop.png').read_bytes()).hexdigest())
  with Image.open(F/'serin/concept_extract.png') as im:self.assertEqual(im.size,(174,368))
  with Image.open(F/'serin/concept_working.png') as im:self.assertEqual(im.size,(522,1104))
  catalog=r.read(F/'catalog.json');self.assertTrue(all(x['runtime']=='unregistered' and x['templateId'] is None for x in catalog['actors']))
if __name__=='__main__':unittest.main()

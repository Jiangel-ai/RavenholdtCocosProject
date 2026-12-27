"""Validate delivered HD candidate, exact donor contract, old draft protection and foot alignment."""
import hashlib,json,unittest,importlib.util
from pathlib import Path
from PIL import Image
F=Path(__file__).resolve().parents[1]/'tools/battle-assets/characters'
C=F.parent/'candidates/DEV1193-serin'; D=C/'serin/rig_draft'
spec=importlib.util.spec_from_file_location('stage',F/'stage_skin_upgrade.py');u=importlib.util.module_from_spec(spec);spec.loader.exec_module(u)
class SerinCandidate(unittest.TestCase):
 def test_manifest_and_old_unchanged(self):
  m=u.read(C/'upgrade_manifest.json');self.assertEqual(m['baseFiles'],u.tree_hashes(F/'serin'));self.assertEqual(m['baseCatalogSHA256'],u.sha(F/'catalog.json'));self.assertEqual(m['candidateFiles'],u.tree_hashes(C/'serin'));self.assertEqual(m['status'],'offline_candidate_not_applied');self.assertEqual(m['artReview'],'pending');self.assertEqual(m['runtime'],'unregistered')
 def test_exact_tracks_and_slot_contract(self):
  m=u.read(C/'upgrade_manifest.json');old=u.read(F/'serin/rig_draft/motions.json')['actors'][0];new=u.read(D/'motions.json')['actors'][0];self.assertEqual(old['animations'],new['animations']);self.assertEqual({(s['name'],s['bone']) for s in old['slots']},{(s['name'],s['bone']) for s in new['slots']});self.assertEqual((m['metrics']['motions'],m['metrics']['frames'],m['metrics']['slots'],m['metrics']['jointChecks']),(16,296,19,5328))
 def test_native_resolution_and_baseline(self):
  p=C/'serin';v=u.read(p/'concept_provenance.json');self.assertEqual(v['sourceSHA256'],u.sha(p/'portrait_source.png'));self.assertEqual(v['originalSize'],[1024,1536]);self.assertEqual(v['artReview'],'pending')
  with Image.open(p/'portrait_source.png') as im:self.assertEqual((im.mode,im.size),('RGBA',(1024,1536)))
  for f,b in [('battle_static.png',233),('battle_master.png',931)]:
   with Image.open(p/f) as im:self.assertEqual(im.getchannel('A').getbbox()[3],b)
  r=u.read(D/'part_review.json');self.assertEqual(r['unassignedVisiblePixels'],0);self.assertEqual(sum(r['ownedPixels'].values()),r['sourceVisiblePixels'])
if __name__=='__main__':unittest.main()

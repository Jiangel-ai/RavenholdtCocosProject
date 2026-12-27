"""Preflight remaining donor contracts without approving or registering targets."""
import hashlib,importlib.util,unittest
from pathlib import Path
F=Path(__file__).resolve().parents[1]/'tools/battle-assets/characters';P=F.parent/'candidates'
spec=importlib.util.spec_from_file_location('reuse',F/'reuse_rig.py');r=importlib.util.module_from_spec(spec);spec.loader.exec_module(r)
class RemainingContracts(unittest.TestCase):
 def test_remaining_exact_donors(self):
  contract=r.read(P/'DEV1203-remaining-contracts.json');self.assertEqual(contract['baseCatalogSHA256'],hashlib.sha256((F/'catalog.json').read_bytes()).hexdigest());self.assertEqual({x['actor'] for x in contract['roles']},{'ossuary_sentinel','abyss_altered'});cat=r.read(F/'catalog.json')['actors']
  for x in contract['roles']:
   row=next(a for a in cat if a['id']==x['actor']);self.assertEqual((row['conceptReview'],row['static'],row['rig'],row['runtime'],row['templateId']),('pending','missing','missing','unregistered',None));self.assertEqual(x['visualRole'],row['visualRole']);self.assertFalse((F/x['actor']).exists());self.assertEqual(x['status'],'awaiting_independent_art');d=r.donor_for(x['donor']);self.assertIn(x['weaponBone'],[b['name'] for b in d['bones']]);self.assertEqual(x['boneCount'],len(d['bones']));self.assertEqual(x['animationSHA256'],r.digest(d['animations']));self.assertEqual(x['expectedMotions'],len(d['animations']));self.assertEqual(x['expectedFrames'],sum(len(r.c.sample(d['bones'],d['slots'],m['bones'],m['duration'],m['steps'])['frames']) for m in d['animations'].values()))
 def test_batch_counts_distinguish_provisional(self):
  s=r.read(P/'DEV1203-batch-status.json');self.assertEqual((s['completed'],s['pending'],s['independentArtCompleted'],s['provisional']),(6,0,5,1));self.assertEqual(len(s['roles']),6)
  for row in s['roles']:
   m=r.read(P/row['candidate']/'candidate_manifest.json');self.assertEqual(row['actor'],m['actor']);self.assertEqual(row['animationSHA256'],m['animationSHA256']);self.assertEqual(m['runtime'],'unregistered');self.assertEqual(m['conceptReview'],'pending')
   if row['actor']=='ossuary_physician':self.assertEqual(m['artReview'],'pending_low_resolution')
if __name__=='__main__':unittest.main()

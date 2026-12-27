"""Check the merged batch's source contracts without treating pending art as complete."""
import hashlib, importlib.util, unittest
from pathlib import Path
F=Path(__file__).resolve().parents[1]/'tools/battle-assets/characters'
spec=importlib.util.spec_from_file_location('reuse',F/'reuse_rig.py');r=importlib.util.module_from_spec(spec);spec.loader.exec_module(r)
P=F.parent/'candidates/DEV1198-batch-plan.json'
class BatchPlan(unittest.TestCase):
 def test_scope_and_pending_state(self):
  plan=r.read(P); rows={a['id']:a for a in r.read(F/'catalog.json')['actors']}
  self.assertEqual(plan['baseCatalogSHA256'],hashlib.sha256((F/'catalog.json').read_bytes()).hexdigest());self.assertEqual(plan['mergedStages'],['DEV1196','DEV1197','DEV1198']);self.assertEqual([x['actor'] for x in plan['roles']],['crimson_sealer','crimson_executor','ember_axe_hunter','ember_marksman','ember_technician','ossuary_physician'])
  for x in plan['roles']:
   a=rows[x['actor']];self.assertEqual((a['conceptReview'],a['static'],a['rig'],a['runtime'],a['templateId']),('pending','missing','missing','unregistered',None));self.assertFalse((F/x['actor']).exists());self.assertEqual(a['visualRole'],x['visualRole']);self.assertEqual(x['requirements']['newTracks'],0)
   if x['candidate']:
    m=r.read(F.parent/'candidates'/x['candidate']/'candidate_manifest.json');self.assertEqual(m['actor'],x['actor']);self.assertEqual(m['animationSHA256'],x['animationSHA256']);self.assertEqual(x['productionStatus'],'offline_candidate_not_applied')
   else:self.assertEqual(x['productionStatus'],'awaiting_independent_art')
  self.assertEqual(sum(x['candidate'] is not None for x in plan['roles']),1)
 def test_all_six_donor_contracts(self):
  for x in r.read(P)['roles']:
   a=r.donor_for(x['donor']);self.assertEqual(r.digest(a['animations']),x['animationSHA256']);self.assertEqual([{'name':b['name'],'parent':b.get('parent')} for b in a['bones']],x['bones']);self.assertIn(x['weaponBone'],{b['name'] for b in a['bones']});self.assertEqual([{'name':s['name'],'bone':s['bone']} for s in a['slots']],x['donorSlots']);frames={n:len(r.c.sample(a['bones'],a['slots'],m['bones'],m['duration'],m['steps'])['frames']) for n,m in a['animations'].items()};self.assertEqual(frames,x['expectedFrameCounts']);self.assertEqual(sum(frames.values()),x['expectedFrames']);self.assertEqual(len(frames),16)
if __name__=='__main__':unittest.main()

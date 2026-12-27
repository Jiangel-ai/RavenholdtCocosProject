import unittest,sys,json,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'tools/battle-assets/characters'))
import audit_dev1209 as a
import import_dev1208 as old
class Authority(unittest.TestCase):
    @classmethod
    def setUpClass(cls): cls.report=a.audit(ROOT)
    def test_actual_inventory(self):
        r=self.report; self.assertEqual(len(r['units']),23);self.assertEqual(len(r['packHashes']),4);self.assertEqual(len(r['actors']),28);self.assertEqual(r['rawVerified'],601);self.assertEqual(r['bindingCandidates'],[])
    def test_all_blocked_without_native_evidence(self):
        self.assertTrue(all(not x['bindingEligible'] and 'native_render_and_authority_signoff_required' in x['blockers'] for x in self.report['actors']))
    def test_wrong_identity_rejected(self):
        app=old.read(ROOT/old.APPROVAL);row=app['actors'][0];row.update(templateId='guardian',conceptApproved=True,visualApproved=True,creatorImported=True,initialFacing=1,reviewNote='test only')
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'approval.json';p.write_text(json.dumps(app));r=a.audit(ROOT,p)
        self.assertIn('authority_identity_name_mismatch',r['actors'][0]['blockers']);self.assertIn('identity_name_not_exact',r['actors'][0]['blockers']);self.assertEqual(r['bindingCandidates'],[])
    def test_hash_is_canonical(self): self.assertEqual(a.digest({'a':1,'b':2}),a.digest({'b':2,'a':1}));self.assertNotEqual(a.digest({'a':1}),a.digest({'a':2}))
if __name__=='__main__':unittest.main()

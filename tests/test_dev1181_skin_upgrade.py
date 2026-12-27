"""Real Morn resource fixture in isolation; never publish it as Serin art."""
import copy, importlib.util, json, shutil, tempfile, unittest
from pathlib import Path
from PIL import Image
F=Path(__file__).resolve().parents[1]/'tools/battle-assets/characters'
spec=importlib.util.spec_from_file_location('upgrade',F/'stage_skin_upgrade.py');u=importlib.util.module_from_spec(spec);spec.loader.exec_module(u)
class Upgrade(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup);self.w=Path(self.tmp.name)
        self.src=F/'morn/portrait_source.png';d=F/'morn/rig_draft';self.parts=self.w/'parts';self.parts.mkdir()
        # Rename visible Morn attachments to match Serin's existing slot contract.
        # This fixture is unrelated art for a numerical test, never a visual deliverable.
        rename={'staff':'book','pack':'satchel'};rn=lambda n:rename.get(n,n)
        for p in d.glob('*.png'):shutil.copyfile(p,self.parts/(rn(p.stem)+'.png'))
        self.g=u.read(d/'reuse_geometry.json')
        for s in self.g['slots']:s['name']=rn(s['name'])
        self.g['jointPairs']=[[rn(n) for n in pair] for pair in self.g['jointPairs']]
        self.geom=self.w/'geometry.json';u.write(self.geom,self.g)
        self.r=u.read(d/'part_review.json')
        for k in ('ownedPixels','approximateFillPixels'):self.r[k]={rn(n):v for n,v in self.r[k].items()}
        self.report=self.w/'report.json';u.write(self.report,self.r)
        self.out=self.w/'candidate'
    def run_stage(self,**kw):
        args=dict(actor='serin',source=self.src,geometry=self.geom,parts=self.parts,part_review=self.report,foot_x=502,avatar_box=(360,0,680,320),output=self.out,description='TEST FIXTURE ONLY; Morn art, not Serin')
        args.update(kw);return u.stage(**args)
    def test_staging_real_fixture_preserves_old_and_donor(self):
        base=u.tree_hashes(F/'serin');catalog=u.sha(F/'catalog.json');m=self.run_stage();self.assertEqual(u.tree_hashes(F/'serin'),base);self.assertEqual(u.sha(F/'catalog.json'),catalog)
        self.assertEqual(m['status'],'offline_candidate_not_applied');self.assertEqual(m['baseFiles'],base);self.assertEqual(m['candidateFiles'],u.tree_hashes(self.out/'serin'));self.assertEqual(m['metrics']['frames'],296);self.assertEqual(m['metrics']['motions'],16);self.assertEqual(m['artReview'],'pending');self.assertEqual(m['runtime'],'unregistered');self.assertIn('concept_extract.png',m['obsoleteFiles']);self.assertEqual(u.sha(self.out/'serin/portrait_source.png'),u.sha(self.src))
        old=u.read(F/'serin/rig_draft/motions.json')['actors'][0];new=u.read(self.out/'serin/rig_draft/motions.json')['actors'][0];self.assertEqual(old['animations'],new['animations'])
        with self.assertRaisesRegex(ValueError,'new directory'):self.run_stage()
    def test_rejects_wrong_source_and_bad_coverage(self):
        bad=self.w/'board.png';Image.new('RGBA',(1536,1024)).save(bad)
        with self.assertRaisesRegex(ValueError,'RGBA PNG'):self.run_stage(source=bad)
        with self.assertRaisesRegex(ValueError,'unchanged'):self.run_stage(source=F/'serin/portrait_source.png')
        self.r['sourceVisiblePixels']+=1;u.write(self.report,self.r)
        with self.assertRaisesRegex(ValueError,'coverage report/source'):self.run_stage()
        self.assertFalse(self.out.exists())
    def test_rejects_changed_attachment_and_runtime_target(self):
        with self.assertRaisesRegex(ValueError,'existing approved offline draft'):self.run_stage(actor='missing_actor')
        self.g['slots'][0]['bone']='head';u.write(self.geom,self.g)
        with self.assertRaisesRegex(ValueError,'attachment bones'):self.run_stage()
        self.assertFalse(self.out.exists())
if __name__=='__main__':unittest.main()

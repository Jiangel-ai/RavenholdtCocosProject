import sys,unittest,tempfile,json
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tools/battle-assets/characters'))
import prepare_dev1215_native as m
class NativePreflight(unittest.TestCase):
    def test_real_contract(self):
        r,c=m.inspect(m.ROOT);self.assertEqual(r['rawVerified'],601);self.assertEqual(r['pngVerified'],573);self.assertEqual(len(c),28);self.assertEqual(sum(len(a['parts']) for a in c),489);self.assertFalse(r['nativeRenderVerified']);self.assertEqual(r['bindingCandidates'],[])
        self.assertEqual(sum(bool(a['authorityExactMatches']) for a in r['actors']),0)
    def test_meta_structure_and_size(self):
        with tempfile.TemporaryDirectory() as t:
            p=Path(t)/'part.png';u='e32d03f4-68b9-48b9-ae51-83177ae2a94c';f=u+'@f9941';v={'uuid':u,'imported':True,'importer':'image','subMetas':{'f9941':{'uuid':f,'imported':True,'importer':'sprite-frame','name':'spriteFrame','userData':{'rawWidth':120,'rawHeight':200}}}};mp=p.with_name('part.png.meta')
            self.assertEqual(m.inspect_meta(p,'image',[120,200],{},{}),['metadata_missing']);self.assertEqual(m.inspect_meta(p,'image',[120,200],{mp:v},{u:1,f:1}),[])
            self.assertIn('sprite_frame_source_size_mismatch',m.inspect_meta(p,'image',[121,200],{mp:v},{u:1,f:1}));self.assertIn('uuid_collision',m.inspect_meta(p,'image',[120,200],{mp:v},{u:2,f:1}));self.assertIn('sprite_frame_uuid_or_import_invalid',m.inspect_meta(p,'image',[120,200],{mp:v},{u:1,f:2}));v['imported']=False;self.assertIn('not_imported',m.inspect_meta(p,'image',[120,200],{mp:v},{u:1,f:1}))
    def test_intake_not_approved(self):
        r=m.base.read(m.ROOT/m.OUT/'review_intake.json');self.assertEqual(len(r['actors']),28);self.assertTrue(all(a['decision']=='pending' and a['unitDefinition'] is None and a['confirmedUse'] is None for a in r['actors']));self.assertEqual(sum(a['suggestedUse']=='story_display_candidate' for a in r['actors']),2)
if __name__=='__main__':unittest.main()

import unittest,tempfile,struct,zlib
from pathlib import Path
from audit_assets import ROOT, png_info, scan
class ArtAuditTests(unittest.TestCase):
    def test_actual(self):
        s,rows,actors,refs,chapters,maps=scan(ROOT)
        self.assertEqual((s['actors'],s['motions'],s['rig_contract_pass']),(28,448,28));self.assertEqual(s['parts_expected'],492);self.assertEqual(s['mainline_sections'],42);self.assertEqual(s['compiled_offline'],7);self.assertEqual(s['script_bound'],7);self.assertEqual(s['nonempty_scripts'],s['script_bound']);self.assertEqual(len(rows),s['media_actual']+s['media_missing']);self.assertFalse(s['issues']);self.assertFalse(s['png_invalid']);self.assertTrue(all(r['creator_visual']=='not_run' for r in actors))
    def test_corrupt_png(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'broken.png';p.write_bytes(b'not png')
            with self.assertRaises(AssertionError):png_info(p)
    def test_png_dims(self):
        p=ROOT/'assets/resources/battle-maps/story-0-1/background-hd.png';self.assertEqual(png_info(p),(1536,1024))
if __name__=='__main__':unittest.main()

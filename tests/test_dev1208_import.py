"""Real payload integration tests. Set DEV1208_PAYLOAD to extracted DEV1207 HD payload."""
import importlib.util, json, os, shutil, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('imp1208',ROOT/'tools/battle-assets/characters/import_dev1208.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class ImportTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.payload=Path(os.environ['DEV1208_PAYLOAD']).resolve()
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup);self.root=Path(self.tmp.name)/'project';self.root.mkdir()
        for rel in (m.MANIFEST,m.APPROVAL):
            dest=self.root/rel;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(ROOT/rel,dest)
        shutil.copytree(ROOT/'assets/resources/v11packs',self.root/'assets/resources/v11packs')
        self.base=self.root/'assets/resources';self.legacy=self.base/'ravenholdt/battle-art/actor/lorn.png';self.legacy.parent.mkdir(parents=True);shutil.copyfile(ROOT/'assets/resources/ravenholdt/battle-art/actor/lorn.png',self.legacy)
        self.original=m.sha(self.legacy);self.files=m.contract(self.root)[1];self.rel=next(iter(self.files));self.target=self.base/self.rel
    def test_install_audit_rollback(self):
        self.assertEqual(len(m.preflight(self.root,self.payload)),601)
        self.assertEqual(m.install(self.root,self.payload)['installed'],601)
        audit=m.audit(self.root);self.assertEqual((audit['rawVerified'],audit['metadataVerified'],len(audit['bindingCandidates'])),(601,0,0))
        self.assertEqual(audit['distinctTemplateIds'],23)
        self.assertTrue(all(not a['exactIdMatches'] for a in audit['actors']))
        with self.assertRaises(ValueError):m.install(self.root,self.payload)
        self.assertEqual(m.rollback(self.root)['removed'],601);self.assertEqual(m.sha(self.legacy),self.original)
        self.assertFalse((self.root/m.JOURNAL).exists());self.assertFalse(self.target.exists())
    def test_collision_no_writes(self):
        self.target.parent.mkdir(parents=True,exist_ok=True);self.target.write_bytes(b'collision')
        with self.assertRaisesRegex(ValueError,'collision'):m.install(self.root,self.payload)
        self.assertEqual(self.target.read_bytes(),b'collision');self.assertFalse((self.root/m.JOURNAL).exists())
    def test_payload_manifest_tamper(self):
        bad=Path(self.tmp.name)/'bad';bad.mkdir();(bad/'registration_manifest.json').write_text('{}')
        with self.assertRaisesRegex(ValueError,'manifest'):m.install(self.root,bad)
        self.assertFalse(self.target.exists())
    def test_edited_file_blocks_rollback(self):
        m.install(self.root,self.payload);self.target.write_bytes(b'edited')
        with self.assertRaisesRegex(ValueError,'rollback blocked'):m.rollback(self.root)
        self.assertEqual(sum((self.base/p).exists() for p in self.files),601)
    def test_existing_meta_blocks_rollback(self):
        m.install(self.root,self.payload);meta=self.target.with_name(self.target.name+'.meta');shutil.copyfile(ROOT/'assets/resources/ravenholdt/battle-art/actor/lorn.png.meta',meta)
        with self.assertRaisesRegex(ValueError,'rollback blocked'):m.rollback(self.root)
        self.assertTrue(meta.exists());self.assertEqual(sum((self.base/p).exists() for p in self.files),601)
    def test_untrusted_mapping_stays_blocked(self):
        m.install(self.root,self.payload);ap=m.read(self.root/m.APPROVAL);ap['actors'][0].update(templateId='rh.lorn',conceptApproved=True,visualApproved=True,creatorImported=True,initialFacing=1,reviewNote='test fixture only');ap['actors'][1].update(templateId='fixture.dev1208.fake',conceptApproved=True,visualApproved=True,creatorImported=True,initialFacing=1,reviewNote='test fixture only')
        f=self.root/'approval.json';f.write_text(json.dumps(ap));a=m.audit(self.root,f);self.assertEqual(a['bindingCandidates'],[]);self.assertIn('authority_id_invalid_or_reserved',a['actors'][0]['blockers']);self.assertIn('creator_metadata_pending',a['actors'][1]['blockers'])
    def test_copy_failure_reverts(self):
        original=m.shutil.copyfileobj
        def fail(inp,out,*args,**kwargs):
            if out.name.endswith('rig.json'):raise OSError('simulated copy failure')
            return original(inp,out,*args,**kwargs)
        with patch.object(m.shutil,'copyfileobj',side_effect=fail):
            with self.assertRaises(OSError):m.install(self.root,self.payload)
        self.assertEqual(sum((self.base/p).exists() for p in self.files),0);self.assertFalse((self.root/m.JOURNAL).exists())
    def test_path_escape_rejected(self):
        with self.assertRaises(ValueError):m.safe(self.base,'../outside.png')
        (self.base/'linked').symlink_to(self.root,target_is_directory=True)
        with self.assertRaises(ValueError):m.safe(self.base,'linked/file.png')
if __name__=='__main__':unittest.main()

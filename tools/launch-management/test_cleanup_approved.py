import tempfile
import unittest
import zipfile
from pathlib import Path
from cleanup_approved import (DIRS, FILES, MANIFEST, scan, digest, apply,
                              restore, root_check, verify_backup, create_backup)

class CleanupTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.base = Path(self.tmp.name)
        self.root = self.base / 'project'; self.root.mkdir()
        for p in ('project.json', 'package.json', FILES[0][:-1], '.story-studio/draft.json', 'tests/keep.js', 'tests/other-cache/keep.pyc', 'assets/keep.png', *FILES, *(d+'/sample' for d in DIRS)):
            f = self.root / p; f.parent.mkdir(parents=True, exist_ok=True); f.write_bytes(p.encode())
        self.backup = self.base / 'backup.zip'
    def test_plan_readonly(self):
        root_check(self.root)
        m=scan(self.root); self.assertEqual(len(m['files']),len(DIRS)+len(FILES)); self.assertFalse(self.backup.exists())
    def test_backup_cleanup_restore(self):
        m=scan(self.root); result=apply(self.root,self.backup,digest(m)); self.assertEqual(result['files'],len(DIRS)+len(FILES))
        self.assertEqual(verify_backup(self.backup),m); self.assertFalse(scan(self.root)['files'])
        for p in ('.story-studio/draft.json','tests/keep.js','tests/other-cache/keep.pyc','assets/keep.png',FILES[0][:-1]):
            self.assertEqual((self.root/p).read_bytes(),p.encode())
        restore(self.root,self.backup); self.assertEqual(scan(self.root),m)
    def test_unapproved_sibling_preserved(self):
        p=self.root / "tests/.build-other/keep.js"; p.parent.mkdir(); p.write_bytes(b"keep")
        m=scan(self.root); apply(self.root,self.backup,digest(m)); self.assertEqual(p.read_bytes(),b"keep")
    def test_changed_plan_rejected(self):
        m=scan(self.root); (self.root/'temp/sample').write_bytes(b'changed')
        with self.assertRaises(ValueError):apply(self.root,self.backup,digest(m))
        self.assertFalse(self.backup.exists());self.assertTrue((self.root/'temp/sample').exists())
    def test_inside_backup_rejected(self):
        m=scan(self.root)
        with self.assertRaises(ValueError):apply(self.root,self.root/'bad.zip',digest(m))
        self.assertEqual(scan(self.root),m)
    def test_existing_backup_not_overwritten(self):
        m=scan(self.root);self.backup.write_bytes(b'previous')
        with self.assertRaises(FileExistsError):apply(self.root,self.backup,digest(m))
        self.assertEqual(self.backup.read_bytes(),b'previous');self.assertEqual(scan(self.root),m)
    def test_restore_conflict(self):
        m=scan(self.root);apply(self.root,self.backup,digest(m));p=self.root/FILES[0];p.write_bytes(b'new')
        with self.assertRaises(ValueError):restore(self.root,self.backup)
        self.assertEqual(p.read_bytes(),b'new');self.assertFalse((self.root/'temp').exists())
    def test_symlink_rejected(self):
        p=self.root/'temp/link'
        try:p.symlink_to(self.base, target_is_directory=True)
        except (OSError,NotImplementedError):self.skipTest('symlinks unavailable')
        with self.assertRaises(ValueError):scan(self.root)
    def test_unexpected_zip_member_rejected(self):
        m=scan(self.root);create_backup(self.root,self.backup,m)
        with zipfile.ZipFile(self.backup,'a') as z:z.writestr('../escape',b'bad')
        with self.assertRaises(ValueError):verify_backup(self.backup)
if __name__=='__main__':unittest.main()

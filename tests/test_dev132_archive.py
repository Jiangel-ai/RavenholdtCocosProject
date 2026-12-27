import hashlib, importlib.util, json, subprocess, tempfile, unittest, zipfile
from pathlib import Path
from server.src.online.runtime_fingerprint import legacy_engine_digest

ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('legacy_archive',ROOT/'tools/runtime-archive.py')
archive=importlib.util.module_from_spec(spec);spec.loader.exec_module(archive)
PACK=ROOT/'assets/resources/v11packs/story-dev113-approved.json'
GOLD=json.loads((ROOT/'tests/fixtures/dev132-campaign-commands.json').read_text())
CURRENT=json.loads((ROOT/'tools/engineering/runtime-current-dev1143.json').read_text())

def archived_id(manifest, runner):
    return next(h for h,row in manifest['engineIds'].items() if row['runner']=='server/src/battle/'+runner and row['pathStyle']=='posix')

def digest(p):return hashlib.sha256(p.read_bytes()).hexdigest()

class ArchiveTests(unittest.TestCase):
    def test_manifest_and_live_fingerprints(self):
        m=archive.verify()
        self.assertEqual(len(m['files']),59)
        historical=ROOT/'reference/RH35_DEV133_DOCS/runtime-baseline.json'
        self.assertEqual(digest(historical),CURRENT['historicalBaselineSha256'])
        expected=json.loads(historical.read_text())['tests/.build/assets/scripts']
        with zipfile.ZipFile(archive.ARCHIVE) as z:
            for name,sha in expected.items():
                self.assertEqual(hashlib.sha256(z.read('tests/.build/assets/scripts/'+name)).hexdigest(),sha,name)
        for f,training in [('replay_v11.js',False),('replay_dev112.js',False),('replay_dev113p.js',True)]:
            path=ROOT/'server/src/battle'/f
            h=legacy_engine_digest(ROOT,path,training=training)
            self.assertIn(h,CURRENT['engineIds'])
            self.assertEqual(CURRENT['engineIds'][h]['runner'],'server/src/battle/'+f)
            self.assertNotIn(h,m['engineIds'])
            self.assertIn(archived_id(m,f),m['engineIds'])
    def test_two_campaigns_equal_to_live(self):
        runner=ROOT/'server/src/battle/replay_dev112.js'
        h=archived_id(archive.verify(),'replay_dev112.js')
        for label,sid in [('story01','story.0-1'),('story02','story.0-2')]:
            data={'contentPath':str(PACK),'scenarioId':sid,'commands':GOLD[label]['commands']}
            expected=json.loads(subprocess.check_output(['node',str(runner)],input=json.dumps(data).encode(),cwd=ROOT))
            result=archive.replay(h,data,digest(PACK))
            self.assertEqual(result,expected)
            self.assertEqual(result['outcome'],'victory')
            self.assertEqual(result['round'],GOLD[label]['round'])
    def test_invalid_hash_and_tamper(self):
        h=archived_id(archive.verify(),'replay_dev112.js')
        with self.assertRaisesRegex(ValueError,'UNKNOWN_ENGINE_FINGERPRINT'):
            archive.replay(legacy_engine_digest(ROOT,ROOT/'server/src/battle/replay_dev112.js'),{},'0'*64)
        with self.assertRaisesRegex(ValueError,'UNKNOWN_ENGINE_FINGERPRINT'):
            archive.replay('0'*64,{},'0'*64)
        with self.assertRaisesRegex(ValueError,'CONTENT_HASH_MISMATCH'):
            archive.replay(h,{'contentPath':str(PACK)},'0'*64)
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'bad.zip';p.write_bytes(archive.ARCHIVE.read_bytes()+b'changed')
            with self.assertRaisesRegex(ValueError,'ARCHIVE_HASH_MISMATCH'):archive.verify(p)
            m=archive.verify();m['engineIds']={};p=Path(d)/'bad.json';p.write_text(json.dumps(m))
            with self.assertRaisesRegex(ValueError,'ARCHIVE_ENGINE_FINGERPRINT_MISMATCH'):archive.verify(manifest=p)

if __name__=='__main__':unittest.main()

import importlib.util,unittest
from pathlib import Path
from unittest.mock import patch
import tempfile,json,hashlib,zipfile
HERE=Path(__file__).resolve().parent

def module(name,file):
    s=importlib.util.spec_from_file_location(name,HERE/file);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
G=module('gate','gate.py');P=module('patcher','apply-cache-aware-patch.py');V=module('verify_runtime','verify-runtime.py')
class TestGates(unittest.TestCase):
    def test_tier_order_and_unique_steps(self):
        b,q,f,r=[G.commands(x) for x in ('build','quick','full','release')]
        self.assertEqual(q[:len(b)],b);self.assertEqual(f[:len(q)],q);self.assertEqual(r[:len(f)],f)
        self.assertEqual(len({x[0] for x in r}),len(r));self.assertEqual(len([x for x in r if x[0]=='core-build']),1)
        self.assertTrue(all('publish:tilemap' not in ' '.join(x[1]) for x in r))
    def test_current_runtime_guard_rejects_drift_and_historical_tamper(self):
        with tempfile.TemporaryDirectory() as t:
            root=Path(t); history=root/'historical.json';history.write_text('{}');current=root/'current.json'
            folder=root/'assets/scripts/Battle/Engine/V11';folder.mkdir(parents=True);source=folder/'a.ts';source.write_text('source')
            runner=root/'runner.js';runner.write_text('runner');build=root/'build';build.mkdir();output=build/'a.js';output.write_text('build')
            manifest={'schemaVersion':1,'profile':'DEV1143_OPERATOR_CURRENT','compiler':'5.8.2','historicalBaselineSha256':V.sha(history),'sourceFiles':{source.relative_to(root).as_posix():V.sha(source)},'runnerFiles':{'runner.js':V.sha(runner)},'builds':{'build':{'a.js':V.sha(output)}}}
            current.write_text(json.dumps(manifest))
            with patch.multiple(V,ROOT=root,HISTORY=history,CURRENT=current):
                V.verify('current')
                output.write_text('changed')
                with self.assertRaisesRegex(SystemExit,'build: mismatch'):V.verify('current')
                output.write_text('build');source.write_text('changed')
                with self.assertRaisesRegex(SystemExit,'current source: mismatch'):V.verify('current')
                source.write_text('source');runner.write_text('changed')
                with self.assertRaisesRegex(SystemExit,'current replay runners: mismatch'):V.verify('current')
                runner.write_text('runner');history.write_text('changed')
                with self.assertRaisesRegex(SystemExit,'HISTORICAL_BASELINE_CHANGED'):V.verify('current')
    def test_path_and_deletion_guards(self):
        with tempfile.TemporaryDirectory() as t:
            root=Path(t);(root/'package.json').write_text('{}');(root/'assets').mkdir();f=root/'assets/a';f.write_bytes(b'a')
            for rel in ('../bad','/bad','a\\b','C:bad'):self.assertRaises(ValueError,P.safe,root,rel)
            z=root/'patch.zip';row={'path':'assets/a','operation':'delete','beforeSha256':hashlib.sha256(b'a').hexdigest(),'afterSha256':None}
            with zipfile.ZipFile(z,'w') as a:a.writestr('PATCH_MANIFEST.json',json.dumps({'from':'DEV132','to':'DEV133','files':[row]}))
            self.assertRaises(ValueError,P.apply,root,z);self.assertEqual(f.read_bytes(),b'a')
    def test_no_write_before_all_hashes_match(self):
        with tempfile.TemporaryDirectory() as t:
            root=Path(t);(root/'package.json').write_bytes(b'{}');(root/'library').mkdir();f=root/'library/a';f.write_bytes(b'changed')
            rows=[{'path':'package.json','operation':'modify','beforeSha256':P.sha(b'{}'),'afterSha256':P.sha(b'{"a":1}')},{'path':'library/a','operation':'delete','beforeSha256':P.sha(b'original'),'afterSha256':None}]
            z=root/'p.zip'
            with zipfile.ZipFile(z,'w') as a:a.writestr('PATCH_MANIFEST.json',json.dumps({'from':'DEV132','to':'DEV133','files':rows}));a.writestr('RavenholdtCocosProject1/package.json',b'{"a":1}')
            self.assertRaises(ValueError,P.apply,root,z);self.assertEqual((root/'package.json').read_bytes(),b'{}');self.assertEqual(f.read_bytes(),b'changed')
if __name__=='__main__':unittest.main(verbosity=2)

import json,tempfile,unittest
from pathlib import Path
import release_evidence as e
from server.src.online import managed_release as m

class EvidenceTests(unittest.TestCase):
    def setUp(self):
        t=tempfile.TemporaryDirectory();self.addCleanup(t.cleanup);self.root=Path(t.name).resolve();self.src=self.root/'source';self.src.mkdir()
        for n in m.INPUTS:
            p=self.src/n
            if n.endswith('.json'):p.write_text('{}')
            else:p.mkdir();(p/'fixture.txt').write_text(n)
        self.pin=m.keygen(self.root/'keys');self.pub=self.root/'keys/signing.pub';self.key=self.root/'keys/signing.key';self.manifest=self.root/'signed.json';self.release=m.sign('test','cn','identity',self.key,self.manifest,self.src);self.ci=self.root/'ci';self.ci.mkdir(mode=0o700);self.out=self.root/'evidence'
        self.report={'schemaVersion':1,'productionApproved':False,'deploymentPerformed':False,'complete':True,'allChecksPassed':False,'checks':[]}
        for n in sorted(e.REQUIRED):
            if n in ('production-runtime','signed-mobile-build','cdn-and-monitoring'):row={'id':n,'status':'not_run'}
            elif n=='locked-compiler':row={'id':n,'status':'blocked'}
            else:
                row={'id':n,'status':'fail' if n=='strict-resource-audit' else 'pass','exitCode':1 if n=='strict-resource-audit' else 0,'log':n+'.log'};(self.ci/row['log']).write_text('fixture only')
            self.report['checks'].append(row)
        self.save()
    def save(self): (self.ci/'report.json').write_text(json.dumps(self.report))
    def seal(self):return e.seal(self.out,self.manifest,self.pub,self.pin,self.key,self.ci,root=self.src)
    def verify(self):return e.verify(self.out,self.pub,self.pin,root=self.src)
    def test_round_trip_preserves_failed_gates(self):
        p=self.seal();self.assertEqual(p,self.verify());self.assertEqual(p['releaseSha256'],self.release);self.assertEqual(p['counts']['fail'],1);self.assertFalse(p['productionApproved']);self.assertFalse(p['deploymentPerformed'])
    def test_tampered_log(self):
        self.seal();(self.out/'strict-resource-audit.log').write_text('changed')
        with self.assertRaises(ValueError):self.verify()
    def test_changed_source(self):
        self.seal();(self.src/'assets/fixture.txt').write_text('changed')
        with self.assertRaises(ValueError):self.verify()
    def test_extra_file_and_no_overwrite(self):
        self.seal();with_extra=self.out/'extra';with_extra.write_text('x')
        with self.assertRaises(ValueError):self.verify()
        with self.assertRaises(FileExistsError):self.seal()
    def test_report_missing_gate(self):
        self.report['checks']=[x for x in self.report['checks'] if x['id']!='strict-resource-audit'];self.save()
        with self.assertRaises(ValueError):self.seal()
    def test_false_production_approval(self):
        self.report['productionApproved']=True;self.save()
        with self.assertRaises(ValueError):self.seal()
    def test_report_missing_log(self):
        (self.ci/'managed-boundary.log').unlink()
        with self.assertRaises((ValueError,FileNotFoundError)):self.seal()
    def test_wrong_signing_key(self):
        m.keygen(self.root/'wrong');self.key=self.root/'wrong/signing.key'
        with self.assertRaises(ValueError):self.seal()
    def test_external_gate_cannot_be_pass(self):
        row=next(x for x in self.report['checks'] if x['id']=='production-runtime');row.update(status='pass',exitCode=0,log='production-runtime.log');(self.ci/row['log']).write_text('invalid');self.save()
        with self.assertRaises(ValueError):self.seal()
    def test_wrong_public_pin(self):
        self.seal()
        with self.assertRaises(ValueError):e.verify(self.out,self.pub,'0'*64,root=self.src)
if __name__=='__main__':unittest.main()

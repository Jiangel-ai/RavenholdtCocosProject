import hashlib,tempfile,unittest,zipfile
from pathlib import Path
from verify_integration import chain, verify, verify_patch
from manage import ROOT

H=lambda b: hashlib.sha256(b).hexdigest()
def row(path,before,after):return dict(path=path,before=before,after=after)
def drow(path,before):return dict(path=path,before=before,deleted=True)
def patch(order,task,*rows):return dict(order=order,taskId=task,files=list(rows))
class IntegrationTests(unittest.TestCase):
    def test_real_candidate(self):self.assertEqual(verify(ROOT)['result'],'candidate_integrity_ok')
    def test_sequential_overlap(self):
        a,b,c=map(H,(b'a',b'b',b'c'));self.assertEqual(chain({'x':a},[patch(10,'A',row('x',a,b)),patch(11,'B',row('x',b,c))]),{'x':c})
    def test_bad_prior(self):
        with self.assertRaises(ValueError):chain({'x':H(b'a')},[patch(10,'A',row('x',None,H(b'b')))])
    def test_order(self):
        with self.assertRaises(ValueError):chain({},[patch(10,'A'),patch(12,'B')])
    def test_duplicate_task(self):
        with self.assertRaises(ValueError):chain({},[patch(10,'A'),patch(11,'A')])
    def test_invalid_path(self):
        with self.assertRaises(ValueError):chain({},[patch(10,'A',row('../x',None,H(b'a')))])
    def test_duplicate_case(self):
        with self.assertRaises(ValueError):chain({},[patch(10,'A',row('x',None,H(b'a')),row('X',None,H(b'b')))])
    def test_archive_tampering(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'a.zip';
            with zipfile.ZipFile(p,'w') as z:z.writestr('x',b'a')
            e=dict(sha256=H(p.read_bytes()),files=[row('x',None,H(b'a'))]);verify_patch(p,e)
            e['files'][0]['after']=H(b'b')
            with self.assertRaises(ValueError):verify_patch(p,e)
            e['sha256']=H(b'wrong')
            with self.assertRaises(ValueError):verify_patch(p,e)
    def test_deletion_replay(self):
        a,b,c=map(H,(b'a',b'b',b'c'));self.assertEqual(chain({'x':a,'y':b},[patch(10,'A',drow('x',a)),patch(11,'B',row('y',b,c))]),{'y':c})
    def test_deletion_null_after(self):
        a=H(b'a');self.assertEqual(chain({'x':a},[patch(10,'A',dict(path='x',before=a,after=None,deleted=True))]),{})
    def test_deletion_missing_path(self):
        a=H(b'a')
        with self.assertRaises(ValueError):chain({'y':a},[patch(10,'A',drow('x',a))])
        with self.assertRaises(ValueError):chain({},[patch(10,'A',dict(path='x',before=None,deleted=True))])
    def test_deletion_prior_mismatch(self):
        a,b=map(H,(b'a',b'b'))
        with self.assertRaises(ValueError) as cm:chain({'x':a},[patch(10,'A',drow('x',b))])
        self.assertIn('x',str(cm.exception));self.assertIn('10',str(cm.exception))
    def test_deletion_contradiction(self):
        a,b=map(H,(b'a',b'b'))
        with self.assertRaises(ValueError):chain({'x':a},[patch(10,'A',dict(path='x',before=a,after=b,deleted=True))])
        with self.assertRaises(ValueError):chain({'x':a},[patch(10,'A',dict(path='x',before=a,after=b,deleted='yes'))])
        with self.assertRaises(ValueError):chain({'x':a},[patch(10,'A',dict(path='x',before=a,after=None))])
    def test_deletion_then_readd(self):
        a,b=map(H,(b'a',b'b'));self.assertEqual(chain({},[patch(10,'A',row('x',None,a)),patch(11,'B',drow('x',a)),patch(12,'C',row('x',None,b))]),{'x':b})
if __name__=='__main__':unittest.main()

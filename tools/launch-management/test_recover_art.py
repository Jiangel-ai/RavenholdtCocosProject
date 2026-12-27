import json, struct, tempfile, unittest, zipfile, zlib
from pathlib import Path
from recover_art import ROOT, digest, historical, png_size, scan

def png(value=0):
    def chunk(t,d):return struct.pack('>I',len(d))+t+d+struct.pack('>I',zlib.crc32(t+d)&0xffffffff)
    return b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',1,1,8,0,0,0,0))+chunk(b'IDAT',zlib.compress(bytes([0,value])))+chunk(b'IEND',b'')

class RecoveryTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup);self.root=Path(self.tmp.name);(self.root/'assets').mkdir();self.z=self.root/'backup.zip'
        self.uid='12345678-1234-1234-1234-123456789abc';self.path='assets/a.png';self.b=png();self.expected={self.path:(digest(self.b),(1,1))}
        (self.root/(self.path+'.meta')).write_text(json.dumps({'uuid':self.uid,'subMetas':{'x':{'uuid':self.uid+'@x','importer':'sprite-frame','userData':{'rawWidth':1,'rawHeight':1}}}}))
    def backup(self,data):
        with zipfile.ZipFile(self.z,'w') as z:z.writestr('library/12/'+self.uid+'.png',data)
    def run_scan(self,expected=None):return scan(self.root,self.z,self.expected if expected is None else expected)
    def test_exact(self):
        self.backup(self.b);rows,verified,candidates=self.run_scan();self.assertEqual(rows[0]['status'],'verified_recoverable');self.assertEqual(verified,{self.path:self.b});self.assertFalse(candidates);self.assertFalse((self.root/self.path).exists())
    def test_uuid_only(self):
        self.backup(self.b);rows,verified,candidates=self.run_scan({});self.assertEqual(rows[0]['status'],'cache_candidate');self.assertEqual(candidates,{self.path:self.b});self.assertFalse(verified)
    def test_wrong_hash(self):
        self.backup(png(1));rows,v,c=self.run_scan();self.assertEqual(rows[0]['status'],'unresolved');self.assertFalse(v or c)
    def test_existing_not_overwritten(self):
        self.backup(self.b);(self.root/self.path).write_bytes(png(1));rows,v,c=self.run_scan();self.assertEqual(rows[0]['status'],'blocked');self.assertFalse(v or c);self.assertEqual((self.root/self.path).read_bytes(),png(1))
    def test_crc(self):
        self.backup(self.b[:-1]+bytes([self.b[-1]^1]));rows,v,c=self.run_scan({});self.assertEqual(rows[0]['status'],'blocked');self.assertFalse(v or c)
    def test_dimension_mismatch(self):
        self.backup(self.b);rows,v,c=self.run_scan({self.path:(digest(self.b),(2,2))});self.assertEqual(rows[0]['status'],'blocked');self.assertFalse(v or c)
    def test_actual_history(self):
        self.assertGreaterEqual(len(historical(ROOT)),576)
    def test_png(self):
        self.assertEqual(png_size(self.b),(1,1));self.assertRaises(ValueError,png_size,self.b+b'junk')
if __name__=='__main__':unittest.main()

import importlib.util,json,shutil,tempfile,unittest,hashlib
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1];DOC=ROOT/'reference/RH35_DEV1161_SPINE_CANDIDATE_DOCS'
def load(n):
 s=importlib.util.spec_from_file_location(n,ROOT/'tools'/n);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
stage=load('stage-spine-candidates-dev1161.py')
class CandidateTest(unittest.TestCase):
 def test_files_and_contract(self):
  metrics=json.loads((DOC/'rig_metrics.json').read_text());reg=json.loads((DOC/'candidate_registry.json').read_text());prod=json.loads((ROOT/'reference/RH35_DEV1168_ANIMATION_DOCS/static_registry_dev1167.json').read_text());self.assertEqual(len(metrics),4)
  for row in metrics:
   h=row['hero'];d=DOC/'rigs'/h;data=json.loads((d/(h+'.json')).read_text());a=data['animations'];m=data['skins'][0]['attachments']['body']['body'];self.assertEqual(len(data['bones']),9);self.assertEqual(len(m['uvs'])//2,289);self.assertEqual(len(m['triangles'])//3,512);self.assertEqual(len(a),16);self.assertFalse(data.get('events'));self.assertNotIn('none',a)
   for name,v in a.items():self.assertNotIn('events',v);self.assertTrue(v['bones']);self.assertTrue(all(k in {b['name'] for b in data['bones']} for k in v['bones']))
   for f,digest in row['files'].items():self.assertEqual(hashlib.sha256((d/f).read_bytes()).hexdigest(),digest)
   self.assertEqual((d/(h+'.png')).read_bytes(),(ROOT/'assets/resources/ravenholdt/battle-art/actor'/ (h+'.png')).read_bytes());self.assertTrue(row['min_area_ratio']>0)
   cp=next(c for c in reg['characters'] if c['id']==h);op=next(c for c in prod['characters'] if c['id']==h);self.assertEqual(op['slots']['battle'],{'kind':'static'});self.assertEqual(set(cp['slots']['battle']['motions'].values()),set(a));self.assertEqual(cp['slots']['story'],op['slots']['story']);self.assertEqual(cp['slots']['detail'],op['slots']['detail'])
 def test_opt_in_and_rollback(self):
  with tempfile.TemporaryDirectory() as t:
   root=Path(t);shutil.copytree(DOC,root/'reference'/DOC.name);r=root/'assets/resources/story/character_presentations.json';r.parent.mkdir(parents=True);shutil.copyfile(ROOT/'reference/RH35_DEV1168_ANIMATION_DOCS/static_registry_dev1167.json',r);original=r.read_bytes();stage.operate(root,'stage',['lorn']);self.assertEqual(r.read_bytes(),original)
   with self.assertRaises(ValueError):stage.operate(root,'enable',['lorn'])
   with self.assertRaises(ValueError):stage.operate(root,'enable',['lorn'],True)
   d=root/'assets/resources/ravenholdt/battle-spine-dev1161/lorn';p=d/'lorn.png';old=p.read_bytes();p.write_bytes(b'tamper')
   with self.assertRaises(ValueError):stage.operate(root,'stage',['lorn'])
   p.write_bytes(old)
   # Fake editor metadata only for testing explicit activation, not shipped or native evidence.
   for f in list(d.iterdir()):f.with_name(f.name+'.meta').write_text(json.dumps({'uuid':'fake-'+f.name,'imported':True,'importer':'spine' if f.suffix=='.json' else 'image'}))
   stage.operate(root,'enable',['lorn'],True);data=json.loads(r.read_text());self.assertEqual(data['characters'][0]['slots']['battle']['kind'],'spine');self.assertEqual(data['characters'][1]['slots']['battle']['kind'],'static');stage.operate(root,'disable',['lorn']);self.assertEqual(json.loads(r.read_text()),json.loads(original))
if __name__=='__main__':unittest.main()

import json,pathlib,unittest,uuid,subprocess
ROOT=pathlib.Path(__file__).resolve().parents[1]
P=ROOT/'assets/resources/ravenholdt/ui/CollectionPanelFrameRH.prefab'
class TestFrame(unittest.TestCase):
 def test_structure(self):
  d=json.loads(P.read_text());self.assertEqual(d[0]['_name'],'CollectionPanelFrameRH')
  nodes=[v for v in d if v.get('__type__')=='cc.Node']
  self.assertEqual([v['_name'] for v in nodes],['CollectionPanelFrameRH','Frame','DecorTitle'])
  self.assertTrue(any(v.get('__type__')=='cc.Sprite' for v in d))
  self.assertTrue(any(v.get('__type__')=='cc.Label' for v in d))
  for obj in d:
   def visit(v):
    if isinstance(v,dict):
     if '__id__' in v:self.assertTrue(0<=v['__id__']<len(d))
     for child in v.values():visit(child)
    elif isinstance(v,list):
     for child in v:visit(child)
   visit(obj)
 def test_meta_and_generator(self):
  m=json.loads(P.with_suffix('.prefab.meta').read_text());uuid.UUID(m['uuid'])
  before=P.read_bytes();subprocess.run(['python','tools/generate_m38_panel_frame.py'],cwd=ROOT,check=True,capture_output=True)
  self.assertEqual(before,P.read_bytes())
 def test_no_duplicate_uuid(self):
  metas=list((ROOT/'assets').rglob('*.meta'))
  seen={}
  for p in metas:
   try:u=json.loads(p.read_text()).get('uuid')
   except Exception:continue
   if u:
    self.assertNotIn(u,seen,f'{p} duplicates {seen.get(u)}');seen[u]=p
if __name__=='__main__':unittest.main()

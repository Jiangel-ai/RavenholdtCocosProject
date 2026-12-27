"""Prefab serialization integrity only. Not an editor-rendering test."""
import json,pathlib,unittest
ROOT=pathlib.Path(__file__).resolve().parents[1]
class TestM36SafeAreaPrefab(unittest.TestCase):
 def test_nodes(self):
  p=ROOT/'assets/resources/ravenholdt/layout/ScreenUIRootRH.prefab'
  a=json.loads(p.read_text());self.assertEqual(a[0]['_name'],'ScreenUIRootRH')
  nodes={o['_name']:i for i,o in enumerate(a) if o.get('__type__')=='cc.Node'}
  for name in ['ScreenUIRootRH','SafeAreaRoot','TopHUD','LeftRail','RightRail','BottomDock','PanelHost','PopupHost','ToastHost']:
   self.assertIn(name,nodes)
  safe=a[nodes['SafeAreaRoot']]
  self.assertEqual(len(safe['_children']),7)
  self.assertEqual(safe['_parent']['__id__'],nodes['ScreenUIRootRH'])
 def test_references_and_uuid(self):
  p=ROOT/'assets/resources/ravenholdt/layout/ScreenUIRootRH.prefab'
  a=json.loads(p.read_text());ids=[]
  for i,o in enumerate(a):
   if o.get('__type__') in ('cc.PrefabInfo','cc.CompPrefabInfo'):ids.append(o['fileId'])
   def check(v):
    if isinstance(v,dict):
     if '__id__' in v:self.assertTrue(0<=v['__id__']<len(a),(i,v))
     for x in v.values():check(x)
    elif isinstance(v,list):
     for x in v:check(x)
   check(o)
  self.assertEqual(len(ids),len(set(ids)))
  self.assertEqual(json.loads(p.with_suffix('.prefab.meta').read_text())['uuid'],
                   '55af73e8-efc9-45bb-87cb-f112ae99d6b1')
 def test_source_prefabs_preserved(self):
  p=ROOT/'assets/resources/ravenholdt/ui/HeroCollectionChromeRH.prefab'
  self.assertEqual(json.loads(p.read_text())[0]['_name'],'HeroCollectionChromeRH')
if __name__=='__main__':unittest.main(verbosity=2)

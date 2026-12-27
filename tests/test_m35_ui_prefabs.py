"""Serialized Cocos prefab structural/UUID check. Does not claim editor rendering."""
import json,pathlib,unittest
ROOT=pathlib.Path(__file__).resolve().parents[1]
class TestM35Prefabs(unittest.TestCase):
    def test_seven_dock(self):
        p=ROOT/'assets/resources/fortress/prefabs/FortressDockSeven.prefab'
        a=json.loads(p.read_text());self.assertEqual(a[0]['_name'],'FortressDockSeven')
        nodes={x.get('_name'):x for x in a if x.get('__type__')=='cc.Node'}
        for key in ('collect','expedition','queue','shop','heroes','bag','more'):
            for prefix in ('Button_','Icon_','Glyph_','Text_'):self.assertIn(prefix+key,nodes)
        self.assertEqual(len(a[1]['_children']),7)
        self.assertEqual(json.loads(p.with_suffix('.prefab.meta').read_text())['uuid'],'40d39cb1-6271-4d88-83b7-1e8cb99a7a51')
    def test_collection_chrome(self):
        p=ROOT/'assets/resources/ravenholdt/ui/HeroCollectionChromeRH.prefab'
        a=json.loads(p.read_text());nodes={x.get('_name'):x for x in a if x.get('__type__')=='cc.Node'}
        for key in ('BackgroundRoot','TopHUD','BottomDock','HeaderTitle','GameName','Button_Close','Button_Home','Button_Heroes','Button_Bag'):
            self.assertIn(key,nodes)
    def test_all_refs_and_uuids(self):
        uuidset=[]
        for p in (ROOT/'assets/resources/fortress/prefabs/FortressDockSeven.prefab',
                  ROOT/'assets/resources/ravenholdt/ui/HeroCollectionChromeRH.prefab'):
            a=json.loads(p.read_text());ids=[]
            for i,o in enumerate(a):
                if o.get('__type__') in ('cc.PrefabInfo','cc.CompPrefabInfo'):ids.append(o['fileId'])
                def check(x):
                    if isinstance(x,dict):
                        if '__id__' in x:self.assertTrue(isinstance(x['__id__'],int) and 0<=x['__id__']<len(a),(p,i,x))
                        for v in x.values():check(v)
                    elif isinstance(x,list):
                        for v in x:check(v)
                check(o)
            self.assertEqual(len(ids),len(set(ids)))
            uuidset.append(json.loads(p.with_suffix('.prefab.meta').read_text())['uuid'])
        self.assertEqual(len(uuidset),len(set(uuidset)))
if __name__=='__main__':unittest.main(verbosity=2)

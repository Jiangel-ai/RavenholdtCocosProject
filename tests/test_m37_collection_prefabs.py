import json,pathlib,unittest
ROOT=pathlib.Path(__file__).resolve().parents[1]
DIR=ROOT/'assets/resources/ravenholdt/ui'
class CollectionPrefabTest(unittest.TestCase):
 def test_editor_owned_prefabs_and_uuid(self):
  uuids=set()
  for name,parts in {'HeroRosterCardRH':['Frame','Portrait','HeroName','HeroRarity','HeroLevel'],
                     'EquipmentTileRH':['Frame','ItemName','ItemLevel','ItemState'],
                     'SkillSlotRH':['Frame','SkillName','ActionLabel']}.items():
   raw=json.loads((DIR/(name+'.prefab')).read_text());meta=json.loads((DIR/(name+'.prefab.meta')).read_text())
   self.assertEqual(raw[1]['_name'],name)
   self.assertEqual(raw[0]['_name'],name)
   self.assertNotIn(meta['uuid'],uuids);uuids.add(meta['uuid'])
   names={o.get('_name') for o in raw if o.get('__type__')=='cc.Node'}
   self.assertTrue(set(parts).issubset(names))
   self.assertTrue(any(o.get('__type__')=='cc.Button' and o.get('node')=={'__id__':1} for o in raw))
   ids=[o['fileId'] for o in raw if o.get('__type__') in ('cc.PrefabInfo','cc.CompPrefabInfo')]
   self.assertEqual(len(ids),len(set(ids)))
   def check(v):
    if isinstance(v,dict):
     if '__id__' in v:self.assertTrue(0<=v['__id__']<len(raw))
     for x in v.values():check(x)
    elif isinstance(v,list):
     for x in v:check(x)
   for o in raw:check(o)
 def test_generator_is_deterministic(self):
  import subprocess,hashlib
  paths=[DIR/(name+'.prefab') for name in ('HeroRosterCardRH','EquipmentTileRH','SkillSlotRH')]
  before=[hashlib.sha256(p.read_bytes()).hexdigest() for p in paths]
  subprocess.run(['python',str(ROOT/'tools/generate_m37_collection_cards.py')],check=True,capture_output=True)
  after=[hashlib.sha256(p.read_bytes()).hexdigest() for p in paths]
  self.assertEqual(before,after)
if __name__=='__main__':unittest.main()

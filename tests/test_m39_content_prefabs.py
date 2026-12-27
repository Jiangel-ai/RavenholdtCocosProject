"""Structural checks for the five M3-9 editor-authored Cocos prefabs."""
import json,pathlib,subprocess,unittest,uuid
ROOT=pathlib.Path(__file__).resolve().parents[1]
UI=ROOT/'assets/resources/ravenholdt/ui'
NAMES=['HeroDetailContentRH','EquipmentDetailContentRH','EquipmentPickerContentRH',
       'SkillPickerContentRH','PotionModalContentRH']
REQUIRED={
 'HeroDetailContentRH':['HeroPortraitArt','HeroFullName','HeroElement','HeroExperience','ExperienceAdd',
                        'HeroEquipChange_0','HeroEquipChange_3','StatName_0','StatVal_3','HeroXPFill'],
 'EquipmentDetailContentRH':['EquipmentDetailName','EquipmentDetailStats','BagEquipToHero','BagUnequip','EquipmentTestEnhance'],
 'EquipmentPickerContentRH':['EquipmentPickerTitle','EquipmentChoice_0','EquipmentChoice_4','EquipmentPickerClose'],
 'SkillPickerContentRH':['SkillPickerTitle','SkillPick_0','SkillPick_5','SkillPickerClose'],
 'PotionModalContentRH':['PotionModalTitle','PotionTargetHero','PotionIncrement','PotionConfirm','PotionCancel']}
class TestM39ContentPrefabs(unittest.TestCase):
 def test_schema_and_bindings(self):
  for name in NAMES:
   with self.subTest(prefab=name):
    data=json.loads((UI/(name+'.prefab')).read_text(encoding='utf8'))
    self.assertEqual(data[0]['_name'],name)
    nodes=[x for x in data if x.get('__type__')=='cc.Node']
    self.assertEqual(nodes[0]['_name'],name)
    children=[data[r['__id__']]['_name'] for r in data[1]['_children']]
    self.assertEqual(len(children),len(set(children)))
    self.assertTrue(set(REQUIRED[name]).issubset(children))
    self.assertTrue(any(x.get('__type__')=='cc.Label' for x in data))
    self.assertTrue(any(x.get('__type__')=='cc.Button' for x in data))
    ids=[x['fileId'] for x in data if x.get('__type__') in ('cc.PrefabInfo','cc.CompPrefabInfo')]
    self.assertEqual(len(ids),len(set(ids)))
    for obj in data:
     def check(v):
      if isinstance(v,dict):
       if '__id__' in v:self.assertTrue(0<=v['__id__']<len(data))
       for child in v.values():check(child)
      elif isinstance(v,list):
       for child in v:check(child)
     check(obj)
    for child in children:
     entry=next(x for x in nodes if x['_name']==child)
     if child in ('PotionConfirm','PotionCancel','BagEquipToHero','EquipmentPickerClose','SkillPickerClose','ExperienceAdd'):
      self.assertTrue(any(data[c['__id__']]['__type__']=='cc.Button' for c in entry['_components']))
 def test_metadata_unique(self):
  seen={}
  for p in (ROOT/'assets').rglob('*.meta'):
   try:value=json.loads(p.read_text(encoding='utf8')).get('uuid')
   except (ValueError,UnicodeDecodeError):continue
   if value:
    uuid.UUID(value)
    self.assertNotIn(value,seen,f'{p} duplicates {seen.get(value)}')
    seen[value]=p
  for name in NAMES:self.assertIn(json.loads((UI/(name+'.prefab.meta')).read_text())['uuid'],seen)
 def test_generator_is_deterministic(self):
  before={name:(UI/(name+'.prefab')).read_bytes() for name in NAMES}
  result=subprocess.run(['python','tools/generate_m39_detail_prefabs.py'],cwd=ROOT,capture_output=True,text=True)
  self.assertEqual(result.returncode,0,result.stderr)
  for name in NAMES:self.assertEqual((UI/(name+'.prefab')).read_bytes(),before[name])
if __name__=='__main__':unittest.main()

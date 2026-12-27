import json,pathlib,subprocess,unittest
ROOT=pathlib.Path(__file__).resolve().parents[1]
UI=ROOT/'assets/resources/ravenholdt/ui'
class TestM310Prefabs(unittest.TestCase):
 def test_progress_prefab_complete(self):
  data=json.loads((UI/'HeroProgressContentRH.prefab').read_text())
  children={data[r['__id__']]['_name'] for r in data[1]['_children']}
  expected={'ProgressTitle','ProgressLevel','ProgressStars','ProgressStatsHeader',
            'ProgressFootnote','ProgressConfirm','ProgressClose'}
  for i in range(4):expected|={f'ProgressStatName_{i}',f'ProgressStatValue_{i}'}
  self.assertTrue(expected.issubset(children))
  ids=[o['fileId'] for o in data if o.get('__type__') in ('cc.PrefabInfo','cc.CompPrefabInfo')]
  self.assertEqual(len(ids),len(set(ids)))
  self.assertEqual(json.loads((UI/'HeroProgressContentRH.prefab.meta').read_text())['uuid'],
                   'a4e9a01a-3fa9-4ad5-9e09-311ce7f6d906')
 def test_hero_prefab_new_bindings(self):
  data=json.loads((UI/'HeroDetailContentRH.prefab').read_text())
  children={data[r['__id__']]['_name'] for r in data[1]['_children']}
  self.assertTrue({'HeroStarFragments','HeroStarUpgrade','HeroGrowthPreview'}.issubset(children))
 def test_generator_deterministic(self):
  before=(UI/'HeroProgressContentRH.prefab').read_bytes()
  run=subprocess.run(['python','tools/generate_m310_progress_prefab.py'],cwd=ROOT,capture_output=True,text=True)
  self.assertEqual(run.returncode,0,run.stderr)
  self.assertEqual((UI/'HeroProgressContentRH.prefab').read_bytes(),before)
if __name__=='__main__':unittest.main()

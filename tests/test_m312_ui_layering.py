"""Prefab draw order and button resource integrity, not a Cocos render test."""
import json,pathlib,unittest
ROOT=pathlib.Path(__file__).resolve().parents[1]
class TestM312UILayering(unittest.TestCase):
 def test_panel_behind_navigation(self):
  p=ROOT/'assets/resources/ravenholdt/layout/ScreenUIRootRH.prefab'
  a=json.loads(p.read_text());safe=next(x for x in a if x.get('_name')=='SafeAreaRoot')
  order=[a[r['__id__']]['_name'] for r in safe['_children']]
  self.assertLess(order.index('PanelHost'),order.index('TopHUD'))
  self.assertLess(order.index('PanelHost'),order.index('BottomDock'))
  self.assertLess(order.index('BottomDock'),order.index('PopupHost'))
  self.assertLess(order.index('PopupHost'),order.index('ToastHost'))
 def test_chrome_recovery_button(self):
  p=ROOT/'assets/resources/ravenholdt/ui/HeroCollectionChromeRH.prefab'
  a=json.loads(p.read_text());names={x.get('_name') for x in a if x.get('__type__')=='cc.Node'}
  self.assertTrue({'Button_Close','Button_Home','Button_ReleaseTestBattle','Text_ReleaseTestBattle'}.issubset(names))
  self.assertEqual(json.loads(p.with_suffix('.prefab.meta').read_text())['uuid'],'938fac67-fb2b-45f9-a2c0-8b9e9ad32364')
 def test_reproducible_generators(self):
  # Rebuilding the shared host must not mutate source UUIDs or output byte content.
  import subprocess,sys,hashlib
  paths=[ROOT/'assets/resources/ravenholdt/ui/HeroCollectionChromeRH.prefab',
         ROOT/'assets/resources/ravenholdt/layout/ScreenUIRootRH.prefab']
  before=[hashlib.sha256(p.read_bytes()).hexdigest() for p in paths]
  subprocess.run([sys.executable,str(ROOT/'tools/generate_m35_ui_prefabs.py')],cwd=ROOT,check=True,capture_output=True)
  subprocess.run([sys.executable,str(ROOT/'tools/generate_m36_safe_area_prefab.py')],cwd=ROOT,check=True,capture_output=True)
  self.assertEqual(before,[hashlib.sha256(p.read_bytes()).hexdigest() for p in paths])
if __name__=='__main__':unittest.main(verbosity=2)

import importlib.util
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
import xml.etree.ElementTree as ET

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'tools'))
from check_tiled_authoring_v11 import audit
from preview_tiled_battle_v11 import make_html
from export_tiled_battle_v11 import ExportError
TMX=ROOT/'assets/resources/battle-maps/v11-lab/v11-lab.tmx'
BASE=ROOT/'assets/resources/v11packs/playtest-tactical.json'

class AuthoringTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if not BASE.exists():raise unittest.SkipTest('Requires original V11 battle JSON in project')

    def copy_map(self, folder, fn):
        for f in TMX.parent.iterdir():
            if f.suffix in ('.tmx','.tsx','.png'):
                shutil.copy2(f,folder/f.name)
        path=folder/'v11-lab.tmx';tree=ET.parse(path)
        fn(tree.getroot());tree.write(path,encoding='utf-8',xml_declaration=True)
        return path

    def test_editor_template_passes(self):
        report=audit(TMX,BASE,'scenario.v11-lab')
        self.assertEqual(report['errors'],[])
        self.assertEqual(report['warnings'],[])
        self.assertEqual(report['counts'],{'blocked':2,'deployment':6,'units':4,'interactables':2})

    def test_marker_gid_is_enforced(self):
        with tempfile.TemporaryDirectory() as d:
            def change(root):
                layer=root.find("layer[@name='Collision']")
                layer.find('data').text=layer.find('data').text.replace('49','50',1)
            p=self.copy_map(Path(d),change)
            self.assertTrue(any('expected marker' in x for x in audit(p,BASE,'scenario.v11-lab')['errors']))

    def test_attached_interactable_must_move_with_unit(self):
        with tempfile.TemporaryDirectory() as d:
            def change(root):
                root.find("objectgroup[@name='UnitSpawn']/object[@name='marauder.1']").set('x','80')
            p=self.copy_map(Path(d),change)
            with self.assertRaisesRegex(ExportError, 'move both Points together'):
                audit(p,BASE,'scenario.v11-lab')

    def test_offcenter_point_is_warning(self):
        with tempfile.TemporaryDirectory() as d:
            def change(root):
                root.find("objectgroup[@name='UnitSpawn']/object[@name='marauder.1']").set('x','115.5')
            p=self.copy_map(Path(d),change)
            self.assertTrue(any('not at grid center' in x for x in audit(p,BASE,'scenario.v11-lab')['warnings']))

    def test_visible_logic_marker_warns(self):
        with tempfile.TemporaryDirectory() as d:
            def change(root):root.find("layer[@name='Collision']").set('visible','1')
            p=self.copy_map(Path(d),change)
            self.assertTrue(any('visible in Cocos' in x for x in audit(p,BASE,'scenario.v11-lab')['warnings']))

    def test_preview_is_offline_and_has_coords(self):
        html=make_html(TMX,BASE,'scenario.v11-lab')
        self.assertIn('v11-lab',html)
        self.assertIn('guardian.1',html)
        self.assertIn('marauder.1',html)
        self.assertEqual(html.count('class="cell"'),24)
        self.assertIn('type="checkbox"',html)

if __name__=='__main__':unittest.main()

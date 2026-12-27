"""Run with: python -m unittest discover -s tests -p 'test_tiled_battle_v11.py' -v"""
import copy
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
MODULE = ROOT / 'tools' / 'export_tiled_battle_v11.py'
spec = importlib.util.spec_from_file_location('export_tiled_battle_v11', MODULE)
exporter = importlib.util.module_from_spec(spec)
spec.loader.exec_module(exporter)
TMX = ROOT / 'assets/resources/battle-maps/v11-lab/v11-lab.tmx'
# Running in a complete Ravenholdt project OR in standalone patch test mode.
BASE = ROOT / 'assets/resources/v11packs/playtest-tactical.json'
if not BASE.exists():
    BASE = None


class TiledBattleExportTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if BASE is None:
            raise unittest.SkipTest('run from merged Cocos project with original playtest-tactical.json')
        cls.pack = json.loads(BASE.read_text(encoding='utf-8'))

    def make_file(self, root, mutate):
        tree = ET.parse(TMX)
        mutate(tree.getroot())
        p = root / 'test.tmx'
        tree.write(p, encoding='utf-8', xml_declaration=True)
        # keep TSX / PNG in same directory (the TMX contains a relative reference)
        for filename in ('tmw_desert_spacing.tsx','tmw_desert_spacing.png','editor_markers.tsx','editor_markers.png'):
            (root / filename).write_bytes((TMX.parent / filename).read_bytes())
        return p

    def get(self, tmx=TMX):
        return exporter.export(tmx, self.pack, 'scenario.v11-lab')

    def test_golden_roundtrip_preserves_entire_pack(self):
        out, meta, layers = self.get()
        self.assertEqual(out, self.pack)
        self.assertEqual(meta['staticTerrain'], [])
        self.assertEqual(layers, ['Collision','DeploymentBlue','Interactables','UnitSpawn'])

    def test_move_unit_updates_only_position(self):
        with tempfile.TemporaryDirectory() as d:
            def change(root):
                unit = root.find("objectgroup[@name='UnitSpawn']/object[@name='marauder.1']")
                unit.set('y','48')  # (3,1), vacant and walkable
                root.find("objectgroup[@name='Interactables']/object[@name='marauder.parley']").set('y','48')
            tmp = self.make_file(Path(d), change)
            new, _, _ = self.get(tmp)
            old = copy.deepcopy(self.pack)
            old['scenarios'][0]['units'][1]['position'] = {'x':3,'y':1}
            old['scenarios'][0]['interactables'][1]['position'] = {'x':3,'y':1}
            self.assertEqual(new, old)

    def test_collision_and_deploy_conflict_is_rejected_by_validator_or_explicit_guard(self):
        with tempfile.TemporaryDirectory() as d:
            def change(root):
                lyr=root.find("layer[@name='Collision']/data")
                cells=[int(c) for c in lyr.text.replace('\n',',').split(',') if c.strip()]
                cells[1+1*6]=1 # friendly guardian occupies tile
                lyr.text=','.join(map(str,cells))
            tmp=self.make_file(Path(d),change)
            with self.assertRaisesRegex(exporter.ExportError, 'unit .* blocked tile'):
                self.get(tmp)

    def test_object_without_required_metadata_fails(self):
        with tempfile.TemporaryDirectory() as d:
            def change(root):
                group=root.find("objectgroup[@name='UnitSpawn']")
                obj=ET.SubElement(group,'object',{'name':'new.unit','x':'80','y':'16'})
                ET.SubElement(obj,'point')
            tmp=self.make_file(Path(d),change)
            with self.assertRaisesRegex(exporter.ExportError,'templateId'):
                self.get(tmp)

    def test_point_out_of_bounds_fails(self):
        with tempfile.TemporaryDirectory() as d:
            def change(root):
                unit=root.find("objectgroup[@name='UnitSpawn']/object")
                unit.set('x','192')
            tmp=self.make_file(Path(d),change)
            with self.assertRaisesRegex(exporter.ExportError,'outside'):
                self.get(tmp)

    def test_missing_tileset_fails_early(self):
        with tempfile.TemporaryDirectory() as d:
            def change(root):
                root.find('tileset').set('source','dead.tsx')
            tmp=self.make_file(Path(d),change)
            with self.assertRaisesRegex(exporter.ExportError,'missing TSX'):
                self.get(tmp)

    def test_missing_logic_layers_fails_instead_of_silent_noop(self):
        with tempfile.TemporaryDirectory() as d:
            def change(root):
                for elm in list(root):
                    if elm.get('name') in exporter.ALL_MANAGED:
                        root.remove(elm)
            tmp=self.make_file(Path(d),change)
            with self.assertRaisesRegex(exporter.ExportError,'no logic layers'):
                self.get(tmp)

    def test_typed_properties_and_terrain_sidecar(self):
        with tempfile.TemporaryDirectory() as d:
            folder=Path(d)
            def change(root):
                layer=ET.SubElement(root,'layer',{'name':'StaticTerrain','width':'6','height':'4'})
                ET.SubElement(layer,'data',{'encoding':'csv'}).text='1'+',0'*23
            tmp=self.make_file(folder,change)
            tsx=folder/'tmw_desert_spacing.tsx'
            tree=ET.parse(tsx)
            tile=ET.SubElement(tree.getroot(),'tile',{'id':'0'})
            ps=ET.SubElement(tile,'properties')
            ET.SubElement(ps,'property',{'name':'terrainType','value':'forest'})
            tree.write(tsx,encoding='utf-8')
            out,meta,_=self.get(tmp)
            self.assertEqual(out, self.pack)
            self.assertEqual(meta['staticTerrain'],[{'x':0,'y':0,'terrainType':'forest'}])

    def test_check_idempotency_and_no_base_modification(self):
        with tempfile.TemporaryDirectory() as d:
            out=Path(d)/'generated.json'
            args=[sys.executable,str(MODULE),'--tmx',str(TMX),'--base',str(BASE),
                  '--scenario','scenario.v11-lab','--out',str(out)]
            original=BASE.read_bytes()
            self.assertEqual(subprocess.run(args, capture_output=True).returncode,0)
            self.assertEqual(subprocess.run(args+['--check'],capture_output=True).returncode,0)
            self.assertEqual(BASE.read_bytes(),original)
            self.assertEqual(json.loads(out.read_text(encoding='utf-8')),self.pack)

    def test_refuse_overwrite_base_without_explicit_flag(self):
        args=[sys.executable,str(MODULE),'--tmx',str(TMX),'--base',str(BASE),
              '--scenario','scenario.v11-lab','--out',str(BASE)]
        proc=subprocess.run(args,capture_output=True,text=True)
        self.assertNotEqual(proc.returncode,0)
        self.assertIn('refusing to overwrite base', proc.stderr)

    def test_tiled_object_point_shape_enforced(self):
        with tempfile.TemporaryDirectory() as d:
            def change(root):
                obj=root.find("objectgroup[@name='UnitSpawn']/object")
                obj.remove(obj.find('point'))
            tmp=self.make_file(Path(d),change)
            with self.assertRaisesRegex(exporter.ExportError,'use Tiled Point object'):
                self.get(tmp)


class TiledCsvFormatTests(unittest.TestCase):
    """These tests run without the full game pack; validate Tiled-compatible CSV."""

    def test_all_sample_tile_layers_have_real_csv_separators(self):
        root = ET.parse(TMX).getroot()
        for layer in root.findall('layer'):
            with self.subTest(layer=layer.get('name')):
                gids = exporter.parse_tile_data(layer, 6, 4)
                self.assertEqual(len(gids), 24)

    def test_reject_csv_missing_commas_at_newlines(self):
        layer = ET.Element('layer', {'name': 'Collision', 'width': '6', 'height': '4'})
        data = ET.SubElement(layer, 'data', {'encoding': 'csv'})
        data.text = ('0,0,0,0,1,0\n' * 3) + '0,0,0,0,0,0'
        with self.assertRaisesRegex(exporter.ExportError, 'missing comma'):
            exporter.parse_tile_data(layer, 6, 4)

    def test_accept_valid_csv_with_line_breaks(self):
        layer = ET.Element('layer', {'name': 'Collision', 'width': '6', 'height': '4'})
        data = ET.SubElement(layer, 'data', {'encoding': 'csv'})
        data.text = ('0,0,0,0,1,0,\n' * 3) + '0,0,0,0,0,0\n'
        gids = exporter.parse_tile_data(layer, 6, 4)
        self.assertEqual(len(gids), 24)
        self.assertEqual(gids[4], 1)



if __name__ == '__main__':
    unittest.main()

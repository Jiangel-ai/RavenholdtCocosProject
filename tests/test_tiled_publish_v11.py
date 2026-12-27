"""Safety regression: no map edits can silently corrupt V11 combat content."""
import copy
import json
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tools'))
from export_tiled_battle_v11 import ExportError, parse_tile_data
from publish_tiled_battle_v11 import execute, safe_delta
from check_tiled_authoring_v11 import audit
from snap_tiled_points_v11 import snap

SOURCE = ROOT / 'assets/resources/battle-maps/v11-lab/v11-lab.tmx'
BASE = ROOT / 'assets/resources/v11packs/playtest-tactical.json'
SCENARIO = 'scenario.v11-lab'


class TiledPublishTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.dir = Path(self.temp.name)
        self.map_dir = self.dir / 'maps'
        self.map_dir.mkdir()
        for p in SOURCE.parent.iterdir():
            if p.suffix in ('.tmx', '.tsx', '.png'):
                shutil.copy2(p, self.map_dir / p.name)
        self.tmx = self.map_dir / SOURCE.name
        self.base = self.dir / 'pack.json'
        shutil.copy2(BASE, self.base)
        self.outdir = self.dir / 'generated'

    def change_map(self, change):
        tree = ET.parse(self.tmx)
        change(tree.getroot())
        tree.write(self.tmx, encoding='utf-8', xml_declaration=True)

    def remove_one_deployment(self):
        def change(root):
            layer = root.find("layer[@name='DeploymentBlue']")
            cells = parse_tile_data(layer, 6, 4)
            cells[0 + 1 * 6] = 0
            layer.find('data').text = ','.join(map(str, cells))
        self.change_map(change)

    def test_current_map_is_clean(self):
        report = audit(self.tmx, self.base, SCENARIO)
        self.assertEqual(report['warnings'], [])
        self.assertEqual(report['errors'], [])
        self.assertEqual(report['counts']['deployment'], 6)

    def test_reject_any_non_map_change(self):
        old = json.loads(self.base.read_text())
        new = copy.deepcopy(old)
        new['skills'][0]['name'] = 'HACKED'
        with self.assertRaisesRegex(ExportError, 'rules, templates'):
            safe_delta(old, new, SCENARIO)

    def test_snapping_dry_run_and_write(self):
        self.change_map(lambda root: (root.find("objectgroup[@name='UnitSpawn']/object[@name='marauder.1']").set('x', '113.75'),
                                      root.find("objectgroup[@name='UnitSpawn']/object[@name='marauder.1']").set('y', '81.75')))
        before = self.tmx.read_bytes()
        self.assertEqual(snap(self.tmx), 1)
        self.assertEqual(self.tmx.read_bytes(), before)
        self.assertEqual(snap(self.tmx, write=True), 1)
        obj = ET.parse(self.tmx).getroot().find("objectgroup[@name='UnitSpawn']/object[@name='marauder.1']")
        self.assertEqual((obj.get('x'), obj.get('y')), ('112', '80'))
        self.assertEqual(snap(self.tmx, write=True), 0)

    def test_off_center_requires_explicit_override(self):
        self.change_map(lambda root: root.find("objectgroup[@name='UnitSpawn']/object[@name='marauder.1']").set('x', '113.75'))
        before = self.base.read_bytes()
        with self.assertRaisesRegex(ExportError, 'warnings remain'):
            execute(self.tmx, self.base, SCENARIO, self.outdir)
        self.assertEqual(self.base.read_bytes(), before)

    def test_bad_gid_is_fatal(self):
        def change(root):
            layer = root.find("layer[@name='Ground']")
            cells = parse_tile_data(layer, 6, 4)
            cells[0] = 99999
            layer.find('data').text = ','.join(map(str, cells))
        self.change_map(change)
        self.assertTrue(any('outside all tilesets' in e for e in audit(self.tmx, self.base, SCENARIO)['errors']))

    def test_empty_deployment_is_warning(self):
        def change(root):
            layer = root.find("layer[@name='DeploymentBlue']")
            layer.find('data').text = ','.join('0' for _ in range(24))
        self.change_map(change)
        report = audit(self.tmx, self.base, SCENARIO)
        self.assertTrue(any('PRESENT but EMPTY' in w for w in report['warnings']))

    def test_wrong_cocos_png_import_type_is_error(self):
        meta = self.map_dir / 'editor_markers.png.meta'
        meta.write_text(json.dumps({'userData': {'type': 'texture'}}))
        report = audit(self.tmx, self.base, SCENARIO)
        self.assertTrue(any('sprite-frame' in e for e in report['errors']))

    def test_confirmation_is_mandatory_for_noninteractive_publish(self):
        self.remove_one_deployment()
        before = self.base.read_bytes()
        with self.assertRaisesRegex(ExportError, '--yes requires'):
            execute(self.tmx, self.base, SCENARIO, self.outdir, publish=True, yes=True)
        self.assertEqual(self.base.read_bytes(), before)

    def test_validator_failure_does_not_publish(self):
        self.remove_one_deployment()
        before = self.base.read_bytes()
        with self.assertRaisesRegex(ExportError, 'cannot launch Node'):
            execute(self.tmx, self.base, SCENARIO, self.outdir, publish=True,
                    yes=True, confirm=SCENARIO, node='missing-node-v11-compiler')
        self.assertEqual(self.base.read_bytes(), before)
        self.assertFalse(list(self.dir.glob('pack.json.bak.*')))

    @unittest.skipUnless(shutil.which('node') and (ROOT / 'node_modules/typescript').exists(),
                         'requires npm ci (project-local TypeScript)')
    def test_real_validator_and_atomic_publish_preserve_rules(self):
        self.remove_one_deployment()
        original = json.loads(self.base.read_text())
        result = execute(self.tmx, self.base, SCENARIO, self.outdir,
                         publish=True, yes=True, confirm=SCENARIO)
        self.assertEqual(result['status'], 'published')
        updated = json.loads(self.base.read_text())
        self.assertEqual(len(updated['scenarios'][0]['deployment']['allowedTiles']), 5)
        self.assertEqual(safe_delta(original, updated, SCENARIO), ['deployment'])
        backups = list(self.dir.glob('pack.json.bak.*'))
        self.assertEqual(len(backups), 1)
        self.assertEqual(json.loads(backups[0].read_text()), original)
        self.assertEqual(json.loads((self.outdir / 'playtest-tactical.json').read_text()), updated)
        self.assertTrue((self.outdir / 'v11-lab-preview.html').exists())


if __name__ == '__main__': unittest.main()

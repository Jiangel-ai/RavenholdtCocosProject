"""Unified four-hero activation; simulated import metadata is not native evidence."""
import importlib.util
import json
from pathlib import Path
import shutil
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('activation', ROOT / 'tools/stage-battle-spine-dev1167.py')
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


class ActivationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.reg = self.root / m.REG
        self.reg.parent.mkdir(parents=True)
        shutil.copyfile(ROOT / 'reference/RH35_DEV1168_ANIMATION_DOCS/static_registry_dev1167.json', self.reg)
        self.original = self.reg.read_bytes()
        for doc, _ in set(m.GROUPS.values()):
            dest = self.root / doc
            dest.mkdir(parents=True)
            shutil.copytree(ROOT / doc / 'rigs', dest / 'rigs')
            for name in ('candidate_registry.json', 'rig_metrics.json'):
                shutil.copyfile(ROOT / doc / name, dest / name)

    def fake_import(self, skip=None):
        for h, (_, folder) in m.GROUPS.items():
            for f in (self.root / 'assets/resources/ravenholdt' / folder / h).iterdir():
                if (h, f.suffix) == skip:
                    continue
                f.with_name(f.name + '.meta').write_text(json.dumps({'uuid': h + f.name, 'imported': True, 'importer': 'spine' if f.suffix == '.json' else 'test'}))

    def test_full_activation_and_recovery(self):
        self.assertTrue(all(not r['staged'] for r in m.operate(self.root, 'check')))
        self.assertTrue(all(r['staged'] for r in m.operate(self.root, 'stage')))
        self.assertEqual(self.reg.read_bytes(), self.original)
        self.fake_import()
        self.assertTrue(all(r['active'] == 'spine' for r in m.operate(self.root, 'enable', verified=True)))
        actual = json.loads(self.reg.read_bytes())
        expected = json.loads(self.original)
        for h, (doc, _) in m.GROUPS.items():
            m.profile(expected, h)['battle'] = m.profile(m.read(self.root / doc / 'candidate_registry.json'), h)['battle']
        self.assertEqual(actual, expected)
        # Emergency fallback remains possible even if the candidate docs and model are lost.
        shutil.rmtree(self.root / m.GROUPS['lorn'][0])
        m.operate(self.root, 'disable')
        self.assertEqual(json.loads(self.reg.read_bytes()), json.loads(self.original))

    def test_missing_one_import_blocks_all(self):
        m.operate(self.root, 'stage')
        self.fake_import(skip=('veil', '.atlas'))
        with self.assertRaises(ValueError):
            m.operate(self.root, 'enable', verified=True)
        self.assertEqual(self.reg.read_bytes(), self.original)

    def test_no_manual_verification_blocks_all(self):
        m.operate(self.root, 'stage')
        self.fake_import()
        with self.assertRaises(ValueError):
            m.operate(self.root, 'enable')
        self.assertEqual(self.reg.read_bytes(), self.original)

    def test_corrupt_candidate_does_not_stage_others(self):
        doc, _ = m.GROUPS['veil']
        (self.root / doc / 'rigs/veil/veil.png').write_bytes(b'corrupt')
        with self.assertRaises(ValueError):
            m.operate(self.root, 'stage')
        self.assertFalse((self.root / 'assets/resources/ravenholdt').exists())
        self.assertEqual(self.reg.read_bytes(), self.original)

    def test_single_hero_and_unrelated_profile(self):
        m.operate(self.root, 'stage')
        self.fake_import()
        m.operate(self.root, 'enable', ('kai',), True)
        actual = json.loads(self.reg.read_bytes())
        self.assertEqual(m.profile(actual, 'kai')['battle']['kind'], 'spine')
        self.assertEqual(m.profile(actual, 'lorn')['battle'], m.STATIC)
        m.profile(actual, 'elia')['battle'] = {'kind': 'spine', 'model': 'custom/elia.json'}
        self.reg.write_text(json.dumps(actual))
        before = self.reg.read_bytes()
        with self.assertRaises(ValueError):
            m.operate(self.root, 'disable')
        self.assertEqual(self.reg.read_bytes(), before)
        m.operate(self.root, 'disable', ('kai',))
        self.assertEqual(m.profile(m.read(self.reg), 'elia')['battle']['model'], 'custom/elia.json')


if __name__ == '__main__':
    unittest.main()

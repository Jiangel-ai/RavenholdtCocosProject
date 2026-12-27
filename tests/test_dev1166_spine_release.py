"""Combined four-hero staging/reversion contract. Fake imported metadata only; not native acceptance."""
import importlib.util
import json
import shutil
import tempfile
import unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]


def load_script(name):
    spec=importlib.util.spec_from_file_location(name, ROOT/'tools'/name)
    module=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class ReleaseCandidates(unittest.TestCase):
    def test_combined_staging_and_static_reversion(self):
        lorn=load_script('stage-lorn-refinement-dev1163.py')
        team=load_script('stage-team-parts-dev1164.py')
        groups=[(lorn,['lorn'],'battle-spine-dev1163'),(team,['elia','kai','veil'],'battle-spine-dev1164')]
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            reg=root/'assets/resources/story/character_presentations.json'
            reg.parent.mkdir(parents=True)
            shutil.copyfile(ROOT/'reference/RH35_DEV1168_ANIMATION_DOCS/static_registry_dev1167.json',reg)
            original=reg.read_bytes();base=json.loads(original)
            for module,heroes,folder in groups:
                doc=root/module.DOC;doc.mkdir(parents=True)
                shutil.copytree(ROOT/module.DOC/'rigs',doc/'rigs')
                for f in ('candidate_registry.json','rig_metrics.json'):
                    shutil.copyfile(ROOT/module.DOC/f,doc/f)
                module.operate(root,'stage',heroes)
                self.assertEqual(reg.read_bytes(),original)
                with self.assertRaises(ValueError):module.operate(root,'enable',heroes,False)
                with self.assertRaises(ValueError):module.operate(root,'enable',heroes,True)
                for hero in heroes:
                    for f in (root/'assets/resources/ravenholdt'/folder/hero).iterdir():
                        f.with_name(f.name+'.meta').write_text(json.dumps({'uuid':'fake-'+hero+'-'+f.name,'imported':True,'importer':'spine' if f.suffix=='.json' else 'test'}))
            for module,heroes,_ in groups:module.operate(root,'enable',heroes,True)
            result=json.loads(reg.read_bytes())
            for before,after in zip(base['characters'],result['characters']):
                self.assertEqual(before['id'],after['id'])
                for slot,profile in before['slots'].items():
                    if slot!='battle':self.assertEqual(profile,after['slots'][slot])
                if before['id'] in ('lorn','elia','kai','veil'):
                    model=after['slots']['battle']['model']
                    self.assertTrue((root/'assets/resources'/model).exists())
                    self.assertEqual(after['slots']['battle']['kind'],'spine')
                    self.assertEqual(set(after['slots']['battle']['motions'].values()),set(json.loads((root/'assets/resources'/model).read_text())['animations']))
                else:self.assertEqual(before,after)
            for module,heroes,_ in groups:module.operate(root,'disable',heroes)
            self.assertEqual(json.loads(reg.read_bytes()),base)

if __name__=='__main__':unittest.main()

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import release_scenes as S
import launch_gate as G


class SceneGateTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup)
        self.parent=Path(self.tmp.name);self.root=self.parent/'project';self.root.mkdir()
        for n in S.INPUTS:
            p=self.root/n
            if '.' not in p.name or p.name=='.creator':p.mkdir()
            else:p.write_text('{}')
        self.policy=S.policy()
        for n,u in {**self.policy['official'],**self.policy['developmentOnly']}.items():
            p=self.root/n;p.parent.mkdir(parents=True,exist_ok=True)
            p.write_text(json.dumps([{'_name':p.stem},{'_name':p.stem,'_id':u}]))
            Path(str(p)+'.meta').write_text(json.dumps({'uuid':u}))
    def test_exact_scenes(self):
        self.assertEqual(len(S.inspect(self.root,'development')['scenes']),7)
        with self.assertRaisesRegex(ValueError,'SCENE_SET_MISMATCH'):S.inspect(self.root,'release-input')
    def test_stage_omits_only_dev_scene(self):
        before={n:S.sha(p) for n,p in S.inventory(self.root,S.INPUTS).items()}
        out=self.parent/'output';info=S.stage(self.root,out)
        after={n:S.sha(p) for n,p in S.inventory(self.root,S.INPUTS).items()}
        self.assertEqual(before,after)
        self.assertEqual(set(info['files']),set(before)-set(info['omitted']))
        self.assertEqual(info['files'],{n:S.sha(out/n) for n in info['files']})
        self.assertEqual(len(S.inspect(out,'release-input')['scenes']),5)
        self.assertFalse(info['productionApproved'])
    def test_extra_scene_fails(self):
        (self.root/'assets/extra.scene').write_text('[]')
        with self.assertRaisesRegex(ValueError,'SCENE_SET_MISMATCH'):S.inspect(self.root,'development')
    def test_wrong_scene_uuid_fails(self):
        n=next(iter(self.policy['official']));(self.root/(n+'.meta')).write_text('{"uuid":"wrong"}')
        with self.assertRaisesRegex(ValueError,'SCENE_IDENTITY_MISMATCH'):S.inspect(self.root,'development')
    def test_orphan_meta_fails(self):
        (self.root/'assets/extra.scene.meta').write_text('{}')
        with self.assertRaisesRegex(ValueError,'SCENE_META_SET_MISMATCH'):S.inspect(self.root,'development')
    def test_uuid_reference_fails(self):
        uid=next(iter(self.policy['developmentOnly'].values()))
        for v in (uid,S.compact(uid),uid.replace('-','')):
            (self.root/'assets/ref.prefab').write_text(json.dumps({'__uuid__':v}))
            with self.assertRaisesRegex(ValueError,'DEVELOPMENT_SCENE_UUID_REFERENCE'):S.inspect(self.root,'development')
    def test_debug_route_fails(self):
        (self.root/'assets/entry.ts').write_text("director.loadScene('DEV1220');")
        with self.assertRaisesRegex(ValueError,'DEVELOPMENT_SCENE_ROUTE'):S.inspect(self.root,'development')
    def test_dest_guards(self):
        for dest in (self.root,self.root/'sub',self.parent):
            with self.assertRaises(ValueError):S.stage(self.root,dest)
    def test_symlink_rejected(self):
        try:(self.root/'assets/link').symlink_to(self.parent,target_is_directory=True)
        except OSError:self.skipTest('symlinks unavailable')
        with self.assertRaisesRegex(ValueError,'SYMLINK'):S.inspect(self.root,'development')
    def test_no_false_green(self):
        for state in ('not_run','blocked','fail'):
            counts,passed=G.summary([{'status':'pass'},{'status':state}]);self.assertFalse(passed);self.assertEqual(counts[state],1)
    def test_unique_and_topologically_ordered_steps(self):
        seen={'compiler'}
        for label,_,deps in G.steps():
            self.assertNotIn(label,seen);self.assertTrue(set(deps)<=seen);seen.add(label)
        self.assertIn('legacy-runtime-current',seen);self.assertIn('story-event-regression',seen);self.assertIn('media-complete',seen)
        self.assertTrue(G.EXTERNAL)

if __name__=='__main__':unittest.main(verbosity=2)

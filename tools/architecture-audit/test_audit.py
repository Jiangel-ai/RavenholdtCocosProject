import importlib.util, json, pathlib, subprocess, sys, tempfile, unittest, uuid
HERE=pathlib.Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('audit',HERE/'audit.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class ArchitectureAuditTests(unittest.TestCase):
 def test_scc(self):
  self.assertEqual(m.scc(['a','b','c'],[('a','b'),('b','a'),('c','b')]),[['a','b']]); self.assertEqual(m.scc(['a'],[('a','a')]),[['a']])
 def test_uuid(self):
  u='eeb563c3-0318-4dd6-820a-6c63e149a58b';self.assertIn('eeb56PDAxhN1oIKbGPhSaWL',m.uuid_alias(u));self.assertEqual(len(m.uuid_alias(u)[-1]),22)
 def test_inventory_comparison_and_references(self):
  with tempfile.TemporaryDirectory() as d:
   d=pathlib.Path(d);r=d/'project';p=r/'assets/scripts/Battle/Engine/V11';p.mkdir(parents=True)
   (p/'A.ts').write_text("import type {B} from './B'; export type A=B;\n")
   (p/'B.ts').write_text("import type {A} from './A'; export type B=A[];\n")
   u=str(uuid.uuid4());(p/'A.ts.meta').write_text(json.dumps({'uuid':u}));(p/'B.ts.meta').write_text(json.dumps({'uuid':str(uuid.uuid4())}))
   scene=r/'assets/a.scene';scene.write_text(json.dumps([{'__type__':m.uuid_alias(u)[2]},{'__uuid__':'d032ac98-05e1-4090-88bb-eb640dcb5fc1@b47c0'}]));(r/'assets/a.scene.meta').write_text(json.dumps({'uuid':str(uuid.uuid4())}))
   def run(out,*args):return subprocess.run([sys.executable,str(HERE/'audit.py'),'--root',str(r),'--out',str(d/out),*args],capture_output=True,text=True)
   result=run('base');self.assertEqual(result.returncode,0,result.stderr);s=json.loads(result.stdout);self.assertEqual(s['all_cycles'],1);self.assertEqual(s['runtime_conservative_cycles'],0);self.assertEqual(s['builtin_material_refs'],1);self.assertEqual(s['unresolved_asset_refs'],0)
   old=str(d/'base/protected-files.json');result=run('same','--compare',old);self.assertEqual(result.returncode,0,result.stderr)
   (p/'A.ts').write_text('export type A=number;');result=run('changed','--compare',old);self.assertEqual(result.returncode,1);self.assertEqual(json.loads((d/'changed/protected-diff.json').read_text())['changed'],['assets/scripts/Battle/Engine/V11/A.ts'])
   result=run('project/out');self.assertNotEqual(result.returncode,0)
if __name__=='__main__':unittest.main(verbosity=2)

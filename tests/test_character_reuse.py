"""Use the real Hector draft in isolation; never create a fake approved actor in production."""
import copy,importlib.util,json,shutil,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
ROOT=Path(__file__).resolve().parents[1];F=ROOT/'tools/battle-assets/characters'
def load(name):
 s=importlib.util.spec_from_file_location(name,F/(name+'.py'));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
r=load('reuse_rig');checker=load('check')
class Reuse(unittest.TestCase):
 def setUp(self):
  self.d=r.donor_for('draft:hector');self.g={'bones':copy.deepcopy(self.d['bones']),'slots':copy.deepcopy(self.d['slots']),'jointPairs':[list(p) for p in checker.HECTOR_PAIRS]}
 def test_exact_tracks_and_geometry_only(self):
  self.g['bones'][1]['x']+=1;self.g['slots'][0]['width']+=1
  a=r.retarget('serin',self.d,self.g);self.assertEqual(a['animations'],self.d['animations']);self.assertIsNot(a['animations'],self.d['animations']);self.assertEqual(a['bones'],self.g['bones']);self.assertIsNone(a['native']);self.assertEqual(len(a['animations']),16)
 def test_no_new_hierarchy_or_animation(self):
  for key in ('animations','newTracks'):
   with self.assertRaises(ValueError):r.retarget('serin',self.d,{**self.g,key:{}})
  self.g['bones'][1]['parent']='head'
  with self.assertRaisesRegex(ValueError,'hierarchy'):r.retarget('serin',self.d,self.g)
 def test_runtime_donor(self):
  d=r.donor_for('runtime:lorn');names=[s['name'] for s in d['slots']];g={'bones':d['bones'],'slots':d['slots'],'jointPairs':[[names[0],x] for x in names[1:]]};a=r.retarget('marlow',d,g);self.assertEqual(a['animations'],d['animations']);self.assertEqual(r.digest(a['animations']),r.digest(d['animations']))
 def test_isolated_real_asset_reuse(self):
  with tempfile.TemporaryDirectory() as t:
   w=Path(t)/'characters';w.mkdir();shutil.copy(F/'check.py',w/'check.py');shutil.copy(F/'reuse_rig.py',w/'reuse_rig.py');shutil.copy(F.parent/'compile.py',w.parent/'compile.py');shutil.copy(F.parent/'motions.json',w.parent/'motions.json');shutil.copytree(F/'hector',w/'hector')
   rows=r.read(F/'catalog.json')['actors'];cat={'schemaVersion':1,'actors':copy.deepcopy(rows)}
   # Use a temporary copy of real art for an exact numerical round-trip, not a new character design.
   src=w/'hector';target=w/'serin';target.mkdir();manifest=r.read(src/'static_manifest.json');manifest['id']='serin'
   for f in manifest['files']:
    name=Path(f['file']).name;shutil.copy(src/name,target/name);f['file']='serin/'+name
   r.write(target/'static_manifest.json',manifest)
   for a in cat['actors']:
    if a['id']=='serin':a['static']='prepared';a['rig']='missing'
    elif a['id']!='hector':a['static']='missing';a['rig']='missing'
   r.write(w/'catalog.json',cat);g=w/'geometry.json';r.write(g,self.g)
   with patch.object(r,'HERE',w):
    r.build('serin','draft:hector',g,src/'rig_draft');rig=r.read(target/'rig_draft/rig.json');old=r.read(src/'rig_draft/rig.json');self.assertEqual(rig['animations'],old['animations']);self.assertEqual(rig['slots'],old['slots']);self.assertEqual(r.read(target/'rig_draft/review.json')['donorAnimationSHA256'],r.digest(self.d['animations']))
    with self.assertRaises(ValueError):r.build('serin','draft:hector',g,src/'rig_draft')
   with patch.object(checker,'HERE',w):
    # Existing checker also verifies the new donor lock and recomputes every frame.
    # Its dynamically loaded reuse module is pointed at this isolated workspace.
    report=checker.validate();self.assertEqual(report['draftActors'],2)
if __name__=='__main__':unittest.main()

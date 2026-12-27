import importlib.util, json, hashlib, shutil, tempfile, unittest
from pathlib import Path
import numpy as np
from PIL import Image
ROOT=Path(__file__).resolve().parents[1]; OLD=ROOT/'reference/RH35_DEV1162_LORN_PARTS_DOCS'; DOC='reference/RH35_DEV1163_LORN_REFINEMENT_DOCS'; NEW=ROOT/DOC
def load(name,p):
 s=importlib.util.spec_from_file_location(name,p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
ref=load('refine',ROOT/'tools/refine-lorn-dev1163.py');stage=load('stage',ROOT/'tools/stage-lorn-refinement-dev1163.py');read=ref.read
class Refinement(unittest.TestCase):
 def test_atlas(self):
  atlas=Image.open(NEW/'rigs/lorn/lorn.png');self.assertEqual(atlas.size,(1024,512));self.assertEqual(atlas.mode,'RGBA');regions=read(NEW/'atlas_regions.json');self.assertEqual(len(regions),18);rect=[];lines=(NEW/'rigs/lorn/lorn.atlas').read_text().splitlines();self.assertEqual(lines[1],'size: 1024,512');parsed={}
  for i in range(5,len(lines),7):
   f=dict(x.strip().split(': ',1) for x in lines[i+1:i+7]);parsed[lines[i]]=[int(v) for v in (f['xy']+', '+f['size']).split(', ')];self.assertEqual(f['orig'],f['size']);self.assertEqual(f['rotate'],'false')
  for n,r in regions.items():
   x,y=r['atlas_xy'];w,h=r['size'];self.assertEqual(parsed[n],[x,y,w,h]);im=Image.open(OLD/'parts'/f'{n}.png').convert('RGBA');self.assertEqual(im.size,tuple(r['source_size']));expected=im.resize(((im.width+1)//2,(im.height+1)//2),Image.Resampling.LANCZOS);self.assertEqual(expected.size,(w,h));self.assertTrue(x>=2 and y>=2 and x+w+2<=atlas.width and y+h+2<=atlas.height);np.testing.assert_array_equal(np.asarray(atlas.crop((x-2,y-2,x+w+2,y+h+2))),np.pad(np.asarray(expected),((2,2),(2,2),(0,0)),mode='edge'))
   for a,b,c,d in rect:self.assertTrue(x+w+4<=a or a+c+4<=x or y+h+4<=b or b+d+4<=y)
   rect.append((x,y,w,h))
  for n,h in read(NEW/'rig_metrics.json')[0]['files'].items():self.assertEqual(ref.sha(NEW/'rigs/lorn'/n),h)
 def test_motion(self):
  old=read(OLD/'rigs/lorn/lorn.json');new=read(NEW/'rigs/lorn/lorn.json');metric=read(NEW/'rig_metrics.json')[0];base=ref.base
  # Only pelvis translation in move is allowed to differ.
  import copy
  other=copy.deepcopy(new);other['animations']['move']['bones']['pelvis']['translate']=old['animations']['move']['bones']['pelvis']['translate'];self.assertEqual(old,other)
  full={n:Image.open(OLD/'parts'/f'{n}.png').convert('RGBA') for n in ('boot_l','boot_r')};points=ref.boot_points(old,full);plane=ref.floor(old,points,'setup',0);ts=np.linspace(0,.2,101);before=max(abs(ref.floor(old,points,'move',float(t))-plane) for t in ts);after=max(abs(ref.floor(new,points,'move',float(t))-plane) for t in ts);self.assertAlmostEqual(before,metric['before_max_abs_error']);self.assertAlmostEqual(after,metric['after_max_abs_error']);self.assertLess(after,.03)
  atlas=Image.open(NEW/'rigs/lorn/lorn.png');regions=read(NEW/'atlas_regions.json');small={}
  for n in full:
   x,y=regions[n]['atlas_xy'];w,h=regions[n]['size'];small[n]=atlas.crop((x,y,x+w,y+h))
  pts=ref.boot_points(new,small);p=ref.floor(new,pts,'setup',0);error=max(abs(ref.floor(new,pts,'move',float(t))-p) for t in ts);self.assertLess(error,.3);print('COMPACT_TEXTURE_FOOT_ERROR',error)
  for name,d in base.DUR.items():
   for t in np.linspace(0,d,21):
    mat=base.transforms(new,name,float(t));self.assertTrue(all(np.isfinite(v).all() and np.linalg.det(v[:2,:2])>0 for v in mat.values()))
    if name=='move':np.testing.assert_array_equal(mat['root'],np.eye(3))
  for b,tr in new['animations']['move']['bones'].items():
   for frames in tr.values():
    self.assertAlmostEqual(frames[0]['time'],0);self.assertAlmostEqual(frames[-1]['time'],.2)
    for k in frames[0]:
     if k!='time':self.assertAlmostEqual(frames[0][k],frames[-1][k],places=5)
 def test_stage(self):
  with tempfile.TemporaryDirectory() as tmp:
   root=Path(tmp);reg=root/'assets/resources/story/character_presentations.json';reg.parent.mkdir(parents=True);shutil.copyfile(ROOT/'reference/RH35_DEV1168_ANIMATION_DOCS/static_registry_dev1167.json',reg);original=read(reg);d=root/DOC;d.mkdir(parents=True);shutil.copytree(NEW/'rigs',d/'rigs')
   for n in ('candidate_registry.json','rig_metrics.json'):shutil.copyfile(NEW/n,d/n)
   stage.operate(root,'stage',['lorn']);self.assertEqual(read(reg),original)
   with self.assertRaises(ValueError):stage.operate(root,'enable',['lorn'])
   with self.assertRaises(ValueError):stage.operate(root,'enable',['lorn'],True)
   for f in (root/'assets/resources/ravenholdt/battle-spine-dev1163/lorn').iterdir():f.with_name(f.name+'.meta').write_text(json.dumps({'uuid':'stub-'+f.name,'imported':True,'importer':'spine' if f.suffix=='.json' else 'test'}))
   stage.operate(root,'enable',['lorn'],True);actual=read(reg);self.assertEqual([c for c in actual['characters'] if c['id']!='lorn'],[c for c in original['characters'] if c['id']!='lorn']);self.assertEqual(next(c for c in actual['characters'] if c['id']=='lorn')['slots']['battle']['model'],'ravenholdt/battle-spine-dev1163/lorn/lorn.json');stage.operate(root,'disable',['lorn']);self.assertEqual(read(reg),original)
if __name__=='__main__':unittest.main(verbosity=2)

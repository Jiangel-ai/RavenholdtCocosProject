import importlib.util,json,shutil,tempfile,unittest,hashlib
from pathlib import Path
import numpy as np
from PIL import Image
ROOT=Path(__file__).resolve().parents[1]; DOC='reference/RH35_DEV1164_TEAM_PARTS_DOCS'; D=ROOT/DOC
HEROES=('elia','kai','veil')
def load(name,path):
 s=importlib.util.spec_from_file_location(name,path);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
build=load('team',ROOT/'tools/build-team-parts-dev1164.py');stage=load('stage',ROOT/'tools/stage-team-parts-dev1164.py');base=build.base
read=lambda p:json.loads(p.read_text())
class Team(unittest.TestCase):
 def test_atlas_and_rig(self):
  for met in read(D/'rig_metrics.json'):
   h=met['hero'];rigdir=D/'rigs'/h;rig=read(rigdir/f'{h}.json');parts=read(D/'parts'/h/'manifest.json');records=parts['parts'];atlas=Image.open(rigdir/f'{h}.png');self.assertEqual(atlas.size,(1024,512));self.assertEqual(atlas.mode,'RGBA');self.assertEqual(set(records),{s['name'] for s in rig['slots']});self.assertEqual(set(rig['animations']),set(base.DUR));self.assertEqual(met['parts'],len(records));self.assertEqual(met['bones'],len(rig['bones']));self.assertLess(met['max_sampled_foot_error'],.3)
   for n,digest in met['files'].items():self.assertEqual(hashlib.sha256((rigdir/n).read_bytes()).hexdigest(),digest)
   lines=(rigdir/f'{h}.atlas').read_text().splitlines();parsed={}
   for i in range(5,len(lines),7):
    v=dict(l.strip().split(': ',1) for l in lines[i+1:i+7]);self.assertEqual(v['rotate'],'false');self.assertEqual(v['orig'],v['size']);parsed[lines[i]]=[int(x) for x in (v['xy']+', '+v['size']).split(', ')]
   boxes=[]
   for n,r in records.items():
    x,y=r['atlas_xy'];w,v=r['size'];self.assertEqual(parsed[n],[x,y,w,v]);self.assertTrue(x>=2 and y>=2 and x+w+2<=1024 and y+v+2<=512)
    im=Image.open(D/'parts'/h/(n+'.png')).convert('RGBA');self.assertEqual(im.size,tuple(r['source_size']));expected=im.resize((w,v),Image.Resampling.LANCZOS);np.testing.assert_array_equal(np.asarray(atlas.crop((x-2,y-2,x+w+2,y+v+2))),np.pad(np.asarray(expected),((2,2),(2,2),(0,0)),mode='edge'))
    for a,b,c,d in boxes:self.assertTrue(x+w+4<=a or a+c+4<=x or y+v+4<=b or b+d+4<=y)
    boxes.append((x,y,w,v));self.assertEqual(rig['skins'][0]['attachments'][n][n]['path'],n)
   self.assertEqual(sum(r['source_pixels'] for r in records.values()),parts['source_pixels'])
 def test_motions(self):
  count=0
  for h in HEROES:
   rig=read(D/'rigs'/h/f'{h}.json');bone_names={b['name'] for b in rig['bones']};self.assertEqual(rig['bones'][0]['name'],'root');seen=set()
   for b in rig['bones']:
    self.assertNotIn(b['name'],seen)
    if 'parent' in b:self.assertIn(b['parent'],seen)
    seen.add(b['name'])
   for n,d in base.DUR.items():
    anim=rig['animations'][n];self.assertEqual(set(anim),{'bones'});self.assertTrue(set(anim['bones'])<=bone_names)
    for t in np.linspace(0,d,21):
     matrices=base.transforms(rig,n,float(t));self.assertTrue(all(np.isfinite(m).all() and np.linalg.det(m[:2,:2])>0 for m in matrices.values()));count+=1
     if n=='move':np.testing.assert_array_equal(matrices['root'],np.eye(3))
   for tr in rig['animations']['move']['bones'].values():
    for frames in tr.values():
     self.assertEqual(frames[0]['time'],0);self.assertEqual(frames[-1]['time'],.2)
     for k in frames[0]:
      if k!='time':self.assertAlmostEqual(frames[0][k],frames[-1][k],places=5)
   self.assertFalse(np.allclose(base.transforms(rig,'setup',0)['weapon'],base.transforms(rig,'cast',.12)['weapon']))
  print('MOTION_MATRIX_SAMPLES',count)
 def test_stage_and_rollback(self):
  with tempfile.TemporaryDirectory() as tmp:
   root=Path(tmp);reg=root/'assets/resources/story/character_presentations.json';reg.parent.mkdir(parents=True);shutil.copyfile(ROOT/'reference/RH35_DEV1168_ANIMATION_DOCS/static_registry_dev1167.json',reg);old=read(reg);docs=root/DOC;docs.mkdir(parents=True);shutil.copytree(D/'rigs',docs/'rigs')
   for name in ('candidate_registry.json','rig_metrics.json'):shutil.copyfile(D/name,docs/name)
   stage.operate(root,'stage',HEROES);self.assertEqual(read(reg),old)
   with self.assertRaises(ValueError):stage.operate(root,'enable',HEROES)
   with self.assertRaises(ValueError):stage.operate(root,'enable',HEROES,True)
   for h in HEROES:
    for p in (root/'assets/resources/ravenholdt/battle-spine-dev1164'/h).iterdir():p.with_name(p.name+'.meta').write_text(json.dumps({'uuid':'stub-'+p.name,'imported':True,'importer':'spine' if p.suffix=='.json' else 'test'}))
   stage.operate(root,'enable',HEROES,True);new=read(reg);self.assertEqual(next(c for c in old['characters'] if c['id']=='lorn'),next(c for c in new['characters'] if c['id']=='lorn'))
   for h in HEROES:self.assertEqual(next(c for c in new['characters'] if c['id']==h)['slots']['battle']['model'],f'ravenholdt/battle-spine-dev1164/{h}/{h}.json')
   stage.operate(root,'disable',HEROES);self.assertEqual(read(reg),old)
   p=root/'assets/resources/ravenholdt/battle-spine-dev1164/elia/elia.json';p.write_text('{}');
   with self.assertRaises(ValueError):stage.operate(root,'enable',HEROES,True)
   self.assertEqual(read(reg),old)
if __name__=='__main__':unittest.main(verbosity=2)

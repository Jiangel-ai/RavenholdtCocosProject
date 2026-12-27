"""Verify DEV1162 region attachments, pose contract and opt-in stage/rollback.
Does not parse with native Spine or claim native animation approval.
"""
import importlib.util, json, math, shutil, tempfile, unittest, hashlib, sys
from pathlib import Path
import numpy as np
from PIL import Image
ROOT=Path(__file__).resolve().parents[1];DOC='reference/RH35_DEV1162_LORN_PARTS_DOCS'; D=ROOT/DOC

def load(name,path):
 spec=importlib.util.spec_from_file_location(name,path);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
builder=load('builder1162',ROOT/'tools/build-lorn-parts-dev1162.py');stage=load('stage1162',ROOT/'tools/stage-lorn-parts-dev1162.py')
def read(p):return json.loads(p.read_text(encoding='utf8'))
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
class TestParts(unittest.TestCase):
 def test_atlas_and_bind_pose(self):
  m=read(D/'part_manifest.json');data=read(D/'rigs/lorn/lorn.json');metric=read(D/'rig_metrics.json')[0];parts=m['parts'];atlas=Image.open(D/'rigs/lorn/lorn.png');self.assertEqual(atlas.size,(2048,1024));self.assertEqual(atlas.mode,'RGBA');self.assertEqual(len(data['bones']),19);self.assertEqual(len(data['slots']),18);self.assertEqual(len(data['animations']),16)
  lines=(D/'rigs/lorn/lorn.atlas').read_text().splitlines();self.assertEqual(lines[:2],['lorn.png','size: 2048,1024']);regions={}
  for i in range(5,len(lines),7):
   name=lines[i];fields=dict(x.strip().split(': ',1) for x in lines[i+1:i+7]);self.assertEqual(fields['rotate'],'false');self.assertEqual(fields['offset'],'0, 0');regions[name]=[int(v) for v in (fields['xy']+', '+fields['size']).split(', ')]
  self.assertEqual(set(regions),set(parts));rect=[];mats=builder.transforms(data,'setup',0);S=m['world_scale'];origin=m['origin']
  for f,h in metric['files'].items():self.assertEqual(sha(D/'rigs/lorn'/f),h)
  for slot in data['slots']:
   n=slot['name'];p=parts[n];a=data['skins'][0]['attachments'][n][n];self.assertEqual(a['type'],'region');self.assertEqual(a['path'],n);self.assertEqual(slot['bone'],p['bone']);x,y,w,h=regions[n];self.assertEqual([x,y],p['atlas_xy']);self.assertEqual([w,h],p['size']);self.assertTrue(x>=0 and y>=0 and x+w<=atlas.width and y+h<=atlas.height)
   im=Image.open(D/'parts'/(n+'.png'));self.assertEqual(im.mode,'RGBA');self.assertEqual(im.size,(w,h));self.assertEqual(im.tobytes(),atlas.crop((x,y,x+w,y+h)).tobytes());self.assertTrue(im.getbbox() is not None)
   for xx,yy,ww,hh in rect:self.assertTrue(x+w<=xx or xx+ww<=x or y+h<=yy or yy+hh<=y,'atlas overlap')
   rect.append((x,y,w,h));bx,by,bX,bY=p['bbox'];center=mats[slot['bone']]@np.array([a['x'],a['y'],1]);expected=np.array([((bx+bX)/2-origin[0])*S,(origin[1]-(by+bY)/2)*S]);np.testing.assert_allclose(center[:2],expected,atol=1e-5);self.assertAlmostEqual(a['width'],w*S,places=5);self.assertAlmostEqual(a['height'],h*S,places=5)
  self.assertEqual(mats['root'].tolist(),np.eye(3).tolist());self.assertEqual([s['name'] for s in data['slots']],m['draw_order']);self.assertLess(m['draw_order'].index('sword'),m['draw_order'].index('hand_l'))
 def test_pose_contract(self):
  data=read(D/'rigs/lorn/lorn.json');profile=next(c for c in read(D/'candidate_registry.json')['characters'] if c['id']=='lorn')['slots']['battle'];names=set(b['name'] for b in data['bones']);self.assertEqual(set(profile['motions']),set(data['animations']));self.assertEqual(profile['defaultMotion'],'idle');self.assertTrue({'sword','shield','boot_l','boot_r','cape'}<=names)
  samples=0
  for name,anim in data['animations'].items():
   self.assertNotIn('events',anim);self.assertTrue(set(anim['bones'])<=names);dur=builder.DUR[name]
   for tracks in anim['bones'].values():
    for frames in tracks.values():
     times=[f['time'] for f in frames];self.assertEqual(times,sorted(set(times)));self.assertEqual(times[0],0);self.assertAlmostEqual(times[-1],dur)
   for t in np.linspace(0,dur,21):
    mat=builder.transforms(data,name,float(t));self.assertTrue(all(np.isfinite(v).all() and np.linalg.det(v[:2,:2])>0 for v in mat.values()));samples+=1
    if name=='move':np.testing.assert_allclose(mat['root'],np.eye(3),atol=1e-8)
  self.assertEqual(samples,336);self.assertNotEqual(builder.transforms(data,'attack_heavy',.192)['sword'].tolist(),builder.transforms(data,'setup',0)['sword'].tolist());self.assertIn('shield',data['animations']['guard']['bones']);self.assertIn('sword',data['animations']['attack_heavy']['bones']);self.assertIn('boot_l',data['animations']['move']['bones']);print('POSE_MATRIX_SAMPLES',samples)
 def test_stage_activation_and_rollback(self):
  with tempfile.TemporaryDirectory() as tmp:
   root=Path(tmp);dest=root/'assets/resources/story/character_presentations.json';dest.parent.mkdir(parents=True);shutil.copyfile(ROOT/'reference/RH35_DEV1168_ANIMATION_DOCS/static_registry_dev1167.json',dest);(root/DOC).mkdir(parents=True);shutil.copytree(D/'rigs',root/DOC/'rigs');
   for name in ('rig_metrics.json','candidate_registry.json'):shutil.copyfile(D/name,root/DOC/name)
   original=read(dest);raw=dest.read_bytes();stage.operate(root,'stage',['lorn']);self.assertEqual(dest.read_bytes(),raw)
   with self.assertRaises(ValueError):stage.operate(root,'enable',['lorn'])
   with self.assertRaises(ValueError):stage.operate(root,'enable',['lorn'],True)
   directory=root/'assets/resources/ravenholdt/battle-spine-dev1162/lorn'
   for f in directory.iterdir():f.with_name(f.name+'.meta').write_text(json.dumps({'uuid':'test-only-'+f.name,'imported':True,'importer':'spine' if f.suffix=='.json' else 'test'}))
   f=directory/'lorn.atlas';original_atlas=f.read_bytes();f.write_bytes(b'corrupted')
   with self.assertRaises(ValueError):stage.operate(root,'enable',['lorn'],True)
   f.write_bytes(original_atlas);stage.operate(root,'enable',['lorn'],True);current=read(dest);a=next(c for c in current['characters'] if c['id']=='lorn');self.assertEqual(a['slots']['battle']['kind'],'spine');self.assertEqual(a['slots']['battle']['model'],'ravenholdt/battle-spine-dev1162/lorn/lorn.json');self.assertEqual([c for c in current['characters'] if c['id']!='lorn'],[c for c in original['characters'] if c['id']!='lorn']);stage.operate(root,'disable',['lorn']);self.assertEqual(read(dest),original)
if __name__=='__main__':unittest.main(verbosity=2)

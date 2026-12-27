"""Production intake safety tests using synthetic art in a temporary workspace."""
import importlib.util,json,tempfile,unittest,hashlib,subprocess,sys,shutil
from pathlib import Path
from unittest.mock import patch
from PIL import Image,ImageDraw
ROOT=Path(__file__).resolve().parents[1]
s=importlib.util.spec_from_file_location('prepare',ROOT/'tools/battle-assets/characters/prepare_static.py');m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Intake(unittest.TestCase):
 def test_catalog_approval_and_no_overwrite(self):
  with tempfile.TemporaryDirectory() as t:
   p=Path(t);cat={'schemaVersion':1,'actors':[{'id':'test_actor','conceptReview':'approved','static':'missing'},{'id':'pending_actor','conceptReview':'pending','static':'missing'}]};(p/'catalog.json').write_text(json.dumps(cat));src=p/'synthetic.png';im=Image.new('RGBA',(1024,1536));ImageDraw.Draw(im).rectangle((400,60,620,1460),fill=(80,100,120,255));im.save(src)
   with patch.object(m,'HERE',p):
    with self.assertRaisesRegex(ValueError,'approved'):m.prepare(src,'pending_actor',512,(256,0,768,512))
    with self.assertRaisesRegex(ValueError,'invalid actor'):m.prepare(src,'../test',512,(256,0,768,512))
    with self.assertRaisesRegex(ValueError,'square'):m.prepare(src,'test_actor',512,(256,0,768,400))
    self.assertFalse((p/'test_actor').exists());m.prepare(src,'test_actor',512,(256,0,768,512));self.assertEqual(json.loads((p/'catalog.json').read_text())['actors'][0]['static'],'prepared')
    self.assertEqual(Image.open(p/'test_actor/battle_static.png').getchannel('A').getbbox()[3],233)
    with self.assertRaisesRegex(ValueError,'no overwrite'):m.prepare(src,'test_actor',512,(256,0,768,512))
 def test_current_review_lock(self):
  rows=json.loads((ROOT/'tools/battle-assets/characters/catalog.json').read_text())['actors'];self.assertEqual({a['number'] for a in rows if a['conceptReview']=='approved'},set(range(1,16))|{18,24,27});self.assertTrue(all(a['runtime']=='unregistered' and a['templateId'] is None for a in rows))
 def test_hector_rebuild_is_deterministic(self):
  self.check_rebuild("hector",22)
 def test_marena_rebuild_is_deterministic(self):
  self.check_rebuild("marena",22)
 def check_rebuild(self,actor,expected):
  folder=ROOT/'tools/battle-assets/characters';d=folder/actor/'rig_draft'
  def hashes(p):return {f.name:hashlib.sha256(f.read_bytes()).hexdigest() for f in p.iterdir() if f.is_file()}
  # Copy only source and compiler into an isolated temporary workspace; never overwrite production data.
  with tempfile.TemporaryDirectory() as t:
   base=Path(t);w=base/'characters';(w/actor).mkdir(parents=True)
   shutil.copy(folder.parent/'compile.py',base/'compile.py');shutil.copy(folder/f'build_{actor}_rig.py',w/f'build_{actor}_rig.py');shutil.copy(folder/actor/'battle_master.png',w/actor/'battle_master.png')
   subprocess.run([sys.executable,str(w/f'build_{actor}_rig.py')],check=True,capture_output=True)
   self.assertEqual(hashes(d),hashes(w/actor/'rig_draft'))
   self.assertEqual(len(hashes(d)),expected)
 def test_roi_mask_matches_full_canvas(self):
  import math,numpy as np
  spec=importlib.util.spec_from_file_location('checker',ROOT/'tools/battle-assets/characters/check.py');c=importlib.util.module_from_spec(spec);spec.loader.exec_module(c)
  im=Image.new('L',(37,53));ImageDraw.Draw(im).ellipse((2,4,35,50),fill=255);slot={'width':17,'height':25}
  for f in [(0,0,0,1,1),(12,55,37,.8,1.1),(-147,180,-70,1,1),(147,-45,130,1.4,.8),(250,250,0,1,1)]:
   x,y,a,sx,sy=f;co,si=math.cos(math.radians(a)),math.sin(math.radians(a));iw,ih=im.size
   mat=np.array([[2,0,300],[0,-2,400],[0,0,1]])@np.array([[co*sx,-si*sy,x],[si*sx,co*sy,y],[0,0,1]])@np.array([[slot['width']/iw,0,-slot['width']/2],[0,-slot['height']/ih,slot['height']/2],[0,0,1]])
   full=np.asarray(im.transform((600,500),Image.Transform.AFFINE,tuple(np.linalg.inv(mat)[:2].ravel()),Image.Resampling.BILINEAR))>64
   l,t,r,b,mask=c.alpha_mask(im,slot,f);actual=np.zeros((500,600),bool);actual[t:b,l:r]=mask
   self.assertTrue(np.array_equal(full,actual));self.assertEqual(c.overlap((l,t,r,b,mask),(l,t,r,b,mask)),int(full.sum()))
if __name__=='__main__':unittest.main()

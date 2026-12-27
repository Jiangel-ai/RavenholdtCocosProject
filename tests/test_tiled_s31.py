import sys, tempfile, shutil, unittest, xml.etree.ElementTree as ET
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1];sys.path.insert(0,str(ROOT/'tools'))
from check_tiled_authoring_v11 import audit
TMX=ROOT/'assets/resources/battle-maps/v11-lab/v11-lab.tmx';PACK=ROOT/'assets/resources/v11packs/playtest-tactical.json'
class S31BackgroundTests(unittest.TestCase):
 def check(self,mutate):
  with tempfile.TemporaryDirectory() as d:
   folder=Path(d)
   for f in TMX.parent.iterdir():
    if f.suffix in ('.tmx','.tsx','.png'):shutil.copy2(f,folder/f.name)
   p=folder/TMX.name;tree=ET.parse(p);mutate(tree.getroot());tree.write(p,encoding='utf-8');return audit(p,PACK,'scenario.v11-lab')['errors']
 def test_missing_background(self):
  self.assertTrue(any('Background' in e for e in self.check(lambda r:r.remove(r.find("imagelayer[@name='Background']")))))
 def test_wrong_size(self):
  self.assertTrue(any('image size' in e for e in self.check(lambda r:r.find("imagelayer[@name='Background']/image").set('source','tmw_desert_spacing.png'))))
 def test_background_must_be_bottom(self):
  def move(r):
   e=r.find("imagelayer[@name='Background']");r.remove(e);r.append(e)
  self.assertTrue(any('bottom layer' in e for e in self.check(move)))

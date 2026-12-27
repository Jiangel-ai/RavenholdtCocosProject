"""Production resource contract; real files/pixels, not native import proof."""
import hashlib,json,unittest,math
from pathlib import Path
from PIL import Image,ImageChops
ROOT=Path(__file__).resolve().parents[1];RES=ROOT/'assets/resources';HEROES=('lorn','elia','kai','veil')
def read(p):return json.loads(p.read_text())
class Assets(unittest.TestCase):
 def test_profiles_sources_and_pixels(self):
  registry=read(RES/'story/character_presentations.json');old=read(ROOT/'reference/RH35_DEV1168_ANIMATION_DOCS/static_registry_dev1167.json');count=0
  for hero in HEROES:
   p=next(c['slots'] for c in registry['characters'] if c['id']==hero);o=next(c['slots'] for c in old['characters'] if c['id']==hero)
   self.assertEqual(p['story'],o['story']);self.assertEqual(p['detail'],o['detail']);self.assertEqual(p['battle']['kind'],'spine');native=RES/p['battle']['model'];self.assertTrue(native.is_file())
   doc='reference/RH35_DEV1163_LORN_REFINEMENT_DOCS' if hero=='lorn' else 'reference/RH35_DEV1164_TEAM_PARTS_DOCS';source=ROOT/doc/'rigs'/hero
   if hero!='kai':
    for ext in ('.atlas','.png'):self.assertEqual(native.with_suffix(ext).read_bytes(),(source/(hero+ext)).read_bytes())
   # DEV1173 replaces all motion tracks and repairs Kai attachment geometry only.
   current,original=read(native),read(source/(hero+'.json'));current.pop('animations');original.pop('animations')
   if hero=='kai':
    for n in ('cape','thigh_l','shin_l','boot_l','thigh_r','shin_r','boot_r'):
     current['skins'][0]['attachments'][n]=original['skins'][0]['attachments'][n]
   self.assertEqual(current,original)
   data=read(native);folder=RES/'ravenholdt/battle-cutout-dev1168'/hero;rig=read(folder/'rig.json');self.assertEqual(set(rig['animations']),set(data['animations']));self.assertEqual(set(rig['animations']),set(p['battle']['motions'].values()));self.assertEqual([s['name'] for s in rig['slots']],[s['name'] for s in data['slots']])
   atlas=Image.open(native.with_suffix('.png')).convert('RGBA');lines=native.with_suffix('.atlas').read_text().splitlines()
   for s in rig['slots']:
    n=s['name'];i=lines.index(n);x,y=map(int,lines[i+2].split(':')[1].split(','));w,h=map(int,lines[i+3].split(':')[1].split(','));im=Image.open(folder/(n+'.png')).convert('RGBA');self.assertEqual(im.tobytes(),atlas.crop((x,y,x+w,y+h)).tobytes());self.assertEqual(im.size,(w,h));self.assertTrue(im.getchannel('A').getbbox());meta=read(folder/(n+'.png.meta'));self.assertEqual(meta['importer'],'image');self.assertEqual(meta['subMetas']['f9941']['userData']['rawWidth'],w);count+=1
   for n,a in rig['animations'].items():
    self.assertGreaterEqual(len(a['frames']),2);self.assertTrue(all(len(f)==5*len(rig['slots']) and all(math.isfinite(v) for v in f) for f in a['frames']));self.assertTrue(any(f!=a['frames'][0] for f in a['frames'][1:]),hero+' '+n)
  self.assertEqual(count,59)
 def test_unique_metadata(self):
  uuids=[]
  for p in (ROOT/'assets').rglob('*.meta'):
   d=read(p)
   if d.get('uuid'):uuids.append(d['uuid'])
   for v in d.get('subMetas',{}).values():
    if v.get('uuid'):uuids.append(v['uuid'])
  self.assertEqual(len(uuids),len(set(uuids)))
if __name__=='__main__':unittest.main(verbosity=2)

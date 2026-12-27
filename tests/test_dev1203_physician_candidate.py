"""Validate pending physician candidate without changing live eligibility."""
import hashlib, importlib.util, unittest
from pathlib import Path
from PIL import Image
F=Path(__file__).resolve().parents[1]/'tools/battle-assets/characters'
P=F.parent/'candidates/DEV1203-ossuary-physician';A=P/'ossuary_physician';D=A/'rig_draft'
spec=importlib.util.spec_from_file_location('reuse',F/'reuse_rig.py');r=importlib.util.module_from_spec(spec);spec.loader.exec_module(r)
sp=importlib.util.spec_from_file_location('check',F/'check.py');check=importlib.util.module_from_spec(sp);sp.loader.exec_module(check)
class PhysicianCandidate(unittest.TestCase):
 def test_isolation_and_hashes(self):
  m=r.read(P/'candidate_manifest.json');row=next(x for x in r.read(F/'catalog.json')['actors'] if x['id']==m['actor']);self.assertEqual((row['conceptReview'],row['static'],row['rig'],row['runtime'],row['templateId']),('pending','missing','missing','unregistered',None));self.assertFalse((F/m['actor']).exists());self.assertEqual(m['artReview'],'pending_low_resolution');self.assertEqual(m['conceptReview'],'pending');self.assertEqual(m['runtime'],'unregistered');self.assertEqual(m['baseCatalogSHA256'],hashlib.sha256((F/'catalog.json').read_bytes()).hexdigest());self.assertEqual(m['candidateFiles'],{p.relative_to(A).as_posix():hashlib.sha256(p.read_bytes()).hexdigest() for p in A.rglob('*') if p.is_file()})
  prov=r.read(A/'concept_provenance.json');self.assertEqual(prov['kind'],'isolated_generated_triptych_figure_provisional');self.assertEqual(prov['nativeSize'],[502,831]);self.assertEqual(prov['workingSize'],[1024,1536]);
  for name,key in [('concept_input_crop.png','inputCropSHA256'),('concept_native.png','nativeSHA256'),('portrait_source.png','sourceSHA256')]:self.assertEqual(hashlib.sha256((A/name).read_bytes()).hexdigest(),prov[key]);
  with Image.open(A/'concept_native.png') as im:self.assertEqual(im.size,(502,831));
  for f in r.read(A/'static_manifest.json')['files']:
   p=A/Path(f['file']).name;self.assertEqual(hashlib.sha256(p.read_bytes()).hexdigest(),f['sha256']);
   with Image.open(p) as im:self.assertEqual(im.mode,'RGBA');self.assertEqual(im.size,(f['width'],f['height']));self.assertEqual(list(im.getchannel('A').getbbox()),f['alpha_bbox'])
  for n,y in [('battle_static.png',232),('battle_master.png',930)]:
   with Image.open(A/n) as im:self.assertEqual(im.getchannel('A').getbbox()[3]-1,y)
 def test_exact_motion_samples_and_joints(self):
  a=r.read(D/'motions.json')['actors'][0];g=r.read(D/'reuse_geometry.json');donor=r.donor_for('draft:hector');rig=r.read(D/'rig.json');rev=r.read(D/'review.json');self.assertEqual(a,r.retarget('ossuary_physician',donor,g));self.assertEqual(a['animations'],donor['animations']);self.assertEqual(rev['donorAnimationSHA256'],r.digest(donor['animations']));self.assertIsNone(a['native']);self.assertEqual((len(a['bones']),len(a['slots']),len(a['animations'])),(20,19,16));masks={};ims={}
  for s in a['slots']:
   with Image.open(D/(s['name']+'.png')) as im:self.assertEqual(im.mode,'RGBA');ims[s['name']]=im.getchannel('A').copy()
  count=0;mins={'+'.join(p):10**9 for p in g['jointPairs']}
  for n,m in a['animations'].items():
   sampled=r.c.sample(a['bones'],a['slots'],m['bones'],m['duration'],m['steps']);self.assertEqual(sampled,rig['animations'][n]);
   for frame in sampled['frames']:
    masks={s['name']:check.alpha_mask(ims[s['name']],s,frame[j*5:j*5+5]) for j,s in enumerate(a['slots'])}
    for x,y in g['jointPairs']:
     v=check.overlap(masks[x],masks[y]);self.assertGreater(v,0);mins[x+'+'+y]=min(mins[x+'+'+y],v);count+=1
  self.assertEqual(count,5328);self.assertEqual(mins,rev['minimumJointOverlap']);self.assertEqual(rev['frames'],296)
  coverage=r.read(D/'part_review.json');self.assertEqual(sum(coverage['ownedPixels'].values()),coverage['sourceVisiblePixels']);self.assertEqual(coverage['unassignedVisiblePixels'],0)
if __name__=='__main__':unittest.main()

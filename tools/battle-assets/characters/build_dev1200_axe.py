#!/usr/bin/env python3
"""Ember axe hunter candidate; exact Kai motion reuse, measured skin geometry."""
import argparse, copy, shutil, tempfile, subprocess, sys
from pathlib import Path
from PIL import Image
from build_dev1178_skins import build_parts
import reuse_rig as r
from stage_skin_upgrade import sha, tree_hashes
HERE=Path(__file__).resolve().parent
ID="ember_axe_hunter"
from build_dev1187_infantry import C as INF
C=copy.deepcopy(INF)
C['root']=(415,1525)
C['pivots']=dict(pelvis=(421,555),torso=(427,400),head=(419,180),cape=(295,245),skirt=(425,590),upper_r=(250,305),forearm_r=(220,512),hand_r=(263,736),weapon=(263,736),upper_l=(569,389),forearm_l=(604,546),hand_l=(704,694),thigh_l=(518,829),shin_l=(535,1080),boot_l=(518,1360),thigh_r=(331,825),shin_r=(290,1080),boot_r=(226,1370))
C['poly']={
'cape':[(177,174),(340,154),(390,200),(497,220),(613,256),(655,450),(598,492),(376,411),(302,453),(185,601),(180,925),(131,1110),(84,1220),(50,1110),(16,880),(29,651),(21,555),(133,400)],
 'torso':[(350,169),(476,175),(546,216),(614,291),(594,414),(566,504),(530,580),(335,580),(281,481),(293,352),(311,244)],
 'skirt':[(316,505),(541,510),(591,612),(628,773),(649,1002),(616,1055),(548,1010),(488,1081),(425,999),(366,894),(270,944),(177,945),(180,805),(246,672)],
 'thigh_r':[(265,790),(404,795),(421,930),(366,1075),(324,1130),(204,1115),(196,1020),(212,907)],
 'thigh_l':[(470,795),(594,795),(622,921),(607,1070),(565,1130),(432,1125),(424,1020)],
 'shin_r':[(224,1030),(358,1030),(341,1150),(302,1250),(282,1403),(170,1402),(162,1300),(185,1185)],
 'shin_l':[(442,1040),(597,1040),(587,1150),(574,1235),(559,1400),(454,1400),(441,1285)],
 'boot_r':[(169,1320),(281,1320),(278,1425),(289,1490),(277,1529),(164,1529),(152,1470)],
 'boot_l':[(454,1320),(558,1320),(571,1396),(625,1410),(690,1440),(690,1475),(451,1486),(448,1420)],
 'upper_r':[(189,260),(279,243),(325,280),(318,368),(277,445),(250,522),(166,523),(163,441),(171,365)],
 'forearm_r':[(171,480),(251,480),(278,532),(286,632),(300,698),(260,745),(204,717),(186,635),(156,550)],
 'hand_r':[(214,684),(279,673),(305,706),(314,758),(289,789),(241,795),(215,766)],
 'upper_l':[(536,355),(584,360),(614,430),(612,498),(640,552),(586,581),(553,530),(542,470)],
 'forearm_l':[(567,528),(635,523),(660,570),(686,625),(716,668),(681,710),(634,699),(604,656),(575,593)],
 'hand_l':[(658,655),(718,646),(746,668),(749,705),(725,740),(677,740),(655,718)],
 'head':[(333,70),(371,28),(430,8),(470,18),(508,61),(511,114),(499,151),(474,175),(468,203),(428,229),(376,202),(343,163),(327,110)],
 'axe':[(48,762),(95,724),(135,731),(200,727),(310,714),(414,700),(570,680),(727,660),(809,640),(838,625),(854,608),(831,584),(810,568),(784,568),(735,590),(751,549),(785,511),(820,488),(865,473),(906,471),(947,487),(922,507),(912,530),(918,555),(953,609),(971,622),(974,571),(994,597),(1008,627),(1004,663),(995,695),(986,682),(987,727),(1004,783),(1017,813),(982,841),(942,862),(892,872),(845,874),(789,861),(729,845),(766,812),(802,774),(822,742),(839,762),(860,751),(874,727),(876,698),(865,677),(838,694),(732,712),(608,735),(455,758),(304,781),(172,798),(102,798),(51,776)]}
# Both grip surfaces need to be retained on top of the shaft.
C['labels']=[n for n in C['labels'] if n not in ('hand_l','hand_r','axe')]+['axe','hand_l','hand_r']
C['draw']=[n for n in C['draw'] if n not in ('hand_l','hand_r','axe')]+['axe','hand_l','hand_r']
C['joint_centers']={('hand_r','axe'):(263,736)}
def build(source,output,preview):
 source,output,preview=map(lambda p:Path(p).resolve(),(source,output,preview));assert not output.exists() and output.parent.is_dir()
 catalog=HERE/'catalog.json'; baseline=sha(catalog);row=next(x for x in r.read(catalog)['actors'] if x['id']==ID)
 assert (row['conceptReview'],row['static'],row['rig'],row['runtime'],row['templateId'])==('pending','missing','missing','unregistered',None)
 with Image.open(source) as im, tempfile.TemporaryDirectory(prefix='ember-axe-candidate-') as td:
  assert im.mode=='RGBA' and im.size==(1024,1536)
  tmp=Path(td);parts=tmp/'parts';report=build_parts(im,C,ID,parts)
  workspace=tmp/'battle-assets';shutil.copytree(HERE.parent,workspace,ignore=shutil.ignore_patterns('__pycache__','candidates'))
  h=workspace/'characters';cat=r.read(h/'catalog.json');target=next(x for x in cat['actors'] if x['id']==ID);target['conceptReview']='approved';r.write(h/'catalog.json',cat)
  def run(script,*args):subprocess.run([sys.executable,str(h/script),*map(str,args)],check=True)
  run('prepare_static.py',source,'--actor',ID,'--foot-x',C['root'][0],'--avatar-box',280,0,560,280)
  p=h/ID;shutil.copyfile(source,p/'portrait_source.png');m=r.read(p/'static_manifest.json');next(x for x in m['files'] if x['file']==ID+'/portrait_source.png')['sha256']=sha(source);r.write(p/'static_manifest.json',m)
  r.write(p/'concept_provenance.json',dict(kind='independent_generated_full_body',originalSize=[1024,1536],sourceSHA256=sha(source),artReview='pending',roleApproval='pending; temporary isolated validator eligibility only',description='Ember orange cloak, weathered copper armor, two-handed axe; V2 visual review pending.'))
  run('reuse_rig.py','--actor',ID,'--donor',C['donor'],'--geometry',parts/'geometry.json','--parts',parts)
  r.write(p/'rig_draft/part_review.json',report)
  rev=r.read(p/'rig_draft/review.json');act=r.read(p/'rig_draft/motions.json')['actors'][0];assert act['animations']==r.donor_for(C['donor'])['animations']
  run('preview.py',preview,'--actor',ID)
  assert sha(catalog)==baseline and not (HERE/ID).exists()
  output.mkdir();shutil.copytree(p,output/ID)
  r.write(output/'candidate_manifest.json',dict(status='offline_candidate_not_applied',actor=ID,artReview='pending',conceptReview='pending',runtime='unregistered',baseCatalogSHA256=baseline,candidateFiles=tree_hashes(output/ID),donor=C['donor'],animationSHA256=rev['donorAnimationSHA256'],motions=len(act['animations']),frames=rev['frames'],jointChecks=rev['frames']*len(rev['jointPairs']),limitations='Approximate hidden surfaces; no visual or native runtime acceptance. Temporary catalog eligibility in disposable copy only.'))

if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('source');p.add_argument('output');p.add_argument('preview');a=p.parse_args();build(a.source,a.output,a.preview)

#!/usr/bin/env python3
"""Ossuary sentinel candidate; exact Kai motion reuse, measured skin geometry."""
import argparse, copy, shutil, tempfile, subprocess, sys
from pathlib import Path
from PIL import Image
from build_dev1178_skins import build_parts
import reuse_rig as r
from stage_skin_upgrade import sha, tree_hashes
HERE=Path(__file__).resolve().parent
ID="ossuary_sentinel"
from build_dev1187_infantry import C as INF
C=copy.deepcopy(INF)
C['root']=(465,1516)
C['pivots']=dict(pelvis=(491,581),torso=(490,402),head=(484,208),cape=(328,300),skirt=(490,618),upper_l=(303,344),forearm_l=(259,533),hand_l=(305,783),upper_r=(602,367),forearm_r=(638,521),hand_r=(776,548),weapon=(776,548),thigh_l=(410,824),shin_l=(368,1060),boot_l=(320,1366),thigh_r=(570,841),shin_r=(568,1110),boot_r=(550,1350))
C['poly']={
'cape':[(224,350),(322,260),(404,260),(498,309),(575,365),(571,570),(484,761),(448,1003),(413,1268),(346,1360),(315,1220),(222,1387),(171,1304),(125,1400),(60,1285),(68,1147),(62,1032),(99,876),(129,770),(90,747),(96,616),(146,493)],
 'torso':[(328,282),(431,246),(517,269),(582,298),(622,355),(638,444),(612,512),(587,590),(391,587),(356,540),(336,451),(305,385)],
 'skirt':[(383,545),(563,550),(612,584),(638,669),(681,813),(693,934),(647,1020),(568,1085),(510,1040),(474,922),(424,960),(353,964),(268,937),(304,851),(336,739)],
 'thigh_l':[(350,817),(484,818),(474,942),(440,1037),(419,1130),(285,1122),(287,1030),(316,917)],
 'thigh_r':[(511,808),(634,819),(648,968),(634,1090),(604,1153),(482,1145),(485,1033)],
 'shin_l':[(291,1030),(422,1030),(423,1130),(374,1236),(357,1398),(268,1400),(263,1315),(269,1201)],
 'shin_r':[(494,1080),(633,1080),(617,1198),(594,1293),(600,1385),(490,1390),(486,1306),(478,1200)],
 'boot_l':[(267,1320),(357,1320),(359,1422),(391,1479),(390,1517),(265,1521),(260,1452)],
 'boot_r':[(487,1315),(594,1315),(611,1381),(655,1425),(688,1443),(692,1472),(485,1472),(480,1417)],
 'upper_l':[(211,299),(278,250),(326,194),(361,222),(411,270),(449,333),(416,413),(348,449),(325,500),(273,561),(218,545),(214,451),(195,418)],
 'forearm_l':[(215,514),(268,521),(329,556),(331,603),(311,664),(315,727),(297,772),(245,761),(229,684),(202,615),(192,575)],
 'hand_l':[(250,718),(305,721),(336,750),(351,790),(337,824),(301,839),(271,823),(253,792)],
 'upper_r':[(570,300),(609,300),(649,339),(662,397),(653,450),(634,500),(654,534),(606,557),(579,514),(582,461),(564,406)],
 'forearm_r':[(616,489),(648,490),(680,507),(718,522),(752,523),(756,579),(724,605),(676,623),(630,608),(605,567)],
 'hand_r':[(746,505),(772,498),(798,508),(813,528),(814,566),(797,586),(766,590),(742,573),(733,544)],
 'head':[(403,169),(437,121),(463,108),(493,95),(517,104),(531,143),(549,177),(547,223),(529,277),(493,285),(454,265),(428,237),(416,207)],
 'axe':[(824,4),(825,79),(834,116),(824,152),(846,175),(879,184),(895,173),(882,135),(872,105),(903,126),(931,163),(948,206),(957,251),(949,296),(925,347),(895,393),(846,430),(866,392),(882,343),(899,280),(875,254),(848,243),(827,257),(814,298),(811,397),(797,495),(795,592),(790,700),(775,850),(764,1010),(750,1160),(743,1286),(737,1323),(752,1345),(729,1392),(711,1470),(699,1411),(689,1361),(681,1349),(705,1318),(710,1269),(718,1160),(731,1000),(742,850),(750,700),(756,586),(761,496),(765,397),(769,303),(766,270),(749,259),(734,288),(730,260),(713,280),(708,258),(716,229),(735,213),(752,216),(768,203),(772,179),(751,163),(731,160),(697,172),(716,149),(748,134),(764,157),(784,158),(791,140),(778,125),(792,104)]}
C['labels']=['cape','thigh_l','thigh_r','shin_l','shin_r','boot_l','boot_r','torso','skirt','upper_l','forearm_l','hand_l','upper_r','forearm_r','head','axe','hand_r']
C['draw']=['cape','thigh_l','shin_l','boot_l','thigh_r','shin_r','boot_r','torso','skirt','upper_l','forearm_l','hand_l','upper_r','forearm_r','head','axe','hand_r']
C['joint_centers']={('hand_r','axe'):(776,548)}
def build(source,output,preview):
 source,output,preview=map(lambda p:Path(p).resolve(),(source,output,preview));assert not output.exists() and output.parent.is_dir()
 catalog=HERE/'catalog.json'; baseline=sha(catalog);row=next(x for x in r.read(catalog)['actors'] if x['id']==ID)
 assert (row['conceptReview'],row['static'],row['rig'],row['runtime'],row['templateId'])==('pending','missing','missing','unregistered',None)
 with Image.open(source) as im, tempfile.TemporaryDirectory(prefix='ossuary-sentinel-candidate-') as td:
  assert im.mode=='RGBA' and im.size==(1024,1536)
  tmp=Path(td);parts=tmp/'parts';report=build_parts(im,C,ID,parts)
  workspace=tmp/'battle-assets';shutil.copytree(HERE.parent,workspace,ignore=shutil.ignore_patterns('__pycache__','candidates'))
  h=workspace/'characters';cat=r.read(h/'catalog.json');target=next(x for x in cat['actors'] if x['id']==ID);target['conceptReview']='approved';r.write(h/'catalog.json',cat)
  def run(script,*args):subprocess.run([sys.executable,str(h/script),*map(str,args)],check=True)
  run('prepare_static.py',source,'--actor',ID,'--foot-x',C['root'][0],'--avatar-box',355,70,575,290)
  p=h/ID;shutil.copyfile(source,p/'portrait_source.png');m=r.read(p/'static_manifest.json');next(x for x in m['files'] if x['file']==ID+'/portrait_source.png')['sha256']=sha(source);r.write(p/'static_manifest.json',m)
  r.write(p/'concept_provenance.json',dict(kind='independent_generated_full_body',originalSize=[1024,1536],sourceSHA256=sha(source),artReview='pending',roleApproval='pending; temporary isolated validator eligibility only',description='Bone-white armor, gray-green cloth, halberd; visual review pending.'))
  run('reuse_rig.py','--actor',ID,'--donor',C['donor'],'--geometry',parts/'geometry.json','--parts',parts)
  r.write(p/'rig_draft/part_review.json',report)
  rev=r.read(p/'rig_draft/review.json');act=r.read(p/'rig_draft/motions.json')['actors'][0];assert act['animations']==r.donor_for(C['donor'])['animations']
  run('preview.py',preview,'--actor',ID)
  assert sha(catalog)==baseline and not (HERE/ID).exists()
  output.mkdir();shutil.copytree(p,output/ID)
  r.write(output/'candidate_manifest.json',dict(status='offline_candidate_not_applied',actor=ID,artReview='pending',conceptReview='pending',runtime='unregistered',baseCatalogSHA256=baseline,candidateFiles=tree_hashes(output/ID),donor=C['donor'],animationSHA256=rev['donorAnimationSHA256'],motions=len(act['animations']),frames=rev['frames'],jointChecks=rev['frames']*len(rev['jointPairs']),limitations='Approximate hidden surfaces; no visual or native runtime acceptance. Temporary catalog eligibility in disposable copy only.'))

if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('source');p.add_argument('output');p.add_argument('preview');a=p.parse_args();build(a.source,a.output,a.preview)

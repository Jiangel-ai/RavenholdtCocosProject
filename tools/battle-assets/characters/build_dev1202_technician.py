#!/usr/bin/env python3
"""Unapproved ember technician candidate, built using a disposable catalog copy only."""
import argparse, copy, shutil, tempfile, subprocess, sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter
from build_dev1192_abyss import C as BASE
from build_dev1178_skins import build_parts
import reuse_rig as r
from stage_skin_upgrade import sha, tree_hashes
HERE=Path(__file__).resolve().parent
ID='ember_technician'
C=copy.deepcopy(BASE)
C['root']=(490,1507)
C['occluded_legs']=False
C['pivots']=dict(pelvis=(483,568),torso=(488,438),head=(479,184),pack=(626,607),coat_l=(359,568),coat_r=(620,568),upper_r=(320,355),forearm_r=(278,540),hand_r=(215,764),staff=(215,764),upper_l=(621,355),forearm_l=(687,468),hand_l=(818,352),thigh_l=(414,750),shin_l=(332,1000),boot_l=(267,1290),thigh_r=(559,750),shin_r=(641,1015),boot_r=(716,1280))
C['poly']={
'coat_l':[(309,366),(376,405),(431,555),(416,718),(364,858),(326,1020),(278,1166),(233,1191),(234,1060),(267,875),(280,665),(252,540)],
'coat_r':[(562,416),(658,421),(715,564),(743,726),(800,827),(852,929),(923,1082),(950,1120),(882,1094),(844,1144),(810,1222),(770,1292),(728,1251),(667,1276),(621,1159),(553,1253),(478,1283),(450,1130),(466,957),(486,746)],
 'thigh_l':[(365,653),(499,665),(487,798),(438,914),(407,1023),(303,1030),(300,956),(334,854)],
 'thigh_r':[(505,658),(598,660),(627,801),(667,921),(695,1024),(588,1050),(562,929),(520,826)],
 'shin_l':[(306,979),(416,990),(371,1115),(338,1210),(315,1319),(228,1307),(229,1210),(260,1080)],
 'shin_r':[(585,994),(694,1000),(719,1125),(751,1250),(773,1325),(676,1335),(645,1220),(619,1110)],
 'boot_l':[(230,1264),(319,1270),(301,1370),(292,1430),(283,1468),(286,1501),(167,1505),(171,1487),(196,1441),(213,1368)],
 'boot_r':[(674,1260),(758,1255),(773,1331),(778,1412),(797,1477),(799,1506),(683,1506),(673,1482),(682,1426)],
 'pelvis':[(369,500),(575,497),(625,540),(654,644),(609,709),(537,762),(442,744),(367,686),(340,609)],
 'torso':[(393,174),(529,173),(572,202),(631,240),(669,274),(663,326),(628,391),(605,454),(580,521),(386,536),(343,480),(330,412),(284,397),(301,329),(339,247)],
 'pack':[(561,529),(645,521),(690,557),(716,627),(714,684),(665,718),(591,701),(559,650)],
 'upper_r':[(296,356),(369,369),(393,419),(363,490),(337,556),(283,589),(244,559),(244,514),(271,446)],
 'forearm_r':[(247,523),(319,541),(328,587),(289,670),(263,731),(228,760),(190,739),(196,673),(218,602)],
 'hand_r':[(205,711),(241,711),(255,740),(249,776),(224,812),(198,811),(180,787),(183,749)],
 'upper_l':[(603,327),(655,326),(688,363),(703,408),(728,444),(696,493),(650,475),(626,423),(601,378)],
 'forearm_l':[(679,440),(713,407),(755,384),(784,356),(808,360),(827,390),(804,433),(756,467),(708,500),(674,489)],
 'hand_l':[(783,357),(799,329),(818,319),(824,329),(818,349),(838,326),(849,309),(860,320),(851,344),(873,320),(884,323),(884,337),(873,360),(854,380),(830,401),(802,392)],
 'head':[(403,65),(436,35),(485,20),(522,31),(555,52),(578,85),(589,124),(580,163),(558,187),(524,208),(484,205),(451,184),(419,169),(400,137),(395,98)],
 'staff':[(243,660),(265,666),(270,691),(247,732),(237,788),(220,830),(199,877),(178,925),(158,972),(147,1002),(151,1031),(137,1063),(121,1086),(114,1116),(132,1137),(147,1158),(151,1188),(132,1193),(125,1175),(112,1178),(87,1192),(66,1178),(43,1160),(34,1129),(40,1090),(61,1051),(89,1021),(110,1004),(126,962),(146,918),(166,871),(188,822),(199,780),(213,733),(229,692)]}
C["labels"]=["coat_l","coat_r","thigh_l","thigh_r","shin_l","shin_r","boot_l","boot_r","pelvis","torso","pack","upper_l","forearm_l","hand_l","upper_r","forearm_r","head","staff","hand_r"]
def build(source,output,preview):
 source,output,preview=map(lambda p:Path(p).resolve(),(source,output,preview));assert not output.exists() and output.parent.is_dir()
 catalog=HERE/'catalog.json'; baseline=sha(catalog);row=next(x for x in r.read(catalog)['actors'] if x['id']==ID)
 assert (row['conceptReview'],row['static'],row['rig'],row['runtime'],row['templateId'])==('pending','missing','missing','unregistered',None)
 with Image.open(source) as original, tempfile.TemporaryDirectory(prefix='technician-candidate-') as td:
  assert original.mode=='RGBA' and original.size==(1024,1536)
  im=original.copy(); mask=Image.new('L',im.size); draw=ImageDraw.Draw(mask)
  for poly in C['poly'].values():draw.polygon(poly,fill=255)
  mask=mask.filter(ImageFilter.GaussianBlur(0.65));im.putalpha(mask)
  tmp=Path(td);clean=tmp/'working.png';im.save(clean);parts=tmp/'parts';report=build_parts(im,C,ID,parts)
  workspace=tmp/'battle-assets';shutil.copytree(HERE.parent,workspace,ignore=shutil.ignore_patterns('__pycache__','candidates'))
  h=workspace/'characters';cat=r.read(h/'catalog.json');target=next(x for x in cat['actors'] if x['id']==ID);target['conceptReview']='approved';r.write(h/'catalog.json',cat)
  def run(script,*args):subprocess.run([sys.executable,str(h/script),*map(str,args)],check=True)
  run('prepare_static.py',clean,'--actor',ID,'--foot-x',C['root'][0],'--avatar-box',345,0,645,300)
  p=h/ID;shutil.copyfile(clean,p/'portrait_source.png');shutil.copyfile(source,p/'concept_original.png');m=r.read(p/'static_manifest.json');next(x for x in m['files'] if x['file']==ID+'/portrait_source.png')['sha256']=sha(clean);r.write(p/'static_manifest.json',m)
  r.write(p/'concept_provenance.json',dict(kind='independent_generated_full_body',originalSize=[1024,1536],sourceSHA256=sha(clean),originalSHA256=sha(source),originalFile='concept_original.png',workingAdjustment='Manual polygon silhouette removes smoky backdrop and detached energy orb; original preserved.',artReview='pending',roleApproval='pending; temporary isolated validator eligibility only',description='Female ember engineer, orange cloak, brass furnace staff and toolkit. Gender is an unapproved design choice. No new gameplay or FX track.'))
  run('reuse_rig.py','--actor',ID,'--donor',C['donor'],'--geometry',parts/'geometry.json','--parts',parts)
  r.write(p/'rig_draft/part_review.json',report)
  rev=r.read(p/'rig_draft/review.json');act=r.read(p/'rig_draft/motions.json')['actors'][0];assert act['animations']==r.donor_for(C['donor'])['animations']
  run('preview.py',preview,'--actor',ID)
  assert sha(catalog)==baseline and not (HERE/ID).exists()
  output.mkdir();shutil.copytree(p,output/ID)
  r.write(output/'candidate_manifest.json',dict(status='offline_candidate_not_applied',actor=ID,artReview='pending',conceptReview='pending',runtime='unregistered',baseCatalogSHA256=baseline,candidateFiles=tree_hashes(output/ID),donor=C['donor'],animationSHA256=rev['donorAnimationSHA256'],motions=len(act['animations']),frames=rev['frames'],jointChecks=rev['frames']*len(rev['jointPairs']),limitations='Approximate hidden surfaces; no visual or native runtime acceptance. Temporary catalog eligibility in disposable copy only.'))
if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('source');p.add_argument('output');p.add_argument('preview');a=p.parse_args();build(a.source,a.output,a.preview)

#!/usr/bin/env python3
"""Unapproved sealer candidate, built using a disposable catalog copy only."""
import argparse, copy, shutil, tempfile, subprocess, sys
from pathlib import Path
from PIL import Image, ImageDraw
from build_dev1192_abyss import C as BASE
from build_dev1178_skins import build_parts
import reuse_rig as r
from stage_skin_upgrade import sha, tree_hashes
HERE=Path(__file__).resolve().parent
ID='crimson_sealer'
C=copy.deepcopy(BASE)
C['root']=(535,1525)
C['occluded_legs']=True
C['pivots']=dict(pelvis=(535,529),torso=(535,430),head=(535,198),pack=(660,635),coat_l=(414,530),coat_r=(662,530),upper_r=(397,333),forearm_r=(315,480),hand_r=(230,471),staff=(230,471),upper_l=(682,335),forearm_l=(783,410),hand_l=(857,354),thigh_l=(435,750),shin_l=(386,1090),boot_l=(381,1320),thigh_r=(622,750),shin_r=(620,1090),boot_r=(625,1320))
C['poly']={
 'coat_l':[(350,450),(468,485),(535,680),(516,925),(471,1130),(436,1350),(313,1410),(218,1488),(64,1485),(123,1400),(114,1260),(105,1050),(139,828),(194,744),(273,624),(295,518)],
 'coat_r':[(598,450),(715,450),(806,535),(878,636),(910,851),(875,1010),(851,1131),(910,1305),(973,1451),(932,1477),(804,1465),(706,1415),(602,1405),(519,1393),(486,1270),(501,1020),(547,760)],
 'thigh_l':[(360,700),(500,700),(475,1090),(340,1120)],'thigh_r':[(550,700),(690,700),(685,1110),(570,1120)],
 'shin_l':[(340,1060),(470,1060),(429,1345),(326,1345)],'shin_r':[(570,1080),(685,1080),(676,1350),(563,1350)],
 'boot_l':[(343,1132),(423,1123),(434,1162),(417,1265),(404,1380),(415,1440),(421,1503),(410,1524),(332,1529),(330,1480),(335,1410),(330,1320),(338,1210)],
 'boot_r':[(581,1288),(657,1282),(667,1360),(666,1410),(698,1451),(741,1483),(742,1504),(584,1509),(574,1475),(580,1380)],
 'pelvis':[(442,449),(638,449),(668,509),(694,599),(657,701),(592,741),(480,720),(411,658),(412,553)],
 'torso':[(470,182),(597,179),(635,215),(694,237),(735,300),(760,345),(720,382),(666,401),(650,461),(615,511),(451,517),(428,470),(409,413),(347,426),(343,400),(383,346),(390,285),(437,261)],
 'pack':[(611,549),(688,549),(710,582),(726,640),(729,709),(695,753),(634,752),(611,713),(595,632)],
 'upper_r':[(379,337),(435,359),(451,402),(420,458),(380,505),(339,540),(302,520),(294,474),(335,416)],
 'forearm_r':[(255,473),(301,479),(351,475),(375,517),(350,570),(291,585),(252,559),(246,517)],
 'hand_r':[(204,441),(224,434),(244,437),(259,452),(270,479),(260,512),(245,523),(222,519),(205,503),(194,478),(198,455)],
 'upper_l':[(652,332),(707,332),(747,360),(764,394),(741,453),(709,475),(664,457),(642,400)],
 'forearm_l':[(731,389),(778,375),(813,350),(843,347),(852,375),(829,411),(790,457),(756,485),(718,462)],
 'hand_l':[(813,353),(836,333),(863,318),(867,309),(875,323),(874,345),(890,322),(900,309),(908,312),(906,333),(918,319),(930,319),(938,327),(920,349),(905,365),(884,377),(861,386),(834,380),(814,367)],
 'head':[(423,72),(466,25),(515,10),(567,7),(613,22),(633,63),(643,111),(634,148),(616,176),(595,195),(563,213),(508,211),(477,192),(447,169),(420,133)],
 'staff':[(212,5),(225,22),(232,63),(274,81),(313,114),(336,149),(357,183),(336,189),(331,222),(316,253),(282,281),(247,295),(250,328),(247,394),(243,434),(245,541),(255,774),(258,1120),(263,1390),(253,1482),(247,1523),(240,1478),(236,1390),(232,1120),(227,774),(217,541),(216,434),(212,393),(210,330),(204,294),(179,288),(148,274),(121,239),(109,195),(80,188),(111,176),(113,145),(131,116),(167,91),(203,68)]}
def build(source,output,preview):
 source,output,preview=map(lambda p:Path(p).resolve(),(source,output,preview));assert not output.exists() and output.parent.is_dir()
 catalog=HERE/'catalog.json'; baseline=sha(catalog);row=next(x for x in r.read(catalog)['actors'] if x['id']==ID)
 assert (row['conceptReview'],row['static'],row['rig'],row['runtime'],row['templateId'])==('pending','missing','missing','unregistered',None)
 with Image.open(source) as original, tempfile.TemporaryDirectory(prefix='sealer-candidate-') as td:
  assert original.mode=='RGBA' and original.size==(1024,1536)
  im=original.copy(); alpha=im.getchannel('A'); mask=Image.new('L',im.size); ImageDraw.Draw(mask).polygon([(725,0),(1023,0),(1023,302),(950,302),(914,308),(884,309),(852,309),(790,316),(725,316)],fill=255); alpha.paste(0,(0,0),mask); im.putalpha(alpha)
  tmp=Path(td);clean=tmp/'working.png';im.save(clean);parts=tmp/'parts';report=build_parts(im,C,ID,parts)
  workspace=tmp/'battle-assets';shutil.copytree(HERE.parent,workspace,ignore=shutil.ignore_patterns('__pycache__','candidates'))
  h=workspace/'characters';cat=r.read(h/'catalog.json');target=next(x for x in cat['actors'] if x['id']==ID);target['conceptReview']='approved';r.write(h/'catalog.json',cat)
  def run(script,*args):subprocess.run([sys.executable,str(h/script),*map(str,args)],check=True)
  run('prepare_static.py',clean,'--actor',ID,'--foot-x',C['root'][0],'--avatar-box',380,0,700,320)
  p=h/ID;shutil.copyfile(clean,p/'portrait_source.png');shutil.copyfile(source,p/'concept_original.png');m=r.read(p/'static_manifest.json');next(x for x in m['files'] if x['file']==ID+'/portrait_source.png')['sha256']=sha(clean);r.write(p/'static_manifest.json',m)
  r.write(p/'concept_provenance.json',dict(kind='independent_generated_full_body',originalSize=[1024,1536],sourceSHA256=sha(clean),originalSHA256=sha(source),originalFile='concept_original.png',workingAdjustment='Separate upper-right sigil excluded via explicit alpha mask; original preserved.',artReview='pending',roleApproval='pending; temporary isolated validator eligibility only',description='Burgundy robe, black bodice, bronze seal staff, red crystal. No new gameplay or FX track.'))
  run('reuse_rig.py','--actor',ID,'--donor',C['donor'],'--geometry',parts/'geometry.json','--parts',parts)
  r.write(p/'rig_draft/part_review.json',report)
  rev=r.read(p/'rig_draft/review.json');act=r.read(p/'rig_draft/motions.json')['actors'][0];assert act['animations']==r.donor_for(C['donor'])['animations']
  run('preview.py',preview,'--actor',ID)
  assert sha(catalog)==baseline and not (HERE/ID).exists()
  output.mkdir();shutil.copytree(p,output/ID)
  r.write(output/'candidate_manifest.json',dict(status='offline_candidate_not_applied',actor=ID,artReview='pending',conceptReview='pending',runtime='unregistered',baseCatalogSHA256=baseline,candidateFiles=tree_hashes(output/ID),donor=C['donor'],animationSHA256=rev['donorAnimationSHA256'],motions=len(act['animations']),frames=rev['frames'],jointChecks=rev['frames']*len(rev['jointPairs']),limitations='Approximate hidden surfaces; no visual or native runtime acceptance. Temporary catalog eligibility in disposable copy only.'))
if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('source');p.add_argument('output');p.add_argument('preview');a=p.parse_args();build(a.source,a.output,a.preview)

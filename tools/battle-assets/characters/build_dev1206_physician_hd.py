#!/usr/bin/env python3
"""Independent HD physician replacement candidate; retain DEV1203 provisional candidate."""
import argparse,copy,shutil,tempfile,subprocess,sys
from pathlib import Path
from PIL import Image,ImageDraw,ImageFilter
from build_dev1203_physician import C as BASE
from build_dev1178_skins import build_parts
import reuse_rig as r
from stage_skin_upgrade import sha,tree_hashes
HERE=Path(__file__).resolve().parent
ID='ossuary_physician'
C=copy.deepcopy(BASE)
C['root']=(450,1518)
C['pivots']=dict(pelvis=(548,530),torso=(548,450),head=(520,193),pack=(340,745),coat_l=(430,555),coat_r=(650,555),upper_l=(418,335),forearm_l=(310,482),hand_l=(247,407),upper_r=(650,335),forearm_r=(716,505),hand_r=(827,431),staff=(827,431),thigh_l=(414,735),shin_l=(355,1060),boot_l=(277,1330),thigh_r=(605,735),shin_r=(590,1080),boot_r=(557,1350))
C['poly']={
 'coat_l':[(275,470),(430,440),(520,560),(540,815),(502,1050),(476,1290),(450,1470),(405,1437),(335,1400),(298,1320),(260,1305),(230,1360),(130,1420),(120,1325),(85,1290),(53,1280),(111,1175),(89,1135),(158,1010),(188,931),(214,858),(195,760),(183,748),(230,620)],
 'coat_r':[(581,441),(658,442),(710,510),(754,635),(767,815),(742,915),(754,1090),(781,1260),(802,1300),(777,1413),(725,1430),(685,1380),(645,1434),(604,1400),(552,1350),(492,1280),(490,1080),(510,850),(530,650)],
 'thigh_l':[(365,700),(470,700),(443,1020),(415,1100),(300,1100),(320,910)],'thigh_r':[(550,700),(662,700),(665,1020),(640,1120),(535,1120),(540,900)],
 'shin_l':[(310,1020),(413,1020),(378,1230),(332,1350),(239,1350),(260,1170)],'shin_r':[(535,1050),(640,1050),(622,1240),(619,1370),(505,1370),(510,1190)],
 'boot_l':[(243,1300),(320,1290),(330,1370),(306,1430),(315,1500),(310,1522),(231,1524),(230,1480),(243,1400)],'boot_r':[(505,1300),(594,1300),(597,1400),(626,1440),(671,1468),(671,1501),(500,1500),(494,1470),(509,1390)],
 'pelvis':[(427,460),(650,458),(690,505),(689,620),(620,688),(500,706),(410,660),(380,560)],
 'torso':[(420,185),(567,175),(626,228),(661,268),(695,340),(675,421),(682,455),(639,485),(444,485),(398,440),(350,395),(331,310),(362,245)],
 'pack':[(252,648),(320,626),(394,638),(442,691),(436,795),(403,856),(328,879),(254,865),(231,827),(248,731)],
 'upper_l':[(345,335),(420,323),(451,392),(423,455),(394,503),(365,569),(309,581),(282,531),(300,475),(318,416)],
 'forearm_l':[(288,437),(336,450),(372,490),(347,535),(306,544),(269,503),(245,458)],
 'hand_l':[(116,280),(153,248),(197,268),(302,240),(339,288),(400,397),(306,429),(282,462),(247,480),(212,443),(198,413),(179,394),(147,350),(120,412),(115,404)],
 'upper_r':[(619,294),(663,310),(694,361),(706,414),(730,473),(692,517),(659,506),(628,450),(621,378)],
 'forearm_r':[(690,467),(723,457),(763,437),(794,418),(812,452),(795,482),(751,513),(716,550),(687,525)],
 'hand_r':[(795,407),(812,392),(842,387),(861,400),(859,425),(850,450),(832,467),(804,457),(787,438)],
 'head':[(372,79),(406,52),(451,29),(500,22),(550,28),(588,48),(608,83),(617,135),(608,175),(588,208),(551,228),(509,219),(462,191),(410,211),(352,251),(341,229),(370,172)],
 'staff':[(824,13),(859,5),(904,13),(949,38),(977,76),(994,111),(992,159),(974,198),(954,219),(927,242),(897,261),(885,278),(876,304),(863,342),(849,392),(849,470),(838,593),(827,741),(816,922),(805,1094),(794,1260),(795,1288),(806,1310),(790,1330),(802,1351),(788,1408),(771,1500),(758,1479),(748,1416),(737,1364),(747,1319),(755,1278),(763,1130),(772,950),(783,740),(795,590),(809,470),(810,390),(819,348),(804,314),(781,305),(772,276),(787,258),(768,239),(752,211),(722,188),(735,160),(739,117),(753,77),(783,66),(812,75),(828,59),(825,31)]}
C['labels']=['coat_l','coat_r','thigh_l','thigh_r','shin_l','shin_r','boot_l','boot_r','torso','pelvis','pack','upper_l','forearm_l','hand_l','upper_r','forearm_r','head','staff','hand_r']
OUTLINE=[(372,79),(406,52),(451,29),(500,22),(550,28),(588,48),(608,83),(617,135),(608,175),(588,208),(626,228),(661,268),(695,340),(697,440),(716,463),(763,437),(795,407),(812,392),(842,387),(861,400),(859,425),(850,450),(832,467),(795,482),(751,513),(756,635),(783,740),(767,815),(742,915),(754,1090),(781,1260),(802,1300),(777,1413),(725,1430),(685,1380),(645,1434),(626,1440),(671,1468),(671,1501),(500,1500),(494,1470),(505,1400),(450,1470),(405,1437),(335,1400),(315,1500),(310,1522),(231,1524),(230,1480),(243,1400),(230,1360),(130,1420),(120,1325),(85,1290),(53,1280),(111,1175),(89,1135),(158,1010),(188,931),(214,858),(195,760),(183,748),(230,620),(250,550),(245,458),(212,443),(198,413),(179,394),(147,350),(120,412),(115,404),(116,280),(153,248),(197,268),(302,240),(339,288),(352,251),(370,172)]
def extract(im):
 mask=Image.new('L',im.size);d=ImageDraw.Draw(mask);d.polygon(OUTLINE,fill=255);d.polygon(C['poly']['staff'],fill=255);im=im.copy();im.putalpha(mask.filter(ImageFilter.GaussianBlur(.45)));return im
def build(source,output,preview):
 source,output,preview=map(lambda p:Path(p).resolve(),(source,output,preview));assert not output.exists() and output.parent.is_dir()
 catalog=HERE/'catalog.json'; baseline=sha(catalog);row=next(x for x in r.read(catalog)['actors'] if x['id']==ID)
 assert (row['conceptReview'],row['static'],row['rig'],row['runtime'],row['templateId'])==('pending','missing','missing','unregistered',None)
 with Image.open(source) as im, tempfile.TemporaryDirectory(prefix='healer-candidate-') as td:
  assert im.mode=='RGBA' and im.size==(1024,1536)
  tmp=Path(td);raw=source; im=extract(im);source=tmp/'working.png';im.save(source);parts=tmp/'parts';report=build_parts(im,C,ID,parts)
  workspace=tmp/'battle-assets';shutil.copytree(HERE.parent,workspace,ignore=shutil.ignore_patterns('__pycache__','candidates'))
  h=workspace/'characters';cat=r.read(h/'catalog.json');target=next(x for x in cat['actors'] if x['id']==ID);target['conceptReview']='approved';r.write(h/'catalog.json',cat)
  def run(script,*args):subprocess.run([sys.executable,str(h/script),*map(str,args)],check=True)
  run('prepare_static.py',source,'--actor',ID,'--foot-x',C['root'][0],'--avatar-box',340,0,670,330)
  p=h/ID;shutil.copyfile(source,p/'portrait_source.png');m=r.read(p/'static_manifest.json');next(x for x in m['files'] if x['file']==ID+'/portrait_source.png')['sha256']=sha(source);r.write(p/'static_manifest.json',m)
  shutil.copyfile(raw,p/'concept_original.png')
  r.write(p/'concept_provenance.json',dict(originalSHA256=sha(raw),workingAdjustment='Manual silhouette extraction at native resolution; book grouped with hand_l',kind='independent_generated_full_body',originalSize=[1024,1536],sourceSHA256=sha(source),artReview='pending',roleApproval='pending; temporary isolated validator eligibility only',description='Silver-haired physician, bone-white robe, green observation staff and open anatomy book. Visual approval pending.'))
  run('reuse_rig.py','--actor',ID,'--donor',C['donor'],'--geometry',parts/'geometry.json','--parts',parts)
  r.write(p/'rig_draft/part_review.json',report)
  rev=r.read(p/'rig_draft/review.json');act=r.read(p/'rig_draft/motions.json')['actors'][0];assert act['animations']==r.donor_for(C['donor'])['animations']
  prior=HERE.parent/'candidates/DEV1203-ossuary-physician'/ID/'rig_draft/motions.json';old=r.read(prior)['actors'][0];assert old['animations']==act['animations'] and {(x['name'],x['bone']) for x in old['slots']}=={(x['name'],x['bone']) for x in act['slots']}
  run('preview.py',preview,'--actor',ID)
  assert sha(catalog)==baseline and not (HERE/ID).exists()
  output.mkdir();shutil.copytree(p,output/ID)
  r.write(output/'candidate_manifest.json',dict(status='offline_candidate_not_applied',actor=ID,artReview='pending',conceptReview='pending',runtime='unregistered',baseCatalogSHA256=baseline,candidateFiles=tree_hashes(output/ID),donor=C['donor'],animationSHA256=rev['donorAnimationSHA256'],motions=len(act['animations']),frames=rev['frames'],jointChecks=rev['frames']*len(rev['jointPairs']),limitations='Approximate hidden surfaces; no visual or native runtime acceptance. Temporary catalog eligibility in disposable copy only.'))
if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('source');p.add_argument('output');p.add_argument('preview');a=p.parse_args();build(a.source,a.output,a.preview)

#!/usr/bin/env python3
"""Unapproved examiner candidate, built using a disposable catalog copy only."""
import argparse, copy, shutil, tempfile, subprocess, sys
from pathlib import Path
from PIL import Image
from build_dev1192_abyss import C as BASE
from build_dev1178_skins import build_parts
import reuse_rig as r
from stage_skin_upgrade import sha, tree_hashes
HERE=Path(__file__).resolve().parent
ID='sanctum_examiner'
C=copy.deepcopy(BASE)
C['root']=(550,1518)
C['pivots']=dict(pelvis=(565,566),torso=(565,466),head=(565,188),pack=(423,680),coat_l=(430,566),coat_r=(682,566),upper_r=(405,340),forearm_r=(340,490),hand_r=(272,432),staff=(272,432),upper_l=(735,345),forearm_l=(790,530),hand_l=(765,590),thigh_l=(440,750),shin_l=(425,1100),boot_l=(413,1300),thigh_r=(640,750),shin_r=(640,1100),boot_r=(640,1300))
C['poly'].update({
 'coat_l':[(340,420),(470,455),(535,650),(530,950),(510,1210),(467,1335),(355,1380),(235,1325),(200,1200),(185,1080),(230,990),(270,850),(300,680),(310,540)],
 'coat_r':[(620,420),(745,450),(788,650),(790,850),(825,1070),(825,1240),(795,1360),(720,1380),(610,1370),(500,1350),(515,1070),(540,800)],
 'thigh_l':[(360,710),(520,710),(510,960),(480,1120),(370,1120)],'thigh_r':[(570,710),(705,710),(710,960),(685,1120),(580,1120)],
 'shin_l':[(370,1070),(480,1070),(470,1320),(365,1320)],'shin_r':[(580,1070),(695,1070),(688,1320),(580,1320)],
 'boot_l':[(368,1230),(468,1230),(470,1345),(451,1440),(458,1493),(451,1519),(362,1521),(360,1470),(370,1380)],
 'boot_r':[(582,1240),(684,1240),(685,1350),(690,1410),(742,1452),(764,1484),(756,1500),(580,1500),(575,1450),(585,1370)],
 'pelvis':[(470,490),(650,490),(706,545),(707,650),(661,730),(456,733),(423,650),(430,555)],
 'torso':[(482,180),(641,186),(704,245),(754,285),(797,390),(809,429),(759,452),(701,437),(696,505),(662,552),(474,553),(434,506),(419,453),(365,445),(315,395),(350,330),(409,270)],
 'pack':[(385,548),(502,550),(525,613),(514,740),(497,813),(442,845),(341,838),(312,798),(320,707),(347,631)],
 'upper_r':[(365,350),(423,382),(457,423),(433,469),(385,519),(345,535),(310,502),(321,445)],
 'forearm_r':[(284,435),(325,448),(368,479),(380,521),(353,571),(306,609),(262,572),(251,518)],
 'hand_r':[(240,396),(271,385),(299,391),(311,414),(310,448),(298,477),(269,482),(241,465),(230,435)],
 'upper_l':[(690,369),(755,380),(791,430),(800,488),(778,542),(724,544),(697,497)],
 'forearm_l':[(733,491),(790,490),(824,530),(831,595),(818,656),(785,742),(750,772),(721,710),(710,625)],
 'hand_l':[(714,567),(744,540),(758,515),(809,465),(835,451),(856,469),(850,490),(811,528),(798,548),(818,579),(811,610),(789,638),(754,639),(719,615),(694,638),(685,619)],
 'head':[(489,49),(534,20),(581,16),(617,29),(641,67),(651,105),(643,141),(627,172),(599,199),(562,215),(520,188),(495,155),(478,112),(480,76)],
 'staff':[(265,3),(283,16),(290,51),(332,65),(356,91),(376,132),(379,181),(387,220),(368,243),(345,242),(329,222),(337,196),(351,189),(354,151),(339,135),(326,180),(303,211),(299,295),(291,357),(290,395),(296,542),(297,817),(302,1090),(307,1375),(307,1410),(300,1528),(281,1412),(278,1375),(275,1090),(271,817),(267,542),(263,394),(260,357),(257,290),(252,213),(232,190),(219,160),(220,202),(230,247),(233,289),(232,340),(213,351),(209,310),(213,265),(207,202),(205,167),(183,145),(180,124),(194,105),(215,78),(245,58),(259,48)]})
def build(source,output,preview):
 source,output,preview=map(lambda p:Path(p).resolve(),(source,output,preview));assert not output.exists() and output.parent.is_dir()
 catalog=HERE/'catalog.json'; baseline=sha(catalog);row=next(x for x in r.read(catalog)['actors'] if x['id']==ID)
 assert (row['conceptReview'],row['static'],row['rig'],row['runtime'],row['templateId'])==('pending','missing','missing','unregistered',None)
 with Image.open(source) as im, tempfile.TemporaryDirectory(prefix='examiner-candidate-') as td:
  assert im.mode=='RGBA' and im.size==(1024,1536)
  tmp=Path(td);parts=tmp/'parts';report=build_parts(im,C,ID,parts)
  workspace=tmp/'battle-assets';shutil.copytree(HERE.parent,workspace,ignore=shutil.ignore_patterns('__pycache__','candidates'))
  h=workspace/'characters';cat=r.read(h/'catalog.json');target=next(x for x in cat['actors'] if x['id']==ID);target['conceptReview']='approved';r.write(h/'catalog.json',cat)
  def run(script,*args):subprocess.run([sys.executable,str(h/script),*map(str,args)],check=True)
  run('prepare_static.py',source,'--actor',ID,'--foot-x',C['root'][0],'--avatar-box',435,0,755,320)
  p=h/ID;shutil.copyfile(source,p/'portrait_source.png');m=r.read(p/'static_manifest.json');next(x for x in m['files'] if x['file']==ID+'/portrait_source.png')['sha256']=sha(source);r.write(p/'static_manifest.json',m)
  r.write(p/'concept_provenance.json',dict(kind='independent_generated_full_body',originalSize=[1024,1536],sourceSHA256=sha(source),artReview='pending',roleApproval='pending; temporary isolated validator eligibility only',description='Ivory mantle, slate-blue robe, sealed documents and bronze examiner staff. Scroll is part of the free-hand slot; design pending review.'))
  run('reuse_rig.py','--actor',ID,'--donor',C['donor'],'--geometry',parts/'geometry.json','--parts',parts)
  r.write(p/'rig_draft/part_review.json',report)
  rev=r.read(p/'rig_draft/review.json');act=r.read(p/'rig_draft/motions.json')['actors'][0];assert act['animations']==r.donor_for(C['donor'])['animations']
  run('preview.py',preview,'--actor',ID)
  assert sha(catalog)==baseline and not (HERE/ID).exists()
  output.mkdir();shutil.copytree(p,output/ID)
  r.write(output/'candidate_manifest.json',dict(status='offline_candidate_not_applied',actor=ID,artReview='pending',conceptReview='pending',runtime='unregistered',baseCatalogSHA256=baseline,candidateFiles=tree_hashes(output/ID),donor=C['donor'],animationSHA256=rev['donorAnimationSHA256'],motions=len(act['animations']),frames=rev['frames'],jointChecks=rev['frames']*len(rev['jointPairs']),limitations='Approximate hidden surfaces; no visual or native runtime acceptance. Temporary catalog eligibility in disposable copy only.'))
if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('source');p.add_argument('output');p.add_argument('preview');a=p.parse_args();build(a.source,a.output,a.preview)

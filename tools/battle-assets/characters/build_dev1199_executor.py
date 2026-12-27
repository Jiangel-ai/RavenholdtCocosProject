#!/usr/bin/env python3
"""Pending executor candidate, isolated from the production catalog."""
import argparse, copy, shutil, tempfile, subprocess, sys
from pathlib import Path
from PIL import Image
from build_dev1190_duelist import C as BASE
from build_dev1178_skins import build_parts
import reuse_rig as r
from stage_skin_upgrade import sha, tree_hashes
HERE=Path(__file__).resolve().parent
ID='crimson_executor'
C=copy.deepcopy(BASE)
C['root']=(504,1525)
C['pivots']=dict(pelvis=(540,575),torso=(540,510),head=(518,177),coat_back=(530,575),coat_l=(420,575),coat_r=(647,575),upper_l=(370,330),forearm_l=(310,520),hand_l=(300,730),sword=(310,781),upper_r=(630,330),forearm_r=(690,530),hand_r=(728,720),thigh_l=(455,720),shin_l=(425,1020),boot_l=(323,1380),thigh_r=(585,720),shin_r=(600,1050),boot_r=(580,1370))
C['poly']={
 'coat_back':[(260,220),(430,235),(540,575),(650,575),(700,860),(710,1120),(650,1190),(473,1195),(350,1135),(228,1150),(160,1220),(65,1050),(40,780),(160,555)],
 'coat_l':[(390,498),(520,530),(515,710),(469,825),(402,930),(350,1050),(270,1120),(225,1090),(250,970),(292,820),(320,670)],
 'coat_r':[(590,505),(657,530),(694,705),(710,875),(742,995),(705,1030),(675,1120),(632,1100),(619,950),(600,790)],
 'thigh_l':[(410,700),(540,700),(535,840),(480,1010),(460,1060),(365,1045),(362,935)],
 'thigh_r':[(535,700),(635,700),(670,850),(658,1065),(550,1095),(530,950)],
 'shin_l':[(366,974),(471,970),(463,1085),(402,1190),(365,1400),(276,1400),(285,1240),(310,1120)],
 'shin_r':[(539,1010),(655,1010),(647,1165),(628,1390),(525,1390),(526,1200)],
 'boot_l':[(278,1330),(370,1330),(370,1420),(372,1510),(355,1530),(267,1525),(265,1450)],
 'boot_r':[(525,1320),(625,1320),(637,1400),(693,1420),(744,1450),(741,1480),(523,1483),(520,1420)],
 'pelvis':[(420,490),(630,490),(667,560),(675,685),(625,765),(540,780),(472,750),(386,721),(360,630)],
 'torso':[(419,159),(573,160),(628,202),(675,275),(690,360),(643,432),(638,514),(600,553),(449,550),(421,497),(423,410),(352,430),(255,347),(274,259),(344,210)],
 'upper_l':[(307,385),(391,383),(422,420),(395,475),(357,545),(272,555),(257,511),(280,446)],
 'forearm_l':[(268,475),(346,481),(371,535),(349,608),(336,691),(255,702),(255,632),(268,548)],
 'hand_l':[(268,671),(321,670),(339,704),(341,749),(326,790),(306,812),(273,801),(251,766),(258,716)],
 'upper_r':[(623,365),(666,370),(687,422),(698,489),(719,541),(651,561),(624,484)],
 'forearm_r':[(654,520),(723,508),(728,565),(739,635),(762,705),(706,718),(680,657),(661,594)],
 'hand_r':[(702,690),(750,688),(765,729),(759,767),(735,800),(714,811),(699,787),(699,745)],
 'head':[(426,58),(462,22),(514,7),(567,14),(607,43),(623,83),(610,135),(594,161),(572,188),(528,201),(481,177),(453,144),(422,100)],
 'sword':[(304,754),(320,752),(329,781),(342,801),(380,802),(397,792),(411,809),(398,828),(364,835),(347,853),(363,920),(489,1513),(484,1517),(469,1480),(320,890),(302,865),(285,865),(253,879),(238,860),(253,837),(273,826),(297,810)]}
def build(source,output,preview):
 source,output,preview=map(lambda p:Path(p).resolve(),(source,output,preview));assert not output.exists() and output.parent.is_dir()
 catalog=HERE/'catalog.json'; baseline=sha(catalog);row=next(x for x in r.read(catalog)['actors'] if x['id']==ID)
 assert (row['conceptReview'],row['static'],row['rig'],row['runtime'],row['templateId'])==('pending','missing','missing','unregistered',None)
 with Image.open(source) as im, tempfile.TemporaryDirectory(prefix='executor-candidate-') as td:
  assert im.mode=='RGBA' and im.size==(1024,1536)
  tmp=Path(td);parts=tmp/'parts';report=build_parts(im,C,ID,parts)
  workspace=tmp/'battle-assets';shutil.copytree(HERE.parent,workspace,ignore=shutil.ignore_patterns('__pycache__','candidates'))
  h=workspace/'characters';cat=r.read(h/'catalog.json');target=next(x for x in cat['actors'] if x['id']==ID);target['conceptReview']='approved';r.write(h/'catalog.json',cat)
  def run(script,*args):subprocess.run([sys.executable,str(h/script),*map(str,args)],check=True)
  run('prepare_static.py',source,'--actor',ID,'--foot-x',C['root'][0],'--avatar-box',380,0,700,320)
  p=h/ID;shutil.copyfile(source,p/'portrait_source.png');m=r.read(p/'static_manifest.json');next(x for x in m['files'] if x['file']==ID+'/portrait_source.png')['sha256']=sha(source);r.write(p/'static_manifest.json',m)
  r.write(p/'concept_provenance.json',dict(kind='independent_generated_full_body',originalSize=[1024,1536],sourceSHA256=sha(source),artReview='pending',roleApproval='pending; temporary isolated validator eligibility only',description='Black iron armor, burgundy mantle and independent contract sword; design pending review.'))
  run('reuse_rig.py','--actor',ID,'--donor',C['donor'],'--geometry',parts/'geometry.json','--parts',parts)
  r.write(p/'rig_draft/part_review.json',report)
  rev=r.read(p/'rig_draft/review.json');act=r.read(p/'rig_draft/motions.json')['actors'][0];assert act['animations']==r.donor_for(C['donor'])['animations']
  run('preview.py',preview,'--actor',ID)
  assert sha(catalog)==baseline and not (HERE/ID).exists()
  output.mkdir();shutil.copytree(p,output/ID)
  r.write(output/'candidate_manifest.json',dict(status='offline_candidate_not_applied',actor=ID,artReview='pending',conceptReview='pending',runtime='unregistered',baseCatalogSHA256=baseline,candidateFiles=tree_hashes(output/ID),donor=C['donor'],animationSHA256=rev['donorAnimationSHA256'],motions=len(act['animations']),frames=rev['frames'],jointChecks=rev['frames']*len(rev['jointPairs']),limitations='Approximate hidden surfaces; no visual or native runtime acceptance. Temporary catalog eligibility in disposable copy only.'))
if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('source');p.add_argument('output');p.add_argument('preview');a=p.parse_args();build(a.source,a.output,a.preview)

#!/usr/bin/env python3
"""Ember marksman candidate: independent bow art, exact Archer reuse."""
import argparse, shutil, tempfile, subprocess, sys
from pathlib import Path
from PIL import Image
from build_dev1178_skins import build_parts
import reuse_rig as r
from stage_skin_upgrade import sha, tree_hashes
HERE=Path(__file__).resolve().parent
ID='ember_marksman'
C=dict(donor='runtime:archer',root=(488,1526),pivots=dict(body=(475,808),head=(477,219),weapon_arm=(603,370),thighL=(403,802),thighR=(565,802),shinL=(351,1065),shinR=(579,1065)),poly={
 'body':[(190,90),(329,91),(385,205),(530,207),(610,256),(658,334),(643,452),(626,532),(655,650),(685,809),(641,902),(562,883),(504,1004),(440,1046),(405,903),(334,916),(302,1047),(176,1090),(98,1047),(52,864),(27,694),(82,570),(174,463),(233,389),(263,333),(234,241)],
 'thighL':[(349,755),(457,763),(465,871),(427,993),(397,1084),(315,1103),(275,1066),(311,949),(321,836)],
 'thighR':[(510,775),(606,779),(644,865),(636,995),(627,1090),(534,1106),(510,1038),(492,922)],
 'shinL':[(303,1035),(401,1058),(399,1130),(367,1238),(342,1359),(321,1432),(332,1505),(320,1535),(228,1535),(229,1460),(248,1350),(246,1242),(255,1150)],
 'shinR':[(521,1030),(630,1054),(646,1148),(628,1262),(632,1370),(678,1421),(740,1474),(739,1505),(554,1515),(548,1460),(545,1360),(529,1267),(522,1155)],
 'head':[(352,66),(394,26),(451,7),(501,7),(541,29),(564,67),(580,103),(569,140),(559,171),(532,196),(510,231),(466,244),(427,229),(393,249),(339,237),(325,185),(334,117)],
 'weapon_arm':[(600,342),(638,357),(642,448),(655,488),(690,524),(711,572),(743,623),(774,649),(798,654),(826,670),(832,692),(817,720),(786,735),(756,714),(721,676),(683,632),(648,589),(627,542),(607,495)],
 'bow':[(975,157),(983,169),(978,184),(950,183),(923,205),(908,238),(900,283),(905,322),(923,368),(938,415),(943,473),(927,499),(904,540),(876,571),(844,606),(832,646),(817,675),(800,717),(782,755),(772,795),(780,835),(766,869),(742,905),(708,935),(666,966),(632,984),(627,975),(662,950),(699,915),(722,870),(734,818),(738,774),(756,725),(775,681),(792,639),(819,587),(851,550),(881,509),(900,467),(906,422),(900,380),(888,337),(880,290),(881,248),(894,209),(923,181),(953,167)]},
 draw=['thighR','shinR','thighL','shinL','body','head','bow','weapon_arm'],labels=['body','thighL','thighR','shinL','shinR','head','bow','weapon_arm'],attachments={'bow':'weapon_arm'},pairs=[('body','head',52),('body','weapon_arm',70),('weapon_arm','bow',45),('body','thighL',65),('body','thighR',65),('thighL','shinL',55),('thighR','shinR',55)],joint_centers={('weapon_arm','bow'):(792,690)},hidden=['body','thighL','thighR','shinL','shinR','bow'])
def build(source,output,preview):
 source,output,preview=map(lambda p:Path(p).resolve(),(source,output,preview));assert not output.exists() and output.parent.is_dir()
 catalog=HERE/'catalog.json'; baseline=sha(catalog);row=next(x for x in r.read(catalog)['actors'] if x['id']==ID)
 assert (row['conceptReview'],row['static'],row['rig'],row['runtime'],row['templateId'])==('pending','missing','missing','unregistered',None)
 with Image.open(source) as im, tempfile.TemporaryDirectory(prefix='ember-marksman-candidate-') as td:
  assert im.mode=='RGBA' and im.size==(1024,1536)
  tmp=Path(td);parts=tmp/'parts';report=build_parts(im,C,ID,parts)
  workspace=tmp/'battle-assets';shutil.copytree(HERE.parent,workspace,ignore=shutil.ignore_patterns('__pycache__','candidates'))
  h=workspace/'characters';cat=r.read(h/'catalog.json');target=next(x for x in cat['actors'] if x['id']==ID);target['conceptReview']='approved';r.write(h/'catalog.json',cat)
  def run(script,*args):subprocess.run([sys.executable,str(h/script),*map(str,args)],check=True)
  run('prepare_static.py',source,'--actor',ID,'--foot-x',C['root'][0],'--avatar-box',310,0,620,310)
  p=h/ID;shutil.copyfile(source,p/'portrait_source.png');m=r.read(p/'static_manifest.json');next(x for x in m['files'] if x['file']==ID+'/portrait_source.png')['sha256']=sha(source);r.write(p/'static_manifest.json',m)
  r.write(p/'concept_provenance.json',dict(kind='independent_generated_full_body',originalSize=[1024,1536],sourceSHA256=sha(source),artReview='pending',roleApproval='pending; temporary isolated validator eligibility only',description='Ember orange scarf, weathered leather armor, quiver and recurve bow; visual review pending.'))
  run('reuse_rig.py','--actor',ID,'--donor',C['donor'],'--geometry',parts/'geometry.json','--parts',parts)
  r.write(p/'rig_draft/part_review.json',report)
  rev=r.read(p/'rig_draft/review.json');act=r.read(p/'rig_draft/motions.json')['actors'][0];assert act['animations']==r.donor_for(C['donor'])['animations']
  run('preview.py',preview,'--actor',ID)
  assert sha(catalog)==baseline and not (HERE/ID).exists()
  output.mkdir();shutil.copytree(p,output/ID)
  r.write(output/'candidate_manifest.json',dict(status='offline_candidate_not_applied',actor=ID,artReview='pending',conceptReview='pending',runtime='unregistered',baseCatalogSHA256=baseline,candidateFiles=tree_hashes(output/ID),donor=C['donor'],animationSHA256=rev['donorAnimationSHA256'],motions=len(act['animations']),frames=rev['frames'],jointChecks=rev['frames']*len(rev['jointPairs']),limitations='Approximate hidden surfaces; no visual or native runtime acceptance. Temporary catalog eligibility in disposable copy only.'))

if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('source');p.add_argument('output');p.add_argument('preview');a=p.parse_args();build(a.source,a.output,a.preview)

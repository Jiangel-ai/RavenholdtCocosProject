#!/usr/bin/env python3
"""Abyss altered candidate: fixed crystal arm, exact enemy motion reuse."""
import argparse, shutil, tempfile, subprocess, sys
from pathlib import Path
from PIL import Image
import numpy as np
from build_dev1178_skins import build_parts
import reuse_rig as r
from stage_skin_upgrade import sha, tree_hashes
HERE=Path(__file__).resolve().parent
ID='abyss_altered'
C=dict(donor='runtime:enemy',root=(550,1530),pivots=dict(body=(552,800),head=(564,208),weapon_arm=(407,308),thighL=(460,825),thighR=(642,825),shinL=(432,1083),shinR=(651,1100)),poly={
 'body':[(365,195),(505,187),(615,200),(700,265),(735,353),(773,416),(805,566),(829,691),(838,788),(813,842),(760,851),(730,787),(718,704),(695,661),(731,855),(760,1025),(717,1133),(604,1141),(555,1205),(520,1114),(473,1190),(399,1240),(335,1300),(253,1397),(214,1342),(150,1190),(177,1050),(259,977),(340,893),(365,765),(396,648),(410,540),(402,442),(360,390),(339,316)],
 'thighL':[(389,824),(530,805),(540,927),(507,1041),(486,1137),(361,1145),(354,1053),(377,933)],
 'thighR':[(579,802),(716,798),(737,941),(725,1056),(705,1134),(581,1146),(565,1063),(571,941)],
 'shinL':[(361,1035),(487,1057),(477,1145),(446,1231),(424,1374),(410,1443),(411,1517),(387,1535),(302,1535),(297,1500),(309,1412),(314,1280),(328,1170)],
 'shinR':[(573,1062),(716,1080),(708,1183),(694,1280),(701,1370),(738,1420),(796,1450),(825,1470),(825,1500),(595,1507),(592,1460),(602,1370),(590,1268),(577,1170)],
 'head':[(442,75),(475,29),(521,9),(568,4),(617,10),(657,30),(682,64),(698,120),(691,173),(676,207),(687,244),(650,258),(582,244),(542,213),(503,204),(450,188),(416,170),(423,125)],
 'weapon_arm':[(370,158),(393,185),(422,214),(452,243),(450,296),(428,366),(409,429),(367,490),(350,539),(347,590),(333,647),(331,690),(309,730),(339,779),(342,821),(334,854),(314,831),(317,870),(294,919),(264,899),(251,905),(219,874),(207,834),(211,779),(195,741),(204,703),(193,659),(155,545),(178,558),(180,508),(198,523),(198,432),(229,480),(245,431),(232,352),(233,281),(262,318),(280,234),(310,260),(312,191),(343,230),(369,226)]},
 draw=['thighR','shinR','thighL','shinL','body','head','weapon_arm'],labels=['body','thighL','thighR','shinL','shinR','head','weapon_arm'],attachments={},pairs=[('body','head',55),('body','weapon_arm',70),('body','thighL',70),('body','thighR',70),('thighL','shinL',58),('thighR','shinR',58)],hidden=[])
def build(source,output,preview):
 source,output,preview=map(lambda p:Path(p).resolve(),(source,output,preview));assert not output.exists() and output.parent.is_dir()
 catalog=HERE/'catalog.json'; baseline=sha(catalog);row=next(x for x in r.read(catalog)['actors'] if x['id']==ID)
 assert (row['conceptReview'],row['static'],row['rig'],row['runtime'],row['templateId'])==('pending','missing','missing','unregistered',None)
 with Image.open(source) as im, tempfile.TemporaryDirectory(prefix='abyss-altered-candidate-') as td:
  assert im.mode=='RGBA' and im.size==(1024,1536)
  tmp=Path(td);raw=source; data=np.array(im); data[data[:,:,3]<=10]=0; im=Image.fromarray(data); source=tmp/'working.png';im.save(source);parts=tmp/'parts';report=build_parts(im,C,ID,parts)
  workspace=tmp/'battle-assets';shutil.copytree(HERE.parent,workspace,ignore=shutil.ignore_patterns('__pycache__','candidates'))
  h=workspace/'characters';cat=r.read(h/'catalog.json');target=next(x for x in cat['actors'] if x['id']==ID);target['conceptReview']='approved';r.write(h/'catalog.json',cat)
  def run(script,*args):subprocess.run([sys.executable,str(h/script),*map(str,args)],check=True)
  run('prepare_static.py',source,'--actor',ID,'--foot-x',C['root'][0],'--avatar-box',405,0,715,310)
  p=h/ID;shutil.copyfile(source,p/'portrait_source.png');m=r.read(p/'static_manifest.json');next(x for x in m['files'] if x['file']==ID+'/portrait_source.png')['sha256']=sha(source);r.write(p/'static_manifest.json',m)
  shutil.copyfile(raw,p/'concept_original.png')
  r.write(p/'concept_provenance.json',dict(originalSHA256=sha(raw),workingAdjustment='Alpha <= 10 cleared; original preserved',kind='independent_generated_full_body',originalSize=[1024,1536],sourceSHA256=sha(source),artReview='pending',roleApproval='pending; temporary isolated validator eligibility only',description='Dark purple hood, fixed crystalline arm, no handheld weapon or transformation; visual review pending.'))
  run('reuse_rig.py','--actor',ID,'--donor',C['donor'],'--geometry',parts/'geometry.json','--parts',parts)
  r.write(p/'rig_draft/part_review.json',report)
  rev=r.read(p/'rig_draft/review.json');act=r.read(p/'rig_draft/motions.json')['actors'][0];assert act['animations']==r.donor_for(C['donor'])['animations']
  run('preview.py',preview,'--actor',ID)
  assert sha(catalog)==baseline and not (HERE/ID).exists()
  output.mkdir();shutil.copytree(p,output/ID)
  r.write(output/'candidate_manifest.json',dict(status='offline_candidate_not_applied',actor=ID,artReview='pending',conceptReview='pending',runtime='unregistered',baseCatalogSHA256=baseline,candidateFiles=tree_hashes(output/ID),donor=C['donor'],animationSHA256=rev['donorAnimationSHA256'],motions=len(act['animations']),frames=rev['frames'],jointChecks=rev['frames']*len(rev['jointPairs']),limitations='Approximate hidden surfaces; no visual or native runtime acceptance. Temporary catalog eligibility in disposable copy only.'))

if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('source');p.add_argument('output');p.add_argument('preview');a=p.parse_args();build(a.source,a.output,a.preview)

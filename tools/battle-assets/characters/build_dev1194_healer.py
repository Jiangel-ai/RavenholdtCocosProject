#!/usr/bin/env python3
"""Unapproved healer candidate, built using a disposable catalog copy only."""
import argparse, copy, shutil, tempfile, subprocess, sys
from pathlib import Path
from PIL import Image
from build_dev1180_morn import C as BASE
from build_dev1178_skins import build_parts
import reuse_rig as r
from stage_skin_upgrade import sha, tree_hashes
HERE=Path(__file__).resolve().parent
ID='sanctum_healer'
C=copy.deepcopy(BASE)
C['root']=(465,1520)
C['pivots']=dict(pelvis=(530,550),torso=(530,460),head=(515,190),pack=(386,755),coat_l=(435,550),coat_r=(650,550),upper_l=(360,340),forearm_l=(386,535),hand_l=(510,586),upper_r=(650,340),forearm_r=(700,520),hand_r=(790,465),staff=(794,465),thigh_l=(380,750),shin_l=(341,1100),boot_l=(333,1390),thigh_r=(586,750),shin_r=(535,1100),boot_r=(541,1390))
C['poly']={
 'coat_l':[(338,380),(445,455),(510,630),(476,900),(455,1180),(412,1320),(347,1370),(270,1410),(180,1460),(140,1400),(165,1260),(124,1120),(119,945),(180,710),(195,540),(210,460)],
 'coat_r':[(575,410),(660,420),(712,560),(735,750),(751,960),(785,1130),(827,1250),(755,1300),(749,1370),(665,1450),(590,1390),(470,1360),(465,1150),(485,900),(505,650)],
 'thigh_l':[(325,690),(445,690),(440,930),(397,1130),(300,1130),(310,950)],'thigh_r':[(530,690),(640,690),(620,920),(590,1130),(495,1130),(510,950)],
 'shin_l':[(300,1090),(397,1090),(389,1280),(380,1400),(282,1400),(287,1250)],'shin_r':[(490,1090),(590,1090),(590,1280),(578,1400),(490,1400)],
 'boot_l':[(295,1300),(380,1290),(371,1390),(365,1440),(383,1480),(387,1529),(280,1532),(274,1490),(280,1410)],'boot_r':[(490,1300),(580,1300),(571,1420),(610,1460),(654,1481),(655,1512),(482,1515),(475,1480),(487,1400)],
 'pelvis':[(435,485),(633,485),(674,545),(680,630),(617,724),(447,730),(408,660),(406,550)],
 'torso':[(411,176),(582,181),(640,235),(682,310),(704,421),(654,461),(634,520),(604,553),(435,550),(395,510),(383,435),(294,450),(248,430),(280,358),(324,295),(370,231)],
 'pack':[(325,642),(433,633),(480,668),(490,778),(461,899),(408,930),(301,922),(270,880),(269,793),(290,715)],
 'upper_l':[(304,392),(387,398),(433,446),(439,501),(416,557),(360,573),(304,548),(278,491)],'forearm_l':[(379,510),(433,516),(476,542),(496,560),(478,607),(431,613),(389,586),(360,554)],'hand_l':[(481,558),(519,551),(545,563),(561,585),(552,610),(527,635),(501,630),(480,612),(465,588)],
 'upper_r':[(621,303),(674,316),(699,372),(707,437),(713,506),(672,544),(625,498),(614,411)],'forearm_r':[(673,485),(720,483),(752,455),(785,441),(807,474),(791,521),(752,560),(696,591),(669,555)],'hand_r':[(765,446),(784,429),(806,427),(825,440),(833,460),(826,484),(813,511),(789,514),(771,493),(756,468)],
 'head':[(373,103),(402,55),(455,16),(511,3),(562,14),(604,48),(624,91),(627,135),(608,166),(582,194),(549,213),(496,210),(452,188),(410,198),(371,238),(348,237),(356,190)],
 'staff':[(809,125),(833,153),(839,177),(862,201),(882,234),(916,269),(916,304),(896,341),(871,362),(862,406),(881,449),(884,516),(865,572),(873,651),(882,714),(849,772),(832,736),(830,680),(820,595),(811,535),(806,514),(795,553),(791,650),(777,744),(775,788),(765,825),(746,798),(747,757),(756,689),(762,608),(772,520),(780,420),(778,369),(749,346),(735,318),(731,268),(747,225),(774,198),(792,188),(789,156)]}
def build(source,output,preview):
 source,output,preview=map(lambda p:Path(p).resolve(),(source,output,preview));assert not output.exists() and output.parent.is_dir()
 catalog=HERE/'catalog.json'; baseline=sha(catalog);row=next(x for x in r.read(catalog)['actors'] if x['id']==ID)
 assert (row['conceptReview'],row['static'],row['rig'],row['runtime'],row['templateId'])==('pending','missing','missing','unregistered',None)
 with Image.open(source) as im, tempfile.TemporaryDirectory(prefix='healer-candidate-') as td:
  assert im.mode=='RGBA' and im.size==(1024,1536)
  tmp=Path(td);parts=tmp/'parts';report=build_parts(im,C,ID,parts)
  workspace=tmp/'battle-assets';shutil.copytree(HERE.parent,workspace,ignore=shutil.ignore_patterns('__pycache__','candidates'))
  h=workspace/'characters';cat=r.read(h/'catalog.json');target=next(x for x in cat['actors'] if x['id']==ID);target['conceptReview']='approved';r.write(h/'catalog.json',cat)
  def run(script,*args):subprocess.run([sys.executable,str(h/script),*map(str,args)],check=True)
  run('prepare_static.py',source,'--actor',ID,'--foot-x',C['root'][0],'--avatar-box',335,0,655,320)
  p=h/ID;shutil.copyfile(source,p/'portrait_source.png');m=r.read(p/'static_manifest.json');next(x for x in m['files'] if x['file']==ID+'/portrait_source.png')['sha256']=sha(source);r.write(p/'static_manifest.json',m)
  r.write(p/'concept_provenance.json',dict(kind='independent_generated_full_body',originalSize=[1024,1536],sourceSHA256=sha(source),artReview='pending',roleApproval='pending; temporary isolated validator eligibility only',description='Ivory travel robes, medical satchel and short healing staff. Ornate gold trim and floral staff details are unapproved design choices.'))
  run('reuse_rig.py','--actor',ID,'--donor',C['donor'],'--geometry',parts/'geometry.json','--parts',parts)
  r.write(p/'rig_draft/part_review.json',report)
  rev=r.read(p/'rig_draft/review.json');act=r.read(p/'rig_draft/motions.json')['actors'][0];assert act['animations']==r.donor_for(C['donor'])['animations']
  run('preview.py',preview,'--actor',ID)
  assert sha(catalog)==baseline and not (HERE/ID).exists()
  output.mkdir();shutil.copytree(p,output/ID)
  r.write(output/'candidate_manifest.json',dict(status='offline_candidate_not_applied',actor=ID,artReview='pending',conceptReview='pending',runtime='unregistered',baseCatalogSHA256=baseline,candidateFiles=tree_hashes(output/ID),donor=C['donor'],animationSHA256=rev['donorAnimationSHA256'],motions=len(act['animations']),frames=rev['frames'],jointChecks=rev['frames']*len(rev['jointPairs']),limitations='Approximate hidden surfaces; no visual or native runtime acceptance. Temporary catalog eligibility in disposable copy only.'))
if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('source');p.add_argument('output');p.add_argument('preview');a=p.parse_args();build(a.source,a.output,a.preview)

#!/usr/bin/env python3
"""Provisional ossuary physician candidate, built using a disposable catalog copy only."""
import argparse, copy, shutil, tempfile, subprocess, sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter
from build_dev1192_abyss import C as BASE
from build_dev1178_skins import build_parts
import reuse_rig as r
from stage_skin_upgrade import sha, tree_hashes
HERE=Path(__file__).resolve().parent
ID='ossuary_physician'
# Provisional native crop 502x831. Normalized canvas is interpolated, not HD.
C=copy.deepcopy(BASE)
C['occluded_legs']=True
SCALE=1.78
OFFSET=(65,22)
def pt(p):return tuple(round(p[i]*SCALE+OFFSET[i]) for i in range(2))
C['root']=pt((258,826))
C['pivots']={n:pt(q) for n,q in dict(pelvis=(253,298),torso=(251,243),head=(249,115),pack=(194,498),coat_l=(200,302),coat_r=(300,302),upper_l=(173,203),forearm_l=(145,323),hand_l=(146,416),upper_r=(302,203),forearm_r=(338,284),hand_r=(402,251),staff=(402,251),thigh_l=(207,386),shin_l=(190,578),boot_l=(176,758),thigh_r=(292,386),shin_r=(306,578),boot_r=(322,755)).items()}
P={
'coat_l':[(139,234),(213,252),(254,339),(245,477),(239,615),(229,744),(207,766),(181,761),(169,789),(148,783),(127,810),(68,817),(97,791),(112,745),(94,708),(100,670),(78,638),(90,616),(72,595),(51,559),(65,536),(64,511),(80,482),(95,442),(82,406),(78,372),(91,334),(112,292)],
'coat_r':[(278,248),(320,248),(341,312),(351,389),(369,451),(375,497),(390,548),(404,605),(390,633),(373,655),(386,711),(397,788),(383,807),(354,781),(336,765),(307,773),(289,799),(268,779),(249,752),(234,692),(235,520),(246,380)],
 'thigh_l':[(180,367),(246,367),(235,483),(226,601),(159,601),(156,517)],
 'thigh_r':[(259,367),(324,367),(337,477),(344,601),(275,601),(262,513)],
 'shin_l':[(157,561),(226,561),(216,670),(209,760),(144,760),(145,662)],
 'shin_r':[(274,561),(345,561),(347,682),(354,762),(284,763),(272,676)],
 'boot_l':[(142,742),(209,742),(208,792),(200,819),(181,828),(151,827),(147,810),(155,783)],
 'boot_r':[(283,742),(349,742),(350,775),(374,789),(384,805),(381,817),(276,817),(267,803),(274,776)],
 'pelvis':[(195,258),(303,255),(331,286),(332,335),(305,378),(238,395),(195,375),(174,338)],
 'torso':[(217,115),(275,115),(299,133),(322,160),(330,199),(323,243),(310,277),(198,278),(177,254),(145,259),(128,237),(143,208),(157,171),(185,139)],
 'pack':[(168,454),(215,445),(243,467),(241,512),(221,541),(181,542),(165,522)],
 'upper_l':[(140,214),(184,208),(207,239),(191,274),(176,319),(158,345),(125,334),(120,294),(127,252)],
 'forearm_l':[(126,307),(165,313),(169,350),(160,386),(152,413),(126,417),(110,395),(115,356)],
 'hand_l':[(118,389),(147,386),(164,398),(173,428),(158,453),(136,448),(114,434)],
 'upper_r':[(294,163),(322,169),(336,205),(348,241),(356,278),(333,299),(310,280),(299,239)],
 'forearm_r':[(330,267),(351,262),(379,247),(393,236),(410,250),(409,271),(385,291),(354,307),(331,303)],
 'hand_r':[(390,229),(406,225),(420,234),(422,252),(414,276),(399,282),(386,269),(384,248)],
 'head':[(203,35),(224,22),(250,20),(276,30),(291,43),(299,63),(294,87),(285,111),(267,131),(238,130),(216,112),(194,112),(181,96),(179,76),(185,58)],
 'staff':[(377,68),(395,71),(398,52),(415,45),(424,27),(438,38),(448,19),(457,33),(467,17),(476,35),(488,40),(485,53),(497,68),(496,82),(501,92),(499,102),(485,104),(479,118),(462,133),(450,139),(441,160),(427,197),(418,230),(412,267),(400,306),(385,353),(373,395),(363,420),(358,455),(351,484),(347,496),(341,483),(346,451),(350,417),(360,383),(372,340),(382,301),(393,262),(401,221),(409,190),(419,158),(422,139),(410,128),(403,112),(395,100),(384,95),(380,85)]}
C['poly']={n:[pt(q) for q in poly] for n,poly in P.items()}
C['labels']=['coat_l','coat_r','thigh_l','thigh_r','shin_l','shin_r','boot_l','boot_r','torso','pelvis','pack','upper_l','forearm_l','hand_l','upper_r','forearm_r','head','staff','hand_r']
OUTLINE=[(203,35),(224,22),(250,20),(276,30),(291,43),(299,63),(294,87),(285,111),(276,123),(298,137),(322,158),(333,194),(348,240),(356,267),(382,250),(390,229),(406,225),(420,234),(422,252),(414,276),(388,292),(356,308),(353,348),(365,396),(370,444),(375,497),(390,548),(404,605),(390,633),(373,655),(386,711),(397,788),(383,807),(381,817),(276,817),(267,803),(241,784),(226,782),(211,790),(200,819),(181,828),(151,827),(147,813),(127,810),(68,817),(97,791),(112,745),(94,708),(100,670),(78,638),(90,616),(72,595),(51,559),(65,536),(64,511),(80,482),(95,442),(82,406),(78,372),(91,334),(112,292),(93,280),(85,255),(91,230),(106,208),(130,184),(146,165),(172,143),(194,130),(213,119),(194,112),(181,96),(179,76),(185,58)]
def build(source,output,preview):
 source,output,preview=map(lambda p:Path(p).resolve(),(source,output,preview));assert not output.exists() and output.parent.is_dir()
 catalog=HERE/'catalog.json'; baseline=sha(catalog);row=next(x for x in r.read(catalog)['actors'] if x['id']==ID)
 assert (row['conceptReview'],row['static'],row['rig'],row['runtime'],row['templateId'])==('pending','missing','missing','unregistered',None)
 with Image.open(source) as original, tempfile.TemporaryDirectory(prefix='physician-candidate-') as td:
  original_sha='abd6ca0f5e8c7a1d6d7d8599a2fce0b8489adcc4f8b0fff74fba7a7798c51959'
  if original.size==(1536,1024):
   assert sha(source)==original_sha, 'Unexpected triptych source'
   crop=original.convert('RGBA').crop((1034,0,1536,831))
  else:
   assert original.size==(502,831) and sha(source)=='d7845fcfd06219856ee646493aec9656a96e75316c29805d0a00f1a50c740ebb', 'Expected packaged exact native crop'
   crop=original.convert('RGBA')
  mask=Image.new('L',crop.size);draw=ImageDraw.Draw(mask)
  draw.polygon(OUTLINE,fill=255);draw.polygon(P['staff'],fill=255);mask=mask.filter(ImageFilter.GaussianBlur(0.40))
  native=crop.copy();native.putalpha(mask)
  im=Image.new('RGBA',(1024,1536));im.paste(native.resize((round(502*SCALE),round(831*SCALE)),Image.Resampling.LANCZOS),OFFSET)
  tmp=Path(td);clean=tmp/'working.png';im.save(clean);parts=tmp/'parts';report=build_parts(im,C,ID,parts)
  workspace=tmp/'battle-assets';shutil.copytree(HERE.parent,workspace,ignore=shutil.ignore_patterns('__pycache__','candidates'))
  h=workspace/'characters';cat=r.read(h/'catalog.json');target=next(x for x in cat['actors'] if x['id']==ID);target['conceptReview']='approved';r.write(h/'catalog.json',cat)
  def run(script,*args):subprocess.run([sys.executable,str(h/script),*map(str,args)],check=True)
  run('prepare_static.py',clean,'--actor',ID,'--foot-x',C['root'][0],'--avatar-box',380,20,660,300)
  p=h/ID;shutil.copyfile(clean,p/'portrait_source.png');crop.save(p/'concept_input_crop.png');native.save(p/'concept_native.png');m=r.read(p/'static_manifest.json');next(x for x in m['files'] if x['file']==ID+'/portrait_source.png')['sha256']=sha(clean);r.write(p/'static_manifest.json',m)
  r.write(p/'concept_provenance.json',dict(kind='isolated_generated_triptych_figure_provisional',originalSize=[1536,1024],nativeSize=[502,831],workingSize=[1024,1536],originalCrop=[1034,0,1536,831],originalSHA256=original_sha,inputCropSHA256=sha(p/'concept_input_crop.png'),nativeSHA256=sha(p/'concept_native.png'),sourceSHA256=sha(clean),workingAdjustment='Manual silhouette extraction from right-hand concept panel; interpolation only. All panel text and footer excluded. Not independent HD art.',artReview='pending_low_resolution',roleApproval='pending; temporary isolated validator eligibility only',description='Silver-haired physician, bone-white cloak, sage-gray inner robe and green life observation staff. No new gameplay or FX track.'))
  run('reuse_rig.py','--actor',ID,'--donor',C['donor'],'--geometry',parts/'geometry.json','--parts',parts)
  r.write(p/'rig_draft/part_review.json',report)
  rev=r.read(p/'rig_draft/review.json');act=r.read(p/'rig_draft/motions.json')['actors'][0];assert act['animations']==r.donor_for(C['donor'])['animations']
  run('preview.py',preview,'--actor',ID)
  assert sha(catalog)==baseline and not (HERE/ID).exists()
  output.mkdir();shutil.copytree(p,output/ID)
  r.write(output/'candidate_manifest.json',dict(status='offline_candidate_not_applied',actor=ID,artReview='pending_low_resolution',conceptReview='pending',runtime='unregistered',baseCatalogSHA256=baseline,candidateFiles=tree_hashes(output/ID),donor=C['donor'],animationSHA256=rev['donorAnimationSHA256'],motions=len(act['animations']),frames=rev['frames'],jointChecks=rev['frames']*len(rev['jointPairs']),limitations='Provisional 502x831 extracted concept, interpolated canvas; independent HD art still required. Approximate hidden surfaces; no visual/native acceptance. Temporary catalog eligibility in disposable copy only.'))
if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('source');p.add_argument('output');p.add_argument('preview');a=p.parse_args();build(a.source,a.output,a.preview)

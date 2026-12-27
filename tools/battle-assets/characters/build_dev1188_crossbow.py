#!/usr/bin/env python3
"""Independent crossbowman skin; exact Archer motion reuse, coarse shared weapon arm."""
import argparse, hashlib, shutil, tempfile
from pathlib import Path
from PIL import Image
import prepare_static as prep
import reuse_rig as reuse
from build_dev1178_skins import build_parts
HERE=Path(__file__).resolve().parent
ACTOR='greymoor_crossbow'
C=dict(donor='runtime:archer',root=(490,1527),pivots=dict(body=(475,810),head=(464,224),weapon_arm=(315,352),thighL=(350,902),thighR=(586,902),shinL=(338,1121),shinR=(581,1121)),poly={
 'body':[(164,231),(293,223),(359,203),(505,215),(601,270),(664,350),(707,454),(675,541),(659,655),(680,778),(694,876),(713,1009),(685,1097),(641,1119),(568,1109),(479,1108),(447,1065),(423,1114),(429,1178),(352,1204),(280,1179),(200,1219),(172,1125),(186,1022),(179,952),(177,795),(138,599),(146,423)],
 'thighL':[(298,942),(391,942),(431,1015),(411,1111),(389,1168),(276,1169),(252,1111),(273,1002)],
 'thighR':[(552,936),(624,936),(657,1013),(663,1092),(635,1165),(539,1165),(508,1101),(513,1024)],
 'shinL':[(273,1085),(388,1092),(389,1182),(372,1285),(346,1390),(369,1469),(375,1526),(262,1530),(252,1482),(253,1383),(246,1283),(252,1186)],
 'shinR':[(517,1080),(646,1090),(644,1199),(630,1300),(630,1371),(678,1412),(752,1450),(768,1483),(757,1510),(532,1515),(528,1454),(517,1368),(496,1280),(493,1197)],
 'head':[(343,177),(365,144),(371,95),(390,55),(426,24),(465,6),(479,14),(483,34),(521,52),(542,85),(560,101),(565,124),(549,151),(542,180),(538,206),(508,234),(511,260),(452,265),(397,240),(382,208)],
 'weapon_arm':[(252,282),(302,257),(355,271),(386,312),(381,374),(350,428),(320,468),(328,504),(369,522),(430,537),(479,548),(518,581),(548,608),(543,629),(518,647),(481,646),(446,651),(403,623),(355,613),(292,607),(233,585),(195,555),(183,517),(197,473),(219,432),(225,372)],
 'crossbow':[(367,505),(402,505),(511,532),(546,522),(597,535),(648,537),(793,499),(808,486),(826,491),(867,530),(888,569),(900,605),(978,641),(935,644),(908,634),(897,659),(866,685),(814,705),(740,723),(709,724),(695,711),(703,698),(757,691),(815,672),(851,647),(844,641),(725,626),(650,614),(577,605),(541,593),(527,621),(501,638),(481,628),(484,605),(513,592),(446,572),(378,546)],
 'support_hand':[(635,615),(653,605),(671,603),(689,608),(707,607),(720,614),(733,635),(736,654),(720,678),(692,690),(656,686),(633,670),(627,644)]},
 draw=['thighR','shinR','thighL','shinL','body','head','crossbow','weapon_arm','support_hand'],
 labels=['body','thighL','thighR','shinL','shinR','head','crossbow','weapon_arm','support_hand'],attachments={'crossbow':'weapon_arm','support_hand':'weapon_arm'},
 pairs=[('body','head',52),('body','weapon_arm',70),('weapon_arm','crossbow',42),('crossbow','support_hand',42),('body','thighL',65),('body','thighR',65),('thighL','shinL',55),('thighR','shinR',55)],joint_centers={('weapon_arm','crossbow'):(519,600),('crossbow','support_hand'):(680,636)},hidden=['body','thighL','thighR','shinL','shinR','crossbow'])
def build(source):
 im=Image.open(source);assert im.size==(1024,1536) and im.mode=='RGBA';assert not (HERE/ACTOR).exists()
 prep.prepare(source,ACTOR,C['root'][0],(300,0,620,320));p=HERE/ACTOR
 shutil.copyfile(source,p/'portrait_source.png');manifest=reuse.read(p/'static_manifest.json');next(f for f in manifest['files'] if f['file']==ACTOR+'/portrait_source.png')['sha256']=hashlib.sha256((p/'portrait_source.png').read_bytes()).hexdigest();reuse.write(p/'static_manifest.json',manifest)
 reuse.write(p/'concept_provenance.json',dict(kind='independent_generated_full_body',originalSize=[1024,1536],sourceSHA256=hashlib.sha256(Path(source).read_bytes()).hexdigest(),artReview='pending',roleApproval='catalog role approved; new visual design not user-reviewed',description='Grey-blue military coat, helmet, crossbow and bolt quiver. Shared coarse weapon_arm bone; hidden grip, stock and clothing approximated.'))
 with tempfile.TemporaryDirectory() as td:
  w=Path(td);report=build_parts(im,C,ACTOR,w);reuse.build(ACTOR,C['donor'],w/'geometry.json',w);reuse.write(p/'rig_draft/part_review.json',report)
 cat=reuse.read(HERE/'catalog.json');row=next(x for x in cat['actors'] if x['id']==ACTOR);row['notes']='DEV1188 独立弩手美术；复用 runtime:archer 全部16动作；弩与双手共用 weapon_arm；遮挡补绘及装填/射击语义待视觉审核';reuse.write(HERE/'catalog.json',cat)
if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('source',type=Path);build(p.parse_args().source)

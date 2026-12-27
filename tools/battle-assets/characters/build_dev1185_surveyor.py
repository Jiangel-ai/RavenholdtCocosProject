#!/usr/bin/env python3
"""Greycrest surveyor: independent survey instrument skin, exact Hector tracks.
Measured polygons; hidden surfaces approximated from source texture. Offline only.
"""
import argparse, hashlib, tempfile, shutil, copy
from pathlib import Path
from PIL import Image
import prepare_static as prep
import reuse_rig as reuse
from build_dev1178_skins import build_parts
from build_dev1180_morn import C as BASE
HERE=Path(__file__).resolve().parent
C=copy.deepcopy(BASE); C.pop('occluded_legs',None); C['root']=(495,1530)
C['pivots']=dict(pelvis=(509,605),torso=(511,465),head=(512,180),pack=(289,690),coat_l=(397,605),coat_r=(610,605),upper_l=(300,340),forearm_l=(290,510),hand_l=(406,620),upper_r=(664,360),forearm_r=(707,518),hand_r=(785,444),staff=(790,444),thigh_l=(393,775),shin_l=(350,1120),boot_l=(305,1385),thigh_r=(570,755),shin_r=(563,1120),boot_r=(570,1390))
C['poly']={
 'coat_l':[(263,343),(410,412),(479,588),(464,851),(423,1029),(345,1178),(298,1230),(220,1316),(132,1302),(126,1220),(113,1160),(57,1053),(64,944),(35,830),(88,685),(143,529),(180,406)],
 'coat_r':[(603,387),(672,416),(694,560),(706,746),(749,862),(731,1012),(747,1129),(720,1260),(654,1305),(606,1250),(618,1110),(627,938),(597,744)],
 'thigh_l':[(340,772),(472,765),(454,970),(414,1099),(397,1163),(315,1165),(292,1088),(316,934)],
 'thigh_r':[(523,753),(629,765),(638,942),(622,1113),(492,1113),(485,1036),(500,916)],
 'shin_l':[(294,1110),(416,1110),(399,1249),(362,1389),(268,1388),(270,1280)],
 'shin_r':[(497,1107),(624,1107),(625,1238),(607,1392),(510,1395),(493,1262)],
 'boot_l':[(264,1350),(365,1350),(352,1427),(379,1495),(377,1528),(258,1528),(250,1500),(253,1418)],
 'boot_r':[(510,1351),(608,1351),(627,1412),(677,1452),(734,1474),(743,1500),(721,1519),(511,1517),(505,1463)],
 'pelvis':[(429,525),(622,525),(674,575),(688,661),(631,751),(534,793),(424,761),(397,652),(404,575)],
 'torso':[(390,160),(563,163),(622,210),(661,262),(675,347),(699,407),(671,462),(652,539),(599,570),(441,560),(412,493),(377,415),(291,425),(180,417),(195,368),(247,288),(314,221)],
 'pack':[(178,662),(213,612),(270,610),(300,648),(335,655),(392,687),(407,738),(405,833),(375,905),(298,921),(203,907),(158,879),(157,807),(168,737)],
 'upper_l':[(211,407),(295,402),(371,434),(385,483),(354,535),(305,559),(238,549),(200,508),(186,463)],
 'forearm_l':[(242,493),(304,490),(365,518),(409,561),(397,617),(355,652),(291,628),(248,600),(229,549)],
 'hand_l':[(356,580),(383,570),(409,580),(441,602),(469,637),(461,665),(430,687),(396,677),(368,650),(352,622)],
 'upper_r':[(630,361),(669,370),(698,418),(713,466),(704,517),(680,549),(642,526),(630,472)],
 'forearm_r':[(675,465),(716,455),(758,432),(782,441),(792,480),(763,518),(737,573),(703,607),(672,574),(661,522)],
 'hand_r':[(752,405),(774,390),(801,394),(823,410),(837,435),(836,466),(817,498),(788,504),(760,488),(747,465),(748,437)],
 'head':[(407,33),(451,12),(516,11),(562,23),(588,56),(602,95),(590,133),(577,160),(552,192),(509,207),(468,188),(438,157),(417,123),(403,80)],
 'staff':[(809,26),(826,43),(828,64),(851,83),(880,110),(889,145),(943,140),(949,170),(888,179),(882,216),(864,248),(832,261),(824,282),(834,297),(820,324),(813,391),(809,505),(805,544),(813,565),(804,608),(799,727),(794,962),(797,1004),(790,1060),(782,1310),(785,1374),(778,1443),(776,1510),(765,1525),(749,1525),(742,1514),(745,1439),(744,1370),(751,1311),(753,1060),(748,1021),(756,964),(759,728),(763,605),(754,570),(763,544),(768,505),(769,387),(772,325),(761,299),(774,275),(777,257),(748,245),(717,226),(705,210),(705,193),(716,179),(718,149),(729,113),(751,94),(785,76),(792,61),(794,42)]}
# Keep the thin instrument separate; the visible hand is drawn above its grip.
C['labels']=['thigh_l','thigh_r','shin_l','shin_r','boot_l','boot_r','coat_l','coat_r','pelvis','torso','pack','upper_l','forearm_l','hand_l','upper_r','forearm_r','head','staff','hand_r']
C['draw']=['thigh_r','shin_r','boot_r','thigh_l','shin_l','boot_l','coat_r','coat_l','pelvis','torso','pack','upper_l','forearm_l','hand_l','upper_r','forearm_r','head','staff','hand_r']
def build(source):
 actor='greycrest_surveyor'; im=Image.open(source); assert im.size==(1024,1536) and im.mode=='RGBA'; assert not (HERE/actor).exists()
 prep.prepare(source,actor,C['root'][0],(350,0,670,320)); p=HERE/actor
 shutil.copyfile(source,p/'portrait_source.png'); manifest=reuse.read(p/'static_manifest.json')
 next(f for f in manifest['files'] if f['file']==actor+'/portrait_source.png')['sha256']=hashlib.sha256((p/'portrait_source.png').read_bytes()).hexdigest(); reuse.write(p/'static_manifest.json',manifest)
 reuse.write(p/'concept_provenance.json',dict(kind='independent_generated_full_body',originalSize=[1024,1536],sourceSHA256=hashlib.sha256(Path(source).read_bytes()).hexdigest(),artReview='pending',roleApproval='catalog role approved; new visual design not user-reviewed',description='Slate grey-blue survey coat, brass armillary survey instrument and leather field bag. Instrument uses existing staff bone; no gameplay change.'))
 with tempfile.TemporaryDirectory() as td:
  w=Path(td); report=build_parts(im,C,actor,w); reuse.build(actor,C['donor'],w/'geometry.json',w); reuse.write(p/'rig_draft/part_review.json',report)
 cat=reuse.read(HERE/'catalog.json'); row=next(x for x in cat['actors'] if x['id']==actor); row['notes']='DEV1185 独立原创勘探装置美术；复用 draft:hector 全部16动作；staff 挂载测量仪；遮挡补绘、视觉及实机待审核'; reuse.write(HERE/'catalog.json',cat)
if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__); p.add_argument('source',type=Path); a=p.parse_args(); build(a.source)

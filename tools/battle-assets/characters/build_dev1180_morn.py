#!/usr/bin/env python3
"""Independent Morn skin, exact Hector tracks; measured setup geometry only.
Hidden robe/leg overlaps use approximate local texture fill. Refuses overwrite.
"""
import argparse, hashlib, tempfile, shutil
from pathlib import Path
from PIL import Image
import prepare_static as prep
import reuse_rig as reuse
from build_dev1178_skins import build_parts
HERE=Path(__file__).resolve().parent
C=dict(donor='draft:hector',root=(502,1523),occluded_legs=True,
 pivots=dict(pelvis=(515,550),torso=(520,470),head=(522,180),pack=(454,587),coat_l=(437,550),coat_r=(602,550),upper_l=(370,310),forearm_l=(322,592),hand_l=(353,727),upper_r=(652,320),forearm_r=(720,480),hand_r=(819,431),staff=(830,432),thigh_l=(430,690),shin_l=(358,1100),boot_l=(353,1380),thigh_r=(565,690),shin_r=(576,1100),boot_r=(572,1380)),
 poly={
 'coat_l':[(366,402),(488,486),(522,680),(506,1010),(464,1378),(396,1397),(265,1389),(194,1372),(123,1426),(95,1400),(96,1260),(110,1100),(112,912),(160,739),(201,550),(258,388)],
 'coat_r':[(575,442),(670,447),(707,592),(738,794),(770,913),(743,1024),(777,1267),(730,1370),(659,1385),(577,1390),(486,1383),(492,1150),(501,838),(527,600)],
 'thigh_l':[(359,670),(461,666),(461,870),(407,1124),(296,1128),(319,917)],
 'thigh_r':[(526,665),(620,669),(642,912),(625,1124),(538,1124),(527,917)],
 'shin_l':[(297,1075),(413,1075),(403,1220),(391,1398),(299,1398),(291,1230)],
 'shin_r':[(537,1075),(631,1075),(627,1230),(620,1396),(525,1396),(526,1230)],
 'boot_l':[(293,1340),(391,1340),(391,1417),(405,1489),(402,1527),(301,1527),(285,1508)],
 'boot_r':[(525,1336),(624,1336),(642,1410),(716,1459),(719,1492),(513,1492),(511,1450)],
 'pelvis':[(426,490),(613,494),(666,557),(664,646),(624,723),(431,731),(394,658),(397,570)],
 'torso':[(365,162),(592,173),(642,241),(691,301),(712,407),(655,431),(651,508),(608,554),(422,549),(392,505),(385,425),(320,440),(231,413),(239,389),(284,318),(311,253)],
 'upper_l':[(278,380),(367,398),(403,452),(395,516),(374,607),(283,631),(258,582),(271,504)],
 'forearm_l':[(274,568),(359,573),(381,629),(389,720),(343,757),(295,722),(269,661)],
 'hand_l':[(328,718),(376,711),(398,744),(408,795),(393,832),(371,828),(343,817),(329,788),(322,756)],
 'upper_r':[(627,288),(675,302),(714,372),(731,437),(743,492),(699,528),(651,484),(623,413)],
 'forearm_r':[(682,449),(731,428),(778,421),(815,413),(828,462),(786,510),(741,547),(697,548)],
 'hand_r':[(795,399),(810,387),(836,390),(852,400),(871,414),(869,445),(848,468),(818,477),(797,461),(786,436)],
 'head':[(423,40),(472,21),(539,22),(578,48),(595,93),(590,134),(578,171),(554,201),(507,203),(464,183),(440,155),(417,110)],
 'staff':[(831,2),(848,43),(859,75),(913,63),(893,106),(941,143),(902,161),(916,202),(880,195),(875,244),(853,252),(856,333),(847,379),(847,500),(855,545),(850,588),(836,627),(830,817),(843,859),(837,913),(831,1110),(834,1180),(826,1300),(836,1350),(823,1403),(809,1478),(788,1400),(790,1340),(798,1290),(799,1100),(801,916),(799,867),(806,820),(806,628),(809,588),(805,545),(811,498),(811,380),(803,337),(808,254),(781,239),(774,202),(735,205),(759,165),(720,140),(772,113),(756,69),(811,82)],
 'pack':[(407,562),(484,563),(515,602),(512,657),(494,696),(423,696),(397,673),(401,604)]},
 draw=['thigh_r','shin_r','boot_r','thigh_l','shin_l','boot_l','coat_r','coat_l','pelvis','torso','pack','upper_l','forearm_l','hand_l','upper_r','forearm_r','head','staff','hand_r'],
 labels=['coat_l','coat_r','thigh_l','thigh_r','shin_l','shin_r','boot_l','boot_r','torso','pelvis','pack','upper_l','forearm_l','hand_l','upper_r','forearm_r','head','staff','hand_r'],attachments={},
 pairs=[('pelvis','torso',58),('torso','head',42),('torso','pack',48),('pelvis','coat_l',55),('pelvis','coat_r',55),('torso','upper_l',55),('upper_l','forearm_l',44),('forearm_l','hand_l',34),('torso','upper_r',54),('upper_r','forearm_r',45),('forearm_r','hand_r',34),('hand_r','staff',25),('pelvis','thigh_l',54),('pelvis','thigh_r',54),('thigh_l','shin_l',44),('thigh_r','shin_r',44),('shin_l','boot_l',38),('shin_r','boot_r',38)],
 hidden=['thigh_l','thigh_r','shin_l','shin_r','torso','pelvis','coat_l','coat_r','staff'])
def build(source):
 actor='morn';im=Image.open(source);assert im.size==(1024,1536) and im.mode=='RGBA';assert not (HERE/actor).exists()
 prep.prepare(source,actor,C['root'][0],(360,0,680,320));p=HERE/actor
 # Keep the original encoded source bytes, not just equivalent decoded pixels.
 shutil.copyfile(source,p/'portrait_source.png');manifest=reuse.read(p/'static_manifest.json')
 next(f for f in manifest['files'] if f['file']==actor+'/portrait_source.png')['sha256']=hashlib.sha256((p/'portrait_source.png').read_bytes()).hexdigest();reuse.write(p/'static_manifest.json',manifest)
 reuse.write(p/'concept_provenance.json',dict(kind='independent_generated_full_body',originalSize=[1024,1536],sourceSHA256=hashlib.sha256(Path(source).read_bytes()).hexdigest(),artReview='pending',roleApproval='catalog role approved; new visual design not user-reviewed',description='Ivory charcoal and gold ceremonial robe, archive pouch and bronze ritual staff.'))
 with tempfile.TemporaryDirectory() as td:
  w=Path(td);report=build_parts(im,C,actor,w);reuse.build(actor,C['donor'],w/'geometry.json',w);reuse.write(p/'rig_draft/part_review.json',report)
 cat=reuse.read(HERE/'catalog.json');row=next(x for x in cat['actors'] if x['id']==actor);row['notes']='DEV1180 独立原创主祭美术；复用 draft:hector 全部16动作；长袍遮挡补绘与视觉待审核';reuse.write(HERE/'catalog.json',cat)
if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('source',type=Path);a=p.parse_args();build(a.source)

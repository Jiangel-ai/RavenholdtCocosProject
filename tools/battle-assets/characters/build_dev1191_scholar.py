#!/usr/bin/env python3
"""Independent Ossuary scholar skin, exact Hector tracks; measured setup geometry only.
Hidden robe/leg overlaps use approximate local texture fill. Refuses overwrite.
"""
import argparse, hashlib, tempfile, shutil
from pathlib import Path
from PIL import Image
import prepare_static as prep
import reuse_rig as reuse
from build_dev1178_skins import build_parts
HERE=Path(__file__).resolve().parent
from copy import deepcopy
from build_dev1180_morn import C as BASE
C=deepcopy(BASE)
C['root']=(475,1526)
C['pivots']=dict(pelvis=(530,592),torso=(530,480),head=(512,183),pack=(350,820),coat_l=(430,592),coat_r=(610,592),upper_l=(345,330),forearm_l=(301,603),hand_l=(318,734),upper_r=(660,380),forearm_r=(736,530),hand_r=(848,488),staff=(847,488),thigh_l=(405,738),shin_l=(351,1110),boot_l=(315,1390),thigh_r=(566,738),shin_r=(555,1110),boot_r=(550,1390))
C['poly']={
 'coat_l':[(270,392),(449,448),(495,630),(466,850),(440,1110),(426,1322),(368,1370),(230,1420),(162,1428),(126,1370),(136,1300),(62,1194),(87,1042),(107,859),(157,651),(205,502)],
 'coat_r':[(599,432),(686,446),(752,530),(799,562),(796,778),(742,923),(717,1043),(735,1160),(705,1325),(669,1347),(580,1330),(477,1370),(424,1448),(368,1390),(407,1250),(447,1090),(478,805),(524,620)],
 'thigh_l':[(352,704),(461,700),(461,870),(404,1130),(294,1130),(319,917)],
 'thigh_r':[(516,704),(620,704),(625,910),(610,1130),(510,1130),(516,910)],
 'shin_l':[(294,1075),(413,1075),(395,1220),(366,1398),(270,1398),(282,1230)],
 'shin_r':[(510,1075),(620,1075),(620,1220),(600,1398),(505,1398),(506,1230)],
 'boot_l':[(276,1288),(361,1288),(369,1330),(341,1420),(370,1495),(370,1528),(268,1528),(264,1480),(270,1400)],
 'boot_r':[(496,1290),(592,1290),(597,1375),(605,1422),(676,1465),(700,1495),(700,1510),(500,1512),(501,1440)],
 'pelvis':[(430,510),(624,511),(670,574),(684,655),(638,728),(525,751),(418,714),(400,630)],
 'torso':[(347,170),(576,169),(620,228),(665,278),(692,357),(702,431),(649,467),(637,532),(589,570),(431,558),(397,501),(359,423),(229,435),(237,392),(280,318),(307,246)],
 'pack':[(245,810),(292,792),(357,803),(426,800),(440,840),(425,932),(419,993),(370,1013),(259,1003),(226,977),(223,903)],
 'upper_l':[(251,401),(342,399),(380,451),(378,515),(353,608),(275,625),(244,579),(253,507)],
 'forearm_l':[(263,582),(337,575),(360,613),(348,703),(327,747),(264,734),(247,681)],
 'hand_l':[(267,723),(313,711),(345,730),(367,758),(386,770),(382,790),(360,807),(313,816),(278,797),(266,772)],
 'upper_r':[(628,359),(674,372),(707,432),(726,482),(702,535),(656,550),(632,502)],
 'forearm_r':[(680,484),(734,482),(774,471),(816,467),(834,499),(810,551),(769,576),(722,597),(680,560)],
 'hand_r':[(820,439),(846,433),(871,437),(891,459),(890,497),(880,525),(853,540),(825,529),(810,504),(811,468)],
 'head':[(407,44),(445,17),(504,5),(552,13),(584,39),(600,79),(590,124),(584,155),(560,181),(518,211),(470,187),(440,160),(415,120),(398,83)],
 'staff':[(864,17),(899,18),(898,37),(915,50),(938,56),(955,77),(976,109),(986,142),(978,176),(959,202),(936,220),(927,247),(930,277),(943,343),(942,423),(925,478),(915,571),(901,561),(889,471),(881,384),(871,349),(873,441),(866,538),(856,605),(855,700),(842,824),(831,964),(821,1108),(813,1274),(817,1351),(810,1431),(786,1512),(777,1430),(780,1350),(786,1273),(793,1109),(803,964),(810,824),(821,700),(824,604),(832,539),(830,435),(837,349),(826,359),(812,348),(811,286),(821,243),(815,219),(792,204),(770,181),(768,149),(777,113),(794,83),(819,60),(853,48),(865,37)]}
# The cloth covers the hidden legs. Keep the book close to the torso rather than a new action channel.
def build(source):
 actor='ossuary_scholar';im=Image.open(source);assert im.size==(1024,1536) and im.mode=='RGBA';assert not (HERE/actor).exists()
 prep.prepare(source,actor,C['root'][0],(350,0,670,320));p=HERE/actor
 # Keep the original encoded source bytes, not just equivalent decoded pixels.
 shutil.copyfile(source,p/'portrait_source.png');manifest=reuse.read(p/'static_manifest.json')
 next(f for f in manifest['files'] if f['file']==actor+'/portrait_source.png')['sha256']=hashlib.sha256((p/'portrait_source.png').read_bytes()).hexdigest();reuse.write(p/'static_manifest.json',manifest)
 reuse.write(p/'concept_provenance.json',dict(kind='independent_generated_full_body',originalSize=[1024,1536],sourceSHA256=hashlib.sha256(Path(source).read_bytes()).hexdigest(),artReview='pending',roleApproval='catalog role approved; new visual design not user-reviewed',description='Bone-ivory and muted olive robe, archive satchel and bone-ring hourglass memory staff; approximate hidden surfaces.'))
 with tempfile.TemporaryDirectory() as td:
  w=Path(td);report=build_parts(im,C,actor,w);reuse.build(actor,C['donor'],w/'geometry.json',w);reuse.write(p/'rig_draft/part_review.json',report)
 cat=reuse.read(HERE/'catalog.json');row=next(x for x in cat['actors'] if x['id']==actor);row['notes']='DEV1191 独立原创记忆学者美术；复用 draft:hector 全部16动作；staff 挂载记忆杖；长袍遮挡补绘与视觉待审核';reuse.write(HERE/'catalog.json',cat)
if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('source',type=Path);a=p.parse_args();build(a.source)

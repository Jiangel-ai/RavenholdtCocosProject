#!/usr/bin/env python3
"""Greymoor infantry: reuse Kai tracks exactly; measured cutout masks, approximate occlusion."""
import argparse, hashlib, shutil, tempfile
from pathlib import Path
from PIL import Image
import prepare_static as prep
import reuse_rig as reuse
from build_dev1178_skins import build_parts
HERE=Path(__file__).resolve().parent
ACTOR='greymoor_infantry'
C=dict(donor='runtime:kai',root=(615,1525),pivots=dict(pelvis=(598,588),torso=(599,436),head=(586,235),cape=(701,282),skirt=(599,614),upper_r=(412,339),forearm_r=(378,517),hand_r=(281,541),weapon=(281,541),upper_l=(792,439),forearm_l=(843,583),hand_l=(892,763),thigh_l=(719,840),shin_l=(743,1090),boot_l=(727,1390),thigh_r=(505,822),shin_r=(481,1050),boot_r=(432,1380)),poly={
'cape':[(515,256),(616,222),(709,224),(789,246),(845,282),(882,365),(911,497),(955,607),(945,770),(984,983),(947,1050),(932,1153),(873,1330),(849,1261),(791,1205),(732,1143),(644,1269),(595,1127),(487,1109),(382,1226),(313,1190),(326,1057),(365,958),(396,761),(431,547),(449,364)],
 'torso':[(447,220),(591,226),(675,244),(760,315),(783,402),(771,506),(727,571),(646,610),(474,603),(422,540),(421,437),(441,323)],
 'skirt':[(467,539),(649,541),(751,569),(782,650),(800,799),(833,953),(809,1038),(760,1082),(681,1097),(615,989),(566,940),(490,939),(383,926),(396,820),(404,704),(435,608)],
 'thigh_r':[(434,806),(555,811),(584,933),(557,1058),(532,1109),(418,1104),(396,1024),(408,935)],
 'thigh_l':[(655,821),(764,817),(816,901),(829,1021),(796,1147),(674,1165),(652,1050)],
 'shin_r':[(419,1032),(548,1030),(551,1110),(520,1248),(485,1388),(379,1394),(365,1320),(386,1178)],
 'shin_l':[(667,1097),(796,1074),(814,1123),(790,1226),(778,1407),(674,1407),(648,1283)],
 'boot_r':[(379,1335),(486,1333),(484,1410),(490,1516),(476,1531),(368,1531),(369,1444)],
 'boot_l':[(671,1348),(777,1342),(790,1399),(849,1426),(890,1457),(898,1485),(877,1500),(664,1492),(657,1450)],
 'upper_r':[(394,261),(463,234),(499,285),(478,359),(451,430),(427,514),(380,535),(330,490),(334,410),(348,337)],
 'forearm_r':[(337,467),(388,479),(427,515),(420,567),(392,608),(342,617),(296,598),(289,533)],
 'hand_r':[(237,483),(276,480),(309,473),(323,489),(327,542),(319,578),(301,605),(257,607),(233,578),(224,535)],
 'upper_l':[(718,365),(790,367),(857,423),(885,494),(868,563),(830,595),(770,555),(747,482)],
 'forearm_l':[(815,534),(868,540),(903,583),(920,665),(941,732),(920,770),(856,761),(834,697),(804,611)],
 'hand_l':[(863,732),(907,730),(935,754),(946,806),(930,838),(895,854),(858,842),(836,807),(844,768)],
 'head':[(501,82),(545,34),(604,10),(619,12),(616,49),(649,75),(677,109),(686,138),(671,163),(669,204),(655,231),(620,252),(576,250),(547,232),(510,222),(492,202),(507,166),(496,143)],
 'axe':[(176,83),(218,143),(216,169),(242,171),(255,183),(258,171),(283,178),(327,210),(295,211),(267,226),(251,232),(247,253),(257,281),(265,332),(273,378),(292,481),(321,606),(340,676),(369,782),(398,902),(424,1001),(426,1042),(413,1056),(394,1040),(362,924),(330,819),(308,735),(289,656),(275,605),(254,489),(233,395),(221,338),(207,278),(190,264),(181,246),(158,247),(138,272),(133,307),(137,350),(168,463),(125,436),(88,398),(57,354),(32,310),(23,265),(26,215),(48,176),(94,128),(88,166),(109,191),(144,202),(172,195),(182,177),(194,170),(185,132)]},
 draw=['cape','thigh_l','shin_l','boot_l','thigh_r','shin_r','boot_r','torso','skirt','upper_l','forearm_l','hand_l','upper_r','forearm_r','head','axe','hand_r'],
 labels=['cape','thigh_l','thigh_r','shin_l','shin_r','boot_l','boot_r','torso','skirt','upper_l','forearm_l','hand_l','upper_r','forearm_r','head','axe','hand_r'],attachments={'axe':'weapon'},
 pairs=[('torso','skirt',57),('torso','cape',65),('torso','head',52),('torso','upper_r',60),('upper_r','forearm_r',49),('forearm_r','hand_r',42),('torso','upper_l',60),('upper_l','forearm_l',50),('forearm_l','hand_l',40),('hand_r','axe',32),('skirt','thigh_l',57),('skirt','thigh_r',57),('thigh_l','shin_l',48),('thigh_r','shin_r',48),('shin_l','boot_l',40),('shin_r','boot_r',40)],hidden=['cape','torso','skirt','thigh_l','thigh_r','shin_l','shin_r','axe'])
def build(source):
 im=Image.open(source);assert im.size==(1024,1536) and im.mode=='RGBA';assert not (HERE/ACTOR).exists()
 prep.prepare(source,ACTOR,C['root'][0],(440,0,760,320));p=HERE/ACTOR
 shutil.copyfile(source,p/'portrait_source.png');manifest=reuse.read(p/'static_manifest.json');next(f for f in manifest['files'] if f['file']==ACTOR+'/portrait_source.png')['sha256']=hashlib.sha256((p/'portrait_source.png').read_bytes()).hexdigest();reuse.write(p/'static_manifest.json',manifest)
 reuse.write(p/'concept_provenance.json',dict(kind='independent_generated_full_body',originalSize=[1024,1536],sourceSHA256=hashlib.sha256(Path(source).read_bytes()).hexdigest(),artReview='pending',roleApproval='catalog role approved; new visual design not user-reviewed',description='Steel plate, blue-grey heraldic cloak, poleaxe. Weapon-hand attachment preserved; hidden cape and grip approximated.'))
 with tempfile.TemporaryDirectory() as td:
  w=Path(td);report=build_parts(im,C,ACTOR,w);reuse.build(ACTOR,C['donor'],w/'geometry.json',w);reuse.write(p/'rig_draft/part_review.json',report)
 cat=reuse.read(HERE/'catalog.json');row=next(x for x in cat['actors'] if x['id']==ACTOR);row['notes']='DEV1187 独立战斧美术；复用 runtime:kai 全部16动作；axe 挂载 weapon；遮挡补绘、视觉及实机待审核';reuse.write(HERE/'catalog.json',cat)
if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('source',type=Path);build(p.parse_args().source)

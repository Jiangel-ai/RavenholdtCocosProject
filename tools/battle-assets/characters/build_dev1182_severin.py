#!/usr/bin/env python3
"""Severin offline skin: Hector hierarchy and exact tracks; no visible weapon.
Measured polygons and approximate joint/occlusion fills, subject to visual review.
Run only with missing Severin on a disposable copy of the workspace.
"""
import argparse, hashlib, tempfile, shutil
from pathlib import Path
from PIL import Image
import prepare_static as prep
import reuse_rig as reuse
from build_dev1178_skins import build_parts
HERE=Path(__file__).resolve().parent
C=dict(donor='draft:hector',root=(535,1530),
 pivots=dict(pelvis=(539,589),torso=(535,477),head=(500,185),pack=(345,640),coat_l=(431,590),coat_r=(636,590),upper_l=(323,355),forearm_l=(296,508),hand_l=(469,543),upper_r=(662,360),forearm_r=(711,635),hand_r=(738,753),staff=(738,753),thigh_l=(430,741),shin_l=(385,1170),boot_l=(378,1395),thigh_r=(586,740),shin_r=(589,1120),boot_r=(596,1390)),
 poly={
 'coat_l':[(361,360),(466,478),(527,657),(505,889),(494,1090),(455,1140),(376,1165),(322,1235),(270,1335),(168,1305),(165,1200),(128,966),(142,820),(199,668),(211,504),(230,420)],
 'coat_r':[(604,379),(686,395),(719,572),(735,774),(740,916),(768,1030),(848,1244),(819,1269),(759,1295),(699,1323),(646,1290),(653,1148),(665,952),(647,777),(610,675)],
 'thigh_l':[(357,723),(489,738),(470,935),(428,1175),(324,1190),(328,1090)],
 'thigh_r':[(534,735),(631,735),(654,870),(657,1000),(650,1122),(548,1127),(536,995),(519,865)],
 'shin_l':[(320,1129),(429,1129),(428,1240),(414,1395),(330,1395),(320,1270)],
 'shin_r':[(541,1087),(654,1087),(649,1229),(631,1390),(548,1394),(543,1250)],
 'boot_l':[(327,1350),(416,1350),(419,1433),(443,1488),(446,1529),(334,1534),(325,1507)],
 'boot_r':[(545,1351),(639,1351),(656,1418),(722,1464),(759,1490),(749,1504),(547,1510),(541,1471)],
 'pelvis':[(435,531),(630,531),(677,578),(674,665),(633,752),(542,791),(459,764),(422,663),(420,588)],
 'torso':[(389,176),(550,171),(607,205),(652,247),(687,289),(719,426),(673,465),(650,554),(602,577),(453,573),(400,536),(387,411),(300,428),(231,432),(243,385),(254,332),(314,267),(360,234)],
 'pack':[(267,608),(319,602),(348,629),(411,629),(455,646),(452,716),(440,792),(420,859),(366,879),(257,880),(220,851),(218,790),(225,735),(242,686)],
 'upper_l':[(248,399),(340,399),(381,448),(378,500),(330,567),(265,574),(213,545),(204,508),(218,455)],
 'forearm_l':[(278,483),(348,478),(410,497),(459,520),(443,587),(390,611),(339,608),(290,574)],
 'hand_l':[(437,510),(473,498),(511,501),(540,523),(546,549),(529,570),(494,586),(457,577),(436,557)],
 'upper_r':[(638,343),(693,351),(720,426),(721,506),(739,621),(683,649),(656,585),(645,491)],
 'forearm_r':[(679,620),(744,614),(770,650),(786,732),(766,764),(710,766),(687,713)],
 'hand_r':[(704,737),(752,729),(771,753),(782,805),(775,845),(754,879),(729,890),(710,872),(705,833),(699,792)],
 'head':[(417,30),(463,11),(533,15),(565,39),(585,76),(586,117),(566,154),(542,183),(503,207),(470,196),(434,170),(413,130),(405,82)]},
 draw=['thigh_r','shin_r','boot_r','thigh_l','shin_l','boot_l','coat_r','coat_l','pelvis','torso','pack','upper_r','forearm_r','hand_r','upper_l','forearm_l','head','hand_l'],
 labels=['thigh_l','thigh_r','shin_l','shin_r','boot_l','boot_r','coat_l','coat_r','pelvis','torso','pack','upper_l','forearm_l','hand_l','upper_r','forearm_r','hand_r','head'],attachments={},
 pairs=[('pelvis','torso',53),('torso','head',43),('torso','pack',50),('pelvis','coat_l',55),('pelvis','coat_r',55),('torso','upper_l',55),('upper_l','forearm_l',46),('forearm_l','hand_l',36),('torso','upper_r',54),('upper_r','forearm_r',45),('forearm_r','hand_r',34),('pelvis','thigh_l',54),('pelvis','thigh_r',54),('thigh_l','shin_l',44),('thigh_r','shin_r',44),('shin_l','boot_l',38),('shin_r','boot_r',38)],
 hidden=['thigh_l','thigh_r','shin_l','shin_r','torso','pelvis','coat_l','coat_r'])
def build(source):
 actor='severin';im=Image.open(source);assert im.size==(1024,1536) and im.mode=='RGBA';assert not (HERE/actor).exists()
 prep.prepare(source,actor,C['root'][0],(342,0,662,320));p=HERE/actor
 shutil.copyfile(source,p/'portrait_source.png');manifest=reuse.read(p/'static_manifest.json')
 next(f for f in manifest['files'] if f['file']==actor+'/portrait_source.png')['sha256']=hashlib.sha256((p/'portrait_source.png').read_bytes()).hexdigest();reuse.write(p/'static_manifest.json',manifest)
 reuse.write(p/'concept_provenance.json',dict(kind='independent_generated_full_body',originalSize=[1024,1536],sourceSHA256=hashlib.sha256(Path(source).read_bytes()).hexdigest(),artReview='pending',roleApproval='catalog role approved; new visual design not user-reviewed',description='Charcoal travel coat, burgundy scarf, leather archive satchel, no visible weapon. NPC role unchanged.'))
 with tempfile.TemporaryDirectory() as td:
  w=Path(td);report=build_parts(im,C,actor,w);reuse.build(actor,C['donor'],w/'geometry.json',w);reuse.write(p/'rig_draft/part_review.json',report)
 cat=reuse.read(HERE/'catalog.json');row=next(x for x in cat['actors'] if x['id']==actor);row['notes']='DEV1182 独立原创剧情NPC美术；复用 draft:hector 全部16动作；staff 骨骼保留但无可见武器；分件补绘与视觉待审核';reuse.write(HERE/'catalog.json',cat)
if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('source',type=Path);a=p.parse_args();build(a.source)

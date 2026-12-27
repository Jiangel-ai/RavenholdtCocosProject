#!/usr/bin/env python3
"""Offline Greymoor skin; exact Marena donor tracks, measured source masks.
Rebuild only on a copy with the Greymoor catalog row still missing.
"""
import argparse, hashlib, tempfile
from pathlib import Path
from PIL import Image
import prepare_static as prep
import reuse_rig as reuse
from build_dev1178_skins import build_parts
HERE=Path(__file__).resolve().parent
# Native 1024x1536 generated full-body source. Hidden joint fills are approximations.
C=dict(donor='draft:marena',root=(523,1524),
 pivots=dict(pelvis=(522,540),torso=(519,474),head=(505,182),coat_back=(521,576),coat_l=(420,570),coat_r=(645,581),upper_l=(345,296),forearm_l=(266,509),hand_l=(224,681),sword=(245,763),upper_r=(639,309),forearm_r=(710,516),hand_r=(780,683),thigh_l=(447,680),shin_l=(386,1052),boot_l=(352,1372),thigh_r=(588,690),shin_r=(600,1055),boot_r=(604,1366)),
 poly={
 'coat_back':[(399,576),(648,566),(749,1119),(727,1225),(531,1249),(429,1218),(299,1179),(281,1080)],
 'thigh_l':[(376,664),(538,674),(513,857),(463,1010),(442,1101),(319,1100),(328,898)],
 'thigh_r':[(528,667),(670,659),(688,860),(660,1050),(648,1104),(543,1102),(530,949)],
 'shin_l':[(325,1030),(459,1030),(453,1170),(403,1392),(308,1393),(314,1240)],
 'shin_r':[(541,1030),(662,1030),(658,1161),(645,1387),(545,1387),(545,1235)],
 'boot_l':[(310,1330),(404,1330),(406,1518),(295,1530),(290,1450)],
 'boot_r':[(547,1320),(649,1320),(676,1395),(756,1440),(769,1491),(547,1491)],
 'coat_l':[(402,485),(516,553),(510,714),(456,862),(416,1005),(353,1136),(286,1279),(213,1239),(181,1160),(194,1037),(268,861),(322,693)],
 'coat_r':[(605,495),(672,538),(708,668),(737,822),(775,934),(846,1053),(816,1107),(785,1110),(756,1040),(755,1161),(707,1237),(666,1200),(668,1100),(656,946),(626,786)],
 'pelvis':[(419,476),(638,475),(663,539),(683,638),(630,735),(557,736),(508,702),(470,705),(382,674),(386,576)],
 'torso':[(414,167),(587,165),(620,226),(686,264),(717,358),(657,404),(642,506),(588,550),(418,539),(367,508),(379,395),(273,362),(253,343),(284,288),(332,247)],
 'upper_r':[(612,272),(659,287),(705,346),(720,437),(756,515),(696,553),(646,483),(626,414)],
 'forearm_r':[(662,506),(747,503),(783,570),(810,671),(755,704),(704,617)],
 'hand_r':[(754,651),(807,654),(827,710),(822,752),(793,794),(761,797),(748,772),(765,737),(745,728)],
 'upper_l':[(303,300),(382,329),(376,397),(335,472),(320,547),(212,556),(210,492),(253,421),(266,359)],
 'forearm_l':[(207,493),(280,502),(328,537),(308,595),(278,674),(201,716),(190,657),(196,570)],
 'head':[(415,20),(525,12),(580,35),(602,83),(592,140),(568,178),(544,208),(488,214),(447,183),(413,131),(402,73)],
 'sword':[(157,710),(171,686),(190,690),(204,712),(194,734),(249,776),(310,740),(326,740),(328,754),(304,784),(312,824),(523,1209),(506,1197),(295,871),(278,847),(245,829),(223,849),(202,849),(200,834),(231,800),(182,736),(163,730)],
 'hand_l':[(195,656),(266,648),(280,690),(274,743),(253,780),(232,798),(210,787),(182,744),(183,706)]},
 draw=['coat_back','thigh_r','shin_r','boot_r','thigh_l','shin_l','boot_l','coat_r','coat_l','pelvis','torso','upper_r','forearm_r','hand_r','upper_l','forearm_l','head','sword','hand_l'],
 labels=['coat_back','thigh_r','thigh_l','shin_r','shin_l','boot_r','boot_l','coat_r','coat_l','pelvis','upper_r','forearm_r','hand_r','torso','upper_l','forearm_l','head','sword','hand_l'],attachments={},
 pairs=[('pelvis','torso',45),('pelvis','coat_back',42),('pelvis','coat_l',48),('pelvis','coat_r',48),('torso','head',38),('torso','upper_l',48),('upper_l','forearm_l',40),('forearm_l','hand_l',32),('torso','upper_r',45),('upper_r','forearm_r',40),('forearm_r','hand_r',30),('hand_l','sword',26),('pelvis','thigh_l',49),('pelvis','thigh_r',49),('thigh_l','shin_l',43),('thigh_r','shin_r',43),('shin_l','boot_l',36),('shin_r','boot_r',36)],
 hidden=['thigh_l','thigh_r','shin_l','shin_r','torso','pelvis','coat_back'])

def build(source):
 actor='greymoor'; im=Image.open(source); assert im.size==(1024,1536) and im.mode=='RGBA'; assert not (HERE/actor).exists()
 # Static preparation retains the original source and cleans transparent RGB.
 prep.prepare(source,actor,C['root'][0],(344,0,656,312));p=HERE/actor
 reuse.write(p/'concept_provenance.json',dict(kind='independent_generated_full_body',originalSize=[1024,1536],sourceSHA256=hashlib.sha256(Path(source).read_bytes()).hexdigest(),artReview='pending',roleApproval='catalog role approved; new visual design not user-reviewed',description='Navy embroidered noble coat, light cravat, leather boots, ornate sword.'))
 with tempfile.TemporaryDirectory() as td:
  w=Path(td); report=build_parts(im,C,actor,w);reuse.build(actor,C['donor'],w/'geometry.json',w);reuse.write(p/'rig_draft/part_review.json',report)
 cat=reuse.read(HERE/'catalog.json');row=next(x for x in cat['actors'] if x['id']==actor);row['notes']='DEV1179 独立原创美术；复用 draft:marena 全部16动作；分件补绘及视觉待审核';reuse.write(HERE/'catalog.json',cat)
if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('source',type=Path);a=p.parse_args();build(a.source)

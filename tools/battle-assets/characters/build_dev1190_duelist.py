#!/usr/bin/env python3
"""Crimson duelist: measured masks, exact Marena motion reuse, approximate occlusions."""
import argparse, hashlib, shutil, tempfile, copy
from pathlib import Path
from PIL import Image
import prepare_static as prep
import reuse_rig as reuse
from build_dev1178_skins import build_parts
from build_dev1179_greymoor import C as OLD
HERE=Path(__file__).resolve().parent
ACTOR='crimson_duelist'
C=copy.deepcopy(OLD)
C['root']=(564,1528)
C['pivots']=dict(pelvis=(598,579),torso=(602,506),head=(584,181),coat_back=(584,611),coat_l=(477,583),coat_r=(741,593),upper_l=(432,307),forearm_l=(347,545),hand_l=(285,718),sword=(280,780),upper_r=(729,310),forearm_r=(800,557),hand_r=(836,722),thigh_l=(532,708),shin_l=(461,1090),boot_l=(383,1376),thigh_r=(673,711),shin_r=(676,1095),boot_r=(678,1378))
C['poly']={
 'coat_back':[(420,566),(730,566),(790,1080),(823,1280),(761,1360),(525,1350),(335,1316),(210,1286),(187,1200),(330,950)],
 'thigh_l':[(486,683),(632,680),(615,853),(553,997),(505,1124),(427,1122),(420,980)],
 'thigh_r':[(616,684),(748,683),(761,866),(731,1039),(724,1141),(626,1144),(603,975)],
 'shin_l':[(426,1050),(527,1045),(501,1170),(443,1390),(347,1410),(350,1300),(381,1170)],
 'shin_r':[(623,1052),(732,1055),(741,1180),(717,1405),(622,1405),(605,1270)],
 'boot_l':[(347,1330),(443,1334),(428,1438),(432,1516),(322,1531),(317,1458)],
 'boot_r':[(620,1330),(718,1330),(740,1425),(812,1470),(827,1516),(620,1524)],
 'coat_l':[(460,480),(565,505),(565,665),(531,874),(494,1038),(466,1198),(284,1258),(213,1234),(176,1197),(244,1090),(334,935),(377,785),(361,714),(358,612)],
 'coat_r':[(698,476),(771,528),(797,722),(829,900),(865,1040),(899,1154),(846,1190),(804,1220),(820,1270),(763,1359),(726,1323),(747,1210),(766,1107),(736,883)],
 'pelvis':[(484,487),(718,484),(758,564),(767,685),(713,777),(637,744),(578,782),(506,744),(452,686)],
 'torso':[(500,170),(650,171),(712,220),(775,286),(789,369),(739,449),(733,516),(650,554),(483,546),(442,498),(443,376),(397,346),(389,274),(444,233)],
 'upper_r':[(707,294),(754,303),(796,383),(810,470),(836,567),(772,603),(730,490),(716,400)],
 'forearm_r':[(766,558),(833,549),(855,589),(864,679),(880,721),(816,743),(787,668)],
 'hand_r':[(820,703),(870,711),(884,759),(878,807),(842,847),(814,838),(808,795)],
 'upper_l':[(367,259),(458,246),(522,293),(505,360),(440,416),(415,476),(377,557),(289,569),(294,502),(318,425),(293,432),(318,368)],
 'forearm_l':[(298,527),(361,534),(383,570),(365,625),(330,683),(304,739),(237,732),(245,678),(264,624)],
 'head':[(479,56),(506,20),(555,4),(614,8),(658,32),(688,83),(674,138),(663,164),(635,198),(590,209),(543,188),(508,164),(483,130)],
 'sword':[(307,687),(329,681),(335,703),(322,718),(311,721),(324,750),(327,784),(315,807),(331,823),(325,836),(309,837),(300,859),(309,937),(298,955),(290,920),(277,1008),(249,1041),(242,1013),(258,936),(276,864),(251,865),(235,875),(22,1433),(222,861),(220,843),(210,816),(203,798),(197,789),(205,780),(218,788),(218,768),(236,751),(255,750),(274,759),(294,727),(296,705)],
 'hand_l':[(242,695),(289,695),(313,719),(309,756),(298,788),(270,790),(248,768),(235,743)]}
# Reuse the complete donor slot order and all 18 joint pair checks.
def build(source):
 im=Image.open(source);assert im.size==(1024,1536) and im.mode=='RGBA';assert not (HERE/ACTOR).exists()
 prep.prepare(source,ACTOR,C['root'][0],(420,0,740,320));p=HERE/ACTOR
 shutil.copyfile(source,p/'portrait_source.png');manifest=reuse.read(p/'static_manifest.json');next(f for f in manifest['files'] if f['file']==ACTOR+'/portrait_source.png')['sha256']=hashlib.sha256((p/'portrait_source.png').read_bytes()).hexdigest();reuse.write(p/'static_manifest.json',manifest)
 reuse.write(p/'concept_provenance.json',dict(kind='independent_generated_full_body',originalSize=[1024,1536],sourceSHA256=hashlib.sha256(Path(source).read_bytes()).hexdigest(),artReview='pending',roleApproval='catalog role approved; new visual design not user-reviewed',description='Burgundy embroidered noble coat, light cravat, dark armor, independent rapier; approximate hidden joint fills.'))
 with tempfile.TemporaryDirectory() as td:
  w=Path(td);report=build_parts(im,C,ACTOR,w);reuse.build(ACTOR,C['donor'],w/'geometry.json',w);reuse.write(p/'rig_draft/part_review.json',report)
 cat=reuse.read(HERE/'catalog.json');row=next(x for x in cat['actors'] if x['id']==ACTOR);row['notes']='DEV1190 独立刺剑美术；复用 draft:marena 全部16动作；遮挡补绘、视觉及实机待审核';reuse.write(HERE/'catalog.json',cat)
if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('source',type=Path);build(p.parse_args().source)

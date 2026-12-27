#!/usr/bin/env python3
"""Sanctum mace-and-shield art; exact Lorn tracks and approximate occlusion fills."""
import argparse, hashlib, shutil, tempfile, copy
from pathlib import Path
from PIL import Image
import prepare_static as prep
import reuse_rig as reuse
from build_dev1178_skins import build_parts, M
HERE=Path(__file__).resolve().parent
ACTOR='sanctum_knight'
C=copy.deepcopy(M)
C['root']=(545,1525)
C['pivots']=dict(pelvis=(532,565),torso=(530,491),head=(513,225),cape=(365,230),upper_l=(365,365),forearm_l=(280,530),hand_l=(254,767),sword=(260,827),upper_r=(640,310),forearm_r=(656,456),hand_r=(665,550),shield=(681,550),thigh_l=(420,710),shin_l=(399,1045),boot_l=(353,1400),thigh_r=(633,710),shin_r=(697,1090),boot_r=(650,1395))
C['poly']={
 'cape':[(363,197),(449,203),(490,269),(439,385),(367,450),(333,620),(333,808),(285,984),(303,1200),(349,1320),(340,1376),(264,1360),(241,1320),(174,1298),(70,1240),(74,1150),(94,1050),(123,910),(147,743),(174,610),(200,470),(235,354),(275,285)],
 'thigh_l':[(350,665),(490,664),(520,805),(482,977),(464,1100),(330,1110),(315,988),(329,850)],
 'thigh_r':[(600,660),(710,680),(756,875),(761,1060),(737,1135),(625,1130),(585,956)],
 'shin_l':[(330,985),(466,990),(478,1050),(443,1180),(405,1380),(298,1410),(295,1300),(309,1150)],
 'shin_r':[(625,1030),(746,1020),(759,1105),(726,1240),(697,1415),(591,1415),(578,1300),(589,1170)],
 'boot_l':[(298,1345),(402,1340),(413,1430),(429,1500),(422,1528),(300,1528),(291,1462)],
 'boot_r':[(591,1340),(697,1336),(731,1420),(790,1449),(826,1484),(820,1508),(589,1507),(583,1457)],
 'pelvis':[(390,487),(659,485),(710,570),(718,671),(680,756),(544,793),(389,799),(332,738),(355,620)],
 'skirt':[(520,605),(655,598),(688,827),(704,1025),(714,1157),(673,1193),(633,1247),(578,1190),(493,1177),(504,1000)],
 'torso':[(430,210),(573,215),(645,250),(705,319),(716,395),(680,477),(650,534),(422,544),(369,489),(370,392),(396,302)],
 'upper_l':[(265,310),(330,289),(398,311),(435,365),(407,425),(357,477),(333,530),(226,561),(205,518),(230,451)],
 'forearm_l':[(221,507),(291,494),(333,539),(337,589),(309,650),(282,747),(207,751),(204,698),(212,605)],
 'hand_l':[(211,721),(280,728),(306,761),(309,803),(283,858),(249,876),(217,849),(201,811)],
 'upper_r':[(612,270),(667,270),(711,320),(710,408),(680,456),(623,452),(608,400)],
 'forearm_r':[(625,413),(685,415),(711,477),(701,550),(653,583),(625,543)],
 'hand_r':[(628,510),(680,510),(702,550),(683,592),(636,595),(619,558)],
 'head':[(416,138),(425,91),(452,48),(485,20),(525,2),(529,42),(568,71),(589,110),(602,144),(582,157),(590,220),(560,228),(495,201),(451,185),(426,173)],
 'mace':[(279,701),(306,695),(319,714),(315,741),(292,778),(283,824),(265,890),(245,970),(221,1048),(206,1133),(249,1197),(250,1216),(214,1251),(184,1297),(155,1329),(145,1293),(118,1260),(99,1224),(106,1190),(146,1158),(165,1124),(185,1062),(201,1003),(223,922),(243,841),(261,764)],
 'shield':[(661,428),(709,399),(776,365),(840,325),(862,350),(902,403),(936,459),(946,542),(944,739),(928,879),(906,977),(881,1073),(846,1040),(803,978),(766,910),(735,837),(709,748),(686,643),(672,547)]}
C['draw']=['cape','thigh_r','shin_r','boot_r','thigh_l','shin_l','boot_l','upper_r','forearm_r','hand_r','pelvis','skirt','torso','upper_l','forearm_l','head','mace','hand_l','shield']
C['labels']=['cape','thigh_r','thigh_l','shin_r','shin_l','boot_r','boot_l','torso','pelvis','skirt','upper_r','forearm_r','hand_r','upper_l','forearm_l','head','mace','hand_l','shield']
C['attachments']={'skirt':'pelvis','mace':'sword'}
C['pairs']=[('hand_l','mace',r) if (a,b)==('hand_l','sword') else (a,b,r) for a,b,r in M['pairs']]+[('torso','cape',55)]
C['hidden']=M['hidden']+['cape','upper_r','mace']
def build(source):
 im=Image.open(source);assert im.size==(1024,1536) and im.mode=='RGBA';assert not (HERE/ACTOR).exists()
 prep.prepare(source,ACTOR,C['root'][0],(345,0,655,310));p=HERE/ACTOR
 shutil.copyfile(source,p/'portrait_source.png');manifest=reuse.read(p/'static_manifest.json');next(f for f in manifest['files'] if f['file']==ACTOR+'/portrait_source.png')['sha256']=hashlib.sha256((p/'portrait_source.png').read_bytes()).hexdigest();reuse.write(p/'static_manifest.json',manifest)
 reuse.write(p/'concept_provenance.json',dict(kind='independent_generated_full_body',originalSize=[1024,1536],sourceSHA256=hashlib.sha256(Path(source).read_bytes()).hexdigest(),artReview='pending',roleApproval='catalog role approved; new visual design not user-reviewed',description='Silver armor, ivory ceremonial cloak, independent one-handed flanged mace and shield; approximate hidden shield-side arm reconstruction.'))
 with tempfile.TemporaryDirectory() as td:
  w=Path(td);report=build_parts(im,C,ACTOR,w);reuse.build(ACTOR,C['donor'],w/'geometry.json',w);reuse.write(p/'rig_draft/part_review.json',report)
 cat=reuse.read(HERE/'catalog.json');row=next(x for x in cat['actors'] if x['id']==ACTOR);row['notes']='DEV1189 独立钉头锤盾牌美术；复用 runtime:lorn 全部16动作；mace 挂载 sword 骨骼；遮挡补绘、视觉及实机待审核';reuse.write(HERE/'catalog.json',cat)
if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('source',type=Path);build(p.parse_args().source)

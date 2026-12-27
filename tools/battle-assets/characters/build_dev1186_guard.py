#!/usr/bin/env python3
"""Ravenholdt spear-and-shield art; exact Lorn tracks and approximate occlusion fills."""
import argparse, hashlib, shutil, tempfile, copy
from pathlib import Path
from PIL import Image
import prepare_static as prep
import reuse_rig as reuse
from build_dev1178_skins import build_parts, M
HERE=Path(__file__).resolve().parent
ACTOR='ravenholdt_guard'
C=copy.deepcopy(M)
C['root']=(535,1527)
C['pivots']=dict(pelvis=(514,655),torso=(527,510),head=(515,284),cape=(500,303),upper_l=(386,420),forearm_l=(335,565),hand_l=(275,551),sword=(270,551),upper_r=(650,414),forearm_r=(670,516),hand_r=(633,601),shield=(666,601),thigh_l=(435,801),shin_l=(420,1103),boot_l=(376,1402),thigh_r=(603,801),shin_r=(613,1130),boot_r=(620,1401))
C['poly']={
 'cape':[(410,270),(553,271),(625,299),(688,343),(718,444),(663,459),(610,411),(539,377),(478,483),(405,485),(283,477),(303,405),(354,347)],
 'thigh_l':[(356,791),(508,780),(521,941),(482,1054),(455,1144),(350,1137),(338,1017),(351,907)],
 'thigh_r':[(532,785),(655,792),(695,910),(687,1039),(666,1158),(555,1150),(539,1035)],
 'shin_l':[(347,1072),(452,1054),(483,1103),(461,1228),(425,1409),(333,1414),(332,1280),(336,1177)],
 'shin_r':[(551,1090),(663,1085),(688,1151),(665,1280),(654,1415),(557,1415),(544,1293)],
 'boot_l':[(335,1365),(413,1361),(414,1440),(426,1510),(414,1529),(332,1529),(324,1495),(329,1410)],
 'boot_r':[(573,1362),(661,1365),(676,1430),(729,1454),(777,1471),(785,1494),(770,1505),(575,1502),(570,1465)],
 'pelvis':[(416,598),(626,596),(668,668),(690,750),(645,847),(529,882),(357,881),(339,822),(363,704)],
 'skirt':[(372,737),(659,718),(704,842),(709,972),(687,1041),(592,1008),(569,1044),(481,1001),(456,954),(324,1033),(334,955)],
 'torso':[(431,290),(590,291),(657,336),(700,400),(710,499),(671,592),(620,637),(431,636),(396,591),(379,503),(396,403)],
 'upper_l':[(337,371),(416,366),(464,419),(441,485),(391,514),(366,584),(314,601),(288,552),(299,477)],
 'forearm_l':[(292,506),(338,507),(371,548),(367,592),(343,637),(297,645),(259,613),(249,569)],
 'hand_l':[(226,516),(245,508),(275,510),(298,525),(308,550),(295,588),(280,611),(245,607),(224,578)],
 'upper_r':[(620,373),(670,378),(712,420),(718,474),(685,524),(640,526),(619,470)],
 'forearm_r':[(639,477),(687,476),(710,531),(705,588),(665,614),(635,580)],
 'hand_r':[(604,565),(650,555),(675,584),(670,629),(631,643),(603,612)],
 'head':[(451,99),(505,80),(551,88),(585,111),(606,151),(607,181),(590,196),(590,247),(574,281),(551,304),(499,299),(467,269),(443,246),(414,236),(412,216),(427,180),(433,147)],
 'spear':[(265,0),(273,1),(278,51),(299,164),(286,167),(284,209),(286,297),(289,318),(286,379),(286,499),(287,611),(287,912),(288,1220),(290,1420),(290,1454),(278,1528),(264,1529),(254,1453),(257,1419),(257,1210),(258,908),(258,615),(257,492),(256,380),(246,412),(218,447),(189,492),(152,539),(159,489),(181,432),(182,413),(219,369),(249,332),(252,300),(251,210),(252,165),(232,170),(248,86)],
 'shield':[(622,545),(657,529),(713,512),(757,498),(787,487),(815,515),(839,553),(858,587),(859,729),(844,865),(816,992),(781,1117),(759,1101),(719,1035),(690,966),(668,890),(646,797),(635,690)]}
C['draw']=['thigh_r','shin_r','boot_r','thigh_l','shin_l','boot_l','upper_r','forearm_r','hand_r','pelvis','skirt','torso','cape','upper_l','forearm_l','head','spear','hand_l','shield']
C['labels']=['thigh_r','thigh_l','shin_r','shin_l','boot_r','boot_l','torso','pelvis','skirt','upper_r','forearm_r','hand_r','cape','upper_l','forearm_l','head','spear','hand_l','shield']
C['attachments']={'skirt':'pelvis','spear':'sword'}
C['pairs']=[('hand_l','spear',r) if (a,b)==('hand_l','sword') else (a,b,r) for a,b,r in M['pairs']]+[('torso','cape',50)]
C['hidden']=M['hidden']+['cape','upper_r','spear']
def build(source):
 im=Image.open(source);assert im.size==(1024,1536) and im.mode=='RGBA';assert not (HERE/ACTOR).exists()
 prep.prepare(source,ACTOR,C['root'][0],(377,65,670,358));p=HERE/ACTOR
 shutil.copyfile(source,p/'portrait_source.png');manifest=reuse.read(p/'static_manifest.json');next(f for f in manifest['files'] if f['file']==ACTOR+'/portrait_source.png')['sha256']=hashlib.sha256((p/'portrait_source.png').read_bytes()).hexdigest();reuse.write(p/'static_manifest.json',manifest)
 reuse.write(p/'concept_provenance.json',dict(kind='independent_generated_full_body',originalSize=[1024,1536],sourceSHA256=hashlib.sha256(Path(source).read_bytes()).hexdigest(),artReview='pending',roleApproval='catalog role approved; new visual design not user-reviewed',description='Iron helmet and armor, raven insignia, independent spear and shield; approximate hidden shield-side arm reconstruction.'))
 with tempfile.TemporaryDirectory() as td:
  w=Path(td);report=build_parts(im,C,ACTOR,w);reuse.build(ACTOR,C['donor'],w/'geometry.json',w);reuse.write(p/'rig_draft/part_review.json',report)
 cat=reuse.read(HERE/'catalog.json');row=next(x for x in cat['actors'] if x['id']==ACTOR);row['notes']='DEV1186 独立矛盾美术；复用 runtime:lorn 全部16动作；spear 挂载 sword 骨骼；遮挡补绘、视觉及实机待审核';reuse.write(HERE/'catalog.json',cat)
if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('source',type=Path);build(p.parse_args().source)

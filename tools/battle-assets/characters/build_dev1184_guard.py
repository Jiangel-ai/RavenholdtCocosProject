#!/usr/bin/env python3
"""Greycrest hammer-and-shield art; exact Lorn tracks and approximate occlusion fills."""
import argparse, hashlib, shutil, tempfile, copy
from pathlib import Path
from PIL import Image
import prepare_static as prep
import reuse_rig as reuse
from build_dev1178_skins import build_parts, M
HERE=Path(__file__).resolve().parent
ACTOR='greycrest_guard'
C=copy.deepcopy(M)
C['root']=(545,1529)
C['pivots']=dict(pelvis=(526,570),torso=(520,500),head=(505,192),cape=(415,215),upper_l=(335,278),forearm_l=(229,520),hand_l=(176,768),sword=(182,805),upper_r=(635,300),forearm_r=(647,466),hand_r=(650,540),shield=(675,550),thigh_l=(405,710),shin_l=(365,1023),boot_l=(310,1384),thigh_r=(622,710),shin_r=(687,1048),boot_r=(664,1380))
C['poly']={
 'cape':[(390,153),(640,184),(733,285),(749,505),(801,744),(854,1045),(890,1164),(835,1199),(834,1283),(802,1280),(746,1240),(635,1320),(523,1367),(427,1359),(383,1315),(275,1371),(179,1385),(181,1270),(202,1130),(205,905),(237,744),(254,553),(292,374)],
 'thigh_l':[(335,672),(482,680),(492,854),(455,963),(444,1048),(299,1056),(287,944),(307,829)],
 'thigh_r':[(575,683),(698,687),(739,847),(751,1017),(734,1106),(610,1110),(589,930)],
 'shin_l':[(292,984),(427,978),(445,1031),(427,1132),(383,1260),(357,1415),(248,1412),(256,1290),(268,1120)],
 'shin_r':[(623,1010),(747,1010),(754,1136),(733,1253),(718,1410),(600,1412),(581,1314),(586,1191)],
 'boot_l':[(254,1347),(359,1345),(357,1421),(375,1495),(367,1529),(250,1532),(245,1490),(244,1410)],
 'boot_r':[(604,1340),(717,1334),(739,1400),(797,1431),(853,1475),(857,1518),(594,1518),(588,1451)],
 'pelvis':[(384,490),(658,483),(702,577),(734,660),(700,763),(629,796),(493,777),(340,829),(312,773),(328,650)],
 'skirt':[(518,604),(650,603),(665,805),(683,960),(677,1120),(625,1147),(614,1222),(544,1240),(465,1200),(457,1063),(489,871),(491,720)],
 'torso':[(388,173),(561,174),(640,213),(710,263),(730,331),(695,430),(675,515),(632,556),(420,553),(357,502),(351,403),(374,317)],
 'upper_l':[(252,220),(318,177),(374,173),(432,203),(464,254),(461,320),(398,374),(357,442),(316,488),(193,513),(182,454),(206,378),(215,316)],
 'forearm_l':[(181,462),(244,449),(300,477),(320,536),(281,606),(239,693),(219,745),(128,760),(117,709),(146,655),(158,559),(149,515)],
 'hand_l':[(122,692),(204,704),(230,737),(236,790),(220,828),(187,840),(144,829),(111,793),(104,769)],
 'upper_r':[(600,260),(656,250),(700,300),(698,390),(671,446),(620,452),(601,408)],
 'forearm_r':[(610,405),(672,413),(695,474),(685,537),(640,571),(610,534)],
 'hand_r':[(615,500),(668,500),(686,540),(665,582),(620,581),(605,551)],
 'head':[(415,23),(473,9),(545,12),(582,35),(593,83),(590,129),(568,171),(540,198),(488,204),(448,183),(427,152),(414,101)],
 'hammer':[(159,786),(192,786),(208,800),(207,832),(195,883),(180,970),(169,1018),(244,1054),(268,1099),(258,1161),(223,1196),(182,1212),(125,1199),(62,1177),(27,1153),(30,1093),(41,1053),(95,1037),(126,1030),(138,976),(151,886),(153,831)],
 'shield':[(651,388),(707,359),(775,322),(824,277),(848,306),(893,344),(923,398),(942,505),(954,653),(950,778),(931,883),(909,982),(863,945),(810,881),(775,831),(751,752),(719,697),(690,619),(665,522)]}
C['draw']=['cape','thigh_r','shin_r','boot_r','thigh_l','shin_l','boot_l','upper_r','forearm_r','hand_r','pelvis','skirt','torso','upper_l','forearm_l','head','hammer','hand_l','shield']
C['labels']=['cape','thigh_r','thigh_l','shin_r','shin_l','boot_r','boot_l','torso','pelvis','skirt','upper_r','forearm_r','hand_r','upper_l','forearm_l','head','hammer','hand_l','shield']
C['attachments']={'skirt':'pelvis','hammer':'sword'}
C['pairs']=[('hand_l','hammer',r) if (a,b)==('hand_l','sword') else (a,b,r) for a,b,r in M['pairs']]+[('torso','cape',55)]
C['hidden']=M['hidden']+['cape','upper_r','hammer']
def build(source):
 im=Image.open(source);assert im.size==(1024,1536) and im.mode=='RGBA';assert not (HERE/ACTOR).exists()
 prep.prepare(source,ACTOR,C['root'][0],(365,0,685,320));p=HERE/ACTOR
 shutil.copyfile(source,p/'portrait_source.png');manifest=reuse.read(p/'static_manifest.json');next(f for f in manifest['files'] if f['file']==ACTOR+'/portrait_source.png')['sha256']=hashlib.sha256((p/'portrait_source.png').read_bytes()).hexdigest();reuse.write(p/'static_manifest.json',manifest)
 reuse.write(p/'concept_provenance.json',dict(kind='independent_generated_full_body',originalSize=[1024,1536],sourceSHA256=hashlib.sha256(Path(source).read_bytes()).hexdigest(),artReview='pending',roleApproval='catalog role approved; new visual design not user-reviewed',description='Heavy steel armor, slate cloak, independent one-handed hammer and shield; approximate hidden shield-side arm reconstruction.'))
 with tempfile.TemporaryDirectory() as td:
  w=Path(td);report=build_parts(im,C,ACTOR,w);reuse.build(ACTOR,C['donor'],w/'geometry.json',w);reuse.write(p/'rig_draft/part_review.json',report)
 cat=reuse.read(HERE/'catalog.json');row=next(x for x in cat['actors'] if x['id']==ACTOR);row['notes']='DEV1184 独立重锤盾牌美术；复用 runtime:lorn 全部16动作；hammer 挂载 sword 骨骼；遮挡补绘、视觉及实机待审核';reuse.write(HERE/'catalog.json',cat)
if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('source',type=Path);build(p.parse_args().source)

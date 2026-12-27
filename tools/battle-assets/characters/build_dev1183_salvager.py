#!/usr/bin/env python3
"""Independent scavenger skin; exact Hector tracks. Approximate occlusion fills."""
import argparse,hashlib,tempfile,shutil,copy
from pathlib import Path
from PIL import Image
import prepare_static as prep
import reuse_rig as reuse
from build_dev1178_skins import build_parts
from build_dev1180_morn import C as BASE
HERE=Path(__file__).resolve().parent
C=copy.deepcopy(BASE);C.pop('occluded_legs',None);C['root']=(530,1526)
C['pivots']=dict(pelvis=(547,590),torso=(549,460),head=(532,182),pack=(395,650),coat_l=(410,590),coat_r=(655,590),upper_r=(365,305),forearm_r=(349,489),hand_r=(264,437),staff=(269,437),upper_l=(700,325),forearm_l=(751,583),hand_l=(783,713),thigh_l=(441,750),shin_l=(422,1046),boot_l=(350,1260),thigh_r=(598,749),shin_r=(620,1069),boot_r=(611,1260))
C['poly']={
 'coat_l':[(310,397),(429,448),(502,600),(521,812),(548,925),(488,953),(409,970),(337,1051),(292,1027),(306,878),(313,779),(220,690),(188,633),(193,555),(240,481)],
 'coat_r':[(640,419),(705,444),(747,560),(747,697),(739,828),(762,940),(810,1069),(779,1228),(739,1181),(702,1080),(660,950),(624,913),(593,983),(550,944),(564,717)],
 'thigh_l':[(365,773),(507,769),(509,917),(488,1034),(454,1101),(340,1095),(345,1001)],
 'thigh_r':[(550,773),(674,777),(693,931),(696,1084),(648,1133),(551,1110),(541,1000)],
 'shin_l':[(344,1030),(472,1035),(472,1120),(424,1200),(416,1262),(292,1257),(283,1201),(320,1122)],
 'shin_r':[(548,1070),(684,1070),(702,1187),(671,1256),(548,1255),(527,1192)],
 'boot_l':[(300,1215),(425,1220),(413,1327),(373,1417),(412,1480),(413,1528),(291,1527),(281,1499),(289,1390),(293,1300)],
 'boot_r':[(546,1214),(672,1212),(664,1334),(650,1391),(711,1427),(779,1463),(784,1495),(548,1497),(544,1436)],
 'pelvis':[(418,536),(635,533),(710,596),(705,672),(644,747),(469,775),(390,688),(385,593)],
 'torso':[(418,159),(562,165),(635,196),(688,240),(718,311),(773,389),(731,450),(685,447),(671,525),(635,567),(456,574),(399,521),(396,432),(313,406),(289,365),(313,300),(339,251),(380,207)],
 'pack':[(337,600),(391,589),(450,600),(496,626),(493,700),(477,770),(453,805),(386,816),(316,800),(292,767),(305,691)],
 'upper_r':[(321,328),(400,325),(437,376),(426,430),(395,490),(377,550),(327,563),(286,539),(281,494),(302,440)],
 'forearm_r':[(283,450),(335,455),(361,477),(367,523),(341,556),(303,543),(274,507),(263,478)],
 'hand_r':[(223,404),(240,392),(260,383),(281,393),(303,406),(309,432),(301,451),(304,469),(289,488),(256,505),(234,498),(216,471),(213,441)],
 'upper_l':[(674,303),(721,315),(774,393),(796,455),(818,500),(797,548),(747,564),(702,532),(684,456)],
 'forearm_l':[(704,533),(760,530),(793,577),(803,625),(816,678),(785,722),(747,709),(728,665),(708,616)],
 'hand_l':[(746,699),(788,676),(814,688),(831,738),(827,794),(806,840),(772,879),(754,868),(760,845),(746,829),(746,784),(738,744)],
 'head':[(461,24),(516,9),(567,14),(596,35),(613,66),(618,97),(603,127),(603,150),(579,179),(551,203),(510,200),(478,181),(466,157),(455,116),(451,70)],
 'staff':[(64,281),(95,241),(135,207),(180,183),(230,165),(234,151),(258,146),(283,153),(289,162),(326,165),(362,170),(398,184),(361,190),(315,196),(291,208),(284,252),(286,388),(288,575),(289,759),(283,990),(279,1210),(273,1413),(269,1494),(262,1509),(239,1509),(231,1498),(238,1408),(244,1211),(246,994),(249,759),(249,575),(247,388),(243,251),(237,226),(213,223),(177,234),(138,249),(99,268)]}
C['labels']=['thigh_l','thigh_r','shin_l','shin_r','boot_l','boot_r','coat_l','coat_r','pelvis','torso','pack','upper_l','forearm_l','hand_l','upper_r','forearm_r','head','staff','hand_r']
C['draw']=['thigh_r','shin_r','boot_r','thigh_l','shin_l','boot_l','coat_r','coat_l','pelvis','torso','pack','upper_l','forearm_l','hand_l','upper_r','forearm_r','head','staff','hand_r']
def build(source):
 actor='salvager_wanderer';im=Image.open(source);assert im.size==(1024,1536) and im.mode=='RGBA';assert not (HERE/actor).exists()
 prep.prepare(source,actor,C['root'][0],(393,0,713,320));p=HERE/actor
 shutil.copyfile(source,p/'portrait_source.png');manifest=reuse.read(p/'static_manifest.json')
 next(f for f in manifest['files'] if f['file']==actor+'/portrait_source.png')['sha256']=hashlib.sha256((p/'portrait_source.png').read_bytes()).hexdigest();reuse.write(p/'static_manifest.json',manifest)
 reuse.write(p/'concept_provenance.json',dict(kind='independent_generated_full_body',originalSize=[1024,1536],sourceSHA256=hashlib.sha256(Path(source).read_bytes()).hexdigest(),artReview='pending',roleApproval='catalog role approved; new visual design not user-reviewed',description='Weathered travel clothes, leather satchel and mining pick. Existing staff bone carries pick; donor hand_r mapped to visible grip. No new gameplay.'))
 with tempfile.TemporaryDirectory() as td:
  w=Path(td);report=build_parts(im,C,actor,w);reuse.build(actor,C['donor'],w/'geometry.json',w);reuse.write(p/'rig_draft/part_review.json',report)
 cat=reuse.read(HERE/'catalog.json');row=next(x for x in cat['actors'] if x['id']==actor);row['notes']='DEV1183 独立原创拾荒镐；复用 draft:hector 全部16动作；staff 挂载镐；分件补绘与视觉待审核';reuse.write(HERE/'catalog.json',cat)
if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('source',type=Path);a=p.parse_args();build(a.source)

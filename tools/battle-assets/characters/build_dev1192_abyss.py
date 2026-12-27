#!/usr/bin/env python3
"""Independent abyss researcher skin; exact Hector tracks. Approximate occlusion fills."""
import argparse,hashlib,tempfile,shutil,copy
from pathlib import Path
from PIL import Image
import prepare_static as prep
import reuse_rig as reuse
from build_dev1178_skins import build_parts
from build_dev1180_morn import C as BASE
HERE=Path(__file__).resolve().parent
C=copy.deepcopy(BASE);C['occluded_legs']=True;C['root']=(584,1514)
C['pivots']=dict(pelvis=(572,568),torso=(564,462),head=(566,184),pack=(420,669),coat_l=(440,568),coat_r=(681,568),upper_r=(450,318),forearm_r=(384,488),hand_r=(278,435),staff=(278,435),upper_l=(743,340),forearm_l=(770,600),hand_l=(761,750),thigh_l=(474,751),shin_l=(468,1054),boot_l=(466,1300),thigh_r=(653,751),shin_r=(681,1095),boot_r=(684,1300))
C['poly']={
 'coat_l':[(370,404),(463,446),(516,600),(514,846),(486,920),(440,958),(412,1000),(420,1140),(423,1320),(385,1373),(338,1290),(319,1220),(331,1090),(327,969),(339,879),(370,812),(360,700),(353,550)],
 'coat_r':[(620,418),(744,450),(814,513),(850,578),(835,704),(803,753),(782,819),(803,937),(843,1083),(875,1217),(840,1240),(828,1322),(780,1363),(735,1285),(674,1184),(649,1158),(568,1194),(544,1055),(526,855),(547,630)],
 'thigh_l':[(452,770),(528,760),(545,936),(508,1098),(427,1101),(420,979)],
 'thigh_r':[(601,765),(701,765),(736,935),(728,1104),(633,1130),(602,995)],
 'shin_l':[(423,1040),(511,1040),(518,1170),(508,1320),(420,1320),(410,1222)],
 'shin_r':[(635,1060),(724,1060),(756,1180),(755,1304),(649,1319),(619,1221)],
 'boot_l':[(423,1260),(508,1260),(511,1355),(504,1438),(474,1480),(430,1509),(362,1510),(359,1491),(389,1450),(419,1420)],
 'boot_r':[(645,1255),(734,1255),(747,1380),(753,1430),(800,1462),(817,1491),(809,1516),(652,1517),(644,1450)],
 'pelvis':[(473,510),(662,507),(687,578),(695,654),(639,718),(516,751),(443,690),(441,612)],
 'torso':[(492,174),(634,179),(697,210),(740,252),(805,329),(823,382),(788,409),(722,400),(684,455),(675,533),(638,553),(482,556),(445,516),(426,450),(369,441),(394,383),(414,329),(465,263)],
 'pack':[(377,590),(430,571),(487,578),(522,625),(508,730),(487,778),(455,814),(365,818),(329,782),(328,718),(351,650)],
 'upper_r':[(409,332),(462,323),(492,379),(468,434),(427,492),(400,545),(361,562),(334,530),(354,455),(371,390)],
 'forearm_r':[(301,450),(345,462),(392,481),(407,519),(390,567),(350,590),(310,562),(291,520),(289,483)],
 'hand_r':[(244,410),(264,392),(287,393),(307,408),(318,436),(312,468),(297,490),(275,494),(248,470),(239,443)],
 'upper_l':[(702,352),(756,356),(806,410),(825,482),(808,552),(780,609),(735,610),(702,568),(690,470)],
 'forearm_l':[(730,571),(791,580),(817,622),(819,693),(808,751),(759,772),(726,734),(717,681)],
 'hand_l':[(734,733),(772,732),(795,753),(799,783),(785,818),(757,850),(731,848),(720,824),(729,794),(721,766)],
 'head':[(490,51),(529,23),(579,18),(610,29),(642,60),(648,95),(642,128),(626,161),(601,191),(565,221),(521,195),(492,156),(480,115),(479,80)],
 'staff':[(271,12),(290,18),(297,60),(329,75),(357,104),(377,145),(376,184),(361,222),(329,255),(300,263),(300,302),(342,306),(350,333),(332,350),(309,318),(299,325),(297,390),(292,540),(292,840),(293,1110),(291,1320),(290,1432),(280,1505),(269,1432),(267,1320),(266,1110),(266,840),(263,540),(263,391),(261,327),(245,326),(233,352),(210,351),(211,282),(218,259),(190,228),(174,196),(171,155),(187,115),(222,86),(265,71)]}
C['labels']=['thigh_l','thigh_r','shin_l','shin_r','boot_l','boot_r','coat_l','coat_r','pelvis','torso','pack','upper_l','forearm_l','hand_l','upper_r','forearm_r','head','staff','hand_r']
C['draw']=['thigh_r','shin_r','boot_r','thigh_l','shin_l','boot_l','coat_r','coat_l','pelvis','torso','pack','upper_l','forearm_l','hand_l','upper_r','forearm_r','head','staff','hand_r']
def build(source):
 actor='abyss_researcher';im=Image.open(source);assert im.size==(1024,1536) and im.mode=='RGBA';assert not (HERE/actor).exists()
 prep.prepare(source,actor,C['root'][0],(433,0,753,320));p=HERE/actor
 shutil.copyfile(source,p/'portrait_source.png');manifest=reuse.read(p/'static_manifest.json')
 next(f for f in manifest['files'] if f['file']==actor+'/portrait_source.png')['sha256']=hashlib.sha256((p/'portrait_source.png').read_bytes()).hexdigest();reuse.write(p/'static_manifest.json',manifest)
 reuse.write(p/'concept_provenance.json',dict(kind='independent_generated_full_body',originalSize=[1024,1536],sourceSHA256=hashlib.sha256(Path(source).read_bytes()).hexdigest(),artReview='pending',roleApproval='catalog role approved; new visual design not user-reviewed',description='Indigo-violet academic coat, archive satchel and crystal astrolabe measuring staff. Existing staff bone carries instrument; donor hand_r mapped to visible grip. No new gameplay.'))
 with tempfile.TemporaryDirectory() as td:
  w=Path(td);report=build_parts(im,C,actor,w);reuse.build(actor,C['donor'],w/'geometry.json',w);reuse.write(p/'rig_draft/part_review.json',report)
 cat=reuse.read(HERE/'catalog.json');row=next(x for x in cat['actors'] if x['id']==actor);row['notes']='DEV1192 独立原创深渊研究者；复用 draft:hector 全部16动作；staff 挂载测量杖；分件补绘与视觉待审核';reuse.write(HERE/'catalog.json',cat)
if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('source',type=Path);a=p.parse_args();build(a.source)

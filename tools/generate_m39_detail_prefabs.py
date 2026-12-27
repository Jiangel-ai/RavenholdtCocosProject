"""M3-9: Generate editable Cocos 3.8.8 content prefabs from an existing verified schema.

Only writes five NEW prefab/meta files. Existing .scene/.prefab UUIDs are untouched.
Visual positions are the current M3-8 authored design defaults, adjustable in Creator.
"""
from __future__ import annotations
import base64,copy,hashlib,json,pathlib
ROOT=pathlib.Path(__file__).resolve().parents[1]
SOURCE=ROOT/'assets/resources/ravenholdt/ui/HeroCollectionChromeRH.prefab'
OUT=SOURCE.parent

def L(name,x,y,w,h,fs=20):return (name,'label',x,y,w,h,fs)
def B(name,x,y,w,h,fs=20):return (name,'button',x,y,w,h,fs)
def P(name,x,y,w,h):return (name,'panel',x,y,w,h,0)
def S(name,x,y,w,h):return (name,'sprite',x,y,w,h,0)
hero=[P('HeroPortraitStage',-330,0,451,552),S('HeroPortraitArt',-330,-2,440,548),
 P('HeroPortraitNameBar',-330,202,440,105),L('HeroFullName',-350,232,355,44,29),
 L('HeroRarity',-145,239,75,42,31),L('HeroStars',-330,194,340,42,30),
 L('HeroStarFragments',-365,158,250,30,17),B('HeroStarUpgrade',-158,158,108,32,17),L('HeroEnglish',-331,-244,325,32,18),
 L('HeroElement',15,225,190,52,26),L('HeroLevelHeader',240,226,225,40,23),
 L('HeroExperience',430,226,210,40,22),B('ExperienceAdd',610,226,48,45,26),
 P('HeroXPTrack',360,192,390,12),P('HeroXPFill',165,192,1,10),P('HeroStatDivider',282,185,714,2),
 L('HeroProfessionalLine',279,154,723,50,19),P('HeroStatLabelBack',280,105,695,39),
 L('HeroStatSection',95,105,240,36,21),B('HeroGrowthPreview',337,105,140,32,17)]
for i in range(4):
 x=100 if i%2==0 else 465;y=58-(i//2)*51
 hero.extend([L(f'StatName_{i}',x-61,y,162,45,21),L(f'StatVal_{i}',x+93,y,90,45,27)])
hero += [P('HeroEquipmentHeader',280,-76,695,34),L('EquipmentTitle',42,-76,180,34,22)]
for i in range(4):
 x=31+i*167
 hero += [P(f'HeroEquipSlot_{i}',x,-135,150,75),
          L(f'HeroEquipSlotCaption_{i}',x,-138,140,62,17),
          B(f'HeroEquipChange_{i}',x,-135,150,75,17)]
hero += [P('HeroSkillsHeader',280,-196,695,32),L('HeroSkillsTitle',80,-196,275,33,21),
         L('HeroExpeditionStatus',-318,-277,405,30,18),
         B('HeroEnterTrainingBattle',571,105,211,34,17)]

equip=[L('EquipmentDetailName',376,218,560,56,30),L('EquipmentDetailInstance',377,169,650,35,17),
 L('EquipmentDetailLevel',377,124,640,44,21),L('EquipmentDetailStats',381,74,640,47,22),
 L('EquipmentDetailDesc',381,18,642,61,19),L('EquipmentWornBy',381,-38,620,43,21),
 B('BagEquipToHero',240,-128,185,58,20),B('BagUnequip',442,-128,130,58,20),
 B('EquipmentTestEnhance',589,-200,210,46,18),
 L('EquipmentEnhancePreview',284,-204,385,38,18),
 L('EquipmentEnhanceDisclaimer',360,-250,640,38,16)]

picker=[L('EquipmentPickerTitle',0,230,725,48,27),
 B('EquipmentTargetPrevious',-335,174,48,40,22),
 L('EquipmentTargetName',0,174,505,42,21),B('EquipmentTargetNext',335,174,48,40,22),
 L('EquipmentNoCandidates',0,30,640,60,22)]
for i in range(5):picker.append(B(f'EquipmentChoice_{i}',-22,112-i*60,630,53,18))
picker += [B('EquipmentPickerPrev',-332,-144,92,36,17),
           B('EquipmentPickerNext',332,-144,92,36,17),
           B('EquipmentPickerRemove',-199,-198,206,43,18),
           B('EquipmentPickerClose',234,-198,182,43,18)]

skill=[L('SkillPickerTitle',0,218,650,48,27)]
for i in range(6):skill.append(B(f'SkillPick_{i}',0,137-i*58,590,49,18))
skill += [B('SkillPickerUnequip',-160,-201,170,43,18),B('SkillPickerClose',165,-201,170,43,18)]
potion=[L('PotionModalTitle',0,171,575,60,30),L('PotionTargetHero',0,104,550,44,22),
 B('PotionTargetPrevious',-263,106,43,45,22),B('PotionTargetNext',263,106,43,45,22),
 L('PotionEffectAmount',0,50,500,44,27),B('PotionDecrement',-159,-22,78,64,27),
 L('PotionChosenCount',0,-24,160,63,31),B('PotionIncrement',159,-22,78,64,27),
 B('PotionMax',249,-22,100,64,22),B('PotionConfirm',135,-120,200,58,20),
 B('PotionCancel',-134,-120,200,58,20)]
TEMPLATES={
 'HeroDetailContentRH':('a4e9a01a-3fa9-4ad5-9e09-311ce7f6d901',1560,720,hero),
 'EquipmentDetailContentRH':('a4e9a01a-3fa9-4ad5-9e09-311ce7f6d902',1560,720,equip),
 'EquipmentPickerContentRH':('a4e9a01a-3fa9-4ad5-9e09-311ce7f6d903',770,510,picker),
 'SkillPickerContentRH':('a4e9a01a-3fa9-4ad5-9e09-311ce7f6d904',700,500,skill),
 'PotionModalContentRH':('a4e9a01a-3fa9-4ad5-9e09-311ce7f6d905',650,424,potion),
}
def fid(name,part):
 return base64.b64encode(hashlib.sha256(('M39/detail/'+name+'/'+part).encode()).digest()[:16]).decode().rstrip('=')[:22]
def make(name,uuid,w,h,entries,source):
 data=copy.deepcopy(source[:5]);data[0]['_name']=data[1]['_name']=name
 data[1]['_children']=[];data[1]['_components']=[{'__id__':3}]
 data[2]['fileId']=fid(name,'root/node');data[4]['fileId']=fid(name,'root/ui')
 data[3]['_contentSize']={'__type__':'cc.Size','width':w,'height':h}
 for part,kind,x,y,cw,ch,font in entries:
  old=[35,36,37,38,39,40,41,42] if kind=='button' else ([5,6,7,8,9,10] if kind in ('panel','sprite') else [23,24,25,26,27,28])
  mapping={idx:len(data)+j for j,idx in enumerate(old)}
  for idx in old:
   obj=copy.deepcopy(source[idx]);typ=obj['__type__']
   def remap(v):
    if isinstance(v,dict):
     if '__id__' in v and v['__id__'] in mapping:v['__id__']=mapping[v['__id__']]
     for child in v.values():remap(child)
    elif isinstance(v,list):
     for child in v:remap(child)
   remap(obj)
   if typ=='cc.Node':
    obj['_name']=part;obj['_parent']={'__id__':1};obj['_children']=[]
    obj['_lpos']['x']=x;obj['_lpos']['y']=y
   if typ=='cc.UITransform':obj['_contentSize']={'__type__':'cc.Size','width':cw,'height':ch}
   if typ=='cc.Sprite':
    obj['_color']={'__type__':'cc.Color','r':70,'g':59,'b':53,'a':244}
    if kind=='sprite':obj['_spriteFrame']=None
   if typ=='cc.Label':
    obj['_string']=part;obj['_fontSize']=font;obj['_lineHeight']=int(font*1.4)
    obj['_overflow']=2
   if typ in ('cc.PrefabInfo','cc.CompPrefabInfo'):obj['fileId']=fid(name,part+'/'+str(idx)+'/'+typ)
   data.append(obj)
  first=mapping[old[0]];data[1]['_children'].append({'__id__':first})
  if kind=='button':
   # Editor-owned label is a child of the Button, not a runtime-created label.
   old=[55,56,57,58,59,60];mapping={idx:len(data)+j for j,idx in enumerate(old)}
   for idx in old:
    obj=copy.deepcopy(source[idx]);typ=obj['__type__']
    def remap(v):
     if isinstance(v,dict):
      if '__id__' in v and v['__id__'] in mapping:v['__id__']=mapping[v['__id__']]
      for child in v.values():remap(child)
     elif isinstance(v,list):
      for child in v:remap(child)
    remap(obj)
    if typ=='cc.Node':
     obj['_name']='Text';obj['_parent']={'__id__':first};obj['_lpos']['x']=0;obj['_lpos']['y']=0
    if typ=='cc.UITransform':obj['_contentSize']={'__type__':'cc.Size','width':cw-4,'height':ch-4}
    if typ=='cc.Label':obj['_string']=part;obj['_fontSize']=font;obj['_lineHeight']=int(font*1.3);obj['_overflow']=2
    if typ in ('cc.PrefabInfo','cc.CompPrefabInfo'):obj['fileId']=fid(name,part+'/text/'+str(idx)+'/'+typ)
    data.append(obj)
   data[first]['_children']=[{'__id__':mapping[55]}]
 ids=[]
 for i,obj in enumerate(data):
  if obj.get('__type__') in ('cc.PrefabInfo','cc.CompPrefabInfo'):ids.append(obj['fileId'])
  def check(v):
   if isinstance(v,dict):
    if '__id__' in v:assert 0<=v['__id__']<len(data),(name,i,v)
    for val in v.values():check(val)
   elif isinstance(v,list):
    for val in v:check(val)
  check(obj)
 assert len(ids)==len(set(ids)),name
 assert len(entries)==len(set(e[0] for e in entries)),name
 out=OUT/(name+'.prefab');out.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
 meta={'ver':'1.1.50','importer':'prefab','imported':True,'uuid':uuid,'files':['.json'],
       'subMetas':{},'userData':{'syncNodeName':name}}
 out.with_suffix('.prefab.meta').write_text(json.dumps(meta,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
 print('M39_CONTENT_PREFAB_OK',name,len(entries),'nodes',len(data),'records')
if __name__=='__main__':
 source=json.loads(SOURCE.read_text(encoding='utf8'))
 for name,(uuid,w,h,entries) in TEMPLATES.items():make(name,uuid,w,h,entries,source)

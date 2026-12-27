"""M3-7 additive reusable hero/inventory/skill card prefabs.

Builds editor-editable Cocos 3.8.8 prefab JSON from the already shipped
HeroCollectionChromeRH prefab schema. Never rewrites existing scene or prefab.
No gameplay data or state is embedded in these visual templates.
"""
from __future__ import annotations
import base64,copy,hashlib,json,pathlib
ROOT=pathlib.Path(__file__).resolve().parents[1]
SRC=ROOT/'assets/resources/ravenholdt/ui/HeroCollectionChromeRH.prefab'
DEST=SRC.parent
TEMPLATES={
 'HeroRosterCardRH':('12ca21f2-1ac0-4c5d-a0f2-3d4e71d2c601',207,106,
   [('Frame','sprite',0,0,207,106),('Portrait','portrait',-54,0,87,100),
    ('HeroName','label',42,22,110,34),('HeroRarity','label',42,-8,110,28),('HeroLevel','label',42,-33,110,26)]),
 'EquipmentTileRH':('12ca21f2-1ac0-4c5d-a0f2-3d4e71d2c602',106,103,
   [('Frame','sprite',0,0,106,103),('ItemName','label',0,16,101,38),
    ('ItemLevel','label',0,-12,104,26),('ItemState','label',0,-35,101,25)]),
 'SkillSlotRH':('12ca21f2-1ac0-4c5d-a0f2-3d4e71d2c603',185,70,
   [('Frame','sprite',0,0,185,70),('SkillName','label',0,11,175,38),
    ('ActionLabel','label',0,-22,170,25)]),
}
def fid(template,part):
 return base64.b64encode(hashlib.sha256(('M37/collection/'+template+'/'+part).encode()).digest()[:16]).decode().rstrip('=')[:22]
def generate(name,uuid,w,h,children,source):
 data=copy.deepcopy(source[:5]);data[0]['_name']=name;data[1]['_name']=name
 data[1]['_children']=[];data[1]['_components']=[{'__id__':3}]
 data[2]['fileId']=fid(name,'root/node');data[4]['fileId']=fid(name,'root/ui')
 data[3]['_contentSize']={'__type__':'cc.Size','width':w,'height':h}
 # Root is the click target; Button is a serialized editor component.
 for old in (41,42):
  obj=copy.deepcopy(source[old]);obj['fileId']=fid(name,'root/button') if old==42 else obj.get('fileId')
  if old==41:obj['node']={'__id__':1};obj['__prefab']={'__id__':6}
  data.append(obj)
 data[1]['_components'].append({'__id__':5})
 for part,kind,x,y,cw,ch in children:
  if kind in ('sprite','portrait'): old_ids=[5,6,7,8,9,10]
  else:old_ids=[23,24,25,26,27,28]
  mapping={old:len(data)+i for i,old in enumerate(old_ids)}
  for old in old_ids:
   obj=copy.deepcopy(source[old]);typ=obj['__type__']
   def remap(v):
    if isinstance(v,dict):
     if '__id__' in v and v['__id__'] in mapping:v['__id__']=mapping[v['__id__']]
     for child in v.values():remap(child)
    elif isinstance(v,list):
     for child in v:remap(child)
   remap(obj)
   if typ=='cc.Node':
    obj['_name']=part;obj['_parent']={'__id__':1}
    obj['_lpos']['x']=x;obj['_lpos']['y']=y
   if typ=='cc.UITransform':
    obj['_contentSize']={'__type__':'cc.Size','width':cw,'height':ch}
   if typ=='cc.Sprite':
    obj['_color']={'__type__':'cc.Color','r':72,'g':61,'b':55,'a':255}
    if kind=='portrait':obj['_spriteFrame']=None
   if typ=='cc.Label':
    obj['_string']=part;obj['_fontSize']=18 if name!='EquipmentTileRH' else 15
    obj['_lineHeight']=24;obj['_overflow']=2
   if typ in ('cc.PrefabInfo','cc.CompPrefabInfo'):
    obj['fileId']=fid(name,part+'/'+str(old)+'/'+typ)
   data.append(obj)
  data[1]['_children'].append({'__id__':mapping[old_ids[0]]})
 # Verify Cocos serialized references, unique component prefab ids and children.
 ids=[]
 for i,obj in enumerate(data):
  if obj.get('__type__') in ('cc.PrefabInfo','cc.CompPrefabInfo'):ids.append(obj['fileId'])
  def check(v):
   if isinstance(v,dict):
    if '__id__' in v:assert isinstance(v['__id__'],int) and 0<=v['__id__']<len(data),(i,v)
    for x in v.values():check(x)
   elif isinstance(v,list):
    for x in v:check(x)
  check(obj)
 assert len(ids)==len(set(ids))
 assert len(data[1]['_children'])==len(children)
 assert any(obj.get('__type__')=='cc.Button' and obj.get('node')=={'__id__':1} for obj in data)
 out=DEST/(name+'.prefab');out.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
 meta={'ver':'1.1.50','importer':'prefab','imported':True,'uuid':uuid,'files':['.json'],
       'subMetas':{},'userData':{'syncNodeName':name}}
 out.with_suffix('.prefab.meta').write_text(json.dumps(meta,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
 print('M37_PREFAB_OK',name,len(data))
if __name__=='__main__':
 source=json.loads(SRC.read_text(encoding='utf8'))
 for name,(uuid,w,h,children) in TEMPLATES.items():generate(name,uuid,w,h,children,source)

"""Generate an additive Cocos Creator 3.8.8 editor-editable frame prefab.

No existing serialized assets or UUIDs are modified. The prefab owns a
background Sprite and a decorative title Label, not game data or click logic.
"""
from __future__ import annotations
import base64,copy,hashlib,json,pathlib
ROOT=pathlib.Path(__file__).resolve().parents[1]
SRC=ROOT/'assets/resources/ravenholdt/ui/HeroCollectionChromeRH.prefab'
DEST=SRC.parent/'CollectionPanelFrameRH.prefab'
UUID='71d7c731-8c13-4a1d-993c-573c32d84738'
def fid(part):return base64.b64encode(hashlib.sha256(('M38/panel/'+part).encode()).digest()[:16]).decode().rstrip('=')[:22]
def generate():
 source=json.loads(SRC.read_text(encoding='utf8'))
 data=copy.deepcopy(source[:5]);data[0]['_name']=data[1]['_name']='CollectionPanelFrameRH'
 data[1]['_children']=[];data[1]['_components']=[{'__id__':3}]
 data[2]['fileId']=fid('root/node');data[4]['fileId']=fid('root/ui')
 data[3]['_contentSize']={'__type__':'cc.Size','width':770,'height':510}
 for part,old_ids in [('Frame',[5,6,7,8,9,10]),('DecorTitle',[23,24,25,26,27,28])]:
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
    obj['_name']=part;obj['_parent']={'__id__':1};obj['_lpos']['x']=0
    obj['_lpos']['y']=0 if part=='Frame' else 226
   if typ=='cc.UITransform':obj['_contentSize']={'__type__':'cc.Size','width':770 if part=='Frame' else 600,'height':510 if part=='Frame' else 45}
   if typ=='cc.Sprite':obj['_color']={'__type__':'cc.Color','r':218,'g':199,'b':163,'a':252}
   if typ=='cc.Label':obj['_string']='';obj['_fontSize']=26
   if typ in ('cc.PrefabInfo','cc.CompPrefabInfo'):obj['fileId']=fid(part+'/'+str(old)+'/'+typ)
   data.append(obj)
  data[1]['_children'].append({'__id__':mapping[old_ids[0]]})
 ids=[o['fileId'] for o in data if o.get('__type__') in ('cc.PrefabInfo','cc.CompPrefabInfo')]
 assert len(ids)==len(set(ids))
 for obj in data:
  def check(v):
   if isinstance(v,dict):
    if '__id__' in v:assert 0<=v['__id__']<len(data)
    for child in v.values():check(child)
   elif isinstance(v,list):
    for child in v:check(child)
  check(obj)
 DEST.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
 meta={'ver':'1.1.50','importer':'prefab','imported':True,'uuid':UUID,'files':['.json'],
       'subMetas':{},'userData':{'syncNodeName':'CollectionPanelFrameRH'}}
 DEST.with_suffix('.prefab.meta').write_text(json.dumps(meta,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
 print('M38_FRAME_PREFAB_OK',len(data))
if __name__=='__main__':generate()

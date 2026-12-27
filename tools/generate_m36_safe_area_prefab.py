"""M3-6: deterministic, additive Cocos 3.8.8 SafeAreaRoot shell generator.
Clones a known editor-exported UITransform/node schema; does not edit scenes or old prefabs.
The runtime adapter adds native SafeArea to the named node when mounted.
"""
from __future__ import annotations
import base64,copy,hashlib,json,pathlib
ROOT=pathlib.Path(__file__).resolve().parents[1]
SOURCE=ROOT/'assets/resources/ravenholdt/ui/HeroCollectionChromeRH.prefab'
DEST=ROOT/'assets/resources/ravenholdt/layout/ScreenUIRootRH.prefab'
UUID='55af73e8-efc9-45bb-87cb-f112ae99d6b1'
def fid(name):
 return base64.b64encode(hashlib.sha256(('M36/safearea/'+name).encode()).digest()[:16]).decode().rstrip('=')[:22]
def build():
 original=json.loads(SOURCE.read_text(encoding='utf8'))
 data=copy.deepcopy(original[:5]);data[0]['_name']='ScreenUIRootRH';data[1]['_name']='ScreenUIRootRH'
 data[1]['_children']=[];data[2]['fileId']=fid('root');data[4]['fileId']=fid('root/ui')
 data[3]['_contentSize']={'__type__':'cc.Size','width':1560,'height':720}
 byname={'ScreenUIRootRH':1}
 def add(name,parent,x,y,w,h):
  mapping={old:len(data)+i for i,old in enumerate([5,6,7,8])}
  for old in [5,6,7,8]:
   obj=copy.deepcopy(original[old]);typ=obj['__type__']
   if typ=='cc.Node':
    obj['_name']=name;obj['_parent']={'__id__':byname[parent]}
    obj['_components']=[{'__id__':mapping[7]}]
    obj['_lpos']['x']=x;obj['_lpos']['y']=y
   elif typ=='cc.PrefabInfo':obj['fileId']=fid(name+'/node')
   elif typ=='cc.UITransform':
    obj['node']={'__id__':mapping[5]};obj['__prefab']={'__id__':mapping[8]}
    obj['_contentSize']={'__type__':'cc.Size','width':w,'height':h}
   elif typ=='cc.CompPrefabInfo':obj['fileId']=fid(name+'/ui')
   if typ=='cc.Node':obj['_prefab']={'__id__':mapping[6]}
   data.append(obj)
  data[byname[parent]]['_children'].append({'__id__':mapping[5]})
  byname[name]=mapping[5]
 add('SafeAreaRoot','ScreenUIRootRH',0,0,1560,720)
 for name,x,y,w,h in [('PanelHost',0,0,1560,720),
                      ('LeftRail',-690,0,160,540),('RightRail',690,0,160,540),
                      ('TopHUD',0,323,1560,74),('BottomDock',0,-323,1560,74),
                      ('PopupHost',0,0,1560,720),
                      ('ToastHost',0,0,1560,720)]:add(name,'SafeAreaRoot',x,y,w,h)
 for i,obj in enumerate(data):
  def check(v):
   if isinstance(v,dict):
    if '__id__' in v:assert 0<=v['__id__']<len(data),(i,v)
    for vv in v.values():check(vv)
   elif isinstance(v,list):
    for vv in v:check(vv)
  check(obj)
 fileids=[o['fileId'] for o in data if o.get('__type__') in ('cc.PrefabInfo','cc.CompPrefabInfo')]
 assert len(fileids)==len(set(fileids))
 assert len(data[byname['SafeAreaRoot']]['_children'])==7
 DEST.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
 meta={'ver':'1.1.50','importer':'prefab','imported':True,'uuid':UUID,
       'files':['.json'],'subMetas':{},'userData':{'syncNodeName':'ScreenUIRootRH'}}
 DEST.with_suffix('.prefab.meta').write_text(json.dumps(meta,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
 print('M36_SAFE_AREA_PREFAB_OK',len(data),'objects, 7 editable UI hosts')
if __name__=='__main__':build()

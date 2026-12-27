"""Verified, deterministic Cocos 3.8.8 prefab generator for M3-5.

Clones an editor-exported subtree; preserves existing Cocos schema and source UUIDs.
Never rewrites the source prefab. Every generated object reference and prefab fileId
is checked before writing. Re-running produces identical bytes.
"""
from __future__ import annotations
import base64, copy, hashlib, json, pathlib, uuid
ROOT=pathlib.Path(__file__).resolve().parents[1]
PREFABS=ROOT/'assets/resources/fortress/prefabs'
SOURCE=PREFABS/'FortressDock.prefab'
OUTPUT=PREFABS/'FortressDockSeven.prefab'
UUID='40d39cb1-6271-4d88-83b7-1e8cb99a7a51'

def fid(s):
    return base64.b64encode(hashlib.sha256(('M35/RH/'+s).encode()).digest()[:16]).decode().rstrip('=')[:22]

def build():
    original=json.loads(SOURCE.read_text(encoding='utf-8'))
    data=copy.deepcopy(original)
    data[0]['_name']='FortressDockSeven';data[1]['_name']='FortressDockSeven'
    byname={o.get('_name'):i for i,o in enumerate(original) if o.get('__type__')=='cc.Node'}
    source_id=byname['Button_more']
    def descendants(node_id):
        out=[]
        def visit(n):
            obj=original[n]
            out.append(n)
            if obj['__type__']=='cc.Node':
                out.extend([obj['_prefab']['__id__']])
                for c in obj['_components']:
                    out.extend([c['__id__'],original[c['__id__']]['__prefab']['__id__']])
                for c in obj['_children']:visit(c['__id__'])
        visit(node_id)
        return out
    for key,glyph,caption in [('heroes','英','英雄'),('bag','包','背包')]:
        ids=descendants(source_id)
        mapping={old:len(data)+i for i,old in enumerate(ids)}
        for old in ids:
            obj=copy.deepcopy(original[old]); typ=obj.get('__type__')
            for prop in ('_parent','_prefab','__prefab','node','root','asset'):
                val=obj.get(prop)
                if isinstance(val,dict) and '__id__' in val and val['__id__'] in mapping:
                    val['__id__']=mapping[val['__id__']]
            for prop in ('_children','_components'):
                for val in obj.get(prop,[]):
                    if val['__id__'] in mapping:val['__id__']=mapping[val['__id__']]
            if typ=='cc.Node':
                obj['_name']=obj['_name'].replace('more',key)
                if old==source_id:obj['_parent']={'__id__':1}
            if typ in ('cc.PrefabInfo','cc.CompPrefabInfo'):
                obj['fileId']=fid(f'{key}:{old}:{typ}')
            if typ=='cc.Label':
                if original[original[old]['node']['__id__']].get('_name')=='Glyph_more':obj['_string']=glyph
                if original[original[old]['node']['__id__']].get('_name')=='Text_more':obj['_string']=caption
            data.append(obj)
        data[1]['_children'].append({'__id__':mapping[source_id]})
    data[3]['_contentSize']['width']=1096
    # Cross-reference validation, unique node prefab ids, valid parent links.
    file_ids=[]
    for i,obj in enumerate(data):
        if obj.get('__type__') in ('cc.PrefabInfo','cc.CompPrefabInfo'):file_ids.append(obj['fileId'])
        def check(value):
            if isinstance(value,dict):
                if '__id__' in value:assert isinstance(value['__id__'],int) and 0<=value['__id__']<len(data),(i,value)
                for v in value.values():check(v)
            elif isinstance(value,list):
                for v in value:check(v)
        check(obj)
    assert len(file_ids)==len(set(file_ids)),'duplicate prefab fileIds'
    names={x.get('_name') for x in data if x.get('__type__')=='cc.Node'}
    for key in ['collect','expedition','queue','shop','more','heroes','bag']:
        for prefix in ('Button_','Icon_','Glyph_','Text_'):
            assert prefix+key in names,prefix+key
    OUTPUT.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    meta={'ver':'1.1.50','importer':'prefab','imported':True,'uuid':UUID,'files':['.json'],
          'subMetas':{},'userData':{'syncNodeName':'FortressDockSeven'}}
    OUTPUT.with_suffix('.prefab.meta').write_text(json.dumps(meta,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(f'GENERATED_PREFAB_OK {OUTPUT.name} objects={len(data)} buttons=7')
if __name__=='__main__':build()

# Additional editor-owned static chrome for the hero/inventory pages. It is
# loaded opportunistically; headless tests use the explicit geometry fallback.
def build_collection_chrome():
    original=json.loads(SOURCE.read_text(encoding='utf-8'))
    dest=ROOT/'assets/resources/ravenholdt/ui'
    dest.mkdir(parents=True,exist_ok=True)
    destmeta=dest.with_suffix('.meta')
    if not destmeta.exists():
        destmeta.write_text(json.dumps({'ver':'1.2.0','importer':'directory','imported':True,
          'uuid':'7c9b9ab7-8b21-4c8b-b51a-a3bdc1f4e532','files':[], 'subMetas':{},'userData':{}},indent=2)+'\n')
    data=copy.deepcopy(original[:5]);data[0]['_name']='HeroCollectionChromeRH';data[1]['_name']='HeroCollectionChromeRH'
    data[1]['_children']=[]
    data[3]['_contentSize']={'__type__':'cc.Size','width':3000,'height':720}
    def clone(ids,key):
        mapping={old:len(data)+i for i,old in enumerate(ids)}
        for old in ids:
            obj=copy.deepcopy(original[old]);typ=obj['__type__']
            for prop in ('_parent','_prefab','__prefab','node','root','asset'):
                val=obj.get(prop)
                if isinstance(val,dict) and '__id__' in val and val['__id__'] in mapping:
                    val['__id__']=mapping[val['__id__']]
            for prop in ('_children','_components'):
                for val in obj.get(prop,[]):
                    if val['__id__'] in mapping:val['__id__']=mapping[val['__id__']]
            if typ in ('cc.PrefabInfo','cc.CompPrefabInfo'):obj['fileId']=fid('chrome/'+key+'/'+str(old))
            data.append(obj)
        data[mapping[ids[0]]]['_parent']={'__id__':1}
        data[1]['_children'].append({'__id__':mapping[ids[0]]})
        return mapping
    for name,y,color,height in [('BackgroundRoot',0,(16,18,27,255),720),
                                ('TopHUD',323,(32,29,33,255),74),
                                ('BottomDock',-323,(26,24,31,255),74)]:
        m=clone([115,116,117,118,119,120],name)
        data[m[115]]['_name']=name;data[m[115]]['_children']=[]
        data[m[115]]['_components']=[{'__id__':m[117]},{'__id__':m[119]}]
        data[m[115]]['_lpos']['y']=y
        data[m[117]]['_contentSize']['width']=3000;data[m[117]]['_contentSize']['height']=height
        data[m[119]]['_color']=dict(zip(('__type__','r','g','b','a'),('cc.Color',*color)))
    for name,caption,x,y,width in [('GameName','鸦巢堡 · 暗潮余烬',-530,323,385),
                                    ('HeaderTitle','英雄图鉴  /  养成',0,323,315)]:
        m=clone([135,136,137,138,139,140],name)
        data[m[135]]['_name']=name;data[m[135]]['_lpos']['x']=x;data[m[135]]['_lpos']['y']=y
        data[m[137]]['_contentSize']['width']=width;data[m[137]]['_contentSize']['height']=55
        data[m[139]]['_string']=caption
        data[m[139]]['_fontSize']=24
    for key,caption,glyph,x,y,w in [('Close','返回要塞','↩',650,323,174),
                                    ('Home','要塞','堡',-250,-323,180),
                                    ('Heroes','英雄','英',0,-323,180),
                                    ('Bag','背包','包',250,-323,180),
                                    ('ReleaseTestBattle','未完成试炼 · 放弃并解锁','!',490,262,388)]:
        ids=list(range(115,141));m=clone(ids,key)
        for old in ids:
            obj=data[m[old]]
            if obj.get('__type__')=='cc.Node':obj['_name']=obj['_name'].replace('more',key)
        data[m[115]]['_lpos']['x']=x;data[m[115]]['_lpos']['y']=y
        data[m[117]]['_contentSize']['width']=w;data[m[117]]['_contentSize']['height']=54
        data[m[133]]['_string']=glyph;data[m[139]]['_string']=caption
        data[m[139]]['_fontSize']=21
    # Basic generated asset integrity checks.
    names={o.get('_name') for o in data if o.get('__type__')=='cc.Node'}
    assert {'BackgroundRoot','TopHUD','BottomDock','HeaderTitle','GameName',
            'Button_Close','Button_Home','Button_Heroes','Button_Bag',
            'Button_ReleaseTestBattle'}.issubset(names)
    for i,obj in enumerate(data):
        def check(v):
            if isinstance(v,dict):
                if '__id__' in v:assert isinstance(v['__id__'],int) and 0<=v['__id__']<len(data),(i,v)
                for x in v.values():check(x)
            elif isinstance(v,list):
                for x in v:check(x)
        check(obj)
    ids=[x['fileId'] for x in data if x.get('__type__') in ('cc.PrefabInfo','cc.CompPrefabInfo')]
    assert len(ids)==len(set(ids))
    out=dest/'HeroCollectionChromeRH.prefab'
    out.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    meta={'ver':'1.1.50','importer':'prefab','imported':True,
          'uuid':'938fac67-fb2b-45f9-a2c0-8b9e9ad32364','files':['.json'],
          'subMetas':{},'userData':{'syncNodeName':'HeroCollectionChromeRH'}}
    out.with_suffix('.prefab.meta').write_text(json.dumps(meta,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(f'GENERATED_PREFAB_OK {out.name} objects={len(data)}')

if __name__=='__main__':build_collection_chrome()

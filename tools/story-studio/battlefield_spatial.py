#!/usr/bin/env python3
"""S3-1 read-only TMX/Scenario inspection. No map or pack writes from HTTP.
Fixed orthogonal maps, flat layers, atlas tilesets and PNG full-map Background.
S3-2 region/spawn references are authoring metadata only, not runtime actions.
"""
import argparse, json, math, sys, struct, hashlib, re
from pathlib import Path
import xml.etree.ElementTree as ET
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from export_tiled_battle_v11 import export, parse_props, parse_tile_data, ExportError, TiledSource
from check_tiled_authoring_v11 import audit
ROOT=Path(__file__).resolve().parents[2]
RES=ROOT/'assets/resources'
MAPS=RES/'battle-maps'
PACK=RES/'v11packs/playtest-tactical.json'
LOGIC={'Collision','DeploymentBlue','StaticTerrain','UnitSpawn','Interactables','InitialTerrainEffects','ReinforcementSpawn','TriggerRegions','EscapeRegions','CameraPoints','PatrolPaths','HeroSlots'}
EXTRA={'ReinforcementSpawn','TriggerRegions','EscapeRegions','CameraPoints','PatrolPaths','HeroSlots'}
ID=re.compile(r'^[A-Za-z0-9._-]{1,100}$')

def inside(p,base=RES):
    p=p.resolve();p.relative_to(base.resolve());return p

def relative(p):return inside(p).relative_to(RES.resolve()).as_posix()
def png_size(p):
    with p.open('rb') as f: h=f.read(24)
    if len(h)!=24 or h[:8]!=b'\x89PNG\r\n\x1a\n':raise ValueError('Background must be a PNG image')
    return struct.unpack('>II',h[16:24])
def parse(p):
    if p.stat().st_size>8*1024*1024:raise ValueError('TMX/TSX exceeds 8 MiB')
    raw=p.read_bytes()
    if b'<!DOCTYPE' in raw.upper() or b'<!ENTITY' in raw.upper():raise ValueError('XML declarations with entities are unsupported')
    return ET.fromstring(raw)
def paths():return sorted(p for p in MAPS.rglob('*.tmx') if p.is_file() and p.resolve().is_relative_to(MAPS.resolve()))
def list_maps():
    result=[]
    for p in paths():
        try:
            r=parse(p);result.append({'file':relative(p),'scenarioId':parse_props(r).get('scenarioId',''),'width':int(r.get('width','0')),'height':int(r.get('height','0'))})
        except Exception as e:result.append({'file':relative(p),'error':str(e)})
    return result

def inspect(file,spatial_only=False,compile_story=None):
    p=inside(RES/file,MAPS)
    if p.suffix!='.tmx' or not p.is_file():raise ValueError('Select a TMX under battle-maps')
    root=parse(p);w,h,tw,th=[int(root.get(k,'0')) for k in ('width','height','tilewidth','tileheight')]
    if root.get('orientation')!='orthogonal' or root.get('infinite','0')!='0' or min(w,h,tw,th)<=0 or w*h>65536:raise ValueError('Only fixed orthogonal maps up to 65536 cells are supported')
    sid=parse_props(root).get('scenarioId','');errors=[];warnings=[];layers=[];objects=[];sets=[];refs=set();deps={p};bg=None
    if not isinstance(sid,str) or not ID.fullmatch(sid):errors.append('Missing/invalid map scenarioId')
    if sum(m.get('scenarioId')==sid for m in list_maps())>1:errors.append('Duplicate scenarioId: use one independent TMX per scenario')
    for ts in root.findall('tileset'):
        t=ts;home=p.parent
        if ts.get('source'):
            f=inside(home/ts.get('source'));deps.add(f);t=parse(f);home=f.parent
        image=t.find('image')
        if image is None or not image.get('source'):raise ValueError('Only atlas tilesets supported; image collection not supported')
        f=inside(home/image.get('source'));deps.add(f)
        if not f.is_file():raise ValueError('Missing tileset image '+relative(f))
        entry={'first':int(ts.get('firstgid')),'count':int(t.get('tilecount','0')),'columns':int(t.get('columns','0')),'tileWidth':int(t.get('tilewidth','0')),'tileHeight':int(t.get('tileheight','0')),'margin':int(t.get('margin','0')),'spacing':int(t.get('spacing','0')),'file':relative(f)}
        if min(entry[k] for k in ('count','columns','tileWidth','tileHeight'))<=0:raise ValueError('Invalid atlas geometry')
        sets.append(entry)
    sets.sort(key=lambda x:x['first'])
    for el in root:
        name=el.get('name','');visible=el.get('visible','1')!='0'
        if el.tag=='group':errors.append('Grouped layers not supported by S3-1: '+name);continue
        if el.tag not in ('layer','imagelayer','objectgroup'):continue
        if any(float(el.get(k,'0'))!=0 for k in ('offsetx','offsety','x','y')):errors.append('Layer offset unsupported: '+name)
        if name in LOGIC and visible:errors.append('Logic layer must be hidden in runtime: '+name)
        layer={'name':name,'kind':el.tag,'visible':visible,'logic':name in LOGIC,'opacity':float(el.get('opacity','1'))}
        if el.tag=='imagelayer':
            image=el.find('image')
            if image is None or not image.get('source'):raise ValueError('Image layer has no image: '+name)
            f=inside(p.parent/image.get('source'));deps.add(f)
            if not f.is_file():raise ValueError('Missing image '+relative(f))
            layer['file']=relative(f)
            if name=='Background':
                if bg is not None:errors.append('Exactly one Background image layer required')
                bg=layer['file'];size=png_size(f)
                if size!=(w*tw,h*th):errors.append(f'Background size {size} != map pixel size {(w*tw,h*th)}')
                if not visible or layer['opacity']!=1 or el.get('repeatx','0')!='0' or el.get('repeaty','0')!='0':errors.append('Background must be visible, opaque, non-repeating')
                if max(size)>4096:warnings.append('Background exceeds 4096 px: verify mobile texture limits')
            else:warnings.append('Additional image layers previewed at origin; runtime occlusion is not yet implemented')
        elif el.tag=='layer':
            layer['gids']=parse_tile_data(el,w,h)
            if parse_tile_data(el,w,h,True)!=layer['gids']:errors.append('Flipped/rotated tiles not supported by S3-1 preview: '+name)
            if any(g and not any(t['first']<=g<t['first']+t['count'] for t in sets) for g in layer['gids']):errors.append('Unknown GID in '+name)
            # Existing exporter masks transform flags; reject rather than misrepresent the art.
        else:
            for o in el.findall('object'):
                ident=o.get('name','');props=parse_props(o);x,y=float(o.get('x','0')),float(o.get('y','0'));ow,oh=float(o.get('width','0')),float(o.get('height','0'))
                if name in LOGIC:
                    if not ID.fullmatch(ident) or ident in refs:errors.append('Missing/duplicate stable object name: '+ident)
                    refs.add(ident)
                    if not all(math.isfinite(v) for v in (x,y,ow,oh)) or not (0<=x<w*tw and 0<=y<h*th):errors.append('Object outside map: '+ident)
                    if o.get('template') or o.get('gid') or float(o.get('rotation','0')):errors.append('Use expanded unrotated Point/Rectangle objects: '+ident)
                    if name=='UnitSpawn' and (not props.get('templateId') or not props.get('teamId')):errors.append('UnitSpawn requires templateId/teamId in Tiled: '+ident)
                    if name=='UnitSpawn' and any(k in props for k in ('hp','remainOnDefeat','level','ai')):errors.append('Unit combat overrides belong to Scenario, not Tiled: '+ident)
                    if name in ('TriggerRegions','EscapeRegions') and (ow<=0 or oh<=0 or x+ow>w*tw or y+oh>h*th or o.find('ellipse') is not None or o.find('polygon') is not None):errors.append('Use in-bounds rectangles for regions: '+ident)
                    if name in ('ReinforcementSpawn','CameraPoints','HeroSlots') and o.find('point') is None:errors.append('Use Point for '+ident)
                objects.append({'id':ident,'layer':name,'x':x,'y':y,'width':ow,'height':oh,'cell':{'x':math.floor(x/tw),'y':math.floor(y/th)},'properties':props,'logic':name in LOGIC})
        layers.append(layer)
    if bg is None:errors.append('Required Background image layer missing')
    elif not layers or layers[0]['name']!='Background':errors.append('Background must be the bottom layer')
    pack_path=RES/'v11packs/story-battles.json' if sid.startswith('story.') else PACK
    pack=json.loads(pack_path.read_text(encoding='utf-8-sig')) if pack_path.exists() and not spatial_only else {'scenarios':[]}
    scenario=next((s for s in pack['scenarios'] if s['id']==sid),None);candidate=None;changes=[]
    if spatial_only:pass
    elif scenario is None:errors.append('No matching generated Scenario; compile authoring source first')
    else:
        try:
            # Verify dependencies are contained before legacy exporter reads them.
            src=TiledSource(p)
            if sid.startswith('story.'):
                if compile_story is None:raise ValueError('Story compile callback required')
                result,_,_=compile_story()
            else:result,_,_=export(p,pack,sid)
            candidate=next(s for s in result['scenarios'] if s['id']==sid)
            changes=sorted(k for k in set(scenario)|set(candidate) if scenario.get(k)!=candidate.get(k))
            report=audit(p,pack_path,sid);errors.extend(report['errors']);warnings.extend(report['warnings'])
        except (ValueError,OSError,KeyError,TypeError) as e:errors.append(str(e))
    if changes:warnings.append('TMX differs from current Scenario: '+', '.join(changes))
    if any(o['layer'] in ('PatrolPaths','HeroSlots') for o in objects):warnings.append('PatrolPaths/HeroSlots are authoring-only')
    digest=hashlib.sha256()
    for f in sorted(deps):digest.update(relative(f).encode());digest.update(hashlib.sha256(f.read_bytes()).digest())
    if not spatial_only and pack_path.exists():digest.update(hashlib.sha256(pack_path.read_bytes()).digest())
    return {'file':relative(p),'scenarioId':sid,'width':w,'height':h,'tileWidth':tw,'tileHeight':th,'background':bg,'layers':layers,'tilesets':sets,'objects':objects,'scenario':scenario,'candidate':candidate,'changes':changes,'errors':errors,'warnings':warnings,'fingerprint':digest.hexdigest()}


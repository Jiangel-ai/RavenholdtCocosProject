#!/usr/bin/env python3
"""Additional authoring checks for Ravenholdt V11 Tiled editor maps.

Pure Python stdlib. Does not modify source TMX or battle JSON.
"""
from __future__ import annotations
import argparse
import json
import struct
from pathlib import Path
import sys
import xml.etree.ElementTree as ET
from export_tiled_battle_v11 import TiledSource, parse_tile_data, export, load_json, ExportError


def audit(tmx: Path, base: Path, scenario: str):
    src=TiledSource(tmx)
    pack=load_json(base)
    # Also perform full V11 spatial validation implemented by stage2 exporter.
    result, sidecar, layers=export(tmx,pack,scenario)
    errors=[]; warnings=[]
    raw=ET.parse(tmx).getroot()
    # S3-1 full-map image layer is mandatory for authored battle maps.
    backgrounds=raw.findall("imagelayer[@name='Background']")
    if len(backgrounds)!=1:
        errors.append('Exactly one Background image layer required')
    else:
        bg=backgrounds[0];image=bg.find('image')
        first=next((e for e in raw if e.tag in ('layer','imagelayer','objectgroup','group')),None)
        if first is not bg:errors.append('Background must be the bottom layer')
        if bg.get('visible','1')=='0' or float(bg.get('opacity','1'))!=1 or any(float(bg.get(k,'0'))!=0 for k in ('offsetx','offsety','x','y','repeatx','repeaty')):
            errors.append('Background must be visible, opaque, origin-aligned and non-repeating')
        if image is None or not image.get('source'):errors.append('Background image missing')
        else:
            try:
                png=(tmx.parent/image.get('source')).resolve()
                with png.open('rb') as f:header=f.read(24)
                if len(header)!=24 or header[:8]!=b'\x89PNG\r\n\x1a\n':raise ValueError('Background must be PNG')
                size=struct.unpack('>II',header[16:24]);expected=(src.width*src.tile_w,src.height*src.tile_h)
                if size!=expected:errors.append(f'Background image size {size} != map pixel size {expected}')
            except (OSError,ValueError) as exc:errors.append(str(exc))
    markers=[el for el in raw.findall('tileset') if Path(el.get('source','')).name=='editor_markers.tsx']
    if len(markers)>1:
        errors.append('Duplicate editor_markers.tsx tilesets')
    firstgid=int(markers[0].get('firstgid')) if markers else None
    # Validate visual GIDs against the actual tilesets; a GID never has a
    # fixed meaning across TMX files, and a broken art layer can crash Cocos.
    ranges = [(first, first + count) for first, count, _ in src.tilesets]
    if len(set(first for first, _ in ranges)) != len(ranges):
        errors.append('duplicate tileset firstgid values')
    for layer in raw.findall('layer'):
        for i, gid in enumerate(parse_tile_data(layer, src.width, src.height)):
            if gid and not any(first <= gid < end for first, end in ranges):
                errors.append(f'{layer.get("name")} ({i % src.width},{i // src.width}) GID={gid} outside all tilesets')
    for ts in raw.findall('tileset'):
        source = ts.get('source')
        if not source:
            continue
        tsx_path = (tmx.parent / source).resolve()
        tsx = ET.parse(tsx_path).getroot()
        image = tsx.find('image')
        if image is None or not image.get('source'):
            continue
        png = (tsx_path.parent / image.get('source')).resolve()
        if png.suffix.lower() != '.png':
            continue  # Other formats are the Cocos importer's responsibility.
        data = png.read_bytes()
        if len(data) < 24 or data[:8] != b'\x89PNG\r\n\x1a\n':
            errors.append(f'{png.name}: invalid PNG header')
            continue
        actual = struct.unpack('>II', data[16:24])
        expected = (int(image.get('width', '0')), int(image.get('height', '0')))
        if actual != expected:
            errors.append(f'{png.name}: TSX image size {expected} != PNG {actual}')
        meta = png.with_name(png.name + '.meta')
        if meta.exists():
            try:
                import_type = json.loads(meta.read_text(encoding='utf-8'))['userData']['type']
                if import_type != 'sprite-frame':
                    errors.append(f'{png.name}: Cocos PNG .meta type={import_type!r}, expected sprite-frame')
            except (ValueError, KeyError, TypeError) as exc:
                errors.append(f'{png.name}: invalid Cocos .meta: {exc}')
    for layer_name,tile_id in [('Collision',0),('DeploymentBlue',1)]:
        layer=src.layers.get(layer_name)
        if layer is None:
            warnings.append(f'{layer_name}: missing; base JSON value will be retained')
            continue
        if layer.get('visible','1')!='0':
            warnings.append(f'{layer_name}: visible in Cocos (set layer eye to hidden before saving)')
        if firstgid is not None:
            expected=firstgid+tile_id
            for x,y,gid in src.tiles(layer_name):
                if gid!=expected:
                    errors.append(f'{layer_name} ({x},{y}) uses GID={gid}, expected marker GID={expected} ({"X" if tile_id==0 else "D"})')
        else:
            warnings.append('editor_markers.tsx not found; marker type check skipped (legacy Tiled map)')
    for name in ('UnitSpawn','Interactables','InitialTerrainEffects'):
        layer=src.layers.get(name)
        if layer is None:continue
        if layer.get('visible','1')!='0':
            warnings.append(f'{name}: visible in TMX; hide after editing to avoid showing debug Point objects')
        for obj in layer.findall('object'):
            if obj.find('point') is None:
                continue  # invalid shape is rejected by stage2 exporter
            x=float(obj.get('x','0')); y=float(obj.get('y','0'))
            dx=abs((x/src.tile_w)%1-0.5);dy=abs((y/src.tile_h)%1-0.5)
            if dx>0.025 or dy>0.025:
                warnings.append(f'{name} {obj.get("name")!r}: Point ({x:g},{y:g}) not at grid center; grid is ({int(x//src.tile_w)},{int(y//src.tile_h)}), expected center ({(int(x//src.tile_w)+.5)*src.tile_w:g},{(int(y//src.tile_h)+.5)*src.tile_h:g})')
    # Objects/roads etc do not always block, so only provide a warning.
    visual=raw.find("layer[@name='Obstacles']")
    collision=src.layers.get('Collision')
    if visual is not None and collision is not None:
        art=parse_tile_data(visual,src.width,src.height)
        logic=parse_tile_data(collision,src.width,src.height)
        mismatch=[(i%src.width,i//src.width) for i,(a,b) in enumerate(zip(art,logic)) if bool(a)!=bool(b)]
        if mismatch:
            warnings.append(f'Obstacles vs Collision differs at {mismatch[:10]} (may be intentional decoration)')
    if firstgid is not None:
        # prevent typo where StaticTerrain uses GID of Collision/Deployment; forest etc need terrainType
        for x,y,gid in src.tiles('StaticTerrain') or []:
            if gid in (firstgid,firstgid+1):
                errors.append(f'StaticTerrain ({x},{y}) uses X/D marker instead of P/F/M/W')
    # Present-but-empty logic layers explicitly erase existing JSON fields.
    s0 = next(s for s in pack['scenarios'] if s['id'] == scenario)
    for name, old in [('Collision', s0.get('blocked', [])),
                      ('DeploymentBlue', s0.get('deployment', {}).get('allowedTiles', [])),
                      ('UnitSpawn', s0.get('units', [])),
                      ('Interactables', s0.get('interactables', []))]:
        if name in src.layers:
            items = src.tiles(name) if name in ('Collision', 'DeploymentBlue') else src.points(name)
            if not items and old:
                warnings.append(f'{name}: PRESENT but EMPTY; publishing will erase {len(old)} existing records')
    counts={}
    s=next(s for s in result['scenarios'] if s['id']==scenario)
    # Point objects attached to units should move together when editing spawn positions.
    units_by_id={u['instanceId']:u for u in s.get('units',[])}
    for obj in s.get('interactables',[]):
        uid=obj.get('attachedUnitId')
        if uid and uid in units_by_id and obj['position']!=units_by_id[uid]['position']:
            errors.append(f'Interactable {obj["id"]} is attached to {uid}, but its Point position {obj["position"]} differs from unit {units_by_id[uid]["position"]}; move both Points together')
    for name,key in [('blocked','blocked'),('deployment','deployment'),('units','units'),('interactables','interactables')]:
        if name=='deployment':counts[name]=len(s.get('deployment',{}).get('allowedTiles',[]))
        else:counts[name]=len(s.get(key,[]))
    return {'dimensions':f'{src.width}x{src.height}', 'counts':counts,'warnings':warnings,'errors':errors,'layers':layers,'sidecar':sidecar}


def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--tmx',type=Path,required=True)
    ap.add_argument('--base',type=Path,required=True)
    ap.add_argument('--scenario',required=True)
    ap.add_argument('--strict-warnings',action='store_true',help='treat authoring warnings as errors')
    args=ap.parse_args()
    try:
        report=audit(args.tmx,args.base,args.scenario)
    except (ExportError,ET.ParseError,OSError,ValueError) as e:
        print('[Tiled audit] FAIL:',e,file=sys.stderr);return 1
    print('[Tiled audit]',args.scenario,report['dimensions'],report['counts'])
    for x in report['warnings']:
        print('  WARNING:',x)
    for x in report['errors']:
        print('  ERROR:',x,file=sys.stderr)
    print('  Errors:',len(report['errors']),'Warnings:',len(report['warnings']))
    return 1 if report['errors'] or args.strict_warnings and report['warnings'] else 0

if __name__=='__main__':sys.exit(main())

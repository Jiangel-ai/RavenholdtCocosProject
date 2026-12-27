#!/usr/bin/env python3
"""Tiled fixed Orthogonal TMX -> Ravenholdt V11 battle pack, Python 3.9+ stdlib only.

The base JSON is the source for game rules and all non-map metadata. Explicitly present
Tiled logic layers own *only* their corresponding map fields. Missing layers preserve base.
Never silently modify the input content pack.
"""
from __future__ import annotations

import argparse
import base64
import copy
import gzip
import json
import math
from pathlib import Path
import struct
import sys
import xml.etree.ElementTree as ET
import zlib

GID_MASK = 0x0FFFFFFF  # four Tiled flip/rotation bits (supports orthogonal maps)
TILE_LAYERS = {'Collision', 'DeploymentBlue', 'StaticTerrain'}
OBJECT_LAYERS = {'UnitSpawn', 'Interactables', 'InitialTerrainEffects'}
ALL_MANAGED = TILE_LAYERS | OBJECT_LAYERS


class ExportError(ValueError):
    pass


def fail(message: str):
    raise ExportError(message)


def load_json(path: Path):
    try:
        return json.loads(path.read_text(encoding='utf-8-sig'))
    except (OSError, ValueError) as exc:
        fail(f'{path}: cannot read JSON: {exc}')


def xml_file(path: Path):
    try:
        return ET.parse(path).getroot()
    except (OSError, ET.ParseError) as exc:
        fail(f'{path}: cannot read XML: {exc}')


def parse_props(element):
    result = {}
    node = element.find('properties')
    if node is None:
        return result
    for prop in node.findall('property'):
        name = prop.attrib.get('name', '')
        if not name or name in result:
            fail(f'duplicate or empty Tiled property: {name!r}')
        typ = prop.get('type', 'string')
        val = prop.get('value', prop.text or '')
        try:
            if typ in ('int', 'integer'):
                val = int(val)
            elif typ == 'float':
                val = float(val)
            elif typ == 'bool':
                val = val.lower() in ('true', '1')
            elif typ in ('string', 'color', 'file'):
                pass
            else:
                fail(f'unsupported property type {typ!r} on {name!r}')
        except (ValueError, AttributeError) as exc:
            fail(f'invalid property {name}: {exc}')
        result[name] = val
    return result


def required_string(value, context):
    if not isinstance(value, str) or not value.strip():
        fail(f'{context}: expected nonempty string')
    return value


def grid_position(point, width, height, context):
    x, y = point['x'], point['y']
    if not isinstance(x, int) or isinstance(x, bool) or not isinstance(y, int) or isinstance(y, bool):
        fail(f'{context}: grid coordinate must be integer')
    if not (0 <= x < width and 0 <= y < height):
        fail(f'{context}: grid coordinate ({x},{y}) outside {width}x{height}')
    return point


def stable_coordinates(coords, previous):
    """Keep existing tile ordering when possible, so unchanged map doesn't invalidate saves."""
    found = {(p['x'], p['y']) for p in coords}
    old = [(p['x'], p['y']) for p in previous if (p['x'], p['y']) in found]
    new = sorted(found - set(old), key=lambda t: (t[1], t[0]))
    return [{'x': x, 'y': y} for x, y in old + new]


def parse_tile_data(layer, width, height, preserve_flags=False):
    name = layer.get('name', '')
    if int(layer.get('width', str(width))) != width or int(layer.get('height', str(height))) != height:
        fail(f'{name}: layer size != map size (only fixed maps are supported)')
    if any(float(layer.get(field, '0')) != 0 for field in ('offsetx', 'offsety', 'x', 'y')):
        fail(f'{name}: offset layers are not supported')
    data = layer.find('data')
    if data is None or data.find('chunk') is not None:
        fail(f'{name}: tile data missing or infinite chunk data')
    encoding = data.get('encoding', '')
    if encoding == 'csv':
        # TMX CSV requires comma separators BETWEEN EVERY gid, including at
        # line boundaries. Never treat a newline as a comma: doing so hid an
        # invalid sample map that Tiled rightfully rejected as a damaged layer.
        raw = (data.text or '').strip()
        if raw.endswith(','):
            raw = raw[:-1]  # optional trailing comma
        cells = raw.split(',')
        if any(not cell.strip() for cell in cells):
            fail(f'{name}: malformed CSV (empty field, check comma separators)')
        try:
            gids = [int(cell.strip()) for cell in cells]
        except ValueError:
            fail(f'{name}: invalid TMX CSV (missing comma between tile rows or invalid gid)')
    elif encoding == 'base64':
        try:
            raw = base64.b64decode(''.join((data.text or '').split()), validate=True)
            compression = data.get('compression', '')
            if compression == 'zlib':
                raw = zlib.decompress(raw)
            elif compression == 'gzip':
                raw = gzip.decompress(raw)
            elif compression:
                fail(f'{name}: unsupported compression {compression!r}, select CSV in Tiled')
            if len(raw) != width * height * 4:
                fail(f'{name}: decoded tile byte count mismatch')
            gids = list(struct.unpack('<' + 'I' * (width * height), raw))
        except (ValueError, zlib.error, OSError, struct.error) as exc:
            fail(f'{name}: invalid base64 tile data: {exc}')
    elif not encoding:
        try:
            gids = [int(t.get('gid', '0')) for t in data.findall('tile')]
        except ValueError:
            fail(f'{name}: invalid XML tile ID')
    else:
        fail(f'{name}: unsupported tile data encoding {encoding!r}')
    if len(gids) != width * height:
        fail(f'{name}: expected {width * height} gids, got {len(gids)}')
    return gids if preserve_flags else [gid & GID_MASK for gid in gids]


class TiledSource:
    def __init__(self, path: Path):
        self.path = path.resolve()
        root = xml_file(self.path)
        if root.tag != 'map' or root.get('orientation') != 'orthogonal' or root.get('infinite', '0') != '0':
            fail(f'{path}: only fixed Orthogonal TMX maps are supported')
        try:
            self.width, self.height = int(root.get('width')), int(root.get('height'))
            self.tile_w, self.tile_h = int(root.get('tilewidth')), int(root.get('tileheight'))
        except (TypeError, ValueError):
            fail('map must specify numeric dimensions and tile size')
        if min(self.width, self.height, self.tile_w, self.tile_h) <= 0:
            fail('map dimensions/tile sizes must be positive')
        self.props = parse_props(root)
        self.layers = {}
        self.tilesets = []
        for tileset in root.findall('tileset'):
            try:
                firstgid = int(tileset.get('firstgid'))
            except (TypeError, ValueError):
                fail('tileset missing firstgid')
            src = tileset.get('source')
            if src:
                target = (self.path.parent / src).resolve()
                if not target.exists():
                    fail(f'missing TSX: {src}. Use a relative path within project, not a stale external path.')
                tsx = xml_file(target)
                home = target.parent
            else:
                tsx = tileset
                home = self.path.parent
            if tsx.tag != 'tileset':
                fail(f'not a tileset: {src or "inline"}')
            image = tsx.find('image')
            if image is not None and image.get('source'):
                image_path = (home / image.get('source')).resolve()
                if not image_path.exists():
                    fail(f'missing PNG referenced by tileset: {image_path}')
            tilecount = int(tsx.get('tilecount', '0'))
            props_by_id = {int(tile.get('id')): parse_props(tile) for tile in tsx.findall('tile')}
            self.tilesets.append((firstgid, tilecount, props_by_id))
        self.tilesets.sort(key=lambda entry: entry[0])
        for child in root:
            if child.tag == 'group':
                if any(sub.tag in ('layer', 'objectgroup') and sub.get('name') in ALL_MANAGED for sub in child.iter()):
                    fail('managed layers must be root-level (not inside Tiled layer groups)')
                continue
            if child.tag not in ('layer', 'objectgroup') or child.get('name') not in ALL_MANAGED:
                continue
            name = child.get('name')
            if name in self.layers:
                fail(f'duplicate managed layer: {name}')
            wanted_type = 'layer' if name in TILE_LAYERS else 'objectgroup'
            if child.tag != wanted_type:
                fail(f'{name}: expected Tiled {wanted_type}')
            if float(child.get('offsetx', '0')) != 0 or float(child.get('offsety', '0')) != 0:
                fail(f'{name}: offsets are not supported')
            self.layers[name] = child
        if not self.layers:
            fail('no logic layers found: add at least one of ' + ', '.join(sorted(ALL_MANAGED)))

    def tiles(self, name):
        if name not in self.layers:
            return None
        gids = parse_tile_data(self.layers[name], self.width, self.height)
        return [(i % self.width, i // self.width, gid) for i, gid in enumerate(gids) if gid != 0]

    def points(self, name):
        if name not in self.layers:
            return None
        result = []
        for obj in self.layers[name].findall('object'):
            label = f'{name} object#{obj.get("id", "?")}'
            if obj.find('point') is None or obj.get('gid') or obj.get('template'):
                fail(f'{label}: use Tiled Point object (shortcut I), not Rectangle/Tile/Template')
            try:
                px, py = float(obj.get('x')), float(obj.get('y'))
            except (TypeError, ValueError):
                fail(f'{label}: invalid position')
            if not math.isfinite(px) or not math.isfinite(py):
                fail(f'{label}: invalid position')
            pos = grid_position({'x': math.floor(px / self.tile_w), 'y': math.floor(py / self.tile_h)},
                                self.width, self.height, label)
            result.append({'label': label, 'name': obj.get('name', ''), 'props': parse_props(obj), 'position': pos})
        return result

    def tile_properties(self, gid):
        for first, count, props in reversed(self.tilesets):
            if gid >= first and (not count or gid < first + count):
                return props.get(gid - first, {})
        fail(f'GID {gid}: no matching tileset, check TMX/TSX references')


def parse_json_prop(value, label):
    if isinstance(value, str):
        try:
            return json.loads(value)
        except ValueError as exc:
            fail(f'{label}: invalid JSON property: {exc}')
    fail(f'{label}: must be Tiled string property containing JSON')


def combine_records(points, previous, key_field, kind, build):
    old = {r[key_field]: r for r in previous}
    processed = {}
    for obj in points:
        ident = required_string(obj['name'], f'{obj["label"]}.name ({key_field})')
        if ident in processed:
            fail(f'{kind}: duplicate {key_field} {ident}')
        processed[ident] = build(obj, copy.deepcopy(old.get(ident, {})))
    # stable object order from original pack, append newly added IDs in Tiled object order
    return [processed[k] for k in old if k in processed] + [v for k, v in processed.items() if k not in old]


def export(tmx_path: Path, pack, scenario_id: str, allow_resize=False):
    src = TiledSource(tmx_path)
    if not isinstance(pack, dict) or not isinstance(pack.get('scenarios'), list):
        fail('base pack missing scenarios[]')
    matches = [s for s in pack['scenarios'] if s.get('id') == scenario_id]
    if len(matches) != 1:
        fail(f'base pack must contain exactly one scenario id={scenario_id!r}')
    out = copy.deepcopy(pack)
    scenario = next(s for s in out['scenarios'] if s.get('id') == scenario_id)
    if 'scenarioId' in src.props and src.props['scenarioId'] != scenario_id:
        fail(f'TMX scenarioId={src.props["scenarioId"]!r} differs from requested {scenario_id!r}')
    if (scenario['width'], scenario['height']) != (src.width, src.height) and not allow_resize:
        fail(f'TMX {src.width}x{src.height} differs from JSON {scenario["width"]}x{scenario["height"]}; '
             'use --allow-resize only when all map coordinates have been reviewed')
    scenario['width'], scenario['height'] = src.width, src.height
    if src.tiles('Collision') is not None:
        scenario['blocked'] = stable_coordinates(
            [{'x': x, 'y': y} for x, y, _ in src.tiles('Collision')], scenario.get('blocked', []))
    if src.tiles('DeploymentBlue') is not None:
        layer_props = parse_props(src.layers['DeploymentBlue'])
        deploy = copy.deepcopy(scenario.get('deployment', {}))
        deploy['allowedTiles'] = stable_coordinates(
            [{'x': x, 'y': y} for x, y, _ in src.tiles('DeploymentBlue')], deploy.get('allowedTiles', []))
        for k in ('teamId', 'maxUnits', 'skillSlots'):
            if k in layer_props:
                deploy[k] = layer_props[k]
        if 'reserveJson' in layer_props:
            deploy['reserve'] = parse_json_prop(layer_props['reserveJson'], 'DeploymentBlue.reserveJson')
        for k in ('teamId', 'maxUnits', 'skillSlots', 'reserve'):
            if k not in deploy:
                fail(f'DeploymentBlue: missing {k}; define property or inherit from existing deployment')
        scenario['deployment'] = deploy
    unit_points = src.points('UnitSpawn')
    if unit_points is not None:
        def make_unit(obj, old):
            props = obj['props']
            for k in ('instanceId',):
                if k in props and props[k] != obj['name']:
                    fail(f'{obj["label"]}: instanceId property differs from Point name')
            old['instanceId'] = obj['name']
            old['position'] = obj['position']
            for k in ('templateId', 'teamId', 'hp', 'remainOnDefeat'):
                if k in props:
                    old[k] = props[k]
            for k in ('templateId', 'teamId'):
                required_string(old.get(k), f'{obj["label"]}.{k}')
            return old
        scenario['units'] = combine_records(unit_points, scenario.get('units', []), 'instanceId', 'UnitSpawn', make_unit)
    interact_points = src.points('Interactables')
    if interact_points is not None:
        def make_interactable(obj, old):
            props = obj['props']
            old['id'] = obj['name']
            old['position'] = obj['position']
            if 'displayName' in props:
                old['name'] = props['displayName']
            required_string(old.get('name'), f'{obj["label"]}.displayName')
            if 'attachedUnitId' in props:
                old['attachedUnitId'] = required_string(props['attachedUnitId'], f'{obj["label"]}.attachedUnitId')
            if 'actionsJson' in props:
                old['actions'] = parse_json_prop(props['actionsJson'], f'{obj["label"]}.actionsJson')
            if not isinstance(old.get('actions'), list) or not old['actions']:
                fail(f'{obj["label"]}: actionsJson required for new interactables')
            return old
        scenario['interactables'] = combine_records(interact_points, scenario.get('interactables', []), 'id', 'Interactables', make_interactable)
    terrain_points = src.points('InitialTerrainEffects')
    if terrain_points is not None:
        effects = []
        for obj in terrain_points:
            props = obj['props']
            terrain = {'terrainId': required_string(props.get('terrainId') or obj['name'], f'{obj["label"]}.terrainId'),
                       'position': obj['position']}
            for k in ('sourceTeamId', 'sourceUnitId'):
                if k in props:
                    terrain[k] = required_string(props[k], f'{obj["label"]}.{k}')
            effects.append(terrain)
        scenario['terrainEffects'] = effects
    # Extra hard guards: Source validator checks many cases but currently doesn't forbid
    # units standing on blocked tiles or duplicate unit positions.
    blocked = {(p['x'], p['y']) for p in scenario.get('blocked', [])}
    if len(blocked) != len(scenario.get('blocked', [])):
        fail('Collision contains duplicate blocked coordinates')
    unit_pos = set()
    for item in scenario.get('units', []):
        pos = grid_position(item['position'], src.width, src.height, f'unit {item.get("instanceId")}')
        key = (pos['x'], pos['y'])
        if key in blocked:
            fail(f'unit {item.get("instanceId")} placed on blocked tile {key}')
        if key in unit_pos:
            fail(f'overlapping units at {key}')
        unit_pos.add(key)
    positions_for_interactables = set()
    units_by_id = {u['instanceId']: u for u in scenario.get('units', [])}
    for item in scenario.get('interactables', []):
        attached = item.get('attachedUnitId')
        if attached:
            if attached not in units_by_id:
                fail(f'interactable {item.get("id")}: attached unit {attached} does not exist')
            if item['position'] != units_by_id[attached]['position']:
                fail(f'interactable {item.get("id")}: attached unit {attached} must share the same tile; move both Points together')
        p = grid_position(item['position'], src.width, src.height, f'interactable {item.get("id")}')
        key = (p['x'], p['y'])
        if key in positions_for_interactables or key in blocked:
            fail(f'interactable {item.get("id")} on duplicate or blocked tile {key}')
        if key in unit_pos and not any(u['instanceId'] == item.get('attachedUnitId') and
                                       (u['position']['x'], u['position']['y']) == key
                                       for u in scenario.get('units', [])):
            fail(f'interactable {item.get("id")} overlaps a non-attached unit at {key}')
        positions_for_interactables.add(key)
    for item in scenario.get('terrainEffects', []):
        grid_position(item['position'], src.width, src.height, f'terrain effect {item.get("terrainId")}')
    for item in scenario.get('deployment', {}).get('allowedTiles', []):
        p = grid_position(item, src.width, src.height, 'deployment tile')
        if (p['x'],p['y']) in blocked:
            fail(f'deployment tile ({p["x"]},{p["y"]}) is blocked')
    # StaticTerrain is a *separate* data contract: do not confuse with dynamic
    # V11 terrainEffects (frost/fire), which have source and expiration rules.
    static_tiles = src.tiles('StaticTerrain')
    map_data = {'scenarioId': scenario_id, 'width': src.width, 'height': src.height,
                'tileWidth': src.tile_w, 'tileHeight': src.tile_h, 'staticTerrain': []}
    if static_tiles is not None:
        for x, y, gid in static_tiles:
            props = src.tile_properties(gid)
            tag = required_string(props.get('terrainType'),
                                  f'StaticTerrain ({x},{y}) GID={gid}: set tile custom property terrainType')
            map_data['staticTerrain'].append({'x': x, 'y': y, 'terrainType': tag})
    return out, map_data, sorted(src.layers)


def serialize(obj):
    return json.dumps(obj, ensure_ascii=False, indent=2) + '\n'


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--tmx', required=True, type=Path, help='Tiled .tmx authoring map')
    parser.add_argument('--base', required=True, type=Path, help='original BattleContentPackV11 .json')
    parser.add_argument('--scenario', required=True, help='scenario.v11-lab')
    parser.add_argument('--out', type=Path, help='generated BattleContentPackV11 .json (not original by default)')
    parser.add_argument('--map-data-out', type=Path, help='optional static terrain sidecar .json')
    parser.add_argument('--check', action='store_true', help='compare generated content to --out; never write')
    parser.add_argument('--dry-run', action='store_true', help='validate and print summary; never write')
    parser.add_argument('--in-place', action='store_true', help='explicitly allow --base and --out to be same file; makes .bak')
    parser.add_argument('--allow-resize', action='store_true')
    args = parser.parse_args(argv)
    try:
        pack = load_json(args.base)
        result, map_data, layers = export(args.tmx, pack, args.scenario, args.allow_resize)
        if 'StaticTerrain' in layers and not args.map_data_out:
            fail('StaticTerrain requires --map-data-out (otherwise static terrain tags would be lost)')
        if not args.out and not args.dry_run:
            fail('specify --out or --dry-run')
        out_str = serialize(result)
        changed = result != pack
        print(f'[Tiled→V11] scenario={args.scenario} layers={", ".join(layers)}')
        s = next(x for x in result['scenarios'] if x['id'] == args.scenario)
        print(f'  map={s["width"]}x{s["height"]}, blocked={len(s["blocked"])}, units={len(s["units"])}, '
              f'deploy={len(s.get("deployment", {}).get("allowedTiles", []))}, '
              f'interactables={len(s.get("interactables", []))}, '
              f'staticTerrain={len(map_data["staticTerrain"])}, changed={changed}')
        if changed:
            print('  WARNING: battle content changed; existing V11 saves may fail content fingerprint verification')
        if args.dry_run:
            return 0
        out = args.out.resolve()
        base = args.base.resolve()
        if out == base and not args.in_place:
            fail('refusing to overwrite base; use --in-place for an explicit, backed-up overwrite')
        if args.check:
            if not out.exists() or out.read_text(encoding='utf-8-sig') != out_str:
                fail(f'--check: {out} missing or different; regenerate with --out')
            if args.map_data_out:
                side = args.map_data_out
                if not side.exists() or side.read_text(encoding='utf-8-sig') != serialize(map_data):
                    fail(f'--check: {side} missing or different')
            print('[Tiled→V11] check passed')
            return 0
        if args.in_place and out == base:
            backup = base.with_suffix(base.suffix + '.bak')
            backup.write_bytes(base.read_bytes())
            print(f'[Tiled→V11] backup saved to {backup}')
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(out_str, encoding='utf-8')
        if args.map_data_out:
            side = args.map_data_out
            side.parent.mkdir(parents=True, exist_ok=True)
            side.write_text(serialize(map_data), encoding='utf-8')
        print(f'[Tiled→V11] generated {out}')
        return 0
    except ExportError as exc:
        print(f'ERROR: {exc}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())

#!/usr/bin/env python3
"""Explicit opt-in Point snapping for Tiled UnitSpawn/Interactables/InitialTerrainEffects.

Default is dry-run. --write rewrites only x/y attributes on Point objects;
never changes Tiled object IDs or other metadata. Always audit the result.
"""
from __future__ import annotations
import argparse
from pathlib import Path
import re
import sys
from export_tiled_battle_v11 import TiledSource, ExportError

POINT_TAG = re.compile(r'<object\b(?P<attrs>[^>]*?)>(?P<body>\s*(?:<properties>.*?</properties>\s*)?<point\s*/>)', re.S)
NAME = re.compile(r'\bname="([^"]*)"')
POSITION = re.compile(r'\b(?P<axis>[xy])="[^"]*"')


def snap(path: Path, write: bool = False):
    source = TiledSource(path)  # also validates TMX, tileset and logic layer structure
    content = path.read_text(encoding='utf-8-sig')
    changes = []
    # Only modify Point objects in managed objectgroups; preserve all XML formatting.
    group_pattern = re.compile(r'(<objectgroup\b[^>]*\bname="(?P<name>UnitSpawn|Interactables|InitialTerrainEffects)"[^>]*>)(?P<body>.*?)(</objectgroup>)', re.S)
    def replace_group(group):
        name = group.group('name')
        def replace_object(match):
            attrs = match.group('attrs')
            fields = dict((m.group('axis'), m.group(0).split('="',1)[1][:-1]) for m in POSITION.finditer(attrs))
            if not all(axis in fields for axis in ('x','y')): return match.group(0)
            px, py = float(fields['x']), float(fields['y'])
            gx, gy = int(px // source.tile_w), int(py // source.tile_h)
            target_x, target_y = (gx + .5) * source.tile_w, (gy + .5) * source.tile_h
            if abs(px-target_x) < 1e-6 and abs(py-target_y) < 1e-6: return match.group(0)
            label = NAME.search(attrs)
            changes.append(f'{name}/{label.group(1) if label else "?"}: ({px:g},{py:g}) -> ({target_x:g},{target_y:g})')
            def rewrite(m):
                v = target_x if m.group('axis') == 'x' else target_y
                return f'{m.group("axis")}="{v:g}"'
            return '<object' + POSITION.sub(rewrite, attrs) + '>' + match.group('body')
        return group.group(1) + POINT_TAG.sub(replace_object, group.group('body')) + group.group(4)
    updated = group_pattern.sub(replace_group, content)
    for c in changes: print('[Tiled snap]', c)
    if changes and write:
        path.write_text(updated, encoding='utf-8')
        print('[Tiled snap] saved', path)
    else:
        print('[Tiled snap]', 'already centered' if not changes else 'dry-run: add --write to apply')
    return len(changes)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--tmx', type=Path, required=True)
    parser.add_argument('--write', action='store_true', help='explicitly apply point snapping')
    args = parser.parse_args()
    try: snap(args.tmx, args.write)
    except (OSError, ValueError, ExportError) as exc:
        print('[Tiled snap] ERROR:', exc, file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__': sys.exit(main())

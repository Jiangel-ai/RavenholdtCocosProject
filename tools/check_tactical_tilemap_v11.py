#!/usr/bin/env python3
"""Verify the imported 6x4 test TMX against the CURRENT authoritative V11 JSON.

Unlike the obsolete first-stage checker, accepts both art and editor-marker TSX,
resolves GIDs dynamically, and verifies the Cocos sprite-frame PNG metadata.
"""
from pathlib import Path
import sys
from check_tiled_authoring_v11 import audit
from export_tiled_battle_v11 import TiledSource, export, load_json, ExportError

ROOT = Path(__file__).resolve().parents[1]
TMX = ROOT / 'assets/resources/battle-maps/v11-lab/v11-lab.tmx'
BASE = ROOT / 'assets/resources/v11packs/playtest-tactical.json'
SCENARIO = 'scenario.v11-lab'


def main():
    try:
        source = TiledSource(TMX)
        if (source.width, source.height, source.tile_w, source.tile_h) != (6, 4, 32, 32):
            raise ExportError('test map must remain 6x4 / 32x32 until scenario dimensions are explicitly migrated')
        report = audit(TMX, BASE, SCENARIO)
        if report['errors'] or report['warnings']:
            raise ExportError('Tiled audit is not clean: ' + '; '.join(report['errors'] + report['warnings']))
        pack = load_json(BASE)
        result, sidecar, layers = export(TMX, pack, SCENARIO)
        if result != pack:
            raise ExportError('TMX logic differs from official JSON; run tools/author_v11_lab.bat and review before publishing')
        print(f'TACTICAL_TILEMAP_ASSET_CHECK_OK {source.width}x{source.height}, '
              f'{source.tile_w}x{source.tile_h}, {len(source.tilesets)} tilesets, '
              f'{len(layers)} managed layers, {report["counts"]}, '
              f'{len(sidecar["staticTerrain"])} sidecar terrain tiles')
        return 0
    except (ExportError, OSError, ValueError) as exc:
        print('[TileMap check] FAIL:', exc, file=sys.stderr)
        return 1


if __name__ == '__main__': sys.exit(main())

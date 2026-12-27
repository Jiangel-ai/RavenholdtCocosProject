#!/usr/bin/env python3
"""Safe Tiled -> V11 author/validate/preview/publish pipeline (Python stdlib).

Default: preflight only; NEVER modifies the authoritative JSON.
--publish: prompts for the scenario ID after validation, then creates a unique
backup and atomically replaces the authoritative JSON. For CI, explicit
--publish --yes --confirm <scenario-id> is required.
"""
from __future__ import annotations
import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from check_tiled_authoring_v11 import audit
from export_tiled_battle_v11 import ExportError, export, load_json, serialize
from preview_tiled_battle_v11 import make_html

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_TMX = ROOT / 'assets/resources/battle-maps/v11-lab/v11-lab.tmx'
DEFAULT_BASE = ROOT / 'assets/resources/v11packs/playtest-tactical.json'
DEFAULT_OUT = ROOT / 'build/generated'
MAP_FIELDS = frozenset(('width', 'height', 'blocked', 'deployment', 'units', 'interactables', 'terrainEffects'))


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def scenario_in(pack: dict, scenario_id: str) -> dict:
    matches = [s for s in pack.get('scenarios', []) if s.get('id') == scenario_id]
    if len(matches) != 1:
        raise ExportError(f'exactly one {scenario_id} scenario required')
    return matches[0]


def safe_delta(before: dict, after: dict, scenario_id: str) -> list[str]:
    """Reject accidental changes to templates, skills, other scenarios or metadata."""
    old, new = scenario_in(before, scenario_id), scenario_in(after, scenario_id)
    changed = sorted(k for k in set(old) | set(new) if old.get(k) != new.get(k))
    illegal = set(changed) - MAP_FIELDS
    if illegal:
        raise ExportError(f'non-map scenario fields modified: {sorted(illegal)}')
    old_other = json.loads(json.dumps(before, ensure_ascii=False))
    new_other = json.loads(json.dumps(after, ensure_ascii=False))
    old_other['scenarios'] = [s for s in old_other['scenarios'] if s.get('id') != scenario_id]
    new_other['scenarios'] = [s for s in new_other['scenarios'] if s.get('id') != scenario_id]
    if old_other != new_other:
        raise ExportError('rules, templates, or other scenarios changed: refusing publication')
    return changed


def describe(s: dict) -> dict:
    return {
        'dimensions': [s['width'], s['height']],
        'blocked': s.get('blocked', []),
        'deployment': s.get('deployment', {}).get('allowedTiles', []),
        'units': {u['instanceId']: u['position'] for u in s.get('units', [])},
        'interactables': {o['id']: o['position'] for o in s.get('interactables', [])},
    }


def atomic_replace(target: Path, data: bytes) -> Path:
    """Write backup first, then replace in same directory to avoid partial JSON."""
    stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')
    suffix = 0
    while True:
        name = f'{target.name}.bak.{stamp}' + (f'.{suffix}' if suffix else '')
        backup = target.with_name(name)
        try:
            with backup.open('xb') as out:
                out.write(target.read_bytes())
                out.flush()
                os.fsync(out.fileno())
            break
        except FileExistsError:
            suffix += 1
    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(mode='wb', dir=target.parent, prefix='.v11-publish-',
                                         suffix='.tmp', delete=False) as out:
            tmp_path = Path(out.name)
            out.write(data)
            out.flush()
            os.fsync(out.fileno())
        os.replace(tmp_path, target)
    finally:
        if tmp_path is not None:
            tmp_path.unlink(missing_ok=True)
    return backup


def execute(tmx: Path, base: Path, scenario: str, outdir: Path,
            publish: bool = False, yes: bool = False, confirm: str | None = None,
            allow_warnings: bool = False, node: str = 'node') -> dict:
    if yes and (not publish or confirm != scenario):
        raise ExportError('--yes requires --publish --confirm with the exact scenario ID')
    if publish and confirm and confirm != scenario:
        raise ExportError('confirmation scenario ID mismatch')
    tmx, base, outdir = tmx.resolve(), base.resolve(), outdir.resolve()
    generated = outdir / 'playtest-tactical.json'
    if base == generated:
        raise ExportError('generated output must not overwrite authoritative JSON')
    original = base.read_bytes()
    tmx_hash = sha(tmx.read_bytes())
    pack = load_json(base)
    report = audit(tmx, base, scenario)
    print(f'[1/4 Tiled audit] {scenario} {report["dimensions"]} {report["counts"]}')
    for warning in report['warnings']: print('  WARNING:', warning)
    for error in report['errors']: print('  ERROR:', error, file=sys.stderr)
    if report['errors']:
        raise ExportError('Tiled authoring audit has errors')
    if report['warnings'] and not allow_warnings:
        raise ExportError('Tiled authoring warnings remain; fix them or explicitly use --allow-warnings')
    result, sidecar, layers = export(tmx, pack, scenario)
    changed = safe_delta(pack, result, scenario)
    if 'StaticTerrain' in layers and not sidecar.get('staticTerrain'):
        print('  NOTE: StaticTerrain layer is empty; no runtime terrain rule is added')
    outdir.mkdir(parents=True, exist_ok=True)
    payload = serialize(result).encode('utf-8')
    generated.write_bytes(payload)
    (outdir / 'v11-lab-map-data.json').write_text(serialize(sidecar), encoding='utf-8')
    print('[2/4 Tiled export] map fields changed:', ', '.join(changed) if changed else '(none)')
    print('  TMX layers:', ', '.join(layers))
    print('  result:', json.dumps(describe(scenario_in(result, scenario)), ensure_ascii=False))
    print('  NOTE: StaticTerrain is sidecar-only; no combat rules changed')
    validator = ROOT / 'tools/validate_generated_battle_v11.js'
    print('[3/4 V11 validator] checking generated pack with real ContentValidator')
    command = [node, str(validator), str(generated)]
    try:
        proc = subprocess.run(command, cwd=ROOT, text=True, capture_output=True, check=False)
    except OSError as exc:
        raise ExportError(f'cannot launch Node validator: {exc}') from exc
    if proc.stdout: print(proc.stdout.rstrip())
    if proc.stderr: print(proc.stderr.rstrip(), file=sys.stderr)
    if proc.returncode:
        raise ExportError(f'V11 ContentValidator failed (exit {proc.returncode}); official JSON unchanged')
    preview = make_html(tmx, base, scenario)
    (outdir / 'v11-lab-preview.html').write_text(preview, encoding='utf-8')
    print('[4/4 Preview] build/generated/v11-lab-preview.html')
    manifest = {
        'scenarioId': scenario, 'status': 'validated', 'sourceTmx': str(tmx.relative_to(ROOT)) if tmx.is_relative_to(ROOT) else str(tmx),
        'changedFields': changed, 'authoringWarnings': report['warnings'],
        'oldSha256': sha(original), 'generatedSha256': sha(payload),
        'map': describe(scenario_in(result, scenario)),
        'note': 'ContentValidator PASS is not a Cocos runtime/device test; start a new battle after publishing.',
    }
    manifest_path = outdir / 'v11-lab-publication-report.json'
    manifest_path.write_text(serialize(manifest), encoding='utf-8')
    if not publish:
        print('[PREVIEW ONLY] authoritative JSON unchanged. To publish use tools/publish_v11_lab.bat')
        return manifest
    if not changed:
        print('[NO CHANGE] published JSON already matches Tiled logic; no backup necessary')
        manifest['status'] = 'already-current'
        manifest_path.write_text(serialize(manifest), encoding='utf-8')
        return manifest
    if not yes:
        answer = input(f'Type {scenario} to back up and replace authoritative JSON: ').strip()
        if answer != scenario:
            print('[CANCELLED] authoritative JSON unchanged')
            return manifest
    # Abort if a user or another process edited inputs during review/validation.
    if sha(base.read_bytes()) != sha(original) or sha(tmx.read_bytes()) != tmx_hash or sha(generated.read_bytes()) != sha(payload):
        raise ExportError('source/base/generated changed since validation; re-run before publishing')
    backup = atomic_replace(base, payload)
    manifest['status'] = 'published'
    manifest['backup'] = str(backup)
    manifest_path.write_text(serialize(manifest), encoding='utf-8')
    print('[PUBLISHED]', base)
    print('[BACKUP]', backup)
    print('[IMPORTANT] Cocos: reimport JSON and START A NEW BATTLE (old snapshot fingerprint may differ)')
    return manifest


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--tmx', type=Path, default=DEFAULT_TMX)
    parser.add_argument('--base', type=Path, default=DEFAULT_BASE)
    parser.add_argument('--scenario', default='scenario.v11-lab')
    parser.add_argument('--outdir', type=Path, default=DEFAULT_OUT)
    parser.add_argument('--publish', action='store_true')
    parser.add_argument('--yes', action='store_true', help='CI only: requires --publish --confirm ID')
    parser.add_argument('--confirm', help='must exactly match --scenario with --yes')
    parser.add_argument('--allow-warnings', action='store_true')
    parser.add_argument('--node', default='node')
    args = parser.parse_args(argv)
    try:
        execute(args.tmx, args.base, args.scenario, args.outdir, args.publish,
                args.yes, args.confirm, args.allow_warnings, args.node)
        return 0
    except (ExportError, OSError, ValueError, EOFError) as exc:
        print('[Tiled publish] FAIL:', exc, file=sys.stderr)
        return 1


if __name__ == '__main__': sys.exit(main())

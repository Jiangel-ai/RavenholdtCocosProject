"""Tactical-only runtime contract and Creator resource metadata."""
from pathlib import Path
import json
import uuid

ROOT = Path(__file__).resolve().parents[1]

def test_tactical_only_runtime_entry():
    launcher = (ROOT / 'assets/scripts/Entry/GameLauncher.ts').read_text()
    assert "const TACTICAL_PACK = 'v11packs/playtest-tactical'" in launcher
    assert 'new TacticalPlaytestControllerV11' in launcher
    assert 'UnifiedBattleView' not in launcher
    assert 'PlaytestControllerV11' not in launcher.replace('TacticalPlaytestControllerV11', '')
    assert not (ROOT / 'assets/scripts/BattleView/UnifiedBattleView.ts').exists()
    assert not (ROOT / 'assets/scripts/BattleView/V11BattleView.ts').exists()
    assert not (ROOT / 'assets/resources/unifiedpacks').exists()
    assert sorted(p.name for p in (ROOT / 'assets/resources/v11packs').glob('*.json')) == ['playtest-tactical.json']
    for name, role in [('Fortress', 'fortress'), ('BattlePreparation', 'preparation'), ('Battle', 'battle')]:
        scene = json.loads((ROOT / 'assets/scenes' / (name + '.scene')).read_text())
        assert not any('unifiedContentName' in item for item in scene)
        assert any(item.get('playerTeamId') == 'blue' and item.get('sceneRole') == role for item in scene)

def test_skill_resource_and_terrain_contract():
    pack = json.loads((ROOT / 'assets/resources/v11packs/playtest-tactical.json').read_text())
    assert all(not u['resources'] for u in pack['units'])
    assert all(not s['initialCosts'] and not s['upkeepCosts'] for s in pack['skills'])
    assert all(not r['costs'] for r in pack['reactions'])
    frost = next(s for s in pack['skills'] if s['id'] == 'frost_field')
    assert frost['charges'] == {'capacity': 2, 'rechargeRounds': 2}
    assert frost['maxUsesPerBattle'] == 5
    assert next(t for t in pack['terrains'] if t['id'] == 'terrain.fire')['onEnterDamage']['flat'] == 8

def test_new_source_metadata():
    for relative in ['assets/scripts/BattleView/TacticalInspectionPreviewV11.ts',
                     'assets/scripts/BattleView/V11TacticalBattleView.ts',
                     'assets/scripts/Battle/Engine/V11/MovementScheduler.ts']:
        source = ROOT / relative
        assert source.exists(), relative
        meta = json.loads(Path(str(source) + '.meta').read_text())
        assert meta['importer'] == 'typescript'
        uuid.UUID(meta['uuid'])

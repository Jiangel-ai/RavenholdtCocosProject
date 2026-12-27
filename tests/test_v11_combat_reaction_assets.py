"""Creator import and authored-content checks for the combat reaction upgrade."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / 'assets/scripts/Battle'
PACK = json.loads((ROOT / 'assets/resources/v11packs/playtest-tactical.json').read_text())


def test_tactical_only_content_and_reaction_defs():
    assert len(list((ROOT / 'assets/resources/v11packs').glob('*.json'))) == 1
    reactions = {r['id']: r for r in PACK['reactions']}
    assert {'intercept', 'retaliate', 'assist_counter', 'thorn_reflect'} <= reactions.keys()
    assert reactions['assist_counter']['trigger']['sourceReactionIds'] == ['retaliate']
    assert reactions['assist_counter']['trigger']['reference'] == 'source'
    assert reactions['thorn_reflect']['steps'][0]['damage']['scaling']['stat'] is None


def test_new_typescript_import_metadata():
    for name in ('ReactionCandidatePreview', 'TagRegistry'):
        source = ROOT / f'assets/scripts/Battle/Engine/V11/{name}.ts'
        meta = source.with_suffix('.ts.meta')
        assert source.exists() and meta.exists()
        assert json.loads(meta.read_text())['importer'] == 'typescript'


def test_view_isolated_from_authoritative_mutations():
    """P3: verify current UI contract plus moved reaction renderer, not dead V11 roster names."""
    view_root = ROOT / 'assets/scripts/BattleView'
    facade = (view_root / 'V11TacticalBattleView.ts').read_text()
    map_renderer = (view_root / 'map/TacticalMapView.ts').read_text()
    overlay = (view_root / 'map/TacticalMapOverlay.ts').read_text()
    prediction = (view_root / 'combat/BattlePredictionPanel.ts').read_text()
    deployment_ui = (view_root / 'deployment/DeploymentHUD.ts').read_text()
    combat_interaction = (view_root / 'combat/BattleInteractionController.ts').read_text()
    assert 'V11PredictionOverlay' in prediction
    roster_ui = (view_root / 'deployment/HeroRosterPanel.ts').read_text()
    config_ui = (view_root / 'deployment/HeroConfigPanel.ts').read_text()
    assert 'V11DeployRoster' in roster_ui and 'V11DeployLibraryTitle' in config_ui
    assert 'V11ReactionCandidate_' in map_renderer
    assert 'V11ForecastHpDelta_' in map_renderer
    assert 'buildTacticalMapOverlay(host, phase, state)' in map_renderer
    assert 'createTacticalTagRegistryV11(host.basePack.tagGroups)' in facade
    assert 'private renderDeployment(' not in facade  # P2 removed unused UI path
    assert 'host.commit(' not in deployment_ui and 'host.commit(' not in prediction
    assert 'host.commit(' not in facade
    assert 'this.port.host.commit(' in combat_interaction  # only interaction may submit a planned action


def test_terminal_events_and_guard_virtual_position():
    core = (ROOT / 'assets/scripts/Battle/Engine/V11/AuthoritativeBattle.ts').read_text()
    assert "terminal.effect.triggered" in core
    assert 'emitInterception(' in core
    scheduler = (ROOT / 'assets/scripts/Battle/Engine/V11/ActionScheduler.ts').read_text()
    assert "'guard_killed'" in scheduler
    assert "'caster_dead'" in scheduler

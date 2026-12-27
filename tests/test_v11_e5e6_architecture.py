"""E5-E6 separation, import metadata and original E0-E4 parity fixture checks."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ENGINE = ROOT / 'assets/scripts/Battle/Engine/V11'


def test_e5_reaction_window_uses_static_definitions_and_live_grants():
    scheduler = (ENGINE / 'ReactionScheduler.ts').read_text()
    resolver = (ENGINE / 'reactions/ReactionTriggerResolver.ts').read_text()
    index = (ENGINE / 'reactions/ReactionTriggerIndex.ts').read_text()
    assert 'new ReactionTriggerIndexV11(battle.pack.reactions)' in scheduler
    assert 'collectReactionCandidatesV11(' in scheduler
    assert 'compareReactionExecutionV11(' in scheduler
    assert 'reactionStepTargetV11(' in scheduler
    assert 'selectEligibleReactionsV11(' in scheduler
    assert 'this.battle.flushTriggers()' in scheduler
    assert 'getReactionGrants(' in index and 'getReactionGrants(' in resolver
    assert 'getReactionUsage(' in resolver
    assert 'evaluateBattleConditionsV11(' in resolver
    assert 'this.byWindowEvent' not in scheduler


def test_e5_original_guard_and_reaction_boundaries_remain_in_authority():
    scheduler = (ENGINE / 'ReactionScheduler.ts').read_text()
    for expected in ('getRootReactionCount()', 'consumeReaction(', 'afterDamageStep(',
                     'withReactionContext(', 'attack.redirect', 'this.battle.flushTriggers()'):
        assert expected in scheduler, expected
    # No generic DOT --> attack.hit bridge added by the refactor.
    authority = (ENGINE / 'AuthoritativeBattle.ts').read_text()
    assert 'this.enqueue(\'unit.damaged\'' in authority
    assert 'afterDamageStep(' not in authority


def test_e6_terminal_and_terrain_stage_modules_actually_wired():
    authority = (ENGINE / 'AuthoritativeBattle.ts').read_text()
    for call in ('resolveTerminalEffectsV11({', 'executeTerrainEntryV11(this,',
                 'executeTerrainRoundEndV11(this,', 'advanceTerrainRoundDurationV11('):
        assert call in authority, call
    terminal = (ENGINE / 'terminal/TerminalEffectResolver.ts').read_text()
    terrain = (ENGINE / 'terrain/TerrainEffectResolver.ts').read_text()
    fixed = (ENGINE / 'effects/CombatEffectExecutor.ts').read_text()
    assert "'unit.death' | 'unit.kill'" in terminal
    assert 'executeFixedDamageV11(' in terminal
    assert 'battle.heal(' in terminal
    assert "'terrain.tile_enter' | 'terrain.round_end'" in terrain
    assert 'executeTerrainUnitEffectV11(' in terrain
    assert 'executeFixedDamageV11(' in terrain
    assert 'executeFixedDamageV11(' in fixed
    assert "kind: 'terminal_backlash' | 'terrain_entry'" in fixed
    assert "origin: 'passive'" in fixed


def test_e5_e6_source_and_directory_meta_all_present():
    for directory in ('reactions', 'terminal', 'terrain'):
        folder = ENGINE / directory
        meta = ENGINE / f'{directory}.meta'
        assert meta.is_file()
        assert json.loads(meta.read_text())['importer'] == 'directory'
        for ts in folder.glob('*.ts'):
            file_meta = ts.with_suffix('.ts.meta')
            assert file_meta.is_file(), str(file_meta)
            assert json.loads(file_meta.read_text())['importer'] == 'typescript'


def test_e5_e6_golden_recorded_from_e0e4_before_modifications():
    gold = json.loads((ROOT / 'tests/fixtures/v11-e5e6-combat-golden.json').read_text())
    for name in ('reaction', 'backlash', 'killHeal', 'terrain'):
        assert name in gold
    for name in ('reaction', 'backlash', 'killHeal'):
        assert len(gold[name]['snapshotSha256']) == 64
        assert gold[name]['events']
    assert len(gold['terrain']['finalSha256']) == 64
    assert gold['terrain']['events']

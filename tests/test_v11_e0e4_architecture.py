"""E0-E4 non-Creator checks: src ownership, Creator import metadata, fixture stability."""
from pathlib import Path
import json

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT / 'assets/scripts/Battle/Engine/V11'


def test_e0_golden_is_locked_and_contains_both_clock_and_guard():
    fixture = json.loads((ROOT / 'tests/fixtures/v11-e0-combat-golden.json').read_text())
    assert len(fixture['triple_status']['actionEvents']) >= 10
    assert fixture['guarded_multi_hit']['actionStatus']['reasonCode'] == 'guard_killed'
    assert len(fixture['triple_status']['final']) == 64


def test_e1_single_condition_handler_instead_of_three_duplicated_bodies():
    for name in ['ActionScheduler', 'ReactionScheduler', 'AuthoritativeBattle']:
        code = (BASE / (name + '.ts')).read_text()
        assert 'evaluateBattleConditionsV11(' in code
        assert 'private conditionsMet(' not in code
    assert 'target.has_effect_tag' in (BASE / 'conditions/ConditionEvaluator.ts').read_text()


def test_e2_common_executor_reused_in_all_three_surfaces():
    for name in ['ActionScheduler', 'ReactionScheduler', 'AuthoritativeBattle']:
        code = (BASE / (name + '.ts')).read_text()
        assert 'executeDamageStepV11' in code
        assert 'executeSupportStepV11' in code
    assert 'afterDamageStep(' in (BASE / 'ReactionScheduler.ts').read_text()


def test_e3_trigger_index_is_derived_not_stored():
    text = (BASE / 'AuthoritativeBattle.ts').read_text()
    assert 'new TriggerDefinitionIndexV11' in text
    assert 'triggerResolver.effect(' in text
    assert 'triggerResolver.source(' in text
    assert 'triggerIndex' not in (BASE / 'Contracts.ts').read_text()
    assert 'triggerIndex' not in (BASE / 'SnapshotCodec.ts').read_text()


def test_e4_clock_migrated_with_separate_effect_and_shield_hooks():
    text = (BASE / 'AuthoritativeBattle.ts').read_text()
    assert 'advanceEffectClockV11(clock, clockTick' in text
    assert 'decrementEffect:' in text and 'decrementShield:' in text
    scheduler = (BASE / 'effects/EffectDurationScheduler.ts').read_text()
    assert scheduler.index('hooks.triggerEffect(current)') < scheduler.index('hooks.decrementEffect(latest)')
    assert scheduler.index('hooks.drain(); // expiry') < scheduler.index('const shields =')


def test_new_creator_scripts_and_folders_have_valid_uuid_meta():
    import uuid
    for folder in ('conditions', 'triggers', 'effects'):
        path = BASE / folder
        assert path.is_dir()
        directory_meta = json.loads(Path(str(path) + '.meta').read_text())
        uuid.UUID(directory_meta['uuid'])
        assert directory_meta['importer'] == 'directory'
        for source in path.glob('*.ts'):
            data = json.loads(Path(str(source) + '.meta').read_text())
            assert data['importer'] == 'typescript'
            uuid.UUID(data['uuid'])

"""P4/P5 module ownership checks. Not a substitute for actual Creator touch tests."""
from pathlib import Path
import json
import re

ROOT = Path(__file__).resolve().parents[1]
VIEW = ROOT / 'assets/scripts/BattleView'
CORE = ROOT / 'assets/scripts/Battle/Engine/V11'


def source(subpath: str) -> str:
    return (VIEW / subpath).read_text(encoding='utf-8')


def test_five_modules_and_two_subpanels_have_creator_meta():
    for relative in (
        'core/TacticalFeaturePort.ts', 'common/TacticalSharedFormatters.ts',
        'deployment/DeploymentController.ts', 'deployment/DeploymentHUD.ts',
        'deployment/HeroRosterPanel.ts', 'deployment/HeroConfigPanel.ts',
        'combat/BattleInteractionController.ts', 'combat/BattleHUD.ts',
        'combat/BattlePredictionPanel.ts',
    ):
        file = VIEW / relative
        assert file.exists(), relative
        meta = json.loads(Path(str(file) + '.meta').read_text())
        assert meta['importer'] == 'typescript', relative
        assert meta['uuid'], relative
    for subdir in ('deployment', 'combat'):
        meta = json.loads(Path(str(VIEW / subdir) + '.meta').read_text())
        assert meta['importer'] == 'directory'


def test_facade_only_delegates_deployment_and_battle_operations():
    facade = source('V11TacticalBattleView.ts')
    for name, owner in (
        ('dropDeploy', 'deploymentController'),
        ('tapDeploymentTile', 'deploymentController'),
        ('startDeploymentBattle', 'deploymentController'),
        ('renderDeploymentOverlay', 'deploymentHUD'),
        ('renderDeployRoster', 'deploymentHUD'),
        ('tapUnit', 'battleInteractionController'),
        ('tapTile', 'battleInteractionController'),
        ('preview', 'battleInteractionController'),
        ('confirm', 'battleInteractionController'),
        ('endHero', 'battleInteractionController'),
        ('renderCombat', 'battleHUD'),
        ('renderActionPreview', 'battlePredictionPanel'),
    ):
        assert f'this.{owner}.{name}(' in facade, name
    assert 'host.startBattle()' not in facade
    assert 'host.commit(' not in facade


def test_no_second_gameplay_authority_in_presenters():
    for relative in (
        'deployment/DeploymentHUD.ts', 'deployment/HeroRosterPanel.ts',
        'deployment/HeroConfigPanel.ts', 'combat/BattleHUD.ts',
        'combat/BattlePredictionPanel.ts',
    ):
        code = source(relative)
        assert not re.search(r'\.(?:commit|startBattle|place|bench|equip|unequip)\s*\(', code), relative
    assert 'host.deployment.bench(' in source('deployment/DeploymentController.ts')
    assert 'host.deployment.place(' in source('deployment/DeploymentController.ts')
    assert 'this.port.host.commit(' in source('combat/BattleInteractionController.ts')


def test_phase_owned_ui_state_is_not_duplicated_on_facade():
    facade = source('V11TacticalBattleView.ts')
    for field in ('deploySelectedHeroId', 'deployTab', 'rosterExpanded',
                  'selectedHeroId', 'selectedSkillId', 'pending', 'tempTile',
                  'predictionDisplayMode', 'predictionDrag'):
        assert re.search(rf'private get {field}\(', facade), field
        assert not re.search(rf'private (?:readonly )?{field}\s*=', facade), field
    assert 'readonly state = Object.assign(createDeploymentUIState()' in source('deployment/DeploymentController.ts')
    assert 'readonly state = createBattleInteractionState()' in source('combat/BattleInteractionController.ts')
    assert 'displayMode:' in source('combat/BattlePredictionPanel.ts')


def test_authoritative_save_protocol_remains_version_2():
    code = (CORE / 'TacticalPlaytestController.ts').read_text(encoding='utf-8')
    assert 'TacticalSaveV11' in code
    assert 'version: 2' in code
    assert 'deployment: this.deployment.save()' in code


def test_input_lifecycle_still_has_single_global_capture_implementation():
    # P7 migrated scene global listeners to TacticalGestureRouter. Neither
    # the facade nor the prediction panel can register a second global handler.
    facade = source('V11TacticalBattleView.ts')
    router = source('input/TacticalGestureRouter.ts')
    prediction = source('combat/BattlePredictionPanel.ts')
    assert 'input.on(' not in facade
    assert 'input.on(' not in prediction
    assert router.count('input.on(kind, this.onEnd, this)') == 1
    assert router.count('input.off(kind, this.onEnd, this)') == 1
    assert "this.gestureRouter.capture('map-deployment'" in facade
    assert "this.gestures.capture('prediction'" in prediction
    ctrl = source('deployment/DeploymentController.ts')
    assert 'this.port.releaseDragCapture()' in ctrl
    assert 'this.port.captureDrag(event)' in ctrl
    assert 'this.port.cancelDeployDrag()' in ctrl

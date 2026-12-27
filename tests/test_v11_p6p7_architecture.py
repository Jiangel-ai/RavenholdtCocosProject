"""P6/P7 static architecture checks. Real Creator and device input remain separate gates."""
from pathlib import Path
import re
import json

ROOT = Path(__file__).resolve().parents[1]
UI = ROOT / 'assets/scripts/BattleView'


def read(relative: str) -> str:
    return (UI / relative).read_text(encoding='utf-8')


def test_new_modules_registered_for_creator():
    for path in (
        'details/TacticalDetailPanel.ts', 'details/TacticalDetailFormatter.ts',
        'input/TacticalGestureRouter.ts', 'core/TacticalSceneLifecycle.ts',
    ):
        src = UI / path
        assert src.exists(), path
        meta = json.loads(Path(str(src) + '.meta').read_text())
        assert meta['importer'] == 'typescript' and meta['uuid']
    assert json.loads(Path(str(UI / 'details') + '.meta').read_text())['importer'] == 'directory'


def test_single_writable_detail_state_owner():
    facade = read('V11TacticalBattleView.ts')
    detail = read('details/TacticalDetailPanel.ts')
    assert 'state: DetailViewState = createDetailViewState()' in detail
    assert 'private detailUnitId: string | null =' not in facade
    assert 'private detailObjectId: string | null =' not in facade
    assert 'private statusPopover:' not in facade
    assert 'return this.detailPanel.unitDetailLines(id, deployment)' in facade
    formatter = read('details/TacticalDetailFormatter.ts')
    assert 'formatUnitDetailLinesV11' in formatter
    assert not re.search(r"from ['\"]cc['\"]", formatter)


def test_native_buttons_and_one_global_capture_owner():
    ui = read('common/TacticalUIFactory.ts')
    router = read('input/TacticalGestureRouter.ts')
    assert 'node.addComponent(Button)' in ui
    assert "node.on(Button.EventType.CLICK, callback" in ui
    assert all(name in ui for name in ('button(', 'roundButton(', 'panelButton('))
    for path in ('V11TacticalBattleView.ts', 'combat/BattlePredictionPanel.ts',
                 'deployment/DeploymentController.ts'):
        assert 'input.on(' not in read(path)
    assert 'input.on(kind, this.onEnd, this)' in router
    assert 'input.off(kind, this.onEnd, this)' in router
    assert 'pointerId' in router and 'this.accepts(event)' in router


def test_partial_render_and_stage_hooks():
    facade = read('V11TacticalBattleView.ts')
    detail = read('details/TacticalDetailPanel.ts')
    stage = read('core/TacticalSceneLifecycle.ts')
    assert 'const preserveMap = !!options.preserveMap' in facade
    assert 'if (!preserveMap)' in facade
    assert 'this.mapView.hasContent' in facade
    assert 'this.port.render({ preserveMap: true })' in detail
    assert 'this.lifecycle.transition(transition.from, transition.to)' in facade
    assert 'this.lifecycle.rebind()' in facade
    assert all(method in stage for method in ('rebind()', 'transition(', 'dispose()'))


def test_no_changes_to_battle_authority_or_save_version():
    # Byte parity with the P4/P5 input is checked by the build packaging step.
    code = (ROOT / 'assets/scripts/Battle/Engine/V11/TacticalPlaytestController.ts').read_text()
    assert 'version: 2' in code
    assert 'deployment: this.deployment.save()' in code

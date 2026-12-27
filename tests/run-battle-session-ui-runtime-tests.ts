import { TacticalPlaytestControllerV11 } from '../assets/scripts/Battle/Engine/V11/TacticalPlaytestController';
import { TacticalV11SessionAdapter } from '../assets/scripts/Battle/Session/TacticalV11SessionAdapter';
import { BattleInteractionController } from '../assets/scripts/BattleView/combat/BattleInteractionController';
import type { TacticalFeaturePort } from '../assets/scripts/BattleView/core/TacticalFeaturePort';

declare function require(id: string): any;
declare function setImmediate(callback: () => void): void;
declare const process: { exitCode?: number };
const fs = require('fs');
const pack = JSON.parse(fs.readFileSync('assets/resources/v11packs/playtest-tactical.json', 'utf8'));
let assertions = 0;
function ok(value: unknown, message: string): void { if (!value) throw Error('FAIL ' + message); assertions++; }
async function flush(): Promise<void> { await new Promise<void>(resolve => setImmediate(resolve)); }

async function run(): Promise<void> {
    const host = new TacticalPlaytestControllerV11(pack, 'scenario.v11-lab');
    host.deployment.equip('mage.1', 'frost_field', 1);
    const session = new TacticalV11SessionAdapter(host, { sessionId: 'test:ui-session:runtime' });
    await session.startBattle();
    const port: Record<string, any> = {
        host, session, get readModel() { return session.getReadModel(); },
        commandBusy: false, pending: null, selectedHeroId: 'mage.1', selectedSkillId: 'frost_field',
        selectedInteractionActionId: null, rangePreviewUnitId: 'mage.1', tempTile: null,
        aimTile: null, aimDirection: null, menuTargetId: null, menuOriginTile: null,
        hoveredInteractionKey: null, inspectedId: null, inspectedObjectId: null,
        detailUnitId: null, detailObjectId: null, detailOffset: 0, statusPopover: null,
        terrainInspectTile: null, notice: '', onlineIntent: undefined,
        setCommandBusy(value: boolean) { this.commandBusy = value; },
        render() {}, dismissContextDetails() {},
        clearDraft() { this.pending = null; this.tempTile = null; this.selectedSkillId = null;
            this.selectedInteractionActionId = null; this.menuTargetId = null; this.aimTile = null; this.aimDirection = null; },
        confirm() { controller.confirm(); },
        preview(kind: any, options: any) { controller.preview(kind, options); },
        tapTile(tile: any) { controller.tapTile(tile); },
        tapDeploymentTile() {}, selectDeploymentHero() {}, inspect() {},
        tapArmedTarget(id: string) { return controller.tapArmedTarget(id); },
    };
    const controller = new BattleInteractionController(port as unknown as TacticalFeaturePort);
    const saveBeforeRevision = host.battle!.snapshot().revision;
    controller.preview('cast', { skillId: 'frost_field', target: { kind: 'tile', x: 3, y: 2 } });
    await flush();
    ok(port.pending?.valid === true, 'UI controller receives detached Session preview');
    ok(host.battle!.snapshot().revision === saveBeforeRevision, 'UI preview leaves authoritative battle revision unchanged');
    ok(typeof port.pending.previewId === 'string' && !('transaction' in port.pending.action),
        'UI receives opaque token and no engine transaction');

    controller.confirm();
    await flush();
    const afterCommit = session.getReadModel();
    ok(afterCommit.revision > saveBeforeRevision, 'UI confirm commits through SessionPort and advances authority revision');
    ok(afterCommit.lastEventSequence > 0, 'UI commit produces an authoritative event cursor');
    ok(port.pending === null && port.commandBusy === false, 'UI clears pending preview and command lock after commit');

    controller.endHero();
    await flush();
    ok(session.getReadModel().activeUnitId === null, 'UI standby routes through SessionPort endActivation');
    session.dispose();
    console.log('BATTLE_SESSION_UI_RUNTIME_OK assertions=' + assertions);
}
run().catch((error: unknown) => { console.error(error); process.exitCode = 1; });

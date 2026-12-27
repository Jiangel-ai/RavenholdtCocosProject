/** One native Cocos Button per REGION (not per building). */
import { _decorator, Button, Component } from 'cc';
const { ccclass, property } = _decorator;

@ccclass('FortressRegionHotspot')
export class FortressRegionHotspot extends Component {
    @property({ tooltip: 'Exactly one of R01, R02, R03, R04, R05' })
    regionId = 'R01';

    private onRegionTap: ((regionId: string) => void) | null = null;

    /** The Module owns navigation; this component only sends intent. */
    bind(onTap: ((regionId: string) => void) | null): void {
        this.onRegionTap = onTap;
    }

    onEnable(): void {
        if (this.node.getComponent(Button) === null) {
            console.error('[FortressStageB] Button missing for ' + this.regionId);
            return;
        }
        this.node.on(Button.EventType.CLICK, this.handleClick, this);
    }

    onDisable(): void {
        // Older headless test shims omit Node.off, but Creator 3.8.8 has it.
        (this.node as unknown as { off(event: string, cb: () => void, target: unknown): void })
            .off(Button.EventType.CLICK, this.handleClick, this);
    }

    private handleClick(): void {
        if (this.onRegionTap !== null) this.onRegionTap(this.regionId);
        else console.info('[FortressStageB] selected ' + this.regionId);
    }
}

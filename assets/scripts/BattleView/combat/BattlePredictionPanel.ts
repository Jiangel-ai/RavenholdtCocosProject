/** BattlePredictionPanel: extracted P4/P5 presentation/interaction logic.
 * Depends only on the explicit view port, not on the concrete facade class.
 * Gameplay decisions still use TacticalPlaytestControllerV11 / DeploymentSessionV11. */
import { Node, Color } from 'cc';
import { TacticalGestureRouter } from '../input/TacticalGestureRouter';
import { C } from '../common/TacticalUITheme';
import type { TacticalFeaturePort } from '../core/TacticalFeaturePort';
import type { BattlePreview } from '../../Battle/Session/contracts/BattleSessionTypes';

export class BattlePredictionPanel {
    /** Presentation-only: no duplicate forecast numbers. */
    displayMode: 'dynamic' | 'hidden' = 'dynamic';
    drag: { start: { x: number; y: number }; offset: { x: number; y: number } } | null = null;
    overlay: Node | null = null;
    private fullDraft: BattlePreview | null = null;
    private fullPage = 0;
    constructor(private readonly port: TacticalFeaturePort,
        private readonly gestures: TacticalGestureRouter) {}
    /** Discard transient drag node; preserve display preference between stages. */
    reset(): void { this.stopPredictionDrag(); this.drag = null; this.overlay = null; this.fullDraft = null; this.fullPage = 0; }
    readonly predictionMove = (event: any): void => {
        if (!this.port.predictionDrag || !this.port.predictionOverlay?.isValid) return;
        const point = this.port.local(event);
        if (!point) return;
        const anchor = this.port.battlefield!.prediction;
        this.port.predictionOverlay.setPosition(anchor.x + point.x - this.port.predictionDrag.start.x,
            anchor.y + point.y - this.port.predictionDrag.start.y);
    };

    readonly predictionRelease = (): void => {
        this.port.stopPredictionDrag();
        if (this.port.predictionOverlay?.isValid && this.port.battlefield) {
            const card = this.port.battlefield.prediction;
            this.port.predictionOverlay.setPosition(card.x, card.y);
        }
    };

    stopPredictionDrag(): void {
        this.gestures.release('prediction');
        this.port.predictionDrag = null;
    }

    startPredictionDrag(event: any): void {
        const point = this.port.local(event);
        if (!point || !this.port.battlefield) return;
        this.port.stopPredictionDrag();
        const captured = this.gestures.capture('prediction', {
            move: this.predictionMove,
            end: this.predictionRelease,
            cancel: this.predictionRelease,
        }, event);
        if (!captured) return; // a hero drag or map pan currently owns this touch
        this.port.predictionDrag = { start: point, offset: { x: 0, y: 0 } };
    }

    togglePredictionDisplay(): void {
        this.port.predictionDisplayMode = this.port.predictionDisplayMode === 'dynamic' ? 'hidden' : 'dynamic';
        this.port.render();
    }

    renderActionPreview(draft: BattlePreview, actionName: string): void {
        const field = this.port.battlefield!;
        if(draft.kind==='cast'&&draft.valid&&draft.forecast&&this.port.predictionDisplayMode==='hidden'){
            const card=field.prediction;this.port.button('V11PredictionDisplayMode','展开预测',card.x,card.y+card.h/2-22,85,()=>this.port.togglePredictionDisplay(),true,C.panel);return;
        }
        if(draft.kind==='cast'&&draft.valid&&draft.forecast?.fullReactionChain){
            const f=draft.forecast, card=field.prediction;
            const guard=(draft.reactionSummary?.interceptedUnitIds ?? []).map(id =>
                this.port.readModel?.units.find(unit => unit.unitId === id)?.displayName || id);
            const evades=draft.reactionSummary?.evadeCount ?? 0;
            if(this.fullDraft!==draft){this.fullDraft=draft;this.fullPage=0;}
            const lines=[ '反应 '+f.reactionIds.length+' · 闪避 '+evades+(guard.length?' · 护卫 '+guard.join('、'):''),
                ...f.hp.map(h=>(this.port.readModel?.units.find(unit => unit.unitId === h.unitId)?.displayName || h.unitId)+' HP '+h.before+'→'+h.after),
                ...f.shields.map(h=>(this.port.readModel?.units.find(unit => unit.unitId === h.unitId)?.displayName || h.unitId)+' 护盾 '+h.before+'→'+h.after),
                ...f.resources.map(h=>(this.port.readModel?.units.find(unit => unit.unitId === h.unitId)?.displayName || h.unitId)+' '+(h.resourceId==='strength'?'力气':h.resourceId)+' '+h.before+'→'+h.after),
                ...f.effects.map(h=>(this.port.readModel?.units.find(unit => unit.unitId === h.unitId)?.displayName || h.unitId)+' 状态 '+h.before.join('、')+' → '+h.after.join('、')),
                ...f.terrain.map(t=>'地形 '+t.x+','+t.y+' 变化')];
            const count=Math.max(1,Math.floor((card.h-76)/24));
            const pages=Math.max(1,Math.ceil(lines.length/count));this.fullPage=Math.min(this.fullPage,pages-1);
            this.port.rect(this.port.hud,'V11FullReactionPreview',card.x,card.y,card.w,card.h,new Color(25,21,25,225),C.gold);
            this.port.label(this.port.hud,'V11FullReactionTitle',actionName+' · 变化摘要',card.x,card.y+card.h/2-17,card.w-12,22,14,C.gold);
            lines.slice(this.fullPage*count,(this.fullPage+1)*count).forEach((line,i)=>this.port.label(this.port.hud,'V11FullReactionLine_'+i,line,card.x,card.y+card.h/2-41-i*24,card.w-12,22,11,C.text));
            const y=card.y-card.h/2+18;
            this.port.label(this.port.hud,'V11FullReactionPage',(this.fullPage+1)+'/'+pages,card.x,y,50,20,11,C.muted);
            this.port.button('V11FullReactionPrev','上页',card.x-card.w/2+36,y,60,()=>{this.fullPage--;this.port.render({preserveMap:true});},this.fullPage>0);
            this.port.button('V11FullReactionNext','下页',card.x+card.w/2-36,y,60,()=>{this.fullPage++;this.port.render({preserveMap:true});},this.fullPage+1<pages);
            return;
        }
        if (draft.kind === 'cast' && draft.valid && draft.forecast && draft.target?.kind === 'tile') {
            const count = draft.forecast.hp.length, terrainCount = draft.forecast.terrain.length;
            const y = field.prediction.y, x = field.prediction.x;
            this.port.rect(this.port.hud, 'V11AreaImpactPreview', x, y, field.prediction.w,
                75, new Color(22, 32, 43, 226), C.gold);
            this.port.label(this.port.hud, 'V11AreaImpactTitle', actionName + ' · 范围效果预测', x, y + 19,
                field.prediction.w-12, 23, 14, C.gold);
            this.port.label(this.port.hud, 'V11AreaImpactSummary', 'HP变化 ' + count + ' 人 · 地形变化 ' +
                terrainCount + ' 格 · 反应 ' + draft.forecast.reactionIds.length, x, y - 9,
                field.prediction.w-12, 22, 12, C.text);
            this.port.label(this.port.hud, 'V11AreaImpactHint', '点击右下角确认提交' , x, y - 28,
                field.prediction.w-12, 17, 11, C.muted);
            return;
        }
        if (draft.kind === 'cast' && draft.valid && draft.forecast && draft.target?.kind === 'unit') {
            const card = field.prediction;
            const toggleX = card.x - card.w / 2 + 23;
            const toggleY = card.y + card.h / 2 - 22;
            if (this.port.predictionDisplayMode === 'hidden') {
                this.port.button('V11PredictionDisplayMode', '展', toggleX, toggleY, 40,
                    () => this.port.togglePredictionDisplay(), true, C.panel);
                return;
            }
            const overlay = this.port.node('V11PredictionOverlay', this.port.hud, card.w, card.h);
            overlay.setPosition(card.x, card.y);
            this.port.predictionOverlay = overlay;
            this.port.rect(overlay, 'V11VersusPreview', 0, 0, card.w, card.h,
                new Color(24, 20, 24, 218), C.gold);
            const handle = this.port.rect(overlay, 'V11PredictionDragHandle', 0, card.h / 2 - 19,
                card.w - 84, 35, new Color(55, 43, 37, 225), C.border);
            this.port.label(handle, 'V11PredictionDragHint', '战斗预测 · 可拖动',
                0, 0, card.w - 90, 26, 12, C.gold);
            handle.on(Node.EventType.TOUCH_START, (event: any) => this.port.startPredictionDrag(event), this.port);
            handle.on(Node.EventType.TOUCH_END, this.port.predictionRelease, this.port);
            handle.on(Node.EventType.TOUCH_CANCEL, this.port.predictionRelease, this.port);
            const fold = this.port.rect(overlay, 'V11PredictionDisplayMode', -card.w / 2 + 23,
                card.h / 2 - 19, 40, 34, C.panel, C.border);
            this.port.label(fold, 'V11PredictionFoldLabel', '隐', 0, 0, 34, 30, 13, C.text);
            fold.on(Node.EventType.TOUCH_END, () => this.port.togglePredictionDisplay(), this.port);
            const close = this.port.rect(overlay, 'V11ClosePreview', card.w / 2 - 25,
                card.h / 2 - 19, 40, 34, C.gray, C.border);
            this.port.label(close, 'V11PreviewCloseLabel', '×', 0, 0, 34, 30, 17, C.text);
            close.on(Node.EventType.TOUCH_END, () => {
                this.port.clearDraft(); this.port.render();
            }, this.port);
            const duel = draft.forecast.duel;
            if (duel) {
                const rows = [
                    { side: duel.attacker, caption: '攻击方', attacks: duel.attackSegments, counters: 0 },
                    { side: duel.defender, caption: '目标', attacks: 0, counters: duel.counterSegments },
                ];
                const top=card.h/2, col=card.w/2-8, gap=Math.max(15,Math.min(24,(card.h-50)/4));
                rows.forEach((row, i) => {
                    const x=(i?1:-1)*card.w/4, y=top-47;
                    this.port.label(overlay, 'V12DuelName_' + i,
                        row.caption + ' · ' + (this.port.readModel?.units.find(unit => unit.unitId === row.side.unitId)?.displayName || row.side.unitId), x,y,col,17,12,C.gold);
                    this.port.label(overlay, 'V12DuelPostHp_' + i,'生命 '+row.side.hpBefore+'→'+row.side.hpAfter,x,y-gap,col,16,12,row.side.hpAfter<row.side.hpBefore?C.red:C.text);
                    this.port.label(overlay,'V12DuelShield_'+i,'护盾 '+row.side.shieldBefore+'→'+row.side.shieldAfter,x,y-gap*2,col,15,10,C.text);
                });
                this.port.label(overlay,'V12DuelSegments_0','攻击 '+duel.attackSegments+' · 反击 '+duel.counterSegments+' · 闪避 '+(draft.reactionSummary?.evadeCount??0)+' · 护卫 '+(draft.reactionSummary?.interceptedUnitIds.length??0),0,-top+10,card.w-10,18,10,C.gold);
            }
        } else {
            const y = field.bottom + 150;
            this.port.rect(this.port.hud, 'V11ActionPreview', field.left + 198, y,
                Math.min(365, field.right - field.left - 25), 63,
                new Color(22, 32, 43, 225), draft.valid ? C.gold : C.red);
            this.port.label(this.port.hud, 'V11Prediction', actionName + ' · ' + draft.description,
                field.left + 198, y, Math.min(350, field.right - field.left - 30),
                56, 12, draft.valid ? C.text : C.red);
        }
    }
}

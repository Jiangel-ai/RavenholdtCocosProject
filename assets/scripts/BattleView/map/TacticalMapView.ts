import { UIOpacity, Node, Graphics, Color } from 'cc';
import { BattleArtCache, actorArtGeometry, battleArtPath, unitActorArtId, statusMotif, registeredActorArt } from '../presentation/GothicBattleArt';
import type { BattlePresentationCue } from '../presentation/BattlePresentationDirector';
import {deathVisualAt,drawDeathDust} from '../presentation/CocosBattleCutout';
import type { GridTileV11 } from '../../Battle/Engine/V11/GridPathfinder';
import type { TacticalPlaytestControllerV11 } from '../../Battle/Engine/V11/TacticalPlaytestController';
import { C } from '../common/TacticalUITheme';
import { TacticalUIFactory } from '../common/TacticalUIFactory';
import type { BattleReadModel } from '../../Battle/Session/contracts/BattleSessionTypes';
import { buildTacticalMapOverlay, type TacticalMapOverlayInput } from './TacticalMapOverlay';
import { tacticalGridAt, tacticalGridCenter, type TacticalMapProjection } from './TacticalMapProjection';
import { skillTargetToneV11, skillRangeTilesV11, effectDisplayNameV11, battleStatusChipsV11 } from '../TacticalCombatPresentationV11';
import { hpDifferenceV11 } from '../TacticalAreaPresentationV11';
import { terrainPathRiskV11 } from '../TacticalInspectionPreviewV11';
import type { TacticalPoint } from '../input/TacticalGeometry';

/** Explicit read-only inputs; no writable gameplay data or a back-reference to the giant View. */
export interface TacticalMapRenderState extends TacticalMapOverlayInput {
    inspectedId: string | null;
    selectedInteractionActionId: string | null;
    menuTargetId: string | null;
}
/** Phase-specific behavior belongs to the original interaction controller until P4/P5. */
export interface TacticalMapEventPorts {
    beginMapPan(event: any): boolean;
    moveMapPan(event: any): void;
    endMapPan(): void;
    isMapPanMoved(): boolean;
    wasMapPanCancelled(): boolean;
    tapTile(tile: GridTileV11): void;
    tapUnit(unitId: string): void;
    tapObject(objectId: string): void;
    inspectTerrain(tile: GridTileV11): void;
    inspectStatus(unitId: string, effectId: string | null, group?: 'buff'|'debuff'|'neutral', instanceId?: string): void;
    attachDeployedHero(node: Node, heroId: string): void;
}

/** P3: single tactical map visual renderer, re-used by deployment and battle.
 * Initial extraction keeps existing layout and full-redraw semantics (P7 will key/cache nodes).
 */
export class TacticalMapView {
    private content: Node | null = null;
    private projection: TacticalMapProjection = { cx: 0, cy: 0, cell: 40, width: 1, height: 1 };
    private pan: TacticalPoint = { x: 0, y: 0 };
    private elapsed = 0;
    private heldStatus: { node: Node; deadline: number; tick: () => void } | null = null;
    private rain:Graphics|null=null;
    private readonly forecastPulseNodes: Node[] = [];
    private selectedHalo: Node | null = null;
    private presentationNode: Node | null = null;
    private presentationEventId: string | null = null;
    private lastPresentationCue: BattlePresentationCue | null = null;
    private lastPresentationProgress = 0;
    private fadingStatic:UIOpacity|null=null;
    /** Phase 3 procedural fallback. Purely visual; has no tap handler and never changes a unit. */
    showPresentationCue(cue: BattlePresentationCue, progress: number, motionAvailable: boolean, cutoutDeath=false): void {
        if (cue.kind==='damage'&&cue.presentedWithImpact)return;
        if (!(this.presentationLayer ?? this.content)?.isValid || !cue.tile) return;
        const cell = this.projection.cell;
        if (!this.presentationNode?.isValid || this.presentationEventId !== cue.eventId) {
            this.clearPresentationCue();
            const n = this.ui.node('BattlePresentationCue', (this.presentationLayer ?? this.content)!, cell * 2, cell * 2);
            this.presentationNode = n; this.presentationEventId = cue.eventId;
            if (cue.kind === 'damage') {
                const value = cue.prevented ? '免疫' : (cue.hpLost ? '-' + cue.hpLost : '0') +
                    (cue.shieldAbsorbed ? '  盾-' + cue.shieldAbsorbed : '') + (cue.critical ? ' 暴击' : '');
                this.ui.label(n, 'CommittedDamageText', value, 0, 0, Math.max(110, cell * 1.9), 30, 18,
                    cue.prevented ? C.gold : new Color(255, 158, 145));
            } else if(cue.kind==='projectile'){
                const g=n.addComponent(Graphics);g.strokeColor=new Color(246,218,156,255);g.lineWidth=2;
                g.moveTo(-cell*.24,0);g.lineTo(cell*.24,0);g.moveTo(cell*.12,-cell*.06);g.lineTo(cell*.24,0);g.lineTo(cell*.12,cell*.06);g.stroke();
                this.art?.mount(n,'FlyingArrow','ravenholdt/battle-fx-dev1169/arrow',0,0,cell*.65,cell*.65,()=>{g.clear();});
            } else if(cue.kind==='event'&&cue.visual==='death'){
                n.addComponent(Graphics);
            } else if (cue.kind === 'event') {
                const g = n.addComponent(Graphics);
                const color = cue.tone === 'good' ? new Color(116, 232, 163, 235) : cue.tone === 'bad' ? new Color(241, 110, 100, 235) : C.gold;
                g.strokeColor = color; g.lineWidth = 2;
                g.circle(0, 0, cell * .33); g.stroke();
                if (!motionAvailable || (cue.visual !== 'move' && cue.visual !== 'displaced')) this.ui.label(n, 'CommittedEventText', cue.visual === 'status' && cue.label.includes(' · ') ? cue.label.split(' · ')[0] + ' · ' + effectDisplayNameV11(cue.label.split(' · ')[1]) : cue.label, 0, cell * .52, Math.max(150, cell * 2.5), 25, 12, color);
            } else {
                const g = n.addComponent(Graphics);
                const blood = cue.profile.impactStyle === 'blood_slash';
                const colors: Record<string, Color> = {
                    blood: new Color(216, 85, 69, 235), holy: new Color(244, 223, 151, 235),
                    fire: new Color(241, 133, 67, 235), abyss: new Color(166, 129, 219, 235),
                    bone: new Color(219, 220, 203, 235),
                };
                g.strokeColor = colors[cue.visualElement ?? ''] ?? new Color(241, 198, 113, 210);
                g.lineWidth = blood ? 4 : 2;
                if (cue.kind === 'impact' && (blood || cue.profile.impactStyle === 'slash')) {
                    g.moveTo(-cell * .32, -cell * .25); g.lineTo(cell * .30, cell * .32);
                    g.moveTo(-cell * .20, -cell * .32); g.lineTo(cell * .42, cell * .25); g.stroke();
                 } else if (cue.kind === 'impact' && cue.profile.impactStyle === 'arrow') {
                    g.moveTo(-cell * .34, 0); g.lineTo(cell * .30, 0);
                    g.moveTo(cell * .08, -cell * .16); g.lineTo(cell * .30, 0); g.lineTo(cell * .08, cell * .16); g.stroke();
                } else if (cue.kind === 'impact' && cue.profile.impactStyle === 'flame') {
                    g.moveTo(-cell * .25, -cell * .20); g.lineTo(0, cell * .36); g.lineTo(cell * .25, -cell * .20); g.stroke();
                } else if (cue.kind === 'impact') {
                    g.circle(0, 0, cell * .30);
                    if (cue.profile.impactStyle === 'arcane' || cue.profile.impactStyle === 'ward') g.circle(0, 0, cell * .17);
                    g.stroke();
                } else if (!motionAvailable) {
                    g.circle(0, 0, cell * .42); g.stroke();
                    this.ui.label(n, 'CastFallbackLabel', cue.profile.label, 0, cell * .55,
                        Math.max(100, cell * 1.7), 22, 13, C.gold);
                }
                if(cue.kind==='impact'){
                    const style=cue.profile.impactStyle;
                    const fx=style==='arrow'||style==='generic'?'spark':style;
                    this.art?.mount(n,'ImpactArt','ravenholdt/battle-fx-dev1169/'+fx,0,cell*.26,cell*1.15,cell*1.15,()=>{g.clear();});
                }
            }
            if(cue.feedback){const f=cue.feedback;
                const value=f.prevented?'免疫':(f.hpLost?'-'+f.hpLost:'0')+(f.shieldAbsorbed?'  盾-'+f.shieldAbsorbed:'')+(f.critical?' 暴击':'');
                this.ui.label(n,'CommittedDamageText',value,0,cell*.68,Math.max(110,cell*1.9),30,18,f.prevented?C.gold:new Color(255,158,145));
            }
        }
        if(cue.kind==='event'&&cue.visual==='death'){
            const g=this.presentationNode?.getComponent(Graphics);g?.clear();
            const v=deathVisualAt(progress);
            if(!motionAvailable){
                const row=this.unitTokens.get(cue.unitId),body=row?.body??row?.node;
                if(body?.isValid){this.fadingStatic=body.getComponent(UIOpacity)??body.addComponent(UIOpacity);this.fadingStatic.opacity=Math.round(v.opacity*255);}
            }
            if(!cutoutDeath&&g){
                if(v.flash>0){g.fillColor=new Color(255,255,255,Math.round(200*v.flash));g.circle(0,cell*.35,cell*.45);g.fill();}
                drawDeathDust(g,v.dust,0,cell*.35,cell*1.25);
            }
        }
        this.lastPresentationCue = cue; this.lastPresentationProgress = progress;
        this.positionPresentationCue();
    }
    private positionResolver: ((unitId: string, fallback: GridTileV11) => GridTileV11) | null = null;
    private readonly unitTokens = new Map<string, {node: Node; tile: GridTileV11; body?:Node; info?:Node; artFacing?:1|-1}>();
    syncNativeVisibility(mounted:(id:string)=>boolean,facing?:(id:string)=>1|-1|null):void{
        for(const [id,row] of this.unitTokens)if(row.body?.isValid){
            row.body.active=!mounted(id);
            // Only mirror the image; the name fallback, foot marker and interaction target remain unchanged.
            if(facing){const art=row.body.children.find(n=>n.name==='FullBodyDraft');const sign=facing(id)??1;
                if(art?.isValid&&(row.artFacing??1)!==sign){art.setScale(sign,1);row.artFacing=sign;}}
        }
    }
    get actorDepthHost():Node|null {return this.content?.isValid?this.content:null;}
    get actorDepthPan():TacticalPoint {return {...this.pan};}
    /** Back-to-front feet sort. Native models precede their own body/input token; WorldInfo stays above all actors. */
    sortMixedActorDepth(native:readonly {id:string;node:Node;y:number}[]=[]):void {
        const root=this.content;if(!root?.isValid)return;
        const children=[...root.children];
        const rows=[...this.unitTokens.entries()].filter(([,r])=>r.node.isValid&&r.node.parent===root)
            .map(([id,r])=>({id,node:r.node,y:tacticalGridCenter(this.presentationTile(id,r.tile),this.projection).y+actorArtGeometry(this.projection.cell).footY,part:1}));
        const depthById=new Map(rows.map(r=>[r.id,r.y]));
        const all=[...rows,...native.filter(r=>r.node.isValid&&r.node.parent===root).map(r=>({...r,y:depthById.get(r.id)??r.y,part:0}))];
        if(!all.length)return;
        all.sort((a,b)=>b.y-a.y||a.id.localeCompare(b.id)||a.part-b.part);
        const nodes=new Set(all.map(r=>r.node));
        const first=children.findIndex(n=>nodes.has(n)||n.name==='StoryVisualRain'||n.name==='BattleWorldInfo');
        if(first<0)return;
        const desired=children.filter(n=>!nodes.has(n));
        desired.splice(first,0,...all.map(r=>r.node));
        if(desired.every((n,i)=>children[i]===n))return;
        // Real Cocos provides setSiblingIndex. The headless stub only supports addChild.
        const nativeOrder=(desired[0] as Node & {setSiblingIndex?:(i:number)=>void}).setSiblingIndex;
        if(nativeOrder)desired.forEach((n,i)=>{if(root.children[i]!==n)(n as Node & {setSiblingIndex:(i:number)=>void}).setSiblingIndex(i);});
        else desired.forEach(n=>root.addChild(n));
    }
    setPresentationPositionResolver(resolver: (unitId:string, fallback:GridTileV11)=>GridTileV11): void { this.positionResolver = resolver; }
    presentationTile(unitId: string, fallback: GridTileV11): GridTileV11 { return this.positionResolver?.(unitId,fallback) ?? fallback; }
    refreshPresentationPositions(): void {
        for (const [id, row] of this.unitTokens) if (row.node.isValid) {
            const p = tacticalGridCenter(this.presentationTile(id,row.tile),this.projection);
            row.node.setPosition(p.x,p.y);
            if(row.info?.isValid) row.info.setPosition(p.x,p.y);
        }
        // Mixed ordering is finalized by the coordinator after native positions are updated.
    }
    private positionPresentationCue(): void {
        const n = this.presentationNode, cue = this.lastPresentationCue, progress = this.lastPresentationProgress;
        if (!cue?.tile) return;
        const cell = this.projection.cell, p = tacticalGridCenter(cue.kind === 'event' && cue.from ? this.presentationTile(cue.unitId, cue.tile) : cue.tile, this.projection);
        if (n?.isValid) {
            if(cue.kind==='projectile'){
                const from=tacticalGridCenter(cue.sourceTile,this.projection),dx=p.x-from.x,dy=p.y-from.y;
                const arc=cell*.18*Math.sin(Math.PI*progress);
                n.setPosition(from.x+dx*progress+(this.presentationLayer?this.pan.x:0),from.y+dy*progress+cell*.48+arc+(this.presentationLayer?this.pan.y:0));
                (n as Node & {angle:number}).angle=Math.atan2(dy+cell*.18*Math.PI*Math.cos(Math.PI*progress),dx)*180/Math.PI;
                return;
            }
            n.setPosition(p.x + (this.presentationLayer ? this.pan.x : 0), p.y + (this.presentationLayer ? this.pan.y : 0) + (cue.kind === 'damage' ? cell * (.45 + .36 * progress) : 0));
            if(cue.feedback){const label=n.children.find(c=>c.name==='CommittedDamageText');label?.setPosition(0,cell*(.68+.24*progress));}
            const scale = cue.kind === 'impact' ? .70 + .45 * progress : 1;
            n.setScale(scale, scale);
        }
    }
    clearPresentationCue(): void {
        if(this.fadingStatic?.node?.isValid)this.fadingStatic.opacity=255;this.fadingStatic=null;
        if (this.presentationNode?.isValid) this.presentationNode.destroy();
        this.presentationNode = null; this.presentationEventId = null; this.lastPresentationCue = null; this.lastPresentationProgress = 0;
    }

    constructor(private readonly ui: TacticalUIFactory, private readonly presentationLayer?: Node, private readonly art?: BattleArtCache) {}
    get presentationCell(): number { return this.projection.cell; }
    getStoryPoint(tile:GridTileV11):TacticalPoint {const p=tacticalGridCenter(tile,this.projection);return {x:p.x+this.pan.x,y:p.y+this.pan.y};}
    getStoryPan(tile:GridTileV11):TacticalPoint {const p=tacticalGridCenter(tile,this.projection);return {x:this.projection.cx-p.x,y:this.projection.cy-p.y};}
    get hasContent(): boolean { return !!this.content?.isValid; }
    setProjection(projection: TacticalMapProjection): void { this.projection = projection; this.positionPresentationCue(); }
    setPan(x: number, y: number): void {
        this.pan = { x, y };
        if (this.content?.isValid) this.content.setPosition(x, y);
        this.positionPresentationCue();
    }
    gridAt(point: TacticalPoint): GridTileV11 | null {
        return tacticalGridAt(point, this.projection, this.pan);
    }
    clearReferences(): void {
        if (!this.presentationLayer) this.clearPresentationCue();
        this.content = null;
        this.heldStatus = null;
        this.unitTokens.clear();
        this.rain=null;
        this.forecastPulseNodes.length = 0;
        this.selectedHalo = null;
    }
    tick(dt: number): void {
        this.elapsed += Math.max(0, Math.min(dt, .1));
        const hold = this.heldStatus;
        if (hold && (!hold.node.isValid || this.elapsed >= hold.deadline)) {
            this.heldStatus = null;
            if(hold.node.isValid) hold.tick();
        }
        if(this.rain){const g=this.rain,p=this.projection,w=p.cell*p.width,h=p.cell*p.height;(g as Graphics&{clear():void}).clear();g.strokeColor=new Color(175,215,245,80);g.lineWidth=1.1;for(let i=0;i<Math.min(85,Math.max(18,Math.floor(w*h/6200)));i++){const x=p.cx-w/2+((i*127+this.elapsed*33)%w),y=p.cy+h/2-((i*89+this.elapsed*230)%h);g.moveTo(x,y);g.lineTo(Math.max(p.cx-w/2,x-5),Math.max(p.cy-h/2,y-15));}g.stroke();}
        for (const node of this.forecastPulseNodes) if (node.isValid) {
            const pulse = .82 + .18 * Math.sin(this.elapsed * 5);
            node.setScale(1, Math.max(.45, pulse));
        }
        if (this.selectedHalo?.isValid) {
            const scale = 1 + .035 * Math.sin(this.elapsed * 4);
            this.selectedHalo.setScale(scale, scale);
        }
    }
    /**
     * Cocos UI nodes can consume pointer MOVE before it reaches the global input
     * dispatcher. Handle the source-node stream as the primary pan path and keep
     * the existing global gesture capture only as a release/outside fallback.
     * The controller's pan uses absolute start->current deltas, so an event
     * received on both paths is safe to deliver twice.
     */
    private bindPanTap(node: Node, ports: TacticalMapEventPorts, onTap: () => void, allowHold = false, blockBubble = allowHold): void {
        // A touch rejected by the gesture router (e.g. an ongoing deployment drag)
        // must never become a tile/unit tap on release. A global END may arrive
        // before this node's END, so track the accepted local session separately.
        let accepted = false;
        node.on(Node.EventType.TOUCH_START, (event: any) => {
            if(blockBubble && event) event.propagationStopped=true;
            accepted = !this.ui.isInputBlocked() && ports.beginMapPan(event);
            if(accepted && allowHold) this.heldStatus={node,deadline:this.elapsed+.45,tick:()=>{
                if(!accepted||this.ui.isInputBlocked()||ports.isMapPanMoved()||ports.wasMapPanCancelled())return;
                accepted=false; ports.endMapPan(); onTap();
            }};
        }, this);
        node.on(Node.EventType.TOUCH_MOVE, (event: any) => {
            if(blockBubble && event) event.propagationStopped=true;
            if (accepted && !this.ui.isInputBlocked()) ports.moveMapPan(event);
            if (this.heldStatus?.node===node && (ports.isMapPanMoved()||ports.wasMapPanCancelled())) this.heldStatus=null;
        }, this);
        node.on(Node.EventType.TOUCH_END, (event: any) => {
            if(blockBubble && event) event.propagationStopped=true;
            const wasAccepted = accepted;
            accepted = false;
            if(this.heldStatus?.node===node)this.heldStatus=null;
            if (!wasAccepted || this.ui.isInputBlocked()) return;
            // Some platforms only deliver the final displacement on TOUCH_END.
            ports.moveMapPan(event);
            const dragged = ports.isMapPanMoved();
            const cancelled = ports.wasMapPanCancelled(); // pinch/route cancellation
            ports.endMapPan();
            if (!dragged && !cancelled) onTap();
        }, this);
        node.on(Node.EventType.TOUCH_CANCEL, (event: any) => {
            if(blockBubble && event) event.propagationStopped=true;
            const wasAccepted = accepted;
            accepted = false;
            if(this.heldStatus?.node===node)this.heldStatus=null;
            if (!wasAccepted) return;
            ports.moveMapPan(event);
            ports.endMapPan(); // cancellation never commits a tap
        }, this);
    }

    /** Map overlay corner brackets, not a fully opaque target rectangle. */
    private targetCorners(node: Node, size: number, tone: Color): void {
        const g = node.getComponent(Graphics)!;
        const half = size / 2, segment = Math.max(6, size * .24);
        g.fillColor = tone;
        for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
            g.rect(sx > 0 ? half - segment : -half, sy * half - 2, segment, 4); g.fill();
            g.rect(sx * half - 2, sy > 0 ? half - segment : -half, 4, segment); g.fill();
        }
    }
    render(host: TacticalPlaytestControllerV11, phase: ReturnType<TacticalPlaytestControllerV11['getPhase']>,
        parent: Node, width: number, height: number, state: Readonly<TacticalMapRenderState>,
        ports: TacticalMapEventPorts, tiledGround = false, readModel?: BattleReadModel | null): void {
        this.clearReferences();
        const projection = this.projection;
        const content = this.ui.node('V11MapContent', parent, width, height);
        this.content = content;
        content.setPosition(this.pan.x, this.pan.y);
        const scenario = host.deployment.scenario;
        const { cell } = projection;
        const blocked = new Set(scenario.blocked.map(p => p.x + ',' + p.y));
        const escape=new Set(Object.values(scenario.storyRules?.escapeOnEnd??{}).flatMap(id=>scenario.storyRules?.regions[id]??[]).map(p=>p.x+','+p.y));
        const allowed = new Set(host.deployment.allowedTiles.map(p => p.x + ',' + p.y));
        const { rangeId, reach, attackRange, planned, path, selectedSkill, impactTiles,
            liveTerrains, predictedTerrains, skillArea } = buildTacticalMapOverlay(host, phase, state, readModel);
        for (let y = 0; y < scenario.height; y++) for (let x = 0; x < scenario.width; x++) {
            const { x: px, y: py } = tacticalGridCenter({ x, y }, projection);
            const key = x + ',' + y;
            const overlay = phase === 'deployment' || (phase === 'player' && !!rangeId);
            // TMX paints the ground; transparent Graphics nodes still capture touch.
            const fill = phase === 'deployment' ? (tiledGround ?
                (blocked.has(key) ? new Color(174, 62, 61, 95) :
                    allowed.has(key) ? new Color(38, 188, 166, 98) :
                    new Color(0, 0, 0, 0)) :
                (blocked.has(key) ? C.blocked : allowed.has(key) ? C.teal : C.tile)) :
                blocked.has(key) ? new Color(27, 34, 41, tiledGround ? 45 : (overlay ? 140 : 0)) :
                impactTiles.has(key) ? new Color(214, 104, 64, 135) :
                path.has(key) ? new Color(221, 165, 81, 175) :
                skillArea.has(key) ? new Color(227, 187, 95, 112) :
                reach.has(key) ? new Color(66, 206, 199, 107) :
                attackRange.has(key) ? new Color(188, 76, 70, 76) :
                new Color(24, 58, 70, tiledGround ? 0 : (overlay ? 42 : 0));
            const border = phase === 'deployment' ?
                (tiledGround ? new Color(160, 205, 200, 65) : C.border) :
                overlay && (impactTiles.has(key) || path.has(key) || skillArea.has(key) ||
                    reach.has(key) || attackRange.has(key))
                    ? new Color(170, 240, 225, 160) : undefined;
            const n = this.ui.rect(content, 'V11TacticalTile_' + x + '_' + y,
                px, py, cell - 3, cell - 3, fill, border);
            if(escape.has(key)){const outline=this.ui.node('StoryEscapeOutline',n,cell,cell);const g=outline.addComponent(Graphics);g.strokeColor=new Color(110,240,145,230);g.lineWidth=2;g.rect(-cell/2+4,-cell/2+4,cell-8,cell-8);g.stroke();}
            this.bindPanTap(n, ports, () => ports.tapTile({ x, y }));
            const live = liveTerrains.find(t => t.position.x === x && t.position.y === y);
            const change = predictedTerrains.find(t => t.x === x && t.y === y);
            const shown = change ? change.after ?? change.before : live;
            if (shown) {
                const ghost = !!change;
                const badge = this.ui.rect(content, 'V11TerrainOverlay_' + x + '_' + y,
                    px, py, cell - 10, cell - 10,
                    ghost ? new Color(90, 186, 233, 88) : new Color(72, 161, 202, 125),
                    ghost ? undefined : C.blue);
                if(ghost){const g=badge.getComponent(Graphics)!;const r=Math.max(1,cell/2-6), dash=Math.max(3,r/3);g.strokeColor=C.gold;g.lineWidth=1.5;for(let u=-r;u<r;u+=2*dash){const end=Math.min(r,u+dash);g.moveTo(u,-r);g.lineTo(end,-r);g.moveTo(u,r);g.lineTo(end,r);g.moveTo(-r,u);g.lineTo(-r,end);g.moveTo(r,u);g.lineTo(r,end);}g.stroke();}
                this.ui.label(badge, 'TerrainGlyph', change&&!change.after?'消':shown.terrainId.includes('frost') ? '❄' : '地',
                    0, 0, cell - 12, cell - 12, Math.min(23, cell * .5), C.text);
                if (ghost) this.forecastPulseNodes.push(badge);
                this.bindPanTap(badge, ports, () => {
                    // Terrain overlays sit above tile nodes. They must obey the same
                    // movement/cancellation priority for unit-target actions.
                    const armedUnit = state.selectedHeroId ? readModel?.units.find(unit => unit.unitId === state.selectedHeroId) : null;
                    const armedRow = state.selectedSkillId ? armedUnit?.skills.find(skill => skill.skillId === state.selectedSkillId) : null;
                    const armedDefinition = armedRow ? host.basePack.skills.find(skill => skill.id === armedRow.skillId) : null;
                    const armed = armedDefinition && armedRow ? { ...armedDefinition, targeting: { ...armedDefinition.targeting, maxRange: armedRow.targeting.maxRange } } : null;
                    if (state.selectedHeroId && (armed && armed.targeting.mode !== 'tile' ||
                        state.selectedInteractionActionId || state.menuTargetId ||
                        state.pending?.kind === 'cast' && state.pending.target?.kind === 'unit')) {
                        ports.tapTile({ x, y }); return;
                    }
                    if (state.pending?.valid && state.pending.target?.kind === 'tile' &&
                        state.pending.target.x === x && state.pending.target.y === y) {
                        ports.tapTile({ x, y }); return;
                    }
                    const aimedUnit = state.selectedHeroId ? readModel?.units.find(unit => unit.unitId === state.selectedHeroId) : null;
                    const aimedRow = state.selectedSkillId ? aimedUnit?.skills.find(skill => skill.skillId === state.selectedSkillId) : null;
                    const aimedDefinition = aimedRow ? host.basePack.skills.find(skill => skill.id === aimedRow.skillId) : null;
                    const aimed = aimedDefinition && aimedRow ? { ...aimedDefinition, targeting: { ...aimedDefinition.targeting, maxRange: aimedRow.targeting.maxRange } } : null;
                    const origin = state.tempTile || aimedUnit?.position || null;
                    if (!state.pending && aimed?.targeting.mode === 'tile' && origin &&
                        skillRangeTilesV11(origin, aimed, scenario.width, scenario.height)
                            .some(tile => tile.x === x && tile.y === y)) {
                        ports.tapTile({ x, y }); return;
                    }
                    ports.inspectTerrain({ x, y });
                });
            } else if (change) {
                this.ui.label(content, 'V11TerrainCleared_' + x + '_' + y,
                    '清', px, py, cell - 12, cell - 12, 13, C.gold);
            }
        }
        planned.forEach((tile, i) => {
            const movingUnit = state.selectedHeroId ? readModel?.units.find(unit => unit.unitId === state.selectedHeroId) : null;
            const risk = movingUnit ? terrainPathRiskV11(tile, movingUnit.teamId,
                liveTerrains, host.basePack.terrains || [], host.basePack.effects) : 'none';
            const stepColor = risk === 'damage' ? C.red : risk === 'warning' ? C.orange : C.gold;
            const { x: px, y: py } = tacticalGridCenter(tile, projection);
            this.ui.label(content, 'V11PathStep_' + i, String(i + 1), px + cell * .32,
                py - cell * .30, 17, 17, 10, stepColor);
            if (risk !== 'none') this.ui.rect(content, 'V11HazardPath_' + i,
                px, py, cell - 15, cell - 15,
                risk === 'damage' ? new Color(220, 56, 59, 92) : new Color(230, 152, 49, 90),
                stepColor);
        });
        for (const object of (readModel?.interactables ?? host.getInteractables()).filter(o => !o.attachedUnitId)) {
            const { x: px, y: py } = tacticalGridCenter(object.position, projection);
            const n = this.ui.rect(content, 'V11TacticalObject_' + object.id, px, py,
                cell - 9, cell - 9, object.completed ? C.gray : C.orange, C.gold);
            this.ui.label(n, 'ObjectName', object.name, 0, 0, cell - 11, 25, 11);
            if (phase === 'player' && state.selectedHeroId &&
                readModel?.units.find(unit => unit.unitId === state.selectedHeroId)?.canControl &&
                object.actions.some(action => !action.completed)) {
                this.targetCorners(n, cell - 9, C.gold);
            }
            this.bindPanTap(n, ports, () => ports.tapObject(object.id));
        }
        const units = phase === 'deployment'
            ? [...scenario.units.filter(u => (u.teamId !== host.playerTeamId||scenario.storyRules?.fixedUnitIds.includes(u.instanceId))&&!scenario.storyRules?.dormantUnitIds.includes(u.instanceId)).map(u => ({
                unitId: u.instanceId, teamId: u.teamId, position: u.position, hp: u.hp || 1 })),
                ...host.deployment.list().filter(h => h.position).map(h => ({
                    unitId: h.instanceId, teamId: host.playerTeamId, position: h.position!, hp: 1 }))]
            : (readModel?.units ?? []).filter(unit => {
                if (unit.storyPresence) return false;
                if (unit.hp > 0) return true;
                const scenarioUnit = scenario.units.find(row => row.instanceId === unit.unitId);
                if (scenarioUnit?.remainOnDefeat !== undefined) return scenarioUnit.remainOnDefeat;
                return host.basePack.units.find(row => row.id === unit.templateId)?.remainOnDefeat === true;
            });
        // Separate overlay, sharing map pan/zoom but never participating in body depth sorting.
        const worldInfo=phase==='deployment'?null:this.ui.node('BattleWorldInfo',content,width,height);
        for (const unit of [...units].sort((a,b)=>a.position.y-b.position.y||a.unitId.localeCompare(b.unitId))) {
            const shown = phase !== 'deployment' && unit.unitId === state.selectedHeroId && state.tempTile
                ? state.tempTile : unit.position;
            const { x, y } = tacticalGridCenter(this.presentationTile(unit.unitId, shown), projection);
            const isFriend = unit.teamId === host.playerTeamId;
            const fullBody=!!this.art && phase!=='deployment' && unit.hp>0;
            const geometry=actorArtGeometry(cell);
            const n = this.ui.rect(content, 'V11TacticalUnit_' + unit.unitId, x, y,
                cell - 9, cell - 9, fullBody?new Color(0,0,0,0):unit.hp <= 0 ? C.blocked : isFriend ? C.blue : C.red,
                fullBody?undefined:state.selectedHeroId === unit.unitId || state.inspectedId === unit.unitId ? C.gold : C.border);
            const heroStatus = 'activationStatus' in unit ? unit.activationStatus : host.getStatus(unit.unitId);
            const info=worldInfo && unit.hp>0?this.ui.node('V11UnitWorldInfo_'+unit.unitId,worldInfo,0,0):undefined;
            info?.setPosition(x,y);
            const infoHost=info??n;
            let body:Node|undefined;
            if(fullBody && this.art){
                const foot=this.ui.node('UnitFootAnchor',n,cell,cell);foot.setPosition(0,geometry.footY);
                const g=foot.addComponent(Graphics);g.strokeColor=isFriend?new Color(165,203,190,200):new Color(216,111,100,210);g.lineWidth=1.6;g.circle(0,0,cell*.27);g.stroke();
                body=this.ui.node('UnitStaticBody',n,cell,cell);
                const legacy=this.ui.rect(body,'UnitMissingArtFallback',0,0,cell-9,cell-9,isFriend?C.blue:C.red,C.border);
                this.ui.label(legacy,'Name','displayName' in unit?unit.displayName:host.getName(unit.unitId),0,0,cell-11,19,11);
                const id='templateId' in unit?unitActorArtId(unit.templateId):'enemy';
                this.art.mount(body,'FullBodyDraft',battleArtPath('actor',id),0,geometry.y,geometry.size,geometry.size,()=>{legacy.active=false;},'templateId' in unit&&registeredActorArt(unit.templateId)!==null);
                // Torso/head is clickable without expanding the square tactical tile or triggering the parent twice.
                const hit=this.ui.node('UnitBodyHit',n,cell*.56,geometry.headY-geometry.footY);
                hit.setPosition(0,(geometry.headY+geometry.footY)/2);
                this.bindPanTap(hit,ports,()=>ports.tapUnit(unit.unitId),false,true);
                if(heroStatus==='standby')this.ui.label(infoHost,'Status','待机',0,-cell*.43,cell-8,14,10,C.muted);
            }else{
                this.ui.label(n, 'Name', 'displayName' in unit ? unit.displayName : host.getName(unit.unitId), 0, 8, cell - 11, 19, 11);
                this.ui.label(n, 'Status', phase === 'deployment' ? '布阵' : unit.hp <= 0 ? '战败' :
                    heroStatus === 'standby' ? '待机' : heroStatus === 'acting' ? '行动中' : 'HP ' + unit.hp,
                    0, -12, cell - 11, 19, 10, heroStatus === 'standby' ? C.muted : C.text);
            }
            this.unitTokens.set(unit.unitId,{node:n,tile:shown,body,info});
            if (phase !== 'deployment' && unit.hp > 0 && readModel) {
                const maxHp = Math.max(1, ('maxHp' in unit ? unit.maxHp : 1));
                const ratio = Math.max(0, Math.min(1, unit.hp / maxHp));
                const barW = Math.max(10,cell - 13), barY=fullBody?geometry.headY+3:-cell/2+5;
                this.ui.rect(infoHost, 'V11HpBarBg', 0, barY, barW, 4, C.blocked);
                if (ratio > 0) this.ui.rect(infoHost, 'V11HpBarFill', -(barW * (1 - ratio)) / 2,
                    barY, barW * ratio, 4, isFriend ? C.green : C.red);
                const duel = state.pending?.valid ? state.pending.forecast?.duel : undefined;
                const participant = duel && (duel.attacker.unitId === unit.unitId ? duel.attacker :
                    duel.defender.unitId === unit.unitId ? duel.defender : null);
                const predicted = participant ? { before: participant.hpBefore, after: participant.hpAfter } :
                    state.pending?.valid ? state.pending.forecast?.hp.find(h => h.unitId === unit.unitId) : null;
                const difference = predicted ? hpDifferenceV11(predicted.before, predicted.after, maxHp) : null;
                if (difference && difference.lengthRatio > 0) {
                    const delta = difference.lengthRatio * barW;
                    const pulse = this.ui.rect(infoHost, 'V11ForecastHpDelta_' + unit.unitId,
                        -barW / 2 + difference.startRatio * barW + delta / 2,
                        barY, delta, 6, difference.tone === 'damage' ?
                            new Color(248, 90, 84, 230) : new Color(86, 231, 158, 230));
                    this.forecastPulseNodes.push(pulse);
                    this.ui.label(infoHost, 'V11ForecastHpValue_' + unit.unitId,
                        (difference.tone === 'damage' ? '-' : '+') + difference.amount,
                        0, fullBody?geometry.headY-11:cell * .35, cell - 6, 17, 11, difference.tone === 'damage' ? C.red : C.green);
                }
                const shield = participant ? { before: participant.shieldBefore, after: participant.shieldAfter } :
                    state.pending?.valid ? state.pending.forecast?.shields.find(h => h.unitId === unit.unitId) : null;
                if (shield) this.ui.label(infoHost, 'V11ForecastShield_' + unit.unitId,
                    '盾 ' + shield.before + '→' + shield.after, 0, fullBody?geometry.headY+10:cell * .49,
                    cell - 6, 15, 10, C.blue);
                if(fullBody && !shield && 'shields' in unit){const amount=unit.shields.reduce((sum,item)=>sum+item.amount,0);if(amount>0){const w=barW*Math.min(1,amount/maxHp);this.ui.rect(infoHost,'V11CurrentShield',-barW/2+w/2,barY-4,w,3,C.gold);}}
                const effect = state.pending?.valid ? state.pending.forecast?.effects?.find(e => e.unitId === unit.unitId) : null;
                if (effect) this.ui.label(infoHost, 'V11ForecastEffect_' + unit.unitId,
                    '状态变化', 0, -cell * .36, cell - 6, 14, 10, C.gold);
            }
            if (phase !== 'deployment' && state.pending?.valid && state.pending.forecast?.candidates) {
                const labels = [...new Set(state.pending.forecast.candidates
                    .filter(c => c.unitId === unit.unitId).map(c => c.reactionId === 'assist_counter' ? '连携' :
                        c.reactionId === 'intercept' || c.reactionId === 'guard' ? '支援' : c.label))];
                if (labels.length) {
                    const badge = this.ui.rect(infoHost, 'V11ReactionCandidate_' + unit.unitId,
                        0, cell * .66, Math.max(cell - 3, 75), 22, C.orange, C.gold);
                    this.ui.label(badge, 'V11ReactionCandidateLabel_' + unit.unitId,
                        labels.join(' / '), 0, 0, Math.max(cell - 8, 70), 20, 11, C.text);
                }
            }
            if (state.selectedHeroId === unit.unitId) {
                const halo = this.ui.node('V11SelectedHalo', n, cell, cell);
                const graphics = halo.addComponent(Graphics);
                graphics.strokeColor = C.gold; graphics.lineWidth = 2.5;
                graphics.circle(0, fullBody?geometry.footY:0, fullBody?cell*.32:(cell - 5) / 2); graphics.stroke();
                this.selectedHalo = halo;
            }
            if (state.selectedHeroId && phase === 'player' && unit.hp > 0) {
                const actor = readModel?.units.find(row => row.unitId === state.selectedHeroId);
                const skillId = state.selectedSkillId || actor?.basicAttackSkillId;
                const skillRow = skillId ? actor?.skills.find(row => row.skillId === skillId) : null;
                const skillDefinition = skillRow ? host.basePack.skills.find(row => row.id === skillRow.skillId) : null;
                const skill = skillDefinition && skillRow ? { ...skillDefinition,
                    targeting: { ...skillDefinition.targeting, maxRange: skillRow.targeting.maxRange } } : null;
                const allowedTeam = skill && actor && (skill.targeting.team === 'any' ||
                    (skill.targeting.team === 'enemy' && actor.teamId !== unit.teamId) ||
                    ((skill.targeting.team === 'ally' || skill.targeting.team === 'friendly') && actor.teamId === unit.teamId) ||
                    (skill.targeting.team === 'self' && actor.unitId === unit.unitId));
                if (skill && allowedTeam && skill.area && impactTiles.has(unit.position.x + ',' + unit.position.y)) {
                    this.targetCorners(n, cell - 7, skillTargetToneV11(skill) === 'attack' ? C.red : C.blue);
                } else if (skill && allowedTeam && actor) {
                    const origin = state.tempTile || actor.position;
                    const distance = Math.abs(origin.x - unit.position.x) + Math.abs(origin.y - unit.position.y);
                    const directlyInRange = distance >= skill.targeting.minRange && distance <= skill.targeting.maxRange;
                    const canReachAfterMove = [actor.position, ...actor.reachableTiles.map(row => row.destination)].some(from => {
                        const d = Math.abs(from.x - unit.position.x) + Math.abs(from.y - unit.position.y);
                        return d >= skill.targeting.minRange && d <= skill.targeting.maxRange;
                    });
                    if (directlyInRange || canReachAfterMove) {
                        const tone = skillTargetToneV11(skill);
                        this.targetCorners(n, cell - 7, directlyInRange ?
                            tone === 'attack' ? C.red : C.blue : C.orange);
                        if (!directlyInRange && !state.tempTile) this.ui.label(infoHost, 'V11ApproachHint', '移后可达', 0, cell * .38,
                            cell - 6, 14, 9, C.orange);
                    }
                }
            }
            if (phase !== 'deployment' && unit.hp > 0) {
                const effects = 'effects' in unit ? unit.effects : [];
                const chips=battleStatusChipsV11(effects,host.basePack.effects);
                const chipW=Math.max(20,Math.min(28,cell*.28));
                chips.forEach((chip,i)=>{
                    const category=chip.kind==='effect'?chip.effect.category:chip.category;
                    const tone=category==='buff'?C.green:category==='debuff'?C.red:C.gray;
                    const badge=this.ui.rect(infoHost,'V11UnitStatusBadge_'+unit.unitId+'_'+i,
                        (i-(chips.length-1)/2)*(chipW+2),fullBody?geometry.headY+26:cell*.57,chipW,22,tone,C.gold);
                    const label=chip.kind==='overflow'?'+'+chip.count:effectDisplayNameV11(chip.effect.effectId).slice(0,2)+(chip.effect.stacks>1?'×'+chip.effect.stacks:'');
                    const text=this.ui.label(badge,'V11UnitStatusBadgeText',label,0,0,chipW-2,20,10,C.text);
                    if(this.art&&chip.kind==='effect'){
                        const def=host.basePack.effects.find(row=>row.id===chip.effect.effectId);
                        const motif=statusMotif(def);
                        this.art.mount(badge,'StatusFunctionMotif',battleArtPath('motif',motif),0,0,20,20,()=>{text.active=false;});
                        if(chip.effect.stacks>1)this.ui.label(badge,'StatusStackCount','×'+chip.effect.stacks,chipW/2-5,-6,14,13,8,C.gold);
                    }
                    this.bindPanTap(badge,ports,()=>chip.kind==='effect'?
                        ports.inspectStatus(unit.unitId,chip.effect.effectId,undefined,chip.effect.instanceId):
                        ports.inspectStatus(unit.unitId,null,chip.category),true);
                });
            }
            if (phase === 'deployment' && isFriend && !scenario.storyRules?.fixedUnitIds.includes(unit.unitId)) {
                // Dragging a deployed hero swaps/moves it; dropping on the roster benches it.
                ports.attachDeployedHero(n, unit.unitId);
            } else {
                this.bindPanTap(n, ports, () => ports.tapUnit(unit.unitId));
            }
        }
        if(scenario.storyRules?.weather==='rain'&&phase!=='deployment'){const n=this.ui.node('StoryVisualRain',content,width,height);this.rain=n.addComponent(Graphics);this.tick(0);}
        // Put informational overlays above rain and all static/native actors, including late mounts.
        if(worldInfo){const node=worldInfo as Node & {setSiblingIndex?:(i:number)=>void};
            if(node.setSiblingIndex)node.setSiblingIndex(content.children.length-1);else content.addChild(node);}
    }
}

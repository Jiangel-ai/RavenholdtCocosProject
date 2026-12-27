import {DEV1220_GROUNDING_PREVIEW} from './Dev1220ReviewOptions';
import * as cc from 'cc';
import { JsonAsset, Node, resources, UIOpacity } from 'cc';
import { resolvePresentation } from '../../Presentation/CharacterPresentation';
import type { BattleReadModel, BattleUnitReadModel } from '../../Battle/Session/contracts/BattleSessionTypes';
import type { BattleSpineSkeleton } from './BattleSpineMotionAdapter';
import type { MotionSemantic } from './SkillPresentationRegistry';
import { heroArtId, enemyCutoutId, registeredActorArt } from './GothicBattleArt';
import { CocosBattleCutout, cutoutPath, loadCutout, deathVisualAt } from './CocosBattleCutout';

/** Phase 3 native mount boundary. The SDK is optional in headless or non-Spine builds. */
interface SpineAsset { addRef?(): unknown; decRef?(): unknown; textures?: readonly unknown[] }
interface NativeSkeleton extends BattleSpineSkeleton { skeletonData: SpineAsset }
export interface NativeSpineApi {
    readonly SkeletonData: new (...args: any[]) => SpineAsset;
    readonly Skeleton: new (...args: any[]) => NativeSkeleton;
}
export interface BattleSpineMountLoader {
    registry(callback: (data: unknown) => void): void;
    model(path: string, callback: (asset: SpineAsset | null) => void): void;
}
export function cocosBattleSpineApi(): NativeSpineApi | null {
    const sp = (cc as unknown as { sp?: NativeSpineApi }).sp;
    return sp?.Skeleton && sp?.SkeletonData ? sp : null;
}
function nativeLoader(api: NativeSpineApi | null): BattleSpineMountLoader {
    return {
        registry: callback => resources.load('story/character_presentations', JsonAsset, (error, asset) => callback(error || !asset ? null : asset.json)),
        model: (path, callback) => {
            if(!api){callback(null);return;}
            // Native assets are identified by resources-relative import path, without the file extension.
            const load = resources as unknown as { load(path: string, ctor: NativeSpineApi['SkeletonData'],
                cb: (error: Error | null, asset: SpineAsset | null) => void): void };
            load.load(path.replace(/\.(json|skel)$/i, ''), api.SkeletonData, (error, asset) => callback(error ? null : asset));
        },
    };
}
interface ActorRow {
    readonly unitId: string; readonly model: string;
    point: { x: number; y: number }; scale: number; facing:1|-1;
    deathGroundingApproved?:boolean;
    /** Stable presentation identity; clone suffixes do not change it. */
    identity:string; registered:boolean; cutoutEnabled:boolean;
    node?: Node; unregister?: () => void; releaseNative?:()=>void;
    state: 'loading-native'|'native'|'loading-cutout'|'cutout'|'static'; reason?:string;
    elapsed:number; motions:Readonly<Partial<Record<MotionSemantic|'idle',string>>>; cutout?:CocosBattleCutout;
}
export type RegisterSpineMotion = (unitId: string, skeleton: BattleSpineSkeleton,
    motions: Readonly<Partial<Record<MotionSemantic | 'idle', string>>>, release: () => void) => () => void;

/** Native actor hosts persist across HUD/map redraws. Missing/invalid assets retain existing static map tokens. */
export class CocosBattleSpineActors {
    private alive = true;
    private registeredCutoutEnabled = true;
    private registryData: unknown = null;
    private depthHost: Node | null = null;
    private depthPan = {x:0,y:0};
    private depthChanged: (()=>void) | null = null;
    private readonly rows = new Map<string, ActorRow>();
    private readonly api: NativeSpineApi | null;
    private readonly loader: BattleSpineMountLoader | null;
    constructor(private readonly root: Node, private readonly register: RegisterSpineMotion,
        api: NativeSpineApi | null = cocosBattleSpineApi(), loader?: BattleSpineMountLoader) {
        this.api = api; this.loader = loader ?? nativeLoader(api);
        try { this.loader?.registry(data => { if (this.alive) {this.registryData = data;if(!data)console.warn('[Ravenholdt battle animation] registry unavailable; static fallback');} }); } catch { /* static fallback */ }
    }
    /** Before a map redraw, park live nodes in the persistent root; never destroy their skeletons. */
    setDepthHost(host:Node|null, pan={x:0,y:0}, changed?:()=>void):void {
        const changedHost=this.depthHost!==host||this.depthPan.x!==pan.x||this.depthPan.y!==pan.y;
        this.depthHost=host; this.depthPan=pan; this.depthChanged=changed??null;
        if(changedHost)for(const row of this.rows.values()) this.place(row);
    }
    depthRows():readonly {id:string;node:Node;y:number}[] {
        return [...this.rows.values()].filter(row=>row.node?.isValid&&row.node.parent===this.depthHost)
            .map(row=>({id:row.unitId,node:row.node!,y:row.point.y-this.depthPan.y}));
    }
    hasMounted(unitId:string):boolean{
        const row=this.rows.get(unitId);
        return !!row && (row.state==='native'||row.state==='cutout') && !!row.node?.isValid && row.node.active;
    }
    get mountedCount(): number { return [...this.rows.keys()].filter(id=>this.hasMounted(id)).length; }
    /** View-only opt-out for registered new characters. Call sync at a settled presentation boundary. */
    setRegisteredCutoutEnabled(enabled:boolean):void { this.registeredCutoutEnabled=enabled; }
    registeredFacing(unitId:string):1|-1|null {const row=this.rows.get(unitId);return row?.registered?row.facing:null;}
    sync(model: BattleReadModel, locate: (unit: BattleUnitReadModel) => { x: number; y: number }, cell: number, retainTerminal: ReadonlySet<string> = new Set()): void {
        if (!this.alive || !this.root.isValid || !this.loader) return;
        const eligible = model.phase === 'deployment' ? [] : model.units.filter(u => ((u.hp > 0 && !u.storyPresence) || (retainTerminal.has(u.unitId) && this.hasMounted(u.unitId))) && (heroArtId(u.templateId) !== null || enemyCutoutId(u.templateId) !== null || registeredActorArt(u.templateId) !== null));
        const ids = new Set(eligible.map(u => u.unitId));
        for (const [id, row] of this.rows) if (!ids.has(id)) { this.rows.delete(id); this.release(row); }
        for (const unit of eligible) {
            const point = locate(unit), scale = Math.max(.05, cell / 128);
            let row = this.rows.get(unit.unitId);
            const characterId=heroArtId(unit.templateId),enemy=enemyCutoutId(unit.templateId),added=registeredActorArt(unit.templateId);
            const identity=added?JSON.stringify([added.templateId,added.actorId,added.initialFacing,added.deathGroundingApproved===true]):JSON.stringify([characterId,enemy]);
            const cutoutEnabled=!added||this.registeredCutoutEnabled;
            // Never keep an old rig or stale approval on a reused unit ID. Keep facing only for the same identity.
            let priorFacing:1|-1|undefined;
            if(row&&(row.identity!==identity||row.cutoutEnabled!==cutoutEnabled)){
                if(row.identity===identity)priorFacing=row.facing;
                this.rows.delete(unit.unitId);this.release(row);row=undefined;
            }
            if (!row) {
                let model:string, motions:ActorRow['motions'];
                if(enemy||added){
                    model=added?'ravenholdt/battle-cutout-characters/'+added.actorId+'/rig.json':'ravenholdt/battle-cutout-dev1169/'+enemy+'/rig.json';
                    motions=Object.fromEntries(['idle','move','attack','attack_heavy','cast','hit','hit_heavy','displaced','guard','reaction','heal','status','death','spawn','withdraw','interact'].map(n=>[n,n]));
                }else{
                    if(!characterId||!this.registryData)continue;
                    const resolved=resolvePresentation(this.registryData,{characterId,slot:'battle',fallback:'ravenholdt/portraits/'+characterId});
                    if(!resolved||resolved.profile.kind!=='spine')continue;
                    model=resolved.profile.model;motions={...resolved.profile.motions,idle:resolved.profile.motions?.idle??resolved.profile.defaultMotion??'idle'};
                }
                row={unitId:unit.unitId,model,point,scale,facing:priorFacing??(added?(unit.teamId==='red'?-1:1):enemy&&enemy!=='driver'?-1:1),motions,state:'loading-native',elapsed:0,deathGroundingApproved:added?.deathGroundingApproved===true,identity,registered:!!added,cutoutEnabled};
                this.rows.set(unit.unitId, row);
                const current = row;
                if(added&&!cutoutEnabled){current.state='static';current.reason='registered cutout disabled';this.report(current);}
                else if(added)this.fallback(current,'registered character cutout');
                else if(enemy)this.fallback(current,'authored enemy cutout');
                else if(!this.api)this.fallback(current,'Spine SDK unavailable');
                else try { this.loader.model(current.model, asset => this.mount(current, asset, motions)); } catch(e) { this.fallback(current,String(e)); }
            }
            row.point = point; row.scale = scale; this.place(row);
        }
    }
    /** All shipped paintings face right; vertical moves retain the last horizontal facing. */
    face(unitId:string,dx:number):void{const row=this.rows.get(unitId);if(!row||!Number.isFinite(dx)||dx===0)return;row.facing=dx>0?1:-1;this.place(row);}
    private place(row: ActorRow): void {
        if (row.node?.isValid) {
            const host=this.depthHost?.isValid?this.depthHost:this.root;
            if(row.node.parent!==host){
                const n=row.node as Node & {setParent?:(parent:Node,keepWorldTransform?:boolean)=>void};
                if(n.setParent)n.setParent(host,false);else host.addChild(n);
            }
            const pan=host===this.depthHost?this.depthPan:{x:0,y:0};
            row.node.setPosition(row.point.x-pan.x,row.point.y-pan.y); row.node.setScale(row.scale*row.facing,row.scale);
        }
    }
    private mount(row: ActorRow, asset: SpineAsset | null, motions: Readonly<Partial<Record<MotionSemantic | 'idle', string>>>): void {
        if (!this.current(row) || row.state!=='loading-native' || row.node) return;
        if(!asset||!this.api){this.fallback(row,'native SkeletonData load failed');return;}
        // A Spine import whose atlas page texture is missing still mounts and animates,
        // but sp.Skeleton skips every draw call without a texture. Fall back to the cutout
        // rather than hiding the static token behind hasMounted().
        if(Array.isArray(asset.textures)&&asset.textures.length===0){this.fallback(row,'native SkeletonData has no textures');return;}
        let node: Node | null = null, retained = false, released = false;
        const release = (): void => {
            if (released) return; released = true;
            if (node?.isValid) { node.active=false; node.destroy(); }
            if (retained) { retained = false; try { asset.decRef?.(); } catch {} }
            row.node = undefined; row.releaseNative=undefined;
        };
        try {
            if (asset.addRef && asset.decRef) { asset.addRef(); retained = true; }
            node = new Node('BattleSpineActor_' + row.unitId); node.layer = this.root.layer; this.root.addChild(node);
            // Cocos native component constructor is optional at the engine boundary.
            const add = node as unknown as { addComponent(ctor: NativeSpineApi['Skeleton']): NativeSkeleton };
            const skeleton = add.addComponent(this.api.Skeleton);
            skeleton.skeletonData = asset;
            const idle = motions.idle;
            if (!idle || !skeleton.findAnimation(idle)) throw Error('BATTLE_SPINE_IDLE_MISSING');
            if(cutoutPath(row.model)&&Object.values(motions).some(n=>!n||!skeleton.findAnimation(n)))throw Error('BATTLE_SPINE_MOTION_MISSING');
            skeleton.setAnimation(0, idle, true);
            row.node = node; row.releaseNative=release; this.place(row);
            row.unregister = this.register(row.unitId, skeleton, motions, release);
            row.state='native';this.report(row);
        } catch(e) { release();this.fallback(row,String(e)); }
        // A view callback failure must not invalidate a successfully registered actor.
        if(row.node?.isValid)try{this.depthChanged?.();}catch{/* next view sync retries depth */}
    }
    private current(row:ActorRow):boolean{return this.alive&&this.root.isValid&&this.rows.get(row.unitId)===row;}
    diagnostics(){return [...this.rows.values()].map(r=>({unitId:r.unitId,model:r.model,mode:r.state,reason:r.reason??null}));}
    private report(row:ActorRow):void{console.info('[Ravenholdt battle animation]',row.unitId,row.state,row.reason??'');}
    /** Returns true for cutouts, whose own renderer draws flash and dust. Native
     * Spine uses its actual pose plus opacity; the map effect supplies flash/dust. */
    applyDeathProgress(unitId:string,progress:number):boolean {
        const row=this.rows.get(unitId);
        if(!row?.node?.isValid)return false;
        if(row.state==='cutout')return true;
        if(row.state==='native'){
            const o=row.node.getComponent(UIOpacity)??row.node.addComponent(UIOpacity);
            o.opacity=Math.round(deathVisualAt(progress).opacity*255);
        }
        return false;
    }
    tick(dt:number):void{
        for(const row of this.rows.values()){
            if(row.state==='loading-native'){row.elapsed+=Math.max(0,Math.min(.25,dt));if(row.elapsed>=2)this.fallback(row,'native load timed out');}
            else if(row.state==='loading-cutout'){row.elapsed+=Math.max(0,Math.min(.25,dt));if(row.elapsed>=10){row.state='static';row.reason='cutout load timed out';this.report(row);}}
            else row.cutout?.tick(dt);
        }
    }
    private fallback(row:ActorRow,reason:string):void{
        if(!this.current(row)||row.state!=='loading-native')return;
        row.reason=reason;const path=cutoutPath(row.model);
        if(!path){row.state='static';this.report(row);return;}
        row.state='loading-cutout';row.elapsed=0;
        const current=()=>this.current(row)&&row.state==='loading-cutout';
        loadCutout(path,Object.values(row.motions).filter((v):v is string=>!!v),current,(rig,frames,error)=>{
            if(!current())return;
            if(!rig){row.state='static';row.reason=reason+'; '+error;this.report(row);return;}
            let node:Node|null=null,actor:CocosBattleCutout|null=null,released=false;
            const retained:typeof frames=[];
            const release=()=>{if(released)return;released=true;actor?.dispose();if(node?.isValid){node.active=false;node.destroy();}for(const f of retained)try{f.decRef?.();}catch{}row.node=undefined;row.cutout=undefined;row.releaseNative=undefined;};
            try{
                for(const f of frames)if(f.addRef&&f.decRef){f.addRef();retained.push(f);}
                node=new Node('BattleCutoutActor_'+row.unitId);node.layer=this.root.layer;this.root.addChild(node);
                actor=new CocosBattleCutout(node,rig,frames,row.deathGroundingApproved===true || (row.registered && DEV1220_GROUNDING_PREVIEW));actor.setAnimation(0,row.motions.idle??'idle',true);
                row.node=node;row.cutout=actor;row.releaseNative=release;this.place(row);
                row.unregister=this.register(row.unitId,actor,row.motions,release);row.state='cutout';this.report(row);
            }catch(e){release();row.state='static';row.reason=reason+'; '+String(e);this.report(row);}
            if(row.node?.isValid)try{this.depthChanged?.();}catch{}
        });
    }
    private release(row: ActorRow): void {
        try { row.unregister?.(); } catch {} row.unregister = undefined;
        row.releaseNative?.();
        if (row.node?.isValid) { row.node.active=false; row.node.destroy(); } row.node = undefined;
    }
    dispose(): void {
        if (!this.alive) return; this.alive = false;
        for (const row of this.rows.values()) this.release(row);
        this.rows.clear(); this.registryData = null; this.depthHost=null; this.depthChanged=null;
    }
}

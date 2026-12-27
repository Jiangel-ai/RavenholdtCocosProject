import {readPhysicalViewportRH} from '../Layout/CocosScreenLayoutRH';
import {calculateFixedHeightLayoutRH} from '../Layout/ScreenLayoutServiceRH';
import {bindSafeAreaHostsRH,applyManualSafeAreaRH,ensureNativeSafeAreaRH,layoutSafeAreaHostsRH,SafeAreaHostsRH} from '../Layout/SafeAreaRootRH';
import {Button,Color,Label,Node,resources,Sprite,SpriteFrame,UITransform,view} from 'cc';
import * as cocosRuntime from 'cc';
import {planHeroCollectionLayoutRH,planEquipmentGridRH,planCollectionDialogRH,CollectionDialogKindRH,RHCollectionLayout,RHScreenInsets} from './HeroCollectionLayoutRH';
import {button,label,panel,sprite,uiNode,ST_BG,ST_DIM,ST_GOLD,ST_INK,swallow} from '../Story/StoryViewUtils';
import {requiredHeroExpRH,requiredHeroStarFragmentsRH,HERO_STAR_FRAGMENT_NAME_RH,BIG_EXP_ITEM_NAME,BIG_EXP_ITEM_VALUE} from './HeroDevelopmentAccountRH';
import type {HeroStarUpgradeResultRH} from './HeroDevelopmentAccountRH';
import type {GlobalHeroRH} from './GlobalHeroStateRH';
import {equipmentTemplateRH,equipmentStatsRH,equipmentAllowsHeroRH,equipmentEnhancementCapRH,equipmentQualityRH,equipmentNextEnhancementPreviewRH,EQUIPMENT_QUALITY_LABEL_RH,EQUIPMENT_CATALOG_API_VERSION_RH} from './EquipmentCatalogRH';
import type {OwnedEquipmentRH,EquipmentSlotRH} from './EquipmentCatalogRH';
import type {HeroBuildRH,HeroGrowthPackRH,FourStatsRH} from '../Battle/Engine/V11/HeroGrowthResolver';
import {resolveHeroBuildRH} from '../Battle/Engine/V11/HeroGrowthResolver';
import type {BattleContentPackV11} from '../Battle/Engine/V11/Contracts';

export interface HeroRosterDisplayRH {
    instanceId:string;heroId:string;level:number;star:number;experience:number;
    status:'healthy'|'light'|'retired';expeditionId:string|null;fatigueUntilMs:number;
    skillCount:number;skillSlots?:2|3;build?:HeroBuildRH;equippedSkillIds?:readonly string[];
    allowedSkillIds?:readonly string[];unlockedSkillIds?:readonly string[];
}
export function projectGlobalHeroRosterRH(heroes:readonly GlobalHeroRH[]):HeroRosterDisplayRH[] {
    return heroes.map(h=>({instanceId:h.instanceId,heroId:h.build.heroId,level:h.build.level,
        star:h.build.star,experience:h.experience,status:h.expedition.injury,
        expeditionId:h.expedition.expeditionId,fatigueUntilMs:h.expedition.fatigueUntilMs,
        skillCount:h.equippedSkillIds.length,skillSlots:h.skillSlots,build:h.build,
        equippedSkillIds:[...h.equippedSkillIds],allowedSkillIds:[...(h.allowedSkillIds||h.unlockedSkillIds)],
        unlockedSkillIds:[...h.unlockedSkillIds]}));
}
export interface ServerHeroRosterRH {
    instanceId:string;templateId:string;level:number;star:number;experience:number;
    equippedSkillIds:string[];skillSlots?:2|3;expedition:{injury:'healthy'|'light'|'retired';
        expeditionId:string|null;fatigueUntilMs:number};
}
export function projectServerHeroRosterRH(heroes:readonly ServerHeroRosterRH[]):HeroRosterDisplayRH[] {
    return heroes.map(h=>({instanceId:h.instanceId,heroId:h.templateId.replace(/^rh\./,''),
        level:h.level,star:h.star,experience:h.experience,status:h.expedition.injury,
        expeditionId:h.expedition.expeditionId,fatigueUntilMs:h.expedition.fatigueUntilMs,
        skillCount:h.equippedSkillIds.length,skillSlots:h.skillSlots,equippedSkillIds:[...h.equippedSkillIds]}));
}
const details:Record<string,{name:string;english:string;profession:string;element:string;elementSymbol:string;kind:string;range:string;move:number;portrait:string}>={
 lorn:{name:'洛恩·荒原之盾',english:'LORN',profession:'战士',element:'鲜血',elementSymbol:'◆',kind:'物理',range:'1',move:3,portrait:'lorn'},
 kai:{name:'凯伊·暮鸦斥候',english:'KAI',profession:'游侠',element:'烈焰',elementSymbol:'✦',kind:'物理',range:'2—3',move:3,portrait:'kai'},
 veil:{name:'薇尔·灰烬学者',english:'VEIL',profession:'法师',element:'烈焰',elementSymbol:'✦',kind:'魔法',range:'1—2',move:3,portrait:'veil'},
 elia:{name:'艾莉亚·行旅圣烛',english:'ELIA',profession:'祭司',element:'圣光',elementSymbol:'✧',kind:'魔法',range:'1—2',move:3,portrait:'elia'},
};
const skillNames:Record<string,string>={
 'rh.lorn.guard':'护卫','rh.lorn.bash':'猛击','rh.lorn.road_sunder':'断路重斩',
 'rh.lorn.guard_oath':'守路誓言','rh.kai.shot':'射击','rh.kai.barrage':'连珠射击',
 'rh.kai.block_arrow':'截路箭','rh.kai.raven_pierce':'暮鸦穿心',
 'rh.veil.energy_blast':'能量冲击','rh.veil.rust_weapon':'锈武',
 'rh.veil.ember_fan':'余烬扇流','rh.veil.ash_melt':'灰烬熔解',
 'rh.elia.heal':'治疗','rh.elia.dispel':'驱散',
 'rh.elia.travel_prayer':'行旅祝祷','rh.elia.candle_reflection':'圣烛照影',
};
const CONTENT_BINDINGS_RH={
    hero:['HeroPortraitStage', 'HeroPortraitArt', 'HeroPortraitNameBar', 'HeroFullName', 'HeroRarity', 'HeroStars', 'HeroStarFragments', 'HeroStarUpgrade', 'HeroEnglish', 'HeroElement', 'HeroLevelHeader', 'HeroExperience', 'ExperienceAdd', 'HeroXPTrack', 'HeroXPFill', 'HeroStatDivider', 'HeroProfessionalLine', 'HeroStatLabelBack', 'HeroStatSection', 'HeroGrowthPreview', 'StatName_0', 'StatVal_0', 'StatName_1', 'StatVal_1', 'StatName_2', 'StatVal_2', 'StatName_3', 'StatVal_3', 'HeroEquipmentHeader', 'EquipmentTitle', 'HeroEquipSlot_0', 'HeroEquipSlotCaption_0', 'HeroEquipChange_0', 'HeroEquipSlot_1', 'HeroEquipSlotCaption_1', 'HeroEquipChange_1', 'HeroEquipSlot_2', 'HeroEquipSlotCaption_2', 'HeroEquipChange_2', 'HeroEquipSlot_3', 'HeroEquipSlotCaption_3', 'HeroEquipChange_3', 'HeroSkillsHeader', 'HeroSkillsTitle', 'HeroExpeditionStatus', 'HeroEnterTrainingBattle'],
    equipmentDetail:['EquipmentDetailName', 'EquipmentDetailInstance', 'EquipmentDetailLevel', 'EquipmentDetailStats', 'EquipmentDetailDesc', 'EquipmentWornBy', 'BagEquipToHero', 'BagUnequip', 'EquipmentTestEnhance', 'EquipmentEnhancePreview', 'EquipmentEnhanceDisclaimer'],
    equipmentPicker:['EquipmentPickerTitle', 'EquipmentTargetPrevious', 'EquipmentTargetName', 'EquipmentTargetNext', 'EquipmentNoCandidates', 'EquipmentChoice_0', 'EquipmentChoice_1', 'EquipmentChoice_2', 'EquipmentChoice_3', 'EquipmentChoice_4', 'EquipmentPickerPrev', 'EquipmentPickerNext', 'EquipmentPickerRemove', 'EquipmentPickerClose'],
    skillPicker:['SkillPickerTitle', 'SkillPick_0', 'SkillPick_1', 'SkillPick_2', 'SkillPick_3', 'SkillPick_4', 'SkillPick_5', 'SkillPickerUnequip', 'SkillPickerClose'],
    progress:['ProgressTitle', 'ProgressLevel', 'ProgressStars', 'ProgressStatsHeader', 'ProgressStatName_0', 'ProgressStatValue_0', 'ProgressStatName_1', 'ProgressStatValue_1', 'ProgressStatName_2', 'ProgressStatValue_2', 'ProgressStatName_3', 'ProgressStatValue_3', 'ProgressFootnote', 'ProgressConfirm', 'ProgressClose'],
    potion:['PotionModalTitle', 'PotionTargetHero', 'PotionTargetPrevious', 'PotionTargetNext', 'PotionEffectAmount', 'PotionDecrement', 'PotionChosenCount', 'PotionIncrement', 'PotionMax', 'PotionConfirm', 'PotionCancel'],
} as const;
const bronze=new Color(39,34,37,248), parchment=new Color(218,199,163,252),
 parchmentDark=new Color(70,54,42,255), violet=new Color(197,131,242,255),
 green=new Color(149,217,172,255),red=new Color(236,150,124,255),
 line=new Color(94,75,58,235),selected=new Color(86,63,46,252);
type ReparentableNodeRH=Node & {getPosition:()=>{x:number;y:number;z:number};removeFromParent:()=>void};
const positionOfRH=(node:Node)=>(node as ReparentableNodeRH).getPosition();
const detachRH=(node:Node)=>(node as ReparentableNodeRH).removeFromParent();
const statusLabel=(h:HeroRosterDisplayRH)=>h.status==='light'?'轻伤':h.status==='retired'?'远征退场':
 h.fatigueUntilMs>Date.now()?'疲惫':'可出战';
interface HeroProgressViewRH {
    kind:'level-preview'|'level-result'|'star-preview'|'star-result';
    instanceId:string;heroId:string;oldLevel:number;newLevel:number;
    oldStar:number;newStar:number;oldStats:FourStatsRH|null;newStats:FourStatsRH|null;
    cost?:number;available?:number;
}
export interface HeroCollectionViewOptionsRH {
    initialTab?:'heroes'|'bag';
    safeInsets?:Partial<RHScreenInsets>;
    growth?:HeroGrowthPackRH;
    battlePack?:BattleContentPackV11;
    /** Offline only. Caller must persist hero+item in the same transaction. */
    usePotion?:(instanceId:string,amount:number)=>{remaining:number;newLevel:number;newExp:number};
    potionQuantity?:()=>number;
    starFragmentQuantity?:()=>number;
    /** Offline development only. Server-side auth and inventory deduction required online. */
    upgradeHeroStar?:(instanceId:string)=>HeroStarUpgradeResultRH;
    readonlyOnline?:boolean;
    /** Offline test-only: a battle lease survives app restarts until settled or
     * explicitly forfeited. This is not a server/expedition recovery action. */
    pendingUnfinishedDemoBattle?:()=>{battleId:string;scenarioId:string}|null;
    abandonUnfinishedDemoBattle?:()=>void;
    /** Explicit offline test entry; online accounts cannot invoke this action. */
    onTrainingBattle?:()=>void;
    equipmentItems?:()=>readonly OwnedEquipmentRH[];
    equipEquipment?:(itemId:string,heroId:string)=>void;
    unequipEquipment?:(itemId:string)=>void;
    enhanceEquipmentForTest?:(itemId:string)=>void;
    setHeroSkills?:(heroId:string,skillIds:readonly string[])=>void;
}
/** Hero and inventory Controller. Fixed content lives in editor-owned prefabs;
 * the legacy node builders are fallback-only for missing/incompatible assets.
 * All gameplay operations remain delegated to the supplied business callbacks. */
export class HeroRosterViewRH {
    private readonly root:Node;
    private layout:RHCollectionLayout;
    private viewportSignature='';
    private chromePrefab:object|null=null;
    private screenHostPrefab:object|null=null;
    private panelFramePrefab:object|null=null;
    private contentPrefabs:Record<keyof typeof CONTENT_BINDINGS_RH,object|null>={hero:null,equipmentDetail:null,equipmentPicker:null,skillPicker:null,potion:null,progress:null};
    private activeContent:Node|null=null;
    private nativeSafeInsets:RHScreenInsets|null=null;
    private nativeViewportKey='';
    private lastNativeSafeSignature='';
    /** Nodes are rendered in legacy screen coordinates first, then moved to
     * prefab-owned hosts without changing their visible positions. */
    private popupNodes:Node[]=[];
    private toastNodes:Node[]=[];
    private hosts:SafeAreaHostsRH|null=null;
    /** Editor-authored repeatable templates; old UI remains a safe fallback. */
    private cardPrefabs:Record<'hero'|'equipment'|'skill',object|null>={hero:null,equipment:null,skill:null};
    private heroBodyNodes:Node[]=[];
    private bagCategoryNodes:Node[]=[];
    private bagGridNodes:Node[]=[];
    private bagDetailNodes:Node[]=[];
    private page=0;
    private tab:'heroes'|'bag';
    private bagCategory:'consumables'|'equipment'='consumables';
    private selectedConsumable:'potion'|'fragment'='potion';
    private selectedEquipmentId:string|null=null;
    private equipmentSlotPicker:EquipmentSlotRH|null=null;
    private equipmentPickerPage=0;
    private equipmentBagPage=0;
    private skillSlotPicker:number|null=null;
    private equipTargetId:string|null=null;
    private heroes:HeroRosterDisplayRH[]=[];
    private chosenId:string|null=null;
    private itemUseCount=1;
    private popup=false;
    private progressModal:HeroProgressViewRH|null=null;
    private error:string|null=null;
    private message='';
    private confirmAbandonDemoBattle=false;
    private options:HeroCollectionViewOptionsRH;
    constructor(parent:Node,private readonly onClose:()=>void,options:HeroCollectionViewOptionsRH={}){
        this.options={...options};this.tab=options.initialTab||'heroes';
        this.layout=this.readLayout();
        this.root=panel(parent,'GlobalHeroCollectionScreen',0,0,3000,720,ST_BG);
        this.root.on('touch-start',swallow);
        this.root.on('touch-end',swallow);
        this.render();
        // Static chrome is an editor-owned prefab; headless/legacy runs use the
        // same geometry fallback without claiming to have rendered the prefab.
        const runtime=cocosRuntime as unknown as {Prefab?:new()=>object;instantiate?:(asset:object)=>Node};
        if(runtime.Prefab&&runtime.instantiate){
            resources.load('ravenholdt/ui/HeroCollectionChromeRH',runtime.Prefab,(err,asset)=>{
                if(!err&&asset&&this.root.isValid){this.chromePrefab=asset;this.render();}
            });
            resources.load('ravenholdt/layout/ScreenUIRootRH',runtime.Prefab,(err,asset)=>{
                if(!err&&asset&&this.root.isValid){this.screenHostPrefab=asset;this.render();}
            });
            resources.load('ravenholdt/ui/CollectionPanelFrameRH',runtime.Prefab,(err,asset)=>{
                if(!err&&asset&&this.root.isValid){this.panelFramePrefab=asset;this.render();}
            });
            const contentTemplates:[keyof typeof CONTENT_BINDINGS_RH,string][]=[
                ['hero','HeroDetailContentRH'],['equipmentDetail','EquipmentDetailContentRH'],
                ['equipmentPicker','EquipmentPickerContentRH'],['skillPicker','SkillPickerContentRH'],
                ['potion','PotionModalContentRH'],['progress','HeroProgressContentRH']];
            for(const [key,name] of contentTemplates){
                resources.load('ravenholdt/ui/'+name,runtime.Prefab,(err,asset)=>{
                    if(!err&&asset&&this.root.isValid){this.contentPrefabs[key]=asset;this.render();}
                });
            }
            const templates:[keyof typeof this.cardPrefabs,string][]=[
                ['hero','HeroRosterCardRH'],['equipment','EquipmentTileRH'],['skill','SkillSlotRH']];
            for(const [key,name] of templates){
                resources.load('ravenholdt/ui/'+name,runtime.Prefab,(err,asset)=>{
                    if(!err&&asset&&this.root.isValid){this.cardPrefabs[key]=asset;this.render();}
                });
            }
        }
    }
    setHeroContent(growth:HeroGrowthPackRH,pack:BattleContentPackV11):void{
        this.options={...this.options,growth,battlePack:pack};this.render();
    }
    setHeroes(heroes:readonly HeroRosterDisplayRH[]):void{
        this.heroes=heroes.map(h=>({...h,equippedSkillIds:h.equippedSkillIds?[...h.equippedSkillIds]:[],
            allowedSkillIds:[...(h.allowedSkillIds||h.unlockedSkillIds||[])],
            unlockedSkillIds:[...(h.unlockedSkillIds||h.allowedSkillIds||[])]}));
        if(!this.heroes.some(h=>h.instanceId===this.chosenId))this.chosenId=this.heroes[0]?.instanceId||null;
        this.page=0;this.render();
    }
    setError(error:string):void{this.error=error;this.render();}
    showTab(tab:'heroes'|'bag'):void{this.tab=tab;this.popup=false;this.progressModal=null;this.equipmentSlotPicker=null;
        this.skillSlotPicker=null;this.confirmAbandonDemoBattle=false;this.message='';this.render();}
    private readLayout():RHCollectionLayout {
        const size=readPhysicalViewportRH();
        const key=`${size.width}:${size.height}`;
        return planHeroCollectionLayoutRH(size.width,size.height,
            this.options.safeInsets||(this.nativeViewportKey===key?this.nativeSafeInsets||{}:{}));
    }
    /** Called by GameLauncher: only rerender after a real viewport/safe-area change. */
    refreshViewport():void {
        const size=readPhysicalViewportRH();
        if(this.nativeViewportKey!==`${size.width}:${size.height}`){this.nativeSafeInsets=null;this.lastNativeSafeSignature='';}
        const next=this.readLayout();
        const signature=`${next.viewportWidth.toFixed(3)}:${next.usableLeft.toFixed(3)}:${next.usableRight.toFixed(3)}:${next.usableTop.toFixed(3)}:${next.usableBottom.toFixed(3)}`;
        if(signature===this.viewportSignature)return;
        this.layout=next;this.viewportSignature=signature;this.render();
    }
    /** Manual safe-area updates (desktop previews, debug insets). Native
     * devices instead use SafeAreaRoot size/transform events. */
    updateSafeInsets(insets:Partial<RHScreenInsets>):void {
        this.options={...this.options,safeInsets:{...insets}};
        this.nativeSafeInsets=null;this.nativeViewportKey='';this.lastNativeSafeSignature='';
        this.layout=this.readLayout();this.viewportSignature='';this.render();
    }
    private current():HeroRosterDisplayRH|undefined{return this.heroes.find(h=>h.instanceId===this.chosenId);}
    /** A prefab is only used if its editor-authored bindings are complete. */
    private card(kind:keyof typeof this.cardPrefabs,required:readonly string[]):Node|null {
        const prefab=this.cardPrefabs[kind];
        const runtime=cocosRuntime as unknown as {instantiate?:(asset:object)=>Node};
        if(!prefab||!runtime.instantiate)return null;
        try{
            const node=runtime.instantiate(prefab);
            if(!required.every(name=>node.children.some(c=>c.name===name))){node.destroy();return null;}
            this.root.addChild(node);return node;
        }catch(_){return null;}
    }
    private cardChild(card:Node,name:string,x:number,y:number,w:number,h:number):Node {
        const node=card.children.find(c=>c.name===name)!;
        node.setPosition(x,y);node.getComponent(UITransform)?.setContentSize(w,h);
        return node;
    }
    private cardText(node:Node,name:string,value:string,size:number,color:Color):void {
        node.name=name;const label=node.getComponent(Label);
        if(label){label.string=value;label.fontSize=size;label.lineHeight=Math.round(size*1.4);
            label.overflow=Label.Overflow.SHRINK;label.color=color;}
    }
    private cardTint(node:Node,color:Color):void {
        const sprite=node.getComponent(Sprite) as unknown as {color?:Color}|null;
        if(sprite)sprite.color=color;
    }
    private cardPortrait(node:Node,heroKey:string):void {
        const sprite=node.getComponent(Sprite);if(!sprite)return;
        sprite.sizeMode=Sprite.SizeMode.CUSTOM;
        const path='ravenholdt/portraits/'+heroKey;
        resources.load(path+'/spriteFrame',SpriteFrame,(err,asset)=>{
            if(!node.isValid)return;
            if(!err&&asset){sprite.spriteFrame=asset;return;}
            resources.load(path,SpriteFrame,(fallbackErr,frame)=>{
                if(!fallbackErr&&frame&&node.isValid)sprite.spriteFrame=frame;
            });
        });
    }
    private renderHeroCard(hero:HeroRosterDisplayRH,index:number,x:number,y:number,w:number,h:number,compact:boolean):boolean {
        const card=this.card('hero',['Frame','Portrait','HeroName','HeroRarity','HeroLevel']);
        if(!card)return false;
        const meta=details[hero.heroId];card.name='HeroChoose_'+index;card.setPosition(x,y);
        card.getComponent(UITransform)?.setContentSize(w,h);
        const frame=this.cardChild(card,'Frame',0,0,w,h);frame.name='HeroSelectFrame_'+index;
        this.cardTint(frame,hero.instanceId===this.chosenId?selected:bronze);
        const portraitW=compact?64:87,portraitH=compact?70:100;
        const portrait=this.cardChild(card,'Portrait',-w/2+portraitW/2+2,0,portraitW,portraitH);
        portrait.name='HeroRosterThumb_'+index;if(meta)this.cardPortrait(portrait,meta.portrait);
        const tx=compact?25:43;
        this.cardText(this.cardChild(card,'HeroName',tx,compact?17:22,w-portraitW-10,compact?29:38),
            'HeroRosterName_'+index,meta?.name.split('·')[0]||hero.heroId,compact?18:19,ST_INK);
        this.cardText(this.cardChild(card,'HeroRarity',tx,compact?-9:-8,w-portraitW-10,compact?24:28),
            'HeroRosterRarity_'+index,'SR  '+'★'.repeat(hero.star),compact?15:16,violet);
        this.cardText(this.cardChild(card,'HeroLevel',tx,compact?-29:-33,w-portraitW-10,compact?22:26),
            'HeroRosterLevel_'+index,'Lv.'+hero.level,compact?15:17,ST_DIM);
        card.on(Button.EventType.CLICK,()=>{this.chosenId=hero.instanceId;this.message='';this.render();});
        return true;
    }
    private renderEquipmentTile(item:OwnedEquipmentRH,index:number,x:number,y:number):boolean {
        const card=this.card('equipment',['Frame','ItemName','ItemLevel','ItemState']);
        if(!card)return false;
        const t=equipmentTemplateRH(item.templateId);card.name='BagEquipmentItem_'+index;card.setPosition(x,y);
        const frame=this.cardChild(card,'Frame',0,0,106,103);frame.name='EquipmentItemFrame_'+index;
        this.cardTint(frame,item.instanceId===this.selectedEquipmentId?selected:bronze);
        this.cardText(this.cardChild(card,'ItemName',0,16,101,38),'EquipmentItemLabel_'+index,
            t.name+' #'+item.instanceId.split('.').slice(-1)[0],15,ST_INK);
        this.cardText(this.cardChild(card,'ItemLevel',0,-12,104,26),'EquipmentItemLevel_'+index,
            'Lv.'+item.level+'  +'+item.enhancementLevel,16,ST_GOLD);
        this.cardText(this.cardChild(card,'ItemState',0,-35,101,25),'EquipmentItemState_'+index,
            item.equippedHeroId?'已装备':'未装备',14,item.equippedHeroId?green:ST_DIM);
        card.on(Button.EventType.CLICK,()=>{this.selectedEquipmentId=item.instanceId;this.render();});
        return true;
    }
    private renderSkillSlot(index:number,x:number,skillName:string,enabled:boolean):boolean {
        const card=this.card('skill',['Frame','SkillName','ActionLabel']);if(!card)return false;
        card.name='HeroSkillChange_'+index;card.setPosition(x,-249);
        const frame=this.cardChild(card,'Frame',0,0,185,70);frame.name='HeroSkillFrame_'+index;
        this.cardTint(frame,enabled?selected:bronze);
        this.cardText(this.cardChild(card,'SkillName',0,11,175,38),'HeroSkillSlot_'+index,skillName,18,ST_INK);
        this.cardText(this.cardChild(card,'ActionLabel',0,-22,170,25),'HeroSkillAction_'+index,
            enabled?'选择 / 替换':'尚未解锁',15,enabled?ST_GOLD:ST_DIM);
        const button=card.getComponent(Button);if(button)button.interactable=enabled;
        if(enabled)card.on(Button.EventType.CLICK,()=>{this.skillSlotPicker=index;this.render();});
        return true;
    }
    /** M3-9: fixed content nodes are editor-owned; Controller only projects data.
     * If an old/malformed prefab is loaded, use the complete legacy path rather
     * than rendering a partially bound and unclickable page. */
    private beginContent(kind:keyof typeof CONTENT_BINDINGS_RH):void {
        this.activeContent=null;
        const asset=this.contentPrefabs[kind];
        const runtime=cocosRuntime as unknown as {instantiate?:(asset:object)=>Node};
        if(!asset||!runtime.instantiate)return;
        try{
            const node=runtime.instantiate(asset);
            const required=CONTENT_BINDINGS_RH[kind] as readonly string[];
            if(!required.every(name=>node.children.some(c=>c.name===name))){node.destroy();return;}
            // Optional rows are invisible until the view-model binds them.
            for(const child of node.children)child.active=false;
            this.root.addChild(node);this.activeContent=node;
        }catch(_){this.activeContent=null;}
    }
    private endContent():void {this.activeContent=null;}
    private contentNode(name:string):Node|null {
        return this.activeContent?.children.find(n=>n.name===name)||null;
    }
    private contentLabel(name:string,value:string,x:number,y:number,w:number,h:number,size:number,color:Color):Node {
        const node=this.contentNode(name);
        if(!node)return label(this.root,name,value,x,y,w,h,size,color);
        const text=node.getComponent(Label);
        if(!text)return label(this.root,name,value,x,y,w,h,size,color);
        node.active=true;text.string=value;text.color=color;
        return node;
    }
    private contentButton(name:string,value:string,x:number,y:number,w:number,h:number,
        action:()=>void,enabled=true):Node {
        const node=this.contentNode(name);
        if(!node)return button(this.root,name,value,x,y,w,h,action,enabled);
        const component=node.getComponent(Button);
        if(!component)return button(this.root,name,value,x,y,w,h,action,enabled);
        node.active=true;component.interactable=enabled;
        const text=node.children.find(c=>c.name==='Text')?.getComponent(Label);
        if(text)text.string=value;
        if(enabled)node.on(Button.EventType.CLICK,action);
        return node;
    }
    private contentPanel(name:string,x:number,y:number,w:number,h:number,tint:Color):Node {
        const node=this.contentNode(name);
        if(!node)return panel(this.root,name,x,y,w,h,tint);
        node.active=true;
        this.cardTint(node,tint);
        if(name==='HeroXPFill'){
            node.setPosition(x,y);
            node.getComponent(UITransform)?.setContentSize(w,h);
        }
        return node;
    }
    private contentSprite(name:string,path:string,x:number,y:number,w:number,h:number):Node {
        const node=this.contentNode('HeroPortraitArt');
        if(!node)return sprite(this.root,name,path,x,y,w,h);
        node.active=true;node.name=name;
        const image=node.getComponent(Sprite);
        if(image){
            image.sizeMode=Sprite.SizeMode.CUSTOM;
            resources.load(path+'/spriteFrame',SpriteFrame,(err,asset)=>{
                if(!node.isValid)return;
                if(!err&&asset){image.spriteFrame=asset;return;}
                resources.load(path,SpriteFrame,(e,f)=>{if(!e&&f&&node.isValid)image.spriteFrame=f;});
            });
        }
        return node;
    }
    /** Use an editor-owned panel background; the labels and business actions
     * remain independent children. A missing asset retains the old UI. */
    private frame(name:string,x:number,y:number,w:number,h:number,tint:Color):Node {
        const runtime=cocosRuntime as unknown as {instantiate?:(asset:object)=>Node};
        if(this.panelFramePrefab&&runtime.instantiate){
            try{
                const node=runtime.instantiate(this.panelFramePrefab);
                const background=node.children.find(c=>c.name==='Frame');
                if(!background||!background.getComponent(Sprite)||!node.getComponent(UITransform)){
                    node.destroy();throw Error('invalid frame prefab bindings');
                }
                node.name=name;node.setPosition(x,y);node.getComponent(UITransform)!.setContentSize(w,h);
                background.getComponent(UITransform)?.setContentSize(w,h);
                this.cardTint(background,tint);
                const decor=node.children.find(c=>c.name==='DecorTitle');if(decor)decor.active=false;
                this.root.addChild(node);return node;
            }catch(_){/* legacy fallback */}
        }
        return panel(this.root,name,x,y,w,h,tint);
    }
    private clear():void{
        this.hosts=null;this.popupNodes=[];this.toastNodes=[];this.activeContent=null;
        for(const n of [...this.root.children])n.destroy();
    }
    /** Place the modal's complete hit geometry inside the safe rectangle.
     * The dimming shade stays full-screen and swallows background touches. */
    private fitPopup(kind:CollectionDialogKindRH,nodes:readonly Node[]):void {
        const physical=readPhysicalViewportRH();
        const fit=planCollectionDialogRH(physical.width,physical.height,
            this.options.safeInsets||(this.nativeViewportKey===`${physical.width}:${physical.height}`?this.nativeSafeInsets||{}:{}),kind);
        const originalCenterY=kind==='equipment'?18:kind==='skill'?16:kind==='progress'?12:15;
        for(const node of nodes){
            if(node.name.endsWith('Shade')){
                node.setPosition(0,0);
                node.getComponent(UITransform)?.setContentSize(fit.shadeWidth,fit.shadeHeight);
                node.on(Node.EventType.TOUCH_START,swallow);
                node.on(Node.EventType.TOUCH_END,swallow);
                continue;
            }
            const pos=positionOfRH(node);
            node.setPosition(fit.centerX+pos.x*fit.scale,
                fit.centerY+(pos.y-originalCenterY)*fit.scale);
            node.setScale(fit.scale,fit.scale,1);
        }
    }
    /** Native SafeArea may change without a physical-window resize (notches,
     * orientation, split-screen). Reproject the CURRENT page and open dialog
     * from measured safe geometry. The signature prevents recursive remounts
     * when Creator emits duplicate size-changed events. */
    private onNativeSafeAreaChanged(hosts:SafeAreaHostsRH):void {
        if(!hosts.safeAreaRoot.isValid||this.hosts!==hosts)return;
        layoutSafeAreaHostsRH(hosts);
        const size=readPhysicalViewportRH();
        const viewport=calculateFixedHeightLayoutRH(size.width,size.height);
        const ui=hosts.safeAreaRoot.getComponent(UITransform);
        if(!ui)return;
        const width=ui.contentSize.width,height=ui.contentSize.height;
        const center=positionOfRH(hosts.safeAreaRoot);
        if(!Number.isFinite(width)||!Number.isFinite(height)||width<=320||height<=320)return;
        const signature=[size.width,size.height,width,height,center.x,center.y].map(n=>n.toFixed(3)).join(':');
        if(signature===this.lastNativeSafeSignature)return;
        this.lastNativeSafeSignature=signature;
        const pixelScale=size.height/viewport.visibleHeight;
        const clamp=(v:number)=>Math.max(0,Math.round(v*pixelScale*1000)/1000);
        this.nativeSafeInsets={
            left:clamp(center.x-width/2+viewport.visibleWidth/2),
            right:clamp(viewport.visibleWidth/2-center.x-width/2),
            top:clamp(viewport.visibleHeight/2-center.y-height/2),
            bottom:clamp(center.y-height/2+viewport.visibleHeight/2)
        };
        this.nativeViewportKey=`${size.width}:${size.height}`;
        this.layout=this.readLayout();
        this.viewportSignature='';
        // Preserve tab, selected hero/item, picker state and entered quantity.
        // No business command is issued while rebuilding editor-owned nodes.
        this.render();
    }
    /** Actual runtime ScreenUIRootRH prefab mounting. Keeps original node
     * names and click listeners intact; no gameplay state is copied here. */
    private mountScreenHosts():void {
        const runtime=cocosRuntime as unknown as {instantiate?:(asset:object)=>Node};
        if(!this.screenHostPrefab||!runtime.instantiate)return;
        let frame:Node|null=null;
        let hosts:SafeAreaHostsRH;
        try{
            frame=runtime.instantiate(this.screenHostPrefab);
            hosts=bindSafeAreaHostsRH(frame);
            const size=readPhysicalViewportRH();
            const safe=calculateFixedHeightLayoutRH(size.width,size.height,
                this.options.safeInsets||(this.nativeViewportKey===`${size.width}:${size.height}`?this.nativeSafeInsets||{}:{}));
            this.root.addChild(frame);
            // Native SafeArea is authoritative when no explicit test/debug
            // insets are supplied. Manual insets are an exclusive fallback:
            // never apply both to the same geometry.
            const native=!this.options.safeInsets && ensureNativeSafeAreaRH(hosts);
            if(native){
                hosts.safeAreaRoot.setPosition(safe.safeCenterX,safe.safeCenterY);
                hosts.safeAreaRoot.getComponent(UITransform)?.setContentSize(safe.safeWidth,safe.safeHeight);
                layoutSafeAreaHostsRH(hosts);
                // Cocos SafeArea updates after activation and on device
                // orientation changes. Keep editor-owned host rectangles synced.
                hosts.safeAreaRoot.on('size-changed',()=>this.onNativeSafeAreaChanged(hosts));
                hosts.safeAreaRoot.on('transform-changed',()=>this.onNativeSafeAreaChanged(hosts));
            }else applyManualSafeAreaRH(hosts,safe);
            const move=(node:Node,host:Node)=>{
                const p=positionOfRH(node),h=positionOfRH(host);
                // Explicitly detach before reparenting: preserves Cocos behavior
                // and avoids stale parent references in older headless stubs.
                detachRH(node);host.addChild(node);
                node.setPosition(p.x-safe.safeCenterX-h.x,p.y-safe.safeCenterY-h.y,p.z);
            };
            const nodes=this.root.children.filter(n=>n!==frame);
            for(const node of nodes){
                if(this.popupNodes.includes(node)){move(node,hosts.popupHost);continue;}
                if(this.toastNodes.includes(node)){move(node,hosts.toastHost);continue;}
                if(node.name==='HeroCollectionChromeRH'){
                    move(node,hosts.panelHost);
                    // Header/footer are still editor-authored Chrome elements;
                    // route them to the matching reusable hosts.
                    for(const part of [...node.children]){
                        const name=part.name;
                        const top=['TopHUD','GameName','HeaderTitle','Button_Close'].includes(name);
                        const bottom=['BottomDock','Button_Home','Button_Heroes','Button_Bag'].includes(name);
                        const recovery=name==='Button_ReleaseTestBattle';
                        if(!top&&!bottom&&!recovery)continue;
                        const pos=positionOfRH(part);
                        const target=recovery?hosts.toastHost:top?hosts.topHUD:hosts.bottomDock;
                        detachRH(part);target.addChild(part);
                        const h=positionOfRH(target);
                        part.setPosition(pos.x-safe.safeCenterX-h.x,pos.y-safe.safeCenterY-h.y,pos.z);
                    }
                    continue;
                }
                if(['HeroTopBar','GameName','ScreenCaption','CloseCollection'].includes(node.name)){
                    move(node,hosts.topHUD);continue;
                }
                if(['HeroBottomNavigation','BottomHome','BottomHero','BottomBag'].includes(node.name)){
                    move(node,hosts.bottomDock);continue;
                }
                if(node.name==='ReleaseTestBattleFallback'){
                    move(node,hosts.toastHost);continue;
                }
                move(node,hosts.panelHost);
            }
            this.hosts=hosts;
        }catch(_){
            // Never leave a partially mounted host overlaying a functional UI.
            // Asset import issues must be fixed in Cocos before release.
            // A fresh render is not attempted here to avoid recursion.
            if(frame&&frame.isValid)frame.destroy();
        }
    }
    private abandonDemoBattleClick():void {
        if(!this.options.pendingUnfinishedDemoBattle?.()||!this.options.abandonUnfinishedDemoBattle){
            this.confirmAbandonDemoBattle=false;this.render();return;
        }
        if(!this.confirmAbandonDemoBattle){
            this.confirmAbandonDemoBattle=true;
            this.message='未完成的测试战斗不会获得经验或奖励。请再次点击确认放弃。';
            this.render();return;
        }
        try{
            this.options.abandonUnfinishedDemoBattle();
            this.confirmAbandonDemoBattle=false;
            this.message='测试战斗已放弃，四名英雄已解锁；未发放战斗经验或奖励。';
        }catch(error){
            this.confirmAbandonDemoBattle=false;
            this.message='无法解除试炼锁定：'+String(error);
        }
        this.render();
    }
    private battleLockedMessage(error:unknown):string {
        const message=String(error);
        if(message.includes('BATTLE_BUILD_LOCKED')||message.includes('BATTLE_LOADOUT_LOCKED'))
            return '英雄正在未结算的战斗中。请完成战斗，或使用右上方「放弃试炼并解锁」。';
        return message;
    }
    private bg():void{
        const p=this.layout,center=(p.usableLeft+p.usableRight)/2;
        const navW=Math.min(180,Math.max(124,(p.usableWidth-48)/3-14));
        const gap=Math.min(26,(p.usableWidth-3*navW)/4);
        const pending=this.options.pendingUnfinishedDemoBattle?.();
        const recoveryVisible=!!pending&&!!this.options.abandonUnfinishedDemoBattle&&
            !this.popup&&this.equipmentSlotPicker===null&&this.skillSlotPicker===null&&!this.progressModal;
        const recoveryText=this.confirmAbandonDemoBattle?'确认放弃试炼（无经验）':'未完成试炼 · 放弃并解锁';
        const recoveryX=p.usableRight-204,recoveryY=p.usableTop-101;
        const runtime=cocosRuntime as unknown as {instantiate?:(asset:object)=>Node};
        if(this.chromePrefab&&runtime.instantiate){
            const chrome=runtime.instantiate(this.chromePrefab);
            this.root.addChild(chrome);
            const child=(name:string)=>chrome.children.find(n=>n.name===name);
            const position=(name:string,x:number,y:number)=>child(name)?.setPosition(x,y);
            position('TopHUD',0,p.headerY);position('BottomDock',0,p.footerY);
            position('GameName',p.usableLeft+207,p.headerY);
            if(child('GameName'))child('GameName')!.active=p.mode==='expanded';
            position('HeaderTitle',p.mode==='expanded'?center:p.usableLeft+245,p.headerY);
            const title=child('HeaderTitle')?.getComponent(Label);
            if(title)title.string=this.tab==='heroes'?'英雄图鉴  /  养成':
                '背包  /  '+(this.bagCategory==='equipment'?'装备':'消耗品');
            const bind=(name:string,x:number,y:number,w:number,handler:()=>void)=>{
                const n=child('Button_'+name);if(!n)return;
                n.setPosition(x,y);n.getComponent(UITransform)?.setContentSize(w,52);
                const b=n.getComponent(Button);if(b)b.interactable=true;
                n.on(Button.EventType.CLICK,handler);
            };
            bind('Close',p.usableRight-94,p.headerY,174,()=>this.onClose());
            const closeText=child('Button_Close')?.children.find(c=>c.name==='Text_Close')?.getComponent(Label);
            if(closeText)closeText.string='返回要塞';
            const homeText=child('Button_Home')?.children.find(c=>c.name==='Text_Home')?.getComponent(Label);
            if(homeText)homeText.string='返回要塞';
            bind('Home',center-navW-gap,p.footerY,navW,()=>this.onClose());
            bind('Heroes',center,p.footerY,navW,()=>this.showTab('heroes'));
            bind('Bag',center+navW+gap,p.footerY,navW,()=>this.showTab('bag'));
            const recovery=child('Button_ReleaseTestBattle');
            if(recovery){
                recovery.active=recoveryVisible;
                if(recoveryVisible){
                    recovery.setPosition(recoveryX,recoveryY);
                    recovery.getComponent(UITransform)?.setContentSize(388,46);
                    const caption=recovery.children.find(c=>c.name==='Text_ReleaseTestBattle')?.getComponent(Label);
                    if(caption)caption.string=recoveryText;
                    recovery.on(Button.EventType.CLICK,()=>this.abandonDemoBattleClick());
                }
            }
            return;
        }
        // Explicit fallback for legacy builds and headless Node tests only.
        panel(this.root,'HeroScreenBackground',0,0,3000,720,new Color(16,18,27,255));
        panel(this.root,'HeroTopBar',0,p.headerY,3000,74,new Color(32,29,33,255));
        if(p.mode==='expanded')label(this.root,'GameName','鸦巢堡 · 暗潮余烬',p.usableLeft+207,p.headerY,385,60,25,ST_GOLD);
        label(this.root,'ScreenCaption',this.tab==='heroes'?'英雄图鉴  /  养成':
            '背包  /  '+(this.bagCategory==='equipment'?'装备':'消耗品'),
            p.mode==='expanded'?center:p.usableLeft+245,p.headerY,p.mode==='expanded'?315:430,55,23,ST_INK);
        button(this.root,'CloseCollection','返回要塞',p.usableRight-94,p.headerY,174,52,()=>this.onClose());
        panel(this.root,'HeroBottomNavigation',0,p.footerY,3000,74,new Color(26,24,31,255));
        button(this.root,'BottomHome','返回要塞',center-navW-gap,p.footerY,navW,52,()=>this.onClose());
        button(this.root,'BottomHero','英雄',center,p.footerY,navW,52,()=>this.showTab('heroes'));
        button(this.root,'BottomBag','背包',center+navW+gap,p.footerY,navW,52,()=>this.showTab('bag'));
        if(recoveryVisible)button(this.root,'ReleaseTestBattleFallback',recoveryText,
            recoveryX,recoveryY,388,46,()=>this.abandonDemoBattleClick());
    }
    private render():void{
        this.clear();this.heroBodyNodes=[];this.bagCategoryNodes=[];this.bagGridNodes=[];this.bagDetailNodes=[];this.bg();
        if(this.error){label(this.root,'CollectionError',this.error,0,40,Math.min(1100,this.layout.usableWidth-40),100,23,red);return;}
        if(this.tab==='bag')this.renderBag();else this.renderHero();
        const popupStart=this.root.children.length;
        let popupKind:CollectionDialogKindRH|null=null;
        if(this.popup){this.renderPotionModal();popupKind='potion';}
        if(this.equipmentSlotPicker!==null){this.renderEquipPicker();popupKind='equipment';}
        if(this.skillSlotPicker!==null){this.renderSkillPicker();popupKind='skill';}
        if(this.progressModal){this.renderProgressModal();popupKind='progress';}
        this.popupNodes=this.root.children.slice(popupStart);
        if(popupKind)this.fitPopup(popupKind,this.popupNodes);
        if(this.message){
            const toast=label(this.root,'InventoryStatusMessage',this.message,0,this.layout.footerY+57,Math.min(950,this.layout.usableWidth-24),36,18,green);
            this.toastNodes=[toast];
        }
        this.applyResponsiveContent();
        this.mountScreenHosts();
    }
    private applyResponsiveContent():void {
        const p=this.layout;
        if(p.mode==='expanded')return;
        // Content body is scaled independently; header/footer stay full-size and
        // anchored to safe screen edges. Touch areas inherit each node's scale.
        for(const node of this.heroBodyNodes){
            const pos=(node as Node & {getPosition:()=>{x:number;y:number}}).getPosition();
            node.setPosition(p.bodyX+(pos.x-51)*p.bodyScale,p.bodyY+pos.y*p.bodyScale);
            node.setScale(p.bodyScale,p.bodyScale,1);
        }
        for(const node of this.bagCategoryNodes){
            if(['InventoryCategoryPanel','InventoryOwnedLabel','InventoryMaterials'].includes(node.name)){
                node.active=false;continue;
            }
            if(node.name==='InventoryConsumables'||node.name==='InventoryEquipmentTab'){
                node.setPosition((node.name==='InventoryConsumables'?-1:1)*102,p.rosterY);
                node.setScale(.65,.65,1);
            }
        }
        for(const node of this.bagGridNodes){
            const pos=(node as Node & {getPosition:()=>{x:number;y:number}}).getPosition();
            node.setPosition(p.gridX+(pos.x+188)*p.gridScale,p.gridY+(pos.y-18)*p.gridScale);
            node.setScale(p.gridScale,p.gridScale,1);
        }
        for(const node of this.bagDetailNodes){
            const pos=(node as Node & {getPosition:()=>{x:number;y:number}}).getPosition();
            node.setPosition(p.detailX+(pos.x-390)*p.detailScale,p.detailY+(pos.y-18)*p.detailScale);
            node.setScale(p.detailScale,p.detailScale,1);
        }
    }
    private renderRoster():void{
        if(this.layout.mode==='compact'){
            const p=this.layout;
            const count=4,spacing=7,cardW=Math.min(222,(p.usableWidth-32-(count-1)*spacing)/count);
            const shown=this.heroes.slice(this.page*4,this.page*4+4);
            shown.forEach((hero,i)=>{
                const meta=details[hero.heroId],x=(p.usableLeft+p.usableRight)/2+(i-1.5)*(cardW+spacing);
                const y=p.rosterY;
                if(this.renderHeroCard(hero,i,x,y,cardW,74,true))return;
                panel(this.root,'HeroSelectFrame_'+i,x,y,cardW,74,hero.instanceId===this.chosenId?selected:bronze);
                if(meta)sprite(this.root,'HeroRosterThumb_'+i,'ravenholdt/portraits/'+meta.portrait,x-cardW/2+34,y,64,70);
                label(this.root,'HeroRosterName_'+i,meta?.name.split('·')[0]||hero.heroId,x+25,y+17,cardW-73,29,18,ST_INK);
                label(this.root,'HeroRosterRarity_'+i,'SR '+'★'.repeat(hero.star),x+25,y-9,cardW-73,24,15,violet);
                label(this.root,'HeroRosterLevel_'+i,'Lv.'+hero.level,x+25,y-29,cardW-73,22,15,ST_DIM);
                const hit=uiNode(this.root,'HeroChoose_'+i,x,y,cardW,74);
                hit.on(Node.EventType.TOUCH_END,()=>{this.chosenId=hero.instanceId;this.message='';this.render()});
            });
            const total=Math.max(1,Math.ceil(this.heroes.length/4));
            if(this.page>0)button(this.root,'HeroPrev','‹',p.usableLeft+22,p.rosterY-50,40,32,()=>{this.page--;this.render()});
            if(this.page+1<total)button(this.root,'HeroNext','›',p.usableRight-22,p.rosterY-50,40,32,()=>{this.page++;this.render()});
            return;
        }
        panel(this.root,'HeroRosterSide',-671,-2,220,562,new Color(24,24,31,255));
        label(this.root,'OwnedHeader',`已拥有  ${this.heroes.length} / 200`,-671,250,206,44,22,ST_GOLD);
        const shown=this.heroes.slice(this.page*4,this.page*4+4);
        shown.forEach((hero,i)=>{
            const meta=details[hero.heroId];const y=160-i*119;
            if(this.renderHeroCard(hero,i,-671,y,207,106,false))return;
            panel(this.root,'HeroSelectFrame_'+i,-671,y,207,106,hero.instanceId===this.chosenId?selected:bronze);
            if(meta)sprite(this.root,'HeroRosterThumb_'+i,'ravenholdt/portraits/'+meta.portrait,-724,y,87,100);
            label(this.root,'HeroRosterName_'+i,meta?.name.split('·')[0]||hero.heroId,-628,y+22,99,38,19,ST_INK);
            label(this.root,'HeroRosterRarity_'+i,'SR  '+'★'.repeat(hero.star),-628,y-8,100,28,16,violet);
            label(this.root,'HeroRosterLevel_'+i,'Lv.'+hero.level,-628,y-33,95,26,17,ST_DIM);
            const selectionHit=uiNode(this.root,'HeroChoose_'+i,-671,y,207,106);
            selectionHit.on(Node.EventType.TOUCH_END,()=>{this.chosenId=hero.instanceId;this.message='';this.render()});
        });
        const total=Math.max(1,Math.ceil(this.heroes.length/4));
        label(this.root,'HeroPage',`${this.page+1} / ${total}`,-671,-265,110,27,17,ST_DIM);
        if(this.page>0)button(this.root,'HeroPrev','‹',-747,-264,46,36,()=>{this.page--;this.render()});
        if(this.page+1<total)button(this.root,'HeroNext','›',-595,-264,46,36,()=>{this.page++;this.render()});
    }
    private stats(hero:HeroRosterDisplayRH):FourStatsRH|null{
        if(!hero.build||!this.options.growth)return null;
        try{return resolveHeroBuildRH(this.options.growth,hero.build).finalStats;}catch(_){return null;}
    }
    private resolvedStats(build:HeroBuildRH|undefined):FourStatsRH|null {
        if(!build||!this.options.growth)return null;
        try{return resolveHeroBuildRH(this.options.growth,build).finalStats;}catch(_){return null;}
    }
    private makeProgress(before:HeroRosterDisplayRH,after:HeroRosterDisplayRH,
        kind:HeroProgressViewRH['kind'],cost?:number,available?:number):HeroProgressViewRH {
        return {kind,instanceId:before.instanceId,heroId:before.heroId,
            oldLevel:before.level,newLevel:after.level,oldStar:before.star,newStar:after.star,
            oldStats:this.resolvedStats(before.build),newStats:this.resolvedStats(after.build),cost,available};
    }
    private openLevelPreview(hero:HeroRosterDisplayRH):void {
        if(!hero.build||hero.level>=65)return;
        const after={...hero,level:hero.level+1,build:{...hero.build,level:hero.level+1}};
        this.progressModal=this.makeProgress(hero,after,'level-preview');this.render();
    }
    private openStarPreview(hero:HeroRosterDisplayRH):void {
        const cost=requiredHeroStarFragmentsRH(hero.heroId,hero.star);
        if(cost===null||!hero.build)return;
        const available=this.options.starFragmentQuantity?.()??0;
        const after={...hero,star:hero.star+1,build:{...hero.build,star:hero.star+1}};
        this.progressModal=this.makeProgress(hero,after,'star-preview',cost,available);this.render();
    }
    private renderHero():void{
        this.renderRoster();const bodyStart=this.root.children.length;const hero=this.current();
        if(!hero){this.contentLabel('EmptyHeroes','尚未拥有英雄',50,20,800,150,29,ST_DIM);return;}
        const meta=details[hero.heroId];if(!meta)return;
        this.frame('HeroDetailsParchment',279,0,757,552,parchment);
        this.beginContent('hero');
        this.contentPanel('HeroPortraitStage',-330,0,451,552,new Color(37,29,37,255));
        this.contentSprite('HeroPortrait_'+hero.heroId,'ravenholdt/portraits/'+meta.portrait,-330,-2,440,548);
        this.contentPanel('HeroPortraitNameBar',-330,202,440,105,new Color(22,23,29,225));
        this.contentLabel('HeroFullName',meta.name,-350,232,355,44,29,ST_INK);
        this.contentLabel('HeroRarity','SR',-145,239,75,42,31,violet);
        this.contentLabel('HeroStars','★'.repeat(hero.star),-330,194,340,42,30,ST_GOLD);
        const shardCost=requiredHeroStarFragmentsRH(hero.heroId,hero.star);
        const shardCount=hero.heroId==='lorn'?(this.options.starFragmentQuantity?.()??0):0;
        const shardText=hero.star>=6?'升星已满':shardCost===null?'升星材料待开放':
            `英魂铭羽 ${shardCount} / ${shardCost}`;
        this.contentLabel('HeroStarFragments',shardText,-365,158,250,30,17,ST_GOLD);
        this.contentButton('HeroStarUpgrade','升星',-158,158,108,32,()=>{
            this.openStarPreview(hero);
        },shardCost!==null && !!this.options.upgradeHeroStar && shardCount>=shardCost);
        this.contentLabel('HeroEnglish',meta.english,-331,-244,325,32,18,ST_DIM);
        const cap='等级 '+hero.level+' / 65';
        this.contentLabel('HeroElement',`${meta.elementSymbol} ${meta.element}`,15,225,190,52,26,parchmentDark);
        this.contentLabel('HeroLevelHeader',cap,240,226,225,40,23,parchmentDark);
        this.contentLabel('HeroExperience',hero.level===65?'已满级':`${hero.experience} / ${requiredHeroExpRH(hero.level)}`,430,226,210,40,22,parchmentDark);
        this.contentButton('ExperienceAdd','＋',610,226,48,45,()=>{
            this.popup=true;this.itemUseCount=1;this.render();
        },!!this.options.usePotion && hero.level<65);
        const xpNeeded=requiredHeroExpRH(hero.level);
        const progress=xpNeeded?Math.max(0,Math.min(1,hero.experience/xpNeeded)):1;
        this.contentPanel('HeroXPTrack',360,192,390,12,new Color(95,83,72,255));
        if(progress>0){
            const progressW=390*progress;
            this.contentPanel('HeroXPFill',165+progressW/2,192,progressW,10,new Color(177,126,55,255));
        }
        this.contentPanel('HeroStatDivider',282,185,714,2,line);
        this.contentLabel('HeroProfessionalLine',`职业  ${meta.profession}    ·    攻击方式  ${meta.kind}    ·    攻击距离  ${meta.range}    ·    移动距离  ${meta.move}`,
            279,154,723,50,19,parchmentDark);
        this.contentPanel('HeroStatLabelBack',280,105,695,39,new Color(191,166,130,244));
        this.contentLabel('HeroStatSection','四维属性 · 当前养成',95,105,240,36,21,parchmentDark);
        this.contentButton('HeroGrowthPreview','等级成长',337,105,140,32,()=>this.openLevelPreview(hero),
            hero.level<65 && !!hero.build && !!this.options.growth);
        const stats=this.stats(hero);const show=stats||['—','—','—','—'];
        const entries=[['生命 HP',show[0]],['攻击 ATK',show[1]],['物防 PDEF',show[2]],['魔防 MDEF',show[3]]];
        entries.forEach(([stat,value],index)=>{
            const x=index%2===0?100:465,y=58-Math.floor(index/2)*51;
            this.contentLabel('StatName_'+index,String(stat),x-61,y,162,45,21,parchmentDark);
            this.contentLabel('StatVal_'+index,String(value),x+93,y,90,45,27,parchmentDark);
        });
        this.contentPanel('HeroEquipmentHeader',280,-76,695,34,new Color(191,166,130,244));
        this.contentLabel('EquipmentTitle','装备',42,-76,180,34,22,parchmentDark);
        const slots=['武器','盾牌 / 副手','护甲','饰品'];
        const equipment=this.options.equipmentItems?.()||[];
        const heroWorn=equipment.filter(item=>item.equippedHeroId===hero.instanceId);
        const slotKinds:EquipmentSlotRH[]=['weapon','offhand','armor','accessory'];
        slots.forEach((slot,i)=>{
            const x=31+i*167;
            this.contentPanel('HeroEquipSlot_'+i,x,-135,150,75,new Color(90,78,67,245));
            const worn=heroWorn.find(item=>equipmentTemplateRH(item.templateId).slot===slotKinds[i]);
            // The editor-owned Button already contains its own text label;
            // keep the historical caption only in legacy fallback mode.
            if(!this.activeContent)this.contentLabel('HeroEquipSlotCaption_'+i,worn?
                equipmentTemplateRH(worn.templateId).name+' +'+worn.enhancementLevel : slot+' ＋',x,-138,140,62,17,ST_INK);
            this.contentButton('HeroEquipChange_'+i,worn?equipmentTemplateRH(worn.templateId).name+' +'+worn.enhancementLevel:slot+' ＋',x,-135,150,75,()=>{
                const versionError=this.equipmentModuleError();
                if(versionError){this.message=versionError;this.render();return;}
                this.equipmentSlotPicker=slotKinds[i];this.equipmentPickerPage=0;this.render();
            },!!this.options.equipEquipment && !this.equipmentModuleError());
        });
        this.contentPanel('HeroSkillsHeader',280,-196,695,32,new Color(191,166,130,244));
        this.contentLabel('HeroSkillsTitle','技能槽  '+(hero.skillCount||0)+' / '+(hero.skillSlots||2),80,-196,275,33,21,parchmentDark);
        const equipped=hero.equippedSkillIds||[];
        for(let i=0;i<3;i++){
            const x=80+i*210;
            const skillCaption=i<equipped.length?(skillNames[equipped[i]]||equipped[i].split('.').slice(-1)[0]):
                i===2&&hero.skillSlots!==3?'3号槽：待解锁':'空技能槽';
            if(this.renderSkillSlot(i,x,skillCaption,i<(hero.skillSlots||2)&&!!this.options.setHeroSkills))continue;
            this.contentLabel('HeroSkillSlot_'+i,i<equipped.length?(skillNames[equipped[i]]||equipped[i].split('.').slice(-1)[0]):
                i===2&&hero.skillSlots!==3?'3号槽：待解锁':'空技能槽',x,-240,180,54,18,parchmentDark);
            if(i<(hero.skillSlots||2))this.contentButton('HeroSkillChange_'+i,'选择 / 替换',x,-265,150,25,()=>{
                this.skillSlotPicker=i;this.render();
            },!!this.options.setHeroSkills);
        }
        this.contentLabel('HeroExpeditionStatus','远征状态：'+statusLabel(hero),-318,-277,405,30,18,ST_GOLD);
        if(this.options.onTrainingBattle)this.contentButton('HeroEnterTrainingBattle','四人试炼战场',571,105,211,34,
            ()=>this.options.onTrainingBattle?.());
        this.endContent();
        this.heroBodyNodes=this.root.children.slice(bodyStart);
    }
    /** Cocos editor can retain an older packer chunk for EquipmentCatalogRH after
     * copying incremental scripts into an existing project. A missing export used
     * to crash renderEquipmentBag at equipmentQualityRH(item). Detect mixed
     * modules BEFORE invoking any equipment API and show a recoverable message. */
    private equipmentModuleError():string|null {
        if(EQUIPMENT_CATALOG_API_VERSION_RH!=='M3-3-16BIT-V1' ||
           typeof equipmentTemplateRH!=='function' ||
           typeof equipmentStatsRH!=='function' ||
           typeof equipmentQualityRH!=='function' ||
           typeof equipmentEnhancementCapRH!=='function' ||
           typeof equipmentNextEnhancementPreviewRH!=='function' ||
           typeof equipmentAllowsHeroRH!=='function' ||
           !EQUIPMENT_QUALITY_LABEL_RH){
            return '装备模块版本不一致（旧缓存或补丁未覆盖完整）。请关闭 Cocos Creator，'+
                '核对 EquipmentCatalogRH.ts 与 HeroRosterViewRH.ts 均为同一工程版本，'+
                '删除项目 temp / library 缓存后重新打开；建议直接解压最新完整工程到新目录。';
        }
        return null;
    }
    private renderEquipmentModuleError(message:string):void {
        panel(this.root,'EquipmentVersionErrorPanel',385,15,755,386,parchment);
        label(this.root,'EquipmentVersionErrorTitle','装备界面无法载入：脚本版本不一致',385,137,700,58,26,red);
        label(this.root,'EquipmentVersionErrorText',message,385,-18,676,208,18,parchmentDark);
        button(this.root,'EquipmentVersionErrorBack','返回消耗品',385,-148,218,48,()=>{
            this.bagCategory='consumables';this.equipmentSlotPicker=null;this.equipTargetId=null;this.render();
        });
    }
    private renderBag():void{
        const categoryStart=this.root.children.length;
        panel(this.root,'InventoryCategoryPanel',-602,-1,315,556,new Color(26,25,32,255));
        label(this.root,'InventoryOwnedLabel','背包 · 账号道具',-602,239,288,54,26,ST_GOLD);
        button(this.root,'InventoryConsumables','消耗品',-602,163,275,66,()=>{
            this.bagCategory='consumables';this.render();});
        label(this.root,'InventoryMaterials','材料   ·   待开放',-602,84,280,55,19,ST_DIM);
        button(this.root,'InventoryEquipmentTab','装备',-602,4,275,58,()=>{
            this.bagCategory='equipment';this.render();});
        this.bagCategoryNodes=this.root.children.slice(categoryStart);
        const bagStart=this.root.children.length;
        if(this.bagCategory==='equipment'){
            const versionError=this.equipmentModuleError();
            if(versionError){this.renderEquipmentModuleError(versionError);this.captureBagGroups(bagStart);return;}
            try{this.renderEquipmentBag();}
            catch(error){this.renderEquipmentModuleError('装备数据加载失败：'+String(error));}
            this.captureBagGroups(bagStart);return;
        }
        panel(this.root,'InventoryGrid',-188,18,385,515,new Color(36,33,39,252));
        label(this.root,'InventoryGridTitle','消耗品',-191,227,315,41,23,ST_GOLD);
        panel(this.root,'PotionItemFrame',-318,117,140,151,
            this.selectedConsumable==='potion'?selected:new Color(71,48,42,255));
        sprite(this.root,'PotionItemSprite','ravenholdt/portraits/ember_soul_essence_large',-317,145,104,101);
        label(this.root,'PotionStackCount','× '+(this.options.potionQuantity?.()??0),-315,66,125,34,22,ST_INK);
        const potionHit=uiNode(this.root,'PotionItemSelect',-318,117,140,151);
        potionHit.on(Node.EventType.TOUCH_END,()=>{this.selectedConsumable='potion';this.render();});
        panel(this.root,'SoulfeatherItemFrame',-160,117,140,151,
            this.selectedConsumable==='fragment'?selected:new Color(71,48,42,255));
        label(this.root,'SoulfeatherIcon','✦',-160,153,118,83,57,ST_GOLD);
        label(this.root,'SoulfeatherStackCount','× '+(this.options.starFragmentQuantity?.()??0),-160,65,125,34,22,ST_INK);
        const shardHit=uiNode(this.root,'SoulfeatherItemSelect',-160,117,140,151);
        shardHit.on(Node.EventType.TOUCH_END,()=>{this.selectedConsumable='fragment';this.render();});
        this.frame('InventoryDetailPage',390,18,734,515,parchment);
        if(this.selectedConsumable==='fragment'){
            label(this.root,'SoulfeatherTitle',HERO_STAR_FRAGMENT_NAME_RH,390,195,590,55,30,parchmentDark);
            label(this.root,'SoulfeatherType','英魂铭羽  /  英雄升星材料',390,141,590,45,21,parchmentDark);
            label(this.root,'SoulfeatherOwned',`当前拥有 ${this.options.starFragmentQuantity?.()??0} 片`,390,60,590,50,25,parchmentDark);
            label(this.root,'SoulfeatherRules','洛恩 3→4星需60片，4→5星需120片，5→6星需180片。',390,-14,650,70,20,parchmentDark);
            label(this.root,'SoulfeatherDesc','刻录荒原守誓者英魂的鸦羽，可用于唤醒更高星阶。',390,-86,650,60,19,parchmentDark);
            button(this.root,'SoulfeatherGoHero','前往洛恩升星',390,-179,255,58,()=>{
                this.chosenId=this.heroes.find(h=>h.heroId==='lorn')?.instanceId||null;
                this.showTab('heroes');
            },this.heroes.some(h=>h.heroId==='lorn'));
            this.captureBagGroups(bagStart);return;
        }
        sprite(this.root,'PotionDetailArt','ravenholdt/portraits/ember_soul_essence_large',137,156,155,155);
        label(this.root,'PotionTitle',BIG_EXP_ITEM_NAME,405,203,355,54,30,parchmentDark);
        label(this.root,'PotionType','消耗品  /  英雄经验',411,155,345,37,20,parchmentDark);
        label(this.root,'PotionEffect',`每颗可让一名英雄获得 ${BIG_EXP_ITEM_VALUE} 点经验。`,388,44,580,53,23,parchmentDark);
        label(this.root,'PotionInventory','当前持有  '+(this.options.potionQuantity?.()??0)+'  颗',388,-36,420,44,23,parchmentDark);
        label(this.root,'PotionFlavor','采集余烬与旧时代英魂微光凝成的稀有精露。',388,-93,625,55,18,parchmentDark);
        button(this.root,'PotionUseFromInventory','使用经验丹',390,-178,255,58,()=>{
            if(!this.current())this.chosenId=this.heroes[0]?.instanceId||null;
            this.popup=true;this.itemUseCount=1;this.render();
        },!!this.options.usePotion && this.heroes.length>0 && (this.options.potionQuantity?.()??0)>0);
        if(this.options.readonlyOnline)label(this.root,'PotionOnlineNoGrant','在线背包暂为只读，使用需服务端接口',390,-244,655,39,17,parchmentDark);
        this.captureBagGroups(bagStart);
    }
    private captureBagGroups(start:number):void {
        const nodes=this.root.children.slice(start);
        const pivot=nodes.findIndex(n=>['InventoryDetailPage','EquipmentDetailPage','EquipmentVersionErrorPanel'].includes(n.name));
        this.bagGridNodes=pivot>=0?nodes.slice(0,pivot):[];
        this.bagDetailNodes=pivot>=0?nodes.slice(pivot):nodes;
    }
    private renderEquipmentBag():void {
        const items=this.options.equipmentItems?.()||[];
        if(!items.some(x=>x.instanceId===this.selectedEquipmentId))this.selectedEquipmentId=items[0]?.instanceId||null;
        panel(this.root,'EquipmentInventoryGrid',-188,18,385,515,new Color(36,33,39,252));
        label(this.root,'EquipmentBagTitle',`装备  ${items.length} 件（独立实体）`,-188,236,350,34,22,ST_GOLD);
        const grid=planEquipmentGridRH(this.layout.usableWidth);
        const pageCount=Math.max(1,Math.ceil(items.length/grid.pageSize));
        this.equipmentBagPage=Math.min(this.equipmentBagPage,pageCount-1);
        if(this.equipmentBagPage>0)button(this.root,'EquipmentBagPrev','‹',-338,235,38,35,()=>{this.equipmentBagPage--;this.render();});
        label(this.root,'EquipmentBagPage',`${this.equipmentBagPage+1}/${pageCount}`,-177,207,80,28,15,ST_GOLD);
        if(this.equipmentBagPage+1<pageCount)button(this.root,'EquipmentBagNext','›',-45,235,38,35,()=>{this.equipmentBagPage++;this.render();});
        items.slice(this.equipmentBagPage*grid.pageSize,this.equipmentBagPage*grid.pageSize+grid.pageSize).forEach((item,i)=>{
            const t=equipmentTemplateRH(item.templateId),{x,y}=grid.position(i);
            if(this.renderEquipmentTile(item,i,x,y))return;
            panel(this.root,'EquipmentItemFrame_'+i,x,y,106,103,
                item.instanceId===this.selectedEquipmentId?selected:bronze);
            label(this.root,'EquipmentItemLabel_'+i,t.name+' #'+item.instanceId.split('.').slice(-1)[0],x,y+16,101,38,15,ST_INK);
            label(this.root,'EquipmentItemLevel_'+i,'Lv.'+item.level+'  +'+item.enhancementLevel,x,y-12,104,26,16,ST_GOLD);
            label(this.root,'EquipmentItemState_'+i,item.equippedHeroId?'已装备':'未装备',x,y-35,101,25,14,
                item.equippedHeroId?green:ST_DIM);
            const hit=uiNode(this.root,'BagEquipmentItem_'+i,x,y,106,103);
            hit.on(Node.EventType.TOUCH_END,()=>{this.selectedEquipmentId=item.instanceId;this.render();});
        });
        this.frame('EquipmentDetailPage',390,18,734,515,parchment);
        const item=items.find(e=>e.instanceId===this.selectedEquipmentId);
        if(!item){label(this.root,'EmptyEquipment','暂无装备',390,35,550,85,23,parchmentDark);return;}
        this.beginContent('equipmentDetail');
        const t=equipmentTemplateRH(item.templateId),qualityApproved=equipmentQualityRH(item)==='legendary';
        const stats=qualityApproved?equipmentStatsRH(item):null;
        const preview=equipmentNextEnhancementPreviewRH(item);
        this.contentLabel('EquipmentDetailName',t.name,376,218,560,56,30,parchmentDark);
        this.contentLabel('EquipmentDetailInstance','实例：'+item.instanceId,377,169,650,35,17,parchmentDark);
        this.contentLabel('EquipmentDetailLevel',`品质 ${EQUIPMENT_QUALITY_LABEL_RH[equipmentQualityRH(item)]}  ·  模板Lv.${item.level}  ·  强化 +${item.enhancementLevel} / ${equipmentEnhancementCapRH(item)}`,377,124,640,44,21,parchmentDark);
        this.contentLabel('EquipmentDetailStats',stats && t.approvedStats ? `HP +${stats[0]}    攻击 +${stats[1]}    物防 +${stats[2]}    魔防 +${stats[3]}` : '该装备的正式四维数值仍待验收',
            381,74,640,47,22,parchmentDark);
        this.contentLabel('EquipmentDetailDesc',t.description,381,18,642,61,19,parchmentDark);
        const worn=this.heroes.find(h=>h.instanceId===item.equippedHeroId);
        this.contentLabel('EquipmentWornBy','当前装备：'+(worn?details[worn.heroId]?.name:'未装备'),381,-38,620,43,21,parchmentDark);
        this.contentButton('BagEquipToHero','装备给英雄',240,-128,185,58,()=>{
            this.equipTargetId=this.chosenId||this.heroes[0]?.instanceId||null;
            this.equipmentSlotPicker=t.slot;this.equipmentPickerPage=0;this.render();
        },!!this.options.equipEquipment && qualityApproved && !item.equippedHeroId);
        this.contentButton('BagUnequip','卸下',442,-128,130,58,()=>{
            this.performAction(()=>this.options.unequipEquipment?.(item.instanceId),'已卸下 '+t.name);
        },!!this.options.unequipEquipment && !!item.equippedHeroId);
        this.contentButton('EquipmentTestEnhance','测试强化＋1',589,-200,210,46,()=>{
            this.performAction(()=>this.options.enhanceEquipmentForTest?.(item.instanceId),'强化 +1（测试）');
        },!!this.options.enhanceEquipmentForTest && qualityApproved && t.approvedStats && item.enhancementLevel<equipmentEnhancementCapRH(item));
        this.contentLabel('EquipmentEnhancePreview',preview?`下级：血+${preview.delta[0]}  攻+${preview.delta[1]}  物+${preview.delta[2]}  魔+${preview.delta[3]}`:
            (t.approvedStats && qualityApproved?'已达到当前品质强化上限':'强化成长待批准'),284,-204,385,38,18,parchmentDark);
        this.contentLabel('EquipmentEnhanceDisclaimer','测试强化免费；非传说数值、护甲双防和正式消耗另行定稿。',360,-250,640,38,16,parchmentDark);
        this.endContent();
    }
    private performAction(action:()=>void,success:string):void {
        try{action();this.message=success;}catch(e){this.message='操作失败：'+this.battleLockedMessage(e);}
        this.render();
    }
    private renderEquipPicker():void {
        const versionError=this.equipmentModuleError();
        if(versionError){this.equipmentSlotPicker=null;this.message=versionError;return;}
        const slot=this.equipmentSlotPicker!;
        const hero=this.heroes.find(h=>h.instanceId===this.equipTargetId)||this.current();
        if(!hero){this.equipmentSlotPicker=null;return;}
        const items=(this.options.equipmentItems?.()||[]).filter(e=>{
            const template=equipmentTemplateRH(e.templateId);
            return equipmentQualityRH(e)==='legendary' && template.slot===slot && equipmentAllowsHeroRH(template,hero.heroId) &&
                (!e.equippedHeroId||e.equippedHeroId===hero.instanceId);
        });
        const ownerItems=(this.options.equipmentItems?.()||[]).filter(e=>e.equippedHeroId===hero.instanceId &&
            equipmentTemplateRH(e.templateId).slot===slot);
        panel(this.root,'EquipmentPickerShade',0,0,3000,720,new Color(9,10,16,207));
        this.frame('EquipmentPickerPanel',0,18,770,510,parchment);
        this.beginContent('equipmentPicker');
        this.contentLabel('EquipmentPickerTitle','选择装备 · '+(details[hero.heroId]?.name||hero.heroId),0,230,725,48,27,parchmentDark);
        const shift=(d:number)=>{
            const eligible=this.heroes.filter(h=>!this.equipTargetId ||
              (this.selectedEquipmentId?equipmentAllowsHeroRH(equipmentTemplateRH((this.options.equipmentItems?.()||[]).find(e=>e.instanceId===this.selectedEquipmentId)?.templateId||
                    'rh.equipment.earring'),h.heroId):true));
            const pool=eligible.length?eligible:this.heroes;
            const current=Math.max(0,pool.findIndex(h=>h.instanceId===this.equipTargetId));
            this.equipTargetId=pool[(current+d+pool.length)%pool.length]?.instanceId||null;this.equipmentPickerPage=0;this.render();
        };
        if(this.tab==='bag'){
            this.contentButton('EquipmentTargetPrevious','‹',-335,174,48,40,()=>shift(-1));
            this.contentLabel('EquipmentTargetName','装配目标：'+(details[hero.heroId]?.name||hero.heroId),0,174,505,42,21,parchmentDark);
            this.contentButton('EquipmentTargetNext','›',335,174,48,40,()=>shift(1));
        }
        const available=this.tab==='bag' && this.selectedEquipmentId ?
            items.filter(e=>e.instanceId===this.selectedEquipmentId) : items;
        if(!available.length)this.contentLabel('EquipmentNoCandidates','该英雄没有可用的此类装备',0,30,640,60,22,parchmentDark);
        available.slice(this.equipmentPickerPage*5,this.equipmentPickerPage*5+5).forEach((e,i)=>{
            const y=112-i*60;
            this.contentButton('EquipmentChoice_'+i, equipmentTemplateRH(e.templateId).name+'  #'+e.instanceId.split('.').slice(-1)[0]+'  Lv.'+e.level+' +'+e.enhancementLevel,
                -22,y,630,53,()=>{
                    this.performAction(()=>this.options.equipEquipment?.(e.instanceId,hero.instanceId),'已装备 '+equipmentTemplateRH(e.templateId).name);
                    if(this.message.startsWith('已装备')){this.equipmentSlotPicker=null;this.equipTargetId=null;this.render();}
                });
        });
        const equipPages=Math.max(1,Math.ceil(available.length/5));
        if(this.equipmentPickerPage>0)this.contentButton('EquipmentPickerPrev','上一页',-332,-144,92,36,()=>{
            this.equipmentPickerPage--;this.render();
        });
        if(this.equipmentPickerPage+1<equipPages)this.contentButton('EquipmentPickerNext','下一页',332,-144,92,36,()=>{
            this.equipmentPickerPage++;this.render();
        });
        if(ownerItems.length)this.contentButton('EquipmentPickerRemove','卸下当前装备',-199,-198,206,43,()=>{
            this.performAction(()=>this.options.unequipEquipment?.(ownerItems[0].instanceId),'已卸下装备');
            if(this.message.startsWith('已卸下')){this.equipmentSlotPicker=null;this.equipTargetId=null;this.render();}
        });
        this.contentButton('EquipmentPickerClose','取消',234,-198,182,43,()=>{
            this.equipmentSlotPicker=null;this.equipTargetId=null;this.render();
        });
        this.endContent();
    }
    private renderSkillPicker():void {
        const hero=this.current(),slot=this.skillSlotPicker;
        if(!hero||slot===null)return;
        const equipped=[...(hero.equippedSkillIds||[])];
        const available=(hero.allowedSkillIds||[]).filter(id=>(hero.unlockedSkillIds||[]).includes(id));
        panel(this.root,'SkillPickerShade',0,0,3000,720,new Color(9,10,16,207));
        this.frame('SkillPickerPanel',0,16,700,500,parchment);
        this.beginContent('skillPicker');
        this.contentLabel('SkillPickerTitle',`选择 ${slot+1} 号技能 · 按技能ID授权`,0,218,650,48,27,parchmentDark);
        available.slice(0,6).forEach((id,i)=>{
            const occupied=equipped.indexOf(id);
            this.contentButton('SkillPick_'+i,(skillNames[id]||id)+'  '+(occupied>=0?`[${occupied+1}号槽]`:'[可装配]'),
                0,137-i*58,590,49,()=>{
                    const next=[...equipped];
                    if(occupied>=0 && occupied!==slot){this.message='技能已在其他槽位';this.render();return;}
                    if(slot<next.length)next[slot]=id;
                    else if(slot===next.length)next.push(id);
                    else {this.message='请先装满前面的技能槽';this.render();return;}
                    this.performAction(()=>this.options.setHeroSkills?.(hero.instanceId,next),'技能已装配：'+(skillNames[id]||id));
                    if(this.message.startsWith('技能已装配')){this.skillSlotPicker=null;this.render();}
                },occupied<0 || occupied===slot);
        });
        this.contentButton('SkillPickerUnequip','卸下此槽',-160,-201,170,43,()=>{
            if(slot<equipped.length){equipped.splice(slot,1);
                this.performAction(()=>this.options.setHeroSkills?.(hero.instanceId,equipped),'技能已卸下');}
            this.skillSlotPicker=null;this.render();
        },slot<equipped.length);
        this.contentButton('SkillPickerClose','取消',165,-201,170,43,()=>{this.skillSlotPicker=null;this.render();});
        this.endContent();
    }
    private renderPotionModal():void{
        panel(this.root,'PotionModalShade',0,0,3000,720,new Color(9,10,16,202));
        this.frame('PotionModalPanel',0,15,650,424,parchment);
        this.beginContent('potion');
        this.contentLabel('PotionModalTitle','使用烬魂精露·大',0,171,575,60,30,parchmentDark);
        const hero=this.current();
        this.contentLabel('PotionTargetHero','目标英雄：'+(details[hero?.heroId||'']?.name||'未选择'),0,104,550,44,22,parchmentDark);
        const rotateTarget=(delta:number)=>{
            if(!this.heroes.length)return;
            const index=this.heroes.findIndex(h=>h.instanceId===this.chosenId);
            this.chosenId=this.heroes[(index+delta+this.heroes.length)%this.heroes.length].instanceId;
            this.render();
        };
        this.contentButton('PotionTargetPrevious','‹',-263,106,43,45,()=>rotateTarget(-1));
        this.contentButton('PotionTargetNext','›',263,106,43,45,()=>rotateTarget(1));
        this.contentLabel('PotionEffectAmount',`获得经验  ${this.itemUseCount*100}`,0,50,500,44,27,parchmentDark);
        this.contentButton('PotionDecrement','－',-159,-22,78,64,()=>{
            this.itemUseCount=Math.max(1,this.itemUseCount-1);this.render();
        });
        this.contentLabel('PotionChosenCount',String(this.itemUseCount),0,-24,160,63,31,parchmentDark);
        this.contentButton('PotionIncrement','＋',159,-22,78,64,()=>{
            this.itemUseCount=Math.min(this.options.potionQuantity?.()||1,this.itemUseCount+1);this.render();
        });
        this.contentButton('PotionMax','最大',249,-22,100,64,()=>{
            this.itemUseCount=Math.max(1,this.options.potionQuantity?.()||1);this.render();
        });
        this.contentButton('PotionConfirm','确认使用',135,-120,200,58,()=>{
            if(!hero||!this.options.usePotion)return;
            try{
                const result=this.options.usePotion(hero.instanceId,this.itemUseCount);
                const updated=this.heroes.find(h=>h.instanceId===hero.instanceId);
                this.message=`${details[hero.heroId]?.name||hero.heroId} 获得经验 ${this.itemUseCount*100}，当前 Lv.${result.newLevel}`;
                this.popup=false;
                if(updated && updated.level>hero.level)this.progressModal=this.makeProgress(hero,updated,'level-result');
                this.render();
            }catch(error){this.popup=false;this.message='使用失败：'+this.battleLockedMessage(error);this.render();}
        },!!this.options.usePotion &&!!hero &&hero.level<65 &&(this.options.potionQuantity?.()??0)>=this.itemUseCount);
        this.contentButton('PotionCancel','取消',-134,-120,200,58,()=>{this.popup=false;this.render()});
        this.endContent();
    }
    private renderProgressModal():void {
        const progress=this.progressModal;if(!progress)return;
        const isStar=progress.kind.startsWith('star');
        const isPreview=progress.kind.endsWith('preview');
        panel(this.root,'ProgressModalShade',0,0,3000,720,new Color(9,10,16,211));
        this.frame('ProgressModalPanel',0,12,720,550,parchment);
        this.beginContent('progress');
        const title=isStar?(isPreview?'升星预览':'升星成功'):(isPreview?'等级成长预览':'英雄升级成功');
        this.contentLabel('ProgressTitle',title,0,224,630,56,31,parchmentDark);
        this.contentLabel('ProgressLevel',`等级 Lv.${progress.oldLevel} → Lv.${progress.newLevel}`,
            0,170,610,45,24,parchmentDark);
        if(isStar)this.contentLabel('ProgressStars',`星级 ${'★'.repeat(progress.oldStar)} → ${'★'.repeat(progress.newStar)}`,
            0,129,640,44,23,ST_GOLD);
        this.contentLabel('ProgressStatsHeader','四维属性变化（含当前装备及科技）',0,91,640,38,20,parchmentDark);
        const names=['生命 HP','攻击 ATK','物防 PDEF','魔防 MDEF'];
        names.forEach((name,i)=>{
            const y=49-i*48;
            this.contentLabel('ProgressStatName_'+i,name,-190,y,200,42,21,parchmentDark);
            const before=progress.oldStats?.[i],after=progress.newStats?.[i];
            const delta=before===undefined||after===undefined?'—':`${after-before>=0?'+':''}${after-before}`;
            this.contentLabel('ProgressStatValue_'+i,before===undefined||after===undefined?'—':
                `${before} → ${after}  (${delta})`,145,y,330,42,22,parchmentDark);
        });
        const available=progress.available??0,cost=progress.cost??0;
        const footer=isStar?(isPreview?`洛恩·英魂铭羽：持有 ${available} / 需要 ${cost} 片`:
            `本次消耗英魂铭羽 ${cost} 片，剩余 ${available} 片`):
            isPreview?'预览下一等级的属性变化；经验丹可用于提升等级。':'等级提升已写入全局英雄档案。';
        this.contentLabel('ProgressFootnote',footer,0,-156,645,48,19,parchmentDark);
        if(progress.kind==='star-preview'){
            this.contentButton('ProgressConfirm','确认升星',154,-218,220,54,()=>{
                const before=this.heroes.find(h=>h.instanceId===progress.instanceId);
                if(!before||!this.options.upgradeHeroStar)return;
                try{
                    const result=this.options.upgradeHeroStar(before.instanceId);
                    const after=this.heroes.find(h=>h.instanceId===before.instanceId);
                    if(!after||after.star!==result.newStar)throw Error('STAR_STATE_NOT_REFRESHED');
                    this.progressModal=this.makeProgress(before,after,'star-result',result.consumed,result.remaining);
                    this.message=`洛恩已升至 ${result.newStar} 星，消耗英魂铭羽 ${result.consumed} 片`;
                }catch(e){this.message='升星失败：'+this.battleLockedMessage(e);}
                this.render();
            },available>=cost && !!this.options.upgradeHeroStar);
        }
        this.contentButton('ProgressClose',isPreview?'取消 / 返回':'确定',
            isStar&&isPreview?-150:0,-218,220,54,()=>{this.progressModal=null;this.render();});
        this.endContent();
    }
    destroy():void{this.root.destroy();}
}

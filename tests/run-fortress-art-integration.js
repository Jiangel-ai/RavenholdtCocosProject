/**
 * v0.7 art integration smoke: uses the existing headless cc runtime but switches
 * only the asset-loader branch to success, so both normal/ruin sprites and UI
 * skins can be observed. This is not a Cocos GPU renderer or a visual signoff.
 * Run after `npm run build:fortress-view`.
 */
const assert=require('assert');
const path=require('path');
const fs=require('fs');
const Module=require('module');
const project=path.resolve(__dirname,'..');
const out=path.join(project,'tests','.build-view-run');
const stubPath=path.join(out,'tests','cc-runtime-stub.js');
const baseLoad=Module._load;
Module._load=function(request,parent,isMain){
  if(request==='cc')return baseLoad.call(this,stubPath,parent,isMain);
  return baseLoad.call(this,request,parent,isMain);
};
const cc=require(stubPath);
// 既有 cc-runtime-stub 的声明面冻结；测试在 require 产品适配层之前补充
// Creator 3.8 的 ImageAsset + SpriteFrame.createWithImage 模拟能力。
cc.ImageAsset=class ImageAsset { constructor(){this.width=128;this.height=128;} };
cc.SpriteFrame.createWithImage=(image)=>new cc.SpriteFrame(image.width,image.height);
// Creator 3.8 的填充 Sprite 在旧冻结桩中没有枚举，测试单独补上以断言径向环参数。
cc.Sprite.Type={FILLED:3,SLICED:1};
cc.Sprite.FillType={RADIAL:2};
const originalResourcesLoad=cc.resources.load;
let loadedFrames=0;
cc.resources.load=(resourcePath,ctor,done)=>{
  if(ctor===cc.SpriteFrame){
    assert(resourcePath.startsWith('fortress/art/')&&resourcePath.endsWith('/spriteFrame'));
    done(null,new cc.SpriteFrame(128,128));
    loadedFrames++;
    return;
  }
  originalResourcesLoad(resourcePath,ctor,done);
};
const art=require(path.join(out,'assets/scripts/Fortress/View/FortressArtRuntime.js'));
const nameplates=require(path.join(out,'assets/scripts/Fortress/View/FortressRegionNameplates.js'));
const contracts=require(path.join(out,'assets/scripts/Fortress/FortressContracts.js'));
const hotspots=JSON.parse(fs.readFileSync(path.join(project,'assets/resources/fortress/hotspots.json'),'utf8'));
const projectionModule=require(path.join(out,'assets/scripts/Fortress/Simulation/FortressProjection.js'));
const contentModule=require(path.join(out,'assets/scripts/Fortress/State/FortressContent.js'));
const defaultSnapshot=require(path.join(out,'assets/scripts/Fortress/State/FortressDefaultSnapshot.js'));

let assertions=0;
function check(ok,message){assert(ok,message);assertions++;}
function makeNode(name,w=48,h=48,parent){
  const node=new cc.Node(name);
  node.addComponent(cc.UITransform).setContentSize(w,h);
  parent?.addChild(node);
  return node;
}
function named(node,name){
  if(node.name===name)return node;
  for(const child of node.children){const found=named(child,name);if(found)return found;}
  return null;
}
function spriteOf(node){return node?.getComponent(cc.Sprite)??null;}
const content=contentModule.parseFortressContent(JSON.parse(fs.readFileSync(
  path.join(project,'assets/resources/fortress/fortress_content.json'),'utf8')));
assert(content!==null,'valid content table for real projection coverage');
const time0=1700000000000;
const sample=defaultSnapshot.createDefaultOfflineSnapshot(content,time0);
const q=(id,queueId,finishOffset)=>({
  queueId,taskType:contracts.TASK_TYPE.UPGRADE,queueSlot:queueId-1,buildingId:id,
  targetLevel:2,startedAt:time0,completeAt:time0+finishOffset,status:contracts.BUILD_QUEUE_STATUS.IN_PROGRESS,
  cancelRefundRate:1,resources:{},
});
sample.buildQueue.push(q('PR01',1,600000),q('PR02',2,1200000));
const construction=projectionModule.createFortressProjection(sample,content,hotspots,time0+300000);
const constructionView=construction.regionConstructionVisual('R02');
assert(constructionView&&constructionView.count===2&&constructionView.remainingText==='5m'
  &&Math.abs(constructionView.progress01-0.5)<0.0001,'projection picks earliest task and derives 50% from authoritative times');
assert(construction.regionConstructionVisual('R01')===null,'no phantom construction for unrelated region');
const ending=projectionModule.createFortressProjection(sample,content,hotspots,time0+580000)
  .regionConstructionVisual('R02');
assert(ending&&ending.nearComplete&&ending.remainingText==='<1m','projection near-complete hint stays a visual flag');
const artRoot=makeNode('FortressArtworkRoot',1560,720);
const home=makeNode('FortressHomeRoot',1560,720);
const regionIds=hotspots.regions.map(r=>r.id);
for(const id of regionIds){
  const region=makeNode('region_'+id,500,400,home);
  const graphics=region.addComponent(cc.Graphics);
  graphics.rect(0,0,500,400);graphics.fill();
  makeNode('StateLayer',0,0,region);
  const indicator=makeNode('IndicatorLayer',0,0,region);
  if(id==='R02'){
    makeNode('indicator_storageAtCap',88,32,indicator).addComponent(cc.Label).string='满';
    makeNode('indicator_buildCompleteClaimable',88,32,indicator).addComponent(cc.Label).string='收';
    makeNode('indicator_fold',88,32,indicator).addComponent(cc.Label).string='+1';
  }
  if(id==='R03')makeNode('indicator_idleClaimable',88,32,indicator).addComponent(cc.Label).string='待收';
}
const deco=hotspots.decorations.find(d=>d.id==='D01');
check(deco!==undefined&&deco.interactive===false,'D01 is a noninteractive decoration in hotspots');
const decoPlaceholder=makeNode('deco_D01',deco.visual.w,deco.visual.h,home);
const decoGraphics=decoPlaceholder.addComponent(cc.Graphics);
decoGraphics.rect(-deco.visual.w/2,-deco.visual.h/2,deco.visual.w,deco.visual.h);decoGraphics.fill();
const chrome=makeNode('ChromeLayer',1560,720,home);
makeNode('chrome_topbar_bg',1196,88,chrome).addComponent(cc.Graphics);
makeNode('chrome_avatar',96,96,chrome).addComponent(cc.Graphics);
makeNode('chrome_level_badge',40,40,chrome).addComponent(cc.Graphics);
for(const slot of hotspots.screenChrome.topBar.resources.concat(hotspots.screenChrome.topBar.reserved)){
  const chip=makeNode('chrome_chip_'+slot.key,slot.w,56,chrome);
  const icon=makeNode('chrome_chip_icon_'+slot.key,32,32,chip);
  makeNode('label',32,32,icon).addComponent(cc.Label).string=slot.iconGlyph;
  makeNode('label',68,56,chip).addComponent(cc.Label).string='123/456';
}
for(const entry of hotspots.meta.constraints.dockHitAreas.entries){
  const dock=makeNode('dock_'+entry.id,entry.w,88,home);
  makeNode('icon_band',entry.w,40,dock).addComponent(cc.Graphics);
  makeNode('label',entry.w,22,dock).addComponent(cc.Label).string=entry.id;
}
const rail=makeNode('chrome_rail_items',56,504,chrome);
const item=makeNode('chrome_rail_activity',56,56,rail);
makeNode('label',56,56,item).addComponent(cc.Label).string='活动';
const mainQuestItem=makeNode('chrome_rail_mainQuest',56,56,rail);
makeNode('label',56,56,mainQuestItem).addComponent(cc.Label).string='主线';
const sideQuestItem=makeNode('chrome_rail_sideQuest',56,56,rail);
makeNode('label',56,56,sideQuestItem).addComponent(cc.Label).string='支线';

const unlockedKey=contracts.REGION_L1_RESOLVE_CHAIN[1];
const lockedKey=contracts.REGION_L1_RESOLVE_CHAIN[0];
const locked=new Set();
const statusByRegion=new Map();
const levelByRegion=new Map();
const l2ByRegion=new Map([
  ['R02',['storageAtCap','buildCompleteClaimable']],
  ['R03',['idleClaimable']],
]);
let remainingText='25m';
const projection={
  regionL1Input(id){return {regionId:id};},
  resolveRegionL1(v){return locked.has(v.regionId)?lockedKey:(statusByRegion.get(v.regionId)??unlockedKey);},
  regionRows(id){return [{buildingId:'sample_'+id,level:levelByRegion.get(id)??1}];},
  l2Indicators(id){return l2ByRegion.get(id)??[];},
  regionConstructionVisual(id){return {count:2,remainingText,progress01:0.5,nearComplete:false};}
};
const handle=art.attachFortressArtwork(artRoot,home,hotspots,projection);
const layout=JSON.parse(fs.readFileSync(path.join(project,'assets/resources/fortress/fortress_art_layout.json'),'utf8'));
const seamCount=layout.layers.filter(layer=>layer.seam).length;
const extraCount=seamCount+layout.effects.length+layout.fogMotion.length;
check(artRoot.children.length===layout.layers.length+regionIds.length+extraCount,
  'all scene layers, five lock swaps, ground seams and moving atmosphere mounted');
for(const id of regionIds){
  check(named(home,'region_'+id).getComponent(cc.Graphics).ops.length===0,'sprite loading removes '+id+' fill');
  const normal=artRoot.children.find(n=>n.name.startsWith('region_')&&n.name.endsWith('_normal')&&n.name.includes(id.toLowerCase().slice(1)))??null;
  // Normal art is present; scene naming comes from layout, not from hotspot id.
  check(artRoot.children.filter(n=>n.name.endsWith('_normal')).every(n=>spriteOf(n)?.spriteFrame!==null),'all normal sprites bound');
}
const statue=named(artRoot,'deco_statue_D01_normal');
check(statue!==null&&spriteOf(statue).spriteFrame!==null,'D01 statue PNG loaded as scene sprite');
check(decoGraphics.ops.length===0,'successfully loaded D01 clears the solid gray placeholder');
check(statue.getComponent(cc.UITransform).contentSize.width===176
  &&statue.getComponent(cc.UITransform).contentSize.height===98,'D01 preserves original 176x98 aspect');
check(Math.abs(statue.getPosition().x-(deco.visual.x+deco.visual.w/2-hotspots.meta.frames.fullCanvas.w/2))<0.001,
  'D01 centered within documented visual slot');
check(Math.abs(statue.getPosition().y-statue.getComponent(cc.UITransform).contentSize.height/2
  -(hotspots.meta.frames.fullCanvas.h/2-deco.groundY))<0.001,'D01 bottom anchored to design groundY');
check(artRoot.children.indexOf(statue)>artRoot.children.indexOf(named(artRoot,'region_core_normal'))
  &&artRoot.children.indexOf(statue)<artRoot.children.indexOf(named(artRoot,'tree_left_normal')),
  'D01 is in front of the core, behind foreground scenery');
check(decoPlaceholder.getComponent(cc.Button)===null,'D01 adds no clickable button');
const r02State=named(named(home,'region_R02'),'StateLayer');
const r02L2=named(named(home,'region_R02'),'FortressIndicatorArtwork');
check(named(r02State,'ArtL1_BUILDING').active===true,'building region displays its own L1 state art');
check(named(named(r02State,'ArtL1_BUILDING'),'BuildRemaining').getComponent(cc.Label).string==='25m',
  'building ring countdown uses projected remaining time');
check(named(named(r02State,'ArtL1_BUILDING'),'BuildCount').getComponent(cc.Label).string==='×2',
  'multi-task region displays one ring with count badge');
const radial=spriteOf(named(r02State,'BuildRingProgress'));
check(radial.type===cc.Sprite.Type.FILLED&&radial.fillType===cc.Sprite.FillType.RADIAL
  &&Math.abs(radial.fillRange+0.5)<0.0001,'build ring is real clockwise radial fill from projection');
check(named(r02L2,'ArtL2_storageAtCap')===null&&named(r02L2,'ArtL2_buildCompleteClaimable')===null,
  'legacy separate warehouse/claim badges removed in favor of one status dot');
check(named(r02L2,'ArtL2_CompletePulse')!==null,
  'claimable upgrade has a persistent independent L2 completion glow');
for(const id of regionIds){
  const status=named(named(home,'region_'+id),'StateLayer');
  const frame=named(status,'RegionNameFrame');
  const dot=named(status,'RegionPendingDot');
  check(frame!==null&&frame.getComponent(cc.UITransform).contentSize.width===166,
    'permanently mounted fixed-size nameplate in region '+id);
  check(dot!==null&&dot.active===(id==='R02'||id==='R03'),
    'green pending dot is exclusively projected for region '+id);
}
for(const def of hotspots.regions){
  const [x,y,w,h]=nameplates.regionNameplateRect(def);
  check(x>=140&&x+w<=1420&&y>=88&&y+h<=604,
    'fixed nameplate '+def.id+' fits both 1280 and 1560 visible safe bands');
  check(x>=def.hit.x&&x+w<=def.hit.x+def.hit.w&&y>=def.hit.y&&y+h<=def.hit.y+def.hit.h,
    'fixed nameplate '+def.id+' remains within its own unchanged hotspot');
}
check(nameplates.regionDisplayName(hotspots.regions[0])==='主城区',
  'core region receives required human-facing 主城区 label');
const r02Light=named(r02State,'ArtResidentLight');
const r02Pool=named(r02Light,'LightPool');
const r02Flash=named(r02Light,'UpgradeFlash');
const r02Beam=named(r02Light,'UpgradeBeam');
const r02Ring=named(r02Light,'UpgradeEmberRing');
check(r02Pool!==null&&r02Pool.getComponent(cc.UIOpacity).opacity>0,
  'existing building level produces a warm resident light without modifying the building sprite');
check(!r02Flash.active&&!r02Beam.active&&!r02Ring.active,
  'initial projection and claimable L2 do not trigger upgrade completion light');
const pulse=named(r02L2,'ArtL2_CompletePulse');
const r03Frame=named(named(named(home,'region_R03'),'StateLayer'),'RegionNameFrame');
const r03FramePosition={...r03Frame.getPosition()};
handle.tick(1);
check(r03Frame.getPosition().x===r03FramePosition.x&&r03Frame.getPosition().y===r03FramePosition.y,
  'region nameplate frame remains stationary across animation ticks');
check(pulse.getComponent(cc.UIOpacity).opacity>0&&pulse.active,
  'finished upgrade glow persists after initial 0.8s pulse');
check(named(named(home,'region_R03'),'FortressIndicatorArtwork').children.every(n=>n.name!=='ArtL2_idleClaimable'),
  'idleClaimable no longer creates a floating frame independent of its text');
statusByRegion.set('R02',contracts.REGION_L1_RESOLVE_CHAIN[2]);
handle.syncHome(projection);
check(named(r02State,'ArtL1_UPGRADABLE').active===true&&!named(r02State,'ArtL1_BUILDING').active,
  'upgradable marker replaces construction ring, not layered over it');
statusByRegion.set('R01',contracts.REGION_L1_RESOLVE_CHAIN[2]);
handle.syncHome(projection);
check(named(named(named(home,'region_R01'),'StateLayer'),'RegionPendingDot').active,
  'upgradable action without L2 resource claim also enables its green dot');
statusByRegion.delete('R01');
handle.syncHome(projection);
check(!named(named(named(home,'region_R01'),'StateLayer'),'RegionPendingDot').active,
  'upgradable action cleared with no L2 claim immediately hides its green dot');
statusByRegion.set('R02',contracts.REGION_L1_RESOLVE_CHAIN[3]);
handle.syncHome(projection);
check(named(r02State,'ArtL1_MAXED').active===true&&spriteOf(named(r02State,'MaxCornerFrame')).spriteFrame!==null,
  'maxed region renders its gold corner frame');
// 文档 F.3：只在服务端等级权威递增后升级，单纯 BUILDING→CLAIMABLE 不提前亮灯。
handle.syncHome(projection);
check(!r02Flash.active,'a state-only sync does not fake a completed upgrade');
levelByRegion.set('R02',2);
handle.syncHome(projection);
check(r02Flash.active&&r02Beam.active&&r02Ring.active,
  'authoritative building-level increment starts flash, beam and ember ring');
const lightStart=r02Pool.getComponent(cc.UIOpacity).opacity;
handle.tick(0.25);
check(r02Pool.getComponent(cc.UIOpacity).opacity>=lightStart,
  'resident warm light interpolates only after confirmed upgrade');
for(let i=0;i<5;i++)handle.tick(0.25);
check(!r02Flash.active&&!r02Beam.active&&!r02Ring.active,
  '1.2-second upgrade animation releases temporary FX and leaves resident light');
check(r02Pool.getScale().x>1,
  'higher building stage expands resident light radius');
handle.syncHome(projection);
check(!r02Flash.active,'same authoritative level does not replay upgrade on projection refresh');
locked.add('R02');
handle.syncHome(projection);
check(named(r02State,'ArtL1_LOCKED').active===true
  &&spriteOf(named(r02State,'LockedStripes')).spriteFrame!==null,
  'locked state displays striped mask and ruin overlay with real assets');
locked.delete('R02');
statusByRegion.delete('R02');
remainingText='<1m';
handle.syncHome(projection);
check(named(artRoot,'UnlockRavenL_R02_1')!==null,
  'locked-to-unlocked state transition starts region-scoped ravens and fog');
check(named(artRoot,'region_prod_locked').active===true
  &&named(artRoot,'region_prod_normal').active===true,
  'region normal and ruin overlap during unlock crossfade without changing hotspots');
for(let i=0;i<8;i++)handle.tick(0.25);
check(named(artRoot,'UnlockRavenL_R02_1')===null
  &&!named(artRoot,'region_prod_locked').active,
  '1.8-second unlock effect cleans its sprites and leaves the confirmed normal building');
check(named(named(r02State,'ArtL1_BUILDING'),'BuildRemaining').getComponent(cc.Label).string==='<1m',
  'construction countdown refreshes without duplicating visual nodes');
const changingProjection={...projection,regionConstructionVisual(){return {
  count:1,remainingText:'12m',progress01:0.75,nearComplete:false,
}}};
handle.tick(0.2,changingProjection);
check(named(named(r02State,'ArtL1_BUILDING'),'BuildRemaining').getComponent(cc.Label).string==='12m'
  &&Math.abs(radial.fillRange+0.75)<0.0001,
  'per-second HomeView projection updates ring without modifying snapshot');
const r02Indicators=named(named(home,'region_R02'),'IndicatorLayer');
r02Indicators.destroyAllChildren(); // simulate authoritative claim: HomeView removed L2 in its rebuild
l2ByRegion.delete('R02');
handle.syncHome(changingProjection);
check(!pulse.active&&!named(r02State,'RegionPendingDot').active,
  'claim/collection response hides pulse and green pending dot immediately');
check(named(chrome,'chrome_topbar_bg').children.some(n=>spriteOf(n)?.spriteFrame!==null),'top bar skin bound');
const glyph= named(chrome,'chrome_chip_icon_wood').children.find(n=>n.name==='label').getComponent(cc.Label);
check(glyph.string==='','data glyph replaced only after real frame success');
check(named(chrome,'chrome_chip_wood').children.find(n=>n.name==='label').getComponent(cc.Label).fontSize===18,
  'HUD numeric labels use compact art font metrics');
check(named(chrome,'chrome_chip_wood').children.find(n=>n.name==='label').getComponent(cc.Label).overflow===cc.Label.Overflow.SHRINK,
  'HUD numeric overflow shrinks single-line values');
check(named(home,'dock_queue').children.find(n=>n.name==='label').getComponent(cc.Label).fontSize===16,
  'dock labels do not inherit Creator default large font');
const dockIcon=named(home,'dock_queue').children.find(n=>n.name==='icon_band').children.find(n=>n.name==='DockArtIcon');
check(dockIcon.getComponent(cc.UITransform).contentSize.width===40,'dock icon has square unstretched 40px visual bounds');
check(spriteOf(named(dockIcon,'ArtSkin')).spriteFrame!==null,'independent dock icon image loaded');
check(named(item,'RailArtIcon')!==null,'rail icon slot filled');
check(named(item,'RailArtIcon').getComponent(cc.UITransform).contentSize.width===30,'left rail icon fits alongside label');
check(item.children.find(n=>n.name==='label').getComponent(cc.Label).fontSize===13,'left rail labels fit compact width');
check(named(mainQuestItem,'RailArtIcon')!==null,'camelCase mainQuest icon filled');
check(named(sideQuestItem,'RailArtIcon')!==null,'camelCase sideQuest icon filled');

for(const def of layout.layers.filter(layer=>layer.seam)){
  check(named(artRoot,def.id+'_ground_seam')!==null,'contact shadow mounted for '+def.id);
  check(artRoot.children.indexOf(named(artRoot,def.id+'_ground_seam'))<artRoot.children.indexOf(named(artRoot,def.id+'_normal')),
    'contact shadow behind building '+def.id);
}
for(const def of layout.effects){
  check(spriteOf(named(artRoot,'atmosphere_'+def.id)).spriteFrame!==null,'first animation frame visible '+def.id);
}
const bird=named(artRoot,'atmosphere_raven_near');
const initialBirdFrame=spriteOf(bird).spriteFrame;
const initialBirdX=bird.getPosition().x;
const fogNode=named(artRoot,'fog_near_a_normal');
const fogTwin=named(artRoot,'atmosphere_fog_near_a_tile');
const initialFogX=fogNode.getPosition().x;
handle.tick(0.2);
check(spriteOf(bird).spriteFrame!==initialBirdFrame,'raven flap frame advanced with visual dt');
check(bird.getPosition().x>initialBirdX,'raven travels across sky');
check(fogNode.getPosition().x<initialFogX,'near mist drifts left');
check(Math.abs(fogTwin.getPosition().x-fogNode.getPosition().x-layout.layers.find(l=>l.id==='fog_near_a').rect[2])<0.001,
  'fog pair keeps exactly one tile width without a seam');
handle.tick(-1);
check(bird.getPosition().x>initialBirdX,'negative dt does not reverse effects');

locked.add('R02');
handle.syncHome(projection);
check(named(artRoot,'region_prod_normal').active===false,'locked R02 normal art hidden');
check(named(artRoot,'region_prod_locked').active===true,'locked R02 replacement art shown');
locked.clear();
handle.syncHome(projection);
check(named(artRoot,'region_prod_normal').active===true,'unlock restores normal visual');
handle.skipTransitions();
check(!named(artRoot,'region_prod_locked').active
  &&artRoot.children.every(n=>!n.name.startsWith('UnlockPeelEdge_')),
  'skip immediately completes the authoritative unlock and removes transient graphics');
locked.add('R03');
handle.syncHome(projection);
handle.setReducedMotion(true);
const frozenFogX=fogNode.getPosition().x;
handle.tick(0.2);
check(!bird.active&&fogNode.getPosition().x===frozenFogX,
  'reduced-motion setting pauses ambient raven patrol and fog scrolling');
locked.delete('R03');
handle.syncHome(projection);
for(let i=0;i<2;i++)handle.tick(0.2);
check(!artRoot.children.some(n=>n.name.startsWith('UnlockRavenL_R03_')),
  'reduced-motion mode completes unlock as a short 0.3-second crossfade');
levelByRegion.set('R03',2);
handle.syncHome(projection);
handle.tick(0.2);
check(!named(named(named(home,'region_R03'),'StateLayer'),'UpgradeFlash').active
  &&!named(named(named(home,'region_R03'),'StateLayer'),'UpgradeBeam').active,
  'reduced-motion mode finishes upgrade with a 0.2-second flash and no beam');
handle.setReducedMotion(false);
handle.tick(0.2);
check(bird.active&&fogNode.getPosition().x!==frozenFogX,
  'disabling reduced motion resumes existing atmospheric visual nodes');
statusByRegion.set('R02',contracts.REGION_L1_RESOLVE_CHAIN[3]);
levelByRegion.set('R02',5);
handle.syncHome(projection);
handle.skipTransitions();
check(named(r02Light,'LightCrown').getComponent(cc.UIOpacity).opacity>0
  &&named(r02Light,'LightColumn').getComponent(cc.UIOpacity).opacity>0,
  'stage-five steady art includes level-four rim light and max-stage vertical ember column');

const list=makeNode('RegionListView_R02',640,542);
const row=makeNode('row',640,56,list);
const thumb=makeNode('thumb_PR01',40,40,row);
thumb.addComponent(cc.Graphics);
handle.skinRegionList(list);
check(named(list,'ArtSkin')!==null,'list panel frame attached');
check(named(thumb,'ArtSkin')!==null,'building-specific thumbnail attached');
check(spriteOf(named(thumb,'ArtSkin')).spriteFrame!==null,'building thumbnail frame loaded');
thumb.name='thumb_PR02';
handle.skinRegionList(list);
check(spriteOf(named(thumb,'ArtSkin')).spriteFrame!==null,'recycled list row skin swapped');

const detail=makeNode('BuildingDetail_PR03',1560,720);
const panel=makeNode('detail_panel',1024,384,detail);
makeNode('panel_bg',1024,384,panel);
makeNode('panel_header',1024,64,panel);
makeNode('detail_thumb',40,40,panel);
handle.skinBuildingDetail(detail);
check(named(panel,'panel_bg').children.some(n=>spriteOf(n)?.spriteFrame!==null),'detail frame loaded');
check(named(panel,'detail_thumb').children.some(n=>spriteOf(n)?.spriteFrame!==null),'detail icon loaded');
check(loadedFrames>=layout.layers.length+16+24,'Cocos-style SpriteFrame and derived flipbook loads exercised');
handle.destroy();
check(artRoot.children.length===0,'art root cleaned on destroy');

// 第二条路径：故意让 /spriteFrame 子资产全部不存在，而 PNG ImageAsset 本体可读。
// 这是 Windows Creator 截图暴露的真实回归场景，必须模拟验证以防再次只看到色块。
let failedNative=0,loadedImages=0;
cc.resources.load=(resourcePath,ctor,done)=>{
  if(ctor===cc.SpriteFrame){failedNative++;done(new Error('image has no spriteFrame subasset'),null);return;}
  if(ctor===cc.ImageAsset){
    check(resourcePath.startsWith('fortress/art/')&&!resourcePath.endsWith('/spriteFrame'),
      'ImageAsset uses raw image resource path');
    loadedImages++;done(null,new cc.ImageAsset());return;
  }
  originalResourcesLoad(resourcePath,ctor,done);
};
const artRoot2=makeNode('ArtFallbackTest',1560,720);
const home2=makeNode('HomeFallbackTest',1560,720);
for(const id of regionIds){
  const node=makeNode('region_'+id,500,400,home2);
  const g=node.addComponent(cc.Graphics);g.rect(0,0,500,400);g.fill();
  makeNode('StateLayer',0,0,node);
  makeNode('IndicatorLayer',0,0,node);
}
const deco2=makeNode('deco_D01',deco.visual.w,deco.visual.h,home2);
const decoGraphics2=deco2.addComponent(cc.Graphics);
decoGraphics2.rect(0,0,deco.visual.w,deco.visual.h);decoGraphics2.fill();
const chrome2=makeNode('ChromeLayer',1560,720,home2);
makeNode('chrome_topbar_bg',1196,88,chrome2);
const fallback=art.attachFortressArtwork(artRoot2,home2,hotspots,projection);
check(failedNative===1,'after first fallback success, next PNGs directly request ImageAsset');
check(loadedImages>=layout.layers.length,'all scene textures loaded from raw PNG assets');
check(named(artRoot2,'atmosphere_raven_near').getComponent(cc.Sprite).spriteFrame!==null,
  'raw ImageAsset fallback also feeds flipbook frames');
check(named(artRoot2,'deco_statue_D01_normal').getComponent(cc.Sprite).spriteFrame!==null,
  'D01 also loads through raw ImageAsset fallback');
check(spriteOf(named(home2,'UpgradeMark')).spriteFrame!==null
  &&spriteOf(named(home2,'BuildRingProgress')).spriteFrame!==null,
  'raw ImageAsset fallback also supplies L1 upgradable and construction overlay sprites');
check(spriteOf(named(home2,'RegionNameFrame')).spriteFrame!==null,
  'raw ImageAsset fallback loads five stationary region nameplate frames');
check(decoGraphics2.ops.length===0,'ImageAsset fallback clears D01 placeholder');
check(named(artRoot2,'region_prod_normal').getComponent(cc.Sprite).spriteFrame!==null,
  'raw ImageAsset converted to visible region SpriteFrame');
check(named(home2,'region_R02').getComponent(cc.Graphics).ops.length===0,
  'ImageAsset fallback clears colored region placeholder');
check(named(chrome2,'chrome_topbar_bg').children.some(n=>spriteOf(n)?.spriteFrame!==null),
  'ImageAsset fallback also skins HUD');
fallback.destroy();
check(artRoot2.children.length===0,'fallback controller cleaned');
cc.resources.load=originalResourcesLoad;
process.stdout.write(`FORTRESS_ART_SMOKE_OK ${assertions} (native=${loadedFrames}, imageFallback=${loadedImages})\n`);

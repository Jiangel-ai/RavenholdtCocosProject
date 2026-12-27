/** Phase 4C2B: same actor depth tree, delayed native mount and map redraw ownership. Headless only. */
const assert=require('node:assert/strict'),path=require('path'),Module=require('module');
const compiled=path.join(__dirname,'.build-view-run'),stub=path.join(compiled,'tests/cc-runtime-stub.js');
const oldLoad=Module._load;Module._load=function(n,...a){return oldLoad.call(this,n==='cc'?stub:n,...a)};
const cc=require(stub),load=r=>require(path.join(compiled,'assets/scripts',r));
const {V11TacticalBattleView}=load('BattleView/V11TacticalBattleView.js');
const {TacticalPlaytestControllerV11}=load('Battle/Engine/V11/TacticalPlaytestController.js');
const {TacticalUIFactory}=load('BattleView/common/TacticalUIFactory.js');
const {actorArtGeometry}=load('BattleView/presentation/GothicBattleArt.js');
let n=0;const ok=(v,m)=>{assert.ok(v,m);n++},eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++};
cc.Widget.prototype.updateAlignment=function(){};
const orig=TacticalUIFactory.prototype.node;TacticalUIFactory.prototype.node=function(name,parent,w,h){const x=orig.call(this,name,parent,w,h);if(!parent.children.includes(x))parent.addChild(x);return x};
class FakeSkeleton extends cc.Component {paused=false;timeScale=1;calls=[];findAnimation(n){return ['idle','walk','attack','death'].includes(n)}setAnimation(t,n,l){this.calls.push([n,l]);return {}}}
class FakeData{refs=0;addRef(){this.refs++}decRef(){this.refs--}}
cc.sp={Skeleton:FakeSkeleton,SkeletonData:FakeData};
const registry={version:1,characters:[{id:'lorn',legacyPortraits:['ravenholdt/portraits/lorn'],slots:{battle:{kind:'spine',model:'test/lorn.json',motions:{idle:'idle',move:'walk',attack_heavy:'attack',death:'death'}}}}]};
const originalResourceLoad=cc.resources.load;let pending=[],loadCount=0;const asset=new FakeData();
cc.resources.load=(p,ctor,cb)=>{if(p==='story/character_presentations'){cb(null,new cc.JsonAsset(registry));return;}if(ctor===FakeData){loadCount++;pending.push(cb);return;}return originalResourceLoad.call(cc.resources,p,ctor,cb);};
cc.director.__setScene(new cc.Node('Scene'));
const pack=JSON.parse(JSON.stringify(require('../assets/resources/v11packs/story-battles.json'))),host=new TacticalPlaytestControllerV11(pack,'story.0-1');host.startBattle();
const snapshot=host.save(),view=new V11TacticalBattleView(()=>{},()=>{},()=>{});view.bind(host);
const hero='story.0-1.lorn',tokenName='V11TacticalUnit_'+hero,nativeName='BattleSpineActor_'+hero;
const content=()=>view.mapView.actorDepthHost,find=name=>content().children.find(x=>x.name===name);
const body=()=>find(tokenName).children.find(x=>x.name==='UnitStaticBody');
const byName=()=>content().children.filter(x=>x.name.startsWith('V11TacticalUnit_')||x.name.startsWith('BattleSpineActor_')).map(x=>x.name);
const staticOrder=()=>content().children.filter(x=>x.name.startsWith('V11TacticalUnit_')).map(x=>x.getPosition().y);
function sorted(){const ys=staticOrder();ok(ys.every((y,i)=>!i||ys[i-1]>=y),'back-to-front static token order');}
function checkPair(){const info=find('BattleWorldInfo'),row=info.children.find(x=>x.name==='V11UnitWorldInfo_'+hero);eq(content().children.at(-1),info,'WorldInfo above all actors and rain');eq(row.getPosition(),find(tokenName).getPosition(),'WorldInfo tracks actor position');ok(!find(tokenName).children.some(x=>x.name==='V11HpBarBg'),'health not nested in actor');const names=byName();eq(names.indexOf(nativeName)+1,names.indexOf(tokenName),'native body immediately behind own token');ok(find(nativeName).parent===content(),'same actual render tree');ok(!body().active,'static body hidden only when mounted');ok(find('BattleWorldInfo').children.find(x=>x.name==='V11UnitWorldInfo_'+hero).children.some(x=>x.name==='V11HpBarBg'&&x.active),'HP stays visible');}
eq(loadCount,1,'one native load');ok(body().active,'pending native uses static');sorted();
pending.shift()(null,asset); // Native resource callback: (error, asset).
const node=find(nativeName);ok(node,'native mounted into current content without next tick');eq(asset.refs,1);checkPair();sorted();
const sk=node.getComponent(FakeSkeleton);ok(view.motionRegistry.play(hero,'move'),'motion started');eq(sk.calls.at(-1),['walk',true]);
const oldContent=content();view.render();ok(content()!==oldContent,'map redraw replaced content');ok(!view.mapLayer.children.includes(oldContent),'old content removed');eq(find(nativeName),node,'same Skeleton node retained across full redraw');eq(node.getComponent(FakeSkeleton),sk);eq(sk.calls.at(-1),['walk',true],'redraw did not restart animation');eq(asset.refs,1,'no additional ref');eq(loadCount,1,'no repeated load');checkPair();
view.mapView.setPan(37,-21);view.tick(0);const token=find(tokenName),p=node.getPosition(),t=token.getPosition();eq(p.x,t.x,'native and static same local x after pan');ok(Math.abs(p.y-t.y-actorArtGeometry(view.mapView.presentationCell).footY)<1e-7,'feet share local anchor after pan');checkPair();
const other=content().children.find(x=>x.name.startsWith('V11TacticalUnit_')&&x.name!==tokenName);ok(other,'other static actor exists');
view.mapView.setPresentationPositionResolver((id,fallback)=>id===hero?{x:1,y:-1}:fallback);view.mapView.refreshPresentationPositions();view.syncBattleActorDepth();checkPair();sorted();eq(byName()[0],nativeName,'backmost native comes first');
view.mapView.setPresentationPositionResolver((id,fallback)=>id===hero?{x:1,y:99}:fallback);view.mapView.refreshPresentationPositions();view.syncBattleActorDepth();checkPair();sorted();eq(byName().at(-1),tokenName,'frontmost actor comes last');
const rain=content().children.find(x=>x.name==='StoryVisualRain');if(rain)ok(content().children.indexOf(rain)>content().children.indexOf(find(tokenName)),'weather remains above actors');
eq(host.save(),snapshot,'mount, depth order and pan do not write battle state');
view.destroy();eq(asset.refs,0,'disposed retained asset once');ok(!node.isValid,'native node destroyed');
// Exercise the real-API branch of sibling ordering via a headless emulation.
cc.Node.prototype.setSiblingIndex=function(i){const p=this.parent;if(!p)return;const at=p.children.indexOf(this);if(at<0)return;p.children.splice(at,1);p.children.splice(i,0,this);};
cc.Node.prototype.setParent=function(p){p.addChild(this);};
// Redraw while asset is still loading: stale map content must not receive the callback.
cc.director.__setScene(new cc.Node('Scene'));const h2=new TacticalPlaytestControllerV11(pack,'story.0-1');h2.startBattle();const v2=new V11TacticalBattleView(()=>{},()=>{},()=>{});v2.bind(h2);const abandoned=v2.mapView.actorDepthHost;v2.render();ok(!v2.mapLayer.children.includes(abandoned),'old pending host removed');pending.shift()(null,asset);const current=v2.mapView.actorDepthHost;ok(current.children.some(x=>x.name===nativeName),'delayed model mounts in new map');eq(asset.refs,1);const pendingNode=current.children.find(x=>x.name===nativeName);const ordered=current.children.map(x=>x.name);eq(ordered.indexOf(nativeName)+1,ordered.indexOf(tokenName),'native sibling API order');v2.render();ok(v2.mapView.actorDepthHost.children.includes(pendingNode),'native setParent API preserves model');v2.destroy();eq(asset.refs,0);
// Scene exit before callback: no resurrected native model or reference.
cc.director.__setScene(new cc.Node('Scene'));const h3=new TacticalPlaytestControllerV11(pack,'story.0-1');h3.startBattle();const v3=new V11TacticalBattleView(()=>{},()=>{},()=>{});v3.bind(h3);v3.destroy();pending.shift()(null,asset);eq(asset.refs,0,'late callback after destroy ignored');
cc.resources.load=originalResourceLoad;console.log('BATTLE_PHASE4C2B_OK assertions='+n+' (mixed native fake + static map, not GPU)');

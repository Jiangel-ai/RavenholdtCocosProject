/** Actual staged PNG/rig bytes, production mount/cache/map visibility methods, Cocos stub only. */
const assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),Module=require('module');
const build=path.join(__dirname,'.build-view-run'),stub=path.join(build,'tests/cc-runtime-stub.js'),original=Module._load;
Module._load=function(n,...a){return original.call(this,n==='cc'?stub:n,...a)};
const cc=require(stub),load=p=>require(path.join(build,'assets/scripts/BattleView',p));
const art=load('presentation/GothicBattleArt.js'),{CocosBattleSpineActors}=load('presentation/CocosBattleSpineActors.js'),{BattleMotionRegistry}=load('presentation/BattleMotionRegistry.js'),{BattleSpineMotionAdapter}=load('presentation/BattleSpineMotionAdapter.js'),{TacticalMapView}=load('map/TacticalMapView.js'),{V11TacticalBattleView}=load('V11TacticalBattleView.js');
const manifest=JSON.parse(fs.readFileSync('tools/battle-assets/candidates/DEV1207-integration/registration_manifest.json')),rootPath=path.resolve('assets/resources');
let assertions=0;const eq=(a,b,msg)=>{assert.deepEqual(a,b,msg);assertions++},ok=(a,msg)=>{assert.ok(a,msg);assertions++};
const rows=manifest.actors.map((a,i)=>({templateId:'fixture.dev1214.'+a.actor,actorId:a.actor,initialFacing:i%2?-1:1,conceptApproved:true,visualApproved:true,creatorImported:true,deathGroundingApproved:true}));
eq(art.NEW_ACTOR_ART_BINDINGS.length,0);art.NEW_ACTOR_ART_BINDINGS=rows;
const oldLoad=cc.resources.load,frames=new Map(),requests=[];let delay=false,missing='';
cc.resources.load=function(p,c,cb){
 if(c===cc.JsonAsset&&p.includes('battle-cutout')){let data;try{data=new cc.JsonAsset(JSON.parse(fs.readFileSync(path.join(rootPath,p+'.json'))));}catch(e){return cb(e,null);}return cb(null,data);}
 if(c!==cc.SpriteFrame)return oldLoad.call(this,p,c,cb);
 const fpath=path.join(rootPath,p.replace(/\/spriteFrame$/,'')+'.png');if(p===missing||!fs.existsSync(fpath))return cb(Error('missing'),null);
 let f=frames.get(p);if(!f){const b=fs.readFileSync(fpath);f=new cc.SpriteFrame(b.readUInt32BE(16),b.readUInt32BE(20));f.refs=0;f.addRef=()=>f.refs++;f.decRef=()=>{f.refs--;ok(f.refs>=0,'reference underflow')};frames.set(p,f);}
 if(delay&&p.includes('battle-cutout'))requests.push(()=>cb(null,f));else cb(null,f);
};
const model={phase:'battle',units:rows.map((r,i)=>({unitId:r.actorId,templateId:r.templateId+'__story__fixture',hp:10,position:{x:i%7,y:Math.floor(i/7)}}))};
const originalModel=JSON.stringify(model),root=new cc.Node('persistent'),host=new cc.Node('map'),motion=new BattleMotionRegistry(),actors=new CocosBattleSpineActors(root,(id,s,m,release)=>motion.register(id,new BattleSpineMotionAdapter(s,m,release)),null),map=new TacticalMapView(null),cache=new art.BattleArtCache();
map.content=host;map.projection={cx:0,cy:0,cell:128,width:7,height:4};const refresh=()=>{map.syncNativeVisibility(id=>actors.hasMounted(id),id=>actors.registeredFacing(id));map.sortMixedActorDepth(actors.depthRows());};
const locate=u=>({x:12+u.position.x*128,y:34-u.position.y*128}),sync=(m=model,cell=128)=>{actors.sync(m,locate,cell);refresh();};
actors.setDepthHost(host,{x:7,y:11},refresh);
for(const u of model.units){const node=new cc.Node('token_'+u.unitId),body=new cc.Node('UnitStaticBody'),label=new cc.Node('label'),info=new cc.Node('info');host.addChild(node);node.addChild(body);node.addChild(info);body.addChild(label);const geom=art.actorArtGeometry(128);const image=cache.mount(body,'FullBodyDraft',art.battleArtPath('actor',u.unitId),0,geom.y,geom.size,geom.size,undefined,true);ok(image.getComponent(cc.Sprite).spriteFrame);eq(image.getComponent(cc.Sprite).trim,false);map.unitTokens.set(u.unitId,{node,body,info,tile:u.position});}
const frameRefs=()=>[...frames.entries()].filter(([p])=>p.includes('battle-cutout')).reduce((n,[,f])=>n+f.refs,0);
const checkStatic=(mounted,signs)=>{for(const [id,row] of map.unitTokens){eq(row.body.active,!mounted);eq(row.info.active,true);eq(row.body.children.find(n=>n.name==='label').getScale().x,1);eq(row.body.children.find(n=>n.name==='FullBodyDraft').getScale().x,signs.get(id));}};
const signs=new Map(rows.map(r=>[r.actorId,r.initialFacing]));sync();eq(actors.mountedCount,28);checkStatic(true,signs);eq(frameRefs(),489);
for(const u of model.units){actors.face(u.unitId,-1);signs.set(u.unitId,-1);ok(motion.play(u.unitId,'attack'));motion.seekProgress(u.unitId,.6);motion.stop(u.unitId);}
refresh();checkStatic(true,signs);
// Explicit rollback on all 28; no authority writes or retained motion handlers.
actors.setRegisteredCutoutEnabled(false);sync();eq(actors.mountedCount,0);eq(frameRefs(),0);checkStatic(false,signs);ok(actors.diagnostics().every(d=>d.mode==='static'&&d.reason==='registered cutout disabled'));for(const u of model.units)eq(motion.play(u.unitId,'attack'),false);
// Delayed remount leaves static art visible; callback is rejected after rollback.
delay=true;actors.setRegisteredCutoutEnabled(true);sync();eq(actors.mountedCount,0);checkStatic(false,signs);eq(requests.length,489);actors.setRegisteredCutoutEnabled(false);sync();requests.splice(0).forEach(f=>f());eq(actors.mountedCount,0);eq(frameRefs(),0);checkStatic(false,signs);
// Successful asynchronous remount; static stays visible until each last part is ready.
actors.setRegisteredCutoutEnabled(true);sync();eq(actors.mountedCount,0);requests.splice(0).forEach(f=>f());eq(actors.mountedCount,28);eq(frameRefs(),489);checkStatic(true,signs);
for(const u of model.units){const n=actors.depthRows().find(r=>r.id===u.unitId).node,p=locate(u);eq(n.getPosition().x,p.x-7);eq(n.getPosition().y,p.y-11);eq(n.getScale().x,-1);}
// Host redraw and zoom retain actor nodes, root coordinates and facing.
const nodes=new Map(actors.depthRows().map(r=>[r.id,r.node]));eq(root.children.length,0);actors.setDepthHost(null);eq(root.children.length,28);const newHost=new cc.Node('newMap');actors.setDepthHost(newHost,{x:3,y:5},refresh);sync(model,64);for(const r of actors.depthRows()){eq(r.node,nodes.get(r.id));eq(r.node.getScale().x,-.5);eq(r.node.getScale().y,.5);}
// timeout, missing part and re-enable recovery in an isolated actor.
delay=false;actors.setRegisteredCutoutEnabled(false);sync();eq(frameRefs(),0);const one={...model,units:model.units.slice(0,1)},first=manifest.actors[0],rig=JSON.parse(fs.readFileSync(path.join(rootPath,first.model)));missing=first.model.replace('/rig.json','')+'/'+rig.slots[0].name+'/spriteFrame';actors.setRegisteredCutoutEnabled(true);sync(one);eq(actors.mountedCount,0);eq(actors.diagnostics()[0].mode,'static');eq(frameRefs(),0);missing='';actors.setRegisteredCutoutEnabled(false);sync(one);delay=true;actors.setRegisteredCutoutEnabled(true);sync(one);for(let i=0;i<40;i++)actors.tick(.25);eq(actors.diagnostics()[0].mode,'static');requests.splice(0).forEach(f=>f());eq(actors.mountedCount,0);eq(frameRefs(),0);
delay=false;actors.setRegisteredCutoutEnabled(false);sync(one);actors.setRegisteredCutoutEnabled(true);sync(one);eq(actors.mountedCount,1);
// Binding changed with same instance ID: old node is destroyed and new rig is loaded.
const oldNode=actors.depthRows()[0].node;art.NEW_ACTOR_ART_BINDINGS=[{...rows[0],actorId:rows[1].actorId,initialFacing:1}];sync(one);ok(!oldNode.isValid);eq(actors.diagnostics()[0].model,manifest.actors[1].model);eq(actors.registeredFacing(one.units[0].unitId),1);art.NEW_ACTOR_ART_BINDINGS=[];sync(one);eq(actors.mountedCount,0);eq(frameRefs(),0);eq(actors.registeredFacing(one.units[0].unitId),null);
// Legacy role is never disabled by new-character rollback.
const legacy={phase:'battle',units:[{unitId:'legacy',templateId:'story.bandit',hp:10,position:{x:0,y:0}}]};actors.setRegisteredCutoutEnabled(false);sync(legacy);eq(actors.mountedCount,1);eq(actors.registeredFacing('legacy'),null);actors.dispose();eq(frameRefs(),0);eq(root.children.length,0);eq(newHost.children.length,0);cache.dispose();ok([...frames.values()].every(f=>f.refs===0));eq(JSON.stringify(model),originalModel);
// Public view boundary guard: no transition while commands/cues are pending or no actor manager exists.
const guard=V11TacticalBattleView.prototype.setRegisteredActorAnimationEnabled;let toggles=0,syncs=0;const mock={spineActors:{setRegisteredCutoutEnabled(){toggles++}},commandBusy:true,hasPendingPresentation:false,syncBattleActorDepth(){syncs++}};eq(guard.call(mock,false),false);mock.commandBusy=false;mock.hasPendingPresentation=true;eq(guard.call(mock,false),false);mock.hasPendingPresentation=false;eq(guard.call(mock,false),true);eq(toggles,1);eq(syncs,1);mock.spineActors=null;eq(guard.call(mock,true),false);
cc.resources.load=oldLoad;console.log(JSON.stringify({test:'DEV1214_ACTOR_ROLLBACK_OK',actors:28,parts:489,assertions,formalBindings:art.NEW_ACTOR_ART_BINDINGS.length,method:'actual rig/PNG resources; Cocos stub; actual map visibility and art cache methods'}));

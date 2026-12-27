/** All 28 actual staged cutouts; explicitly test-only IDs, never shipped authority. */
const assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),Module=require('module');
const build=path.join(__dirname,'.build-view-run'),stub=path.join(build,'tests/cc-runtime-stub.js'),orig=Module._load;
Module._load=function(n,...a){return orig.call(this,n==='cc'?stub:n,...a)};
const cc=require(stub),load=p=>require(path.join(build,'assets/scripts/BattleView/presentation',p));
const art=load('GothicBattleArt.js'),{cutoutPath,validateCutout}=load('CocosBattleCutout.js'),{CocosBattleSpineActors}=load('CocosBattleSpineActors.js'),{BattleMotionRegistry}=load('BattleMotionRegistry.js'),{BattleSpineMotionAdapter}=load('BattleSpineMotionAdapter.js');
const dir=process.argv[2];if(!dir)throw Error('usage: node tests/run-dev1207-registration.js STAGED_PAYLOAD_DIR');
const manifest=JSON.parse(fs.readFileSync(path.join(dir,'registration_manifest.json'))),actors=manifest.actors,root=path.join(dir,'resources');
let count=0;const eq=(a,b)=>{assert.deepEqual(a,b);count++},ok=a=>{assert.ok(a);count++};
eq(art.NEW_ACTOR_ART_BINDINGS.length,0);eq(art.NEW_ACTOR_ART_IDS,actors.map(a=>a.actor));
const rows=actors.map(a=>({templateId:'fixture.dev1207.'+a.actor,actorId:a.actor,initialFacing:1,conceptApproved:true,visualApproved:true,creatorImported:true}));
const first=rows[0];eq(art.registeredActorArt(first.templateId),null);eq(art.registeredActorArt(first.templateId,[{...first,visualApproved:false}]),null);eq(art.registeredActorArt(first.templateId,[{...first,conceptApproved:false}]),null);eq(art.registeredActorArt(first.templateId,[{...first,creatorImported:false}]),null);eq(art.registeredActorArt(first.templateId,[first,first]),null);eq(art.registeredActorArt('rh.lorn',[{...first,templateId:'rh.lorn'}]),null);eq(art.registeredActorArt(first.templateId,[{...first,actorId:'unknown'}]),null);eq(art.registeredActorArt(first.templateId+'__story__fixture',rows),first);eq(cutoutPath('ravenholdt/battle-cutout-characters/unknown/rig.json'),null);
// Test-only module substitution, default shipped binding stays empty on disk.
art.NEW_ACTOR_ART_BINDINGS=rows;
const oldLoad=cc.resources.load,frames=new Map();let missing='',delayed=null;
cc.resources.load=function(p,c,cb){if(!p.includes('battle-cutout-characters/'))return oldLoad.call(this,p,c,cb);if(c===cc.JsonAsset){try{return cb(null,new cc.JsonAsset(JSON.parse(fs.readFileSync(path.join(root,p+'.json')))));}catch(e){return cb(e,null)}}
 const file=path.join(root,p.replace(/\/spriteFrame$/,'')+'.png');if(p===missing||!fs.existsSync(file))return cb(Error('missing'),null);let f=frames.get(p);if(!f){const b=fs.readFileSync(file);f=new cc.SpriteFrame(b.readUInt32BE(16),b.readUInt32BE(20));f.refs=0;f.addRef=()=>f.refs++;f.decRef=()=>f.refs--;frames.set(p,f);}if(delayed)delayed.push(()=>cb(null,f));else cb(null,f);};
const m={phase:'battle',units:rows.map((r,i)=>({unitId:r.actorId,templateId:r.templateId+'__story__fixture',hp:10}))};
const mk=(model=m)=>{const root=new cc.Node('root'),motion=new BattleMotionRegistry(),a=new CocosBattleSpineActors(root,(id,s,n,release)=>motion.register(id,new BattleSpineMotionAdapter(s,n,release)),null);a.sync(model,()=>({x:12,y:34}),128);return {root,motion,a}};
const all=mk();eq(all.a.mountedCount,28);ok(all.a.diagnostics().every(d=>d.mode==='cutout'));
for(const a of actors){const id=a.actor,r=JSON.parse(fs.readFileSync(path.join(root,a.model)));validateCutout(r,id,Object.keys(r.animations));const n=all.root.children.find(n=>n.name==='BattleCutoutActor_'+id);eq(n.children.length,a.parts);ok(n.children.every(c=>c.getComponent(cc.Sprite)?.spriteFrame));eq(art.unitActorArtId('fixture.dev1207.'+id),id);eq(cutoutPath(a.model),a.model.replace('/rig.json',''));
 for(const motion of Object.keys(r.animations)){ok(all.motion.play(id,motion));all.motion.seekProgress(id,.6);eq(n.getPosition().x,12);all.motion.stop(id);}
 all.a.face(id,-1);eq(n.getScale().x,-1);all.a.face(id,1);eq(n.getScale().x,1);}
all.a.dispose();eq(all.root.children.length,0);ok([...frames.values()].every(f=>f.refs===0));
const one={...m,units:m.units.slice(0,1)},rig=JSON.parse(fs.readFileSync(path.join(root,actors[0].model)));missing=cutoutPath(actors[0].model)+'/'+rig.slots[0].name+'/spriteFrame';const fail=mk(one);eq(fail.a.mountedCount,0);eq(fail.a.diagnostics()[0].mode,'static');fail.a.dispose();missing='';delayed=[];const late=mk(one);eq(late.a.mountedCount,0);late.a.dispose();delayed.forEach(cb=>cb());eq(late.root.children.length,0);ok([...frames.values()].every(f=>f.refs===0));
art.NEW_ACTOR_ART_BINDINGS=[];const off=mk();eq(off.a.mountedCount,0);off.a.dispose();eq(art.unitActorArtId('fixture.dev1207.eli'),'enemy');eq(art.unitActorArtId('rh.elia'),'elia');console.log('DEV1207_REGISTRATION_OK assertions='+count+' (28 staged actors; test-only IDs, Cocos stub)');

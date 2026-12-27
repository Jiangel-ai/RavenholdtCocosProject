/** Minimal DEV1220 UI smoke using real rig/PNG header data and Cocos stub. No native rendering. */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),Module=require('node:module');
assert(fs.existsSync('DEV1220_REVIEW_ONLY.txt'));
const base=path.join(__dirname,'.build-dev1220'),stub=path.join(base,'tests/cc-runtime-stub.js'),cc=require(stub),old=Module._load;
Module._load=function(n,...a){return old.call(this,n==='cc'?stub:n,...a)};
const load=p=>require(path.join(base,'assets/scripts',p));
const {Dev1220ReviewHub}=load('BattleView/presentation/Dev1220ReviewHub.js'),{REVIEW_MOTIONS}=load('BattleView/presentation/Dev1220ActorInspector.js'),{REVIEW_ACTORS}=load('BattleView/presentation/Dev1215ReviewData.js'),{DEV1217_STORY_SCENES}=load('BattleView/presentation/Dev1217LabData.js'),{DEV1220_GROUNDING_PREVIEW}=load('BattleView/presentation/Dev1220ReviewOptions.js');
const art=load('BattleView/presentation/GothicBattleArt.js');assert.equal(art.NEW_ACTOR_ART_BINDINGS.length,0);
cc.Widget.prototype.updateAlignment=function(){}; // Stub has no layout engine; native layout remains user-owned.
cc.Node.prototype.setSiblingIndex=function(i){if(!this.parent)return;const a=this.parent.children;const at=a.indexOf(this);if(at>=0)a.splice(at,1);a.splice(Math.max(0,Math.min(i,a.length)),0,this);};
const {TacticalUIFactory}=load('BattleView/common/TacticalUIFactory.js'),oldNode=TacticalUIFactory.prototype.node;
TacticalUIFactory.prototype.node=function(n,p,w,h){const r=oldNode.call(this,n,p,w,h);if(!p.children.includes(r))p.addChild(r);return r;}; // Cocos parent setter normally inserts the child.
const orig=cc.resources.load,frames=new Map(),queue=[];let delay=false;const pfx='assets/resources/';
cc.resources.load=(p,c,cb)=>{if(delay){queue.push(()=>deliver(p,c,cb));return;}deliver(p,c,cb);};
function deliver(p,c,cb){if(c!==cc.SpriteFrame)return orig(p,c,cb);let f;try{f=frames.get(p);if(!f){const b=fs.readFileSync(pfx+p.replace(/\/spriteFrame$/,'')+'.png');f=new cc.SpriteFrame(b.readUInt32BE(16),b.readUInt32BE(20));f.refs=0;f.addRef=()=>f.refs++;f.decRef=()=>{f.refs--;assert(f.refs>=0);};frames.set(p,f);}}catch(e){cb(e,null);return;}cb(null,f);}
const scene=new cc.Node('Scene'),canvas=new cc.Node('Canvas');scene.addChild(canvas);cc.director.__setScene(scene);canvas.addComponent(cc.UITransform).setContentSize(1280,720);cc.screen.windowSize={width:1280,height:720};cc.view.setDesignResolutionSize(1280,720);
const hub=canvas.addComponent(Dev1220ReviewHub);hub.start();
const find=(n,name)=>n.name===name?n:n.children.map(c=>find(c,name)).find(Boolean);const get=n=>{const r=find(canvas,n);assert(r,'missing '+n);return r;};const click=n=>get(n).emit(cc.Button.EventType.CLICK);
let actors=0,motions=0,battles=0,lines=0;
click('Actors');for(const row of REVIEW_ACTORS){click('Actor_'+row.id);get('ActorStage');for(const m of REVIEW_MOTIONS){click('Motion_'+m[0]);hub.update(.125);click('End');assert(get('ActorStatus').getComponent(cc.Label).string.includes('100%'));motions++;}click('Mirror');assert(get('ActorStatus').getComponent(cc.Label).string.includes('左'));click('Ground');assert(get('ActorStatus').getComponent(cc.Label).string.includes('候选'));click('Reset');assert(get('ActorStatus').getComponent(cc.Label).string.includes('0%'));click('Back');actors++;assert([...frames.values()].every(f=>f.refs===0));}
click('Back');for(let i=0;i<DEV1217_STORY_SCENES.length;i++){click('Story_'+(i+1));for(const l of DEV1217_STORY_SCENES[i].lines){assert.equal(get('DialogueText').getComponent(cc.Label).string,l.text);for(let j=0;j<l.cast.length;j++)assert(get('StoryCastCharacter_'+j).getComponent(cc.Sprite).spriteFrame);get('StoryNextCatch').emit(cc.Node.EventType.TOUCH_END,{});lines++;}get('DEV1220Home');}
for(let i=1;i<=7;i++){click('Battle_'+i);get('V11TacticalRoot');get('DEV1220Toolbar');hub.update(.2);click('Diagnostics');click('StaticNow');click('DynamicNow');click('Exit');get('DEV1220Home');assert(!find(canvas,'V11TacticalRoot'));battles++;}
delay=true;click('Battle_1');get('DEV1220Loading');click('Cancel');delay=false;queue.splice(0).forEach(f=>f());get('DEV1220Home');assert(!find(canvas,'V11TacticalRoot'));
click('Actors');delay=true;click('Actor_eli');click('Back');delay=false;queue.splice(0).forEach(f=>f());get('DEV1220Actors');assert(!find(canvas,'ActorStage'));hub.onDestroy();assert.equal(canvas.children.length,0);
console.log(JSON.stringify({test:'DEV1220_SMOKE_OK',actors,motions,battles,storyLines:lines,grounding:DEV1220_GROUNDING_PREVIEW,formalBindings:0,native:false}));

'use strict';
const fs=require('fs'),path=require('path'),Module=require('module'),assert=require('node:assert/strict'),crypto=require('crypto');
const input=JSON.parse(fs.readFileSync(0,'utf8')),build=path.join(__dirname,'.build-view-run'),stub=path.join(build,'tests/cc-runtime-stub.js'),oldLoad=Module._load;
Module._load=function(name,parent,isMain){return oldLoad.call(this,name==='cc'?stub:name,parent,isMain);};
const cc=require(stub),load=p=>require(path.join(build,'assets/scripts',p));
const {GameLauncher}=load('Entry/GameLauncher.js'),{configureOnlineFortressSession,clearOnlineFortressSession,requireOnlineFortressSession}=load('Fortress/Online/OnlineFortressGateway.js'),{clearStorySelection}=load('Story/StoryModel.js');
// Match Cocos parent assignment semantics, absent from the original node stub.
const parents=new WeakMap();Object.defineProperty(cc.Node.prototype,'parent',{configurable:true,get(){return parents.get(this)??null},set(p){const prev=parents.get(this);if(prev===p)return;if(prev){const i=prev.children.indexOf(this);if(i>=0)prev.children.splice(i,1);}parents.set(this,p);if(p&&!p.children.includes(this))p.children.push(this);}});cc.Node.prototype.addChild=function(c){if(c.parent===this){const i=this.children.indexOf(c);if(i>=0)this.children.splice(i,1);this.children.push(c);}else c.parent=this;};cc.Node.prototype.removeFromParent=function(){this.parent=null;};
cc.ResolutionPolicy={FIXED_HEIGHT:1,SHOW_ALL:2};cc.Widget.prototype.updateAlignment=function(){};cc.view.getFrameSize=()=>({width:1560,height:720});
let n=0;const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++;},ok=(x,m)=>{assert.ok(x,m);n++;};
const wire={send:async(method,url,bearer,body)=>{const resp=await fetch(url,{method,headers:{Authorization:'Bearer '+bearer,'Content-Type':'application/json'},...(body===null?{}:{body})});return {status:resp.status,body:await resp.text()};}};
const auth={baseUrl:input.baseUrl,accessToken:input.token,wire,uuidV4:()=>crypto.randomUUID()};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));async function wait(fn){for(let i=0;i<400;i++){if(fn())return;await sleep(10);}throw Error('UI async operation timeout');}
const find=(root,name)=>root.name===name?root:root.children.map(c=>find(c,name)).find(Boolean);
function click(l,name){const node=find(l.dev113TrainingPanel,name);ok(node&&node.getComponent(cc.Button).interactable,name);node.emit(cc.Button.EventType.CLICK);}
function fresh(){cc.director.__setScene(new cc.Node('Scene'));const l=new GameLauncher();l.sceneRole='battle';l.node=new cc.Node('Launcher');cc.director.getScene().addChild(l.node);return l;}
(async()=>{
 cc.sys.localStorage.clear();clearStorySelection();configureOnlineFortressSession(auth);requireOnlineFortressSession(true);cc.sys.localStorage.setItem('ravenholdt.dev.v35.onlineTraining','1');
 let l=fresh();await l.startBattle();ok(l.dev113TrainingPanel,'real free deployment panel');ok(!find(l.dev113TrainingPanel,'TrainingStart').getComponent(cc.Button).interactable,'minimum two required');
 // Fixture roster also contains other bootstrap IDs; locate the test-owned IDs by querying the same endpoint order.
 const roster=JSON.parse((await wire.send('GET',input.baseUrl+'/v1/heroes/roster',input.token,null)).body).data.heroes.filter(h=>['rh.lorn','rh.kai','rh.veil','rh.elia'].includes(h.templateId)&&h.expedition.injury==='healthy'&&h.expedition.expeditionId===null);
 for(const p of input.deployment){const i=roster.findIndex(h=>h.instanceId===p.heroInstanceId);ok(i>=0&&i<5);click(l,'TrainingHero_'+i);click(l,`TrainingTile_${p.position.x}_${p.position.y}`);}
 // Move first actor to another tile and back, then bench fourth and re-add it.
 const first=input.deployment[0],last=input.deployment[3];click(l,'TrainingHero_'+roster.findIndex(h=>h.instanceId===first.heroInstanceId));click(l,'TrainingTile_1_0');click(l,`TrainingTile_${first.position.x}_${first.position.y}`);
 click(l,'TrainingHero_'+roster.findIndex(h=>h.instanceId===last.heroInstanceId));click(l,'TrainingBench');click(l,`TrainingTile_${last.position.x}_${last.position.y}`);
 click(l,'TrainingStart');await wait(()=>!l.dev113Busy);ok(l.host&&!l.dev113TrainingPanel,'server entry binds real tactical view');ok(!l.dev113Error);eq(l.dev113Online.client.session.participants.slice().sort(),input.deployment.map(p=>p.heroInstanceId).sort());
 for(const p of input.deployment)eq(l.host.getUnit(p.heroInstanceId).position,p.position);
 const before=l.host.save();const options={skillId:'rh.lorn.bash',target:{kind:'unit',unitId:'rh.training.marauder.1'},autoApproach:true};
 // Pick a legal action from the existing UI, no client-side battle commit.
 let plan=l.host.plan('a.lorn','cast',options);if(!plan.valid){const t=l.host.getReachableTiles('a.lorn')[0];plan=l.host.plan('a.lorn','move',{destination:t.destination});}
 ok(plan.valid);l.view.selectedHeroId='a.lorn';l.view.battleInteractionController.preview(plan.kind,plan.kind==='cast'?options:{destination:plan.destination});await wait(()=>!!l.view.pending?.valid);l.view.confirm();eq(l.host.save(),before);await wait(()=>!l.dev113Busy&&!l.view.commandBusy);ok(!l.dev113Error);eq(l.dev113Online.client.session.step,1);ok(JSON.stringify(l.host.save())!==JSON.stringify(before));
 const checkpoint=l.host.save();l.save();eq(cc.sys.localStorage.getItem('ravenholdt.v11.tactical'),null);l.onDestroy();l=fresh();await l.startBattle();eq(l.host.save(),checkpoint,'new launcher resumes server ticket');ok(!l.dev113TrainingPanel);eq(l.dev113Online.client.session.step,1);
 // Explicit forfeit through the authenticated adapter; UI back preserves a still-active ticket.
 l.restart();ok(l.dev113Error&&l.dev113Error.name==='TrainingExit');find(l.dev113Error,'TrainingContinue').emit(cc.Button.EventType.CLICK);eq(l.dev113Error,null);l.restart();let exited=null;l.openFinalScene=name=>{exited=name;};find(l.dev113Error,'TrainingForfeit').emit(cc.Button.EventType.CLICK);await wait(()=>!l.dev113Busy);eq(exited,'Fortress');eq(l.dev113Online.client.session,null);l.onDestroy();clearOnlineFortressSession();requireOnlineFortressSession(false);console.log(`DEV113P_UI_PASS ${n} assertions; Cocos runtime stub + HTTP`);
})().catch(e=>{console.error(e.stack||e);process.exitCode=1;});

'use strict';
/** Actual Cocos client code with node Cocos stub, actual loopback HTTP server. */
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const input=JSON.parse(fs.readFileSync(0,'utf8'));
const build=path.join(__dirname,'.build-view-run'),stub=path.join(build,'tests/cc-runtime-stub.js'),oldLoad=Module._load;
Module._load=function(name,parent,isMain){return oldLoad.call(this,name==='cc'?stub:name,parent,isMain)};
const cc=require(stub),load=p=>require(path.join(build,'assets/scripts',p));
const {GameLauncher}=load('Entry/GameLauncher.js'),{configureOnlineFortressSession,clearOnlineFortressSession,requireOnlineFortressSession}=load('Fortress/Online/OnlineFortressGateway.js'),{setStorySelection}=load('Story/StoryModel.js');
const parents=new WeakMap();Object.defineProperty(cc.Node.prototype,'parent',{configurable:true,get(){return parents.get(this)??null},set(p){const prev=parents.get(this);if(prev===p)return;if(prev){const i=prev.children.indexOf(this);if(i>=0)prev.children.splice(i,1);}parents.set(this,p);if(p&&!p.children.includes(this))p.children.push(this);}});cc.Node.prototype.addChild=function(c){if(c.parent===this){const i=this.children.indexOf(c);if(i>=0)this.children.splice(i,1);this.children.push(c);}else c.parent=this;};cc.Node.prototype.removeFromParent=function(){this.parent=null;};
cc.ResolutionPolicy={FIXED_HEIGHT:1,SHOW_ALL:2};cc.Widget.prototype.updateAlignment=function(){};cc.view.getFrameSize=()=>({width:1560,height:720});
let count=0;const eq=(a,b,m)=>{assert.deepEqual(a,b,m);count++;};const ok=(a,m)=>{assert.ok(a,m);count++;};
let lose=false, lostBody=null,retryBody=null;const wire={send:async(method,url,bearer,body)=>{
 const resp=await fetch(url,{method,headers:{Authorization:'Bearer '+bearer,'Content-Type':'application/json'},...(body===null?{}:{body})});const text=await resp.text();
 if(lose&&url.endsWith('/battle/action')){lose=false;lostBody=body;throw Error('simulated lost HTTP response after server commit');}
 if(lostBody&&url.endsWith('/battle/action')&&!retryBody)retryBody=body;
 return {status:resp.status,body:text};
}};
const auth={baseUrl:input.baseUrl,accessToken:input.token,wire,uuidV4:()=>crypto.randomUUID()};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));async function wait(fn){for(let i=0;i<400;i++){if(fn())return;await sleep(10);}throw Error('UI async operation timeout');}
const fresh=()=>{cc.director.__setScene(new cc.Node('Scene'));const l=new GameLauncher();l.sceneRole='battle';l.node=new cc.Node('Launcher');cc.director.getScene().addChild(l.node);return l;};
// The runtime stub has no Cocos frame loop. Drain committed cues before the next input.
function drain(l){for(let i=0;i<1000&&l.view?.hasPendingPresentation;i++)l.view.tick(.05);ok(!l.view?.hasPendingPresentation,'committed presentation drained');}
function choose(){setStorySelection({nodeId:'0-1',scenarioId:'story.0-1',status:'current',catalogVersion:require('../assets/resources/story/story_catalog.json').version});}
async function finishDialogue(l){for(let i=0;i<8&&l.storyDialogueView;i++){l.storyDialogueView.finish();await sleep(0);}ok(!l.storyDialogueView,'dialogue complete');}
(async()=>{
 cc.sys.localStorage.clear();cc.sys.localStorage.setItem('ravenholdt.dev.v35.onlineAcceptance','1');configureOnlineFortressSession(auth);requireOnlineFortressSession(true);choose();
 let l=fresh();await l.startBattle();await finishDialogue(l);ok(l.dev113Online&&l.host,'real launcher loaded server snapshot');eq(l.host.basePack.contentVersion,'rh-v35-dev113-story-approved-1');eq(l.host.getStoryAttempt(),undefined);eq(l.dev113Online.client.session.step,0);eq(l.host.getPhase(),'player');
 const before=l.host.save(),actor='story.0-1.lorn';const draft=l.host.plan(actor,'cast',{skillId:'rh.lorn.bash',target:{kind:'unit',unitId:'bandit.leader.1'},autoApproach:true});ok(draft.valid,'valid preview');
 l.view.selectedHeroId=actor;l.view.battleInteractionController.preview('cast',{skillId:'rh.lorn.bash',target:{kind:'unit',unitId:'bandit.leader.1'},autoApproach:true});await wait(()=>l.view.pending?.valid);lose=true;l.view.confirm();eq(l.host.save(),before,'confirm does not commit local state');await wait(()=>!l.dev113Busy);ok(l.dev113Error,'lost-response recovery visible');eq(l.host.save(),before,'uncertain response leaves local host unchanged');ok(l.dev113Online.client.hasPendingCommand(),'request retained');await l.recoverDev113();ok(!l.dev113Error,'retry clears error');eq(retryBody,lostBody,'exact HTTP body reused');eq(l.dev113Online.client.session.step,1);ok(JSON.stringify(l.host.save())!==JSON.stringify(before),'actual state replaced only after confirmation');
 const checkpoint=l.host.save();l.save();eq(cc.sys.localStorage.getItem('ravenholdt.v11.tactical.story.0-1'),null,'no local online save');l.onDestroy();
 choose();l=fresh();await l.startBattle();await finishDialogue(l);eq(l.host.save(),checkpoint,'new launcher restores server checkpoint');eq(l.dev113Online.client.session.step,1);
 // Exercise actual confirm, endHero and story-ack command routes; no direct local state commit.
 const move=l.host.plan('story.0-1.elia','move',{destination:{x:3,y:4}});ok(move.valid);l.view.selectedHeroId='story.0-1.elia';l.view.battleInteractionController.preview('move',{destination:{x:3,y:4}});await wait(()=>l.view.pending?.valid);l.view.confirm();await wait(()=>!l.dev113Busy);eq(l.dev113Online.client.session.step,2);drain(l);
 l.view.selectedHeroId='story.0-1.elia';l.view.endHero();await wait(()=>!l.dev113Busy);eq(l.dev113Online.client.session.step,3);drain(l);
 const queued=l.host.peekStoryPresentation();eq(queued.id,'round2');l.ackStoryCommand(queued.id);await wait(()=>!l.dev113Busy);eq(l.dev113Online.client.session.step,4);drain(l);
 const fin=l.host.plan(actor,'cast',{skillId:'rh.basic.lorn',target:{kind:'unit',unitId:'bandit.1'},autoApproach:true});ok(fin.valid);l.view.selectedHeroId=actor;l.view.battleInteractionController.preview('cast',{skillId:'rh.basic.lorn',target:{kind:'unit',unitId:'bandit.1'},autoApproach:true});await wait(()=>l.view.pending?.valid);l.view.confirm();await wait(()=>!l.dev113Busy);eq(l.host.getOutcome(),'victory');eq(l.dev113Online.client.session.step,5);drain(l);
 let exited=null;l.openFinalScene=name=>{exited=name;};await l.startStoryBattleOverlay('postBattle');await finishDialogue(l);await wait(()=>!l.dev113Busy);eq(exited,'StorySelect','postbattle returns only after settlement');eq(l.dev113Online.client.session,null);eq(cc.sys.localStorage.getItem('ravenholdt.dev.accountStory.v1'),null,'no local progression');
 const state=JSON.parse((await wire.send('GET',input.baseUrl+'/v1/player/state',input.token,null)).body).data;eq(state.progress.activeNodeId,'0-2','server progression advanced');
 l.onDestroy();clearOnlineFortressSession();requireOnlineFortressSession(false);console.log(`DEV113_ONLINE_UI_PASS ${count} assertions; actual HTTP + Cocos runtime stub`);
})().catch(e=>{console.error(e.stack||e);process.exitCode=1});

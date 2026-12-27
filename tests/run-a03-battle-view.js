'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),crypto=require('node:crypto');
const config=JSON.parse(fs.readFileSync(0,'utf8')),base=path.join(__dirname,'.build-view-run'),stub=path.join(base,'tests/cc-runtime-stub.js'),old=Module._load;
Module._load=function(name,parent,isMain){return old.call(this,name==='cc'?stub:name,parent,isMain);};
const cc=require(stub),load=rel=>require(path.join(base,'assets/scripts',rel));
const {StoryPreviewClient}=load('Entry/StoryPreviewClient.js');
const {StoryPreviewBattleView,verifyCandidateJson,CANDIDATE_PACK_JSON_SHA,CANDIDATE_SCRIPT_JSON_SHA}=load('Entry/StoryPreviewBattleView.js');
const {STORY_CANDIDATE_PREFIX:P}=load('Battle/Online/OnlineBattleClient.js');
const {TacticalUIFactory}=load('BattleView/common/TacticalUIFactory.js');
cc.Widget.prototype.updateAlignment=function(){};cc.view.getFrameSize=()=>({width:1560,height:720});
const orig=TacticalUIFactory.prototype.node;TacticalUIFactory.prototype.node=function(name,parent,w,h){const n=orig.call(this,name,parent,w,h);if(!parent.children.includes(n))parent.addChild(n);return n;};
const pack=require('../assets/resources/v11packs/story-battles.json'),scripts=require('../assets/resources/story/dialogue_scripts.json'),fixture=require('./fixtures/dev132-campaign-commands.json');
const scene=new cc.Node('Scene'),canvas=new cc.Node('Canvas');canvas.addComponent(cc.UITransform).setContentSize(1560,720);canvas.addComponent(cc.Canvas);scene.addChild(canvas);cc.director.__setScene(scene);
const find=(node,name)=>node.name===name?node:node.children.map(c=>find(c,name)).find(Boolean);
const click=(node,name)=>{const n=find(node,name);assert(n,'missing '+name);assert(n.getComponent(cc.Button).interactable,'disabled '+name);n.emit(cc.Button.EventType.CLICK,{});};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));async function until(fn){for(let i=0;i<1600;i++){if(fn())return;await sleep(10);}throw Error('UI_WAIT_TIMEOUT');}
let drop=null,originalBody=null,retried=false;
async function wire(r){const x=await fetch(config.origin+r.path,{method:r.method,headers:r.headers,...(r.body===null?{}:{body:r.body})});const text=await x.text();if(drop===r.path&&x.ok){drop=null;originalBody=r.body;throw Error('LOST');}if(originalBody&&r.body===originalBody)retried=true;return {status:x.status,body:text};}
const outboxMap=new Map(),outbox={getItem:k=>outboxMap.get(k)??null,setItem:(k,v)=>outboxMap.set(k,v)};
let client,b,ui,exit,checks=0;
const ok=(v,msg)=>{assert(v,msg);checks++;};const eq=(a,b,msg)=>{assert.deepEqual(a,b,msg);checks++;};
function drain(){for(let i=0;i<500&&ui.view.hasPendingPresentation;i++)ui.tick(.25);ok(!ui.view.hasPendingPresentation,'authoritative animation queue drains');}
async function waitAction(step){await until(()=>!ui.busy&&!ui.networkBusy&&(ui.failed||b.session?.step===step));ok(!ui.failed,'unexpected failure '+ui.overlay?.children[1]?.getComponent(cc.Label)?.string);eq(b.session.step,step);}
async function mount(){exit=null;ui=new StoryPreviewBattleView(canvas,b,{exit:r=>{exit={r};ui.destroy();}});await ui.mount();ok(ui.view&&ui.adapter,'mounted existing tactical view');eq(ui.adapter.getReadModel().phase,b.session.battle.phase);ok(ui.view.presentationDirector,'actual presentation director');}
async function play(cmd){const step=b.session.step+1;drain();
 if(cmd.type==='ackStory'){
    ui.tick(0);ok(ui.dialogue||ui.overlay,'pending story has explicit UI');eq(b.session.battle.pendingStory,cmd.presentationId);
    if(ui.dialogue)click(canvas,'StorySkip');else click(canvas,'Action0');
 }else if(cmd.type==='endHero'){
    ui.view.selectedHeroId=cmd.unitId;ui.view.battleInteractionController.endHero();
 }else {
    ui.view.selectedHeroId=cmd.unitId;
    ui.view.battleInteractionController.preview(cmd.kind,cmd.options??{});await until(()=>!!ui.view.pending&&!ui.view.commandBusy);ok(ui.view.pending.valid,'valid local preview');eq(b.session.step,step-1,'preview no authority mutation');
    ui.view.battleInteractionController.confirm();
 }
 await waitAction(step);eq(ui.adapter.getPresentationCursor().step,step);if(ui.view.hasPendingPresentation)ok(ui.view.lastSessionEventBatch.engineEvents.length>0||ui.view.lastSessionEventBatch.sessionEvents.length>0,'actual committed events');
}
async function main(){
 await verifyCandidateJson(pack,CANDIDATE_PACK_JSON_SHA);await verifyCandidateJson(scripts,CANDIDATE_SCRIPT_JSON_SHA);await assert.rejects(verifyCandidateJson({...pack,contentVersion:'tampered'},CANDIDATE_PACK_JSON_SHA),/LOCAL_HASH_MISMATCH/);checks++;
 client=new StoryPreviewClient({realm:'cn.local-test',origin:config.origin},wire);await client.devSignIn('a03-02-view-test');b=await client.battle(outbox,crypto.randomUUID);let p=await client.progress();await b.enter('story.0-1',p.stateRevision);await mount();
 ok(!find(canvas,'A03EndFaction'),'alternating no faction button');ok(!ui.adapter.canEndFaction());const refused=await ui.adapter.endFaction();eq(refused.accepted,false);eq(b.session.step,0);
 const c=fixture.story01.commands[0];ui.view.selectedHeroId=c.unitId;ui.view.battleInteractionController.preview(c.kind,c.options);await until(()=>!!ui.view.pending&&!ui.view.commandBusy);ok(ui.view.pending.valid);drop=P+'/action';ui.view.battleInteractionController.confirm();await until(()=>ui.failed&&!ui.networkBusy);ok(b.hasPendingCommand());ok(ui.overlay);click(canvas,'Action0');await waitAction(1);ok(retried,'same action bytes retried');eq(ui.adapter.getPresentationCursor().step,1);
 for(const cmd of fixture.story01.commands.slice(1))await play(cmd);drain();ui.tick(0);if(ui.dialogue)click(canvas,'StorySkip');ok(ui.overlay,'finished settlement prompt');eq(b.session.battle.outcome,'victory');drop=P+'/settle';retried=false;click(canvas,'Action1');await until(()=>ui.failed&&!ui.busy);ok(b.hasPendingCommand());click(canvas,'Action0');await until(()=>exit!==null);eq(exit.r.accountProgress.awarded,100);eq(exit.r.storyProgress.firstClear,true);ok(retried);eq(b.session,null);p=await client.progress();eq(p.activeNodeId,'0-2');console.log('PASS actual V11 view 0-1 preview/commit, story, animation, exact recovery and settlement');
 await b.enter('story.0-2',p.stateRevision);await mount();
 for(const cmd of fixture.story02.commands)await play(cmd);drain();ui.tick(0);if(ui.dialogue)click(canvas,'StorySkip');ok(ui.overlay);click(canvas,'Action1');await until(()=>exit!==null);eq(exit.r.accountProgress.awarded,100);p=await client.progress();eq(p.activeNodeId,'1-1');eq(p.accountProgress.experience,100);console.log('PASS actual V11 view 0-2 17 commands and receipt');
 await b.enter('story.0-1',p.stateRevision);await mount();const id=b.session.sessionId;ui.exitMenu();click(canvas,'Action1');ok(exit&&!exit.r);eq((await b.resume()).sessionId,id);await mount();ui.exitMenu();click(canvas,'Action2');await until(()=>exit!==null);ok(exit.r&&!exit.r.accountProgress);eq((await client.progress()).accountProgress.experience,100);ok(![...outboxMap.values()].some(Boolean));
 console.log('A03_BATTLE_VIEW_OK assertions='+checks);
}
main().catch(e=>{console.error(e.stack||e);process.exitCode=1;});

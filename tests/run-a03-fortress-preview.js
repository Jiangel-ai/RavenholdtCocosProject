'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),Module=require('node:module');
const cfg=JSON.parse(fs.readFileSync(0,'utf8')),base=path.join(__dirname,'.build-view-run'),stub=path.join(base,'tests/cc-runtime-stub.js'),oldLoad=Module._load;
Module._load=function(name,parent,isMain){return oldLoad.call(this,name==='cc'?stub:name,parent,isMain);};
if(!global.crypto)global.crypto=crypto.webcrypto;
const cc=require(stub),load=rel=>require(path.join(base,'assets/scripts',rel));
const {StoryPreviewClient}=load('Entry/StoryPreviewClient.js');const {StoryFortressClient,parseFortress,FORTRESS_WRITES}=load('Entry/StoryFortressClient.js');const {StoryPreviewView}=load('Entry/StoryPreviewView.js');
const storage=cc.sys.localStorage,uuid=()=>crypto.randomUUID();let drop=false,original=null,replayed=null;
const wire=async r=>{const x=await fetch(cfg.origin+r.path,{method:r.method,headers:{...r.headers,Origin:'http://localhost:7456'},...(r.body===null?{}:{body:r.body})});const text=await x.text();if(drop&&r.path===FORTRESS_WRITES.upgrade&&x.ok){drop=false;original=r.body;throw Error('TEST_RESPONSE_LOST');}if(original&&r.path===FORTRESS_WRITES.upgrade&&r.body===original)replayed=r.body;return {status:x.status,body:text};};
const client=()=>new StoryPreviewClient({realm:'cn.local-test',origin:cfg.origin},wire);
const find=(n,name)=>n.name===name?n:n.children.map(x=>find(x,name)).find(Boolean);
const click=(n,name)=>{const b=find(n,name);assert(b,name);assert(b.getComponent(cc.Button).interactable,name);b.emit(cc.Button.EventType.CLICK);};
const enabled=(n,name)=>!!find(n,name)?.getComponent(cc.Button)?.interactable;
async function until(fn){for(let i=0;i<1500;i++){if(fn())return;await new Promise(r=>setTimeout(r,10));}throw Error('UI_TIMEOUT');}
(async()=>{
 const c=client();await c.devSignIn('alice');let f=c.fortress(storage,uuid),s=await f.refresh();assert.equal(s.formationEnabled,false);assert.equal(s.buildings.length,16);assert.equal(s.tech.length,41);assert.throws(()=>parseFortress({...s,realmId:'global.local-test'},'cn.local-test'));
 if(cfg.phase==='research'||cfg.phase==='research_done'){
  const canvas=new cc.Node('Canvas'),view=new StoryPreviewView(canvas);view.client=c;view.fortress=f;view.screen='fortress';view.fortressTab='tech';view.draw();assert.equal(s.snapshot.fortress.level,5);
  if(cfg.phase==='research'){assert(enabled(canvas,'FortressResearch0'));click(canvas,'FortressResearch0');await until(()=>!view.busy);assert(f.snapshot.snapshot.tech.researching.some(t=>t.techId==='cl_01'));assert(!enabled(canvas,'FortressResearch0'));}
  else{assert(s.snapshot.tech.done.includes('cl_01'));assert(!enabled(canvas,'FortressResearch0'));click(canvas,'FortressCollect');await until(()=>!view.busy);assert(f.snapshot.snapshot.tech.done.includes('cl_01'));}
  view.destroy();console.log('A03_FORTRESS_'+cfg.phase.toUpperCase()+'_OK');
 }else if(cfg.phase==='first'){
  assert.equal(s.unlocked,false);assert.equal(s.snapshot,null);await assert.rejects(f.apply({kind:'collect'}),/UNAVAILABLE/);
  const b=await c.battle(storage,uuid);await b.enter('story.0-1',s.stateRevision);assert((await f.refresh()).battleLocked);for(const cmd of require('./fixtures/dev132-campaign-commands.json').story01.commands)await b.act(cmd);await b.settle();s=await f.refresh();assert(s.unlocked);assert.equal(s.snapshot.resources.gold,300);assert.throws(()=>parseFortress({...s,snapshot:{...s.snapshot,tech:{done:[],researching:[null]}}},'cn.local-test'));
  const before=s.stateRevision;assert.equal((await f.refresh()).stateRevision,before);assert.equal(f.snapshot.snapshot.resources.wood,0);
  const canvas=new cc.Node('Canvas'),view=new StoryPreviewView(canvas);view.client=c;view.screen='home';view.draw();click(canvas,'Fortress');await until(()=>!view.busy);f=view.fortress;assert(find(canvas,'FortressBalances'));assert(enabled(canvas,'FortressUpgrade0'));
  click(canvas,'FortressUpgrade0');await until(()=>!view.busy);assert.equal(f.snapshot.snapshot.resources.gold,0);click(canvas,'FortressTab1');click(canvas,'FortressCancel0');assert.equal(f.snapshot.snapshot.resources.gold,0);click(canvas,'FortressCancel0');await until(()=>!view.busy);assert.equal(f.snapshot.snapshot.resources.gold,300);
  click(canvas,'FortressTab0');drop=true;await assert.rejects(f.apply({kind:'upgrade',buildingId:'HL01'}),/TEST_RESPONSE_LOST/);assert(f.hasPending);assert(original);assert(!original.includes('Bearer'));
  const c2=client();await c2.devSignIn('alice');const f2=c2.fortress(storage,uuid);await f2.refresh();assert(f2.hasPending);view.client=c2;view.fortress=f2;view.draw();assert(!enabled(canvas,'FortressCollect'));click(canvas,'FortressRetry');await until(()=>!view.busy);assert.equal(replayed,original);assert(!f2.hasPending);assert.equal(f2.snapshot.snapshot.resources.gold,0);assert.equal(f2.snapshot.snapshot.buildQueue.filter(q=>q.status===0).length,1);
  const other=client();await other.devSignIn('bravo');const of=other.fortress(storage,uuid);assert(!(await of.refresh()).unlocked);assert(!of.hasPending);
  view.destroy();console.log('A03_FORTRESS_HTTP_PHASE1_OK');
 }else{
  assert(s.unlocked);assert.equal(s.snapshot.buildQueue.find(q=>q.status===2).buildingId,'HL01');const canvas=new cc.Node('Canvas'),view=new StoryPreviewView(canvas);view.client=c;view.fortress=f;view.screen='fortress';view.fortressTab='queue';view.draw();click(canvas,'FortressClaim0');await until(()=>!view.busy);assert.equal(f.snapshot.snapshot.fortress.level,2);
  const before=f.snapshot.snapshot.resources.wood;click(canvas,'FortressProduction');await until(()=>!view.busy);assert(f.snapshot.snapshot.resources.wood>=before);click(canvas,'FortressCollect');await until(()=>!view.busy);
  click(canvas,'FortressTab2');assert(find(canvas,'FortressResearch0'));assert(!f.snapshot.snapshot.tech.done.includes('cl_01'));
  await assert.rejects(f.apply({kind:'research',techId:'cl_01'}),/FORTRESS_BUSINESS_/);assert(!f.hasPending);await f.refresh();assert(!f.snapshot.snapshot.tech.done.includes('cl_01'));
  click(canvas,'FortressGrowth');await until(()=>!view.busy);assert(find(canvas,'GrowthBack'));click(canvas,'GrowthBack');assert(find(canvas,'Fortress'));view.destroy();console.log('A03_FORTRESS_HTTP_PHASE2_OK');
 }
})().catch(e=>{console.error(e.stack||e);process.exitCode=1;});

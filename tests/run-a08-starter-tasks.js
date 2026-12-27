'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),Module=require('node:module');
const cfg=JSON.parse(fs.readFileSync(0,'utf8')),base=path.join(__dirname,'.build-view-run'),stub=path.join(base,'tests/cc-runtime-stub.js'),oldLoad=Module._load;
Module._load=function(name,parent,isMain){return oldLoad.call(this,name==='cc'?stub:name,parent,isMain);};if(!global.crypto)global.crypto=crypto.webcrypto;
const cc=require(stub),load=rel=>require(path.join(base,'assets/scripts',rel));
const {StoryPreviewClient}=load('Entry/StoryPreviewClient.js'),{STARTER_CLAIM,parseFortress}=load('Entry/StoryFortressClient.js'),{StoryPreviewView}=load('Entry/StoryPreviewView.js');
let drop=true,original=null,replay=null;
const wire=async r=>{const x=await fetch(cfg.origin+r.path,{method:r.method,headers:{...r.headers,Origin:'http://localhost:7456'},...(r.body===null?{}:{body:r.body})});const text=await x.text();if(r.path===STARTER_CLAIM){if(drop&&x.ok){drop=false;original=r.body;throw Error('TEST_RESPONSE_LOST');}if(original===r.body)replay=r.body;}return {status:x.status,body:text};};
const client=()=>new StoryPreviewClient({realm:'cn.local-test',origin:cfg.origin},wire),store=cc.sys.localStorage;
const find=(n,name)=>n.name===name?n:n.children.map(x=>find(x,name)).find(Boolean);
const enabled=(n,name)=>!!find(n,name)?.getComponent(cc.Button)?.interactable;
const click=(n,name)=>{assert(enabled(n,name),name);find(n,name).emit(cc.Button.EventType.CLICK);};
async function until(fn){for(let i=0;i<1000;i++){if(fn())return;await new Promise(r=>setTimeout(r,10));}throw Error('UI_TIMEOUT');}
(async()=>{const c=client();await c.devSignIn('starter');const f=c.fortress(store,crypto.randomUUID);const s=await f.refresh();assert(s.starterTasks);assert.equal(s.starterTasks.reserve.gold,1725);assert.throws(()=>parseFortress({...s,starterTasks:{...s.starterTasks,playerId:'999'}},'cn.local-test'));
const canvas=new cc.Node('Canvas'),view=new StoryPreviewView(canvas);view.client=c;view.fortress=f;view.screen='fortress';view.draw();click(canvas,'StarterOpen');assert(find(canvas,'StarterReserve'));assert(enabled(canvas,'StarterClaim0'));assert(!enabled(canvas,'StarterClaim1'));click(canvas,'StarterClaim0');await until(()=>!view.busy);assert(f.hasPending);assert(original);assert(!original.includes('Bearer'));
const c2=client();await c2.devSignIn('starter');const f2=c2.fortress(store,crypto.randomUUID);await f2.refresh();assert(f2.hasPending);view.client=c2;view.fortress=f2;view.draw();assert(!enabled(canvas,'StarterClaim0'));click(canvas,'StarterRetry');await until(()=>!view.busy);assert.equal(replay,original);assert(!f2.hasPending);assert.equal(f2.snapshot.starterTasks.tasks[0].status,'claimed');const other=client();await other.devSignIn('other');const of=other.fortress(store,crypto.randomUUID);await of.refresh();assert(!of.hasPending);assert.equal(of.snapshot.starterTasks.tasks[0].status,'locked');view.destroy();console.log('A08_STARTER_HTTP_VIEW_OK');})().catch(e=>{console.error(e.stack||e);process.exitCode=1;});

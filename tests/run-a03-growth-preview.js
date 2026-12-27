'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),Module=require('node:module');
const cfg=JSON.parse(fs.readFileSync(0,'utf8')),base=path.join(__dirname,'.build-view-run'),stub=path.join(base,'tests/cc-runtime-stub.js'),oldLoad=Module._load;
Module._load=function(name,parent,isMain){return oldLoad.call(this,name==='cc'?stub:name,parent,isMain);};
const cc=require(stub),load=rel=>require(path.join(base,'assets/scripts',rel));
const {StoryPreviewClient}=load('Entry/StoryPreviewClient.js');
const {StoryGrowthClient,GROWTH_PREFIX:P,rewardRows,parseGrowth}=load('Entry/StoryGrowthClient.js');
const {StoryPreviewView}=load('Entry/StoryPreviewView.js');
const map=new Map(),storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)};
const uuid=()=>crypto.randomUUID();let drop=false,original=null,replayed=null;
const wire=async r=>{const x=await fetch(cfg.origin+r.path,{method:r.method,headers:{...r.headers,Origin:'http://localhost:7456'},...(r.body===null?{}:{body:r.body})});const text=await x.text();if(drop&&r.path===P+'/intent'&&x.ok){drop=false;original=r.body;throw Error('TEST_RESPONSE_LOST');}if(original&&r.path===P+'/intent'&&r.body===original)replayed=r.body;return {status:x.status,body:text};};
const client=()=>new StoryPreviewClient({realm:'cn.local-test',origin:cfg.origin},wire);
const essence='rh.consumable.ember_soul_essence_large';
const find=(n,name)=>n.name===name?n:n.children.map(x=>find(x,name)).find(Boolean);
const click=(n,name)=>{const b=find(n,name);assert(b,name);assert(b.getComponent(cc.Button).interactable,name);b.emit(cc.Button.EventType.CLICK);};
async function until(fn){for(let i=0;i<1000;i++){if(fn())return;await new Promise(r=>setTimeout(r,10));}throw Error('UI_TIMEOUT');}
(async()=>{
 const c=client();await c.devSignIn('alice');let g=c.growth(storage,uuid),s=await g.refresh();assert.equal(s.heroes.length,2);assert.equal(s.equipment.length,1);assert.equal(s.items.find(x=>x.itemId===essence),undefined);const lorn=s.heroes.find(x=>x.templateId==='lorn').instanceId;const sword=s.equipment[0].instanceId;
 assert.throws(()=>parseGrowth({...s,realmId:'global.local-test'},'cn.local-test'));
 const b=await c.battle(storage,uuid);await b.enter('story.0-1',s.stateRevision);await g.refresh();assert(g.snapshot.battleLocked);await assert.rejects(g.apply({type:'equip',heroId:lorn,equipmentId:sword}),/BATTLE_LOCKED/);
 for(const cmd of require('./fixtures/dev132-campaign-commands.json').story01.commands)await b.act(cmd);
 const receipt=await b.settle();assert.equal(receipt.accountProgress.awarded,100);const rows=rewardRows(receipt);assert(rows.some(x=>x.includes('烬魂精露·大')));assert.equal(rows.filter(x=>x.includes('Lv.1 → Lv.2')).length,2);assert(!rows.some(x=>x.includes('25%')));
 s=await g.refresh();assert.equal(s.heroes.find(x=>x.instanceId===lorn).level,2);assert.equal(s.items.find(x=>x.itemId===essence).quantity,2);
 drop=true;await assert.rejects(g.apply({type:'useEssence',heroId:lorn,count:1}),/TEST_RESPONSE_LOST/);assert(g.hasPending);const raw=[...map.values()].find(Boolean);assert(raw);assert(!raw.includes('Bearer'));assert.equal(raw,original);
 // Recreate the authenticated manager, then replay the exact original intent.
 const c2=client();await c2.devSignIn('alice');g=c2.growth(storage,uuid);await g.refresh();assert(g.hasPending);await g.retry();assert.equal(replayed,original);assert(!g.hasPending);s=await g.refresh();assert.equal(s.items.find(x=>x.itemId===essence).quantity,1);assert.equal(s.heroes.find(x=>x.instanceId===lorn).experience,100);
 const other=client();await other.devSignIn('other');const og=other.growth(storage,uuid);const os=await og.refresh();assert.equal(os.heroes.length,0);assert(!og.hasPending);await assert.rejects(og.apply({type:'equip',heroId:lorn,equipmentId:sword}),/GROWTH_REJECTED_404/);assert(!og.hasPending);
 // Use existing StoryPreviewView node controls with compiled runtime stub and real HTTP.
 const canvas=new cc.Node('Canvas'),view=new StoryPreviewView(canvas);view.client=c2;view.growth=g;view.screen='growth';view.draw();
 click(canvas,'HeroRow'+s.heroes.findIndex(x=>x.instanceId===lorn));click(canvas,'GrowthTab1');click(canvas,'EquipmentRow'+s.equipment.findIndex(x=>x.instanceId===sword));click(canvas,'Equip');await until(()=>!view.busy);assert.equal(g.snapshot.equipment.find(x=>x.instanceId===sword).equippedHeroId,lorn);
 click(canvas,'Unequip');await until(()=>!view.busy);assert.equal(g.snapshot.equipment.find(x=>x.instanceId===sword).equippedHeroId,null);
 click(canvas,'EssenceOne');await until(()=>!view.busy);assert.equal(g.snapshot.items.find(x=>x.itemId===essence).quantity,0);assert.equal(g.snapshot.heroes.find(x=>x.instanceId===lorn).level,3);assert.equal(find(canvas,'EssenceOne').getComponent(cc.Button).interactable,false);assert(find(canvas,'EnhanceDisabled'));
 view.receipt=receipt;view.screen='receipt';view.draw();click(canvas,'RewardDetails');assert(find(canvas,'RewardLine0'));assert(find(canvas,'RewardLine2'));click(canvas,'BackReceipt');assert(find(canvas,'NextStory'));view.destroy();
 assert(![...map.values()].some(Boolean));console.log('A03_GROWTH_REAL_HTTP_OK: real battle reward, exact outbox replay, ownership, view equip/unequip/essence, reward detail');
})().catch(e=>{console.error(e.stack||e);process.exitCode=1;});

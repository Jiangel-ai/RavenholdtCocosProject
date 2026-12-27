'use strict';
// Compiled real client with synthetic responses; HTTP scope enforcement is covered by Python tests.
const assert=require('node:assert/strict'),path=require('node:path'),crypto=require('node:crypto');
const build=process.argv[2]?path.resolve(process.argv[2]):path.join(__dirname,'.build-view-run');
const {StoryPreviewClient}=require(path.join(build,'assets/scripts/Entry/StoryPreviewClient.js'));
const {STORY_CANDIDATE_RELEASE,STORY_CANDIDATE_PREFIX}=require(path.join(build,'assets/scripts/Battle/Online/OnlineBattleClient.js'));
const config={realm:'cn.local-test',origin:'http://127.0.0.1:8761'},scopeA='development.cn.'+'a'.repeat(64),scopeB='test.cn.'+'b'.repeat(64);
let live=scopeA,reads=[],data=new Map();const storage={getItem:k=>{reads.push(k);return data.get(k)??null;},setItem:(k,v)=>data.set(k,v)};
const base={realmId:config.realm,playerId:'1',profileCreatedAt:42,stateRevision:'1',previewOnly:true,productionEnabled:false,battleLocked:false};
const growth={...base,rewardReleaseSha256:'d'.repeat(64),policyId:'fixture',enhancementEnabled:false,heroes:[],equipment:[],items:[],heroCatalog:[],equipmentCatalog:[],essence:{id:'fixture',xp:100},fragments:{id:'fixture',costByCurrentStar:{}}};
const fortress={...base,jointManifestSha256:'e'.repeat(64),formationEnabled:false,contentVersion:2,serverTime:100,unlocked:false,snapshot:null,resources:[],buildings:[],tech:[]};
const reply=(status,d)=>({status,body:JSON.stringify(status===200?{code:0,msg:'ok',data:d}:{code:4601,msg:'DEPLOYMENT_MISMATCH',data:null})});
const wire=async r=>{
  assert.equal(r.headers['X-RH-Realm'],config.realm);
  if(r.path==='/v1/realm')return reply(200,{realmId:config.realm,environment:'local-test',apiVersion:1,productionReady:false,...(live===null?{}:{deploymentScope:live})});
  if(r.headers['X-RH-Deployment']!==(live??undefined))return reply(403,null);
  if(r.path==='/v1/dev/test-login')return reply(200,{accessToken:'x'.repeat(64),refreshToken:null,expiresInSec:900});
  if(r.path==='/v1/player/bootstrap')return reply(200,{playerId:'1',contentReleaseId:STORY_CANDIDATE_RELEASE});
  if(r.path==='/v1/player/state')return reply(200,{playerId:'1',profile:{createdAt:42},contentReleaseId:STORY_CANDIDATE_RELEASE});
  if(r.path==='/v1/preview/story-growth-v1/snapshot')return reply(200,growth);
  if(r.path==='/v1/preview/story-fortress-v1/snapshot')return reply(200,fortress);
  if(r.path===STORY_CANDIDATE_PREFIX+'/active')return reply(200,{session:null});
  throw Error('unexpected route '+r.path);
};
async function readsFor(scope){const c=new StoryPreviewClient(config,wire);await c.devSignIn('same-player');reads=[];
  await c.growth(storage,crypto.randomUUID).refresh();await c.fortress(storage,crypto.randomUUID).refresh();await (await c.battle(storage,crypto.randomUUID)).resume();
  assert.equal(reads.length,4);assert(reads.every(k=>scope?k.startsWith('rh.managed.v1:'+scope+':'):!k.startsWith('rh.managed.v1:')));return {c,keys:[...reads]};}
(async()=>{
 const a=await readsFor(scopeA);data.set(a.keys[0],'not-json-from-other-deployment');data.set(a.keys[1],'not-json-from-other-deployment');data.set(a.keys[2],'not-json-from-other-deployment');data.set(a.keys[3],'not-json-from-other-deployment');
 live=scopeB;const b=await readsFor(scopeB);assert(!b.keys.some(k=>a.keys.includes(k)));await assert.rejects(a.c.discover(),/DEPLOYMENT_CHANGED/);await assert.rejects(a.c.growth(storage).refresh(),/GROWTH_REJECTED_403/);
 live=null;await readsFor(null);await assert.rejects(b.c.discover(),/DEPLOYMENT_CHANGED/);
 live='production.cn.'+'c'.repeat(64);await assert.rejects(new StoryPreviewClient(config,wire).discover(),/DEPLOYMENT_INVALID/);
 live='test.global.'+'c'.repeat(64);await assert.rejects(new StoryPreviewClient(config,wire).discover(),/DEPLOYMENT_INVALID/);
 console.log('A14_MANAGED_CLIENT_OK: deployment header, four outbox namespaces, old endpoint rejection, legacy isolation');
})().catch(e=>{console.error(e);process.exitCode=1;});

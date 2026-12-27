'use strict';
// Real loopback HTTP test. Synthetic provider delivery is captured by the Python harness only.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const setup=JSON.parse(fs.readFileSync(0,'utf8'));
const build=path.join(__dirname,'.build-view-run','assets/scripts');
const {StoryPreviewClient,validateConfig,parseProgress,projectPreviewCatalog}=require(path.join(build,'Entry/StoryPreviewClient.js'));
const {STORY_CANDIDATE_PREFIX:P,STORY_CANDIDATE_POLICY,OnlineBattleClient}=require(path.join(build,'Battle/Online/OnlineBattleClient.js'));
const config=(region)=>({realm:region+'.local-test',origin:setup[region]});
const uuid=()=>crypto.randomUUID();
let drop=null, droppedBody=null, replayedBody=null, refreshRequests=0;
function wire(region,flags={}){return async r=>{
    assert.equal(r.headers['X-RH-Realm'],region+'.local-test');
    if(r.path==='/v1/auth/session/refresh')refreshRequests++;
    const response=await fetch(setup[region]+r.path,{method:r.method,headers:{...r.headers,Origin:'http://localhost:7456'},redirect:'error',...(r.body===null?{}:{body:r.body})});
    const text=await response.text();
    if(drop===r.path&&response.ok){drop=null;droppedBody=r.body;throw Error('TEST_RESPONSE_LOST');}
    if(droppedBody&&r.body===droppedBody)replayedBody=r.body;
    if(flags.tamper&&r.path===P+'/active'&&response.ok){const e=JSON.parse(text);if(e.data.session)e.data.session.engineSha256='0'.repeat(64);return {status:response.status,body:JSON.stringify(e)};}
    return {status:response.status,body:text};
};}
const map=new Map();const outbox={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)};
const secure=new Map();let clock=Date.now();
const port={deviceSignals:async()=>setup.signals,load:async k=>secure.get(k)??null,save:async(k,v)=>secure.set(k,v),clear:async k=>secure.delete(k),uuidV4:uuid};
const create=(region,platform,flags)=>new StoryPreviewClient(config(region),wire(region,flags),platform,()=>clock);
const fixture=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/dev132-campaign-commands.json'),'utf8'));
const catalog=JSON.parse(fs.readFileSync(path.join(__dirname,'../assets/resources/story/story_catalog.json'),'utf8'));
const code=(region,channel)=>fs.readFileSync(path.join(setup.capture,region+'-'+channel+'.txt'),'utf8');
async function main(){
    assert.throws(()=>validateConfig({realm:'cn.local-test',origin:'https://example.org'}));
    assert.throws(()=>validateConfig({realm:'cn.local-test',origin:'http://127.0.0.1:65536'}));
    assert.throws(()=>validateConfig({realm:'cn.local-test',origin:'http://127.0.0.1:8761/path'}));
    const mismatched=new StoryPreviewClient({realm:'global.local-test',origin:setup.cn},async r=>{const x=await fetch(setup.cn+r.path,{method:r.method,headers:r.headers});return {status:x.status,body:await x.text()};});
    await assert.rejects(mismatched.discover());console.log('PASS endpoint/region isolation');
    const cn=create('cn');await cn.devSignIn('a03-integration');let p=await cn.progress();assert.equal(p.activeNodeId,'0-1');
    assert.throws(()=>parseProgress({...p,previewOnly:true,productionEnabled:false,policyId:STORY_CANDIDATE_POLICY,availableScenarios:['story.0-2']}));
    const s=projectPreviewCatalog(catalog,p);assert.equal(s.books.flatMap(b=>b.chapters.flatMap(c=>c.sections)).find(x=>x.id==='0-2').status,'locked');
    let b=await cn.battle(outbox,uuid);assert.equal(await b.resume(),null);
    await assert.rejects(b.enter('story.0-2',p.stateRevision));
    // The legacy outbox may conservatively retain some non-commit errors; explicit locked error is cleared.
    assert.equal(b.hasPendingCommand(),false);
    drop=P+'/entry';await assert.rejects(b.enter('story.0-1',p.stateRevision),/PENDING_UNCERTAIN/);assert(b.hasPendingCommand());
    const raw=[...map.values()].find(Boolean);assert(raw&&JSON.parse(raw).body===droppedBody);assert(!raw.includes('Bearer'));
    b=await cn.battle(outbox,uuid);let active=await b.resume();assert.equal(active.step,0);assert.equal(replayedBody,droppedBody);assert(![...map.values()].some(Boolean));console.log('PASS authoritative entry and exact restart outbox replay');
    const foreign=create('global');await foreign.devSignIn('a03-integration');const foreignBattle=await foreign.battle(outbox,uuid);assert.equal(await foreignBattle.resume(),null);assert.equal((await foreign.progress()).activeNodeId,'0-1');
    const corrupt=create('cn',undefined,{tamper:true});await corrupt.devSignIn('a03-integration');const corruptBattle=await corrupt.battle(outbox,uuid);await assert.rejects(corruptBattle.resume(),/VERSION_MISMATCH/);await corrupt.signOut();console.log('PASS independent realm outbox and runtime ticket pin');
    // Simulate response loss after first committed action; exact bytes replay, not a second action.
    drop=P+'/action';await assert.rejects(b.act(fixture.story01.commands[0]),/PENDING_UNCERTAIN/);b=await cn.battle(outbox,uuid);active=await b.resume();assert.equal(active.step,1);assert.equal(replayedBody,droppedBody);
    for(const cmd of fixture.story01.commands.slice(1))await b.act(cmd);
    assert.equal(b.session.battle.outcome,'victory');drop=P+'/settle';await assert.rejects(b.settle(),/PENDING_UNCERTAIN/);b=await cn.battle(outbox,uuid);assert.equal(await b.resume(),null);assert.equal(b.recoveredTerminal,true);p=await cn.progress();assert.equal(p.activeNodeId,'0-2');assert.equal(p.accountProgress.level,2);assert.equal(p.accountProgress.experience,0);console.log('PASS 0-1 action/settlement exact replay, first-clear progression');
    b=await cn.battle(outbox,uuid);await b.enter('story.0-2',p.stateRevision);for(const cmd of fixture.story02.commands)await b.act(cmd);const receipt=await b.settle();assert.equal(receipt.accountProgress.awarded,100);p=await cn.progress();assert.equal(p.activeNodeId,'1-1');assert.equal(p.nextContentReady,false);assert.equal(p.accountProgress.experience,100);assert.equal((await foreign.progress()).activeNodeId,'0-1');console.log('PASS real 0-2 and no cross-region progression');
    // No real platform bridge -> no verification fallback and no dev login.
    const unconfigured=create('cn');await assert.rejects(unconfigured.restoreContact(),/PLATFORM_REQUIRED/);await assert.rejects(unconfigured.contactSignIn({channel:'email',purpose:'register',identifier:'x@example.test',challengeId:'x',code:'000000'}),/PLATFORM_REQUIRED/);
    const contact=create('cn',port);let request={channel:'email',purpose:'register',identifier:'a03@example.test'};let challenge=await contact.requestCode(request);assert.equal(challenge.code,undefined);await contact.contactSignIn({...request,challengeId:challenge.challengeId,code:code('cn','email')});assert.equal((await contact.status()).emailBound,true);assert.equal(secure.size,1);
    request={channel:'phone',purpose:'bind',identifier:'+8613800001234'};challenge=await contact.requestCode(request);await contact.bind({...request,challengeId:challenge.challengeId,code:code('cn','phone')});assert.equal((await contact.status()).maskedPhone,'****1234');await assert.rejects(contact.progress(),/DEV_IDENTITY_ONLY/);await contact.closure();assert.equal((await contact.status()).closureRequested,true);await contact.closure(true);assert.equal((await contact.status()).closureRequested,false);console.log('PASS actual HTTP email registration, phone binding, closure and identity separation');
    const old=[...secure.values()][0];clock+=901000;const n=refreshRequests;await Promise.all([contact.status(),contact.devices(),contact.status()]);assert.equal(refreshRequests,n+1);assert.notEqual([...secure.values()][0],old);
    const restored=create('cn',port);await restored.restoreContact();assert.equal((await restored.status()).emailBound,true);const gl=create('global',port);await assert.rejects(gl.restoreContact(),/NO_SAVED_CREDENTIAL/);assert.equal(secure.size,1);await restored.signOut();assert.equal(secure.size,0);await assert.rejects(restored.status(),/RELOGIN_REQUIRED/);console.log('PASS single-flight refresh, region credential slots and logout');
    await assert.rejects(cn.signOut(),/RELOGIN_REQUIRED/);assert.equal(cn.mode,null);await assert.rejects(foreign.signOut(),/RELOGIN_REQUIRED/);assert.equal(foreign.mode,null);await assert.rejects(b.resume(),/SESSION_CHANGED/);await cn.devSignIn('a03-integration');assert.equal((await cn.progress()).activeNodeId,'1-1');await cn.signOut();console.log('A03_REAL_HTTP_OK');
}
main().catch(e=>{console.error(e);process.exitCode=1;});

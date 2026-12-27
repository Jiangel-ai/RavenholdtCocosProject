'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto'),assert=require('assert/strict');
const input=JSON.parse(fs.readFileSync(0,'utf8')),build=path.join(__dirname,'.build-view-run');
const {OnlineBattleClient}=require(path.join(build,'assets/scripts/Battle/Online/OnlineBattleClient.js'));
const file=input.file;
const load=()=>fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{};
const storage={getItem:key=>load()[key]??null,setItem:(key,value)=>{const data=load();data[key]=value;fs.writeFileSync(file+'.tmp',JSON.stringify(data));fs.renameSync(file+'.tmp',file);}};
let mutations=0,bodySent=null;
const wire={send:async(method,url,token,body)=>{
 if(body&&/\/(entry|action|settle|forfeit)$/.test(url)){
   mutations++;bodySent=body;const records=Object.values(load()).filter(Boolean).map(JSON.parse);
   assert(records.some(p=>p.body===body),'must persist exact bytes before send');
   if(input.mode==='crash-before')process.exit(31);
 }
 const res=await fetch(url,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body===null?{}:{body})});
 const text=await res.text();
 if(body&&/\/(action|forfeit|entry|settle)$/.test(url)&&['crash-after','crash-entry','crash-settle'].includes(input.mode)){assert.equal(res.status,200,text);process.exit(32);}
 return {status:res.status,body:text};
}};
const client=new OnlineBattleClient({baseUrl:input.baseUrl,accessToken:input.token,wire,uuidV4:crypto.randomUUID,battleOutbox:storage},'/v1/dev113/battle');
(async()=>{
 if(input.mode==='crash-entry'){await client.enter('story.0-1',input.revision);throw Error('did not crash');}
 else if(input.mode==='crash-settle'){await client.resume();await client.settle();throw Error('did not crash');}
 else if(input.mode==='enter'){await client.enter('story.0-1',input.revision);assert.equal(client.session.step,0);}
 else if(input.mode==='crash-before'||input.mode==='crash-after'){
   await client.resume();assert(client.session);if(input.terminal)await client.forfeit();else await client.act(input.command);throw Error('did not crash');
 } else if(input.mode==='recover'){
   const previous=Object.values(load()).filter(Boolean).map(JSON.parse).find(p=>p.body===input.expectedBody);assert(previous);
   const s=await client.resume();assert.equal(bodySent,input.expectedBody);assert.equal(mutations,1);
   assert.equal(client.recoveredTerminal,!!input.terminal);assert.equal(s?.step??null,input.step);
   assert(!Object.values(load()).includes(JSON.stringify(previous)));
   const again=await client.resume();assert.equal(again?.step??null,input.step);assert.equal(mutations,1);
 } else if(input.mode==='isolate'){
   const before=fs.readFileSync(file,'utf8');assert.equal(await client.resume(),null);assert.equal(mutations,0);assert.equal(fs.readFileSync(file,'utf8'),before);
 } else if(input.mode==='write-fail'){
   await client.resume();storage.setItem=()=>{throw Error('disk full');};await assert.rejects(client.act(input.command),/disk full/);assert.equal(mutations,0);
 }
 assert(!fs.readFileSync(file,'utf8').includes(input.token),'no bearer persisted');
 console.log('PHASE5B1B2_RESTART_PASS',input.mode);
})().catch(e=>{console.error(e);process.exitCode=1;});

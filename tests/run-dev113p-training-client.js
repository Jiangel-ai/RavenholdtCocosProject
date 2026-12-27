'use strict';
const assert=require('node:assert/strict'),fs=require('fs'),crypto=require('crypto'),path=require('path'),Module=require('module');
const args=JSON.parse(fs.readFileSync(0,'utf8')),build=path.join(__dirname,'.build-view-run');
const original=Module._load;Module._load=function(name,...rest){return original.call(this,name==='cc'?path.join(build,'tests/cc-runtime-stub.js'):name,...rest);};
const {Dev113TrainingBridge}=require(path.join(build,'assets/scripts/Battle/Online/Dev113TrainingBridge.js'));
const {TacticalPlaytestControllerV11:H}=require(path.join(build,'assets/scripts/Battle/Engine/V11/TacticalPlaytestController.js'));
let checks=0;const eq=(a,b,m)=>{assert.deepEqual(a,b,m);checks++;},ok=(x,m)=>{assert.ok(x,m);checks++;};
let lose=true,lostBody=null,retryBody=null,settlementBody=null,settlementRetry=null;
const wire={send:async(method,url,token,body)=>{const r=await fetch(url,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body===null?{}:{body})});const text=await r.text();if(lose&&url.endsWith('/training/action')){lose=false;lostBody=body;throw Error('response lost after commit');}if(lostBody&&!retryBody&&url.endsWith('/training/action'))retryBody=body;if(args.failOnce&&url.endsWith('/training/settle')){if(!settlementBody)settlementBody=body;else if(!settlementRetry)settlementRetry=body;}return {status:r.status,body:text};}};
const auth={baseUrl:args.baseUrl,accessToken:args.token,wire,uuidV4:()=>crypto.randomUUID()};
function distance(a,b){return Math.abs(a.x-b.x)+Math.abs(a.y-b.y);}
function choose(h){
 const enemies=h.save().battle.units.filter(u=>u.teamId==='red'&&u.hp>0);
 for(const id of args.deployment.map(x=>x.heroInstanceId).filter(x=>h.canControl(x))){
  const actor=h.getUnit(id);const order=enemies.slice().sort((a,b)=>distance(a.position,actor.position)-distance(b.position,actor.position));
  for(const e of order){const skills=h.getSkills(id).filter(s=>s.targeting.mode==='unit'&&s.targeting.team==='enemy').sort((a,b)=>Number(a.id.startsWith('rh.basic.'))-Number(b.id.startsWith('rh.basic.')));
   for(const skill of skills){const options={skillId:skill.id,target:{kind:'unit',unitId:e.unitId},autoApproach:true};if(h.plan(id,'cast',options).valid)return {type:'act',unitId:id,kind:'cast',options};}}
  const nearest=h.getReachableTiles(id).slice().sort((a,b)=>Math.min(...enemies.map(e=>distance(a.destination,e.position)))-Math.min(...enemies.map(e=>distance(b.destination,e.position)))||a.distance-b.distance)[0];
  if(nearest){const options={destination:nearest.destination};if(h.plan(id,'move',options).valid)return {type:'act',unitId:id,kind:'move',options};}
  return {type:'endHero',unitId:id};
 }throw Error('stalled');
}
(async()=>{
 let bridge=new Dev113TrainingBridge(auth),h=await bridge.open(args.deployment,args.revision);let session=bridge.client.session;const pack=session.deploymentPack,hash=session.deploymentSha256;
 eq(session.step,0);eq(session.participants,args.deployment.map(x=>x.heroInstanceId));eq(h.save(),session.battle.state);ok(h.getPhase()==='player');
 const initialRoster=JSON.parse((await wire.send('GET',args.baseUrl+'/v1/heroes/roster',args.token,null)).body).data;const trace=[],command=choose(h),before=h.save();trace.push(command);
 await assert.rejects(bridge.submit(command),/BATTLE_PENDING_UNCERTAIN_COMMAND/);checks++;
 eq(h.save(),before,'UI projection unchanged after lost response');ok(bridge.client.hasPendingCommand());h=await bridge.recover();eq(lostBody,retryBody,'identical request');eq(bridge.client.session.step,1);eq(h.save(),bridge.client.session.battle.state);
 // Fresh bridge resumes server-owned pack, even if local deployment data is absent.
 bridge=new Dev113TrainingBridge(auth);h=await bridge.open([],args.revision);eq(bridge.client.session.step,1);eq(bridge.client.session.deploymentSha256,hash);eq(bridge.client.session.deploymentPack,pack);
 while(!h.getOutcome()&&trace.length<60){const cmd=choose(h);trace.push(cmd);h=await bridge.submit(cmd);eq(h.save(),bridge.client.session.battle.state);eq(h.save(),H.restore(pack,h.save()).save());}
 eq(h.getOutcome(),'victory');const t=bridge.client.session.sessionId,step=bridge.client.session.step;let receipt;if(args.failOnce){await assert.rejects(bridge.settle(),/BATTLE_PENDING_UNCERTAIN_COMMAND/);checks++;ok(bridge.client.hasPendingCommand());const afterFailed=JSON.parse((await wire.send('GET',args.baseUrl+'/v1/heroes/roster',args.token,null)).body).data;eq(afterFailed,initialRoster,'failure rolls back all hero XP');receipt=await bridge.client.retryPending();eq(settlementBody,settlementRetry,'same settlement request retried');}else receipt=await bridge.settle();eq(receipt.outcome,'victory');eq(receipt.trainingOnly,true);eq(receipt.heroProgress.length,args.deployment.length);ok(receipt.heroProgress.every(x=>x.experienceAwarded===120));eq(receipt.credited,{accountItems:{},fortressResources:{}});eq(bridge.client.session,null);
 const again=await wire.send('POST',args.baseUrl+'/v1/dev113/training/settle',args.token,JSON.stringify({requestId:crypto.randomUUID(),sessionId:t,expectedStep:step}));eq(again.status,409);
 const report={round:h.save().battle.round,commands:trace,participants:args.deployment,heroProgress:receipt.heroProgress,hash,checks};fs.mkdirSync('tests/.build-reports/dev113p',{recursive:true});fs.writeFileSync(args.failOnce?'tests/.build-reports/dev113p/training-rollback.trace.json':'tests/.build-reports/dev113p/training-online.trace.json',JSON.stringify(report,null,2)+'\n');console.log(`DEV113P_CLIENT_PASS ${checks} assertions; ${trace.length} commands; round ${report.round}; victory`);
})().catch(e=>{console.error(e.stack||e);process.exitCode=1;});

'use strict';
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict'),{performance}=require('node:perf_hooks'),{spawnSync}=require('node:child_process'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..');process.chdir(root);
const {baseline}=require('../story-studio/skill-library');
const {compileStudioDraft,previewStudio}=require('../../tests/.build/tools/compile-rh-dev122');
const {TacticalPlaytestControllerV11:Controller}=require('../../tests/.build/assets/scripts/Battle/Engine/V11/TacticalPlaytestController');
const fixture=require('../../tests/fixtures/dev132-campaign-commands.json');
const packPath=path.join(root,'assets/resources/v11packs/story-dev113-approved.json');const pack=JSON.parse(fs.readFileSync(packPath));const draft=baseline();
const sha=x=>crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex');
const cfg={skillId:'rh.lorn.bash',actorId:'rh.lorn.1',target:{kind:'unit',unitId:'rh.training.marauder.1'},def:60,mdef:30};
function execute(){const h=new Controller(pack,'story.0-1','blue');h.startBattle();for(const c of fixture.story01.commands){if(c.type==='act'){const p=h.plan(c.unitId,c.kind,c.options);assert(p.valid);assert(h.commit(p));}else if(c.type==='endHero')assert(h.endHero(c.unitId));else if(c.type==='ackStory'){assert.equal(h.peekStoryPresentation().id,c.presentationId);h.acknowledgeStoryPresentation(c.presentationId);}else throw Error('unknown fixture command');}assert.equal(h.getOutcome(),'victory');return h.save();}
function replay(){const r=spawnSync(process.execPath,['server/src/battle/replay_dev112.js'],{input:JSON.stringify({contentPath:packPath,scenarioId:'story.0-1',commands:fixture.story01.commands}),encoding:'utf8',timeout:10000});assert.equal(r.status,0,r.stdout+r.stderr);const out=JSON.parse(r.stdout);assert(out.ok);assert.equal(out.outcome,'victory');return out.state;}
function measure(name,n,fn){const reference=sha(fn()),values=[];for(let i=0;i<n;i++){const t=performance.now(),r=fn();values.push(performance.now()-t);assert.equal(sha(r),reference,name+' deterministic result');}values.sort((a,b)=>a-b);return {name,samples:n,minMs:values[0],medianMs:values[Math.floor(n/2)],p95Ms:values[Math.ceil(n*.95)-1],maxMs:values.at(-1),resultSha256:reference};}
const rows=[measure('story01_controller_full',30,execute),measure('studio_compile_16',30,()=>compileStudioDraft(draft)),measure('studio_preview_bash',30,()=>previewStudio(draft,cfg)),measure('server_replay_story01_node_process',10,replay)];assert.equal(rows[0].resultSha256,rows[3].resultSha256);console.log(JSON.stringify({node:process.version,platform:process.platform,arch:process.arch,warmup:1,rows},null,2));

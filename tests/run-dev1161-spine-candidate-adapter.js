/** Actual candidate profile -> existing runtime adapter, using a stub skeleton (not native import). */
const assert=require('node:assert/strict'),path=require('path');
const base=path.join(__dirname,'..'),doc=path.join(base,'reference/RH35_DEV1161_SPINE_CANDIDATE_DOCS'),compiled=path.join(__dirname,'.build-view-run','assets/scripts');
const {resolvePresentation}=require(path.join(compiled,'Presentation/CharacterPresentation.js'));
const {BattleSpineMotionAdapter}=require(path.join(compiled,'BattleView/presentation/BattleSpineMotionAdapter.js'));
const registry=require(path.join(doc,'candidate_registry.json'));let n=0;
function eq(a,b){assert.deepEqual(a,b);n++}
for(const hero of ['lorn','elia','kai','veil']){
 const json=require(path.join(doc,'rigs',hero,hero+'.json'));
 const p=resolvePresentation(registry,{characterId:hero,slot:'battle',fallback:'ravenholdt/portraits/'+hero});
 eq(p.profile.kind,'spine');eq(p.profile.model,`ravenholdt/battle-spine-dev1161/${hero}/${hero}.json`);eq(p.motionName,'idle');
 const calls=[];let released=0;const sk={paused:false,timeScale:1,findAnimation:name=>json.animations[name],setAnimation:(track,name,loop)=>{assert.ok(json.animations[name]);calls.push([track,name,loop]);}};
 const a=new BattleSpineMotionAdapter(sk,p.profile.motions,()=>released++);
 for(const semantic of Object.keys(p.profile.motions).filter(s=>s!=='idle')){eq(a.play(semantic),true);eq(calls.at(-1),[0,semantic,semantic==='move']);a.stop();eq(calls.at(-1),[0,'idle',true]);}
 eq(a.play('none'),false);a.setMode('paused');eq(sk.paused,true);a.setMode('fast');eq(sk.paused,false);eq(sk.timeScale,2);a.setMode('normal');eq(sk.timeScale,1);a.play('attack_heavy');a.dispose();a.dispose();eq(released,1);eq(a.play('attack'),false);eq(sk.timeScale,1);
}
console.log('DEV1161_CANDIDATE_ADAPTER_OK assertions='+n+' (stub skeleton; not Cocos native)');

/** Native mount boundary regression, including story clone identities. No native GPU. */
const assert=require('node:assert/strict'),path=require('path'),Module=require('module');
const base=path.join(__dirname,'.build-view-run'),stub=path.join(base,'tests/cc-runtime-stub.js');
const original=Module._load;Module._load=function(n,...a){return original.call(this,n==='cc'?stub:n,...a)};
const cc=require(stub);const {CocosBattleSpineActors}=require(path.join(base,'assets/scripts/BattleView/presentation/CocosBattleSpineActors.js'));
const root=new cc.Node('Root');
let count=0;const eq=(a,b)=>{assert.deepEqual(a,b);count++};
class FakeSkeleton extends cc.Component {findAnimation(n){return n==='idle'} setAnimation(){return {}}}
class Data {refs=0;addRef(){this.refs++}decRef(){this.refs--}}
const heroes=['lorn','elia','kai','veil'];const data=new Data(),requests=[],registered=[];
const registry={version:1,characters:heroes.map(id=>({id,legacyPortraits:[],slots:{battle:{kind:'spine',model:'test/'+id+'.json',defaultMotion:'idle'}}}))};
const manager=new CocosBattleSpineActors(root,(id)=>{registered.push(id);return ()=>{}},{Skeleton:FakeSkeleton,SkeletonData:Data},{registry:cb=>cb(registry),model:(p,cb)=>{requests.push(p);cb(data)}});
const pack=require('../assets/resources/v11packs/story-dev113-approved.json');
const units=heroes.flatMap(h=>[{unitId:h,templateId:'rh.'+h,hp:1},{unitId:h+'-clone',templateId:'rh.'+h+'__story__fixture',hp:1}]);
for(const s of pack.scenarios)for(const u of s.units)if(/^rh\.(lorn|elia|kai|veil)__story__/.test(u.templateId))units.push({unitId:'actual-'+s.id+'-'+u.instanceId,templateId:u.templateId,hp:1});
units.push({unitId:'enemy',templateId:'story.bandit',hp:1},{unitId:'dead',templateId:'rh.lorn',hp:0},{unitId:'story',templateId:'rh.elia',hp:1,storyPresence:true});
const eligible=units.filter(u=>u.hp>0&&!u.storyPresence&&u.templateId.startsWith('rh.'));
manager.sync({phase:'battle',units},()=>({x:0,y:0}),128);
eq(manager.mountedCount,eligible.length);eq(data.refs,eligible.length);eq(registered.length,eligible.length);
for(const u of eligible){eq(manager.hasMounted(u.unitId),true);eq(requests[registered.indexOf(u.unitId)],'test/'+u.templateId.split('__story__')[0].slice(3)+'.json')}
for(const id of ['enemy','dead','story'])eq(manager.hasMounted(id),false);
manager.sync({phase:'battle',units},()=>({x:2,y:3}),64);eq(requests.length,eligible.length);
manager.dispose();eq(data.refs,0);eq(manager.mountedCount,0);
console.log('DEV1166_SPINE_IDENTITY_OK assertions='+count+' (stub only)');

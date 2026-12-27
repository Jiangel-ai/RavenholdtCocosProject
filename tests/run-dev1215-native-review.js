/** Test-only Cocos stub execution of the independent native-review component. */
const assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),Module=require('module');
const build=path.join(__dirname,'.build-dev1215'),stub=path.join(build,'tests/cc-runtime-stub.js'),orig=Module._load;
Module._load=function(n,...args){return orig.call(this,n==='cc'?stub:n,...args)};
const cc=require(stub),dir=path.join(build,'assets/scripts/BattleView/presentation'),{Dev1215NativeReview}=require(path.join(dir,'Dev1215NativeReview.js')),{REVIEW_ACTORS,REVIEW_CONTRACT_SHA}=require(path.join(dir,'Dev1215ReviewData.js'));
const assetRoot=path.resolve('assets/resources'),frames=new Map(),queue=[];let delay=false,missing='',wrong='';let checks=0;const eq=(a,b)=>{assert.deepEqual(a,b);checks++};
cc.resources.load=(p,c,cb)=>{let asset=null,error=null;try{if(p===missing)throw Error('missing');if(c===cc.JsonAsset){asset=new cc.JsonAsset(JSON.parse(fs.readFileSync(path.join(assetRoot,p+'.json'))));}else{let f=frames.get(p);if(!f){const b=fs.readFileSync(path.join(assetRoot,p.replace(/\/spriteFrame$/,'')+'.png'));f=new cc.SpriteFrame(b.readUInt32BE(16),b.readUInt32BE(20));f.refs=0;f.addRef=()=>f.refs++;f.decRef=()=>{f.refs--;assert.ok(f.refs>=0)};frames.set(p,f);}asset=p===wrong?new cc.SpriteFrame(1,1):f;}}catch(e){error=e;}if(delay)queue.push(()=>cb(error,asset));else cb(error,asset);};
const logs=[],log=console.log;console.log=(...v)=>logs.push(v.join(' '));
const make=(n=0)=>{const host=new cc.Node('canvas');const c=host.addComponent(Dev1215NativeReview);c.actorNumber=n;c.secondsPerPose=.01;c.start();return [host,c]};
const run=c=>{for(let i=0;i<1600;i++)c.update(.1);};
const result=()=>JSON.parse(logs.filter(s=>s.startsWith('DEV1215_REVIEW_RESULT ')).at(-1).slice('DEV1215_REVIEW_RESULT '.length));
let [host,c]=make();run(c);let r=result();eq(r.contract,REVIEW_CONTRACT_SHA);eq(r.results.length,28);eq(r.results.reduce((s,a)=>s+a.files,0),601);eq(r.results.reduce((s,a)=>s+a.poses,0),1344);eq(r.results.every(a=>a.status==='loaded_and_exercised'),true);eq(r.visualApproval,false);eq(r.nativeRenderVerified,false);eq(host.children.length,0);eq([...frames.values()].every(f=>f.refs===0),true);c.onDestroy();
const a=REVIEW_ACTORS[0];missing=a.model+'/'+a.parts[0][0]+'/spriteFrame';[host,c]=make(1);run(c);eq(result().results[0].status,'failed');eq(host.children.length,0);missing='';wrong=a.images[0][0]+'/spriteFrame';[host,c]=make(1);run(c);eq(result().results[0].status,'failed');eq([...frames.values()].every(f=>f.refs===0),true);wrong='';
delay=true;[host,c]=make(1);c.update(.1);c.update(21);queue.splice(0).forEach(fn=>fn());c.update(.1);eq(result().results[0].reason,'load timeout');eq(host.children.length,0);eq([...frames.values()].every(f=>f.refs===0),true);
[host,c]=make(1);c.update(.1);c.onDestroy();queue.splice(0).forEach(fn=>fn());run(c);eq(host.children.length,0);eq([...frames.values()].every(f=>f.refs===0),true);delay=false;console.log=log;
console.log(JSON.stringify({test:'DEV1215_REVIEW_STUB_OK',actors:28,files:601,poses:1344,checks,missingSizeTimeoutCancellation:true,visualApproval:false,nativeRenderVerified:false}));

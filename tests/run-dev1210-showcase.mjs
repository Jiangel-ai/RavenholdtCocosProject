import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {validateRig,poseAt,rigExtent} from '../tools/battle-assets/showcase/pose.mjs';
const require=createRequire(import.meta.url),Module=require('module'),base=path.resolve('tests/.build-view-run'),stub=path.join(base,'tests/cc-runtime-stub.js'),orig=Module._load;
Module._load=function(n,...args){return orig.call(this,n==='cc'?stub:n,...args);};
const cc=require(stub),{CocosBattleCutout}=require(path.join(base,'assets/scripts/BattleView/presentation/CocosBattleCutout.js'));
const manifest=JSON.parse(fs.readFileSync('tools/battle-assets/candidates/DEV1207-integration/registration_manifest.json'));
let poses=0,slots=0,frames=0;const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
for(const actor of manifest.actors){const rig=validateRig(JSON.parse(fs.readFileSync('assets/resources/'+actor.model)),actor),root=new cc.Node('preview'),renderer=new CocosBattleCutout(root,rig,rig.slots.map(()=>new cc.SpriteFrame(32,32))),extent=rigExtent(rig);assert.ok(extent.x>0&&extent.high>extent.low);
 for(const [name,a] of Object.entries(rig.animations)){frames+=a.frames.length;for(const p of [0,.13,.5,.89,1]){renderer.setAnimation(0,name,false);if(name==='idle'){// idle only accepts elapsed time; compare start and pure sample separately
 if(p!==0)continue;
 }else renderer.seekProgress(p);const f=poseAt(a,p);for(let j=0;j<rig.slots.length;j++){const n=root.children[j],k=j*5;near(n.getPosition().x,f[k]);near(n.getPosition().y,f[k+1]);near(n.angle,f[k+2]);near(n.getScale().x,f[k+3]);near(n.getScale().y,f[k+4]);slots+=5;}poses++;}for(let i=0;i<a.frames.length;i++){const f=poseAt(a,i/(a.frames.length-1));for(let k=0;k<f.length;k++)near(k%5===2?((f[k]-a.frames[i][k]+540)%360)-180:f[k]-a.frames[i][k],0);}}
 renderer.dispose();root.destroy();}
assert.equal(frames,9268);assert.deepEqual(poseAt({frames:[[0,0,170,1,1],[0,0,-170,1,1]]},.5),[0,0,180,1,1]);console.log(JSON.stringify({actors:manifest.actors.length,frames,poses,slotValues:slots}));

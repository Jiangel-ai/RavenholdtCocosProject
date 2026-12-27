'use strict';
// Run after tsc -p tests/tsconfig.view-run.json; no server or Creator GUI needed.
const path=require('node:path'),Module=require('node:module'),assert=require('node:assert/strict');
const root=path.join(__dirname,'.build-view-run'),old=Module._load;
Module._load=function(n,p,m){return old.call(this,n==='cc'?path.join(root,'tests/cc-runtime-stub.js'):n,p,m)};
const {rewardRows}=require(path.join(root,'assets/scripts/Entry/StoryGrowthClient.js'));
assert.deepEqual(rewardRows({fortressProgress:{unlocked:true,newlyUnlocked:true}}),['要塞 · 已解锁（一级）']);
assert.deepEqual(rewardRows({fortressProgress:{unlocked:true,newlyUnlocked:false},rewardBatch:{assetReceipt:{changes:[{kind:'fortressResource',templateId:'gold',delta:25},{kind:'fortressResource',templateId:'stone',delta:-5}]},heroReceipts:[]}}),['金币 ×25']);
assert.deepEqual(rewardRows({}),[]);
console.log('A07_JOINT_RECEIPT_OK: 3 assertions');

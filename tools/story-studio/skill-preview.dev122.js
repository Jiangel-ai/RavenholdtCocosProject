'use strict';
const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process');
const {catalog}=require('./rule-catalog.dev122');
const root=path.resolve(__dirname,'../..');
const compiled=path.join(root,'tests/.build/tools/compile-rh-dev122.js');
let active=false;
function run(action,data,config){
 if(!['compile','preview'].includes(action))throw Error('unsupported studio operation');
 const json=JSON.stringify({action,data,config});if(Buffer.byteLength(json)>1024*1024+8192)return Promise.resolve({ok:false,error:'DRAFT_TOO_LARGE'});
 if(!fs.existsSync(compiled))return Promise.resolve({ok:false,error:'PREVIEW_BUILD_REQUIRED: npm run build:ravenholdt-v35-dev122'});
 if(active)return Promise.resolve({ok:false,error:'PREVIEW_BUSY'});
 active=true;return new Promise(resolve=>{
  const child=spawn(process.execPath,[compiled],{cwd:root,windowsHide:true,stdio:['pipe','pipe','pipe']});let output='',err='',done=false;
  function finish(v){if(done)return;done=true;clearTimeout(timer);active=false;resolve(v);}
  const timer=setTimeout(()=>{child.kill();finish({ok:false,error:'PREVIEW_TIMEOUT'});},8000);
  child.stdout.setEncoding('utf8');child.stdout.on('data',b=>{output+=b;if(output.length>4*1024*1024){child.kill();finish({ok:false,error:'PREVIEW_OUTPUT_LIMIT'});}});child.stderr.setEncoding('utf8');child.stderr.on('data',b=>{err=(err+b).slice(-2000);});child.on('error',e=>finish({ok:false,error:e.message}));child.on('close',()=>{try{finish(JSON.parse(output));}catch{finish({ok:false,error:'PREVIEW_RUNNER_FAILED '+err});}});child.stdin.on('error',()=>{});child.stdin.end(json);
 });
}
module.exports={catalog,run};

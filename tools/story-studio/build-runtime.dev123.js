'use strict';
// Build a separate native runtime from the same sources. Never overwrite V11's old build.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'../..'),out=path.join(root,'tests/.build-dev123'),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'rh-dev123-'));
try{
 const src=path.join(tmp,'scripts');fs.cpSync(path.join(root,'assets/scripts'),src,{recursive:true,filter:f=>!f.endsWith('.meta')});
 const file=path.join(src,'Battle/Engine/V11/AuthoritativeBattle.ts');let code=fs.readFileSync(file,'utf8');
 code=require('./runtime-overlay.dev123').prepareStudioDamageSource(code);fs.writeFileSync(file,code);
 const local=path.join(root,'node_modules/typescript/bin/tsc');const cmd=fs.existsSync(local)?process.execPath:'tsc',args=fs.existsSync(local)?[local]:[];
 const dest=path.join(tmp,'build');const r=spawnSync(cmd,[...args,path.join(src,'Battle/Engine/V11/TacticalPlaytestController.ts'),'--outDir',dest,'--rootDir',src,'--target','ES2020','--module','commonjs','--strict','--skipLibCheck','--pretty','false','--noEmitOnError'],{stdio:'inherit',timeout:60000});if(r.error||r.status!==0)throw Error('DEV123 native build failed');
 const staging=out+'.new';fs.rmSync(staging,{recursive:true,force:true});fs.cpSync(dest,staging,{recursive:true});fs.rmSync(out,{recursive:true,force:true});fs.renameSync(staging,out);console.log('DEV123_NATIVE_RUNTIME_BUILT');
}finally{fs.rmSync(tmp,{recursive:true,force:true});}

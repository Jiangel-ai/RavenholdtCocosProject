'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'../..'),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'rh-story-layout-'));
try{
 const local=path.join(root,'node_modules/typescript/bin/tsc');
 const args=[path.join(root,'assets/scripts/Story/StoryLayout.ts'),'--target','ES2020','--module','commonjs','--outDir',tmp];
 if(fs.existsSync(local))execFileSync(process.execPath,[local,...args]);else execFileSync(process.platform==='win32'?'tsc.cmd':'tsc',args,{shell:process.platform==='win32'});
 const js=fs.readFileSync(path.join(tmp,'StoryLayout.js'),'utf8');const target=path.join(__dirname,'public/story-layout.js'),output='(function(){const exports={};\n'+js+'globalThis.StoryLayout=exports;})();\n';
 if(process.argv.includes('--check')){if(fs.readFileSync(target,'utf8')!==output)throw Error('Story layout out of date');}else fs.writeFileSync(target,output);
}finally{fs.rmSync(tmp,{recursive:true,force:true});}

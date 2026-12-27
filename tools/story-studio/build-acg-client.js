// Generate the exact authoring contract for Cocos without browser globals or CommonJS.
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'public/acg-contract.js'),'utf8');
const start=src.indexOf('()=>{\n const definitions=');
if(start<0||!src.trimEnd().endsWith('});'))throw Error('ACG contract wrapper changed');
const body=src.slice(start,src.lastIndexOf('});')).replace('Object.hasOwn(definitions,c.kind)','Object.prototype.hasOwnProperty.call(definitions,c.kind)');
const output='// @ts-nocheck\n// GENERATED from tools/story-studio/public/acg-contract.js; do not edit.\nexport const StoryACG = ('+body+'})();\n';
const target=path.join(__dirname,'../../assets/scripts/Story/StoryACGContract.generated.ts');
if(process.argv.includes('--check')){if(fs.readFileSync(target,'utf8')!==output)throw Error('ACG client contract out of date');}else fs.writeFileSync(target,output);

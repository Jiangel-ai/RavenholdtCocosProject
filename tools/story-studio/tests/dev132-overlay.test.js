'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const {applyStudioDamageOverlay,prepareStudioDamageSource}=require('../runtime-overlay.dev123');
const integrated=fs.readFileSync(path.resolve(__dirname,'../../../assets/scripts/Battle/Engine/V11/AuthoritativeBattle.ts'),'utf8');
const sf=ts.createSourceFile('authority.ts',integrated,ts.ScriptTarget.Latest,true);
const method=sf.statements.find(n=>ts.isClassDeclaration(n)&&n.name.text==='AuthoritativeBattleV11').members.find(n=>ts.isMethodDeclaration(n)&&n.name.getText(sf)==='damage');
// Reconstruct a pre-overlay fixture without changing the actual authority source.
const source=integrated.slice(0,method.body.getStart(sf)+1)+integrated.slice(method.body.statements[2].end);
test('native overlay is structural, idempotence guarded, and ignores misleading comments',()=>{
 const result=applyStudioDamageOverlay(source);
 assert.equal((result.match(/DEV123 versioned pack metadata is included/g)||[]).length,1);
 assert.throws(()=>applyStudioDamageOverlay(result),/already present/);
 const variant=source.replace('damage(request: DamageRequestV11, options: DamageCommitOptionsV11 = {}): DamageCommitV11 {','damage(\nrequest: DamageRequestV11, options: DamageCommitOptionsV11 = {}\n): DamageCommitV11 {');
 assert.notEqual(variant,source);assert.match(applyStudioDamageOverlay(variant),/studioModes/);
 const misleading='// DEV123 versioned pack metadata is included\n// damage(request: DamageRequestV11, options: DamageCommitOptionsV11 = {}): DamageCommitV11 {\n'+source;
 assert.match(applyStudioDamageOverlay(misleading),/const studioModes/);
 assert.throws(()=>applyStudioDamageOverlay(source.replace('damage(request: DamageRequestV11,','damage(payload: DamageRequestV11,')),/signature changed/);
});
test('native build preserves exact integrated authority, rejects altered or partial overlays',()=>{
 assert.equal(prepareStudioDamageSource(integrated),integrated);
 assert.equal(prepareStudioDamageSource(source),applyStudioDamageOverlay(source));
 const inserted=applyStudioDamageOverlay(source);assert.equal(prepareStudioDamageSource(inserted),inserted);
 assert.throws(()=>applyStudioDamageOverlay(integrated),/already present/);
 assert.throws(()=>prepareStudioDamageSource(integrated.replace("studioMode!=='EXISTING_EXPLICIT'","studioMode==='EXISTING_EXPLICIT'")),/overlay invalid/);
 assert.throws(()=>prepareStudioDamageSource(integrated.replace('const studioMode=request.skillId','const changedMode=request.skillId')),/overlay invalid/);
 assert.throws(()=>prepareStudioDamageSource(integrated.replace('damage(request: DamageRequestV11,','damage(payload: DamageRequestV11,')),/signature changed/);
});

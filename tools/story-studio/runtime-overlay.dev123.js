'use strict';
// DEV123 runtime overlay: structural insertion into the authority method, not global text replacement.
const ts=require('typescript');
const body=`
        // DEV123 versioned pack metadata is included in the canonical content fingerprint.
        const studioModes=(this.pack as BattleContentPackV11 & {studioAttackKindModes?:Readonly<Record<string,string>>}).studioAttackKindModes;
        const studioMode=request.skillId && studioModes?.[request.skillId];
        if ((options.origin===undefined || options.origin==='active') && studioMode && studioMode!=='EXISTING_EXPLICIT' && request.attackKind!=='fixed' && ['attack','direct'].includes(request.damageClass??'')) {
            const template=this.templates.get(this.unit(request.sourceUnitId).templateId)!;
            const basic=this.pack.skills.find(s=>s.id===template.basicAttackSkillId);
            const kinds=new Set(basic?.steps.filter(s=>s.kind==='damage').map(s=>s.damage.attackKind));
            const kind=studioMode==='CASTER_ATTACK_KIND' ? [...kinds][0] : studioMode;
            if ((studioMode==='CASTER_ATTACK_KIND' && kinds.size!==1) || (kind!=='physical'&&kind!=='magic')) throw Error('DEV123 ambiguous attack kind');
            request={...request,attackKind:kind,defense:{...request.defense,stat:kind==='physical'?'def':'mdef'}};
        }
`;
function inspectDamage(source){
 const sf=ts.createSourceFile('AuthoritativeBattle.ts',source,ts.ScriptTarget.Latest,true);
 if(sf.parseDiagnostics.length)throw Error('DEV123 authority source invalid');
 const classes=sf.statements.filter(n=>ts.isClassDeclaration(n)&&n.name?.text==='AuthoritativeBattleV11');
 if(classes.length!==1)throw Error('DEV123 authority class changed');
 const matches=classes[0].members.filter(n=>ts.isMethodDeclaration(n)&&n.name.getText(sf)==='damage');
 if(matches.length!==1)throw Error('DEV123 damage method changed');
 const m=matches[0];
 if(!m.body||m.parameters.length!==2||m.parameters[0].name.getText(sf)!=='request'||m.parameters[0].type?.getText(sf)!=='DamageRequestV11'||m.parameters[1].name.getText(sf)!=='options'||m.parameters[1].type?.getText(sf)!=='DamageCommitOptionsV11'||m.type?.getText(sf)!=='DamageCommitV11')throw Error('DEV123 damage signature changed');
 return {sf,m};
}
// Match declarations structurally; a comment or string mentioning the marker is not an overlay.
function overlayBindings(m){
 return m.body.statements.flatMap(s=>ts.isVariableStatement(s)?s.declarationList.declarations.map(d=>d.name.getText()):[]).filter(n=>n==='studioModes'||n==='studioMode');
}
function signature(sf,statements){
 const printer=ts.createPrinter({removeComments:true});
 return require('node:crypto').createHash('sha256').update(statements.map(n=>printer.printNode(ts.EmitHint.Unspecified,n,sf).replace(/\r\n/g,'\n')).join('\n')).digest('hex');
}
function applyStudioDamageOverlay(source){
 const {m}=inspectDamage(source);
 if(overlayBindings(m).length)throw Error('DEV123 overlay already present');
 const offset=m.body.getStart()+1;
 return source.slice(0,offset)+body+source.slice(offset);
}
// Current authority already includes the DEV123 overlay plus the DEV1143 operator extension.
// Native build may reuse only the known, complete leading AST block; reject partial or altered overlays.
function prepareStudioDamageSource(source){
 const {sf,m}=inspectDamage(source),bindings=overlayBindings(m);
 if(!bindings.length)return applyStudioDamageOverlay(source);
 if(bindings.join(',')!=='studioModes,studioMode'||m.body.statements.length<3||
    !['618cd9fb623b32cf843c8d47ab36f462a35d717394850da359d808c8e3884663','540be0f1a6a8c4741d426ce5ad14052adb9200e3e8655fa620834147920903a5'].includes(signature(sf,m.body.statements.slice(0,3))))throw Error('DEV123 existing overlay invalid');
 return source;
}
module.exports={applyStudioDamageOverlay,prepareStudioDamageSource};

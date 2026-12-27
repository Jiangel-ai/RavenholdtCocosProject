'use strict';
// Read paths from stdin; use the project's TypeScript parser, not regex imports.
const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto');
const ts=require('typescript');
const files=JSON.parse(fs.readFileSync(0,'utf8'));
const edges=[], functions=[], diagnostics=[];
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
for(const file of files){
 const text=fs.readFileSync(file,'utf8'), sf=ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true);
 const line=n=>sf.getLineAndCharacterOfPosition(n.getStart(sf)).line+1;
 const add=(n,s,kind)=>edges.push({source:file,line:line(n),specifier:s,kind});
 const tok=s=>{const sc=ts.createScanner(ts.ScriptTarget.Latest,true,ts.LanguageVariant.Standard,s);let a=[],t;while((t=sc.scan())!==ts.SyntaxKind.EndOfFileToken)a.push([t,sc.getTokenText()]);return a;};
 for(const d of sf.parseDiagnostics||[]) diagnostics.push({path:file,line:sf.getLineAndCharacterOfPosition(d.start||0).line+1,message:ts.flattenDiagnosticMessageText(d.messageText,' ')});
 function visit(n){
  if(ts.isImportDeclaration(n)&&ts.isStringLiteral(n.moduleSpecifier)){
   const c=n.importClause, b=c?.namedBindings;
   const typeOnly=!!c&&(c.isTypeOnly||(!c.name&&b&&ts.isNamedImports(b)&&b.elements.length>0&&b.elements.every(e=>e.isTypeOnly)));
   add(n,n.moduleSpecifier.text,typeOnly?'type':'static');
  }else if(ts.isExportDeclaration(n)&&n.moduleSpecifier&&ts.isStringLiteral(n.moduleSpecifier))add(n,n.moduleSpecifier.text,n.isTypeOnly?'type':'reexport');
  else if(ts.isImportEqualsDeclaration(n)&&ts.isExternalModuleReference(n.moduleReference)&&n.moduleReference.expression&&ts.isStringLiteral(n.moduleReference.expression))add(n,n.moduleReference.expression.text,n.isTypeOnly?'type':'require');
  else if(ts.isImportTypeNode(n)&&ts.isLiteralTypeNode(n.argument)&&ts.isStringLiteral(n.argument.literal))add(n,n.argument.literal.text,'type');
  else if(ts.isCallExpression(n)&&(n.expression.kind===ts.SyntaxKind.ImportKeyword||(ts.isIdentifier(n.expression)&&n.expression.text==='require'))){
    const a=n.arguments[0], k=n.expression.kind===ts.SyntaxKind.ImportKeyword?'dynamic_import':'require';
    add(n,a&&ts.isStringLiteralLike(a)?a.text:'<computed>',a&&ts.isStringLiteralLike(a)?k:'computed');
  }
  if((ts.isFunctionDeclaration(n)||ts.isMethodDeclaration(n)||ts.isFunctionExpression(n)||ts.isArrowFunction(n)||ts.isConstructorDeclaration(n))&&n.body){
    const tokens=tok(n.body.getText(sf));
    if(tokens.length>=60){const name=n.name?.getText(sf)||((ts.isVariableDeclaration(n.parent)||ts.isPropertyAssignment(n.parent))?n.parent.name.getText(sf):'<anonymous>');functions.push({path:file,line:line(n),name,tokens:tokens.length,hash:hash(JSON.stringify(tokens))});}
  }
  ts.forEachChild(n,visit);
 }
 visit(sf);
}
process.stdout.write(JSON.stringify({edges,functions,diagnostics,typescript:ts.version}));

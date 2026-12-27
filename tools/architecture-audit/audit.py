#!/usr/bin/env python3
"""Read-only architecture inventory. Outputs outside the scanned source tree by default."""
import argparse, ast, collections as C, csv, hashlib, json, os, pathlib as P, re, subprocess, sys
ROOT=P.Path(__file__).resolve().parents[2]
CODE={'.ts','.tsx','.js','.jsx','.cjs','.mjs','.py','.sql'}
DOC={'.md','.txt','.rst','.pdf','.docx','.xlsx','.csv'}
ALPH='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
HEX=re.compile(r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',re.I)
def digest(b): return hashlib.sha256(b).hexdigest()
def classify(p):
 a=p.split('/'); n=a[0]
 if n in ('library','node_modules') or n=='temp' and p!='temp/tsconfig.cocos.json' or '__pycache__' in a or any(x.startswith('.build') for x in a): return 'generated/cache'
 if n=='.story-studio': return 'local studio data'
 if n=='assets': return 'cocos metadata' if p.endswith('.meta') else 'client source' if p.startswith('assets/scripts/') and P.Path(p).suffix in CODE else 'game asset'
 if n=='tests' or 'tests' in a: return 'test'
 if n=='server': return 'server source' if P.Path(p).suffix in CODE else 'server data/config'
 if n=='tools': return 'tool source' if P.Path(p).suffix in CODE else 'tool asset/config'
 if n.endswith('_DOCS') or P.Path(p).suffix in DOC or p.endswith('.log'): return 'documentation/history'
 return 'project config/other'
def module(p):
 a=p.split('/')
 if p.startswith('assets/scripts/Battle/Engine/V11/'): return 'engine.V11'+('.'+a[5] if len(a)>6 else '')
 if p.startswith('assets/scripts/'): return 'client.'+a[2] if len(a)>2 else 'client'
 if p.startswith('server/src/'): return 'server.'+a[2] if len(a)>2 else 'server'
 if p.startswith('tools/story-studio/'): return 'studio.tests' if '/tests/' in p else 'studio.web' if '/public/' in p else 'studio.backend'
 if p.startswith('tools/architecture-audit/'): return 'audit'
 if p.startswith('tools/'): return 'tools'
 if p.startswith('tests/'): return 'tests'
 return a[0]
def uuid_alias(u):
 if not HEX.fullmatch(u):return []
 h=u.replace('-','');return [u,h,h[:5]+''.join(ALPH[int(h[i:i+3],16)>>6]+ALPH[int(h[i:i+3],16)&63] for i in range(5,32,3)),h[:2]+''.join(ALPH[int(h[i:i+3],16)>>6]+ALPH[int(h[i:i+3],16)&63] for i in range(2,32,3))]
def scc(nodes,edges):
 g={n:[] for n in nodes};
 for a,b in edges:
  if a in g and b in g:g[a].append(b)
 index={};low={};stack=[];on=set();result=[]
 def dfs(v):
  index[v]=low[v]=len(index);stack.append(v);on.add(v)
  for w in sorted(set(g[v])):
   if w not in index:dfs(w);low[v]=min(low[v],low[w])
   elif w in on:low[v]=min(low[v],index[w])
  if low[v]==index[v]:
   c=[]
   while True:
    w=stack.pop();on.remove(w);c.append(w)
    if w==v:break
   if len(c)>1 or v in g[v]:result.append(sorted(c))
 for v in sorted(g):
  if v not in index:dfs(v)
 return sorted(result)
def main():
 ap=argparse.ArgumentParser();ap.add_argument('--root',type=P.Path,default=ROOT);ap.add_argument('--out',type=P.Path,required=True);ap.add_argument('--compare',type=P.Path,help='prior protected-files.json');args=ap.parse_args();root=args.root.resolve();out=args.out.resolve();out.mkdir(parents=True,exist_ok=True)
 if out==root or root in out.parents:ap.error('output must be outside scanned tree (avoids self-inclusion)')
 files={};rows=[];issues=[];protected={};meta=[];uuidmap=C.defaultdict(list);aliases={};assetrefs=[];functions=[];edges=[]
 def write(name,rows,fields):
  with (out/name).open('w',encoding='utf-8-sig',newline='') as f:w=csv.DictWriter(f,fieldnames=fields,extrasaction='ignore');w.writeheader();w.writerows(rows)
 def js(name,x):(out/name).write_text(json.dumps(x,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
 for d,dirs,names in os.walk(root,followlinks=False):
  dirs[:]=sorted(x for x in dirs if x!='.git')
  for n in sorted(names):
   f=P.Path(d)/n;p=f.relative_to(root).as_posix();cat=classify(p)
   if f.is_symlink():issues.append({'path':p,'issue':'symlink skipped'});continue
   b=f.read_bytes();sha=digest(b);ext=f.suffix.lower();is_source=cat in ('client source','server source','tool source','test') and ext in CODE
   line_count=len(b.splitlines()) if is_source else ''
   r={'path':p,'category':cat,'module':module(p),'bytes':len(b),'sha256':sha,'lines':line_count,'extension':ext};rows.append(r);files[p]=r
   if p.startswith(('assets/','server/','tools/','tests/','settings/','profiles/')) and cat not in ('generated/cache','local studio data') or p in ('project.json','tsconfig.json','package-lock.json'):
    protected[p]=sha
   if p.startswith('assets/') and p.endswith('.meta'):
    try:
     obj=json.loads(b);owner=p[:-5]
     if not (root/owner).exists():issues.append({'path':p,'issue':'metadata owner missing'})
     for sub,dct in [('',obj)]+list(obj.get('subMetas',{}).items()):
      u=dct.get('uuid');
      if not u:continue
      entry={'uuid':u,'meta':p,'owner':owner,'subasset':sub,'importer':dct.get('importer','')};meta.append(entry);uuidmap[u].append(p+(':'+sub if sub else ''))
      base,sep,suffix=u.partition('@')
      for a in [u]+[v+(sep+suffix if sep else '') for v in uuid_alias(base)]:aliases[a]=u
    except Exception as e:issues.append({'path':p,'issue':'meta parse: '+str(e)})
 for u,v in uuidmap.items():
  if len(v)>1:issues.append({'path':';'.join(v),'issue':'duplicate UUID '+u})
 for p in files:
  if p.startswith('assets/') and not p.endswith('.meta') and p+'.meta' not in files:issues.append({'path':p,'issue':'asset missing .meta (review)'})
  if not p.startswith('assets/') or P.Path(p).suffix not in ('.scene','.prefab','.anim','.mtl'):continue
  try:data=json.loads((root/p).read_bytes())
  except Exception as e:issues.append({'path':p,'issue':'serialized asset parse: '+str(e)});continue
  def walk(x,loc):
   if isinstance(x,dict):
    for k,v in x.items():
     if k in ('__uuid__','__type__') and isinstance(v,str):
      if k=='__uuid__' or v in aliases or re.fullmatch(r'[0-9a-fA-F]{5}[A-Za-z0-9+/]{17}',v):
       target=aliases.get(v);assetrefs.append({'source':p,'location':loc+'/'+k,'kind':k,'raw':v,'uuid':target or '', 'resolution':'local' if target else 'Cocos builtin material' if v.endswith('@b47c0') and k=='__uuid__' else 'unresolved/external'})
     walk(v,loc+'/'+k)
   elif isinstance(x,list):
    for i,v in enumerate(x):walk(v,loc+'/'+str(i))
  walk(data,'')
 src=[r['path'] for r in rows if r['category'] in ('client source','server source','tool source','test') and r['extension'] in CODE and r['module']!='audit']
 jsfiles=[p for p in src if P.Path(p).suffix in {'.ts','.tsx','.js','.jsx','.cjs','.mjs'}]
 scan=subprocess.run(['node',str(P.Path(__file__).with_name('js-scan.cjs'))],cwd=root,input=json.dumps(jsfiles),text=True,capture_output=True,check=True);parsed=json.loads(scan.stdout);functions.extend(parsed['functions']);issues.extend({'path':d['path'],'issue':'TS/JS parse line '+str(d['line'])+': '+d['message']} for d in parsed['diagnostics'])
 def local_candidates(base):
  return [base]+[base+e for e in ('.ts','.tsx','.js','.cjs','.mjs','.json','.py')]+[base+'/index'+e for e in ('.ts','.js','.cjs','.json')]+[base+'/__init__.py']
 def resolve(e):
  p,s,k=e['source'],e['specifier'],e['kind'];target='';status='external/builtin'
  if k=='computed':status='computed/unresolved'
  elif s.startswith('.'):
   b=os.path.normpath(str(P.PurePosixPath(p).parent/s)).replace('\\','/');cands=local_candidates(b)
   if b.endswith('.js'):cands.extend([b[:-3]+'.ts',b[:-3]+'.tsx'])
   target=next((x for x in cands if x in files),'');status='local' if target else 'generated/path-dependent' if '.build' in b.split('/') or any(x.startswith('.build') for x in b.split('/')) else 'unresolved relative'
  elif s=='cc' or s.startswith('cc/'):status='Cocos external'
  return {**e,'target':target,'resolution':status,'source_module':module(p),'target_module':module(target) if target else ''}
 edges.extend(resolve(e) for e in parsed['edges'])
 for p in [x for x in src if x.endswith('.py')]:
  try:tree=ast.parse((root/p).read_text(encoding='utf-8-sig'),filename=p)
  except (SyntaxError,UnicodeError) as e:issues.append({'path':p,'issue':'Python parse: '+str(e)});continue
  parents_by_node={child:parent for parent in ast.walk(tree) for child in ast.iter_child_nodes(parent)}
  def in_function(n):
   while n in parents_by_node:
    n=parents_by_node[n]
    if isinstance(n,(ast.FunctionDef,ast.AsyncFunctionDef,ast.Lambda)):return True
   return False
  for n in ast.walk(tree):
   if isinstance(n,(ast.Import,ast.ImportFrom)):
    specs=[]
    if isinstance(n,ast.Import):specs=[(a.name,0) for a in n.names]
    else:
     specs=[((n.module or '')+('.' if n.module else '')+a.name,n.level) for a in n.names]
     if n.module:specs.append((n.module,n.level))
    for s,level in specs:
     parents=P.PurePosixPath(p).parent.parts;prefix='/'.join(parents[:len(parents)-level+1]) if level else ''
     base=(prefix+'/' if prefix else '')+s.replace('.','/');cands=local_candidates(base)
     if not level:cands+=local_candidates(str(P.PurePosixPath(p).parent/base))
     target=next((x for x in cands if x in files and x.endswith('.py')),'')
     if isinstance(n,ast.ImportFrom) and not target and s!=(n.module or '') and n.module:continue # symbol import, module edge recorded separately
     edges.append({'source':p,'line':n.lineno,'specifier':('.'*level)+s,'kind':'python_lazy_import' if in_function(n) else 'python_import','target':target,'resolution':'local' if target else 'unresolved relative' if level else 'external/builtin','source_module':module(p),'target_module':module(target) if target else ''})
   if isinstance(n,(ast.FunctionDef,ast.AsyncFunctionDef)):
    body=ast.dump(ast.Module(body=n.body,type_ignores=[]),include_attributes=False);size=sum(1 for b in n.body for _ in ast.walk(b));
    if size>=60:functions.append({'path':p,'line':n.lineno,'name':n.name,'tokens':size,'hash':digest(body.encode())})
 # HTML script links (not inferred global symbol dependencies).
 for p in files:
  if p.startswith('tools/story-studio/public/') and p.endswith('.html'):
   for m in re.finditer(r'<script\b[^>]*\bsrc\s*=\s*[\'"]([^\'"]+)',(root/p).read_text(),re.I):
    s=m.group(1);target=str(P.PurePosixPath(p).parent/s) if not s.startswith('/') else 'tools/story-studio/public/'+s.lstrip('/');target=target if target in files else ''
    edges.append({'source':p,'line':1,'specifier':s,'kind':'html_script','target':target,'resolution':'local' if target else 'external/path-dependent','source_module':module(p),'target_module':module(target) if target else ''})
 edges=sorted(edges,key=lambda x:(x['source'],x['line'],x['specifier'],x['kind']))
 for e in edges:
  a,b=e['source_module'],e['target_module'];e['layer_review']='engine_to_client' if a.startswith('engine.') and b.startswith('client.') else 'runtime_to_test' if a.startswith(('engine.','client.','server.')) and b in ('tests','studio.tests') else 'server_to_client_review' if a.startswith('server.') and b.startswith('client.') else ''
 code_nodes=set(src);local=[e for e in edges if e['target'] in code_nodes and e['source'] in code_nodes];runtime=[e for e in local if e['kind']!='type'];cycles=scc(code_nodes,[(e['source'],e['target']) for e in runtime]);allcycles=scc(code_nodes,[(e['source'],e['target']) for e in local])
 groups=C.defaultdict(list);fn=C.defaultdict(list)
 for p in src:groups[files[p]['sha256']].append(p)
 for x in functions:fn[x['hash']].append(x)
 dup=[{'hash':h,'path':p,'group_size':len(v)} for h,v in sorted(groups.items()) if len(v)>1 for p in v]
 fd=[{**x,'group_size':len(v)} for h,v in sorted(fn.items()) if len(v)>1 for x in v]
 counts=C.Counter((e['source_module'],e['target_module']) for e in local);modrows=[{'source_module':a,'target_module':b,'edges':c} for (a,b),c in sorted(counts.items())]
 fanin=C.Counter(e['target'] for e in local);fanout=C.Counter(e['source'] for e in local)
 duties=[{**files[p],'incoming':fanin[p],'outgoing':fanout[p]} for p in src];duties.sort(key=lambda r:(-r['lines'],r['path']))
 write('file_inventory.csv',rows,['path','category','module','bytes','sha256','lines','extension']);write('source_metrics.csv',duties,['path','category','module','lines','bytes','incoming','outgoing','sha256']);write('dependency_edges.csv',edges,['source','line','specifier','kind','target','resolution','source_module','target_module','layer_review']);write('module_edges.csv',modrows,['source_module','target_module','edges']);write('duplicate_files.csv',dup,['hash','path','group_size']);write('duplicate_function_candidates.csv',fd,['hash','path','line','name','tokens','group_size']);write('cocos_uuid.csv',meta,['uuid','meta','owner','subasset','importer']);write('cocos_references.csv',assetrefs,['source','location','kind','raw','uuid','resolution']);write('findings.csv',issues,['path','issue']);js('cycles.json',{'runtime_conservative':cycles,'including_explicit_type_edges':allcycles,'excluding_python_lazy_and_dynamic_imports':scc(code_nodes,[(e['source'],e['target']) for e in runtime if e['kind'] not in ('python_lazy_import','dynamic_import')])});js('protected-files.json',{'files':protected});
 dot=['digraph modules {','  rankdir=LR;'];dot += [f'  "{a}" -> "{b}" [label="{c}"];' for (a,b),c in sorted(counts.items()) if a!=b];dot.append('}');(out/'module-dependencies.dot').write_text('\n'.join(dot)+'\n')
 stats={ 'files':len(rows),'bytes':sum(r['bytes'] for r in rows),'category_counts':dict(sorted(C.Counter(r['category'] for r in rows).items())),'source_files':len(src),'source_lines':sum(files[p]['lines'] for p in src),'source_categories':dict(C.Counter(files[p]['category'] for p in src)),'edges':len(edges),'resolution_counts':dict(C.Counter(e['resolution'] for e in edges)),'local_code_edges':len(local),'runtime_conservative_cycles':len(cycles),'all_cycles':len(allcycles),'eager_conservative_cycles':len(scc(code_nodes,[(e['source'],e['target']) for e in runtime if e['kind'] not in ('python_lazy_import','dynamic_import')])),'exact_duplicate_source_groups':len({x['hash'] for x in dup}),'duplicate_function_candidate_groups':len({x['hash'] for x in fd}),'uuid_definitions':len(meta),'meta_files':sum(1 for p in files if p.startswith('assets/') and p.endswith('.meta')),'uuid_duplicate_groups':sum(len(v)>1 for v in uuidmap.values()),'serialized_asset_refs':len(assetrefs),'builtin_material_refs':sum(r['resolution']=='Cocos builtin material' for r in assetrefs),'unresolved_asset_refs':sum(r['resolution']=='unresolved/external' for r in assetrefs),'findings':len(issues),'protected_files':len(protected),'typescript':parsed['typescript'],'python':sys.version.split()[0]}
 if args.compare:
  old=json.loads(args.compare.read_text())['files'];diff={'missing':sorted(set(old)-set(protected)),'changed':sorted(p for p in old if p in protected and old[p]!=protected[p]),'added':sorted(set(protected)-set(old))};js('protected-diff.json',diff);stats['protected_diff']={k:len(v) for k,v in diff.items()}
 js('summary.json',stats);print(json.dumps(stats,ensure_ascii=False));return 1 if args.compare and (diff['missing'] or diff['changed']) else 0
if __name__=='__main__':raise SystemExit(main())

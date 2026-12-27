#!/usr/bin/env python3
"""Compile Tiled-owned geometry + authored rules into an offline-only V11 pack.
Never changes server whitelist, catalog or account data. Explicit publish, backup and rollback.
"""
import argparse,copy,hashlib,json,os,re,subprocess,sys,tempfile,time
from pathlib import Path
from battlefield_spatial import ROOT,RES,MAPS,inspect,inside
from export_tiled_battle_v11 import export
BASE=RES/'ravenholdt/m34-training-battle.json'
SOURCE=Path(__file__).parent/'scenarios'
OUT=RES/'v11packs/story-battles.json'
REG=ROOT/'assets/scripts/BattleView/map/TacticalMapRegistry.ts'
REG_HEADER='/** S3-2 generated map registry; art only. */'
# The map registry also exports the HD backdrop table consumed by TacticalTileMapBackdrop.ts.
# Publishing regenerates only SCENARIO_MAPS and must never drop those exports.
REG_HD_FALLBACK='\n/** Visual-only HD map; tile pixels are independent of authority/editor TMX. */\nexport const HD_SCENARIO_MAPS: Readonly<Record<string,string>> = {};\nexport const HD_MAP_TILE_SIZE = 128;\n'
LOCAL=RES/'story/offline_battle_catalog.json'
STATE=ROOT/'.story-studio'
ID=re.compile(r'^(?:\d+-\d+|side\.[a-z0-9]+(?:-[a-z0-9]+)*\.[1-9]\d*)$')
def read(p):return json.loads(p.read_text(encoding='utf-8-sig'))
def encoded(v):
 try:return (json.dumps(v,ensure_ascii=False,indent=2)+'\n').encode('utf-8',errors='strict')
 except UnicodeEncodeError as e:raise ValueError('Invalid Unicode surrogate in JSON; correct the input text before publishing') from e
def digest(b):return hashlib.sha256(b).hexdigest()
def atomic(p,b):
 p.parent.mkdir(parents=True,exist_ok=True);fd,tmp=tempfile.mkstemp(dir=p.parent,prefix='.s32-');
 try:
  with os.fdopen(fd,'wb') as f:f.write(b);f.flush();os.fsync(f.fileno())
  os.replace(tmp,p)
 finally:
  if os.path.exists(tmp):os.unlink(tmp)
def compile_all(override=None,story=None,source_changes=None):
 pack=read(BASE);pack['scenarios']=[];pack['contentVersion']='story-s32-offline-v1';catalog={};maps={};fingerprints={};scripts=(story['scripts'] if story else read(RES/'story/dialogue_scripts.json'))['scripts'];_cat=story['catalog'] if story else read(RES/'story/story_catalog.json');catalog_nodes={s['id'] for b in _cat['books'] for c in b['chapters'] for s in c['sections']}|{s['id'] for l in _cat.get('storylines',[]) for c in l.get('chapters',[]) for s in c.get('sections',[])}
 sources={p.stem:read(p) for p in sorted(SOURCE.glob('*.json'))}
 if source_changes:
  for node,value in source_changes.items():
   if value is None:sources.pop(node,None)
   else:sources[node]=value
 if override is not None:sources[override['nodeId']]=override
 if not sources:raise ValueError('No scenario sources')
 # Check all actual references against the effective sources before spatial export.
 missing=[]
 for node,a in sorted(sources.items()):
  presentations={e['id'] for e in scripts.get(node,{}).get('combatEvents',[])}
  origin='当前编辑器' if override is not None and node==override['nodeId'] else '已保存规则草稿' if node in (source_changes or {}) else '正式规则（未使用规则草稿）'
  for e in a.get('events',[]):
   if e.get('presentationId') and e['presentationId'] not in presentations:
    missing.append('Missing published presentation: '+e['presentationId']+' (node '+node+', event '+e['id']+')；规则来源：'+origin)
 if missing:raise ValueError('；'.join(missing))
 for node,a in sources.items():
  if not ID.fullmatch(node) or node!=a.get('nodeId') or node not in catalog_nodes or a.get('version')!=1:raise ValueError('Invalid node/source '+node)
  allowed={'version','nodeId','map','scenarioId','seed','fixedUnitIds','nonCombatantIds','reserve','extraTemplates','extraSkills','maxRounds','events','victory','defeat','unitOverrides','escapeOnEnd','enemyAI','heroBuilds','enemyBuilds','weather','actorVisuals','turnMode','firstSide'}
  if set(a)-allowed:raise ValueError('Unknown authoring fields: '+str(set(a)-allowed))
  if 'turnMode' in a and a['turnMode'] not in ('faction','alternating'):raise ValueError('Invalid turnMode: '+node)
  if 'firstSide' in a and a['firstSide'] not in ('blue','red'):raise ValueError('Invalid firstSide: '+node)
  d=inspect(a['map'],spatial_only=True);sid=d['scenarioId']
  if d['errors'] or sid!=a['scenarioId'] or sid!='story.'+node:raise ValueError('TMX validation: '+str(d['errors']))
  if not (RES/(a['map']+'.meta')).is_file():raise ValueError('Import TMX in Cocos first')
  if sid in maps:raise ValueError('Duplicate scenario ID')
  if not all(any(l['name']==name for l in d['layers']) for name in ('Collision','DeploymentBlue','UnitSpawn')):raise ValueError('Missing required logic layers')
  for skill in a.get('extraSkills',[]):
   old=next((v for v in pack['skills'] if v['id']==skill['id']),None)
   if old and old!=skill:raise ValueError('Conflicting skill '+skill['id'])
   if not old:pack['skills'].append(skill)
  for t in a.get('extraTemplates',[]):
   old=next((u for u in pack['units'] if u['id']==t['id']),None)
   if old and old!=t:raise ValueError('Conflicting template '+t['id'])
   if not old:pack['units'].append(t)
  skeleton={'id':sid,'seed':a['seed'],'width':d['width'],'height':d['height'],'blocked':[],'units':[],'equipment':[],'interactables':[],'deployment':{'reserve':a.get('reserve',[])},'firstPicker':{'defaultTeamId':a.get('firstSide','blue'),'alternateByRound':False}}
  pack['scenarios'].append(skeleton)
  pack,_,_=export(inside(RES/a['map'],MAPS),pack,sid)
  s=pack['scenarios'][-1];s['deployment']['reserve']=copy.deepcopy(a.get('reserve',[]))
  if 'turnMode' in a:s['turnMode']=a['turnMode']
  fixed=list(dict.fromkeys([*a.get('fixedUnitIds',[]),*(u['instanceId'] for u in s['units'] if u['teamId']!='blue')]));dormant=[];regions={};spawns={};cameras={}
  for o in d['objects']:
   ident=o['id'];props=o['properties'];layer=o['layer']
   if layer in ('TriggerRegions','EscapeRegions'):
    tw,th=d['tileWidth'],d['tileHeight'];x,y,w,h=[o[k] for k in ('x','y','width','height')]
    if x%tw or y%th or w%tw or h%th:raise ValueError('Region must align to cell boundaries: '+ident)
    regions[ident]=[{'x':i,'y':j} for j in range(int(y/th),int((y+h)/th)) for i in range(int(x/tw),int((x+w)/tw))]
   elif layer=='CameraPoints':
    if o['x']!= (o['cell']['x']+.5)*d['tileWidth'] or o['y']!=(o['cell']['y']+.5)*d['tileHeight']:raise ValueError('Camera point must be at cell center: '+ident)
    cameras[ident]=o['cell']
   elif layer=='ReinforcementSpawn':
    if o['x']!=(o['cell']['x']+.5)*d['tileWidth'] or o['y']!=(o['cell']['y']+.5)*d['tileHeight']:raise ValueError('Reinforcement point must be at cell center: '+ident)
    spawns[ident]=o['cell'];uid=props.get('unitId');template=props.get('templateId');team=props.get('teamId')
    if not uid or not template or team not in ('blue','red'):raise ValueError('ReinforcementSpawn requires unitId/templateId/teamId')
    s['units'].append({'instanceId':uid,'templateId':template,'teamId':team,'position':o['cell']});fixed.append(uid);dormant.append(uid)
  for uid,over in a.get('unitOverrides',{}).items():
   u=next((u for u in s['units'] if u['instanceId']==uid),None)
   if not u or set(over)-{'hp','equippedSkillIds','remainOnDefeat'}:raise ValueError('Invalid override or Tiled-owned field: '+uid)
   u.update(over)
  # Clone only the configured story instance's template; account and other scenarios retain their originals.
  growth=read(RES/'ravenholdt/hero-growth-v1.3.json')
  for uid,build in a.get('heroBuilds',{}).items():
   u=next((u for u in s['units'] if u['instanceId']==uid and u['teamId']=='blue' and uid in fixed and uid not in a.get('nonCombatantIds',[])),None)
   if not u or not isinstance(build,dict) or not {'level','star'}<=set(build) or set(build)-{'level','star','moveRange'}:raise ValueError('Invalid temporary hero build: '+uid)
   level,star=build['level'],build['star']
   if type(level)!=int or not 1<=level<=65 or type(star)!=int or not 1<=star<=6:raise ValueError('Invalid hero level/star: '+uid)
   t=copy.deepcopy(next(t for t in pack['units'] if t['id']==u['templateId']))
   hero=next((h for h in growth['heroes'] if 'rh.'+h['id']==t['id']),None)
   if not hero:raise ValueError('Hero growth unavailable: '+uid)
   row=hero['stars'][str(star)];stats=[v+sum(int(growth['templates'][row['template_ids'][i]]['bits'][(n-2)%32]) for n in range(2,level+1)) for i,v in enumerate(row['initial'])]
   t['id']=t['id']+'__story__'+uid;t['stats'].update(dict(zip(('maxHp','atk','def','mdef'),stats)));t['stats']['matk']=stats[1]
   if 'moveRange' in build:
    if type(build['moveRange'])!=int or not 1<=build['moveRange']<=16:raise ValueError('Invalid temporary movement: '+uid)
    t['stats']['moveRange']=build['moveRange']
   pack['units'].append(t);u['templateId']=t['id']
  # NPC growth is explicitly authored per instance, never derived from player growth or account data.
  levelStats=('maxHp','atk','matk','def','mdef')
  for uid,build in a.get('enemyBuilds',{}).items():
   u=next((u for u in s['units'] if u['instanceId']==uid and u['teamId']!='blue'),None)
   if not u or not isinstance(build,dict) or set(build)!={'level','perLevel'}:raise ValueError('Invalid enemy growth: '+uid)
   level,delta=build['level'],build['perLevel']
   if type(level)!=int or not 1<=level<=65 or not isinstance(delta,dict) or set(delta)-set(levelStats) or any(type(v)!=int or not 0<=v<=1000 for v in delta.values()):raise ValueError('Invalid enemy level/growth: '+uid)
   t=copy.deepcopy(next(t for t in pack['units'] if t['id']==u['templateId']))
   t['id']=t['id']+'__story__'+uid
   for stat,v in delta.items():t['stats'][stat]+=(level-1)*v
   pack['units'].append(t);u['templateId']=t['id']
  # Presentation-only aliases are isolated per scenario instance, after growth and other overrides.
  visuals=a.get('actorVisuals',{})
  if not isinstance(visuals,dict):raise ValueError('Invalid actorVisuals')
  if visuals:
   approved={row['actor'] for row in read(RES/'story/approved_actor_catalog.json')['actors']}
   for uid,actor in visuals.items():
    u=next((u for u in s['units'] if u['instanceId']==uid),None)
    if not u or uid not in fixed or not isinstance(actor,str) or actor not in approved:raise ValueError('Invalid approved actor visual: '+str(uid))
    original=next((t for t in pack['units'] if t['id']==u['templateId']),None)
    if not original:raise ValueError('Missing combat template: '+str(uid))
    t=copy.deepcopy(original);t['id']=original['id']+'__story__'+node+'_'+uid+'__actor__'+actor
    if any(v['id']==t['id'] for v in pack['units']):raise ValueError('Duplicate visual template: '+t['id'])
    pack['units'].append(t);u['templateId']=t['id']
  s['storyRules']={'version':1,'fixedUnitIds':fixed,'nonCombatantIds':a.get('nonCombatantIds',[]),'dormantUnitIds':dormant,'regions':regions,'spawnPoints':spawns,'cameraPoints':cameras,'events':a['events'],'victory':a['victory'],'defeat':a['defeat'],'maxRounds':a['maxRounds']}
  levels={uid:b['level'] for uid,b in {**a.get('heroBuilds',{}),**a.get('enemyBuilds',{})}.items()}
  if a.get('weather'):s['storyRules']['weather']=a['weather']
  if levels:s['storyRules']['unitLevels']=levels
  if a.get('enemyAI'):s['storyRules']['enemyAI']=a['enemyAI']
  if a.get('escapeOnEnd'):s['storyRules']['escapeOnEnd']=a['escapeOnEnd']
  catalog[node]=sid;maps[sid]=a['map'][:-4];fingerprints[node]=digest(encoded(a)+d['fingerprint'].encode())
 pack['contentVersion']='story-s32-'+digest(encoded(pack))[:16]
 registry={'scenario.v11-lab':'battle-maps/v11-lab/v11-lab',**maps}
 manifest={'version':1,'scenarios':catalog,'fingerprints':fingerprints,'packHash':digest(encoded(pack)),'catalogVersion':(story['catalog'] if story else read(RES/'story/story_catalog.json'))['version'],'dialogueHash':digest(encoded({node:scripts[node] for node in catalog}))}
 return pack,manifest,registry

def validate(pack):
 # Compile actual TS validator with project-local tsc, or PATH for development. No dependencies in browser.
 with tempfile.TemporaryDirectory() as tmp:
  p=Path(tmp);f=p/'pack.json';f.write_bytes(encoded(pack));entry=ROOT/'assets/scripts/Battle/Engine/V11/ContentValidator.ts';local=ROOT/'node_modules/typescript/bin/tsc'
  cmd=['node',str(local)] if local.exists() else ['tsc']
  if os.name=='nt' and not local.exists():raise ValueError('Run npm ci once before compiling scenarios on Windows')
  subprocess.run(cmd+[str(entry),'--outDir',str(p),'--target','ES2020','--module','commonjs','--strict','--skipLibCheck','--pretty','false'],check=True,capture_output=True,timeout=45)
  js=next(p.rglob('ContentValidator.js'))
  subprocess.run(['node','-e','require(process.argv[1]).parseBattleContentPackV11(JSON.parse(require("fs").readFileSync(process.argv[2],"utf8")))',str(js),str(f)],check=True,capture_output=True,timeout=15)

def previous_registry():
 try:return REG.read_text(encoding='utf-8') if REG.is_file() else None
 except (OSError,UnicodeError):return None
def registry_source(registry,previous=None,header=REG_HEADER,ensure_ascii=True):
 """Render the generated map registry, keeping any published HD exports verbatim."""
 body=header+'\nexport const SCENARIO_MAPS: Readonly<Record<string,string>> = '+json.dumps(registry,ensure_ascii=ensure_ascii,indent=4)+';\n'
 tail=None
 if isinstance(previous,str) and 'export const SCENARIO_MAPS' in previous:
  start=previous.index('export const SCENARIO_MAPS');end=previous.find('\n};',start)
  if end!=-1:
   rest=previous[end+3:]
   # Reuse the existing HD table verbatim; publishing only regenerates SCENARIO_MAPS.
   if 'export const HD_SCENARIO_MAPS' in rest and 'export const HD_MAP_TILE_SIZE' in rest:
    tail='\n'+rest.lstrip('\n')
 if tail is None:tail=REG_HD_FALLBACK
 return (body+tail).encode('utf-8')
def publish(pack,manifest,registry,source=None,story=None,source_changes=None):
 files={OUT:encoded(pack),LOCAL:encoded(manifest),REG:registry_source(registry,previous_registry())}
 if source is not None:files[SOURCE/(source['nodeId']+'.json')]=encoded(source)
 if source_changes:
  for node,value in source_changes.items():files[SOURCE/(node+'.json')]=encoded(value) if value is not None else None
 if story is not None:files.update({RES/'story/story_catalog.json':encoded(story['catalog']),RES/'story/dialogue_scripts.json':encoded(story['scripts'])})
 backup=STATE/'scenario-backups'/str(time.time_ns());backup.mkdir(parents=True)
 old={p:p.read_bytes() if p.exists() else None for p in files};(backup/'manifest.json').write_bytes(encoded([{'path':str(p.relative_to(ROOT)).replace('\\','/'),'existed':v is not None} for p,v in old.items()]))
 for i,(p,v) in enumerate(old.items()):
  if v is not None:(backup/str(i)).write_bytes(v)
 try:
  for p,b in files.items():
   if b is None:p.unlink(missing_ok=True)
   else:atomic(p,b)
 except Exception:
  for p,b in old.items():
   if b is None:p.unlink(missing_ok=True)
   else:atomic(p,b)
  raise
 return str(backup.relative_to(ROOT)).replace('\\','/')
def restore_joint(backup_id):
 if not re.fullmatch(r'\d{10,25}',backup_id):raise ValueError('Invalid backup ID')
 folder=STATE/'scenario-backups'/backup_id;manifest=read(folder/'manifest.json')
 allowed={str(p.relative_to(ROOT)).replace('\\','/') for p in (OUT,LOCAL,REG,RES/'story/story_catalog.json',RES/'story/dialogue_scripts.json')}
 changes={};story={'catalog':read(RES/'story/story_catalog.json'),'scripts':read(RES/'story/dialogue_scripts.json')};old_nodes={x['id'] for b in story['catalog']['books'] for c in b['chapters'] for x in c['sections']}|{x['id'] for l in story['catalog'].get('storylines',[]) for c in l.get('chapters',[]) for x in c.get('sections',[])}
 seen=set()
 for i,row in enumerate(manifest):
  path=row['path'];match=re.fullmatch(r'tools/story-studio/scenarios/((?:\d+-\d+|side\.[a-z0-9]+(?:-[a-z0-9]+)*\.[1-9]\d*))\.json',path)
  if path in seen or (path not in allowed and not match):raise ValueError('Invalid backup path')
  seen.add(path);value=read(folder/str(i)) if row['existed'] and (match or path.endswith(('story_catalog.json','dialogue_scripts.json'))) else None
  if match:changes[match.group(1)]=value
  elif path.endswith('story_catalog.json'):
   if value is None:raise ValueError('Missing backup catalog')
   story['catalog']=value
  elif path.endswith('dialogue_scripts.json'):
   if value is None:raise ValueError('Missing backup dialogue')
   story['scripts']=value
 if not old_nodes<={x['id'] for b in story['catalog']['books'] for c in b['chapters'] for x in c['sections']}|{x['id'] for l in story['catalog'].get('storylines',[]) for c in l.get('chapters',[]) for x in c.get('sections',[])}:raise ValueError('Backup would remove published stable story nodes')
 pack,compiled,registry=compile_all(story=story,source_changes=changes);validate(pack)
 # Rebuild from current Tiled sources: never restore geometry; reject invalid references.
 previous=publish(pack,compiled,registry,story=story,source_changes=changes)
 return {'ok':True,'restored':True,'backup':previous,'manifest':compiled}
def main():
 ap=argparse.ArgumentParser();ap.add_argument('--publish',action='store_true');ap.add_argument('--stdin',action='store_true');ap.add_argument('--expected');ap.add_argument('--candidate');ap.add_argument('--get');ap.add_argument('--restore');ap.add_argument('--bundle',action='store_true');args=ap.parse_args()
 if args.bundle and (args.publish or args.restore or args.get):raise ValueError('Bundle is read-only')
 if args.restore:
  print(json.dumps(restore_joint(args.restore),ensure_ascii=True));return
 if args.get:
  if not ID.fullmatch(args.get):raise ValueError('Invalid node')
  p=SOURCE/(args.get+'.json');source=read(p) if p.exists() else None;print(json.dumps({'source':source,'fingerprint':digest(encoded(source))},ensure_ascii=True));return
 # Node writes UTF-8 bytes to the pipe. Never use locale-dependent text decoding.
 payload=json.loads(sys.stdin.buffer.read().decode('utf-8',errors='strict')) if args.stdin else None
 a=payload.get('source') if payload else None;story=payload.get('story') if payload else None
 if a is not None:
  node=a.get('nodeId','');
  if not ID.fullmatch(node):raise ValueError('Invalid node')
  p=SOURCE/(node+'.json');old=read(p) if p.exists() else None
  if args.expected!=digest(encoded(old)):raise ValueError('Scenario source changed; reload')
 # Optional explicit batch: apply saved rule drafts together, not one at a time.
 extras=payload.get('additionalDrafts',{}) if payload else {}
 if not isinstance(extras,dict):raise ValueError('Invalid additional scenario drafts')
 changes={}
 def check_sources():
  for node,row in extras.items():
   if not ID.fullmatch(node) or not isinstance(row,dict) or not isinstance(row.get('source'),dict) or row['source'].get('nodeId')!=node or (a and a['nodeId']==node):raise ValueError('Invalid additional scenario draft: '+node)
   p=SOURCE/(node+'.json');old=read(p) if p.exists() else None
   if row.get('expectedSource')!=digest(encoded(old)):raise ValueError('Scenario source changed; reload: '+node)
   changes[node]=row['source']
 check_sources()
 before={p:digest(p.read_bytes()) for p in (RES/'story/story_catalog.json',RES/'story/dialogue_scripts.json')}
 if payload and payload.get('storyHashes')!= {p.name:h for p,h in before.items()}:raise ValueError('Published story changed; reload')
 pack,manifest,registry=compile_all(a,story,source_changes=changes);validate(pack)
 candidate=digest(encoded([pack,manifest,registry,story,sorted(changes)]))
 if args.publish and payload:
  if args.candidate!=candidate:raise ValueError('Preview expired: map, source or dialogue changed; validate again')
  if any(digest(p.read_bytes())!=h for p,h in before.items()):raise ValueError('Published story changed during compile')
  if digest(encoded(read(SOURCE/(a['nodeId']+'.json')) if (SOURCE/(a['nodeId']+'.json')).exists() else None))!=args.expected:raise ValueError('Scenario source changed during compile')
  check_sources()
  if compile_all(a,story,source_changes=changes)[1]!=manifest:raise ValueError('Map changed during compile')
 backup=publish(pack,manifest,registry,a,story,source_changes=changes) if args.publish else None
 print(json.dumps({'ok':True,'published':args.publish,'manifest':manifest,'candidate':candidate,'backup':backup,**({'pack':pack,'registry':registry} if args.bundle else {})},ensure_ascii=True))
if __name__=='__main__':
 try:main()
 except subprocess.CalledProcessError as e:print(json.dumps({'error':(e.stderr or e.stdout or b'validation failed').decode(errors='replace')},ensure_ascii=True));sys.exit(1)
 except Exception as e:print(json.dumps({'error':str(e)},ensure_ascii=True));sys.exit(1)

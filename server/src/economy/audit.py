"""A08-01 read-only economic source inventory; no production mutation or new rules."""
import argparse
import csv
import hashlib
import json
import re
from collections import defaultdict
from pathlib import Path
from server.src.fortress.content_validator import validate_content, expand_production

ROOT = Path(__file__).resolve().parents[3]
F = 'assets/resources/fortress/fortress_content.json'
S = 'assets/resources/story/story_catalog.json'
OFF = 'assets/resources/story/offline_battle_catalog.json'
B = 'assets/resources/v11packs/story-battles.json'
H = 'assets/resources/ravenholdt/hero-growth-v1.3.json'
X = 'assets/resources/ravenholdt/m3-dev-experience-curve.json'
D = 'assets/scripts/HeroState/HeroDevelopmentAccountRH.ts'
E = 'assets/scripts/HeroState/EquipmentCatalogRH.ts'
M = 'assets/scripts/HeroState/EquipmentGrowth16RH.ts'
A = 'assets/scripts/Story/AccountStoryState.ts'
OLD = 'server/src/battle/scenarios.dev113.json'
LAB = 'server/src/battle/scenarios.dev.json'
AUTH = 'server/src/battle/architecture/authority-v1/contract.json'
SOURCES = (F,S,OFF,B,H,X,D,E,M,A,OLD,LAB,AUTH)
MAX = 2**53-1

def json_text(data):
    return json.dumps(data, ensure_ascii=False, indent=2, sort_keys=True, allow_nan=False)+'\n'

def digest(data):
    return hashlib.sha256(data).hexdigest()

def canonical(data):
    return json.dumps(data,ensure_ascii=False,sort_keys=True,separators=(',',':'),allow_nan=False).encode()

def unique(rows, key):
    result = {}
    for row in rows:
        k = row[key]
        if not isinstance(k,str) or not k or k in result: raise ValueError('duplicate/invalid ID: '+str(k))
        result[k] = row
    return result

def integer(n, low=0, high=MAX):
    if type(n) is not int or not low<=n<=high: raise ValueError('invalid integer: '+str(n))
    return n

def match(text, pattern):
    found = re.findall(pattern,text)
    if len(found)!=1: raise ValueError('source expression not uniquely recognized: '+pattern)
    return found[0]

def build(root=ROOT):
    raw={p:(root/p).read_bytes() for p in SOURCES}
    def j(p): return json.loads(raw[p].decode('utf-8-sig'))
    def t(p): return raw[p].decode('utf-8-sig')
    f, s, off, b, h, xp = map(j,(F,S,OFF,B,H,X))
    errors=validate_content(f)
    if errors: raise ValueError('fortress source invalid: '+str(errors))
    resources=unique(f['resources'],'id'); buildings=unique(f['buildings'],'id'); tech=unique(f['tech']['nodes'],'id')
    heroes=unique(h['heroes'],'id')
    # Narrow extraction of current literal definitions. Changed syntax fails closed;
    # a new source digest never becomes approved merely by regenerating this audit.
    dev,eq,mask,story=t(D),t(E),t(M),t(A)
    exp_id=match(dev,r"export const BIG_EXP_ITEM_ID='([^']+)';")
    exp_name=match(dev,r"export const BIG_EXP_ITEM_NAME='([^']+)';")
    exp_value=int(match(dev,r'export const BIG_EXP_ITEM_VALUE=(\d+);'))
    frag_id=match(dev,r"export const HERO_STAR_FRAGMENT_ID_RH='([^']+)';")
    frag_name=match(dev,r"export const HERO_STAR_FRAGMENT_NAME_RH='([^']+)';")
    frag_cost={k:int(v) for k,v in re.findall(r'(\d+):(\d+)',match(dev,r'HERO_STAR_COST_RH:Readonly<Record<number,number>>=\{([^}]+)\};'))}
    caps={k:int(v) for k,v in re.findall(r'(\w+):(\d+)',match(eq,r'EQUIPMENT_ENHANCEMENT_CAP_RH:Readonly<Record<EquipmentQualityRH,number>>=\{([^}]+)\}'))}
    if set(caps)!={'common','uncommon','rare','legendary'}: raise ValueError('unknown equipment quality scheme')
    templates=[]
    # This source uses one object per line for each equipment template.
    block=match(eq,r'EQUIPMENT_TEMPLATES_RH:readonly EquipmentTemplateRH\[\]=\[([\s\S]*?)\] as const;')
    for line in block.splitlines():
        if not line.strip(): continue
        tid,name,kind,slot,prof,ok=match(line,r"\{id:'([^']+)',name:'([^']+)',level:1,kind:'([^']+)',slot:'([^']+)',allowedProfessionIds:(\[[^\]]+\]|ALL),approvedStats:(true|false)")
        allowed=re.findall(r"'([^']+)'",prof) if prof!='ALL' else re.findall(r"'([^']+)'",match(eq,r'const ALL=\[([^\]]+)\] as const;'))
        row={'id':tid,'name':name,'kind':kind,'slot':slot,'professions':allowed,'statsImplemented':ok=='true','grantApproved':False,'costApproved':False}
        if ok=='true':
            base,symbol=match(line,r'baseStats:\[([^\]]+)\],growthMask16:(\w+)')
            base=[int(v) for v in base.split(',')]
            bits={k:int(v,0) for k,v in re.findall(r'(hp|atk|pdef|mdef):(0x[0-9a-f]+|\d+)',match(mask,rf'export const {symbol}:EquipmentGrowthMask16RH=\{{([^}}]+)\}};'))}
            if len(base)!=4 or set(bits)!={'hp','atk','pdef','mdef'} or any(not 0<=v<=65535 for v in bits.values()): raise ValueError('bad equipment growth')
            row.update(baseStats=base,growthMask16=bits,implementedQualities=['legendary'])
        else: row['implementedQualities']=[]
        templates.append(row)
    unique(templates,'id')
    required=xp['requiredPerLevel']; maxlevel=int(match(dev,r'export const HERO_MAX_LEVEL=(\d+);'))
    if len(required)!=maxlevel-1 or any(integer(v,1)!=100+i*50 for i,v in enumerate(required)): raise ValueError('hero XP curve differs from recognized implementation; review required')
    if j(LAB)['heroXpRequiredByLevel']!=required: raise ValueError('legacy XP curve mismatch')
    if 'xp>=100*level' not in story or 'reward.base+(firstClear?reward.firstClear:0)' not in story: raise ValueError('account XP implementation changed')
    default_base,default_first=map(int,match(story,r'DEFAULT_STORY_REWARD:AccountExperienceReward=Object.freeze\(\{base:(\d+),firstClear:(\d+)\}\)'))
    compiled=unique(b['scenarios'],'id'); old=unique(j(OLD)['scenarios'],'scenarioId')
    sections=[]
    for book in s['books']:
        for chapter in book.get('chapters',[]):
            for section in chapter['sections']:
                sid=section['id']; scenario=off['scenarios'].get(sid)
                authored=section.get('accountExperience')
                if authored is not None:
                    if set(authored)!={'base','firstClear'}: raise ValueError('invalid authored XP')
                    for v in authored.values(): integer(v,0,1000000)
                if scenario and (scenario not in compiled or scenario not in old or authored!=old[scenario]['accountExperience']): raise ValueError('story scenario/legacy XP mismatch: '+sid)
                sections.append({'id':sid,'title':section['title'],'scenarioId':scenario,'authoredAccountXp':authored,'status':'candidate_preview_only' if scenario else 'not_configured','permanentRewardApproved':False})
    unique(sections,'id')
    authority=j(AUTH)
    if authority['contentSha256']!=digest(raw[B]): raise ValueError('authority content hash differs')
    if authority['previewRewardPolicy']!='none' or authority['officialRewardIntegration']['enabled'] is not False: raise ValueError('preview reward boundary changed')
    flows=[]
    def flow(domain,event,rid,direction,amount,unit,origin,status):
        flows.append(dict(domain=domain,event=event,resourceId=rid,direction=direction,amount=amount,unit=unit,source=origin,status=status))
    for bid,building in buildings.items():
        for lv in building['levels']:
            for rid,n in lv.get('cost',{}).items(): flow('fortress',f'{bid}:Lv{lv["level"]}',rid,'sink',integer(n),'per_upgrade',F,'existing_config')
    for node in tech.values():
        for rid,n in node.get('cost',{}).items(): flow('fortress',node['id'],rid,'sink',integer(n),'per_research',F,'existing_config')
    for building in expand_production(f)['buildings']:
        for lv in building['levels']:
            for rid,n in lv.get('produces',{}).items(): flow('fortress',f'{building["id"]}:Lv{lv["level"]}',rid,'source',n,'per_hour_before_bonus',F,'existing_config')
    for sec in sections:
        if sec['authoredAccountXp'] is not None:
            for key,n in sec['authoredAccountXp'].items(): flow('story',sec['id']+':'+key,'accountXp','source',n,'per_event',S,'legacy_only')
    for star,cost in frag_cost.items(): flow('hero','lorn:star'+star,frag_id,'sink',cost,'per_upgrade',D,'offline_only')
    flow('hero','consume_essence',exp_id,'sink',1,'per_item',D,'offline_only')
    flow('hero','consume_essence','heroXp','source',exp_value,'per_item',D,'offline_only')
    for outcome,n in xp['heroExperienceByOutcome'].items(): flow('hero','development_battle:'+outcome,'heroXp','source',integer(n),'per_hero',X,'development_only')
    flow('expedition','regeneration','stamina','source',1,'per_'+str(f['stamina']['regenSecPerPoint'])+'_seconds',F,'existing_config')
    for key in ('perBattle','perBattleWithRelic'): flow('expedition',key,'stamina','sink',f['stamina']['cost'][key],'per_battle',F,'configured_not_connected')
    stack=[{'id':exp_id,'name':exp_name,'kind':'item','storage':'player_item','status':'offline_only','productionGrantApproved':False},{'id':frag_id,'name':frag_name,'kind':'item','storage':'player_item','status':'offline_only','productionGrantApproved':False}]
    # Do not alias existing fortress gold to a new player_item currency.
    registry=[{'id':r['id'],'name':r['name'],'kind':'fortress_resource','storage':'fortress_resource','status':'existing_config','productionGrantApproved':False} for r in resources.values()]+stack+[
        {'id':'stamina','name':'体力','kind':'meter','storage':'fortress runtime','status':'existing_config','productionGrantApproved':False},
        {'id':'accountXp','name':'账号经验','kind':'progression','storage':'legacy dev113_account_story_xp; production pending','status':'legacy_only','productionGrantApproved':False},
        {'id':'heroXp','name':'英雄经验','kind':'progression','storage':'player_hero_global','status':'development_only','productionGrantApproved':False},
        {'id':'premiumCurrency','name':'购买货币（渠道键）','kind':'unregistered_channel','storage':None,'status':'unpriced','productionGrantApproved':False},
        {'id':'staminaPotion','name':'体力药剂（渠道键）','kind':'unregistered_channel','storage':None,'status':'unpriced','productionGrantApproved':False},
        {'id':'dev.battle.token','name':'历史测试代币','kind':'excluded_test_item','storage':'legacy player_item','status':'excluded','productionGrantApproved':False}]
    unique(registry,'id')
    for row in registry:
        rid=row['id']; row['knownSources']=sorted({r['event'] for r in flows if r['resourceId']==rid and r['direction']=='source'}); row['knownSinks']=sorted({r['event'] for r in flows if r['resourceId']==rid and r['direction']=='sink'})
    # Hall-only cap screening, not a claim of actual live reachability (granary/bonuses not included).
    hall_cap={rid:r['capBase']+r['capIncPerKeepLevel']*(buildings['HL01']['maxLevel']-1) for rid,r in resources.items()}
    exceeds=[{**r,'hallOnlyMaxCap':hall_cap[r['resourceId']]} for r in flows if r['domain']=='fortress' and r['direction']=='sink' and r['amount']>hall_cap[r['resourceId']]]
    report={'schemaVersion':1,'status':'candidate_review_only','productionEnabled':False,'sources':{p:digest(v) for p,v in sorted(raw.items())},'resources':registry,'fortress':{'resources':list(resources.values()),'stamina':f['stamina'],'productionCurve':f['fortress']['productionCurve'],'queueSlots':f['fortress']['queueSlots'],'cancel':f['cancel'],'buildings':len(buildings),'techNodes':len(tech),'hallOnlyMaxCap':hall_cap,'buildingUnlocks':[{'id':b['id'],'name':b['name'],'unlockRequires':b.get('unlockRequires',{}),'maxLevel':b['maxLevel'],'baseProduction':b.get('production',{})} for b in buildings.values()],'techEffects':[{'id':n['id'],'tier':n['tier'],'tree':n['tree'],'requires':n.get('requires',[]),'requiresBuilding':n.get('requiresBuilding'),'productionBonus':n.get('productionBonus',[]),'gameplayBonus':n.get('gameplayBonus',{})} for n in tech.values()],'hallLevel2Cost':buildings['HL01']['levels'][1]['cost']},'hero':{'templates':[{'id':v['id'],'name':v['name'],'professionId':v['professionId'],'grantApproved':False} for v in heroes.values()],'maxLevel':maxlevel,'requiredPerLevel':required,'totalXpToCap':sum(required),'devXpByOutcome':xp['heroExperienceByOutcome'],'essence':{'id':exp_id,'xp':exp_value,'offlineDemoStartingCount':int(match(dev,r'BIG_EXP_ITEM_START_COUNT=(\d+);'))},'lornFragments':{'id':frag_id,'costByCurrentStar':frag_cost,'offlineDemoStartingCount':int(match(dev,r'HERO_STAR_FRAGMENT_START_RH=(\d+);'))}},'equipment':{'qualityCaps':caps,'templates':templates,'historicalLegendaryCap':h['equipment']['max_legendary_upgrade'],'enhancementCosts':None},'story':{'sections':sections,'legacyDefault':{'base':default_base,'firstClear':default_first},'legacyBaseAwardedOn':['victory','defeat','draw'],'accountXpRequirement':'100 * currentLevel','previewRewardPolicy':'none'},'flows':flows,'risks':{'hallOnlyCapExceedances':exceeds,'refundBpWithinOriginalSpend':0<=f['cancel']['refundPartialBp']<=f['cancel']['refundFullBp']<=10000,'unpricedChannels':[r['key'] for r in f['stamina']['replenish']['channels'] if r['amount'] is None], 'missingGrantPaths':[exp_id,frag_id,'hero acquisition','equipment drops','fortress initial provisioning','official story XP'], 'unresolved':['legacy base account XP on defeat/draw; retry farming policy','historical +18 vs implemented +16 equipment cap','fortress capacity and unlock bootstrap; no approved starting grant','no confirmed item/hero/equipment reward catalog','no approved enhancement costs','legacy fortress resources vs A06 stack migration','A02 and workshop damage/skill differences','full economy loop and anti-arbitrage not yet provable']}}
    report['auditId']='a08-audit-'+digest(canonical(report))[:24]
    return report

def write(root, out):
    report=build(root); out.mkdir(parents=True,exist_ok=True)
    (out/'inventory.json').write_text(json_text(report),encoding='utf-8')
    columns=('domain','event','resourceId','direction','amount','unit','source','status')
    with (out/'flows.csv').open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.DictWriter(f,fieldnames=columns); w.writeheader(); w.writerows(report['flows'])
    with (out/'resources.csv').open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.writer(f);w.writerow(['id','name','kind','storage','status','productionGrantApproved','knownSourceCount','knownSinkCount']);w.writerows([r['id'],r['name'],r['kind'],r['storage'],r['status'],r['productionGrantApproved'],len(r['knownSources']),len(r['knownSinks'])] for r in report['resources'])
    return report

def main():
    p=argparse.ArgumentParser(description=__doc__); p.add_argument('--root',type=Path,default=ROOT);p.add_argument('--out',type=Path);p.add_argument('--verify',type=Path);a=p.parse_args()
    if a.out and a.verify: p.error('choose --out or --verify')
    report=write(a.root,a.out) if a.out else build(a.root)
    if a.verify and json.loads(a.verify.read_text(encoding='utf-8'))!=report: raise SystemExit('A08 source audit differs; review before regenerating')
    print(json_text({'auditId':report['auditId'],'resources':len(report['resources']),'flows':len(report['flows']),'heroes':len(report['hero']['templates']),'equipment':len(report['equipment']['templates']),'sections':len(report['story']['sections']),'productionEnabled':False}))
if __name__=='__main__': main()

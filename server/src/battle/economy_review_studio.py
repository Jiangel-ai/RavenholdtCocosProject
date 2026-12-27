"""A05-02-R1 offline authoring/review only. No task execution or asset mutation."""
from __future__ import annotations
import argparse, copy, json, re
from collections import defaultdict
from pathlib import Path
from . import economy_studio as base
from .studio_release import strict_json, read_regular, need
from ..fortress.story_fortress_v1 import manifest, validate_manifest
from ..economy.starter_review import grants
from ..economy.longitudinal import inputs

STATS=('hp','atk','pdef','mdef')
DRAFT='RH_ECONOMY_REVIEW_DRAFT'
REVIEW='RH_ECONOMY_REVIEW_CANDIDATE'
TASK_ID=re.compile(r'newbie\.[a-z][a-z0-9_]{0,39}\Z')

def context(reward_file, region):
    ctx=base.context(); reward=base.verify_file(reward_file,ctx)
    need(reward['draft']['binding']['kind']=='authority-default','DEFAULT_AUTHORITY_REQUIRED')
    report=ctx[0]; digest=base.sha(base.canonical(reward)); joint=manifest(region,digest)
    return {'reward':reward,'joint':joint,'auditId':report['auditId'],'equipment':report['equipment']['templates'],
            'qualityCaps':report['equipment']['qualityCaps'],'items':[{k:r[k] for k in ('id','name')} for r in report['resources'] if r['kind']=='item'],
            'itemEffects':{report['hero']['essence']['id']:{'effect':'heroXp','amount':report['hero']['essence']['xp']},report['hero']['lornFragments']['id']:{'effect':'lornAscension','costs':report['hero']['lornFragments']['costByCurrentStar']}},
            'resources':[{k:r[k] for k in ('id','name')} for r in report['resources'] if r['kind']=='fortress_resource']}

def template(ctx):
    return {'schemaVersion':1,'purpose':DRAFT,'productionEnabled':False,'mutationEnabled':False,
            'auditId':ctx['auditId'],'jointManifest':copy.deepcopy(ctx['joint']),'equipmentProposals':[], 'itemProposals':[], 'tasks':[]}

def catalog(ctx):
    return copy.deepcopy({k:v for k,v in ctx.items() if k!='reward'})

def text(s, maximum):
    need(type(s) is str and 0<len(s.strip())<=maximum and len(s)<=maximum and not any(ord(c)<32 for c in s),'INVALID_TEXT')
    return s

def unique(rows, key):
    seen=set()
    for row in rows:
        k=row[key];need(k not in seen,'DUPLICATE_'+key);seen.add(k)
    return seen

def compile_draft(d,ctx):
    base.shape(d,'schemaVersion purpose productionEnabled mutationEnabled auditId jointManifest equipmentProposals itemProposals tasks')
    need(type(d['schemaVersion']) is int and d['schemaVersion']==1 and d['purpose']==DRAFT and d['productionEnabled'] is False and d['mutationEnabled'] is False,'REVIEW_ONLY')
    need(d['auditId']==ctx['auditId'],'AUDIT_MISMATCH')
    need(type(d['jointManifest']) is dict and d['jointManifest'].get('productionEnabled') is False,'JOINT_REVIEW_ONLY')
    j=validate_manifest(d['jointManifest'],ctx['joint']['region'],ctx['joint']['rewardSha256'])
    need(j['firstClearResources']==d['jointManifest']['firstClearResources'],'INVALID_JOINT')
    # Same conservative upper bound as the joint listener; task rewards are separate review-only claims.
    def upper(rows):return sum(r['quantity'] if r['kind']=='equipmentGrant' else 1 for r in rows)
    for sid,g in j['firstClearResources'].items():
        p=ctx['reward']['draft']['rules'][sid]['first']
        need(len(g)+upper(p['fixed'])+sum(max(upper(e['rewards']) for e in pool['entries']) for pool in p['pools'])<=100,'COMBINED_BATCH_LIMIT')
    eq={e['id']:e for e in ctx['equipment']}; items=ctx['itemEffects']; resources={r['id'] for r in ctx['resources']}
    projections=[]
    for e in base.array(d['equipmentProposals'],len(eq)):
        base.shape(e,'templateId baseStats growthMask16 note'); t=e['templateId'];need(type(t) is str and t in eq,'UNKNOWN_EQUIPMENT')
        # Already implemented attributes remain read-only: proposals only fill missing definitions.
        need(not eq[t]['statsImplemented'],'IMPLEMENTED_STATS_READ_ONLY')
        base.shape(e['baseStats'],' '.join(STATS));base.shape(e['growthMask16'],' '.join(STATS))
        for k in STATS:base.integer(e['baseStats'][k],0,100000);base.integer(e['growthMask16'][k],0,65535)
        text(e['note'],200)
        for level in range(17):
            projections.append({'templateId':t,'level':level,**{k:e['baseStats'][k]+(e['growthMask16'][k]>>(16-level)).bit_count() for k in STATS}})
    unique(d['equipmentProposals'],'templateId')
    for i in base.array(d['itemProposals'],len(items)):
        base.shape(i,'templateId description proposedEffect');need(type(i['templateId']) is str and i['templateId'] in items,'UNKNOWN_ITEM');text(i['description'],200)
        effect=i['proposedEffect'];current=items[i['templateId']]
        if current['effect']=='heroXp':
            base.shape(effect,'effect amount');need(effect['effect']=='heroXp','EFFECT_KIND_READ_ONLY');base.integer(effect['amount'],1)
        else:
            base.shape(effect,'effect costs');need(effect['effect']=='lornAscension','EFFECT_KIND_READ_ONLY');base.shape(effect['costs'],'3 4 5')
            for n in effect['costs'].values():base.integer(n,1)
        # Candidate numbers are not loaded by GrowthService; no new effect kinds or templates.
    unique(d['itemProposals'],'templateId')
    tasks=base.array(d['tasks'],50); task_budget=[]
    for t in tasks:
        base.shape(t,'id title trigger prerequisites rewards');need(type(t['id']) is str and TASK_ID.fullmatch(t['id']) is not None,'INVALID_TASK_ID');text(t['title'],80)
        tr=t['trigger'];base.shape(tr,'kind value')
        if tr['kind']=='firstClear':need(type(tr['value']) is str and tr['value'] in j['firstClearResources'],'UNKNOWN_STAGE')
        elif tr['kind']=='hallAtLeast':base.integer(tr['value'],1,5)
        else:raise ValueError('UNKNOWN_TRIGGER')
        pre=base.array(t['prerequisites'],50);need(all(type(x) is str and TASK_ID.fullmatch(x) is not None for x in pre) and len(set(pre))==len(pre),'INVALID_PREREQUISITES')
        seen=set(); rows=base.array(t['rewards'],100)
        for r in rows:
            need(type(r) is dict,'INVALID_REWARD'); k=r.get('kind')
            base.shape(r,'kind templateId quantity quality' if k=='equipmentGrant' else 'kind templateId quantity')
            tid=r['templateId'];need(type(tid) is str,'INVALID_TEMPLATE')
            if k=='stack':need(tid in items,'UNKNOWN_ITEM')
            elif k=='fortressResource':need(tid in resources,'UNKNOWN_RESOURCE')
            elif k=='equipmentGrant':need(tid in eq and type(r['quality']) is str and r['quality'] in eq[tid]['implementedQualities'],'UNIMPLEMENTED_EQUIPMENT')
            else:raise ValueError('UNKNOWN_REWARD_KIND')
            base.integer(r['quantity'],1,100 if k=='equipmentGrant' else base.LIMIT)
            key=(k,tid,r.get('quality',''));need(key not in seen,'DUPLICATE_REWARD');seen.add(key)
            task_budget.append({'taskId':t['id'],'kind':k,'templateId':tid,'quality':r.get('quality',''),'quantity':r['quantity']})
        need(upper(rows)<=100,'TASK_BATCH_LIMIT')
    ids=unique(tasks,'id'); by={t['id']:t for t in tasks}; order=[]; visiting=set(); done=set()
    def visit(k):
        need(k in ids,'UNKNOWN_PREREQUISITE');need(k not in visiting,'TASK_CYCLE')
        if k in done:return
        visiting.add(k)
        for pre in sorted(by[k]['prerequisites']):visit(pre)
        visiting.remove(k);done.add(k);order.append(k)
    for k in sorted(ids):visit(k)
    # Only fixed, one-time, non-executable tasks. No repeat/reset, no client eligibility inputs.
    normalized=copy.deepcopy(d)
    for k,key in [('equipmentProposals','templateId'),('itemProposals','templateId'),('tasks','id')]:normalized[k].sort(key=lambda x:x[key])
    for t in normalized['tasks']:
        t['prerequisites'].sort();t['rewards'].sort(key=base.asset_key)
    totals=defaultdict(int)
    for r in task_budget:totals[(r['kind'],r['templateId'],r['quality'])]+=r['quantity']
    one_time=defaultdict(lambda:dict(storyAssetMax=0,stageResourceMax=0,taskMax=0))
    for row in base.budget(ctx['reward']):
        if row['phase']=='first' and row['kind']!='heroXpPerParticipant':
            one_time[(row['kind'],row['templateId'],row['quality'])]['storyAssetMax']+=row['maximum']
    for g in j['firstClearResources'].values():
        for tid,n in g.items():one_time[('fortressResource',tid,'')]['stageResourceMax']+=n
    for k,n in totals.items():one_time[k]['taskMax']+=n
    combined=[{'kind':k,'templateId':tid,'quality':q,**cols,'combinedUpper':sum(cols.values())} for (k,tid,q),cols in sorted(one_time.items())]
    return json.loads(base.canonical({'schemaVersion':1,'purpose':REVIEW,'productionEnabled':False,'mutationEnabled':False,'taskExecutionEnabled':False,
            'draft':normalized,'taskOrder':order,'equipmentProjection':sorted(projections,key=lambda x:(x['templateId'],x['level'])),
            'taskBudget':sorted(task_budget,key=lambda x:(x['taskId'],x['kind'],x['templateId'],x['quality'])),
            'taskTotals':[{'kind':k,'templateId':tid,'quality':q,'maximum':n} for (k,tid,q),n in sorted(totals.items())],
            'combinedOneTimeBudget':combined,
            'stageResourceBudget':[{'scenarioId':sid,'templateId':r,'quantity':n} for sid,g in sorted(j['firstClearResources'].items()) for r,n in sorted(g.items())],
            'jointManifestSha256':base.sha(base.canonical(j)),'warnings':['TASK_REWARDS_ADDITIVE_NOT_EXECUTABLE','NO_LIVENESS_OR_ECONOMIC_APPROVAL','EQUIPMENT_AND_ITEM_PROPOSALS_NOT_RUNTIME_DEFINITIONS']}))

def verify_file(path,ctx):
    raw=read_regular(Path(path));need(Path(path).name==base.sha(raw)+'.json','REVIEW_HASH_MISMATCH')
    c=strict_json(raw);need(base.canonical(compile_draft(c['draft'],ctx))==raw,'REVIEW_CONTENT_MISMATCH');return c

def example(ctx):
    d=template(ctx);content,*_=inputs();d['jointManifest']['firstClearResources']=grants(content,'lean')
    # Tutorial tasks deliberately carry no additional resource reward: avoid double-funding A08 example.
    d['tasks']=[{'id':'newbie.first_clear','title':'首次通关0-1','trigger':{'kind':'firstClear','value':'story.0-1'},'prerequisites':[],'rewards':[]},
                {'id':'newbie.hall_two','title':'黑鸦大厅达到2级','trigger':{'kind':'hallAtLeast','value':2},'prerequisites':['newbie.first_clear'],'rewards':[]},
                {'id':'newbie.second_clear','title':'首次通关0-2','trigger':{'kind':'firstClear','value':'story.0-2'},'prerequisites':['newbie.first_clear'],'rewards':[]},
                {'id':'newbie.hall_five','title':'建立金币自主生产','trigger':{'kind':'hallAtLeast','value':5},'prerequisites':['newbie.hall_two','newbie.second_clear'],'rewards':[]}]
    return d

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('command',choices=('template','catalog','example','compile','verify','export-manifest'));p.add_argument('--reward-file',type=Path,required=True);p.add_argument('--region',choices=('cn','global'),required=True);p.add_argument('--draft',type=Path);p.add_argument('--file',type=Path);p.add_argument('--out',type=Path,required=True);a=p.parse_args();ctx=context(a.reward_file,a.region)
    if a.command=='compile':print(base.write_release(compile_draft(strict_json(read_regular(a.draft)),ctx),a.out));return
    if a.command in ('verify','export-manifest'):
        c=verify_file(a.file,ctx);obj=c if a.command=='verify' else c['draft']['jointManifest']
    else:obj={'template':template,'catalog':catalog,'example':example}[a.command](ctx)
    # No overwrite and no runtime activation. Exported manifest is the only existing consumable format.
    with a.out.open('xb') as f:f.write(base.canonical(obj))
    print(base.sha(base.canonical(obj)),a.out)
if __name__=='__main__':main()

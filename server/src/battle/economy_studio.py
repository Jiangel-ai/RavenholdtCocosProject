"""A05-02: pure candidate reward compiler and immutable version-bound review files.
No database mutation, production approval or settlement endpoint.
"""
from __future__ import annotations
import argparse
from collections import defaultdict
from fractions import Fraction
import copy
import json
import os
import tempfile
from pathlib import Path
from .runtime_v1 import Runtime, canonical, sha, PROFILE
from .studio_release import Store, strict_json, read_regular, need
from server.src.economy.policy import load_verified, load_policy

LIMIT = 1_000_000
PHASES = ('first', 'repeat')

def shape(value, keys):
    need(type(value) is dict and set(value) == set(keys.split()), 'INVALID_FIELDS: '+keys)

def integer(n, low=0, high=LIMIT):
    need(type(n) is int and low <= n <= high, 'INVALID_INTEGER')
    return n

def array(a, maximum):
    need(type(a) is list and len(a) <= maximum, 'INVALID_LIST')
    return a

def binding(store=None, release=None):
    if store is None:
        need(release is None, 'RELEASE_REQUIRES_STORE')
        rt = Runtime(); rt.verify_source()
        b = {'kind':'authority-default','runtimeProfile':PROFILE,'engineSha256':rt.engine_sha,'contentSha256':rt.content_sha}
    else:
        m, rt, _ = store.load(release)
        b = {'kind':'studio-release','region':m['region'],'releaseId':release,'runtimeProfile':PROFILE,'engineSha256':rt.engine_sha,'contentSha256':rt.content_sha}
    return b, {s['id'] for s in rt.pack()['scenarios']}

def context(store=None, release=None):
    report=load_verified(); policy=load_policy(); b, scenarios=binding(store,release)
    supported=scenarios & set(policy['rules'])
    need(bool(supported), 'NO_CONFIGURED_STORY_SCENARIOS')
    return report, policy, b, supported

def template(ctx):
    report, policy, b, scenarios=ctx
    def phase(): return {'fixed':[], 'pools':[], 'heroXpPerParticipant':0}
    return {'schemaVersion':1,'purpose':'RH_ECONOMY_DRAFT','productionEnabled':False,'binding':copy.deepcopy(b),'auditId':report['auditId'],
            'rules':{s:{k:phase() for k in PHASES} for s in sorted(scenarios)},'enhancementCosts':[]}

def catalog(ctx):
    report, policy, b, scenarios=ctx
    return copy.deepcopy({'binding':b,'auditId':report['auditId'],'items':[{k:r[k] for k in ('id','name')} for r in report['resources'] if r['kind']=='item'],
            'equipment':report['equipment']['templates'],'qualityCaps':report['equipment']['qualityCaps'],
            'scenarios':{s:policy['rules'][s] for s in sorted(scenarios)},'productionEnabled':False})

def compile_draft(draft, ctx):
    report, policy, b, scenarios=ctx
    shape(draft,'schemaVersion purpose productionEnabled binding auditId rules enhancementCosts')
    need(type(draft['schemaVersion']) is int and draft['schemaVersion']==1 and draft['purpose']=='RH_ECONOMY_DRAFT' and draft['productionEnabled'] is False,'NOT_CANDIDATE_DRAFT')
    need(draft['binding']==b and draft['auditId']==report['auditId'],'BINDING_MISMATCH')
    items={r['id'] for r in report['resources'] if r['kind']=='item'}
    eq={r['id']:r['implementedQualities'] for r in report['equipment']['templates']}
    caps=report['equipment']['qualityCaps']
    def line(row):
        need(type(row) is dict,'INVALID_ASSET')
        if row.get('kind')=='stack':
            shape(row,'kind templateId quantity'); need(type(row['templateId']) is str and row['templateId'] in items,'UNKNOWN_ITEM'); integer(row['quantity'],1)
        elif row.get('kind')=='equipmentGrant':
            shape(row,'kind templateId quality quantity'); need(type(row['templateId']) is str and type(row['quality']) is str and row['quality'] in eq.get(row['templateId'],()),'UNIMPLEMENTED_EQUIPMENT'); integer(row['quantity'],1,100)
        else: raise ValueError('INVALID_ASSET_KIND')
        return row
    def lines(rows): return [line(r) for r in array(rows,100)]
    def upper(rows): return sum(r['quantity'] if r['kind']=='equipmentGrant' else 1 for r in rows)
    def phase(p):
        shape(p,'fixed pools heroXpPerParticipant'); fixed=lines(p['fixed']); pools=[]; worst=upper(fixed)
        for pool in array(p['pools'],20):
            shape(pool,'entries'); es=[]; maxima=[]; weight=0
            for e in array(pool['entries'],100):
                shape(e,'weight rewards'); w=integer(e['weight'],1); weight+=w; rr=lines(e['rewards']); maxima.append(upper(rr)); es.append({'weight':w,'rewards':rr})
            need(es and weight<=LIMIT,'INVALID_POOL'); worst+=max(maxima); pools.append({'entries':es})
        need(worst<=100,'BATCH_LINE_LIMIT')
        return {'fixed':fixed,'pools':pools,'heroXpPerParticipant':integer(p['heroXpPerParticipant'])}
    need(type(draft['rules']) is dict and set(draft['rules'])==scenarios,'SCENARIO_SET_MISMATCH')
    rules={}
    for sid,r in sorted(draft['rules'].items()):
        shape(r,'first repeat'); rules[sid]={k:phase(r[k]) for k in PHASES}
    costs=[]; seen=set()
    for c in array(draft['enhancementCosts'],100):
        shape(c,'templateId quality fromLevel materials'); t,q,l=c['templateId'],c['quality'],c['fromLevel']
        need(type(t) is str and type(q) is str and q in eq.get(t,()),'UNIMPLEMENTED_EQUIPMENT'); integer(l,0,caps[q]-1)
        need((t,q,l) not in seen,'DUPLICATE_COST');seen.add((t,q,l))
        m=c['materials'];need(type(m) is dict and m and set(m)<=items,'INVALID_COST_MATERIAL')
        for v in m.values():integer(v,1)
        costs.append(c)
    normalized={**draft,'rules':rules,'enhancementCosts':sorted(costs,key=lambda c:(c['templateId'],c['quality'],c['fromLevel']))}
    # Canonical JSON round trip ensures the returned candidate does not alias input.
    return json.loads(canonical({'schemaVersion':1,'purpose':'RH_ECONOMY_CANDIDATE','productionEnabled':False,'mutationEnabled':False,'draft':normalized,'accountPolicyId':policy['policyId']}))

def write_release(candidate, out):
    raw=canonical(candidate); rid=sha(raw); out=Path(out);out.mkdir(parents=True,exist_ok=True)
    need(len(raw)<=16*1024*1024,'RELEASE_FILE_TOO_LARGE')
    p=out/(rid+'.json')
    fd,tmp=tempfile.mkstemp(prefix='.economy-',dir=out)
    try:
        with os.fdopen(fd,'wb') as f:f.write(raw);f.flush();os.fsync(f.fileno())
        try:os.link(tmp,p)  # atomic no-overwrite publish on local filesystem
        except FileExistsError:need(read_regular(p)==raw,'RELEASE_COLLISION')
    finally:os.unlink(tmp)
    return p

def verify_file(path,ctx):
    path=Path(path); raw=read_regular(path); need(path.name==sha(raw)+'.json','RELEASE_HASH_MISMATCH')
    c=strict_json(raw); need(canonical(compile_draft(c['draft'],ctx))==raw,'RELEASE_CONTENT_MISMATCH');return c

def asset_key(r):return (r['kind'],r['templateId'],r.get('quality',''))

def merge(rows):
    totals=defaultdict(int)
    for r in rows: totals[asset_key(r)]+=r['quantity']
    out=[]
    for (k,t,q),n in sorted(totals.items()):
        if k=='stack':out.append({'kind':k,'templateId':t,'delta':n})
        else:out.extend({'kind':k,'templateId':t,'quality':q} for _ in range(n))
    return out

def preview(c,scenario,phase,seed):
    need(scenario in c['draft']['rules'] and phase in (*PHASES,'defeat','draw','forfeit'),'INVALID_PREVIEW')
    need(type(seed) is str and 0<len(seed)<=128,'INVALID_PREVIEW_SEED')
    if phase not in PHASES: return {'previewOnly':True,'assetLines':[],'heroXpPerParticipant':0}
    p=c['draft']['rules'][scenario][phase]; rows=list(p['fixed']); picks=[]
    for i,pool in enumerate(p['pools']):
        es=pool['entries']; total=sum(e['weight'] for e in es)
        # Only a reproducible review sample, not a live RNG or grant authorization.
        limit=(1<<256)-((1<<256)%total); counter=0
        while True:
            n=int(sha(canonical([sha(canonical(c)),scenario,phase,seed,i,counter])),16)
            if n<limit: n%=total;break
            counter+=1
        for j,e in enumerate(es):
            if n<e['weight']: rows.extend(e['rewards']);picks.append(j);break
            n-=e['weight']
    return {'previewOnly':True,'assetLines':merge(rows),'heroXpPerParticipant':p['heroXpPerParticipant'],'poolChoices':picks}

def budget(c):
    def totals(rows):
        d=defaultdict(int)
        for r in rows:d[asset_key(r)]+=r['quantity']
        return d
    out=[]
    for sid,r in c['draft']['rules'].items():
        for phase,p in r.items():
            expected=defaultdict(Fraction); maximum=defaultdict(int)
            for k,n in totals(p['fixed']).items():expected[k]+=n;maximum[k]+=n
            for pool in p['pools']:
                es=pool['entries']; w=sum(e['weight'] for e in es); ts=[totals(e['rewards']) for e in es]
                for k in set().union(*(set(t) for t in ts)):
                    expected[k]+=sum(Fraction(t.get(k,0)*e['weight'],w) for t,e in zip(ts,es));maximum[k]+=max(t.get(k,0) for t in ts)
            for k in sorted(maximum):out.append({'scenarioId':sid,'phase':phase,'kind':k[0],'templateId':k[1],'quality':k[2],'expected':str(expected[k]),'maximum':maximum[k]})
            out.append({'scenarioId':sid,'phase':phase,'kind':'heroXpPerParticipant','templateId':'heroXp','quality':'','expected':str(p['heroXpPerParticipant']),'maximum':p['heroXpPerParticipant']})
    return out

def main():
    ap=argparse.ArgumentParser();ap.add_argument('command',choices=['template','catalog','compile','verify','preview','budget']);ap.add_argument('--store');ap.add_argument('--region',choices=['cn','global']);ap.add_argument('--release');ap.add_argument('--draft',type=Path);ap.add_argument('--file',type=Path);ap.add_argument('--out',type=Path);ap.add_argument('--scenario');ap.add_argument('--phase');ap.add_argument('--seed');a=ap.parse_args()
    need(all((a.store,a.region,a.release)) or not any((a.store,a.region,a.release)),'STORE_REGION_RELEASE_REQUIRED_TOGETHER')
    ctx=context(Store(a.store,a.region) if a.store else None,a.release)
    if a.command in ('template','catalog'):
        obj=template(ctx) if a.command=='template' else catalog(ctx)
        if a.out:
            with a.out.open('x',encoding='utf8') as f:json.dump(obj,f,ensure_ascii=False,indent=2)
    elif a.command=='compile':obj={'file':str(write_release(compile_draft(strict_json(read_regular(a.draft)),ctx),a.out))}
    else:
        c=verify_file(a.file,ctx)
        obj=preview(c,a.scenario,a.phase,a.seed) if a.command=='preview' else budget(c) if a.command=='budget' else {'verified':True,'productionEnabled':False,'binding':c['draft']['binding']}
    print(json.dumps(obj,ensure_ascii=False,indent=2))
if __name__=='__main__':main()

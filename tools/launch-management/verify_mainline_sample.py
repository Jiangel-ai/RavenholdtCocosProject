#!/usr/bin/env python3
"""A04-02: read-only candidate evidence; no game data writes or release approval."""
import argparse, csv, hashlib, json, sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT))
from server.src.battle.runtime_v1 import Runtime, IllegalIntent
from audit_mainline import inspect
NODES=('0-1','0-2')
EXPECTED={'0-1':['round2'],'0-2':['s02-start','s02-start-exit','s02-pursuer-near','s02-escape-guide','s02-time-warning']}
FIXTURE='tests/fixtures/dev132-campaign-commands.json'
def load(p):return json.loads((ROOT/p).read_text(encoding='utf8'))
def sha(p):return hashlib.sha256((ROOT/p).read_bytes()).hexdigest()
def need(ok,msg):
    if not ok:raise ValueError(msg)
def trace(runtime,node,commands=None,fixture=None):
    scripted=commands is not None;commands=list(commands or []);steps=[]
    for i in range(65):
        q=runtime.replay('story.'+node,commands[:i],fixture=fixture)
        steps.append({'round':q['round'],'roundEnds':q['state']['battle']['roundEnds'],'pending':q['pendingStory'],'counts':q['state']['storyState']['counts'],'outcome':q['outcome'],'units':[{k:u.get(k) for k in ('unitId','hp','position','storyPresence')} for u in q['state']['battle']['units']]})
        if q['outcome']:
            need(i==len(commands),'commands after terminal state');break
        if scripted:need(i<len(commands),'script did not finish')
        else:
            need(q['pendingStory'] or q['controllable'],'no legal next command')
            commands.append({'type':'ackStory','presentationId':q['pendingStory']} if q['pendingStory'] else {'type':'endHero','unitId':q['controllable'][0]})
    else:raise ValueError('trace limit')
    acks=[c['presentationId'] for c in commands if c['type']=='ackStory']
    need(len(acks)==len(set(acks)) and all(v==1 for v in steps[-1]['counts'].values()),'repeated event')
    for i,c in enumerate(commands):
        if c['type']=='ackStory':need(steps[i]['pending']==c['presentationId'],'unexpected ack')
    return {'node':node,'synthetic':fixture is not None,'commands':commands,'steps':steps,'terminal':steps[-1],'acknowledged':acks}
def build_report():
    r=Runtime();r.verify_source();inv=inspect(ROOT);need(not inv['structuralErrors'],str(inv['structuralErrors']))
    need(r.content_sha==sha('assets/resources/v11packs/story-battles.json'),'locked pack drift')
    p=r.pack();traces={};cmd=load(FIXTURE)
    for n in NODES:
        src=load('tools/story-studio/scenarios/'+n+'.json');s=next(x for x in p['scenarios'] if x['id']=='story.'+n);rules=s['storyRules']
        for k in ('events','victory','defeat','maxRounds','escapeOnEnd','enemyAI'):need(src.get(k)==rules.get(k),n+' source drift '+k)
        need([e['id'] for e in rules['events']]==EXPECTED[n],n+' event contract drift')
        traces[n+'-win']=trace(r,n,cmd['story0'+n[-1]]['commands']);traces[n+'-loss']=trace(r,n)
    # Synthetic time-limit fixture only: raise the two heroes' HP in memory.
    heroes={u['templateId'] for u in s['units'] if u['teamId']=='blue'}
    for u in p['units']:
        if u['id'] in heroes:u['stats']['maxHp']=10000
    traces['0-2-timeout-fixture']=trace(r,'0-2',fixture=p)
    for k,o,n in [('0-1-win','victory',2),('0-2-win','victory',4),('0-1-loss','defeat',12),('0-2-loss','defeat',4),('0-2-timeout-fixture','defeat',11)]:
        t=traces[k]['terminal'];need((t['outcome'],t['round'])==(o,n),k+' outcome changed')
    def unit(k,id):return next(u for u in traces[k]['terminal']['units'] if u['unitId']==id)
    need(unit('0-1-loss','story.0-1.driver')['hp']==0,'driver alive')
    need(any(unit('0-2-loss','story.0-2.'+n)['hp']==0 and not unit('0-2-loss','story.0-2.'+n)['storyPresence'] for n in ('lorn','elia')),'no hero died')
    need(all(unit('0-2-win','story.0-2.'+n)['storyPresence']=='withdrawn' for n in ('lorn','elia')),'not both withdrawn')
    t=traces['0-2-timeout-fixture']['terminal'];need(t['roundEnds']==10 and all(unit('0-2-timeout-fixture','story.0-2.'+n)['hp']>0 for n in ('lorn','elia')),'timeout branch not isolated')
    rows=[]
    for node in NODES:
        for e in EXPECTED[node]:
            hits=[]
            for k,t in traces.items():
                if t['node']!=node:continue
                ix=next((i for i,s in enumerate(t['steps']) if e in s['counts']),None)
                if ix is not None:hits.append({'case':k,'round':t['steps'][ix]['round'],'step':ix,'synthetic':t['synthetic'],'acknowledged':e in t['acknowledged']})
            need(hits,'event not reached '+e)
            if e=='s02-time-warning':need(len(hits)==1 and hits[0]['round']==8 and hits[0]['synthetic'] and hits[0]['acknowledged'],'warning threshold drift')
            spec=next(x for x in inv['events'] if x['event']==e and x['section']==node)
            rows.append({**spec,'runtimeReachability':'real' if any(not h['synthetic'] for h in hits) else 'synthetic_only','observations':hits})
    q=r.replay('story.0-2',[]);need(q['pendingStory']=='s02-start' and not q['controllable'],'initial modal not gating')
    invalid=[[{'type':'endHero','unitId':'story.0-2.lorn'}],[{'type':'ackStory','presentationId':'s02-start-exit'}],[{'type':'ackStory','presentationId':'s02-start'}]*2]
    for c in invalid:
        try:r.replay('story.0-2',c)
        except IllegalIntent:pass
        else:raise ValueError('invalid modal command accepted')
    return {'schemaVersion':1,'productionApproved':False,'runtime':{'engineSha256':r.engine_sha,'contentSha256':r.content_sha},'sourceHashes':{**inv['sourceHashes'],FIXTURE:sha(FIXTURE)},'legacyBlockers':inv['base03'],'events':rows,'traces':traces,'invalidModalCommandsRejected':len(invalid),'futureNodes':[x for x in inv['sections'] if x['section'] in ('1-1','1-2','1-3')]}
def write_report(out,r):
    out=out.resolve();need(out!=ROOT and ROOT not in out.parents,'output must be external to project');out.mkdir(parents=True,exist_ok=False)
    (out/'sample-evidence.json').write_text(json.dumps(r,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    with (out/'event-coverage.csv').open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.writer(f);w.writerow(['节点','事件','触发器','表现ID','文本','覆盖级别','实际观察'])
        for e in r['events']:w.writerow([e['section'],e['event'],json.dumps(e['trigger'],ensure_ascii=False),e['presentation'],' / '.join(e['presentationText']),e['runtimeReachability'],json.dumps(e['observations'],ensure_ascii=False)])
    with (out/'scenario-coverage.csv').open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.writer(f);w.writerow(['测试','节点','是否合成','结果','轮次','已完成轮数','指令数','已确认事件'])
        for k,t in r['traces'].items():w.writerow([k,t['node'],t['synthetic'],t['terminal']['outcome'],t['terminal']['round'],t['terminal']['roundEnds'],len(t['commands']),';'.join(t['acknowledged'])])
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--out',type=Path);a=p.parse_args();r=build_report()
    if a.out:write_report(a.out,r)
    print(json.dumps({'events':[(e['event'],e['runtimeReachability']) for e in r['events']],'cases':{k:[v['terminal']['outcome'],v['terminal']['round']] for k,v in r['traces'].items()},'legacyBlockers':r['legacyBlockers'],'productionApproved':False},ensure_ascii=False,indent=2))
if __name__=='__main__':main()

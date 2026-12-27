"""A08-02-R1: isolated starter manifest generator and read-only production timing reference."""
from __future__ import annotations
import argparse, copy, json
from fractions import Fraction
from pathlib import Path
from . import longitudinal as long
from ..fortress.story_fortress_v1 import manifest, validate_manifest
from ..battle import economy_studio as studio

POLICIES=('zero','first','full','lean')
RES=('wood','stone','material','soul','gold')

def grants(content, policy):
    if policy not in POLICIES: raise ValueError('unknown starter policy')
    levels=next(b for b in content['buildings'] if b['id']=='HL01')['levels']
    costs=[x['cost'] for x in levels[1:5]]
    first={} if policy=='zero' else dict(costs[0]); second={}
    if policy=='full':
        second={r:sum(c.get(r,0) for c in costs[1:]) for r in RES}
    elif policy=='lean':
        # Hall2 produces material, Hall3 produces soul, Hall5 produces gold.
        # Keep scarce currencies for hall upgrades only until gold production opens.
        unlock={r:min(b.get('unlockRequires',{}).get('fortressLevel',0) for b in content['buildings'] if r in b.get('production',{})) for r in RES}
        second={r:sum(costs[target-2].get(r,0) for target in range(3,6) if target<=unlock[r]) for r in RES}
    return {'story.0-1':first,'story.0-2':{r:n for r,n in second.items() if n}}

def make_manifest(content, region, reward_sha, policy):
    obj=manifest(region,reward_sha);obj['firstClearResources']=grants(content,policy)
    return validate_manifest(obj,region,reward_sha)

def simulate(content,policy,sessions,second_day=1,divert_gold=False,days=30):
    if type(sessions) is not int or not 1<=sessions<=24 or type(days) is not int or not 1<=days<=365 or type(second_day) is not int or not 1<=second_day<=days: raise ValueError('invalid scenario')
    g=grants(content,policy);s=long.seed_snapshot(content,'zero');s['resources'].update(g['story.0-1']);total=dict(s['resources']);produced=dict.fromkeys(RES,0);spent=dict.fromkeys(RES,0)
    milestones={1:0};events=[];diverted=False;second=False
    def capture(t,result,kind):
        nonlocal s
        if not result['ok']:return False
        old=s['resources'];s=result['snapshot']
        for r in RES:
            d=result.get('settleDelta',{}).get(r,0);produced[r]+=d;spent[r]+=old[r]+d-s['resources'][r]
        events.append({'hour':(t-long.START)/3600000,'event':kind,'hall':s['fortress']['level'],'balance':dict(s['resources'])})
        return True
    # First clear at t=0. Start first hall upgrade immediately if eligible.
    capture(long.START,long.rules.upgrade_building(s,content,'HL01',long.START),'hall_start')
    for day in range(1,days+1):
        for visit in range(1,sessions+1):
            t=long.START+(day-1)*long.DAY+visit*long.DAY//sessions
            capture(t,long.rules.collect_all(s,content,t),'collect')
            hall=s['fortress']['level'];milestones.setdefault(hall,(t-long.START)/3600000)
            if not second and day>=second_day:
                second=True
                for r,n in g['story.0-2'].items():s['resources'][r]+=n;total[r]+=n
                events.append({'hour':(t-long.START)/3600000,'event':'story.0-2.first','hall':hall,'balance':dict(s['resources'])})
            # One actual optional material producer upgrade to show competing gold spend.
            if divert_gold and second and hall>=2 and not diverted:
                diverted=capture(t,long.rules.upgrade_building(s,content,'PR03',t),'optional_PR03')
            if hall<5:capture(t,long.rules.upgrade_building(s,content,'HL01',t),'hall_start')
            for r in RES:
                if total[r]+produced[r]-spent[r]!=s['resources'][r] or s['resources'][r]<0:raise AssertionError('resource conservation')
            if hall>=5:
                # Verify one more collection with autonomous gold production, not just unlocking the building.
                end=t+long.DAY//sessions;capture(end,long.rules.collect_all(s,content,end),'post_hall5_collect')
                break
        if s['fortress']['level']>=5:break
    next_cost=next(b for b in content['buildings'] if b['id']=='HL01')['levels'][s['fortress']['level']]['cost']
    return {'policy':policy,'sessions':sessions,'secondClearDay':second_day,'optionalSpend':divert_gold,'optionalSpendExecuted':diverted,'hall':s['fortress']['level'],'hall5Hour':milestones.get(5),'milestonesHours':milestones,'granted':total,'produced':produced,'spent':spent,'balance':s['resources'],'nextHallDeficit':{r:max(0,next_cost.get(r,0)-s['resources'][r]) for r in RES},'events':events}


def piecewise(snapshot,content,now,window='earliest'):
    """Reference only: integrate research completion, floor once, cap once. Never writes state.
    Earliest/latest cap-window choice is explicitly a sensitivity, not an authority change.
    Completed research without history is treated as active at the start; flag it.
    """
    start=snapshot['fortress']['lastSettledAt']
    if type(now) is not int or now<start or window not in ('earliest','latest'):raise ValueError('invalid time/window')
    elapsed=min(now-start,snapshot['capOfflineH']*3600000)
    left=start if window=='earliest' else now-elapsed;right=left+elapsed
    done=set(snapshot['tech']['done']); times={}
    for q in snapshot['buildQueue']:
        if q['taskType']!=1 or q['status'] not in (0,1):continue
        tid=q['techId'];t=q['completeAt']
        if tid in times or type(t) is not int or t<q['startedAt']:raise ValueError('invalid research history')
        times[tid]=t
    nodes={n['id']:n for n in content['tech']['nodes']}
    if (set(times)|done)-set(nodes):raise ValueError('unknown technology')
    rates={};defs={b['id']:b for b in content['buildings']}
    for b in snapshot['buildings']:
        for r,v in defs[b['buildingId']]['levels'][b['level']-1].get('produces',{}).items():rates[r]=rates.get(r,Fraction())+Fraction(str(v))
    raw=dict.fromkeys(rates,Fraction());edges=sorted({left,right}|{t for t in times.values() if left<t<right})
    for a,b in zip(edges,edges[1:]):
        active=(done-set(times))|{tid for tid,t in times.items() if t<=a};bp=dict.fromkeys(rates,0)
        for tid in active:
            for bonus in nodes[tid].get('productionBonus',[]):
                for r in bonus['resourceIds']:
                    if r in bp:bp[r]+=bonus['percentBp']
        for r,v in rates.items():raw[r]+=v*Fraction(b-a,3600000)*Fraction(10000+bp[r],10000)
    floored={r:int(v//1) for r,v in raw.items()};delta={r:min(v,snapshot['storageCap'].get(r,0)) for r,v in floored.items()}
    return {'window':window,'start':left,'end':right,'delta':delta,'capped':{r:floored[r]-delta[r] for r in delta},'missingHistoryAssumedActive':sorted(done-set(times))}


def timing_cases(content):
    s=long.seed_snapshot(content,'zero');s['fortress']['level']=5
    s['buildings']=[{'buildingId':b['id'],'level':5 if b['id']=='HL01' else 1} for b in content['buildings'] if b.get('unlockRequires',{}).get('fortressLevel',0)<=5]
    s['resources']=dict.fromkeys(RES,10000);q=long.rules.research_tech(s,content,'ef_01',long.START);assert q['ok'];s=q['snapshot'];cases=[]
    for label,elapsed,cap in [('before',15*60000,None),('exact',30*60000,None),('six_hours',6*3600000,None),('twelve_hours',12*3600000,None),('zero',0,None),('cap_once',6*3600000,100)]:
        f=copy.deepcopy(s)
        if cap is not None:f['storageCap']['wood']=cap
        now=long.START+elapsed;actual=long.rules.claim_production(f,content,now)['settleDelta']
        cases.append({'case':label,'current':actual,'earliest':piecewise(f,content,now),'latest':piecewise(f,content,now,'latest')})
    return cases

def run(content):
    cases=[simulate(content,p,s) for p in POLICIES for s in (1,2,4)]
    cases += [simulate(content,'lean',s,7) for s in (1,2,4)]+[simulate(content,'lean',s,1,True) for s in (1,2,4)]
    return {'schemaVersion':1,'productionEnabled':False,'mutationEnabled':False,'assumptions':'Hall-only until Lv5; first clear at t0; second on first visit of day 1 or 7; no other sources; optional actual PR03 upgrade stress; 30-day horizon; stop after Lv5 and one collection. No battle duration or win probability in this scenario.','grants':{p:grants(content,p) for p in POLICIES},'cases':cases,'timing':timing_cases(content)}

def main():
    a=argparse.ArgumentParser(description=__doc__);a.add_argument('--out',type=Path,required=True);a.add_argument('--region',choices=('cn','global'),default='cn');a.add_argument('--reward-file',type=Path,required=True);args=a.parse_args()
    content,*_=long.inputs();candidate=studio.verify_file(args.reward_file,studio.context());sha=studio.sha(studio.canonical(candidate))
    if candidate['draft']['binding']['kind']!='authority-default':raise ValueError('A07 joint mode requires default authority content')
    args.out.mkdir(parents=True,exist_ok=True)
    for p in POLICIES:
        raw=studio.canonical(make_manifest(content,args.region,sha,p));(args.out/(p+'-manifest.json')).write_bytes(raw);print(p,studio.sha(raw))
    report=run(content);(args.out/'review.json').write_text(long.json_text(report),encoding='utf-8')
    rows=[]
    for c in report['cases']:
        rows.append({k:v for k,v in c.items() if k not in ('events','milestonesHours','granted','produced','spent','balance','nextHallDeficit')}|{k:json.dumps(c[k],sort_keys=True) for k in ('milestonesHours','granted','produced','spent','balance','nextHallDeficit')})
    long.write_csv(args.out/'starter.csv',rows)
    long.write_csv(args.out/'timing.csv',[{'case':c['case'],'resource':r,'current':n,'earliest':c['earliest']['delta'].get(r,0),'latest':c['latest']['delta'].get(r,0),'currentMinusEarliest':n-c['earliest']['delta'].get(r,0)} for c in report['timing'] for r,n in c['current'].items()])
if __name__=='__main__':main()

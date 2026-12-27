"""A08-02 reproducible, offline, read-only scenario analysis. No grants or DB writes."""
from __future__ import annotations
import argparse
import csv
import copy
import json
from fractions import Fraction
from pathlib import Path
from types import SimpleNamespace
from .audit import ROOT, F, digest, json_text, integer
from .policy import load_verified, load_policy, hero_xp_projection
from server.src.online.fortress_repo import rules
from server.src.fortress.economy_bridge import level_one_fixture
from server.src.battle import economy_studio as studio

DAY = 86400000
START = 1700000000000
DAYS = (1, 7, 14, 30, 90, 180)
PROFILES = {'light': (1, 2), 'regular': (2, 4), 'active': (4, 8)}
SEEDS = ('zero', 'hall2', 'hall5')
EXAMPLE = 'server/src/battle/architecture/economy-studio/example-draft.json'
SOURCE_PATHS = (F, EXAMPLE, 'server/src/economy/data/inventory.json', 'server/src/economy/data/preview-policy.json',
    'server/src/fortress/authority.py', 'server/src/fortress/default_snapshot.py', 'server/src/fortress/economy_bridge.py',
    'server/src/online/fortress_repo.py', 'server/generate_golden.py', 'server/src/battle/economy_studio.py',
    'server/src/battle/story_settlement_v1.py', 'server/src/economy/policy.py', 'server/src/fortress/content_validator.py')


def inputs():
    report, policy = load_verified(), load_policy()
    content = rules.load_and_validate(ROOT/F)
    ctx = studio.context()
    example = studio.compile_draft(json.loads((ROOT/EXAMPLE).read_text(encoding='utf-8')), ctx)
    return content, report, policy, example


def seed_snapshot(content, seed, extra_slots=0):
    if seed not in SEEDS or extra_slots not in (0, 1): raise ValueError('unknown scenario')
    snap = level_one_fixture(SimpleNamespace(content=content, service=SimpleNamespace(now=lambda: START)))
    hall = next(b for b in content['buildings'] if b['id']=='HL01')
    # Full hall cost through Lv5, deliberately not a minimum viable grant.
    for lv in hall['levels'][1: {'zero':1, 'hall2':2, 'hall5':5}[seed]]:
        for rid, amount in lv['cost'].items(): snap['resources'][rid] += amount
    snap['queueSlots']['paidExt'] = extra_slots
    snap['queueSlots']['total'] += extra_slots
    return snap


def fortress_model(content, seed, sessions, days=DAYS, extra_slots=0):
    integer(sessions,1,24)
    if not days or tuple(sorted(set(days))) != tuple(days): raise ValueError('invalid checkpoints')
    for d in days: integer(d,1,365)
    snap = seed_snapshot(content, seed, extra_slots)
    ids = sorted(snap['resources']); initial = dict(snap['resources'])
    prod, spent, offline, capped = (dict.fromkeys(ids,0) for _ in range(4))
    builds = {b['id']:b for b in content['buildings']}
    milestones = {1:0}; rows = []; started = 0; research = 0; attempts = 0
    # Hall first, then producers, then library. Research only production-bonus nodes;
    # prerequisite nodes without production bonus are not automatically purchased.
    priority = ['HL01'] + [b['id'] for b in content['buildings'] if b.get('production')] + ['RE01']
    tech_ids = [n['id'] for n in content['tech']['nodes'] if n.get('productionBonus')]
    for day in range(1,days[-1]+1):
        for visit in range(1,sessions+1):
            now = START+(day-1)*DAY+visit*DAY//sessions
            # Match authority ordering: research completion is advanced before production;
            # buildings use their old level until collected. Fixed cap fields match A07 fixture.
            advanced = rules.advance_queue(snap,now)
            elapsed = now-snap['fortress']['lastSettledAt']; cap_ms = snap['capOfflineH']*3600000
            uncapped = dict(advanced,storageCap=dict.fromkeys(ids,10**15))
            gross = rules.settle_production(uncapped,content,now,elapsed)['delta']
            time_limited = rules.settle_production(uncapped,content,now,cap_ms)['delta']
            result = rules.collect_all(snap,content,now); snap = result['snapshot']
            for rid in ids:
                got = result['settleDelta'].get(rid,0)
                prod[rid] += got; offline[rid] += gross.get(rid,0)-time_limited.get(rid,0)
                capped[rid] += result['settleCapped'].get(rid,0)
                if got+result['settleCapped'].get(rid,0)!=time_limited.get(rid,0): raise AssertionError('production accounting')
            milestones.setdefault(snap['fortress']['level'], (now-START)/DAY)
            for bid in priority:
                # Only attempt existing building; queue and prerequisite checks remain authoritative.
                if not any(b['buildingId']==bid for b in snap['buildings']): continue
                r = rules.upgrade_building(snap,content,bid,now); attempts += 1
                if r['ok']:
                    for rid in ids: spent[rid] += snap['resources'][rid]-r['snapshot']['resources'][rid]
                    snap = r['snapshot']; started += 1
            for tid in tech_ids:
                if tid in snap['tech']['done']: continue
                r = rules.research_tech(snap,content,tid,now)
                if r['ok']:
                    for rid in ids: spent[rid] += snap['resources'][rid]-r['snapshot']['resources'][rid]
                    snap = r['snapshot']; research += 1
            for rid in ids:
                if snap['resources'][rid] != initial[rid]+prod[rid]-spent[rid] or snap['resources'][rid]<0:
                    raise AssertionError('resource conservation')
        if day in days:
            hall = snap['fortress']['level']; blevels = {b['buildingId']:b['level'] for b in snap['buildings']}
            next_cost = builds['HL01']['levels'][hall].get('cost',{}) if hall<builds['HL01']['maxLevel'] else {}
            rows.append({'day':day,'hall':hall,'buildings':blevels,'techDone':len(snap['tech']['done']),
                'buildsStarted':started,'researchStarted':research,'pendingBuilds':len(rules._occupied_items(snap)),
                'pendingResearch':len(rules._research_items(snap)), 'upgradeAttempts':attempts,
                'resources':{rid:{'initial':initial[rid],'produced':prod[rid],'spent':spent[rid],
                    'balance':snap['resources'][rid],'offlineLoss':offline[rid],'perClaimCapLoss':capped[rid],
                    'cap':snap['storageCap'][rid],'nextHallDeficit':max(0,next_cost.get(rid,0)-snap['resources'][rid])} for rid in ids}})
    return {'seed':seed,'sessionsPerDay':sessions,'extraQueueSlots':extra_slots,'hallMilestonesDay':milestones,'rows':rows}


def account_projection(xp):
    integer(xp); level=1
    while xp>=100*level: xp-=100*level;level+=1
    return level,xp


def story_model(report,policy,example,attempts_per_day,days=DAYS):
    integer(attempts_per_day,1,100)
    # Sequence 3 victories then 1 defeat. Clear 0-1 and 0-2 once, then replay 0-2.
    # No unimplemented chapter, no energy debit for mainline, no hero grants.
    ordered = ['story.0-1','story.0-2']; wins=0; defeats=0; xp=0; hero_xp=0; cleared=set(); rows=[]
    expected={}; maximum={}; first_rewards=studio.budget(example)
    for day in range(1,days[-1]+1):
        for i in range(attempts_per_day):
            if ((day-1)*attempts_per_day+i)%4==3: defeats+=1;continue
            sid=ordered[min(len(cleared),1)]; first=sid not in cleared; phase='first' if first else 'repeat'
            rule=policy['rules'][sid];xp+=rule['victoryBaseXp']+(rule['firstClearBonusXp'] if first else 0)
            wins+=1;cleared.add(sid)
            hero_xp+=example['draft']['rules'][sid][phase]['heroXpPerParticipant']
            for r in first_rewards:
                if r['scenarioId']==sid and r['phase']==phase and r['kind']!='heroXpPerParticipant':
                    k=r['templateId']+(':'+r['quality'] if r['quality'] else '')
                    expected[k]=expected.get(k,Fraction(0))+Fraction(r['expected']);maximum[k]=maximum.get(k,0)+r['maximum']
        if day in days:
            lv,rem=account_projection(xp)
            curve=report['hero']['requiredPerLevel']; dev_xp=wins*report['hero']['devXpByOutcome']['victory']
            rows.append({'day':day,'attempts':day*attempts_per_day,'wins':wins,'defeats':defeats,'clears':len(cleared),
                'accountXp':xp,'accountLevel':lv,'accountRemainder':rem,
                'defaultHeroXp':0,'exampleHeroXpEachOwnedParticipant':hero_xp,
                'exampleHero':hero_xp_projection(1,0,hero_xp,curve),
                'devXpSensitivityOnly':dev_xp,'devHeroSensitivityOnly':hero_xp_projection(1,0,dev_xp,curve),
                'exampleAssetExpected':{k:str(v) for k,v in sorted(expected.items())},'exampleAssetMax':dict(sorted(maximum.items())),
                'exampleHeroIfAllFixedEssenceUsedOnOne':hero_xp_projection(1,0,hero_xp+int(expected.get(report['hero']['essence']['id'],0))*report['hero']['essence']['xp'],curve) if expected.get(report['hero']['essence']['id'],0)==maximum.get(report['hero']['essence']['id'],0) else None,
                'exampleFirstEnhancementMaterialsAvailable':all(expected.get(k,0)>=v and expected.get(k,0)==maximum.get(k,0) for k,v in example['draft']['enhancementCosts'][0]['materials'].items()) if example['draft']['enhancementCosts'] else None})
    return rows


def stamina_budget(content,sessions):
    # Independent expedition capacity, not connected to story/fortress model.
    s=content['stamina'];cap=s['capBase'];cost=s['cost']['perBattle'];regen=s['regenSecPerPoint']
    return [{'cards':n,'cap':cap+n*s['capBonusPerCard'], 'steadyDailyPointsUpper':min(86400//regen,sessions*(cap+n*s['capBonusPerCard'])),
        'steadyDailyBattlesUpper':min(86400//regen,sessions*(cap+n*s['capBonusPerCard']))//cost,
        'note':'upper bound only; excludes initial full balance, precise per-session rounding, relics and unpriced replenishment'} for n in (0,1,2)]


def tech_timing_probe(content):
    # Isolated fixture with eligible Lv5 buildings and sufficient stock. No live grant.
    snap=seed_snapshot(content,'zero')
    snap['fortress']['level']=5
    snap['buildings']=[{'buildingId':b['id'],'level':5 if b['id']=='HL01' else 1} for b in content['buildings'] if b.get('unlockRequires',{}).get('fortressLevel',0)<=5]
    snap['resources']=dict.fromkeys(snap['resources'],10000)
    result=rules.research_tech(snap,content,'ef_01',START)
    if not result['ok']: raise AssertionError('timing fixture rejected')
    started=result['snapshot']; end=START+6*3600000; complete=result['queueItem']['completeAt']
    actual=rules.claim_production(started,content,end)['settleDelta']
    before=rules.claim_production(started,content,complete-1)
    after=rules.claim_production(before['snapshot'],content,end)['settleDelta']
    split={rid:before['settleDelta'].get(rid,0)+after.get(rid,0) for rid in actual}
    # Reference only: compute two exact time segments, with the old bonus until completion.
    old=rules.settle_production(started,content,complete,6*3600000)['delta']
    advanced=copy.deepcopy(rules.advance_queue(started,complete));advanced['fortress']['lastSettledAt']=complete
    new=rules.settle_production(advanced,content,end,6*3600000)['delta']
    reference={rid:old.get(rid,0)+new.get(rid,0) for rid in actual}
    return {'techId':'ef_01','completionSeconds':(complete-START)//1000,'oneClaimDelta':actual,
        'twoClaimsDelta':split,'difference':{rid:actual[rid]-split[rid] for rid in actual},
        'piecewiseReferenceDelta':reference,'differenceFromReference':{rid:actual[rid]-reference[rid] for rid in actual},
        'note':'two claims include per-claim floor and 1ms boundary; piecewise reference uses exact completion boundary and original formula, not an approved rule change'}


def risk_review(content,report,example):
    snap=seed_snapshot(content,'zero'); hall=next(b for b in content['buildings'] if b['id']=='HL01')
    first=rules.claim_production(snap,content,START+6*3600000)
    repeat=rules.claim_production(first['snapshot'],content,START+6*3600000)
    cumulative=first['snapshot']
    for n in range(2,25): cumulative=rules.claim_production(cumulative,content,START+n*6*3600000)['snapshot']
    funded=seed_snapshot(content,'hall2');up=rules.upgrade_building(funded,content,'HL01',START)
    refund=rules.cancel_upgrade(up['snapshot'],content,up['queueItem']['queueId'],START)
    partial=rules.cancel_upgrade(up['snapshot'],content,up['queueItem']['queueId'],START+(content['cancel']['fullWindowSec']+1)*1000)
    return {'firstHallCost':hall['levels'][1]['cost'], 'zeroStartNonProducedCosts':{r:n for r,n in hall['levels'][1]['cost'].items() if first['settleDelta'].get(r,0)==0},
        'hallOnlyCostExceedancesNotHardBlocks':len(report['risks']['hallOnlyCapExceedances']),
        'sameTimestampRepeatDelta':repeat['settleDelta'],'sixDayBalance':cumulative['resources'],'singleClaimCaps':snap['storageCap'],
        'fullRefundNoProfit':refund['snapshot']['resources']==funded['resources'],
        'partialRefundNoProfit':all(partial['snapshot']['resources'][r]<=funded['resources'][r] for r in funded['resources']),
        'techTimingProbe':tech_timing_probe(content), 'exampleEnhancementCosts':example['draft']['enhancementCosts'], 'unpricedChannels':report['risks']['unpricedChannels'],
        'open':['Full cross-mode economy not implemented; no proof of absence of arbitrage.', 'Fixed snapshot capOfflineH/storageCap are not recomputed by current A07 authority.', 'Tech completed between visits is advanced before production; current model follows authority, not piecewise theoretical accrual.', 'No approved starter grant, hero acquisition, repeat hero XP, equipment enhancement cost, monetization, expedition rewards or fortress-story shared database.']}


def run(days=DAYS):
    c,r,p,e=inputs()
    results=[]
    for profile,(sessions,battles) in PROFILES.items():
        for seed in SEEDS:
            results.append(dict(profile=profile,**fortress_model(c,seed,sessions,days)))
    results.append(dict(profile='regular_slot_sensitivity',**fortress_model(c,'hall5',2,days,1)))
    return {'schemaVersion':1,'status':'unapproved_read_only_scenario','productionEnabled':False,'mutationEnabled':False,
        'auditId':r['auditId'],'policyId':p['policyId'],'sources':{n:digest((ROOT/n).read_bytes()) for n in SOURCE_PATHS},
        'assumptions':{'days':list(days),'profiles':PROFILES,'fortress':'A07 level-one fixture, fixed snapshot caps, evenly spaced visits, hall/producer/library priority then production tech; no cancel, no purchases, no external inflows after initial seed','hall5':'sum of full hall upgrades through level 5, not optimized or approved','story':'3 wins then 1 defeat, first two wins clear existing nodes then repeat 0-2; A08 candidate policy; A05 example separate, dev XP sensitivity separate','paid':'one extra queue slot or hypothetical existing card capacity, no prices, revenue, or purchase actions','separateDatabases':True},
        'fortress':results,'story':{k:story_model(r,p,e,b,days) for k,(_,b) in PROFILES.items()},
        'stamina':{k:stamina_budget(c,s) for k,(s,_) in PROFILES.items()},'risks':risk_review(c,r,e)}


def write_csv(path,rows):
    with path.open('w',encoding='utf-8-sig',newline='') as f:
        writer=csv.DictWriter(f,fieldnames=list(rows[0]));writer.writeheader();writer.writerows(rows)


def export(report,out):
    out.mkdir(parents=True,exist_ok=True)
    (out/'longitudinal.json').write_text(json_text(report),encoding='utf-8')
    rows=[]; resources=[]; story=[]
    for m in report['fortress']:
        key={k:m[k] for k in ('profile','seed','sessionsPerDay','extraQueueSlots')}
        for r in m['rows']:
            rows.append(key|{k:v for k,v in r.items() if k not in ('resources','buildings')}|{'buildingCount':len(r['buildings']), 'buildingLevels':json.dumps(r['buildings'],sort_keys=True)})
            resources.extend(key|{'day':r['day'],'resource':rid}|v for rid,v in r['resources'].items())
    for profile, rr in report['story'].items():
        for r in rr: story.append({'profile':profile}|{k:json.dumps(v,sort_keys=True) if isinstance(v,dict) else v for k,v in r.items()})
    write_csv(out/'fortress.csv',rows);write_csv(out/'resources.csv',resources);write_csv(out/'story.csv',story)
    write_csv(out/'stamina.csv',[{'profile':k}|v for k,rs in report['stamina'].items() for v in rs])


def main():
    a=argparse.ArgumentParser(description=__doc__);a.add_argument('--out',type=Path,required=True);a.add_argument('--verify',type=Path);args=a.parse_args()
    report=run()
    if args.verify and json.loads(json_text(report))!=json.loads(args.verify.read_text(encoding='utf-8')): raise ValueError('LONGITUDINAL_DRIFT')
    export(report,args.out)
if __name__=='__main__': main()

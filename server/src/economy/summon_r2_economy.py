"""Read-only scenario model. No currency grants or real expedition implementation."""
import argparse,csv,json,random,statistics
from pathlib import Path
from ..assets.summon_rules.catalog import Member,LaunchCatalog,Period
from ..assets.summon_rules.summon import Pity,plan_draw,draft_newbie,confirm_newbie
from ..assets.gacha_r2 import TEST_TICKET_ID,SHARDS,UNIVERSAL
from ..online import managed_release as m
from ..battle import economy_studio as studio

DAYS=(1,7,30,90,180,365)

def source_report():
    candidate=studio.verify_file(m.ROOT/m.CANDIDATES['reward'][0],studio.context());rules=candidate['draft']['rules'];items={TEST_TICKET_ID,UNIVERSAL,*SHARDS.values()};found=[]
    for sid,phases in rules.items():
        for phase,r in phases.items():
            lines=r['fixed']+[x for pool in r['pools'] for entry in pool['entries'] for x in entry['rewards']]
            for line in lines:
                if line.get('templateId') in items:found.append({'scenario':sid,'phase':phase,'reward':line})
    return {'rewardSha256':m.REWARD,'verifiedRules':list(rules),'summonOrShardLines':found,'liveTicketIncomeApproved':False,'expeditionImplemented':False,'starCostsApprovedForAllHeroes':False,'sourceNote':'Current compiled sample, not all future mainline/expedition rewards. Test newbie eligible after 0-2.'}

def run(trials=100):
    members=tuple(Member(f'fixture_{r}_{i:02}',r,r=='SR' and i>=8) for r,n in [('R',5),('S',10),('SR',12)] for i in range(n));LaunchCatalog(members);ids=tuple(h.id for h in members if not h.story_gift);by={h.id:h.rarity for h in members};standard=Period('simulation.standard','standard',0,366,ids);newbie=Period('simulation.newbie','newbie',0,366,ids);standard.validate(members);newbie.validate(members);pool=standard.pool(members);np=newbie.pool(members);rows=[]
    # Day 1 models AFTER test eligibility; no gifts or actual expedition execution.
    for daily,exp in ((0,0),(1,0),(2,1),(3,2)):
      samples={d:[] for d in DAYS}
      for i in range(trials):
        rng=random.Random(270000+i).randrange;d=draft_newbie(np,rng=rng);draws,new,delta=confirm_newbie(np,d,d.draft_id,set());owned=set(new);frags=dict(delta);target=next(x.hero_id for x in draws if x.rarity=='SR');pity=Pity(pool.id);tickets=spent=0
        for day in range(1,366):
          tickets+=daily;frags[target]=frags.get(target,0)+exp
          while tickets>=10:
            p=plan_draw(pool,pity,owned,10,rng=rng);tickets-=10;spent+=10;pity=p.next_pity;owned.update(p.newly_owned)
            for h,q in p.fragment_delta:frags[h]=frags.get(h,0)+q
          if day in samples:samples[day].append((spent,tickets,len(owned),sum(by[h]=='SR' for h in owned),sum(v for h,v in frags.items() if by[h]=='R'),sum(v for h,v in frags.items() if by[h]=='S'),sum(v for h,v in frags.items() if by[h]=='SR'),frags.get(target,0)))
      for day in DAYS:
        s=samples[day];rows.append([day,daily,exp,trials,*[round(statistics.mean(a[j] for a in s),3) for j in range(8)],round(100*sum(a[3]==8 for a in s)/trials,2)])
    return rows

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--out',required=True,type=Path);args=p.parse_args();args.out.mkdir(parents=True,exist_ok=False);source=source_report();rows=run();(args.out/'source-audit.json').write_text(json.dumps(source,indent=2)+'\n')
    with (args.out/'economy.csv').open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.writer(f);w.writerow(['days_after_newbie','hypothetical_daily_tickets','hypothetical_daily_owned_SR_expedition_shards','trials','mean_tickets_spent','mean_ticket_remaining','mean_unique_drawable','mean_unique_SR','mean_R_shards','mean_S_shards','mean_SR_shards','mean_target_SR_shards','all_8_SR_pct']);w.writerows(rows)
    print('R2_ECONOMY',len(rows),'rows; verified reward source; no live income or star-spend assumptions')
if __name__=='__main__':main()

"""Deterministic isolated arithmetic scenarios, not a complete progression forecast."""
import argparse
from pathlib import Path
from .audit import ROOT, json_text, integer
from .policy import load_verified, hero_xp_projection

DAYS=(1,7,14,30,90)

def simulate(report, battles_per_day=3, collections_per_day=2, collection_window_hours=6):
    integer(battles_per_day,0,1000);integer(collections_per_day,0,24);integer(collection_window_hours,0,24)
    # Hypothetical fixed level-1 producers for five resources; unlocks/tech/building costs
    # are excluded. A day has at most 24 credited hours; every collection is evenly spaced.
    rates={}
    for r in report['flows']:
        if r['domain']=='fortress' and r['direction']=='source' and r['event'].endswith(':Lv1'):
            rates[r['resourceId']]=rates.get(r['resourceId'],0)+r['amount']
    caps={r['id']:r['capBase'] for r in report['fortress']['resources']}
    credited=min(24, collections_per_day*collection_window_hours)
    xp=report['hero']['devXpByOutcome']['victory']; curve=report['hero']['requiredPerLevel']; results=[]
    for day in DAYS:
        p=hero_xp_projection(1,0,battles_per_day*day*xp,curve)
        resources={rid:{'gross':int(rate*credited*day),'stored':min(caps[rid],int(rate*credited*day)),'overflow':max(0,int(rate*credited*day)-caps[rid])} for rid,rate in rates.items()}
        results.append({'day':day,'hero':p,'heroXpGross':battles_per_day*day*xp,'resources':resources})
    return {'status':'illustrative_development_only','assumptions':{'battlesPerDay':battles_per_day,'allBattlesVictorious':True,'heroXpPerBattleFromDevConfig':xp,'collectionsPerDay':collections_per_day,'collectionWindowHours':collection_window_hours,'creditedHoursPerDay':credited,'allFiveProducersHypotheticallyAvailableAtLv1':True,'baseStorageCapsOnly':True,'noSpendingOrUpgrades':True,'noPaidEntitlements':True,'notActualFortressSettlement':True},'rows':results}

def main():
    a=argparse.ArgumentParser(description=__doc__);a.add_argument('--battles-per-day',type=int,default=3);a.add_argument('--collections-per-day',type=int,default=2);a.add_argument('--collection-window-hours',type=int,default=6);a.add_argument('--out',type=Path);args=a.parse_args()
    result=simulate(load_verified(),args.battles_per_day,args.collections_per_day,args.collection_window_hours)
    if args.out: args.out.write_text(json_text(result),encoding='utf-8')
    else: print(json_text(result))
if __name__=='__main__': main()

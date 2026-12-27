"""Generate the M2-2 *development-only* sixteen-skill combat fixture.
Source statuses are preserved in a sidecar; unapproved figures are NOT release content.
Run after generate_ravenholdt_m1_devpack.py from project root.
"""
import copy, json
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
BASE=ROOT/'assets/resources/ravenholdt/m1-development-battle.json'
GROWTH=ROOT/'assets/resources/ravenholdt/four-sr-source-v1.3.json'
OUT=ROOT/'assets/resources/ravenholdt/m22-development-battle.json'
META=ROOT/'assets/resources/ravenholdt/m22-skill-approval-status.json'

def effect(id, cat, duration, *, can_dispel=True, tags=None, mods=None, reactions=None, weapon_penalty=None):
    r={'kind':'unit_effect','id':id,'category':cat,'tags':tags or [cat],
       'dispel':{'dispellable':can_dispel,'tags':[cat] if can_dispel else []},
       'cleansePriority':10,'stacking':{'mode':'unique_refresh','scope':'global','maxStacks':1,'refresh':'reset'},
       'duration':{'clock':'round_end','value':duration,'startPolicy':'next_eligible'},
       'modifiers':mods or [],'triggers':[], 'grantReactionIds':reactions or []}
    if weapon_penalty is not None:r['weaponAttackPenalty']=weapon_penalty
    return r

def damage(kind, element, ratio, step_id, target='selected'):
    return {'id':step_id,'kind':'damage','timing':'on_release','target':target,
      'damage':{'channel':'physical' if kind=='physical' else element,'attackKind':kind,
       'attackElement':element,'scaling':{'flat':0,'stat':'atk','coefficientBp':int(ratio*10000)},
       'defense':{'stat':'def' if kind=='physical' else 'mdef','coefficientBp':10000},
       'flags':{'canCrit':False,'applyElementRelation':True,'ignoreDefense':False,
                'ignoreResistance':True,'ignoreShield':False}}}

def skill(id, maxrange=3, cd=0, kind='physical', element='fire',ratio=1,
          target='enemy', steps=None, area=None, passive=None, cost=None):
    ispassive=passive is not None
    o={'kind':'skill','id':id,'tags':['passive'] if ispassive else ['skill.spell' if kind=='magic' else 'martial'],
       'requiredCapabilities':[] if ispassive else ['skill.spell' if kind=='magic' else 'attack.weapon'],
       'targeting':{'mode':'self' if target=='self' or ispassive else ('tile' if area else 'unit'),
         'team':'self' if target=='self' or ispassive else target,
         'minRange':0 if ispassive or target=='self' else 0 if target=='friendly' else 1,
         'maxRange':0 if ispassive or target=='self' else maxrange,
         'lock':'resolve_area' if area else 'lock_unit'},
       'timeline':{'mode':'instant'},'interrupt':{'allowed':True,'allowedPhases':['resolving']},
       'initialCosts':cost or [],'upkeepCosts':[], 'cooldownRounds':cd,'cooldownStart':'on_commit',
       'steps': [] if ispassive else (steps if steps is not None else [damage(kind,element,ratio,id+'.hit')])}
    if area:o['area']=area
    if ispassive:o['passive']=passive
    return o

def reaction(id, range_, kind, element, *, usage=1, guard=False):
    steps=[{'id':id+'.redirect','timing':'on_release','target':'self','kind':'attack.redirect'}] if guard else [damage(kind,element,1,id+'.hit')]
    return {'kind':'reaction','id':id,'tags':['guard'] if guard else ['counterattack'],
       'trigger':{'window':'before_step' if guard else 'after_step',
         'eventType':'skill.step.targeted' if guard else 'hp.lost',
         'ownerRelation':'ally' if guard else 'self',
         'conditions':[], 'range':{'min':1,'max':range_, **({} if guard else {'reference':'source'})}},
       'priority':100 if guard else 10,
       'requiredCapabilities':['reaction.guard'] if guard else ['reaction.counterattack'],
       'usage':{'maxPerRound':usage,'maxPerRootAction':usage,'maxPerTriggerEvent':1,
          'cooldownRounds':0,'allowReactionChain':False},
       'costs':[],'steps':steps}

def main():
 p=json.loads(BASE.read_text());src=json.loads(GROWTH.read_text());status={}
 p['contentVersion']='rh-m22-sixteen-skill-dev-20261123'
 p['skills']=[s for s in p['skills'] if not (s['id'].startswith('rh.') and not s['id'].startswith('rh.basic.'))]
 # RH DOT is a casterless debuff; multiple casters contribute global stacks.
 for row in p['effects']:
  if row['category']=='debuff' and 'dot' in row.get('tags',[]):
   row['stacking']['scope']='global'
 p['effects'] += [
  effect('rh.effect.lorn.guard','buff',2,can_dispel=False,tags=['guard','undispellable'],reactions=['rh.react.lorn.guard2']),
  effect('rh.effect.move_reduced','debuff',1,mods=[{'propertyId':'stat.moveRange','operation':'add_flat','value':-1}]),
  effect('rh.effect.veil.rusted','debuff',2,weapon_penalty=5),
  effect('rh.effect.elia.prayer_atk','buff',2,mods=[{'propertyId':'stat.atk','operation':'add_flat','value':5}]),
 ]
 p['reactions'] += [reaction('rh.react.lorn.guard2',2,'physical','blood',usage=2,guard=True),
                    reaction('rh.react.lorn.guard3',2,'physical','blood',usage=3,guard=True)]
 heroes={h['id']:h for h in src['heroes']}
 catalog={}
 for hid, h in heroes.items():
  if hid=='lorn':
   skills=[skill('rh.lorn.guard',0,2,'physical','blood',target='self',steps=[{'id':'guard.effect','kind':'effect.apply','timing':'on_release','target':'self','effectId':'rh.effect.lorn.guard'}]),
    skill('rh.lorn.bash',1,1,'physical','blood',1.3),
    skill('rh.lorn.road_sunder',1,1,'physical','blood',1.5,steps=[damage('physical','blood',1.5,'sunder.hit'),
      {'id':'sunder.slow','kind':'effect.apply','timing':'on_release','target':'selected','effectId':'rh.effect.move_reduced'}]),
    skill('rh.lorn.guard_oath',passive={'upgradeReaction':{'fromReactionId':'rh.react.lorn.guard2','toReactionId':'rh.react.lorn.guard3'}})]
   equipped=['rh.lorn.guard','rh.lorn.bash'];element='blood';kind='physical';counter_range=1
  elif hid=='kai':
   skills=[skill('rh.kai.shot',3,1,'physical','fire',1.3),
    skill('rh.kai.barrage',3,3,'physical','fire',steps=[damage('physical','fire',0.6,f'barrage.hit.{n}') for n in range(1,4)]),
    skill('rh.kai.block_arrow',3,1,'physical','fire',1.5,steps=[damage('physical','fire',1.5,'arrow.hit'),
      {'id':'arrow.slow','kind':'effect.apply','timing':'on_release','target':'selected','effectId':'rh.effect.move_reduced'}]),
    skill('rh.kai.raven_pierce',3,3,'physical','fire',1.8,cost=[{'resourceId':'strength','amount':3}])]
   equipped=['rh.kai.barrage','rh.kai.raven_pierce'];element='fire';kind='physical';counter_range=3
  elif hid=='veil':
   skills=[skill('rh.veil.energy_blast',3,1,'magic','fire',1.3),
    skill('rh.veil.rust_weapon',passive={'onHitApplyEffectId':'rh.effect.veil.rusted'}),
    skill('rh.veil.ember_fan',3,2,'magic','fire',0.7,target='enemy',area={'shape':'diamond','radius':1},
      steps=[damage('magic','fire',0.7,'ember.aoe','area')]),
    skill('rh.veil.ash_melt',3,3,'magic','fire',1.7)]
   equipped=['rh.veil.energy_blast','rh.veil.ember_fan'];element='fire';kind='magic';counter_range=3
  else:
   skills=[skill('rh.elia.heal',3,0,'magic','holy',target='friendly',steps=[{'id':'heal.single','kind':'heal','timing':'on_release','target':'selected','flat':0,'stat':'atk','coefficientBp':10000}]),
    skill('rh.elia.dispel',passive={'onHealCleanse':{'maxCount':2,'tagsAny':[]}}),
    skill('rh.elia.travel_prayer',3,2,'magic','holy',target='friendly',area={'shape':'diamond','radius':1},
       steps=[{'id':'prayer.heal','kind':'heal','timing':'on_release','target':'area','flat':0,'stat':'atk','coefficientBp':4000},
        {'id':'prayer.buff','kind':'effect.apply','timing':'on_release','target':'area','effectId':'rh.effect.elia.prayer_atk'}]),
    skill('rh.elia.candle_reflection',3,1,'magic','holy',1.3)]
   equipped=['rh.elia.heal','rh.elia.travel_prayer'];element='holy';kind='magic';counter_range=3
  u=next(u for u in p['units'] if u['id']=='rh.'+hid)
  u['skillIds']=[u['basicAttackSkillId']]+[s['id'] for s in skills]
  u['skillSlotCapacity']=2;u['equippedSkillIds']=equipped;u['weaponAttackBonus']=0
  u['reactionIds']=['rh.react.counter.'+hid]
  if hid=='kai':u['strength']={'resourceId':'strength','capacity':3,'enabledBySkillId':'rh.kai.raven_pierce'}
  p['reactions'].append(reaction('rh.react.counter.'+hid,counter_range,kind,element))
  p['skills']+=skills
  catalog[hid]=[]
  for s,original in zip(skills,h['skills']):
   catalog[hid].append({'skillId':s['id'],'sourceName':original['name'], 'sourceStatus':original['status'],
                         'developmentOnly':True, 'engineReady':True})
 # Alternate editor scenarios can choose 3 slots without rewriting skill definitions.
 p['scenarios'][0]['deployment']['skillSlots']=2
 # Example moves do not force unapproved gear technology into the live numeric sample.
 OUT.write_text(json.dumps(p,ensure_ascii=False,indent=2)+'\n')
 META.write_text(json.dumps({'source':'四名剧情SR 结构化配置 V1.3','approval':'development_only',
    'important':'Kai remains ranged ranger by user override; ember_fan 0.7 is unapproved proposal',
    'skills':catalog},ensure_ascii=False,indent=2)+'\n')
 print('Generated', OUT, 'skills',sum(len(x) for x in catalog.values()))
if __name__=='__main__':main()

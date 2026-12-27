"""Build a NON-RELEASE Ravenholdt M1 battle content sample from the separately
versioned V1.3 hero growth table. No proposed armor/technology is applied.
Run from project root: python tools/generate_ravenholdt_m1_devpack.py
"""
import copy
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT / 'assets/resources/v11packs/playtest-tactical.json'
GROWTH = ROOT / 'assets/resources/ravenholdt/hero-growth-v1.3.json'
OUTPUT = ROOT / 'assets/resources/ravenholdt/m1-development-battle.json'


def bare_at_level(hero, star, level, templates):
    row = hero['stars'][str(star)]
    result = row['initial'].copy()
    for i, key in enumerate(row['template_ids']):
        mask = int(templates[key]['bits'], 2)
        for lvl in range(2, level + 1):
            result[i] += (mask >> (31 - ((lvl - 2) % 32))) & 1
    return result


def main():
    pack = json.loads(BASE.read_text())
    growth = json.loads(GROWTH.read_text())
    pack['contentVersion'] = 'rh-m2-hit-shield-hp-strength-kai-ranger-20261123'
    pack['ravenholdtProfile'] = {'id': 'ravenholdt-m1-provisional',
        'approval': 'development_only', 'turnMode': 'alternating',
        'firstPickerPolicy': 'scenario_config',
        'strengthEffectiveDamage': 'hp_loss_only'}
    pack['rules']['damage']['damageSequence'] = 'ravenholdt_element_first'
    pack['rules']['damage']['rounding'] = 'floor_final'
    pack['rules']['damage']['minDamage'] = 1  # M0-D01 APPROVED; only after a valid hit
    original_skills = {skill['id']: skill for skill in pack['skills']}
    hero_defs = []
    for hero in growth['heroes']:
        # 6-star level 1 with NO technology, equipment, or breakthrough for this sample.
        hp, atk, pdef, mdef = bare_at_level(hero, 6, 1, growth['templates'])
        hero_id = hero['id']
        base = copy.deepcopy(pack['units'][0])
        base.update({'id': 'rh.' + hero_id, 'name': hero['name'],
            'professionId': hero['professionId'], 'baseElement': hero['element'],
            'resources': {}, 'reactionIds': [], 'terminalEffects': []})
        base['stats'].update({'maxHp':hp,'atk':atk,'matk':atk,'def':pdef,'mdef':mdef,
            'critBp':0,'moveRange':3})
        for channel in base['stats']['resistances']:
            base['stats']['resistances'][channel] = 0
        skill = copy.deepcopy(original_skills['slash'] if hero_id in ('lorn','kai') else original_skills['staff_strike'])
        skill['id'] = 'rh.basic.' + hero_id
        skill['targeting']['maxRange'] = 1 if hero_id == 'lorn' else 3  # Kai remains ranged ranger (user override)
        skill['steps'][0]['damage']['scaling'] = {'flat': 0, 'stat': 'atk','coefficientBp':10000}
        skill['steps'][0]['damage']['defense'] = {'stat': 'def' if hero_id in ('lorn','kai') else 'mdef','coefficientBp':10000}
        skill['steps'][0]['damage']['attackKind'] = 'physical' if hero_id in ('lorn','kai') else 'magic'
        skill['steps'][0]['damage']['attackElement'] = hero['element']
        skill['steps'][0]['damage']['channel'] = 'physical' if hero_id in ('lorn','kai') else hero['element']
        skill['steps'][0]['damage']['flags'].update({'canCrit':False,'applyElementRelation':True,
            'ignoreDefense':False, 'ignoreResistance':True})
        base['skillIds'] = [skill['id']]
        if hero_id == 'kai':
            # Two active skills shown in the M2 development scenario, alongside the
            # permanent basic attack. Only the equipped spender enables strength.
            barrage = copy.deepcopy(skill)
            barrage['id'] = 'rh.kai.barrage'
            barrage['tags'] = ['martial', 'multi_hit']
            barrage['cooldownRounds'] = 3
            barrage['steps'] = []
            for i in range(3):
                strike = copy.deepcopy(skill['steps'][0])
                strike['id'] = 'rh.kai.barrage.hit.' + str(i + 1)
                strike['damage']['scaling'] = {'flat':0,'stat':'atk','coefficientBp':6000}
                barrage['steps'].append(strike)
            spender = copy.deepcopy(skill)
            spender['id'] = 'rh.kai.raven_pierce'
            spender['tags'] = ['martial', 'strength_spender']
            spender['cooldownRounds'] = 3
            spender['initialCosts'] = [{'resourceId':'strength','amount':3}]
            spender['steps'][0]['id'] = 'rh.kai.raven_pierce.hit'
            spender['steps'][0]['damage']['scaling'] = {'flat':0,'stat':'atk','coefficientBp':18000}
            pack['skills'].extend([barrage,spender])
            base['skillIds'].extend(['rh.kai.barrage','rh.kai.raven_pierce'])
            base['strength']={'resourceId':'strength','capacity':3,
                'enabledBySkillId':'rh.kai.raven_pierce'}
        base['basicAttackSkillId'] = skill['id']
        hero_defs.append(base)
        pack['skills'].append(skill)
    # Preserve enemy prototypes but ensure four-stat aliases in the formal development pack.
    enemy_units = [copy.deepcopy(u) for u in pack['units'] if u['id'] in ('marauder','occultist')]
    for enemy in enemy_units:
        enemy['stats']['matk'] = enemy['stats']['atk']
    pack['units'] = hero_defs + enemy_units
    scenario = pack['scenarios'][0]
    # Level author chooses the first picker each round. Blue-first is ONLY this demo's value.
    # Future story stages can specify different defaults, alternation, or per-round overrides.
    scenario['firstPicker'] = {'defaultTeamId':'blue','alternateByRound':False}
    scenario['units'] = [
        {'instanceId':'rh.lorn.1','templateId':'rh.lorn','teamId':'blue','position':{'x':0,'y':2}},
        {'instanceId':'rh.veil.1','templateId':'rh.veil','teamId':'blue','position':{'x':0,'y':3}},
        {'instanceId':'rh.marauder.1','templateId':'marauder','teamId':'red','position':{'x':3,'y':2}},
        {'instanceId':'rh.occultist.1','templateId':'occultist','teamId':'red','position':{'x':5,'y':3}},
    ]
    scenario['equipment'] = []
    scenario['deployment'] = {'teamId':'blue', 'allowedTiles':[{'x':0,'y':2}, {'x':0,'y':3},
        {'x':1,'y':2}, {'x':1,'y':3}], 'maxUnits':2, 'skillSlots':2,
        'reserve':[{'instanceId':'rh.kai.reserve','templateId':'rh.kai'},
            {'instanceId':'rh.elia.reserve','templateId':'rh.elia'}]}
    # M2-3 formal DOT has no lasting caster identity; merge stacks globally.
    for row in pack['effects']:
        if row['category']=='debuff' and 'dot' in row.get('tags',[]):
            row['stacking']['scope']='global'
    # Legacy benchmark skills retained in this sandbox also need explicit kind/element.
    # Inference here is for DEVELOPMENT PROTOTYPES ONLY, never an authored final skill rule.
    def explicit_hit(value):
        if isinstance(value, list):
            for item in value: explicit_hit(item)
        elif isinstance(value, dict):
            if value.get('kind') == 'damage' and isinstance(value.get('damage'), dict):
                damage = value['damage']
                damage.setdefault('attackKind', 'physical' if damage['channel'] == 'physical' else 'magic')
                damage.setdefault('attackElement', None if damage['channel'] == 'physical' else damage['channel'])
            for item in value.values(): explicit_hit(item)
    for key in ('skills', 'reactions', 'effects', 'terrains', 'sourceEffects'):
        explicit_hit(pack.get(key, []))
    for object_def in scenario.get('interactables', []):
        if object_def.get('attachedUnitId') == 'marauder.1':
            object_def['attachedUnitId'] = 'rh.marauder.1'
    OUTPUT.write_text(json.dumps(pack, ensure_ascii=False, indent=2) + '\n')
    print('Wrote M1 development-only scenario:', OUTPUT.relative_to(ROOT))

if __name__ == '__main__':
    main()

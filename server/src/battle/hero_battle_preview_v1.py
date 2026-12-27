"""Internal, reward-free owned-team runtime probe. No HTTP route or ticket authority."""
from copy import deepcopy
from hashlib import sha256
from ..assets.ledger import canonical, fail
from .hero_build_v1 import prepare_owned_team
from .runtime_v1 import Runtime

SCENARIO = 'hero.build.preview.v1'
SLOTS = ('blue-1', 'blue-2')
PVE_SLOTS = tuple('blue-'+str(i) for i in range(1,5))
PVE_TILES = ((3,3),(3,5),(2,3),(2,5),(3,4),(2,4))
STAGES = {
    "pve.training": {"requires": None, "boss": False},
    "pve.essence": {"requires": "pve.training", "boss": False},
    "pve.bandit-chief": {"requires": "pve.training", "boss": True},
}
TEMPLATES = {k: 'rh.' + k for k in ('lorn', 'kai', 'veil', 'elia')}


def validate_stages(stages):
    """Reject broken prerequisite references and cycles before serving content."""
    for key, value in stages.items():
        if not isinstance(key, str) or not key.startswith('pve.') or set(value) != {'requires', 'boss'} or type(value['boss']) is not bool:
            raise ValueError('PVE_STAGE_CONFIG_INVALID')
        seen = {key}
        parent = value['requires']
        while parent is not None:
            if not isinstance(parent, str) or parent not in stages or parent in seen:
                raise ValueError('PVE_STAGE_PREREQUISITE_INVALID')
            seen.add(parent)
            parent = stages[parent]['requires']

validate_stages(STAGES)


def prepare_preview(gacha, db, account, *, expected_revision, runtime, mode="online", deployment=None, stage_id=None):
    """Only trusted server code may call this, inside a database transaction."""
    if gacha.service.realm.environment != 'local-test' or not gacha.service.cfg.allow_test_auth:
        fail('NOT_FOUND', 404)
    if stage_id is not None and (mode != "pve" or not isinstance(stage_id,str) or stage_id not in STAGES):fail("PVE_STAGE_INVALID",409)
    build = prepare_owned_team(gacha, db, account, mode='story', expected_revision=expected_revision, allowed_slots=PVE_SLOTS if mode=="pve" else SLOTS)
    if len(build["units"]) < 2 or (mode != "pve" and len(build["units"]) != 2):
        fail("HERO_BATTLE_PREVIEW_REQUIRES_TWO", 409)
    positions = list(PVE_TILES[:len(build['units'])])
    if deployment is not None:
        if mode != 'pve' or not isinstance(deployment,list) or len(deployment)!=len(positions):fail('PVE_DEPLOYMENT_INVALID',409)
        positions=[]
        for tile in deployment:
            if not isinstance(tile,dict) or set(tile)!={'x','y'} or any(type(tile[k]) is not int for k in ('x','y')):fail('PVE_DEPLOYMENT_INVALID',409)
            pos=(tile['x'],tile['y'])
            if pos not in PVE_TILES or pos in positions:fail('PVE_DEPLOYMENT_INVALID',409)
            positions.append(pos)
    growth = gacha.growth.snapshot_in_db(db, account)
    equipment = {e["instanceId"]: e for e in growth["equipment"]}
    pack = runtime.pack()
    definitions = {u['id']: u for u in pack['units']}
    original = next(s for s in pack['scenarios'] if s['id'] == 'story.0-1')
    scenario = deepcopy(original)
    scenario['id'] = SCENARIO
    scenario.pop('deployment', None)
    scenario.pop('storyRules', None)
    scenario['units'] = [deepcopy(u) for u in original['units'] if u['teamId'] == 'red' and u['instanceId'] != 'bandit.reinforcement.1']
    scenario['equipment'] = []
    if stage_id and STAGES[stage_id]['boss']:
        # Reuse deterministic authored rule support: reinforcement at half HP or leader defeat.
        reinforcement = deepcopy(next(u for u in original['units'] if u['instanceId']=='bandit.reinforcement.1'))
        scenario['units'].append(reinforcement)
        scenario['storyRules'] = {'version':1,'fixedUnitIds':[u['instanceId'] for u in scenario['units']],
            'nonCombatantIds':[], 'dormantUnitIds':[reinforcement['instanceId']], 'regions':{},
            'spawnPoints':{'boss.reserve':reinforcement['position']},
            'events':[{'id':'boss.reinforce','when':{'kind':'anyOf','conditions':[{'kind':'hpBelow','unitId':'bandit.leader.1','percent':50},{'kind':'unitDefeated','unitId':'bandit.leader.1'}]},
                'actions':[{'kind':'spawn','unitId':reinforcement['instanceId'],'spawnId':'boss.reserve','policy':'nearest','maxWaitRounds':2,'radius':2}]}],
            'victory':[{'kind':'allEnemiesDefeated'}], 'defeat':[], 'maxRounds':20}

    for index, unit in enumerate(build['units']):
        template = TEMPLATES.get(unit['templateId'])
        if template not in definitions:
            fail('HERO_BATTLE_TEMPLATE_UNAVAILABLE', 409)
        definition = deepcopy(definitions[template])
        definition['id'] = 'hero.preview.' + unit['slotId']
        stats = unit['stats']
        definition['stats'].update(maxHp=stats['hp'], atk=stats['atk'], matk=stats['atk'], def_=stats['pdef'], mdef=stats['mdef'])
        definition['stats']['def'] = definition['stats'].pop('def_')
        # ATK already includes equipment. Keep the weapon component separately
        # for Rust Weapon; do not add it a second time.
        definition['weaponAttackBonus'] = sum(
            equipment[i]['stats'][1] for i in unit['equipmentIds']
            if gacha.growth.equip_defs[equipment[i]['templateId']]['slot'] == 'weapon')
        pack['units'].append(definition)
        scenario['units'].append({'instanceId': unit['slotId'], 'templateId': definition['id'], 'teamId': 'blue', 'position': {'x': positions[index][0], 'y': positions[index][1]}})
    pack['scenarios'].append(scenario)
    return {'build': build, 'pack': pack, 'packSha256': sha256(canonical(pack).encode('utf8')).hexdigest(), 'engineSha256': runtime.engine_sha}


def replay_preview(runtime, prepared, commands):
    """Internal probe only; prepared must never originate from a client."""
    if prepared['engineSha256'] != runtime.engine_sha or prepared['packSha256'] != sha256(canonical(prepared['pack']).encode('utf8')).hexdigest():
        raise ValueError('PREVIEW_BINDING_MISMATCH')
    return runtime.replay(SCENARIO, commands, fixture=prepared['pack'])

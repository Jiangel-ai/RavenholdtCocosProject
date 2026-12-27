"""R1 internal entry preparation. No public route or reward authority.
Call inside the same transaction as battle ticket creation, after revision check.
"""
import json
from hashlib import sha256
from ..assets.ledger import canonical, fail


def prepare_owned_team(gacha, db, account, *, mode, expected_revision, allowed_slots):
    """Resolve saved permanent instances, never client-supplied stats.

    allowed_slots is an ordered, server-defined sequence of deployment IDs.
    This snapshot is not a playable scenario or a signed content release.
    """
    if mode not in ('story', 'expedition', 'pvp'):
        fail('HERO_BATTLE_MODE_INVALID', 409)
    if not isinstance(allowed_slots, (tuple, list)) or not 1 <= len(allowed_slots) <= 4 or any(not isinstance(s,str) or not s for s in allowed_slots) or len(set(allowed_slots)) != len(allowed_slots):
        raise ValueError('Invalid server deployment slots')
    p, rev = gacha.ledger._player(db, account)
    gacha.check(db)
    gacha.growth._guard(db, p, write=True)
    if expected_revision != str(rev):
        fail('CONFLICT_VERSION', 409)
    row = db.execute('SELECT slots FROM rh_gacha_r2_team WHERE player_id=? AND mode=?', (p, mode)).fetchone()
    ids = json.loads(row[0]) if row else []
    if not isinstance(ids,list) or not 1 <= len(ids) <= len(allowed_slots) or any(not isinstance(i,str) for i in ids) or len(set(ids)) != len(ids):
        fail('HERO_BATTLE_TEAM_INVALID', 409)
    growth = gacha.growth.snapshot_in_db(db, account)
    builds = {h['instanceId']:h for h in gacha.builds(db,p,growth)}
    units = []
    templates = set()
    for slot, iid in zip(allowed_slots, ids):
        h = builds.get(iid)
        if h is None:
            fail('HERO_NOT_OWNED', 404)
        if not h['available'] or h['provisional']:
            fail('HERO_BUILD_LOCKED', 409)
        if h['templateId'] in templates:
            fail('HERO_BATTLE_TEAM_INVALID', 409)
        templates.add(h['templateId'])
        units.append({'slotId':slot,'ownership':'permanent','heroInstanceId':iid,'templateId':h['templateId'],'level':h['level'],'star':h['star'],'stats':dict(zip(('hp','atk','pdef','mdef'),h['previewStats'])),'equipmentIds':list(h['equipmentIds'])})
    snapshot = {'schema':'rh.hero-battle-build.v1','realmId':gacha.service.realm.id,'playerId':str(p),'stateRevision':str(rev),'mode':mode,'releaseBinding':gacha.binding,'units':units}
    return {**snapshot,'sha256':sha256(canonical(snapshot).encode('utf8')).hexdigest()}

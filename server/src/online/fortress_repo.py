"""P1-B2 SQLite fortress repository: player-scoped normalized persistence.

Intentionally a local/staging reference implementation, not a MySQL production
adapter. The P1-B1 OnlineService supplies a verified account_id and SQLite txn;
the existing authority.py remains the sole source of game rules.

No client-side saves, no implicit grants, no automatic creation of the dev Lv9
snapshot. A future *server-only* story-progression transaction grants an approved
first fortress state after the fortress feature gate opens.
"""
from __future__ import annotations
import copy
import hashlib
import json
import re
import sqlite3
import sys
from pathlib import Path
from uuid import UUID

from .service import ServiceError

# The original authority.py imports sibling content_validator using an absolute
# module name; make it available without changing the original authority code.
_FORTRESS = Path(__file__).resolve().parents[1] / 'fortress'
if str(_FORTRESS) not in sys.path: sys.path.insert(0, str(_FORTRESS))
import authority as rules  # noqa: E402

ROUTES = {
 '/v1/fortress/upgrade': ('upgrade', 'buildingId'),
 '/v1/fortress/upgrade/cancel': ('cancel', 'queueId'),
 '/v1/fortress/upgrade/claim': ('claim', 'queueId'),
 '/v1/fortress/production/claim': ('claimProduction', None),
 '/v1/fortress/tech/research': ('research', 'techId'),
 '/v1/fortress/collect': ('collect', None),
}
ERROR_TO_HTTP = {
 1002:409, 2023:409, 3001:409, 2006:403, 3003:400,
 2001:403, 2002:409, 2003:409, 2004:409, 2005:409,
 2007:409, 2008:409, 2009:404, 2010:404, 2011:409, 2012:409,
 2013:409, 2019:409,
}
REQUEST_ID_RE = re.compile(r'^[0-9a-fA-F-]{36}$')
REVISION_RE = re.compile(r'^[1-9][0-9]{0,17}$')

def canonical(obj):
    return json.dumps(obj,sort_keys=True,separators=(',',':'),ensure_ascii=False,allow_nan=False)

def fingerprint(path,body):
    return hashlib.sha256(canonical({
        'method':'POST','path':path,'cmd':body['cmd'],
        'expectedRevision':body['expectedRevision'],
        'expectedContentVersion':body['expectedContentVersion'],
    }).encode('utf8')).hexdigest()

class FortressRepository:
    def __init__(self, service, content, *, content_release_id=None, hotspots=None):
        self.service=service
        self.content=content
        self.hotspots=hotspots or {}
        self.content_release_id=content_release_id or service.cfg.content_release
        if not isinstance(content.get('version'),int): raise ValueError('Fortress content has no integer version')
        if service.cfg.fortress_content_version != content['version']:
            raise ValueError('Fortress content/version mismatch: refuse startup')

    def schema_ready(self, db):
        have={r['name'] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        needed={'fortress','building_instance','build_queue','fortress_resource','resource_ledger',
                'tech_node_state','idempotency_log','player_state_head','player_progress',
                'fortress_runtime','fortress_storage_cap'}
        if not needed.issubset(have): raise RuntimeError('P1-B2 schema incomplete: '+str(needed-have))

    def catalog(self, account_id):
        """Data-driven catalog; supports new resource/building IDs without SQL changes.

        Authentication is mandatory even though catalog is not player-specific.
        No client mutation API exists for catalogs or unlock grants.
        """
        with self.service.read_db() as db:
            self.service._require_account(db, account_id)
        location = {}
        for region in self.hotspots.get('regions', []):
            for item in region.get('buildings', []):
                location[item['id']] = region['id']
        return {
            'contentVersion': self.content['version'],
            'contentReleaseId': self.content_release_id,
            'resources': [{'id': r['id'], 'name': r['name'], 'visible': r['visible']}
                          for r in self.content.get('resources', [])],
            'buildings': [{'id': b['id'], 'name': b['name'], 'maxLevel': b['maxLevel'],
                           'regionId': location.get(b['id'])}
                          for b in self.content.get('buildings', [])],
        }

    @staticmethod
    def validate_additive_content(old, new):
        """Fail closed when a supposed additive release silently removes/changes old rules.

        New resources/buildings must be added in content; existing definitions
        must not be mutated under the additive-only migration policy.
        """
        if type(old.get('version')) is not int or type(new.get('version')) is not int or new['version'] <= old['version']:
            raise ValueError('Content migration requires increasing version')
        for group in ('resources', 'buildings'):
            old_items = {item['id']: item for item in old.get(group, [])}
            new_items = {item['id']: item for item in new.get(group, [])}
            if len(new_items) != len(new.get(group, [])):
                raise ValueError('Duplicate '+group+' IDs')
            missing = set(old_items)-set(new_items)
            if missing: raise ValueError('Cannot remove '+group+' in additive migration: '+str(sorted(missing)))
            changed = [key for key, item in old_items.items() if new_items[key] != item]
            if changed: raise ValueError('Existing '+group+' rules changed; require explicit migration: '+str(changed))
        if old.get('stamina') != new.get('stamina') or old.get('tech') != new.get('tech') or old.get('fortress') != new.get('fortress'):
            raise ValueError('Non-additive game rule change requires dedicated migration')

    def migrate_additive_content(self, account_id, old_content, *, grant_eligible_buildings=False):
        """Server/operator-only per-player additive migration. Never exposed by HTTP.

        No implicit version update on read. Existing stock/building levels stay
        unchanged; new resources initialize to zero and a formula-derived cap;
        new buildings remain locked until authorized by normal game progression.
        """
        self.validate_additive_content(old_content, self.content)
        now=self.service.now()
        with self.service.txn() as db:
            row=self._require_unlocked(db,account_id)
            p=row['player_id']
            existing=db.execute('SELECT content_version,level FROM fortress WHERE player_id=?',(p,)).fetchone()
            if not existing: raise ServiceError('FORTRESS_NOT_INITIALIZED',503)
            if existing['content_version']!=old_content['version']:
                raise ServiceError('CONTENT_VERSION_MISMATCH',409)
            old_ids={r['id'] for r in old_content.get('resources',[])}
            for r in self.content.get('resources',[]):
                if r['id'] in old_ids: continue
                cap=r['capBase'] + r['capIncPerKeepLevel'] * (existing['level']-1)
                cap=((cap+2)//5)*5  # existing round5 rule, integer nonnegative caps
                db.execute('INSERT INTO fortress_resource(player_id,resource_id,amount,updated_at) VALUES(?,?,?,?)',
                           (p,r['id'],0,now))
                db.execute('INSERT INTO fortress_storage_cap(player_id,resource_id,amount) VALUES(?,?,?)',
                           (p,r['id'],cap))
            if grant_eligible_buildings:
                # Server-approved addition at level 1, matching the authority
                # model. No client can invoke this method or choose IDs.
                old_building_ids={b['id'] for b in old_content.get('buildings',[])}
                existing_levels={r['building_id']:r['level'] for r in db.execute(
                    'SELECT building_id,level FROM building_instance WHERE player_id=?',(p,))}
                for b in self.content.get('buildings',[]):
                    if b['id'] in old_building_ids or b['id'] in existing_levels: continue
                    requirement=b.get('unlockRequires') or {}
                    if (requirement.get('fortressLevel') or 0) > existing['level']: continue
                    predecessor=requirement.get('buildingId')
                    if predecessor and existing_levels.get(predecessor,0)<(requirement.get('level') or 1):
                        continue
                    db.execute('INSERT INTO building_instance(player_id,building_id,level,created_at,updated_at) '
                               'VALUES(?,?,?,?,?)',(p,b['id'],1,now,now))
                    existing_levels[b['id']]=1
            db.execute('UPDATE fortress SET content_version=?,updated_at=? WHERE player_id=?',
                       (self.content['version'],now,p))
            db.execute('UPDATE player_state_head SET revision=revision+1,content_release_id=?,updated_at=? WHERE player_id=?',
                       (self.content_release_id,now,p))
            db.execute('INSERT INTO fortress_content_migration(player_id,from_version,to_version,created_at) VALUES(?,?,?,?)',
                       (p,old_content['version'],self.content['version'],now))
            return {'stateRevision':str(row['revision']+1),'contentVersion':self.content['version']}

    def _player(self,db,account_id):
        row=db.execute('SELECT p.player_id,g.fortress_unlocked,h.revision FROM player_profile p '
                       'JOIN player_progress g ON g.player_id=p.player_id '
                       'JOIN player_state_head h ON h.player_id=p.player_id '
                       'WHERE p.account_id=?',(account_id,)).fetchone()
        if not row: raise ServiceError('PLAYER_NOT_BOOTSTRAPPED',404)
        return row

    def _require_unlocked(self,db,account_id):
        row=self._player(db,account_id)
        if not row['fortress_unlocked']: raise ServiceError('FEATURE_LOCKED',403)
        return row

    def _load(self,db,player_id):
        f=db.execute('SELECT * FROM fortress WHERE player_id=?',(player_id,)).fetchone()
        if f is None: raise ServiceError('FORTRESS_NOT_INITIALIZED',503)
        run=db.execute('SELECT * FROM fortress_runtime WHERE player_id=?',(player_id,)).fetchone()
        if run is None: raise RuntimeError('Fortress runtime missing for initialized player')
        res={r['resource_id']:r['amount'] for r in db.execute(
           'SELECT resource_id,amount FROM fortress_resource WHERE player_id=?',(player_id,))}
        caps={r['resource_id']:r['amount'] for r in db.execute(
           'SELECT resource_id,amount FROM fortress_storage_cap WHERE player_id=?',(player_id,))}
        # Preserve original content-table building ordering, not insertion id order.
        blevels={r['building_id']:r['level'] for r in db.execute(
           'SELECT building_id,level FROM building_instance WHERE player_id=?',(player_id,))}
        order=[b['id'] for b in self.content.get('buildings',[])]
        if any(k not in order for k in blevels): raise RuntimeError('Unknown building in persisted player state')
        buildings=[{'buildingId':bid,'level':blevels[bid]} for bid in order if bid in blevels]
        queue=[]
        for q in db.execute('SELECT * FROM build_queue WHERE player_id=? ORDER BY id',(player_id,)):
            item={'queueId':q['id'],'taskType':q['task_type'],'queueSlot':q['queue_slot'],
                  'buildingId':q['building_id'],'targetLevel':q['target_level'],
                  'startedAt':q['started_at'],'completeAt':q['complete_at'],
                  'status':q['status'],'cancelRefundRate':1.0}
            if q['tech_id'] is not None: item['techId']=q['tech_id']
            queue.append(item)
        tech_done=[r['tech_id'] for r in db.execute(
          'SELECT tech_id FROM tech_node_state WHERE player_id=? AND status=1 '
          'ORDER BY research_done_at,rowid',(player_id,))]
        tech_nodes=[n['id'] for n in (self.content.get('tech') or {}).get('nodes',[])]
        if set(tech_done).difference(tech_nodes): raise RuntimeError('Unknown completed tech in persisted player state')
        research=[{'techId':q['techId'],'completeAt':q['completeAt']}
                  for q in queue if q['taskType']==1 and q['status']==0]
        research.sort(key=lambda r:(r['completeAt'],r['techId']))
        slots={'base':run['queue_base'],'paidExt':run['queue_paid_ext'],
               'monthlyCard':run['queue_monthly_card']}
        slots['total']=sum(slots.values())
        return {'fortress':{'level':f['level'],'version':f['version'],'lastSettledAt':f['last_settled_at']},
                'storageCap':caps,'capOfflineH':run['cap_offline_h'],'queueSlots':slots,
                'resources':res,'stamina':{'current':run['stamina_current'],
                'lastRegenAt':run['stamina_last_regen_at'],'cards':json.loads(run['stamina_cards_json'])},
                'buildings':buildings,'buildQueue':queue,
                'tech':{'done':tech_done,'researching':research}}

    def snapshot(self,account_id):
        with self.service.read_db() as db:
            row=self._require_unlocked(db,account_id)
            snap=self._load(db,row['player_id'])
            # This is an in-memory presentation projection, NOT a database commit.
            return {'snapshot':rules.advance_queue(snap,self.service.now()),
                    'settleDelta':{},'contentVersion':self.content['version'],
                    'stateRevision':str(row['revision'])}

    def player_snapshot_in_txn(self,db,player_id):
        # Called by OnlineService._get_state only for gate-unlocked players.
        return rules.advance_queue(self._load(db,player_id),self.service.now())

    @staticmethod
    def _ensure_integrity(snapshot):
        if not isinstance(snapshot,dict): raise ValueError('Fortress state must be object')
        f=snapshot.get('fortress') or {}
        buildings=snapshot.get('buildings') or []
        if not isinstance(f.get('level'),int) or f['level']<1: raise ValueError('Invalid fortress level')
        hall=next((b['level'] for b in buildings if b.get('buildingId')=='HL01'),None)
        if hall is None or hall!=f['level']: raise ValueError('HL01 level must equal fortress level')
        for n in ['resources','storageCap']:
            if not isinstance(snapshot.get(n),dict): raise ValueError('Missing '+n)
            if any(not isinstance(v,int) or isinstance(v,bool) or v<0 for v in snapshot[n].values()):
                raise ValueError('Negative/noninteger '+n)
        ids=[q['queueId'] for q in snapshot.get('buildQueue',[])]
        if len(ids)!=len(set(ids)): raise ValueError('Duplicate queue ids')

    def _persist(self,db,player_id,before,after,now,*,source,ref):
        self._ensure_integrity(after)
        f=after['fortress']
        db.execute('INSERT INTO fortress(player_id,level,content_version,last_settled_at,version,created_at,updated_at) '
          'VALUES(?,?,?,?,?,?,?) ON CONFLICT(player_id) DO UPDATE SET level=excluded.level, '
          'content_version=excluded.content_version,last_settled_at=excluded.last_settled_at,'
          'version=excluded.version,updated_at=excluded.updated_at',
          (player_id,f['level'],self.content['version'],f['lastSettledAt'],f['version'],now,now))
        run=after['queueSlots'];sta=after['stamina']
        db.execute('INSERT INTO fortress_runtime(player_id,cap_offline_h,queue_base,queue_paid_ext,queue_monthly_card,'
          'stamina_current,stamina_last_regen_at,stamina_cards_json,updated_at) VALUES(?,?,?,?,?,?,?,?,?) '
          'ON CONFLICT(player_id) DO UPDATE SET cap_offline_h=excluded.cap_offline_h,queue_base=excluded.queue_base,'
          'queue_paid_ext=excluded.queue_paid_ext,queue_monthly_card=excluded.queue_monthly_card,'
          'stamina_current=excluded.stamina_current,stamina_last_regen_at=excluded.stamina_last_regen_at,'
          'stamina_cards_json=excluded.stamina_cards_json,updated_at=excluded.updated_at',
          (player_id,after['capOfflineH'],run['base'],run['paidExt'],run['monthlyCard'],sta['current'],
           sta['lastRegenAt'],canonical(sta['cards']),now))
        db.execute('DELETE FROM fortress_storage_cap WHERE player_id=?',(player_id,))
        db.executemany('INSERT INTO fortress_storage_cap(player_id,resource_id,amount) VALUES (?,?,?)',
                       [(player_id,r,int(v)) for r,v in after['storageCap'].items()])
        for rid,new in after['resources'].items():
            old=(before or {}).get('resources',{}).get(rid,0)
            db.execute('INSERT INTO fortress_resource(player_id,resource_id,amount,updated_at) VALUES(?,?,?,?) '
                       'ON CONFLICT(player_id,resource_id) DO UPDATE SET amount=excluded.amount,updated_at=excluded.updated_at',
                       (player_id,rid,new,now))
            delta=new-old
            if delta:
                db.execute('INSERT INTO resource_ledger(player_id,resource_id,delta,balance_after,source,ref_id,created_at) '
                           'VALUES(?,?,?,?,?,?,?)',(player_id,rid,delta,new,source,ref,now))
        # Never erase/reinsert historical business rows: preserve IDs, created_at,
        # originating request keys, and queue history. Successful authority commands
        # may change levels/status or append entries, but must not remove history.
        old_buildings={r['building_id']:r['level'] for r in db.execute(
            'SELECT building_id,level FROM building_instance WHERE player_id=?',(player_id,))}
        next_buildings={b['buildingId'] for b in after['buildings']}
        if not set(old_buildings).issubset(next_buildings):
            raise RuntimeError('Unexpected building deletion; explicit migration required')
        for b in after['buildings']:
            if b['buildingId'] in old_buildings:
                if old_buildings[b['buildingId']]!=b['level']:
                    db.execute('UPDATE building_instance SET level=?,updated_at=? '
                               'WHERE player_id=? AND building_id=?',
                               (b['level'],now,player_id,b['buildingId']))
            else:
                db.execute('INSERT INTO building_instance(player_id,building_id,level,created_at,updated_at) '
                           'VALUES(?,?,?,?,?)',(player_id,b['buildingId'],b['level'],now,now))
        old_queue={r['id']:r['status'] for r in db.execute(
            'SELECT id,status FROM build_queue WHERE player_id=?',(player_id,))}
        new_queue={q['queueId'] for q in after['buildQueue']}
        if not set(old_queue).issubset(new_queue):
            raise RuntimeError('Unexpected queue-history deletion; explicit migration required')
        for q in after['buildQueue']:
            if q['queueId'] in old_queue:
                if old_queue[q['queueId']]!=q['status']:
                    db.execute('UPDATE build_queue SET status=?,active_slot=?,updated_at=? '
                               'WHERE player_id=? AND id=?',
                               (q['status'],q['queueSlot'] if q['status']==0 else None,
                                now,player_id,q['queueId']))
            else:
                db.execute('INSERT INTO build_queue(id,player_id,task_type,queue_slot,building_id,tech_id,target_level,'
                           'started_at,complete_at,status,idempotency_key,created_at,updated_at,active_slot) '
                           'VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
                           (q['queueId'],player_id,q['taskType'],q['queueSlot'],q.get('buildingId'),q.get('techId'),
                            q['targetLevel'],q['startedAt'],q['completeAt'],q['status'],ref,now,now,
                            q['queueSlot'] if q['status']==0 else None))
        old_done={r['tech_id'] for r in db.execute(
            'SELECT tech_id FROM tech_node_state WHERE player_id=? AND status=1',(player_id,))}
        new_done=set(after['tech']['done'])
        if not old_done.issubset(new_done):
            raise RuntimeError('Unexpected completed-tech deletion; explicit migration required')
        for tech in [t for t in after['tech']['done'] if t not in old_done]:
            db.execute('INSERT INTO tech_node_state(player_id,tech_id,status,research_done_at,created_at,updated_at) '
                       'VALUES(?,?,?,?,?,?)',(player_id,tech,1,now,now,now))

    def provision(self,account_id,approved_snapshot):
        """Internal-only P2 story unlock hook, NOT an HTTP route, no default grant.

        Caller must have unlocked fortress through trusted story progression first.
        A future single transaction story-unlock API should perform both together.
        """
        now=self.service.now()
        with self.service.txn() as db:
            row=self._require_unlocked(db,account_id);p=row['player_id']
            if db.execute('SELECT 1 FROM fortress WHERE player_id=?',(p,)).fetchone():
                raise ServiceError('FORTRESS_ALREADY_INITIALIZED',409)
            snap=copy.deepcopy(approved_snapshot)
            self._ensure_integrity(snap)
            if snap['buildQueue']: raise ValueError('Initial fortress cannot include active queue; explicit migration needed')
            self._persist(db,p,None,snap,now,source='story_unlock',ref='initial_fortress')
            db.execute('UPDATE player_state_head SET revision=revision+1,updated_at=? WHERE player_id=?',(now,p))
            return {'stateRevision':str(row['revision']+1),'snapshot':snap}

    def _validate(self,path,body):
        expected=ROUTES.get(path)
        if expected is None: raise ServiceError('NOT_FOUND',404)
        if not isinstance(body,dict) or set(body)!={'requestId','expectedRevision','expectedContentVersion','cmd'}:
            raise ServiceError('INVALID_REQUEST',400)
        rid=body['requestId']
        try:
            if not isinstance(rid,str) or not REQUEST_ID_RE.fullmatch(rid) or UUID(rid).version!=4:
                raise ValueError()
        except (ValueError,TypeError): raise ServiceError('INVALID_REQUEST',400)
        if not isinstance(body['expectedRevision'],str) or not REVISION_RE.fullmatch(body['expectedRevision']):
            raise ServiceError('INVALID_REQUEST',400)
        if type(body['expectedContentVersion']) is not int or body['expectedContentVersion']<0:
            raise ServiceError('INVALID_REQUEST',400)
        cmd=body['cmd'];kind, field=expected
        if not isinstance(cmd,dict) or cmd.get('kind')!=kind or set(cmd)!={'kind'}|({field} if field else set()):
            raise ServiceError('INVALID_REQUEST',400)
        if field:
            value=cmd[field]
            if field=='queueId':
                if type(value) is not int or value<1: raise ServiceError('INVALID_REQUEST',400)
            elif not isinstance(value,str) or not value or len(value)>100:
                raise ServiceError('INVALID_REQUEST',400)
        return rid,cmd

    def write(self,account_id,path,body):
        rid,cmd=self._validate(path,body)
        fp=fingerprint(path,body)
        now=self.service.now()
        with self.service.txn() as db:
            # BEGIN IMMEDIATE serializes all SQLite writers. No stale write can
            # interleave between revision check, normalized data, ledger and idem.
            row=self._player(db,account_id);p=row['player_id']
            prior=db.execute('SELECT * FROM idempotency_log WHERE player_id=? AND idempotency_key=?',(p,rid)).fetchone()
            if prior:
                if prior['cmd_fingerprint']!=fp or prior['endpoint']!=path:
                    raise ServiceError('IDEMPOTENCY_KEY_REUSED',409)
                earlier=json.loads(prior['response_body'])
                current=self._load(db,p)
                return {'requestId':rid,'code':prior['response_code'],
                        'message':earlier['message'],'snapshot':rules.advance_queue(current,now),
                        'payload':earlier['payload'],'retryable':False,'replayed':True,
                        'stateRevision':str(row['revision'])}
            if not row['fortress_unlocked']: raise ServiceError('FEATURE_LOCKED',403)
            if int(body['expectedRevision'])!=row['revision']:
                raise ServiceError('CONFLICT_VERSION',409)
            if body['expectedContentVersion']!=self.content['version']:
                raise ServiceError('CONTENT_VERSION_MISMATCH',409)
            cv=db.execute('SELECT content_version FROM fortress WHERE player_id=?',(p,)).fetchone()
            if cv and cv['content_version']!=self.content['version']:
                raise ServiceError('CONTENT_VERSION_MISMATCH',409)
            before=self._load(db,p)
            # Evaluate the existing pure function, never duplicate pricing rules.
            kind=cmd['kind']
            if kind=='upgrade': result=rules.upgrade_building(before,self.content,cmd['buildingId'],now)
            elif kind=='cancel': result=rules.cancel_upgrade(before,self.content,cmd['queueId'],now)
            elif kind=='claim': result=rules.claim_upgrade(before,self.content,cmd['queueId'],now)
            elif kind=='claimProduction': result=rules.claim_production(before,self.content,now)
            elif kind=='research': result=rules.research_tech(before,self.content,cmd['techId'],now)
            elif kind=='collect': result=rules.collect_all(before,self.content,now)
            else: raise RuntimeError('Unknown valid route command')
            code=0 if result.get('ok') else result['code']
            message='ok' if code==0 else result.get('message','command failed')
            if result.get('ok'):
                after=result['snapshot']
                # authority assigns player-local sequential ids; DB uses globally
                # unique ids. Remap new queue ID consistently in payload/snapshot.
                old_ids={q['queueId'] for q in before['buildQueue']}
                additions=[q for q in after['buildQueue'] if q['queueId'] not in old_ids]
                if additions:
                    if len(additions)!=1: raise RuntimeError('Only one new queue item per command is supported')
                    old=additions[0]['queueId']
                    global_next=db.execute('SELECT COALESCE(MAX(id),0)+1 FROM build_queue').fetchone()[0]
                    global_next=max(global_next,old)
                    for q in after['buildQueue']:
                        if q['queueId']==old: q['queueId']=global_next
                    if isinstance(result.get('queueItem'),dict): result['queueItem']['queueId']=global_next
                    result['snapshot']=after
                self._persist(db,p,before,after,now,source='fortress_command',ref=rid)
                db.execute('UPDATE player_state_head SET revision=revision+1,updated_at=? WHERE player_id=?',(now,p))
                revision=row['revision']+1
            else:
                after=before;revision=row['revision']
            # Persist failures too: replay returns same business outcome even if
            # another device later changed resources/prerequisites.
            db.execute('INSERT INTO idempotency_log(player_id,idempotency_key,endpoint,cmd_fingerprint,'
                       'response_code,response_body,created_at) VALUES(?,?,?,?,?,?,?)',
                       (p,rid,path,fp,code,canonical({'message':message,'payload':result}),now))
            return {'requestId':rid,'code':code,'message':message,
                    'snapshot':rules.advance_queue(after,now),'payload':copy.deepcopy(result),
                    'retryable':False,'replayed':False,'stateRevision':str(revision)}

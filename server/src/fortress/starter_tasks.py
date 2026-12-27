"""A08-02-R2 opt-in joint local-test task execution and resource reserve guard."""
import hashlib,json
from pathlib import Path
from ..assets.ledger import fail,request_uuid,revision,MAX,canonical
from ..battle import economy_review_studio as review,economy_studio as studio

MARKER='rh_starter_task_binding'
CLAIM='rh_starter_task_claim'
PREFIX='/v1/preview/starter-tasks-v1'
ROUTES={('GET',PREFIX+'/snapshot'):'snapshot',('POST',PREFIX+'/claim'):'claim'}
TARGETS={'material':2,'soul':3,'gold':5}

class StarterPolicy:
    def __init__(self,review_file,expected_sha,reward_file,region,manifest_sha,manifest):
        compiled=review.verify_file(Path(review_file),review.context(Path(reward_file),region))
        raw=studio.canonical(compiled)
        if studio.sha(raw)!=expected_sha or compiled['jointManifestSha256']!=manifest_sha or compiled['draft']['jointManifest']!=manifest:
            raise ValueError('Starter review binding mismatch')
        # Proposals remain review-only; task executor consumes only verified tasks.
        self.sha=expected_sha;self._raw=raw
    def tasks(self):return json.loads(self._raw)['draft']['tasks']
    def check(self,db):
        if [tuple(r) for r in db.execute(f'SELECT review_sha FROM {MARKER}')]!=[(self.sha,)]:raise ValueError('Starter review database mismatch')
        if not db.execute('SELECT 1 FROM sqlite_master WHERE type=\'table\' AND name=?',(CLAIM,)).fetchone():raise ValueError('Missing starter claim table')
    def install(self,db):
        db.execute(f'CREATE TABLE {MARKER}(singleton INTEGER PRIMARY KEY CHECK(singleton=1),review_sha TEXT NOT NULL)')
        db.execute(f'INSERT INTO {MARKER} VALUES(1,?)',(self.sha,))
        db.execute(f'''CREATE TABLE {CLAIM}(player_id INTEGER NOT NULL REFERENCES player_profile(player_id),task_id TEXT NOT NULL,request_id TEXT NOT NULL,payload_hash TEXT NOT NULL,review_sha TEXT NOT NULL,asset_transaction_id TEXT UNIQUE REFERENCES rh_asset_receipt(transaction_id) DEFERRABLE INITIALLY DEFERRED,result_json TEXT NOT NULL,PRIMARY KEY(player_id,task_id),UNIQUE(player_id,request_id))''')

def reserve(content,snap):
    """Necessary unpaid hall costs until each resource becomes producible."""
    lv=snap['fortress']['level']; hall=next(b for b in content['buildings'] if b['id']=='HL01')
    paid=any(q['buildingId']=='HL01' and q['taskType']==0 and q['targetLevel']==lv+1 and q['status'] in (0,2) for q in snap['buildQueue'])
    return {r:sum(hall['levels'][n-1]['cost'].get(r,0) for n in range(lv+1+int(paid),target+1)) for r,target in TARGETS.items()}

def guard(content,before,after):
    a,b=reserve(content,before),reserve(content,after)
    for r in TARGETS:
        if max(0,b[r]-after['resources'][r])>max(0,a[r]-before['resources'][r]):fail('STARTER_RESERVE_PROTECTED',409)

class StarterTasks:
    def __init__(self,preview):
        self.preview=preview;self.repo=preview.fortress;self.service=preview.service;self.policy=self.repo.starter
        if self.policy is None:raise ValueError('Explicit starter policy required')
    def _state(self,db,account):
        p=self.preview._player(db,account)['player_id'];row=self.repo._player(db,account)
        snap=self.repo._load(db,p) if row['fortress_unlocked'] else None
        claimed={r[0] for r in db.execute(f'SELECT task_id FROM {CLAIM} WHERE player_id=?',(p,))}
        clears={r[0] for r in db.execute('SELECT node_id FROM player_story_clear WHERE player_id=?',(p,))}
        locked=bool(db.execute("SELECT 1 FROM battle_session WHERE player_id=? AND status='active' AND expires_at>?",(p,self.service.now())).fetchone())
        tasks=[]
        for t in self.policy.tasks():
            tr=t['trigger'];met=tr['value'].removeprefix('story.') in clears if tr['kind']=='firstClear' else bool(snap and snap['fortress']['level']>=tr['value'])
            ready=met and set(t['prerequisites'])<=claimed and (snap is not None or not any(r['kind']=='fortressResource' for r in t['rewards']))
            tasks.append({**t,'status':'claimed' if t['id'] in claimed else 'ready' if ready else 'locked'})
        return p,row,dict(previewOnly=True,productionEnabled=False,realmId=self.service.realm.id,playerId=str(p),reviewSha256=self.policy.sha,stateRevision=str(row['revision']),battleLocked=locked,tasks=tasks,reserve=reserve(self.repo.content,snap) if snap else {},resources=snap['resources'] if snap else {})
    def snapshot(self,account):
        with self.service.read_db() as db:
            db.execute('BEGIN')
            try:return self._state(db,account)[2]
            finally:db.rollback()
    def claim(self,account,body):
        if type(body) is not dict or set(body)!={'requestId','expectedRevision','taskId','reviewSha256'}:fail('INVALID_REQUEST')
        rid=request_uuid(body['requestId']);rev=revision(body['expectedRevision']);tid=body['taskId']
        if type(tid) is not str or body['reviewSha256']!=self.policy.sha:fail('STARTER_REVIEW_MISMATCH',409)
        digest=hashlib.sha256(canonical(body).encode()).hexdigest()
        with self.service.txn() as db:
            p,row,state=self._state(db,account)
            prior=db.execute(f'SELECT payload_hash,result_json FROM {CLAIM} WHERE player_id=? AND request_id=?',(p,rid)).fetchone()
            if prior:
                if prior[0]!=digest:fail('STARTER_REQUEST_REUSED',409)
                return json.loads(prior[1])
            task=next((t for t in state['tasks'] if t['id']==tid),None)
            if not task:fail('STARTER_TASK_UNKNOWN',404)
            if task['status']=='claimed':fail('STARTER_TASK_ALREADY_CLAIMED',409)
            if state['battleLocked']:fail('BATTLE_BUILD_LOCKED',409)
            if row['revision']!=rev:fail('CONFLICT_VERSION',409)
            if task['status']!='ready':fail('STARTER_TASK_NOT_READY',409)
            if rev>=MAX:fail('ASSET_REVISION_OVERFLOW',409)
            lines=[]
            for r in task['rewards']:
                if r['kind']=='equipmentGrant':lines.extend({'kind':'equipmentGrant','templateId':r['templateId'],'quality':r['quality']} for _ in range(r['quantity']))
                else:lines.append({'kind':r['kind'],'templateId':r['templateId'],'delta':r['quantity']})
            receipt=None
            if lines:
                l=self.preview.ledger
                receipt=l.apply_in_txn(db,account,operation='starter.claim',request_id=rid,source='starter.task',source_ref=tid,reason='starter.candidate',content_version=l.catalog.version,expected_revision=str(rev),lines=lines)
            else:db.execute('UPDATE player_state_head SET revision=revision+1,updated_at=? WHERE player_id=?',(self.service.now(),p))
            result=dict(requestId=rid,taskId=tid,reviewSha256=self.policy.sha,stateRevision=str(rev+1),assetReceipt=receipt,previewOnly=True,productionEnabled=False)
            db.execute(f'INSERT INTO {CLAIM} VALUES(?,?,?,?,?,?,?)',(p,tid,rid,digest,self.policy.sha,receipt['transactionId'] if receipt else None,canonical(result)))
            return result

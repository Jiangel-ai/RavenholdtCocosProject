"""Read-only A03-04 joint UI contract. All writes retain existing fortress routes."""
from .story_fortress_v1 import JointStoryFortressPreview
from ..online.fortress_repo import rules

PATH='/v1/preview/story-fortress-v1/snapshot'

class FortressClientPreview:
    def __init__(self, preview):
        if type(preview) is not JointStoryFortressPreview:
            raise ValueError('Joint preview required')
        self.preview=preview
        self.repo=preview.fortress
        self.service=preview.service

    def snapshot(self, account):
        with self.service.read_db() as db:
            db.execute('BEGIN')
            try:
                p=self.preview._player(db,account)['player_id']
                row=self.repo._player(db,account)
                self.repo.check_binding(db)
                now=self.service.now()
                unlocked=bool(row['fortress_unlocked'])
                c=self.repo.content
                snap=rules.advance_queue(self.repo._load(db,p),now) if unlocked else None
                if snap is not None:
                    # Read-only projection; refund is a quote at server time, never a promise.
                    for q in snap['buildQueue']:
                        if q['status']==0:
                            q['cancelRefundRate']=rules.refund_bp_of(c,q['startedAt'],now)/10000
                return dict(previewOnly=True,productionEnabled=False,realmId=self.service.realm.id,
                    playerId=str(p),profileCreatedAt=db.execute('SELECT created_at FROM player_profile WHERE player_id=?',(p,)).fetchone()[0],
                    jointManifestSha256=self.preview.manifest_sha,stateRevision=str(row['revision']),
                    contentVersion=c['version'],serverTime=now,unlocked=unlocked,
                    battleLocked=bool(db.execute("SELECT 1 FROM battle_session WHERE player_id=? AND status='active' AND expires_at>?",(p,now)).fetchone()),
                    snapshot=snap,resources=[{'id':r['id'],'name':r['name']} for r in c['resources']],
                    buildings=[{'id':b['id'],'name':b['name'],'maxLevel':b['maxLevel'],
                        'levels':[{'level':x['level'],'cost':x.get('cost',{}),'buildDurationSec':x.get('buildDurationSec',0)} for x in b['levels']]} for b in c['buildings']],
                    tech=[{k:n[k] for k in ('id','name','tier','requires','cost','researchDurationSec','effect')} for n in c['tech']['nodes']],
                    formationEnabled=False,
                    starterTasks=self.starter_state(db,account))
            finally: db.rollback()

    def starter_state(self,db,account):
        if not self.repo.starter:return None
        from .starter_tasks import StarterTasks
        return StarterTasks(self.preview)._state(db,account)[2]

"""A03-03 player-intent adapter, only on explicitly bound story reward preview.
No grant, price, arbitrary XP, or client identity inputs. No additional schema.
"""
from .ledger import fail
from ..battle.hero_session_lock_v1 import hero_active
from ..battle.story_reward_release_v1 import StoryRewardReleasePreview

PREFIX='/v1/preview/story-growth-v1'
ROUTES={('GET',PREFIX+'/snapshot'):'snapshot',('POST',PREFIX+'/intent'):'intent'}

class GrowthPreview:
    def __init__(self, preview):
        if not isinstance(preview, StoryRewardReleasePreview):
            raise ValueError('Dedicated reward preview required')
        self.preview=preview
        self.growth=preview.growth
        self.service=preview.service

    def snapshot(self, account):
        with self.growth.ledger._read() as db:
            player=self.preview._player(db,account)
            p=player['player_id']
            data=self.growth.snapshot_in_db(db,account)
            data.update(previewOnly=True,productionEnabled=False,
                rewardReleaseSha256=self.preview.reward_sha,
                playerId=str(p),
                profileCreatedAt=db.execute('SELECT created_at FROM player_profile WHERE player_id=?',(p,)).fetchone()[0],
                battleLocked=(hero_active(db,p,self.service.now()) or bool(db.execute("SELECT 1 FROM battle_session WHERE player_id=? AND status='active'",(p,)).fetchone())),
                items=[dict(r) for r in db.execute('SELECT item_id AS itemId,quantity FROM player_item WHERE player_id=? ORDER BY item_id',(p,))],
                heroCatalog=[{'templateId':k,'name':v['name'],'professionId':v['professionId']} for k,v in sorted(self.growth.hero_defs.items())],
                equipmentCatalog=[{'templateId':k,'name':v['name'],'professions':v['professions'],'slot':v['slot']} for k,v in sorted(self.growth.equip_defs.items())],
                essence={k:self.growth.essence[k] for k in ('id','xp')},
                fragments={k:self.growth.fragments[k] for k in ('id','costByCurrentStar')},
                enhancementEnabled=False)
            return data

    def intent(self,account,body):
        if set(body)!={'requestId','expectedRevision','command'}: fail('GROWTH_INVALID_COMMAND')
        with self.service.txn() as db:
            self.preview._player(db,account)
            return self.growth.apply_in_txn(db,account,request_id=body['requestId'],expected_revision=body['expectedRevision'],command=body['command'])

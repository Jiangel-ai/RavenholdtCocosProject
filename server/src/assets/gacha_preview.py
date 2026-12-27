"""A03 HTTP adapter for the explicit A06-04 local-test summon candidate."""
from .gacha import GachaService
from .ledger import fail

PREFIX='/v1/preview/gacha-v1'
ROUTES={
    ('GET',PREFIX+'/catalog'):'catalog',
    ('GET',PREFIX+'/snapshot'):'snapshot',
    ('POST',PREFIX+'/draw'):'draw',
    ('POST',PREFIX+'/receipt'):'receipt',
}

class GachaPreview:
    def __init__(self, battle_preview):
        gacha=getattr(battle_preview,'gacha',None)
        if not isinstance(gacha,GachaService):
            raise ValueError('Explicit local-test joint gacha candidate required')
        self.gacha=gacha

    def catalog(self, account):
        return self.gacha.catalog(account)

    def snapshot(self, account):
        return self.gacha.snapshot(account)

    def draw(self, account, body):
        if not isinstance(body,dict) or set(body)!={'requestId','expectedRevision','poolId','count'}:
            fail('GACHA_INVALID_REQUEST')
        return self.gacha.draw(account,request_id=body['requestId'],expected_revision=body['expectedRevision'],
                               pool_id=body['poolId'],count=body['count'])

    def receipt(self, account, body):
        if not isinstance(body,dict) or set(body)!={'requestId'}:
            fail('GACHA_INVALID_REQUEST')
        return self.gacha.receipt(account,body['requestId'])

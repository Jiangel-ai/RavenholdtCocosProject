from .gacha_r2 import GachaR2
from .ledger import fail
PREFIX='/v1/preview/gacha-r2'
ROUTES={('GET',PREFIX+'/snapshot'):'snapshot',('POST',PREFIX+'/intent'):'intent',('POST',PREFIX+'/receipt'):'receipt'}
class GachaR2Preview:
    def __init__(self,preview):
        self.gacha=preview.gacha
        if not isinstance(self.gacha,GachaR2):raise ValueError('Explicit R2 candidate required')
    def snapshot(self,account):return self.gacha.snapshot(account)
    def intent(self,account,body):return self.gacha.intent(account,body)
    def receipt(self,account,body):
        if not isinstance(body,dict) or set(body)!={'requestId'}:fail('GACHA_INVALID_REQUEST')
        return self.gacha.receipt(account,body['requestId'])

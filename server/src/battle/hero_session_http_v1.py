"""Explicit R2 local-test HTTP adapter. No settlement or caller-supplied stats."""
from .hero_session_v1 import HeroSessions
from ..assets.ledger import fail
PREFIX='/v1/preview/hero-battle-v1'
ROUTES={('POST',PREFIX+'/'+x):x for x in ('entry','action','resume','forfeit','settle','content','pve-entry','audit','progress')}
class HeroSessionHTTP:
    def __init__(self,preview):
        if not getattr(preview,'gacha_r2',False):raise ValueError('R2 required')
        self.sessions=HeroSessions(preview.gacha,preview.runtime)
    def dispatch(self,account,operation,body):
        fields={'progress':set(),'pve-entry':{'requestId','expectedRevision'},'audit':{'sessionId','buildSha256','packSha256','engineSha256','commands','clientResult','clientState'},'entry':{'requestId','expectedRevision'},'action':{'sessionId','sequence','command'},'resume':{'sessionId'},'forfeit':{'sessionId'},'settle':{'sessionId'},'content':{'sessionId'}}
        if operation not in fields or not isinstance(body,dict) or (set(body)!=fields[operation] and not (operation=="pve-entry" and fields[operation]<=set(body)<=fields[operation]|{"deployment","stageId"})):fail('INVALID_REQUEST')
        if operation=='progress':return self.sessions.progress(account)
        if operation in ('entry','pve-entry'):return self.sessions.entry(account,request_id=body['requestId'],expected_revision=body['expectedRevision'],mode='pve' if operation=='pve-entry' else 'online',deployment=body.get('deployment'),stage_id=body.get('stageId'))
        sid=body['sessionId']
        if not isinstance(sid,str) or not 1<=len(sid)<=128:fail('INVALID_REQUEST')
        if operation=='audit':return self.sessions.audit(account,sid,build_sha=body['buildSha256'],pack_sha=body['packSha256'],engine_sha=body['engineSha256'],commands=body['commands'],outcome=body['clientResult'],client_state=body['clientState'])
        if operation=='action':return self.sessions.action(account,sid,sequence=body['sequence'],command=body['command'])
        return getattr(self.sessions,operation)(account,sid)

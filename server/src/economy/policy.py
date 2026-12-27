"""A08 local-test-only, read-only reward planning contract; no grant or HTTP entrypoint."""
import json
import uuid
from pathlib import Path
from .audit import ROOT, build, canonical, digest, integer, AUTH, MAX

DATA = Path(__file__).with_name('data')


def load_verified(root=ROOT):
    report=json.loads((root/'server/src/economy/data/inventory.json').read_text(encoding='utf-8'))
    current=build(root)
    if current!=report: raise ValueError('ECONOMY_SOURCE_DRIFT')
    return current


def candidate_policy(report, authority):
    if authority['previewRewardPolicy']!='none' or authority['officialRewardIntegration']['enabled'] is not False:
        raise ValueError('ECONOMY_PREVIEW_BOUNDARY_CHANGED')
    result={'schemaVersion':1,'status':'unapproved_local_test_preview','productionEnabled':False,'mutationEnabled':False,
        'auditId':report['auditId'],'runtimeProfile':authority['runtimeProfile'],'engineSha256':authority['engineSha256'],'contentSha256':authority['contentSha256'],
        'rules':{sec['scenarioId']:{'nodeId':sec['id'],'victoryBaseXp':sec['authoredAccountXp']['base'],'firstClearBonusXp':sec['authoredAccountXp']['firstClear'],'defeatXp':0,'drawXp':0,'assetLines':[],'heroXp':None} for sec in report['story']['sections'] if sec['scenarioId']},
        'notes':['Victory only proposal for test modeling; legacy awards base even on defeat/draw. No production approval.','Repeat victory uses authored base; no automatic starting inventory or hero grants.','No permanent rewards in A02/A05 preview.','First clear eligibility must be read and committed atomically by A02/A06, independent of content release.']}
    result['policyId']='a08-preview-'+digest(canonical(result))[:24]
    return result


def load_policy(root=ROOT):
    report=load_verified(root)
    approved=json.loads((root/'server/src/economy/data/preview-policy.json').read_text(encoding='utf-8'))
    expected=candidate_policy(report,json.loads((root/AUTH).read_text(encoding='utf-8')))
    if approved!=expected: raise ValueError('ECONOMY_POLICY_DRIFT')
    return expected


def plan_story_preview(*,realm,environment,runtime_profile,engine_sha256,content_sha256,scenario_id,session_id,outcome,already_cleared,root=ROOT):
    """Trusted server/test caller only. Does not prove battle outcome or clear eligibility.
    Never pass client-supplied outcome/clear flags; never treat result as authorization.
    """
    if environment!='local-test' or realm not in ('cn','global'): raise ValueError('ECONOMY_PREVIEW_ONLY')
    policy=load_policy(root)
    if (runtime_profile,engine_sha256,content_sha256)!=(policy['runtimeProfile'],policy['engineSha256'],policy['contentSha256']): raise ValueError('ECONOMY_CONTENT_MISMATCH')
    if not isinstance(session_id,str) or str(uuid.UUID(session_id))!=session_id: raise ValueError('ECONOMY_INVALID_SESSION')
    if type(already_cleared) is not bool or outcome not in ('victory','defeat','draw'): raise ValueError('ECONOMY_INVALID_RESULT')
    rule=policy['rules'].get(scenario_id)
    if rule is None: raise ValueError('ECONOMY_SCENARIO_UNCONFIGURED')
    first=outcome=='victory' and not already_cleared
    xp=(rule['victoryBaseXp']+ (rule['firstClearBonusXp'] if first else 0)) if outcome=='victory' else rule[outcome+'Xp']
    return {'previewOnly':True,'mutationEnabled':False,'realm':realm,'policyId':policy['policyId'],'scenarioId':scenario_id,'nodeId':rule['nodeId'],'sessionId':session_id,'outcome':outcome,'firstClearCandidate':first,'accountXpPreview':integer(xp),'heroXpPreview':None,'assetLines':[], 'settlementKey':{'source':'story.battle','sourceRef':session_id},'firstClearKey':{'source':'story.first_clear','sourceRef':rule['nodeId']},'requiresAtomicEligibilityCheck':True}


def local_test_catalog(*,environment,root=ROOT):
    """A06 shape for isolated fixture verification only. Not a grant policy.
    Excludes fortress resources, unpriced channels, all heroes, legacy tokens and
    equipment with unresolved stats. No default to use at runtime.
    """
    if environment!='local-test': raise ValueError('ECONOMY_PREVIEW_ONLY')
    from server.src.assets.ledger import Catalog
    report=load_verified(root)
    return Catalog('a08-test-'+report['auditId'].split('-')[-1],{r['id']:'item' for r in report['resources'] if r['kind']=='item'},set(),{r['id']:set(r['implementedQualities']) for r in report['equipment']['templates'] if r['statsImplemented']})


def hero_xp_projection(level,xp,award,curve):
    """Pure projection, preserving existing max-level semantics. Not an award handler."""
    if not isinstance(curve,(list,tuple)) or not curve or len(curve)>1000: raise ValueError('invalid XP curve')
    for required in curve: integer(required,1)
    cap=len(curve)+1; integer(level,1,cap); integer(xp); integer(award)
    if level==cap:
        if xp!=0: raise ValueError('invalid max-level XP')
        return {'level':cap,'experience':0,'discardedXp':award}
    if xp>=curve[level-1] or xp+award>MAX: raise ValueError('invalid XP or overflow')
    remaining=xp+award
    while level<cap and remaining>=curve[level-1]:
        remaining-=curve[level-1];level+=1
    return {'level':level,'experience':0 if level==cap else remaining,'discardedXp':remaining if level==cap else 0}

#!/usr/bin/env python3
"""DEV1219: deterministic candidate roster, not a production registration or balance approval."""
import argparse, copy, hashlib, json, re
from pathlib import Path
import stage_dev1217_lab as prior
import import_dev1208 as importer
ROOT=Path(__file__).resolve().parents[3]
LAB=Path('tools/battle-assets/candidates/DEV1219-roster')
BASE=Path('tools/battle-assets/candidates')
PREFIX='rh.actor.'
def need(ok,msg):
    if not ok: raise ValueError(msg)
def load(p): return json.loads(p.read_text(encoding='utf-8'))
def digest(obj):return hashlib.sha256(json.dumps(obj,sort_keys=True,ensure_ascii=False,separators=(',',':')).encode()).hexdigest()
def write(p,obj):p.parent.mkdir(parents=True,exist_ok=True);p.write_text(json.dumps(obj,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
def build(root):
    # Existing stage contracts also protect the source and skill director integration.
    prior.overlay(root)
    plan=load(root/BASE/'DEV1216-lab/role_plan.json');old=load(root/BASE/'DEV1216-lab/battle_pack.json');skills=load(root/BASE/'DEV1217-lab/skill_plan.json');story=load(root/BASE/'DEV1217-lab/story_scenes.json')
    reg,files=importer.contract(root)
    for rel,h in files.items():need(importer.sha(importer.safe(root/'assets/resources',rel))==h,'asset changed: '+rel)
    packs={p.name:load(p) for p in sorted((root/'assets/resources/v11packs').glob('*.json'))}
    existing={u['id'] for p in packs.values() for u in p['units']}
    units={u['id']:u for u in old['units']};res={a['actor']:a for a in reg['actors']};bindings={b['actorId']:b for b in plan['previewBindings']}
    idmap={a['candidateTemplateId']:PREFIX+a['actorId'] for a in plan['actors'] if a['useProposal']=='battle_candidate'}
    need(len(idmap)==26 and len(set(idmap.values()))==26 and not existing.intersection(idmap.values()),'template collision')
    need(set(units)==set(idmap) and set(skills['bindings'])==set(idmap),'unit/motion identity mismatch')
    rows=[];newpack=copy.deepcopy(old);newpack['contentVersion']='dev1219-candidate-only'
    for u in newpack['units']:u['id']=idmap[u['id']]
    for s in newpack['scenarios']:
        for u in s['units']:
            prev=u['templateId'];u['templateId']=idmap[prev];need(u['instanceId'].startswith(prev+'.'),'instance mismatch');u['instanceId']=idmap[prev]+u['instanceId'][len(prev):]
    newunits={u['id']:u for u in newpack['units']}
    motionmap={idmap[k]:v for k,v in skills['bindings'].items()}
    for a in plan['actors']:
        aid=a['actorId'];r=res[aid];battle=a['useProposal']=='battle_candidate';tid=idmap[a['candidateTemplateId']] if battle else None
        need(a['name']==r['name'],'name mismatch '+aid)
        scenes=[s['id'] for s in story['scenes'] if any(c['characterId']==aid for l in s['lines'] for c in l['cast'])]
        u=newunits[tid] if battle else None;motion=motionmap[tid] if battle else {}
        if battle:
            need(u['name']==a['name'] and set(motion)==set(u['skillIds']),'definition/motion mismatch '+aid)
            need(bindings[aid]['templateId']==a['candidateTemplateId'],'preview mapping mismatch')
        entry={'number':a['number'],'actorId':aid,'name':a['name'],'visualRole':a['visualRole'],'useProposal':a['useProposal'],'conceptStatus':a['conceptStatus'],'formalTemplateId':None,'proposedTemplateId':tid,'previousReviewTemplateId':a.get('candidateTemplateId'),'unitDefinition':u,'skillMotions':motion,'previewFacing':bindings[aid]['initialFacing'] if battle else None,'battleScenarios':a.get('scenarioIds',[]),'storyScenes':scenes,'resources':{k:r[k] for k in ('model','static','portrait','avatar','parts','motions','frames','files')},'approvalStatus':'pending'}
        entry['contractSha256']=digest(entry);rows.append(entry)
    need(len(rows)==28 and len({r['actorId'] for r in rows})==28 and sum(len(r['skillMotions']) for r in rows)==78,'roster totals')
    roster={'version':'DEV1219','baseline':'DEV1217','skippedVersions':['DEV1218'],'releaseAllowed':False,'sourcePack':plan['sourcePack'],'sourcePackSha256':plan['sourceSHA256'],'authorityPackHashes':{p.name:importer.sha(p) for p in sorted((root/'assets/resources/v11packs').glob('*.json'))},'actors':rows,'previewBindings':[{'templateId':r['proposedTemplateId'],'actorId':r['actorId'],'initialFacing':r['previewFacing']} for r in rows if r['proposedTemplateId']],'skillBindings':motionmap,'totals':{'actors':28,'battleCandidates':26,'storyCandidates':2,'skillPairs':78,'scenarios':7,'resources':len(files),'formalBindings':0}}
    approval={'version':'DEV1219','rosterSha256':digest(roster),'releaseAllowed':False,'actors':[{'actorId':r['actorId'],'contractSha256':r['contractSha256'],'proposedTemplateId':r['proposedTemplateId'],'decision':'pending','reviewer':None,'authorityEvidence':None,'nativeEvidence':None,'visualEvidence':None,'conceptApproved':None,'useApproved':None,'balanceApproved':None,'initialFacing':None,'deathGroundingApproved':None} for r in rows]}
    return roster,newpack,approval

def review_packet(roster,decisions):
    need(decisions['rosterSha256']==digest(roster) and decisions['releaseAllowed'] is False,'stale or invalid review packet')
    rows={r['actorId']:r for r in roster['actors']};seen=set();out=[]
    for d in decisions['actors']:
        aid=d['actorId'];need(aid in rows and aid not in seen,'duplicate/unknown actor');seen.add(aid);r=rows[aid]
        need(d['contractSha256']==r['contractSha256'] and d['proposedTemplateId']==r['proposedTemplateId'],'stale actor contract '+aid)
        need(d['decision'] in ('pending','reject','accept_for_review'),'invalid decision')
        missing=[]
        if d['decision']=='accept_for_review':
            fields=['reviewer','nativeEvidence','visualEvidence']+(['authorityEvidence'] if r['proposedTemplateId'] else [])
            missing += [k for k in fields if not isinstance(d.get(k),str) or not d[k].strip()]
            missing += [k for k in ('conceptApproved','useApproved') if d.get(k) is not True]
            if r['proposedTemplateId']:
                if d.get('balanceApproved') is not True:missing.append('balanceApproved')
                if type(d.get('initialFacing')) is not int or d['initialFacing'] not in (-1,1):missing.append('initialFacing')
        out.append({'actorId':aid,'decision':d['decision'],'missing':missing,'submittedForHumanReview':d['decision']=='accept_for_review' and not missing,'formalBindingEligible':False})
    need(seen==set(rows),'incomplete actor decisions')
    return {'version':'DEV1219','releaseAllowed':False,'note':'Evidence references are not verified by this tool. No automatic approval or registration.','actors':out,'submitted':sum(r['submittedForHumanReview'] for r in out),'formalBindings':[]}

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--project',type=Path,default=ROOT);p.add_argument('--check',action='store_true');p.add_argument('--decisions',type=Path);a=p.parse_args();root=a.project.resolve();roster,pack,approval=build(root);out=root/LAB
    if a.decisions:print(json.dumps(review_packet(roster,load(a.decisions)),ensure_ascii=False,indent=2));return
    for name,obj in [('roster.json',roster),('candidate_pack.json',pack),('approval_template.json',approval)]:
        if a.check:need(load(out/name)==obj,'generated artifact mismatch '+name)
        else:write(out/name,obj)
    print(json.dumps(roster['totals'],ensure_ascii=False))
if __name__=='__main__':main()

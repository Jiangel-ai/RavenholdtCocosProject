#!/usr/bin/env python3
"""Read-only authority identity ledger and fail-closed registration preflight."""
import argparse,json,hashlib
from pathlib import Path
import import_dev1208 as old

def digest(obj):
    return hashlib.sha256(json.dumps(obj,sort_keys=True,ensure_ascii=False,separators=(',',':')).encode()).hexdigest()

def inventory(root):
    units={}; packs={}
    for p in sorted((root/'assets/resources/v11packs').glob('*.json')):
        data=old.read(p); packs[p.name]=old.sha(p); seen=set()
        for u in data['units']:
            tid=u['id']; old.need(tid not in seen,'duplicate unit in '+p.name); seen.add(tid)
            units.setdefault(tid,[]).append({'pack':p.name,'name':u.get('name',''),'profession':u.get('professionId'),'definitionSha256':digest(u),'fields':sorted(u)})
    return packs,units

def audit(root,approval=None):
    base=old.audit(root,approval); packs,units=inventory(root)
    catalog=old.read(root/'tools/battle-assets/characters/catalog.json')['actors']; by={a['id']:a for a in catalog}
    old.need(len(by)==28 and set(by)=={a['actor'] for a in base['actors']},'catalog mismatch')
    rows=[]
    for a in base['actors']:
        c=by[a['actor']]; tid=a['templateId']; reasons=list(a['blockers'])
        # No existing ID can be repurposed simply by marking approval flags.
        if tid is not None:
            entries=units.get(tid,[])
            if not entries or any(e['name']!=c['name'] for e in entries): reasons.append('identity_name_not_exact')
            if c['conceptReview']!='approved': reasons.append('catalog_concept_pending')
            if len({e['definitionSha256'] for e in entries})>1: reasons.append('cross_pack_definition_conflict')
        # Native render evidence is unavailable to this read-only tool. Never emit executable bindings.
        reasons.append('native_render_and_authority_signoff_required')
        rows.append({**a,'visualRole':c['visualRole'],'blockers':sorted(set(reasons)), 'bindingEligible':False})
    return {'version':'DEV1209','packHashes':packs,'units':[{'id':k,'occurrences':v,'definitionVariants':len({x['definitionSha256'] for x in v})} for k,v in sorted(units.items())], 'actors':rows,'rawVerified':base['rawVerified'],'metadataVerified':base['metadataVerified'],'bindingCandidates':[],'nativeRenderVerified':False,'note':'Read-only identity and definition inventory; no authority creation, approval or binding application.'}

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--project',type=Path,default=old.ROOT);p.add_argument('--approval',type=Path);a=p.parse_args();print(json.dumps(audit(a.project.resolve(),a.approval),ensure_ascii=False,indent=2))
if __name__=='__main__':main()

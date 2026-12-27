#!/usr/bin/env python3
"""Read-only native import preflight; --prepare writes ONLY isolated review artifacts and smoke contract.
No metadata generation, runtime registration, or authority publication. Run with Creator closed.
"""
import argparse, json, hashlib, uuid, re
from collections import Counter
from pathlib import Path
from PIL import Image
import import_dev1208 as base
import audit_dev1209 as authority
ROOT=base.ROOT
OUT='tools/battle-assets/candidates/DEV1215-native'
CONTRACT='assets/scripts/BattleView/presentation/Dev1215ReviewData.ts'
MOTIONS='idle move attack attack_heavy cast hit hit_heavy displaced guard reaction heal status death spawn withdraw interact'.split()
def write(p,data):
    p.parent.mkdir(parents=True,exist_ok=True);p.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
def meta_index(root):
    metas={}; counts=Counter(); invalid=[]
    for p in sorted((root/'assets').rglob('*.meta')):
        try:
            v=base.read(p); subs=v.get('subMetas',{}); assert isinstance(subs,dict)
            entries=[v,*subs.values()]; assert all(isinstance(x,dict) and isinstance(x.get('uuid'),str) for x in entries)
            metas[p]=v;counts.update(x['uuid'] for x in entries)
        except (ValueError,TypeError,AttributeError,AssertionError): invalid.append(p.relative_to(root).as_posix())
    return metas,counts,invalid

def inspect_meta(p,kind,dim,metas,counts):
    mp=p.with_name(p.name+'.meta'); v=metas.get(mp)
    if v is None:return ['metadata_invalid' if mp.exists() else 'metadata_missing']
    errors=[]; u=v.get('uuid','')
    try: uuid.UUID(u)
    except (ValueError,TypeError,AttributeError): errors.append('uuid_invalid')
    if counts[u]!=1:errors.append('uuid_collision')
    if v.get('imported') is not True:errors.append('not_imported')
    if v.get('importer')!=kind:errors.append('importer_mismatch')
    if kind=='image':
        subs=v.get('subMetas',{}); frames=[x for x in subs.values() if x.get('name')=='spriteFrame' and x.get('importer')=='sprite-frame']
        if len(frames)!=1:errors.append('sprite_frame_missing_or_ambiguous')
        else:
            f=frames[0]; fu=f.get('uuid',''); d=f.get('userData',{})
            if f.get('imported') is not True or not fu.startswith(u+'@') or counts[fu]!=1:errors.append('sprite_frame_uuid_or_import_invalid')
            if not isinstance(d,dict) or (d.get('rawWidth'),d.get('rawHeight'))!=tuple(dim):errors.append('sprite_frame_source_size_mismatch')
    return errors

def inspect(root):
    manifest,files=base.contract(root);metas,counts,invalid=meta_index(root); catalog={x['id']:x for x in base.read(root/'tools/battle-assets/characters/catalog.json')['actors']}
    packs,units=authority.inventory(root); rows=[]; contract=[]; resource=root/'assets/resources'
    for a in manifest['actors']:
        dim={}; records=[]; actor=a['actor']; rigpath=base.safe(resource,a['model']); rig=base.read(rigpath)
        slots=rig['slots']; motions=rig['animations'];base.need(rig['hero']==actor and rig['version']==1 and len(slots)==a['parts'] and set(motions)==set(MOTIONS),'rig contract '+actor)
        base.need(sum(len(x['frames']) for x in motions.values())==a['frames'],'frame count '+actor)
        partfiles={a['model'].removesuffix('rig.json')+s['name']+'.png' for s in slots};base.need(partfiles|{a[k] for k in ('model','static','avatar','portrait')}==set(a['files']),'part contract '+actor)
        for rel,h in sorted(a['files'].items()):
            p=base.safe(resource,rel); good=p.is_file() and base.sha(p)==h; png=rel.endswith('.png'); size=None; alpha=None
            if good and png:
                with Image.open(p) as im:
                    im.load();base.need(im.format=='PNG' and im.mode=='RGBA','RGBA required '+rel);size=list(im.size);alpha=im.getchannel('A').getbbox();base.need(alpha is not None,'empty image '+rel);dim[rel]=size
            errors=inspect_meta(p,'image' if png else 'json',size or [],metas,counts) if good else ['raw_missing_or_changed']
            records.append({'path':rel,'sha256':h,'rawVerified':good,'size':size,'alphaBounds':list(alpha) if alpha else None,'metadataIssues':errors})
        exact=[{'id':tid,'packs':[e['pack'] for e in occ]} for tid,occ in units.items() if all(e['name']==a['name'] for e in occ)]
        rows.append({'actor':actor,'number':a['number'],'name':a['name'],'visualRole':catalog[actor]['visualRole'],'conceptReview':a['conceptReview'],'rawVerified':sum(r['rawVerified'] for r in records),'expected':len(records),'metadataVerified':sum(not r['metadataIssues'] for r in records),'authorityExactMatches':exact,'resources':records,'visualReview':'pending','nativeReview':'not_run','formalBinding':False})
        contract.append({'id':actor,'name':a['name'],'model':a['model'].removesuffix('/rig.json'),'parts':[[s['name'],*dim.get(a['model'].removesuffix('rig.json')+s['name']+'.png',[0,0])] for s in slots],'images':[[a[k].removesuffix('.png'),*dim.get(a[k],[0,0])] for k in ('static','avatar','portrait')],'rigSha256':a['files'][a['model']]})
    allrecords=[r for a in rows for r in a['resources']]; result={'version':'DEV1215','projectCreatorVersion':base.read(root/'project.json')['version'],'rawVerified':sum(r['rawVerified'] for r in allrecords),'pngVerified':sum(r['size'] is not None for r in allrecords),'metadataVerified':sum(not r['metadataIssues'] for r in allrecords),'invalidExistingMetadata':invalid,'duplicateUUIDs':sorted(k for k,v in counts.items() if v>1),'packHashes':packs,'actors':rows,'nativeRenderVerified':False,'bindingCandidates':[]}
    return result,contract

def prepare(root,result,contract):
    base.need(result['rawVerified']==601 and result['pngVerified']==573,'raw resources incomplete')
    out=root/OUT;out.mkdir(parents=True,exist_ok=True);write(out/'preflight.json',result)
    digest=authority.digest(contract)
    (root/CONTRACT).write_text('// Generated by prepare_dev1215_native.py; review only.\nexport const REVIEW_CONTRACT_SHA = '+json.dumps(digest)+';\nexport const REVIEW_ACTORS: readonly ReviewActor[] = '+json.dumps(contract,ensure_ascii=False,separators=(',',':'))+';\nexport interface ReviewActor { id:string; name:string; model:string; parts: [string,number,number][]; images:[string,number,number][]; rigSha256:string; }\n',encoding='utf8')
    rows=[]
    for a in result['actors']:
        rows.append({'actorId':a['actor'],'name':a['name'],'visualRole':a['visualRole'],'conceptStatus':a['conceptReview'],'suggestedUse':'story_display_candidate' if a['actor'] in ('serin','severin') else 'undecided','confirmedUse':None,'targetPack':None,'unitDefinition':None,'authorityEvidence':None,'visualEvidence':None,'nativeEvidence':None,'initialFacing':None,'deathGroundingApproved':None,'reviewer':None,'decision':'pending'})
    write(out/'review_intake.json',{'version':'DEV1215','contractSha256':digest,'note':'Non-publishable intake. suggestedUse is not approval; use UnitDefinitionV11 and existing validators for any later battle definition. All approvals remain pending.','actors':rows})

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--project',type=Path,default=ROOT);p.add_argument('--prepare',action='store_true');args=p.parse_args();root=args.project.resolve(); result,contract=inspect(root)
    if args.prepare:prepare(root,result,contract)
    print(json.dumps({k:v for k,v in result.items() if k!='actors'},ensure_ascii=False,indent=2))
if __name__=='__main__':main()

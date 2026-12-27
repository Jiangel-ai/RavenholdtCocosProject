#!/usr/bin/env python3
"""Build import-ready payload OUTSIDE assets; never set approval, bind authority or forge Creator meta."""
import argparse, hashlib, json, math, shutil, tempfile
from pathlib import Path
from stage_skin_upgrade import read, write, sha, tree_hashes, require
HERE=Path(__file__).resolve().parent; ROOT=HERE.parents[2]; REVIEW=HERE.parent/'candidates/DEV1206-review'
MOTIONS=set('idle move attack attack_heavy cast hit hit_heavy displaced guard reaction heal status death spawn withdraw interact'.split())

def template_inventory():
    result={}
    for p in sorted((ROOT/'assets/resources/v11packs').glob('*.json')):
        units=read(p)['units']; result[p.name]=[{'id':u['id'],'name':u.get('name','')} for u in units]
    return result

def validate_rig(r, actor):
    require(r['version']==1 and r['hero']==actor and 1<=len(r['slots'])<=32,'rig identity/slots')
    names=[s['name'] for s in r['slots']]
    require(len(set(names))==len(names) and all(s['name'].isascii() and s['name'].replace('_','').isalnum() and all(math.isfinite(s[k]) and 0<s[k]<512 for k in ('width','height')) for s in r['slots']),'slot invalid')
    require(set(r['animations'])==MOTIONS,'motion set')
    for a in r['animations'].values():
        require(0<a['duration']<=5 and 2<=len(a['frames'])<=400 and all(len(f)==len(names)*5 and all(math.isfinite(v) for v in f) for f in a['frames']),'frame invalid')
    return names

def stage(output, use_prior=False):
    output=Path(output).resolve();require(not output.exists() and output.parent.is_dir() and not output.is_relative_to(ROOT),'output must be new, outside project')
    idx=read(REVIEW/'resource_inventory.json'); swaps=read(REVIEW/'replacement_readiness.json')['replacements']; old={s['actor']:s for s in swaps}; require(len(idx['actors'])==28 and sha(HERE/'catalog.json')==idx['baseCatalogSHA256'],'catalog changed')
    for s in swaps:
        require(tree_hashes(ROOT/s['priorPath'])==s['priorFiles'] and tree_hashes(ROOT/s['candidatePath'])==s['candidateFiles'],'replacement hashes changed')
    units=template_inventory(); ids={u['id'] for pack in units.values() for u in pack}; rows=[]; payload_count=0
    with tempfile.TemporaryDirectory(prefix='.dev1207-',dir=output.parent) as temp:
        dest=Path(temp)/'payload';dest.mkdir()
        for a in idx['actors']:
            actor=a['actor']; require(a['runtime']=='unregistered' and a['templateId'] is None,'unexpected registration')
            selected=ROOT/a['path'];require(sha(selected/'portrait_source.png')==a['portraitSourceSHA256'] and sha(selected/'rig_draft/motions.json')==a['motionSourceSHA256'],'source hash changed')
            prior=old.get(actor); source=ROOT/prior['priorPath'] if use_prior and prior else selected
            d=source/'rig_draft'; rig=read(d/'rig.json'); names=validate_rig(rig,actor)
            require(len(names)==a['parts'] and sum(len(x['frames']) for x in rig['animations'].values())==a['frames'],'inventory mismatch')
            rel='ravenholdt/battle-cutout-characters/'+actor; static='ravenholdt/battle-art/actor/'+actor+'.png'; portrait='ravenholdt/portraits/'+actor+'.png'; avatar='ravenholdt/character-avatars/'+actor+'.png'
            files={rel+'/rig.json':d/'rig.json',**{rel+'/'+n+'.png':d/(n+'.png') for n in names},static:source/'battle_static.png',portrait:source/'portrait.png',avatar:source/'avatar.png'}
            hashes={}
            for path,src in files.items():
                require(not (ROOT/'assets/resources'/path).exists() and not (ROOT/'assets/resources'/(path+'.meta')).exists(),'existing resource collision '+path)
                target=dest/'resources'/path;target.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(src,target);hashes[path]=sha(target);require(hashes[path]==sha(src),'copy mismatch')
            payload_count+=len(files)
            rows.append(dict(actor=actor,number=a['number'],name=a['name'],conceptReview=a['conceptReview'],visualReview='pending',creatorImport='pending',templateId=None,exactIdMatches=sorted(i for i in ids if i==actor or i=='rh.'+actor),source=source.relative_to(ROOT).as_posix(),selectedVariant='prior' if use_prior and prior else 'hd',model=rel+'/rig.json',static=static,portrait=portrait,avatar=avatar,parts=len(names),motions=a['motions'],frames=a['frames'],files=hashes,registered=False))
        manifest=dict(version='DEV1207',baseline='DEV1206',status='import_payload_only_not_registered',variant='prior' if use_prior else 'hd',actors=rows,authorityTemplates=units,totals=dict(actors=len(rows),files=payload_count,parts=sum(a['parts'] for a in rows),motions=sum(a['motions'] for a in rows),frames=sum(a['frames'] for a in rows),registered=0),rollback='Rebuild with --prior to restore the two prior variants in a separate directory; original sources unchanged. No existing assets overwritten.')
        write(dest/'registration_manifest.json',manifest)
        (dest/'README.txt').write_text('DEV1207 import payload ONLY. Do not copy over existing assets. After visual and authority ID approval, import selected files via Creator from resources/ into assets/resources/. Creator must generate real .meta files. Explicitly configure NEW_ACTOR_ART_BINDINGS in GothicBattleArt.ts only after import. No authority changes. Rebuild --prior in a new directory for the two previous art variants.\n',encoding='utf8')
        dest.rename(output)
    return manifest
if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('output',type=Path);p.add_argument('--prior',action='store_true');a=p.parse_args();print(json.dumps(stage(a.output,a.prior)['totals']))

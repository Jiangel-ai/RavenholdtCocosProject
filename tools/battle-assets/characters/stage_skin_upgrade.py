#!/usr/bin/env python3
"""Build a replacement OFFLINE skin in isolation; never overwrite the current draft.
Caller supplies genuine independent RGBA art, measured geometry, separated PNGs and
coverage report. Output is a review candidate, not a runtime binding or approval.
"""
import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent

def read(p):
    return json.loads(p.read_text(encoding='utf8'))

def write(p, obj):
    p.write_text(json.dumps(obj, ensure_ascii=False, indent=2) + '\n', encoding='utf8')

def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()

def tree_hashes(path):
    return {p.relative_to(path).as_posix(): sha(p) for p in sorted(path.rglob('*')) if p.is_file() and '__pycache__' not in p.parts}

def require(ok, message):
    if not ok:
        raise ValueError(message)

def stage(actor, source, geometry, parts, part_review, foot_x, avatar_box, output, description):
    """Preserve donor, slot identities, current draft and catalog; publish only after validation."""
    require(re.fullmatch('[a-z][a-z0-9_]*', actor), 'invalid actor id')
    source, geometry, parts, part_review, output = map(lambda p: Path(p).resolve(), (source, geometry, parts, part_review, output))
    require(not output.exists() and output.parent.is_dir(), 'output must be a new directory')
    require(not output.is_relative_to(HERE.parents[2]), 'candidate output must be outside the project')
    require(description.strip(), 'source description required')
    catalog = read(HERE/'catalog.json')
    row = next((r for r in catalog['actors'] if r['id']==actor), None)
    require(row and (row['conceptReview'],row['static'],row['rig'],row['runtime'],row['templateId']) == ('approved','prepared','draft','unregistered',None), 'target must be an existing approved offline draft')
    old = HERE/actor; old_hashes=tree_hashes(old); catalog_hash=sha(HERE/'catalog.json')
    prior = read(old/'rig_draft/review.json')
    require(prior.get('animationReuse')=='exact', 'target must have an exact donor')
    old_actor=read(old/'rig_draft/motions.json')['actors'][0]
    g=read(geometry); names={s['name'] for s in g['slots']}
    require({(s['name'],s['bone']) for s in g['slots']}=={(s['name'],s['bone']) for s in old_actor['slots']}, 'existing slot identities and attachment bones must be preserved')
    require({p.stem for p in parts.glob('*.png')}==names, 'part PNG set mismatch')
    with Image.open(source) as im:
        require(im.format=='PNG' and im.mode=='RGBA' and im.size==(1024,1536), 'independent 1024x1536 RGBA PNG required')
        pixels=np.asarray(im)
        visible=int((pixels[:,:,3]>3).sum())
        with Image.open(old/'portrait_source.png') as previous:
            require(not np.array_equal(pixels,np.asarray(previous)), 'source pixels unchanged')
    report=read(part_review)
    require(report.get('sourceCanvas')==[1024,1536] and report.get('sourceVisiblePixels')==visible and visible>0, 'coverage report/source mismatch')
    require(report.get('sourceCoverage')=='all_visible_pixels_assigned_before_overlap_fill' and report.get('unassignedVisiblePixels')==0, 'incomplete coverage report')
    require(set(report['ownedPixels'])==set(report['approximateFillPixels'])==names and all(type(v)==int and v>=0 for v in [*report['ownedPixels'].values(),*report['approximateFillPixels'].values()]) and sum(report['ownedPixels'].values())==visible, 'coverage counts/slot mismatch')
    # Stage only in a temporary copy of the existing tooling. No current paths are renamed.
    with tempfile.TemporaryDirectory(prefix='skin-upgrade-') as tmp, tempfile.TemporaryDirectory(prefix='.skin-candidate-',dir=output.parent) as publish:
        workspace=Path(tmp)/'battle-assets'; shutil.copytree(HERE.parent,workspace,ignore=shutil.ignore_patterns('__pycache__'))
        h=workspace/'characters'; shutil.rmtree(h/actor)
        reset=read(h/'catalog.json'); target=next(r for r in reset['actors'] if r['id']==actor);target.update(static='missing',rig='missing');write(h/'catalog.json',reset)
        def run(name,*args):
            subprocess.run([sys.executable,str(h/name),*map(str,args)],check=True,env={**os.environ,'PYTHONDONTWRITEBYTECODE':'1','OPENBLAS_NUM_THREADS':'1'},stdout=subprocess.DEVNULL)
        run('prepare_static.py',source,'--actor',actor,'--foot-x',foot_x,'--avatar-box',*avatar_box)
        p=h/actor;shutil.copyfile(source,p/'portrait_source.png');manifest=read(p/'static_manifest.json')
        next(f for f in manifest['files'] if f['file']==actor+'/portrait_source.png')['sha256']=sha(source);write(p/'static_manifest.json',manifest)
        write(p/'concept_provenance.json',dict(kind='independent_full_body_declared_by_producer',originalSize=[1024,1536],sourceSHA256=sha(source),artReview='pending',description=description,roleApproval='existing catalog identity; replacement design unreviewed',limitations='Canvas and alpha checked; native visual quality and independence require human review.'))
        run('reuse_rig.py','--actor',actor,'--donor',prior['donor'],'--geometry',geometry,'--parts',parts)
        d=p/'rig_draft';write(d/'part_review.json',report);candidate=read(d/'motions.json')['actors'][0];review=read(d/'review.json')
        require(candidate['animations']==old_actor['animations'] and review['donorAnimationSHA256']==prior['donorAnimationSHA256'], 'existing animation tracks changed')
        require(review['frames']==prior['frames'], 'sample count changed')
        # Run the complete existing catalog validator in the isolated workspace.
        result_path=Path(tmp)/'validation.json';run('check.py','--report',result_path)
        result=read(result_path);metrics=next(x for x in result['drafts'] if x['id']==actor)
        require(tree_hashes(old)==old_hashes and sha(HERE/'catalog.json')==catalog_hash, 'current inputs changed during staging')
        root=Path(publish)/'candidate';root.mkdir();shutil.copytree(p,root/actor)
        next_row=next(r for r in read(h/'catalog.json')['actors'] if r['id']==actor);next_row['notes']='候选独立美术升级；原动作完整复用；待视觉审核，未正式注册'
        write(root/'catalog_row.json',next_row)
        write(root/'upgrade_manifest.json',dict(status='offline_candidate_not_applied',actor=actor,donor=prior['donor'],animationSHA256=review['donorAnimationSHA256'],baseCatalogSHA256=catalog_hash,baseFiles=old_hashes,candidateFiles=tree_hashes(root/actor),obsoleteFiles=sorted(set(old_hashes)-set(tree_hashes(root/actor))),metrics=metrics,artReview='pending',runtime='unregistered'))
        root.rename(output)
    return read(output/'upgrade_manifest.json')

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--actor',required=True);p.add_argument('--source',required=True,type=Path);p.add_argument('--geometry',required=True,type=Path);p.add_argument('--parts',required=True,type=Path);p.add_argument('--part-review',required=True,type=Path);p.add_argument('--foot-x',required=True,type=int);p.add_argument('--avatar-box',required=True,type=int,nargs=4);p.add_argument('--output',required=True,type=Path);p.add_argument('--description',required=True)
    a=p.parse_args();stage(a.actor,a.source,a.geometry,a.parts,a.part_review,a.foot_x,a.avatar_box,a.output,a.description)

#!/usr/bin/env python3
"""Stage the proposed stable IDs in an isolated DEV1217-based review copy."""
import argparse, json, shutil, tempfile
from pathlib import Path
import build_dev1219_roster as roster
import stage_dev1217_lab as prior
import stage_dev1216_lab as first
ROOT=roster.ROOT
MARKER=Path('DEV1219_REVIEW_ONLY.txt')
def stage(root,dest):
    root=root.resolve();dest=dest.resolve()
    roster.need(not dest.exists() and root!=dest and root not in dest.parents and dest not in root.parents,'destination must be new and separate')
    roster.need(not any((root/p).exists() for p in (first.COMP,first.PACK,first.MARKER,prior.DATA,prior.STORY,prior.MARKER,MARKER)),'source already staged')
    data,pack,approval=roster.build(root)
    for name,obj in [('roster.json',data),('candidate_pack.json',pack),('approval_template.json',approval)]:roster.need(roster.load(root/roster.LAB/name)==obj,'candidate drift '+name)
    overlay=prior.overlay(root)
    ids={r['previousReviewTemplateId']:r['proposedTemplateId'] for r in data['actors'] if r['proposedTemplateId']}
    for path in (first.ART,prior.DATA):
        text=overlay[path].decode()
        for old,new in ids.items():text=text.replace('"'+old+'"','"'+new+'"')
        if path==first.ART:text=prior.once(text,'base.startsWith("review.dev1216.")','base.startsWith("rh.actor.")')
        overlay[path]=text.encode()
    overlay[first.PACK]=(json.dumps(pack,ensure_ascii=False,indent=2)+'\n').encode()
    overlay[MARKER]='DEV1219 stable-ID candidate; not approved, no production deployment. Delete copy to roll back.\n'.encode()
    dest.parent.mkdir(parents=True,exist_ok=True);tmp=Path(tempfile.mkdtemp(prefix='.dev1219-',dir=dest.parent));work=tmp/'project'
    try:
        def ignore(path,names):
            p=Path(path);return [n for n in names if n=='__pycache__' or (p==root and n in {'.git','library','temp','build','local','logs'}) or (p==root/'tests' and n.startswith('.build'))]
        shutil.copytree(root,work,ignore=ignore)
        for path,b in overlay.items():
            target=work/path;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(b)
        roster.need(not dest.exists(),'destination appeared');work.rename(dest)
    finally:shutil.rmtree(tmp,ignore_errors=True)
    print('DEV1219 REVIEW ONLY:',dest)
if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--project',type=Path,default=ROOT);p.add_argument('--dest',type=Path,required=True);a=p.parse_args();stage(a.project,a.dest)

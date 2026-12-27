#!/usr/bin/env python3
"""Create the last, disposable art/motion/UI review project; no numeric or authority edits."""
import argparse, hashlib, json, shutil, tempfile
from pathlib import Path
import stage_dev1219_lab as prior
ROOT=Path(__file__).resolve().parents[3]
LAB=Path('tools/battle-assets/candidates/DEV1220-final')
P=Path('assets/scripts/BattleView/presentation')
MARKER=Path('DEV1220_REVIEW_ONLY.txt')
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def once(s,a,b):
    if s.count(a)!=1:raise ValueError('DEV1220 source signature mismatch: '+a)
    return s.replace(a,b)
def stage(root,dest,grounding=False):
    root=root.resolve();dest=dest.resolve()
    if dest.exists() or root==dest or root in dest.parents or dest in root.parents:raise ValueError('destination must be new and separate')
    if (root/MARKER).exists():raise ValueError('cannot stage an already staged project')
    contract=json.loads((root/LAB/'stage_contract.json').read_text(encoding='utf-8'))
    for p,h in contract['inputHashes'].items():
        if sha(root/p)!=h:raise ValueError('DEV1220 input changed: '+p)
    dest.parent.mkdir(parents=True,exist_ok=True);tmp=Path(tempfile.mkdtemp(prefix='.dev1220-',dir=dest.parent));work=tmp/'project'
    try:
        prior.stage(root,work)
        for name in ['Dev1220ActorInspector','Dev1220ReviewHub']:
            (work/P/(name+'.ts')).write_bytes((root/LAB/(name+'.ts.txt')).read_bytes())
        (work/P/'Dev1220ReviewOptions.ts').write_text('export const DEV1220_GROUNDING_PREVIEW = '+str(bool(grounding)).lower()+';\n',encoding='utf-8')
        renderer=work/P/'CocosBattleCutout.ts';s=renderer.read_text(encoding='utf-8')
        s=once(s,'    /** Event progress drives action poses;', '    /** Isolated DEV1220 inspector: seek every motion, including idle, without authority callbacks. */\n    seekReviewProgress(progress:number):void{if(Number.isFinite(progress))this.pose(Math.max(0,Math.min(1,progress)));}\n    /** Event progress drives action poses;');renderer.write_text(s,encoding='utf-8')
        if grounding:
            actor=work/P/'CocosBattleSpineActors.ts';s=actor.read_text(encoding='utf-8')
            # No fabricated approval: explicit review-copy option only, still guarded by the rig fingerprint.
            s=once(s,'new CocosBattleCutout(node,rig,frames,row.deathGroundingApproved===true)', 'new CocosBattleCutout(node,rig,frames,row.deathGroundingApproved===true || (row.registered && DEV1220_GROUNDING_PREVIEW))')
            actor.write_text("import {DEV1220_GROUNDING_PREVIEW} from './Dev1220ReviewOptions';\n"+s,encoding='utf-8')
        (work/MARKER).write_text('DEV1220 REVIEW ONLY / NO RELEASE\nGrounding preview: '+str(grounding)+'\nNo production account, server, save or publish. Delete copy to roll back.\n',encoding='utf-8')
        # Ensure the proposed battle content stays identical byte-for-byte to DEV1219.
        if sha(work/'assets/resources/ravenholdt/dev1216-review/battle_pack.json')!=sha(root/'tools/battle-assets/candidates/DEV1219-roster/candidate_pack.json'):raise ValueError('battle pack drift')
        if dest.exists():raise ValueError('destination appeared')
        work.rename(dest)
    finally:shutil.rmtree(tmp,ignore_errors=True)
    print('DEV1220 REVIEW ONLY:',dest,'; attach Dev1220ReviewHub to empty Canvas. Grounding preview:',grounding)
if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--project',type=Path,default=ROOT);p.add_argument('--dest',type=Path,required=True);p.add_argument('--grounding-preview',action='store_true');a=p.parse_args();stage(a.project,a.dest,a.grounding_preview)

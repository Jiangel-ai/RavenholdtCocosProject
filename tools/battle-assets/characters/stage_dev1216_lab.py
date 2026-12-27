#!/usr/bin/env python3
"""Create a separate DEV1216 lab project. Never alter the source project or publish its review mappings."""
import argparse, hashlib, json, shutil, tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[3]
LAB=Path('tools/battle-assets/candidates/DEV1216-lab')
ART=Path('assets/scripts/BattleView/presentation/GothicBattleArt.ts')
COMP=Path('assets/scripts/BattleView/presentation/Dev1216BattleLab.ts')
PACK=Path('assets/resources/ravenholdt/dev1216-review/battle_pack.json')
MARKER=Path('DEV1216_REVIEW_ONLY.txt')
BASE_SIGNATURE='export const NEW_ACTOR_ART_BINDINGS:readonly NewActorArtBinding[]=Object.freeze([]);'
RETURN_SIGNATURE=':NewActorArtBinding|null {\n    const base=artBaseId(templateId);'
def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
def load(p): return json.loads(p.read_text(encoding='utf-8'))
def make_overlay(root):
    lab=root/LAB; plan=load(lab/'role_plan.json'); pack=load(lab/'battle_pack.json'); manifest=load(lab/'stage_contract.json')
    for rel,digest in manifest['inputHashes'].items():
        if sha(root/rel)!=digest: raise ValueError('source contract mismatch: '+rel)
    if plan['releaseAllowed'] is not False or pack['contentVersion']!='dev1216-review-only':raise ValueError('not review pack')
    rows=plan['previewBindings']; by={u['id']:u for u in pack['units']}; actors={r['actorId']:r for r in plan['actors']}
    if len(rows)!=26 or len(by)!=26 or len(actors)!=28 or {r['templateId'] for r in rows}!=set(by) or len({r['actorId'] for r in rows})!=26:raise ValueError('mapping mismatch')
    for r in rows:
        tid=r['templateId']; aid=r['actorId']
        if tid!='review.dev1216.'+aid or actors[aid]['name']!=by[tid]['name'] or r['initialFacing'] not in (1,-1):raise ValueError('invalid review identity')
    text=(root/ART).read_text(encoding='utf-8')
    if text.count(BASE_SIGNATURE)!=1 or text.count(RETURN_SIGNATURE)!=1:raise ValueError('registration source changed or nonempty')
    # Explicit preview type without fabricated approval fields; production binding list remains empty.
    extra='\n/** Disposable DEV1216 local lab only; not a formal approval. */\ntype LabActorArtBinding=Pick<NewActorArtBinding, "templateId"|"actorId"|"initialFacing"|"deathGroundingApproved">;\nconst DEV1216_LAB_BINDINGS:readonly LabActorArtBinding[]=Object.freeze('+json.dumps(rows,ensure_ascii=False,separators=(',',':'))+');\n'
    text=text.replace(BASE_SIGNATURE,BASE_SIGNATURE+extra).replace(RETURN_SIGNATURE,':NewActorArtBinding|LabActorArtBinding|null {\n    const base=artBaseId(templateId);\n    if(base.startsWith("review.dev1216.") && rows===NEW_ACTOR_ART_BINDINGS) return DEV1216_LAB_BINDINGS.find(r=>r.templateId===base)??null;')
    return {ART:text.encode(),COMP:(lab/'Dev1216BattleLab.ts.txt').read_bytes(),PACK:(lab/'battle_pack.json').read_bytes(),MARKER:'DEV1216 独立开发演练副本。禁止打包发布、连接生产账号或覆盖原工程。删除整个副本即可回退。\n'.encode()}
def stage(root,dest):
    root=root.resolve();dest=dest.resolve()
    if dest.exists() or dest==root or root in dest.parents or dest in root.parents:raise ValueError('destination must be a new separate sibling directory')
    overlay=make_overlay(root); dest.parent.mkdir(parents=True,exist_ok=True)
    if any((root/p).exists() for p in (COMP,PACK,MARKER)):raise ValueError('source already staged')
    tmp=Path(tempfile.mkdtemp(prefix='.dev1216-stage-',dir=dest.parent));work=tmp/'project'
    try:
        def ignore(path,names):
            p=Path(path);return [n for n in names if n=='__pycache__' or (p==root and n in {'.git','library','temp','build','local','logs'}) or (p==root/'tests' and n.startswith('.build'))]
        shutil.copytree(root,work,ignore=ignore)
        for p,data in overlay.items():
            target=work/p;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(data)
        if dest.exists():raise ValueError('destination appeared during copy')
        work.rename(dest)
    finally:shutil.rmtree(tmp,ignore_errors=True)
    print('DEV1216 review-only project:',dest)
    print('Open in Creator, new empty Canvas scene, attach Dev1216BattleLab. Never publish this copy.')
    return dest
if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--dest',type=Path,required=True);p.add_argument('--project',type=Path,default=ROOT);a=p.parse_args();stage(a.project,a.dest)

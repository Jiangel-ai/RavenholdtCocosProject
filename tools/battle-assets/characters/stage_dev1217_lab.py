#!/usr/bin/env python3
"""Stage a disposable DEV1217 story + battle review copy; never patch the release tree."""
import argparse,hashlib,json,tempfile,shutil
from pathlib import Path
import stage_dev1216_lab as prior
ROOT=Path(__file__).resolve().parents[3]
LAB=Path('tools/battle-assets/candidates/DEV1217-lab')
DIRECTOR=Path('assets/scripts/BattleView/presentation/BattlePresentationDirector.ts')
DATA=Path('assets/scripts/BattleView/presentation/Dev1217LabData.ts')
STORY=Path('assets/scripts/BattleView/presentation/Dev1217StoryLab.ts')
REGISTRY=Path('assets/resources/story/character_presentations.json')
MARKER=Path('DEV1217_REVIEW_ONLY.txt')
def load(p):return json.loads(p.read_text(encoding='utf-8'))
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def once(text,before,after):
    if text.count(before)!=1:raise ValueError('DEV1217 source signature mismatch: '+before)
    return text.replace(before,after)
def overlay(root):
    base=prior.make_overlay(root)
    lab=root/LAB;contract=load(lab/'stage_contract.json')
    for p,d in contract['inputHashes'].items():
        if sha(root/p)!=d:raise ValueError('DEV1217 source contract mismatch: '+p)
    plan=load(lab/'skill_plan.json');story=load(lab/'story_scenes.json');old=load(root/prior.LAB/'battle_pack.json')
    if plan['releaseAllowed'] is not False or story['releaseAllowed'] is not False:raise ValueError('not review data')
    bindings=plan['bindings'];expected={u['id']:set(u['skillIds']) for u in old['units']}
    if set(bindings)!=set(expected) or any(set(bindings[k])!=v for k,v in expected.items()):raise ValueError('invalid skill bindings')
    if any(v not in {'attack','attack_heavy','cast','guard','heal'} for b in bindings.values() for v in b.values()):raise ValueError('invalid motion')
    # Only cast/impact source identity changes; event sequence, timers, targets, effects and authority remain unchanged.
    text=(root/DIRECTOR).read_text(encoding='utf-8')
    text=once(text,"import { SkillPresentationRegistry } from './SkillPresentationRegistry';", "import { SkillPresentationRegistry } from './SkillPresentationRegistry';\nimport {resolveDev1217Motion} from './Dev1217LabData';")
    text=once(text,'const events=[...batch.engineEvents].sort((a,b)=>a.sequence-b.sequence);', '''const events=[...batch.engineEvents].sort((a,b)=>a.sequence-b.sequence);
        const templates=new Map<string,string>();
        for(const u of after.units)templates.set(u.unitId,u.templateId);
        for(const u of before.units)templates.set(u.unitId,u.templateId);
        const resolve=(skillId:string|undefined,sourceUnitId:string):SkillPresentationProfile=>resolveDev1217Motion(this.registry.resolve(skillId),templates.get(sourceUnitId),skillId);''')
    text=once(text,'const profile = this.registry.resolve(e.payload.skillId);','const profile = resolve(e.payload.skillId,e.actorUnitId);')
    text=once(text,'const profile = this.registry.resolve(attackSkillId);','const profile = resolve(attackSkillId,e.payload.sourceUnitId);')
    # generated data only; preserve every profile field except casterMotion, including committed element palette.
    data="""import type {MotionSemantic,SkillPresentationProfile} from './SkillPresentationRegistry';
import type {StoryLine} from '../../Story/StoryModel';
const MOTIONS:Readonly<Record<string,Readonly<Record<string,MotionSemantic>>>>="""+json.dumps(bindings,ensure_ascii=False,separators=(',',':'))+""";
export function resolveDev1217Motion(profile:SkillPresentationProfile,templateId?:string,skillId?:string):SkillPresentationProfile{
    if(!templateId||!skillId)return profile;
    const id=templateId.split(/__story__|__loadout__/)[0];
    if(!Object.prototype.hasOwnProperty.call(MOTIONS,id))return profile;
    const row=MOTIONS[id];
    if(!Object.prototype.hasOwnProperty.call(row,skillId))return profile;
    const motion=row[skillId];return motion===profile.casterMotion?profile:Object.freeze({...profile,casterMotion:motion});
}
export const DEV1217_STORY_SCENES:ReadonlyArray<{id:string;title:string;lines:StoryLine[]}>="""+json.dumps(story['scenes'],ensure_ascii=False,separators=(',',':'))+';\n'
    registry=load(root/REGISTRY)
    for aid in ('serin','severin'):
        if any(c['id']==aid for c in registry['characters']):raise ValueError('story ID already present')
        registry['characters'].append({'id':aid,'legacyPortraits':['ravenholdt/portraits/'+aid],'slots':{'story':{'kind':'static'},'detail':{'kind':'static'}}})
    base.update({DIRECTOR:text.encode(),DATA:data.encode(),STORY:(lab/'Dev1217StoryLab.ts.txt').read_bytes(),REGISTRY:(json.dumps(registry,ensure_ascii=False,indent=2)+'\n').encode(),MARKER:'DEV1217 仅本地演练；不允许发布、连接生产或覆盖原工程。\n'.encode()})
    return base

def stage(root,dest):
    root=root.resolve();dest=dest.resolve()
    if dest.exists() or root==dest or root in dest.parents or dest in root.parents:raise ValueError('destination must be new separate directory')
    files=overlay(root)
    if any((root/p).exists() for p in (prior.COMP,prior.PACK,prior.MARKER,DATA,STORY,MARKER)):raise ValueError('source already staged')
    dest.parent.mkdir(parents=True,exist_ok=True);tmp=Path(tempfile.mkdtemp(prefix='.dev1217-stage-',dir=dest.parent));work=tmp/'project'
    try:
        def ignore(path,names):
            p=Path(path);return [n for n in names if n=='__pycache__' or (p==root and n in {'.git','library','temp','build','local','logs'}) or (p==root/'tests' and n.startswith('.build'))]
        shutil.copytree(root,work,ignore=ignore)
        for p,data in files.items():
            target=work/p;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(data)
        if dest.exists():raise ValueError('destination appeared')
        work.rename(dest)
    finally:shutil.rmtree(tmp,ignore_errors=True)
    print('DEV1217 review-only:',dest,'; attach Dev1217StoryLab or Dev1216BattleLab to separate Canvas scenes')
    return dest
if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--dest',type=Path,required=True);p.add_argument('--project',type=Path,default=ROOT);a=p.parse_args();stage(a.project,a.dest)

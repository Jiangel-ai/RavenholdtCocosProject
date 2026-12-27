#!/usr/bin/env python3
"""Build a development-only battle pack and proposed usage ledger, never publish."""
import copy, hashlib, json
from pathlib import Path
ROOT=Path(__file__).resolve().parents[3]
DEST=ROOT/'tools/battle-assets/candidates/DEV1216-lab'
SOURCE=ROOT/'assets/resources/v11packs/story-dev113-approved.json'
CAT=ROOT/'tools/battle-assets/characters/catalog.json'
# Explicit review assumptions: archetype, element, gender (provisional), test basic attack.
# Gender is only a placeholder for the lab UI, not an approved narrative identity.
ROLES={
 'eli':('warrior',None,'male'), 'hector':('mage',None,'male'), 'marena':('warrior',None,'female'), 'marlow':('warrior',None,'male'),
 'greymoor':('warrior',None,'male'),'morn':('priest','holy','male'), 'salvager_wanderer':('warrior',None,'male'), 'greycrest_guard':('warrior',None,'male'),
 'greycrest_surveyor':('mage',None,'female'),'ravenholdt_guard':('warrior',None,'male'),'greymoor_infantry':('warrior',None,'male'),'greymoor_crossbow':('ranger',None,'male'),
 'sanctum_knight':('warrior','holy','male'),'sanctum_healer':('priest','holy','female'),'sanctum_examiner':('priest','holy','male'),
 'crimson_duelist':('warrior','blood','male'),'crimson_sealer':('mage','blood','female'),'crimson_executor':('warrior','blood','male'),
 'ember_axe_hunter':('warrior','fire','male'),'ember_marksman':('ranger','fire','female'),'ember_technician':('mage','fire','male'),
 'ossuary_scholar':('mage','bone','male'),'ossuary_physician':('priest','bone','female'),'ossuary_sentinel':('warrior','bone','male'),
 'abyss_researcher':('mage','abyss','male'),'abyss_altered':('warrior','abyss','male')}
DONORS={'warrior':'rh.lorn','ranger':'rh.kai','mage':'rh.veil','priest':'rh.elia'}
BASIC={'warrior':'story.bandit.slash','ranger':'story.s33.arrow','mage':'rh.basic.veil','priest':'rh.basic.elia'}
# No signature skills, personal resources, extra reactions, equipment or inherited hero state.
def write(p,data): p.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
def build():
    source=json.loads(SOURCE.read_text(encoding='utf-8')); catalog=json.loads(CAT.read_text(encoding='utf-8'))['actors']; donors={u['id']:u for u in source['units']}; groups=[]; rows=[]; units=[]; bindings=[]
    assert len(catalog)==28 and set(ROLES)=={a['id'] for a in catalog}-{'serin','severin'}
    for a in catalog:
        id=a['id']; row={'number':a['number'],'actorId':id,'name':a['name'],'visualRole':a['visualRole'],'conceptStatus':a['conceptReview'],'formalTemplateId':None,'approval':'pending','useProposal':'story_display' if id not in ROLES else 'battle_candidate'}
        if id in ROLES:
            role,element,gender=ROLES[id]; donor=donors[DONORS[role]]; basic=BASIC[role]; slots=source['professionSkillGrants'][role]
            tid='review.dev1216.'+id
            u={'id':tid,'name':a['name'],'baseElement':element,'stats':copy.deepcopy(donor['stats']),'resources':{},'skillIds':[basic,*slots],'reactionIds':[],'basicAttackSkillId':basic,'professionId':role,'genderId':gender,'skillSlotCapacity':2,'equippedSkillIds':list(slots)}
            units.append(u); bindings.append({'templateId':tid,'actorId':id,'initialFacing':1}); row.update({'candidateTemplateId':tid,'statDonor':donor['id'],'profession':role,'element':element,'gender':gender,'basicAttack':basic,'equippedSkills':list(slots),'stats':u['stats']})
        rows.append(row)
    for offset in range(0,len(units),4):
        batch=units[offset:offset+4]; n=len(groups)+1; scenario='review.dev1216.batch%02d'%n; refs=[]
        if len(batch)==2: batch=batch+units[:2] # frozen deployment requires two blue units
        # All encounters are 2v2; both teams are inspection roles, not canonical faction alignment.
        for j,u in enumerate(batch):
            blue=j%2==0; pos={'x':2 if blue else 5,'y':1+2*(j//2)}
            refs.append({'instanceId':u['id']+'.1','templateId':u['id'],'teamId':'blue' if blue else 'red','position':pos})
            next(r for r in rows if r.get('candidateTemplateId')==u['id']).setdefault('scenarioIds',[]).append(scenario)
            next(b for b in bindings if b['templateId']==u['id'])['initialFacing']=1 if blue else -1
        groups.append({'id':scenario,'seed':121600+n,'width':8,'height':5,'blocked':[],'units':refs,'equipment':[],'interactables':[],'firstPicker':{'defaultTeamId':'blue','alternateByRound':False},'deployment':{'teamId':'blue','allowedTiles':[r['position'] for r in refs if r['teamId']=='blue'],'maxUnits':len([r for r in refs if r['teamId']=='blue']),'skillSlots':2,'reserve':[]}})
    pack=copy.deepcopy(source);pack['contentVersion']='dev1216-review-only';pack['units']=units;pack['scenarios']=groups
    DEST.mkdir(parents=True,exist_ok=True);write(DEST/'battle_pack.json',pack)
    write(DEST/'role_plan.json',{'version':'DEV1216','releaseAllowed':False,'sourcePack':'assets/resources/v11packs/story-dev113-approved.json','sourceSHA256':hashlib.sha256(SOURCE.read_bytes()).hexdigest(),'note':'Provisional development assignments. Stats copied unchanged from source archetypes; no canonical faction, gender, element or skill approval. Staff basic attacks use existing fixed source channels for preview.','actors':rows,'previewBindings':bindings,'scenarios':[{'id':s['id'],'actors':[r['templateId'] for r in s['units']]} for s in groups]})
    inputs=[ROOT/'assets/scripts/BattleView/presentation/GothicBattleArt.ts',SOURCE,DEST/'role_plan.json',DEST/'battle_pack.json',DEST/'Dev1216BattleLab.ts.txt']
    write(DEST/'stage_contract.json',{'version':'DEV1216','releaseAllowed':False,'inputHashes':{p.relative_to(ROOT).as_posix():hashlib.sha256(p.read_bytes()).hexdigest() for p in inputs}})
    print(f'{len(rows)} roles, {len(units)} battle candidates, {len(groups)} scenarios; formal bindings=0')
if __name__=='__main__':build()

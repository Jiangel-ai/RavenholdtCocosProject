#!/usr/bin/env python3
"""Build explicit presentation-only mappings from DEV1216's immutable review pack."""
import hashlib,json
from pathlib import Path
ROOT=Path(__file__).resolve().parents[3]
OLD=ROOT/'tools/battle-assets/candidates/DEV1216-lab'
OUT=ROOT/'tools/battle-assets/candidates/DEV1217-lab'
HEAVY={'greycrest_guard','greymoor_infantry','sanctum_knight','ember_axe_hunter','ossuary_sentinel'}
# Only select existing semantic actions. No damage, range, timing, effects or palette overrides.
BASIC={'warrior':'attack','ranger':'attack','mage':'cast','priest':'cast'}
MOTIONS={'rh.lorn.guard':'guard','rh.lorn.bash':'attack_heavy','rh.kai.shot':'attack','rh.kai.barrage':'attack_heavy','rh.veil.energy_blast':'cast','rh.veil.rust_weapon':'cast','rh.elia.heal':'heal','rh.elia.dispel':'cast'}
def load(p):return json.loads(p.read_text(encoding='utf-8'))
def write(p,o):p.write_text(json.dumps(o,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def build():
    plan=load(OLD/'role_plan.json');pack=load(OLD/'battle_pack.json');assert plan['releaseAllowed'] is False
    by={u['id']:u for u in pack['units']};skills={s['id']:s for s in pack['skills']};rows=[];map_={};actors={r['actorId']:r for r in plan['actors']}
    for r in plan['actors']:
        if r['useProposal']!='battle_candidate':continue
        aid=r['actorId'];tid=r['candidateTemplateId'];u=by[tid];assert u['skillIds']==[r['basicAttack'],*r['equippedSkills']]
        rig=load(ROOT/f'assets/resources/ravenholdt/battle-cutout-characters/{aid}/rig.json'); motionkeys=set(rig['animations'])
        m={};map_[tid]=m
        for i,skillid in enumerate(u['skillIds']):
            s=skills[skillid]; motion=('attack_heavy' if aid in HEAVY else BASIC[r['profession']]) if i==0 else MOTIONS[skillid]
            assert motion in motionkeys,(aid,motion)
            m[skillid]=motion
            rows.append({'actorId':aid,'name':r['name'],'templateId':tid,'profession':r['profession'],'visualRole':r['visualRole'],'slot':'basic' if i==0 else f'profession_{i}','skillId':skillid,'casterMotion':motion,'targeting':s['targeting'],'cooldownRounds':s['cooldownRounds'],'timeline':s['timeline'],'initialCosts':s['initialCosts'],'requiredCapabilities':s['requiredCapabilities']})
    assert len(rows)==78 and len(map_)==26
    def figure(aid,x):
        assert (ROOT/f'assets/resources/ravenholdt/portraits/{aid}.png').is_file()
        return {'characterId':aid,'expression':'neutral','portrait':f'ravenholdt/portraits/{aid}','position':{'x':x,'y':0,'sizeMode':'viewportHeight','sizeRatio':.66,'anchor':{'horizontal':'center','vertical':'dialogueTop','offsetX':x*400,'offsetY':4}}}
    def line(aid,text,cast):return {'source':'dev_demo','speaker':actors[aid]['name'],'speakerCharacterId':aid,'text':'【开发演示】'+text,'cast':cast}
    scenes=[{'id':'serin','title':'瑟琳 · 单人展示','lines':[line('serin','这是档案员立绘的展示测试，不属于正式剧情。',[figure('serin',0)]),line('serin','请检查高清立绘、透明边缘与对话框位置。',[figure('serin',0)])]}, {'id':'severin','title':'塞弗林 · 单人展示','lines':[line('severin','这是剧情人物的独立展示测试。',[figure('severin',0)]),line('severin','请检查立绘比例与对话推进。',[figure('severin',0)])]}, {'id':'pair','title':'双人站位及说话人切换','lines':[line('serin','请检查左侧说话人高亮。',[figure('serin',-.48),figure('severin',.48)]),line('severin','请检查右侧说话人高亮。',[figure('serin',-.48),figure('severin',.48)]),{'source':'dev_demo','text':'【开发演示】双人同屏、无高亮说话人。','cast':[figure('serin',-.48),figure('severin',.48)]}]}]
    OUT.mkdir(exist_ok=True); write(OUT/'skill_plan.json',{'version':'DEV1217','releaseAllowed':False,'rows':rows,'bindings':map_});write(OUT/'story_scenes.json',{'version':'DEV1217','releaseAllowed':False,'scenes':scenes})
    print(f'{len(rows)} skill pairs, {len(scenes)} dialogue scenes, {sum(len(s["lines"]) for s in scenes)} demo lines')
if __name__=='__main__':build()

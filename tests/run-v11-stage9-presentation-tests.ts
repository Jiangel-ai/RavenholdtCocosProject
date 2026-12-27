import { calculateBattlefieldLayoutV11, skillTargetToneV11, skillRangeTilesV11,
    statusDescriptionV11, effectDisplayNameV11 } from '../assets/scripts/BattleView/TacticalCombatPresentationV11';
import type { SkillDefinitionV11, EffectDefinitionV11, EffectInstanceV11 } from
    '../assets/scripts/Battle/Engine/V11/Contracts';
let assertions = 0;
function ok(condition: unknown, message: string): void {
    if (!condition) throw Error('FAIL ' + message);
    assertions++;
}
for (const [width, height] of [[960,640],[1280,720],[854,480],[740,360],[1920,1080],[640,960],[800,450]]) {
    const layout = calculateBattlefieldLayoutV11(width, height, 6, 4);
    ok(layout.map.cell >= 18 && layout.map.cell <= 106, 'cell bounds ' + width);
    ok(layout.map.cx - 3 * layout.map.cell >= layout.left, 'map left ' + width);
    ok(layout.map.cx + 3 * layout.map.cell <= layout.right, 'map right ' + width);
    ok(layout.detail.x - layout.detail.w / 2 >= layout.left, 'detail left ' + width);
    ok(layout.detail.x + layout.detail.w / 2 <= layout.right, 'detail right ' + width);
    ok(layout.detail.y - layout.detail.h / 2 >= layout.bottom, 'detail bottom ' + width);
    ok(layout.prediction.x - layout.prediction.w / 2 >= layout.left, 'preview left ' + width);
    ok(layout.prediction.x + layout.prediction.w / 2 <= layout.right, 'preview right ' + width);
    ok(layout.standby.x < layout.right, 'standby safe ' + width);
    ok(layout.confirm.x - layout.confirm.width / 2 >= layout.actionBar.x - layout.actionBar.w / 2 &&
        layout.confirm.x + layout.confirm.width / 2 <= layout.actionBar.x + layout.actionBar.w / 2 + 1,
        'confirm stays within adaptive command bar ' + width);
    ok(layout.standby.x >= layout.actionBar.x - layout.actionBar.w / 2 &&
        layout.standby.x <= layout.actionBar.x + layout.actionBar.w / 2,
        'standby stays within adaptive command bar ' + width);
    ok(layout.portrait === (height > width), 'portrait ' + width);
}
const insets = calculateBattlefieldLayoutV11(960,640,6,4,{left:32,right:40,top:18,bottom:28});
ok(insets.left === -448 && insets.right === 440, 'safe horizontal insets');
ok(insets.top === 302 && insets.bottom === -292, 'safe vertical insets');
ok(insets.detail.x + insets.detail.w / 2 <= insets.right, 'safe detail');
for (const [w,h] of [[0,100],[100,0],[-1,100],[NaN,100]]) {
    let failed = false;
    try { calculateBattlefieldLayoutV11(w,h,6,4); } catch { failed = true; }
    ok(failed,'invalid size rejected');
}
const target = (team: SkillDefinitionV11['targeting']['team'], kinds: string[]) => ({
    targeting: { mode:'unit',team,minRange:1,maxRange:2,lock:'lock_unit' },
    steps: kinds.map(kind => ({kind})),
}) as unknown as SkillDefinitionV11;
ok(skillTargetToneV11(target('enemy',['damage']))==='attack','damage red');
ok(skillTargetToneV11(target('ally',['heal']))==='support','heal blue');
ok(skillTargetToneV11(target('ally',['shield.add']))==='support','shield blue');
ok(skillTargetToneV11(target('ally',['effect.cleanse']))==='support','cleanse blue');
ok(skillTargetToneV11(target('ally',['action.reactivate']))==='support','reactivate blue');
ok(skillTargetToneV11(target('enemy',['action.interrupt']))==='attack','interrupt red');
ok(skillTargetToneV11(target('enemy',['effect.apply']))==='attack','hostile effect red');
ok(skillTargetToneV11(target('ally',['effect.apply']))==='support','friendly effect blue');
const range = skillRangeTilesV11({x:2,y:2},target('enemy',['damage']),6,5);
ok(range.length===12,'Manhattan ring 1-2 has 12 tiles');
ok(range.some(t=>t.x===4&&t.y===2),'range includes distance two');
ok(!range.some(t=>t.x===2&&t.y===2),'range excludes origin');
ok(!range.some(t=>t.x===5&&t.y===2),'range excludes distance three');
ok(skillRangeTilesV11({x:0,y:0},target('enemy',['damage']),6,5).length===5,'edge clipping');
const self = {targeting:{mode:'self',team:'self',minRange:0,maxRange:0,lock:'lock_unit'}} as SkillDefinitionV11;
ok(skillRangeTilesV11({x:1,y:1},self,6,5).length===1,'self only');
const effect = {effectId:'poison_effect',stacks:2,remainingDuration:3} as EffectInstanceV11;
const def = {id:'poison_effect',category:'debuff',duration:{clock:'holder_action_end'},tags:['dot'],
    modifiers:[{propertyId:'atk',operation:'add_flat',value:-2}],
    triggers:[{eventType:'holder.action_end',steps:[{kind:'damage'}]}]} as unknown as EffectDefinitionV11;
const lines = statusDescriptionV11(effect,def);
ok(lines[0].includes('减益'),'effect category');
ok(lines[1].includes('层数 2'),'stack count');
ok(lines[1].includes('剩余 3'),'remaining duration');
ok(lines.some(x=>x.includes('dot')),'authored tags');
ok(lines.some(x=>x.includes('atk')),'authored modifiers');
ok(lines.some(x=>x.includes('holder.action_end')),'authored trigger');
ok(statusDescriptionV11(effect)[0].includes('poison_effect'),'missing definition safe');
ok(effectDisplayNameV11('poison_effect')==='中毒','known demo status localized');
ok(effectDisplayNameV11('custom_effect')==='custom_effect','unknown status ID preserved');
console.log('V11_STAGE9_PRESENTATION_TESTS_OK '+assertions);

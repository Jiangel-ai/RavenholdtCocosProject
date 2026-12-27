/** 16 sequential enhancements, with ONE 16-bit MSB-first mask for each stat.
 * Like hero growth, a particular attribute can increase by only 0 or 1 at
 * each enhancement. Equipment instances store only their current level.
 */
import type {FourStatsRH} from '../Battle/Engine/V11/HeroGrowthResolver';
export const EQUIPMENT_ENHANCEMENT_STEPS_RH=16;
export type EquipmentGrowthStatRH='hp'|'atk'|'pdef'|'mdef';
export type EquipmentGrowthMask16RH=Readonly<Record<EquipmentGrowthStatRH,number>>;
const stats:readonly EquipmentGrowthStatRH[]=['hp','atk','pdef','mdef'];
const validMask=(v:unknown):v is number=>Number.isSafeInteger(v)&&(v as number)>=0&&(v as number)<=0xffff;
export function validateEquipmentGrowth16RH(masks:EquipmentGrowthMask16RH):void {
 if(!masks||typeof masks!=='object'||Array.isArray(masks)||Object.keys(masks).length!==4 ||
    stats.some(s=>!validMask(masks[s])))throw Error('INVALID_EQUIPMENT_GROWTH_MASK');
}
export function equipmentMaskGain16RH(mask:number,enhancementLevel:number):number {
 if(!validMask(mask)||!Number.isSafeInteger(enhancementLevel)||enhancementLevel<0||enhancementLevel>16)
  throw Error('INVALID_EQUIPMENT_GROWTH_INPUT');
 let gain=0;for(let n=1;n<=enhancementLevel;n++)gain+=(mask >>> (16-n))&1;return gain;
}
export function equipmentStatStep16RH(masks:EquipmentGrowthMask16RH,level:number):FourStatsRH {
 validateEquipmentGrowth16RH(masks);
 if(!Number.isSafeInteger(level)||level<1||level>16)throw Error('INVALID_EQUIPMENT_GROWTH_STEP');
 return stats.map(s=>(masks[s] >>> (16-level))&1) as unknown as FourStatsRH;
}
export function resolveEquipmentGrowth16RH(base:FourStatsRH,masks:EquipmentGrowthMask16RH,enhancementLevel:number):FourStatsRH {
 validateEquipmentGrowth16RH(masks);
 if(!Array.isArray(base)||base.length!==4||base.some(v=>!Number.isSafeInteger(v)||v<0))
  throw Error('INVALID_EQUIPMENT_BASE_STATS');
 if(!Number.isSafeInteger(enhancementLevel)||enhancementLevel<0||enhancementLevel>16)
  throw Error('INVALID_EQUIPMENT_ENHANCEMENT_LEVEL');
 return stats.map((s,i)=>base[i]+equipmentMaskGain16RH(masks[s],enhancementLevel)) as unknown as FourStatsRH;
}
/** The two-handed weapon is stronger because of base attack, never +2/step. */
export const RH_ONE_HAND_GROWTH16:EquipmentGrowthMask16RH={hp:0,atk:0xffff,pdef:0,mdef:0};
export const RH_TWO_HAND_GROWTH16:EquipmentGrowthMask16RH={hp:0,atk:0xffff,pdef:0,mdef:0};
export const RH_SHIELD_GROWTH16:EquipmentGrowthMask16RH={hp:0,atk:0,pdef:0xffff,mdef:0};
/** Only an unapproved armor TOTAL for design review, not a combat bonus.
 * A +2 total-defense step is allowed if PDEF +1 and MDEF +1 separately.
 * The exact assignment of PDEF/MDEF for each armor template is pending.
 */
export const RH_ARMOR_HP_GROWTH16=0xffff;
export const RH_ARMOR_DEF_FIRST16=0xffff;
export const RH_ARMOR_DEF_SECOND16=0x5555;
export function armorPendingTotals16RH(level:number):{hp:number;defenseTotal:number} {
 return {hp:6+equipmentMaskGain16RH(RH_ARMOR_HP_GROWTH16,level),
  defenseTotal:6+equipmentMaskGain16RH(RH_ARMOR_DEF_FIRST16,level)+equipmentMaskGain16RH(RH_ARMOR_DEF_SECOND16,level)};
}
/** Validate a proposed armor split, not approve it. */
export function validateArmorSplitCandidate16RH(base:FourStatsRH,masks:EquipmentGrowthMask16RH):void {
 validateEquipmentGrowth16RH(masks);
 if(base[0]!==6||base[1]!==0||base[2]+base[3]!==6||masks.hp!==0xffff||masks.atk!==0)
  throw Error('INVALID_ARMOR_BASE_OR_GROWTH');
 for(let n=0;n<=16;n++){
  const got=resolveEquipmentGrowth16RH(base,masks,n),expected=armorPendingTotals16RH(n);
  if(got[0]!==expected.hp||got[2]+got[3]!==expected.defenseTotal)
   throw Error('ARMOR_DEFENSE_TOTAL_MISMATCH_AT_'+n);
 }
}

/** M3-3 equipment master data. Template ID != owned instance ID.
 * Legendary weapon/shield growth uses 16-bit MSB-first masks.
 * Armor split/accessory stats remain blocked pending approval.
 */
import type {EquipmentLineRH,FourStatsRH} from '../Battle/Engine/V11/HeroGrowthResolver';
import {resolveEquipmentGrowth16RH,RH_ONE_HAND_GROWTH16,RH_TWO_HAND_GROWTH16,RH_SHIELD_GROWTH16,validateEquipmentGrowth16RH} from './EquipmentGrowth16RH';
import type {EquipmentGrowthMask16RH} from './EquipmentGrowth16RH';
/** Bump when UI-visible catalog exports or enhancement semantics change.
 * The editor can otherwise run a newly compiled view against a stale catalog chunk. */
export const EQUIPMENT_CATALOG_API_VERSION_RH='M3-3-16BIT-V1' as const;
export type EquipmentQualityRH='common'|'uncommon'|'rare'|'legendary';
export const EQUIPMENT_ENHANCEMENT_CAP_RH:Readonly<Record<EquipmentQualityRH,number>>={
 common:4,uncommon:8,rare:12,legendary:16
};
export const EQUIPMENT_QUALITY_LABEL_RH:Readonly<Record<EquipmentQualityRH,string>>={
 common:'普通',uncommon:'优秀',rare:'稀有',legendary:'传说'
};
export type HeroProfessionRH='warrior'|'scout'|'ranger'|'mage'|'priest';
/** Current four SRs. Future heroes should be resolved through the authoritative hero template roster. */
const HERO_PROFESSION_RH:Readonly<Record<string,HeroProfessionRH>>={lorn:'warrior',kai:'ranger',veil:'mage',elia:'priest'};
export function heroProfessionRH(heroId:string):HeroProfessionRH {
 const result=HERO_PROFESSION_RH[heroId];if(!result)throw Error('HERO_PROFESSION_NOT_REGISTERED');return result;
}
export function equipmentAllowsHeroRH(template:EquipmentTemplateRH,heroId:string):boolean {
 return template.allowedProfessionIds.includes(heroProfessionRH(heroId));
}
export function equipmentQualityRH(e:OwnedEquipmentRH):EquipmentQualityRH {
 const quality=e.quality??'legendary'; // M3-2 saves lacked quality; demo equipment was legendary-template.
 if(!Object.prototype.hasOwnProperty.call(EQUIPMENT_ENHANCEMENT_CAP_RH,quality))throw Error('EQUIPMENT_QUALITY_INVALID');
 return quality;
}
export function equipmentEnhancementCapRH(e:OwnedEquipmentRH):number {
 return EQUIPMENT_ENHANCEMENT_CAP_RH[equipmentQualityRH(e)];
}
export type EquipmentKindRH='one_hand'|'two_hand'|'shield'|'heavy_armor'|'chain_armor'|'robe'|'earring';
export type EquipmentSlotRH='weapon'|'offhand'|'armor'|'accessory';
export interface EquipmentTemplateRH {
 readonly id:string;readonly name:string;readonly level:1;
 readonly kind:EquipmentKindRH;readonly slot:EquipmentSlotRH;
 readonly allowedProfessionIds:readonly HeroProfessionRH[];
 readonly approvedStats:boolean;
 /** Approved legendary +0 values; other qualities currently have NO approved stat curve. */
 readonly baseStats?:FourStatsRH;
 /** Exactly one MSB-first 16-bit bitmap per stat: each step adds +0 or +1. */
 readonly growthMask16?:EquipmentGrowthMask16RH;
 readonly description:string;
}
export interface OwnedEquipmentRH {
 readonly instanceId:string;readonly templateId:string;
 readonly level:number;readonly enhancementLevel:number;readonly quality?:EquipmentQualityRH;
 readonly equippedHeroId:string|null;
}
const ALL=['warrior','scout','ranger','mage','priest'] as const;
export const EQUIPMENT_TEMPLATES_RH:readonly EquipmentTemplateRH[]=[
 {id:'rh.equipment.sword_1h',name:'鸦纹单手剑',level:1,kind:'one_hand',slot:'weapon',allowedProfessionIds:['warrior','priest'],approvedStats:true,baseStats:[0,5,0,0],growthMask16:RH_ONE_HAND_GROWTH16,description:'单手武器，初始攻击＋5。'},
 {id:'rh.equipment.round_shield',name:'灰铁小圆盾',level:1,kind:'shield',slot:'offhand',allowedProfessionIds:['warrior','priest'],approvedStats:true,baseStats:[0,0,4,0],growthMask16:RH_SHIELD_GROWTH16,description:'盾牌，初始物防＋4。'},
 {id:'rh.equipment.bow_2h',name:'暮鸦长弓',level:1,kind:'two_hand',slot:'weapon',allowedProfessionIds:['ranger'],approvedStats:true,baseStats:[0,9,0,0],growthMask16:RH_TWO_HAND_GROWTH16,description:'双手武器，初始攻击＋9；占用双手。'},
 {id:'rh.equipment.heavy_armor',name:'守誓重甲',level:1,kind:'heavy_armor',slot:'armor',allowedProfessionIds:['warrior'],approvedStats:false,description:'护甲分配待验收，当前测试加成为0。'},
 {id:'rh.equipment.chain_armor',name:'猎影链甲',level:1,kind:'chain_armor',slot:'armor',allowedProfessionIds:['ranger'],approvedStats:false,description:'护甲分配待验收，当前测试加成为0。'},
 {id:'rh.equipment.robe',name:'灰烛长袍',level:1,kind:'robe',slot:'armor',allowedProfessionIds:['mage','priest'],approvedStats:false,description:'护甲分配待验收，当前测试加成为0。'},
 {id:'rh.equipment.earring',name:'渡鸦耳环',level:1,kind:'earring',slot:'accessory',allowedProfessionIds:ALL,approvedStats:false,description:'机制饰品，效果待设计；不自动增加四维。'},
] as const;
export function equipmentTemplateRH(templateId:string):EquipmentTemplateRH {
 const template=EQUIPMENT_TEMPLATES_RH.find(x=>x.id===templateId);
 if(!template)throw Error('EQUIPMENT_TEMPLATE_UNKNOWN');return template;
}
export function equipmentStatsRH(e:OwnedEquipmentRH):FourStatsRH {
 const t=equipmentTemplateRH(e.templateId);
 if(!Number.isSafeInteger(e.enhancementLevel)||e.enhancementLevel<0||
    e.enhancementLevel>equipmentEnhancementCapRH(e) || e.level!==1)
  throw Error('EQUIPMENT_LEVEL_INVALID');
 if(equipmentQualityRH(e)!=='legendary')
  throw Error('QUALITY_STATS_PENDING_APPROVAL');
 if(t.approvedStats){
  if(!t.baseStats || !t.growthMask16)throw Error('APPROVED_EQUIPMENT_TEMPLATE_INCOMPLETE');
  validateEquipmentGrowth16RH(t.growthMask16);
  return resolveEquipmentGrowth16RH(t.baseStats,t.growthMask16,e.enhancementLevel);
 }
 return [0,0,0,0]; // armor split and accessory mechanics not yet approved
}
/** Preview from the SAME template calculation used to build combat stats.
 * Returns null when non-legendary stat tables are unapproved, armor is pending,
 * or this individual item is already at its quality's reinforcement cap.
 */
export function equipmentNextEnhancementPreviewRH(e:OwnedEquipmentRH):{
 readonly current:FourStatsRH;readonly next:FourStatsRH;readonly delta:FourStatsRH;
}|null {
 const t=equipmentTemplateRH(e.templateId);
 if(!t.approvedStats||equipmentQualityRH(e)!=='legendary'||e.enhancementLevel>=equipmentEnhancementCapRH(e))return null;
 const current=equipmentStatsRH(e);
 const next=equipmentStatsRH({...e,enhancementLevel:e.enhancementLevel+1});
 return {current,next,delta:next.map((n,i)=>n-current[i]) as unknown as FourStatsRH};
}
export function equipmentGrowthLineRH(e:OwnedEquipmentRH):EquipmentLineRH {
 const t=equipmentTemplateRH(e.templateId);
 const slot=t.kind==='one_hand'?'one_hand':t.kind==='two_hand'?'two_hand':t.kind==='shield'?'shield':
   t.slot==='armor'?'armor':'accessory';
 // Armor/accessory test placeholders are intentionally zero; not approved final stats.
 return {id:e.instanceId,slot,stats:equipmentStatsRH(e),approval:'confirmed'};
}
export function equipmentConflictsRH(a:EquipmentTemplateRH,b:EquipmentTemplateRH):boolean {
 return a.slot===b.slot || (a.kind==='two_hand' && (b.slot==='offhand'||b.slot==='weapon')) ||
 (b.kind==='two_hand' && (a.slot==='offhand'||a.slot==='weapon'));
}
export const DEMO_EQUIPMENT_GRANTS_RH:readonly {instanceId:string;templateId:string}[]=[
 {instanceId:'rh.eq.demo.sword.001',templateId:'rh.equipment.sword_1h'},
 {instanceId:'rh.eq.demo.shield.001',templateId:'rh.equipment.round_shield'},
 {instanceId:'rh.eq.demo.bow.001',templateId:'rh.equipment.bow_2h'},
 {instanceId:'rh.eq.demo.heavy.001',templateId:'rh.equipment.heavy_armor'},
 {instanceId:'rh.eq.demo.chain.001',templateId:'rh.equipment.chain_armor'},
 {instanceId:'rh.eq.demo.robe.001',templateId:'rh.equipment.robe'},
 {instanceId:'rh.eq.demo.robe.002',templateId:'rh.equipment.robe'},
 {instanceId:'rh.eq.demo.earring.001',templateId:'rh.equipment.earring'},
 {instanceId:'rh.eq.demo.earring.002',templateId:'rh.equipment.earring'},
 {instanceId:'rh.eq.demo.earring.003',templateId:'rh.equipment.earring'},
 {instanceId:'rh.eq.demo.earring.004',templateId:'rh.equipment.earring'},
];

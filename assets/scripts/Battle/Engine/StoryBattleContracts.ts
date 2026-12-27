/** Authored story rule data; no execution dependencies. */
export type StoryOutcome = 'victory'|'defeat'|'draw';
export type Cell = {x:number;y:number};
export type StoryCondition =
 {kind:'battleStart'|'battleVictory'|'battleDefeat'|'battleDraw'}|{kind:'roundAtLeast'|'surviveRounds';round:number}|
 {kind:'unitWithdrawn'|'unitDefeated'|'unitAlive'|'unitHealed';unitId:string}|{kind:'unitDamaged';unitId:string;sourceUnitId?:string}|{kind:'anyOf';conditions:StoryCondition[]}|
 {kind:'unitNear';unitId:string;targetUnitId:string;distance:number}|
 {kind:'hpBelow';unitId:string;percent:number}|
 {kind:'unitEnterRegion';unitId:string;regionId:string}|
 {kind:'unitEnterTile';unitId:string;cell:Cell}|
 {kind:'skillUsed';unitId:string;skillId:string}|
 {kind:'interaction';interactionId:string}|
 {kind:'allEnemiesDefeated'};
export type StoryAction = {kind:'spawn';unitId:string;spawnId:string;policy:'wait'|'nearest'|'cancel';maxWaitRounds:number;radius?:number}|{kind:'withdraw';unitId:string};
export interface StoryRuleEvent {id:string;when:StoryCondition;priority?:number;maxTriggers?:number;actions?:StoryAction[];presentationId?:string;mode?:'modal'|'bubble';cameraPointId?:string;bubbleUnitId?:string;}
export type StoryEnemyAI = {kind:'fixed'|'pursuit'}|{kind:'guard'|'area';alertRange:number;chaseRange:number};
export interface StoryBattleRules {
 weather?:'none'|'rain';
 enemyAI?:Record<string,StoryEnemyAI>; unitLevels?:Record<string,number>;
 version:1; escapeOnEnd?:Record<string,string>; fixedUnitIds:string[]; nonCombatantIds:string[]; dormantUnitIds:string[];
 regions:Record<string,Cell[]>; spawnPoints:Record<string,Cell>; cameraPoints?:Record<string,Cell>;
 events:StoryRuleEvent[]; victory:StoryCondition[]; defeat:StoryCondition[]; maxRounds:number;
}
export interface StoryRuleState {cursor:number;counts:Record<string,number>;latched:string[];queue:string[];pending:{action:StoryAction;round:number;token:string}[]; reached:string[];deferred:{eventId:string;token:string}[];}

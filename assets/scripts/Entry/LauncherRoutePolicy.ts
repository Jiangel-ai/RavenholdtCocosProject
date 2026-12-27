/** Three original scenes plus two P2-B main-story scenes. */
export const FINAL_SCENES = { fortress: 'Fortress', preparation: 'BattlePreparation', battle: 'Battle',
    storySelect:'StorySelect',storyDialogue:'StoryDialogue' } as const;
export const DEV111_PREVIEW_FLAG = 'ravenholdt.dev.v35.storyPreview';
export const DEV111_PREVIEW_PACK = 'v11packs/story-dev101-candidate';
export const DEV113_APPROVED_FLAG = 'ravenholdt.dev.v35.approvedStory';
export const DEV113_APPROVED_PACK = 'v11packs/story-dev113-approved';
export const DEV113_ONLINE_FLAG='ravenholdt.dev.v35.onlineAcceptance';
export const DEV113_TRAINING_FLAG='ravenholdt.dev.v35.onlineTraining';
export const BATTLE_HANDOFF_KEY = 'ravenholdt.v11.battle.handoff';

/** Pure decisions; Cocos node lifecycle and network calls stay with launcher. */
export function resolveLauncherRoute(dev:string|null,inspector:string):'battle'|'fortress' {
    if(dev==='fortress'||dev==='battle')return dev;
    return inspector==='fortress'?'fortress':'battle';
}
export function storySaveSuffix(approved:boolean,preview:boolean):string{return approved?'.dev113':preview?'.dev111':'';}
export function tacticalSaveKey(base:string,suffix:string,storyScenario?:string):string{return base+suffix+(storyScenario?'.'+storyScenario:'');}

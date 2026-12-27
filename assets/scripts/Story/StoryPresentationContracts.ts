import type {StoryPosition} from './StoryLayout';
/** S2 resolved presentation snapshot: no runtime dependency on editor character library. */
export interface StoryCastCharacter {
    characterId:string;
    expression:string;
    portrait:string;
    /** Optional semantic action; static fallback ignores it. */
    motion?:string;
    position:StoryPosition;
}
/** S3-5 Stage 7: authoring and client share the ACG data contract. */
export type StoryACGKind='A01'|'A02'|'A03'|'A04'|'A05'|'A06'|'A07'|'A08'|'A09'|'A10'|'A12'|'A13'|'A14'|'A15'|'B01'|'B02'|'B03'|'B04'|'B05'|'B06'|'B07'|'B08'|'B09'|'B10'|'B11'|'B12'|'C01'|'C02'|'C03'|'C04'|'C05'|'C06'|'C07'|'C08'|'C09'|'C14'|'D01'|'D02'|'D03'|'D04'|'D05'|'D06'|'D07'|'D08'|'D09'|'D10'|'D11'|'E01'|'E02'|'E03'|'E04'|'E05'|'E06'|'E07'|'E08'|'E09'|'E10'|'E11'|'E12';
export interface StoryACGEffect {kind:StoryACGKind;target:string;startMs:number;durationMs:number;strength:number;wait:boolean;mode?:'in'|'out';direction?:'left'|'right'|'up'|'down';fromImage?:string;otherTarget?:string;frames?:string[];image?:string;fit?:'contain'|'cover';tone?:'day'|'dusk'|'night'|'dawn';charsPerSecond?:number;atChar?:number;keyword?:string;color?:string;sizePercent?:number;audio?:string;scope?:'phase'|'stop';}
export interface StoryLine {
    acgEffects?:StoryACGEffect[];
    speaker?:string; text:string;
    portrait?:string|null; image?:string|null;
    /** Legacy single-portrait action; cut-ins remain static. */
    motion?:string;
    /** Optional S2 multi-character stage (1..3); mutually exclusive with legacy portrait/image. */
    cast?:StoryCastCharacter[];
    /** Highlighted speaker must be present in cast; omitted means all characters fully visible. */
    speakerCharacterId?:string;
    /** Portrait/image display coordinates in normalized screen space [-1,1]. */
    position?:StoryPosition;
    /** S3-1: dim all figures independently of speaker identity. */
    dimAll?:boolean;
    music?:string|null; sfx?:string|null;
    /** dev_demo lines are NOT quotations from the official narrative text. */
    source?:'dev_demo';
}

/** A deterministic, idempotent, presentation-only trigger interpreter.
 * The battle authority is responsible for reporting round / defeated units.
 * No reward, step, progression or unit state is modified by dialogue playback.
 */
import type {StoryLine} from './StoryPresentationContracts';
export type CombatTriggerWhen =
    | {kind:'battleStart'}
    | {kind:'roundAtLeast';round:number}
    | {kind:'unitDefeated';unitId:string};
export interface StoryCombatEvent { id:string;when:CombatTriggerWhen;lines:StoryLine[]; }
export interface StoryCombatObservation {round:number;defeatedUnitIds:ReadonlyArray<string>;}
export class StoryCombatTriggers {
    private fired=new Set<string>();
    constructor(private readonly events:ReadonlyArray<StoryCombatEvent>){
      const ids=new Set<string>();
      for(const event of events){
        if(!/^[A-Za-z0-9._-]{1,64}$/.test(event.id)||ids.has(event.id)||!Array.isArray(event.lines))
          throw Error('STORY_COMBAT_EVENT_INVALID');
        ids.add(event.id);
      }
    }
    /** Return one event at a time; if UI is busy, callers must postpone observe(). */
    observe(o:StoryCombatObservation):StoryCombatEvent|null{
        for(const event of this.events){
            if(this.fired.has(event.id))continue;
            const w=event.when;
            const matched=w.kind==='battleStart'||
                w.kind==='roundAtLeast' && Number.isInteger(w.round) && o.round>=w.round||
                w.kind==='unitDefeated' && o.defeatedUnitIds.includes(w.unitId);
            if(matched){this.fired.add(event.id);return event;}
        }
        return null;
    }
    isFired(id:string):boolean{return this.fired.has(id);}
}

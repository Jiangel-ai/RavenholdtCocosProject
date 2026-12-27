import type {InventoryStorage} from '../Inventory/InventoryPersistence';
import {GlobalHeroRosterRH,emptyGlobalHeroSnapshotRH,validateGlobalHeroSnapshotRH} from './GlobalHeroStateRH';
import type {GlobalHeroSnapshotRH} from './GlobalHeroStateRH';

/** Local persistence is OFFLINE/DEVELOPMENT ONLY. Online hero state is owned by the server.
 * Staged write then in-memory swap: a write exception cannot create a phantom XP grant.
 */
export class HeroRosterStorageRH {
    private roster:GlobalHeroRosterRH;
    constructor(private readonly storage:InventoryStorage,private readonly key:string) {
        if (!key) throw Error('EMPTY_HERO_SAVE_KEY');
        const raw=storage.read(key);
        this.roster=new GlobalHeroRosterRH(raw===null ? emptyGlobalHeroSnapshotRH() :
            validateGlobalHeroSnapshotRH(JSON.parse(raw) as GlobalHeroSnapshotRH));
    }
    snapshot():GlobalHeroSnapshotRH {return this.roster.snapshot();}
    /** The callback only runs against a detached candidate. No partial commit on error. */
    transaction<T>(apply:(staged:GlobalHeroRosterRH)=>T):T {
        const candidate=new GlobalHeroRosterRH(this.roster.snapshot());
        const value=apply(candidate);
        const next=candidate.snapshot();
        this.storage.write(this.key,JSON.stringify(next));
        this.roster=candidate;
        return value;
    }
}

import {ScopedInventory,restoreScopedInventory,InventoryEntry,InventoryOwner,TransferContext} from './ScopedInventory';
import {InventoryStorage} from './InventoryPersistence';

/** One storage write commits loot and scene-object state together. */
export interface ExpeditionSaveV2 {
    version:2;
    inventory:Record<string,InventoryEntry[]>;
    scenes:Record<string,string[]>;
}
export interface ExpeditionSaveV3 {
    version:3;
    inventory:Record<string,InventoryEntry[]>;
    scenes:Record<string,string[]>;
    doorHp:Record<string,Record<string,number>>;
}
export class ExpeditionSave {
    readonly inventory:ScopedInventory;
    private scenes:Record<string,string[]>;
    private doorHp:Record<string,Record<string,number>>;
    constructor(private readonly storage:InventoryStorage,private readonly key:string,inventory:ScopedInventory,scenes:Record<string,string[]>={},doorHp:Record<string,Record<string,number>>={}) {
        this.inventory=inventory;this.scenes=scenes;this.doorHp=doorHp;
    }
    static load(storage:InventoryStorage,key:string):ExpeditionSave {
        const raw=storage.read(key);
        if(raw===null)return new ExpeditionSave(storage,key,new ScopedInventory());
        const parsed:unknown=JSON.parse(raw);
        if(!parsed||typeof parsed!=='object')throw Error('invalid expedition save');
        const data=parsed as {version?:number;inventory?:Record<string,InventoryEntry[]>;scenes?:Record<string,string[]>;doorHp?:Record<string,Record<string,number>>};
        if(data.version!==1&&data.version!==2&&data.version!==3)throw Error('unsupported save version');
        if(!data.inventory||typeof data.inventory!=='object'||Array.isArray(data.inventory))throw Error('invalid saved inventory');
        const inventory=restoreScopedInventory(data.inventory);
        const scenes:Record<string,string[]>={};
        if(data.version===2||data.version===3){
            if(!data.scenes||typeof data.scenes!=='object'||Array.isArray(data.scenes))throw Error('invalid scene state');
            for(const [id,opened] of Object.entries(data.scenes)){
                if(!id||!Array.isArray(opened)||opened.some(v=>typeof v!=='string'||!v)||new Set(opened).size!==opened.length)
                    throw Error('invalid opened objects');
                scenes[id]=[...opened];
            }
        }
        const doorHp:Record<string,Record<string,number>>={};
        if(data.version===3){
            if(!data.doorHp||typeof data.doorHp!=='object'||Array.isArray(data.doorHp))throw Error('invalid door hp state');
            for(const [scene,doors] of Object.entries(data.doorHp)){
                if(!scene||!doors||typeof doors!=='object'||Array.isArray(doors))throw Error('invalid door hp scene');
                doorHp[scene]={};
                for(const [door,hp] of Object.entries(doors)){
                    if(!door||!Number.isSafeInteger(hp)||hp<0)throw Error('invalid door hp');
                    doorHp[scene][door]=hp;
                }
            }
        }
        return new ExpeditionSave(storage,key,inventory,scenes,doorHp);
    }
    opened(scenarioId:string):readonly string[] {return [...(this.scenes[scenarioId]||[])];}
    remainingDoorHp(scenarioId:string,doorId:string):number|undefined {return this.doorHp[scenarioId]?.[doorId];}
    /** Persist partial door damage before updating the live scene object. */
    setDoorHp(scenarioId:string,doorId:string,hp:number):void {
        if(!scenarioId||!doorId||!Number.isSafeInteger(hp)||hp<0)throw Error('invalid door hp');
        const doorHp={...this.doorHp,[scenarioId]:{...(this.doorHp[scenarioId]||{}),[doorId]:hp}};
        this.storage.write(this.key,JSON.stringify({version:3,inventory:this.inventory.snapshot(),scenes:this.scenes,doorHp} as ExpeditionSaveV3));
        this.doorHp=doorHp;
    }
    save():void {
        this.storage.write(this.key,JSON.stringify({version:3,inventory:this.inventory.snapshot(),scenes:this.scenes,doorHp:this.doorHp} as ExpeditionSaveV3));
    }
    /** Persist an inventory transfer before mutating the live inventory. */
    transfer(from:InventoryOwner,to:InventoryOwner,itemId:string,amount:number,context:TransferContext):boolean {
        const staged=restoreScopedInventory(this.inventory.snapshot());
        if(!staged.transfer(from,to,itemId,amount,context))return false;
        this.storage.write(this.key,JSON.stringify({version:3,inventory:staged.snapshot(),scenes:this.scenes,doorHp:this.doorHp} as ExpeditionSaveV3));
        if(!this.inventory.transfer(from,to,itemId,amount,context))throw Error('inventory changed during transfer');
        return true;
    }
    /** Persist consumption before mutating the live inventory. Zero-count entries disappear. */
    consume(owner:InventoryOwner,itemId:string,amount:number):boolean {
        const staged=restoreScopedInventory(this.inventory.snapshot());
        if(!staged.consume(owner,itemId,amount))return false;
        this.storage.write(this.key,JSON.stringify({version:3,inventory:staged.snapshot(),scenes:this.scenes,doorHp:this.doorHp} as ExpeditionSaveV3));
        if(!this.inventory.consume(owner,itemId,amount))throw Error('inventory changed during consumption');
        return true;
    }
    /** Inventory is staged separately. No in-memory or disk state changes on failed write. */
    claim(scenarioId:string,objectId:string,loot:readonly {itemId:string;quantity:number}[],teamId:string):boolean {
        if(this.opened(scenarioId).includes(objectId))return false;
        const next=restoreScopedInventory(this.inventory.snapshot());
        for(const item of loot)next.add({scope:'team',id:teamId},item.itemId,item.quantity);
        const scenes={...this.scenes,[scenarioId]:[...this.opened(scenarioId),objectId]};
        this.storage.write(this.key,JSON.stringify({version:3,inventory:next.snapshot(),scenes,doorHp:this.doorHp} as ExpeditionSaveV3));
        // Mutate the shared inventory only after the single persistent commit succeeds.
        for(const item of loot)this.inventory.add({scope:'team',id:teamId},item.itemId,item.quantity);
        this.scenes=scenes;
        return true;
    }
}

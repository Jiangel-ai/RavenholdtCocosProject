import {ScopedInventory,restoreScopedInventory,InventoryEntry,InventoryOwner,TransferContext} from './ScopedInventory';
/** A versioned save payload; the host application supplies the storage implementation. */
export interface InventorySaveV1 {
    version:1;
    inventory:Record<string,InventoryEntry[]>;
}
export interface InventoryStorage {
    read(key:string):string|null;
    write(key:string,value:string):void;
}
export function saveInventories(inventory:ScopedInventory,storage:InventoryStorage,key:string):void {
    if(!key)throw Error('empty save key');
    storage.write(key,JSON.stringify({version:1,inventory:inventory.snapshot()} as InventorySaveV1));
}
export function loadInventories(storage:InventoryStorage,key:string):ScopedInventory {
    const raw=storage.read(key);
    if(raw===null)return new ScopedInventory();
    const data:unknown=JSON.parse(raw);
    if(!data||typeof data!=='object'||(data as InventorySaveV1).version!==1||
        !(data as InventorySaveV1).inventory||typeof (data as InventorySaveV1).inventory!=='object'||
        Array.isArray((data as InventorySaveV1).inventory))throw Error('invalid inventory save');
    return restoreScopedInventory((data as InventorySaveV1).inventory);
}
/** Inventory operations exposed to battle/expedition hosts with an explicit access context. */
export class InventoryCoordinator {
    constructor(readonly inventory:ScopedInventory,private readonly storage:InventoryStorage,private readonly saveKey:string) {}
    transfer(from:InventoryOwner,to:InventoryOwner,itemId:string,amount:number,context:TransferContext):boolean {
        if(!this.inventory.transfer(from,to,itemId,amount,context))return false;
        saveInventories(this.inventory,this.storage,this.saveKey);return true;
    }
    consume(owner:InventoryOwner,itemId:string,amount:number):boolean {
        if(!this.inventory.consume(owner,itemId,amount))return false;
        saveInventories(this.inventory,this.storage,this.saveKey);return true;
    }
}

/** Four independent inventory ownership scopes. No implicit shared item pool. */
export type InventoryScope='account'|'expedition'|'team'|'unit';
export interface InventoryOwner { scope:InventoryScope; id:string; }
export interface InventoryEntry { itemId:string; quantity:number; }
export interface TransferContext { phase:'preparation'|'expedition'|'battle'; allowedInBattle?:boolean; withinReach?:boolean; actionAvailable?:boolean; }
const key=(o:InventoryOwner)=>`${o.scope}:${o.id}`;
const valid=(n:number)=>Number.isSafeInteger(n)&&n>0;
/** Storage-agnostic domain service; persist via snapshot/load at expedition checkpoints. */
export class ScopedInventory {
    private bags=new Map<string,Map<string,number>>();
    quantity(owner:InventoryOwner,itemId:string):number {return this.bags.get(key(owner))?.get(itemId)||0;}
    entries(owner:InventoryOwner):InventoryEntry[] {return [...(this.bags.get(key(owner))||new Map()).entries()].map(([itemId,quantity])=>({itemId,quantity}));}
    add(owner:InventoryOwner,itemId:string,amount:number):void {
        if(!owner.id||!itemId||!valid(amount))throw Error('invalid inventory addition');
        const k=key(owner),bag=this.bags.get(k)||new Map<string,number>();
        const next=(bag.get(itemId)||0)+amount;
        if(!Number.isSafeInteger(next))throw Error('inventory overflow');
        bag.set(itemId,next);this.bags.set(k,bag);
    }
    consume(owner:InventoryOwner,itemId:string,amount:number):boolean {
        if(!valid(amount))throw Error('invalid inventory consumption');
        const bag=this.bags.get(key(owner));if(!bag||(bag.get(itemId)||0)<amount)return false;
        const next=bag.get(itemId)!-amount;
        if(next===0)bag.delete(itemId);else bag.set(itemId,next);
        if(bag.size===0)this.bags.delete(key(owner));
        return true;
    }
    transfer(from:InventoryOwner,to:InventoryOwner,itemId:string,amount:number,context:TransferContext):boolean {
        if(key(from)===key(to))return false;
        const pair=`${from.scope}>${to.scope}`;
        const allowed=pair==='account>expedition'?context.phase==='preparation':
            ['expedition>team','team>expedition','team>unit','unit>team'].includes(pair)&&context.phase!=='preparation';
        if(!allowed||context.phase==='battle'&&!(context.allowedInBattle&&context.withinReach&&context.actionAvailable))return false;
        if(!valid(amount)||this.quantity(from,itemId)<amount)return false;
        // Check destination overflow before mutating the source.
        if(!Number.isSafeInteger(this.quantity(to,itemId)+amount))return false;
        this.consume(from,itemId,amount);this.add(to,itemId,amount);return true;
    }
    snapshot():Record<string,InventoryEntry[]> {
        const result:Record<string,InventoryEntry[]>={};
        for(const [owner,bag] of this.bags)result[owner]=[...bag].map(([itemId,quantity])=>({itemId,quantity}));
        return result;
    }
}

/** Strict restoration helper: rejects malformed saves without mutating a live inventory. */
export function restoreScopedInventory(data:Record<string,InventoryEntry[]>):ScopedInventory {
    const restored=new ScopedInventory();
    for(const [owner,entries] of Object.entries(data)){
        const separator=owner.indexOf(':');
        const scope=owner.slice(0,separator) as InventoryScope;
        const id=owner.slice(separator+1);
        if(separator<=0||!id||!['account','expedition','team','unit'].includes(scope)||!Array.isArray(entries))
            throw Error('invalid inventory owner');
        const seen=new Set<string>();
        for(const entry of entries){
            if(!entry||typeof entry.itemId!=='string'||!entry.itemId||seen.has(entry.itemId)||!valid(entry.quantity))
                throw Error('invalid inventory entry');
            seen.add(entry.itemId);restored.add({scope,id},entry.itemId,entry.quantity);
        }
    }
    return restored;
}

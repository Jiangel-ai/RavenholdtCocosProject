/** P1-B2+C headless client contract tests. Real HTTP server covered in Python. */
import { configureOnlineFortressSession, clearOnlineFortressSession, requireOnlineFortressSession, isOnlineFortressRequired, bootstrapOnlineFortress } from '../assets/scripts/Fortress/Online/OnlineFortressGateway';
import type { OnlineFortressBoot, OnlineResponse, OnlineWire } from '../assets/scripts/Fortress/Online/OnlineFortressGateway';
import { createOnlineFortressTransport } from '../assets/scripts/Fortress/Online/OnlineFortressTransport';
import type { FortressContent, FortressSnapshot } from '../assets/scripts/Fortress/FortressContracts';
function check(p:unknown,msg:string):void { if(!p)throw new Error('P1-B2C '+msg); }
const u=(s:unknown)=>JSON.stringify({code:0,msg:'ok',data:s,serverTime:1000});
const snapshot={fortress:{level:1,version:1,lastSettledAt:1},resources:{wood:100,gems:0},
    storageCap:{wood:500,gems:50},capOfflineH:6,queueSlots:{base:2,paidExt:0,monthlyCard:0,total:2},
    stamina:{current:5,lastRegenAt:1,cards:{}},buildings:[{buildingId:'HL01',level:1}],buildQueue:[],
    tech:{done:[],researching:[]}} as FortressSnapshot;
const content={version:4,resources:[{id:'wood',name:'木材'},{id:'gems',name:'宝石'}],
    buildings:[{id:'HL01',name:'大厅'},{id:'FX99',name:'新建筑'}]} as FortressContent;
const catalog={contentVersion:4,contentReleaseId:'test',resources:[
    {id:'wood',name:'木材',visible:true},{id:'gems',name:'宝石',visible:true}],
    buildings:[{id:'HL01',name:'大厅',maxLevel:2,regionId:'keep'},
        {id:'FX99',name:'新建筑',maxLevel:1,regionId:null}]};
const responses:OnlineResponse[]=[];
const calls:Array<{method:string;url:string;body:string|null;bearer:string}>=[];
let failNext=false;
const wire:OnlineWire={send:async(method,url,bearer,body)=>{
    calls.push({method,url,body,bearer});
    if(failNext){failNext=false;throw new Error('unknown delivery');}
    const next=responses.shift();
    if (!next)throw new Error('no fixture for '+method+' '+url);
    return next;
}};
const session={baseUrl:'http://127.0.0.1:8877',accessToken:'t'.repeat(48),wire,
    uuidV4:()=> '6c2fa992-a747-4e65-b274-a66b7e1c1e63'};
async function main():Promise<void>{
    requireOnlineFortressSession(true);
    check(isOnlineFortressRequired(),'release gate');
    configureOnlineFortressSession(session);
    check(!!session.accessToken,'session');
    responses.push({status:200,body:u({playerId:'1',isNew:false})},
        {status:200,body:u({snapshot,stateRevision:'1',contentVersion:4})},
        {status:200,body:u(catalog)});
    const boot=await bootstrapOnlineFortress(session,content);
    check(boot.catalog.resources.some(r=>r.id==='gems'),'extensible resources');
    check(boot.catalog.buildings.some(b=>b.id==='FX99'),'extensible buildings');
    check(calls.length===3 && calls.every(c=>c.bearer===session.accessToken),'bearer protected bootstrap');
    const transport=createOnlineFortressTransport(boot);
    responses.push({status:200,body:u({code:0,snapshot:{...snapshot,fortress:{...snapshot.fortress,version:2}},
        stateRevision:'2',payload:{ok:true},requestId:'a'})},
        {status:200,body:u({code:0,snapshot:{...snapshot,fortress:{...snapshot.fortress,version:3}},
        stateRevision:'3',payload:{ok:true},requestId:'b'})});
    const p1=transport.dispatch({kind:'upgrade',buildingId:'HL01'},'a');
    const p2=transport.dispatch({kind:'collect'},'b');
    const [ack1,ack2]=await Promise.all([p1,p2]);
    check(ack1.code===0 && ack2.code===0 && transport.stateRevision==='3','serialized revisions');
    const posts=calls.filter(c=>c.method==='POST' && c.url.includes('/v1/fortress/'));
    check(JSON.parse(posts[0].body!).expectedRevision==='1','first revision');
    check(JSON.parse(posts[1].body!).expectedRevision==='2','second revision');
    check(posts[1].url.endsWith('/v1/fortress/collect'),'collect is atomic endpoint');
    // A timeout could happen after server commit: retry must reuse original JSON byte-for-byte.
    failNext=true;
    const unknown=await transport.dispatch({kind:'research',techId:'cl_01'},'retry-id');
    check(unknown.retryable,'timeout remains uncertain');
    const blocked=await transport.dispatch({kind:'claimProduction'},'later-id');
    check(blocked.retryable && blocked.message==='PENDING_UNCERTAIN_COMMAND','block later commands');
    const firstBody=calls[calls.length-1].body;
    responses.push({status:200,body:u({code:0,snapshot,stateRevision:'4',payload:{ok:true},replayed:true})});
    const recovered=await transport.dispatch({kind:'research',techId:'cl_01'},'retry-id');
    check(!recovered.retryable && recovered.replayed && transport.stateRevision==='4','replay recovery');
    check(calls[calls.length-1].body===firstBody,'exact original payload replay');
    // Multi-device conflict: resync authoritative latest snapshot, never write on old revision.
    responses.push({status:409,body:JSON.stringify({code:3001,msg:'CONFLICT_VERSION',data:null})},
        {status:200,body:u({snapshot,stateRevision:'8',contentVersion:4})});
    const conflict=await transport.dispatch({kind:'upgrade',buildingId:'HL01'},'conflict-id');
    check(conflict.code===3001 && !conflict.retryable && transport.stateRevision==='8','conflict resync');
    responses.push({status:200,body:u({playerId:'1',isNew:false})},
        {status:200,body:u({snapshot,stateRevision:'8',contentVersion:4})},
        {status:200,body:u({...catalog,contentVersion:5})});
    let mismatch=false;
    try{await bootstrapOnlineFortress(session,content);}catch(e){mismatch=String(e).includes('VERSION_MISMATCH');}
    check(mismatch,'reject content mismatch');
    let refused=false;
    try{configureOnlineFortressSession({...session,baseUrl:'http://example.org'});}catch(_){refused=true;}
    check(refused,'reject public plaintext transport');
    clearOnlineFortressSession();
    requireOnlineFortressSession(false);
    console.log('P1-B2+C online client tests PASS (FIFO/versions/retry/conflict/catalog/security)');
}
void main().catch(e=>{console.error(e);throw e;});

import { OnlineBattleClient } from '../assets/scripts/Battle/Online/OnlineBattleClient';
import type { OnlineResponse,OnlineWire } from '../assets/scripts/Fortress/Online/OnlineFortressGateway';
const responses:OnlineResponse[]=[];
const requests:Array<{url:string;body:string|null}>=[];
let failNext=false;
const env=(data:unknown)=>({status:200,body:JSON.stringify({code:0,msg:'ok',data})});
const wire:OnlineWire={send:async(method,url,bearer,body)=>{
    requests.push({url,body});if(!bearer)throw Error('NO_BEARER');
    if(failNext){failNext=false;throw Error('timeout unknown');}
    const reply=responses.shift();if(!reply)throw Error('unexpected request');return reply;
}};
const id='4e9267c1-d7fd-4cff-bb8a-d4148d520002';
const client=new OnlineBattleClient({baseUrl:'http://127.0.0.1:8877',accessToken:'a'.repeat(48),wire,uuidV4:()=>id});
const check=(c:unknown,msg:string)=>{if(!c)throw Error(msg);};
async function main():Promise<void>{
    responses.push(env({sessionId:'s1',scenarioId:'lab',step:0,contentSha256:'a'.repeat(64),expiresAt:42,
        battle:{phase:'player',outcome:null,round:1,state:{}}}));
    await client.enter('lab','1');
    check(client.session?.step===0,'entry');
    const cmd={type:'endHero' as const,unitId:'guardian.1'};
    failNext=true;
    try{await client.act(cmd);}catch(e){check(String(e).includes('PENDING_UNCERTAIN'),'uncertain status');}
    const orig=requests[1].body;
    try{await client.act(cmd);throw Error('should block');}catch(e){check(String(e).includes('PENDING_UNCERTAIN'),'block next');}
    responses.push(env({sessionId:'s1',step:1,battle:{phase:'player',outcome:null,round:1,state:{}}}));
    await client.retryPending();
    check(requests[2].body===orig,'same bytes after retry');
    check(client.session?.step===1,'step updated');
    responses.push(env({sessionId:'s1',outcome:'defeat',credited:{accountItems:{},fortressResources:{}},stateRevision:'2'}));
    await client.forfeit();check(client.session===null,'closed');
    let blocked=false;try{new OnlineBattleClient({baseUrl:'http://example.org',accessToken:'a'.repeat(48)});}catch(_){blocked=true;}
    check(blocked,'public http blocked');
    console.log('P2 client transport PASS (auth/entry/FIFO/uncertain-retry/session/forfeit)');
}
void main().catch(e=>{console.error(e);throw e;});

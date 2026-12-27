/** Authenticated read-only story selection. No client-side completion APIs. */
import {createOnlineXhrWire} from '../Fortress/Online/OnlineFortressGateway';
import type {OnlineFortressSession} from '../Fortress/Online/OnlineFortressGateway';
import {normalizeStoryCatalog} from './StoryModel';
import type {StoryCatalog,StoryStatus} from './StoryModel';
export class StoryOnlineClient {
    constructor(private readonly session:OnlineFortressSession){}
    private async request(path:string,body:string|null):Promise<Record<string,unknown>>{
        const wire=this.session.wire??createOnlineXhrWire();
        const response=await wire.send(body===null?'GET':'POST',this.session.baseUrl.replace(/\/$/,'')+path,
              this.session.accessToken,body);
        if(response.status>=500)throw Error('STORY_SERVER_UNAVAILABLE');
        let env:Record<string,unknown>;
        try{env=JSON.parse(response.body);}catch(_){throw Error('STORY_INVALID_RESPONSE');}
        if(!env ||env.code!==0||response.status<200||response.status>=300)
            throw Error('STORY_REQUEST_REJECTED_'+String(env?.code));
        if(!env.data||typeof env.data!=='object')throw Error('STORY_INVALID_RESPONSE');
        return env.data as Record<string,unknown>;
    }
    async catalog():Promise<StoryCatalog>{return normalizeStoryCatalog(await this.request('/v1/story/catalog',null));}
    async authorize(nodeId:string):Promise<{nodeId:string;status:StoryStatus;scenarioId:string|null;hasDialogue:boolean;battleReady:boolean}>{
        const d=await this.request('/v1/story/authorize',JSON.stringify({nodeId}));
        if(d.nodeId!==nodeId || !['cleared','current'].includes(String(d.status)))throw Error('STORY_INVALID_AUTHORIZATION');
        return d as unknown as {nodeId:string;status:StoryStatus;scenarioId:string|null;hasDialogue:boolean;battleReady:boolean};
    }
}

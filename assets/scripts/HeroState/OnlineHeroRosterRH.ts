/** Authenticated, read-only roster access. Never persist an online roster to localStorage. */
import {createOnlineXhrWire} from '../Fortress/Online/OnlineFortressGateway';
import type {OnlineFortressSession} from '../Fortress/Online/OnlineFortressGateway';
import type {ServerHeroRosterRH} from './HeroRosterViewRH';
export async function loadOnlineHeroRosterRH(session:OnlineFortressSession):Promise<ServerHeroRosterRH[]> {
    const wire=session.wire??createOnlineXhrWire();
    const response=await wire.send('GET',session.baseUrl.replace(/\/$/,'')+'/v1/heroes/roster',session.accessToken,null);
    if(response.status<200||response.status>=300)throw Error('HERO_ROSTER_SERVER_REJECTED');
    let env:unknown;
    try {env=JSON.parse(response.body);}catch(_) {throw Error('HERO_ROSTER_BAD_JSON');}
    if(!env||typeof env!=='object'||(env as any).code!==0 ||
        !Array.isArray((env as any).data?.heroes))throw Error('HERO_ROSTER_INVALID_RESPONSE');
    const heroes=(env as any).data.heroes as ServerHeroRosterRH[];
    for(const h of heroes){
        if(!h||typeof h.instanceId!=='string'||typeof h.templateId!=='string'||
            !Number.isInteger(h.level)||h.level<1||h.level>65||
            !Number.isInteger(h.star)||h.star<1||h.star>6||
            !Number.isInteger(h.experience)||h.experience<0||
            !Array.isArray(h.equippedSkillIds)||!h.expedition||
            !['healthy','light','retired'].includes(h.expedition.injury))
            throw Error('HERO_ROSTER_INVALID_HERO');
    }
    return heroes;
}

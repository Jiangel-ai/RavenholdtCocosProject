import { JsonAsset, resources } from 'cc';
import { parseBattleContentPackV11 } from '../V11/ContentValidator';
import type { BattleContentPackV11 } from '../V11/Contracts';

/** Isolated optional v11 JsonAsset loader. Never attempts to parse a v10 published pack. */
export function loadBattlePackV11(contentName: string): Promise<BattleContentPackV11> {
    if (!/^v11packs\/[a-zA-Z0-9_-]+$/.test(contentName)) {
        return Promise.reject(Error('invalid v11 content path'));
    }
    return new Promise((resolve, reject) => {
        resources.load(contentName, JsonAsset, (error, asset) => {
            if (error || !asset) { reject(error || Error('v11 pack missing')); return; }
            try { resolve(parseBattleContentPackV11(asset.json)); }
            catch (validationError) { reject(validationError); }
        });
    });
}

/** Pure test-only helpers; never used by runtime. */
declare function require(name:string):any;
export const cloneFixture=<T>(value:T):T=>JSON.parse(JSON.stringify(value));
export function loadDevelopmentFixture():any{return JSON.parse(require('fs').readFileSync('assets/resources/ravenholdt/m1-development-battle.json','utf8'));}

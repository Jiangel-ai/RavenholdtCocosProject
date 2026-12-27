/** Visual-only mapping contract for authored story units, including cloned templates. */
const assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),Module=require('module');
const compiled=path.join(__dirname,'.build-view-run');const original=Module._load;
Module._load=function(n,...args){return original.call(this,n==='cc'?path.join(compiled,'tests/cc-runtime-stub.js'):n,...args)};
const {unitActorArtId,heroArtId,battleArtPath}=require(path.join(compiled,'assets/scripts/BattleView/presentation/GothicBattleArt.js'));
let count=0;const eq=(a,b)=>{assert.equal(a,b);count++};
const expected={'rh.lorn':'lorn','rh.elia':'elia','rh.kai':'kai','rh.veil':'veil','story.bandit':'enemy','story.bandit.leader':'bandit_leader','story.s33.archer':'archer','story.s33.pursuer':'pursuer','story.driver':'driver'};
const root=path.join(__dirname,'../assets/resources');
for(const packName of ['story-battles','story-dev113-approved','story-dev101-candidate']){
 const pack=require(path.join(root,'v11packs',packName+'.json'));
 for(const scenario of pack.scenarios){for(const u of scenario.units){const base=u.templateId.split('__story__')[0];const art=unitActorArtId(u.templateId);eq(art,expected[base]||'enemy');eq(fs.existsSync(path.join(root,battleArtPath('actor',art)+'.png')),true);}}
}
for(const [id,art] of Object.entries(expected)){eq(unitActorArtId(id),art);eq(unitActorArtId(id+'__story__fixture'),art);}
eq(heroArtId('rh.lorn__story__story.0-2.lorn'),'lorn');eq(heroArtId('story.driver'),null);eq(unitActorArtId('unknown.template'),'enemy');eq(unitActorArtId('rh.training.occultist'),'enemy');
console.log('DEV1165_ENEMY_ART_OK assertions='+count);

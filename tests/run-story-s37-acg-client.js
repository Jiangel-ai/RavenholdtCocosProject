// Headless integration: real product StoryDialogueView and StoryACGPlayer, cc API test double.
const assert=require('node:assert/strict'),path=require('node:path'),Module=require('node:module');
const base=path.join(__dirname,'.build-view-run'),stubPath=path.join(base,'tests/cc-runtime-stub.js'),cc=require(stubPath);
const original=Module._load;Module._load=function(n,...a){return original.call(this,n==='cc'?stubPath:n,...a)};
class AudioClip{constructor(key){this.key=key;}}
class AudioSource extends cc.Component{constructor(){super();this.volume=1;this.loop=false;this.plays=0;this.stops=0;this.pauses=0;}play(){this.plays++;}stop(){this.stops++;}pause(){this.pauses++;}}
class RichText extends cc.Component{string='';}
Object.assign(cc,{AudioSource,AudioClip,RichText});
const originalLoad=cc.resources.load;let deferred=[];cc.resources.load=(p,ctor,cb)=>{
 if(ctor===cc.SpriteFrame){if(p.includes('missing'))return cb(Error('missing'),null);return cb(null,new cc.SpriteFrame(p.includes('bg')?1920:600,p.includes('bg')?1080:1000));}
 if(ctor===AudioClip){if(p.includes('defer')){deferred.push(()=>cb(null,new AudioClip(p)));return;}return cb(null,new AudioClip(p));}return originalLoad(p,ctor,cb);
};
const {StoryDialogueView}=require(path.join(base,'assets/scripts/Story/StoryDialogueView.js'));
const api=require('../tools/story-studio/public/acg-contract.js');const client=require(path.join(base,'assets/scripts/Story/StoryACGContract.generated.js')).StoryACG;
const find=(n,name)=>n.name===name?n:n.children.map(c=>find(c,name)).find(Boolean);
const all=(n,cls)=>[...(n.getComponent(cls)?[n.getComponent(cls)]:[]),...n.children.flatMap(c=>all(c,cls))];
const node=(r,n)=>{const v=find(r,n);assert.ok(v,n);return v;};
const emit=(r,n)=>node(r,n).emit(n==='StoryNextCatch'?cc.Node.EventType.TOUCH_END:cc.Button.EventType.CLICK,{});
const tick=(v,ms)=>{while(ms>0){const step=Math.min(50,ms);v.tick(step/1000);ms-=step;}};
const line=()=>({text:'等等……追兵接近了！',speakerCharacterId:'lorn',cast:[{characterId:'lorn',portrait:'lorn',position:{x:-.4,y:0,scale:1}},{characterId:'elia',portrait:'elia',position:{x:.4,y:0,scale:1}}]});
const make=(id,l,extra={})=>({...api.create(id,api.effectTargets(id,l)[0],l),durationMs:1000,strength:100,...extra});
const root=new cc.Node('root');let checked=0,done=0;
const create=(lines,phase='scene')=>new StoryDialogueView(root,lines,phase,()=>done++,'bg');
const near=(a,b,t=.01)=>assert.ok(Math.abs(a-b)<=t,`${a} != ${b}`);
for(const id of Object.keys(api.definitions)){
 const l=line();let c=make(id,l);if(id==='A04')c.target='elia';if(id==='A03')c.fromImage='old';if(id==='A15')c.frames=['f1','f2','f3'];if(id==='C14')c.image='cg';if(['E09','E10','E11'].includes(id))c.audio='test/audio';if(id==='E03'){c.atChar=2;l.acgEffects=[make('E01',l),c];}else if(id==='E12'){c.mode='out';l.acgEffects=[make('E10',l,{audio:'test/audio',durationMs:2000}),c];}else l.acgEffects=[c];
 assert.deepEqual(client.validate(l),api.validate(l),id+' contract parity');assert.deepEqual(api.validate(l),[],id+' valid');
 const v=create([l]);const a=node(root,'StoryCastCharacter_0'),b=node(root,'StoryCastCharacter_1'),bg=node(root,'StorySingleBackground'),text=node(root,'DialogueText'),box=node(root,'StoryTextBackdrop');
 const x=a.getPosition().x,y=a.getPosition().y,bx=b.getPosition().x;const orig=a.getComponent(cc.Sprite).spriteFrame;
 tick(v,350);
 switch(id){
 case'A01':assert.ok(a.getComponent(cc.UIOpacity).opacity<255);break;
 case'A02':assert.ok(a.getPosition().x>x&&a.getPosition().x< -292);break;
 case'A03':assert.ok(find(root,'ACG_PreviousExpression'));break;
 case'A04':assert.ok(a.getComponent(cc.UIOpacity).opacity<255&&b.getComponent(cc.UIOpacity).opacity>135);break;
 case'A05':assert.ok(a.getScale().x>1);break;
 case'A06':assert.notEqual(a.getPosition().x,x);break;
 case'A07':assert.ok(a.getPosition().y>y);break;
 case'A08':assert.ok(a.getScale().x<1);break;
 case'A09':assert.ok(a.getPosition().y<y);break;
 case'A10':assert.ok(a.getScale().x>1);break;
 case'A12':assert.ok(a.getComponent(cc.Sprite).color.r<255);break;
 case'A13':assert.ok(a.getScale().x>1);break;
 case'A14':assert.ok(a.getPosition().x>x&&b.getPosition().x<bx);break;
 case'A15':assert.notEqual(a.getComponent(cc.Sprite).spriteFrame,orig);break;
 case'C01':case'C02':case'C08':case'D07':assert.ok(node(root,'ACG_'+id).getComponent(cc.UIOpacity).opacity>0);break;
 case'C03':assert.notEqual(node(root,'StoryACGStage').getPosition().x,0);break;
 case'C04':case'C05':assert.ok(bg.getScale().x>1);break;
 case'C06':case'C07':assert.ok(node(root,'ACG_'+id).getComponent(cc.Graphics).ops.length>0);break;
 case'C09':tick(v,400);assert.equal(bg.getComponent(cc.Sprite).grayscale,true);break;
 case'C14':assert.ok(node(root,'ACG_CGImage').getComponent(cc.Sprite).spriteFrame);break;
 case'E01':case'E02':case'E03':assert.ok(text.getComponent(cc.Label).string.length<l.text.length);break;
 case'E04':assert.match(node(root,'ACG_RichText').getComponent(RichText).string,/<color=/);break;
 case'E05':assert.notEqual(text.getPosition().x,0);break;
 case'E06':assert.match(node(root,'ACG_RichText').getComponent(RichText).string,/<size=/);break;
 case'E07':assert.notEqual(box.getPosition().x,0);break;
 case'E08':assert.ok(box.getComponent(cc.UIOpacity).opacity<255);break;
 case'E09':case'E10':case'E11':assert.ok(all(root,AudioSource).some(a=>a.plays===1&&a.clip.key==='test/audio'));break;
 case'E12':assert.ok(all(root,AudioSource).some(a=>a.volume<1&&a.volume>0));break;
 default:if(id[0]==='B')assert.ok(node(root,'ACG_'+id).getComponent(cc.Sprite).spriteFrame);else if(id[0]==='D')assert.ok(node(root,'ACG_'+id).getComponent(cc.Graphics).ops.length>0);else throw Error(id);
 }
 v.destroy();assert.equal(root.children.length,0,id+' cleanup');checked++;
}
console.log('ACG_CLIENT_EFFECT_PATHS_OK',checked);
// Lifecycle, carry identity, author terminal fade, pause, phase isolation, legacy compatibility.
let l=line();l.acgEffects=[make('D01',l,{scope:'phase'}),make('E10',l,{scope:'phase',audio:'music'})];
let l2=line();l2.acgEffects=[make('E12',l2,{mode:'out',durationMs:1000})];let l3=line();l3.acgEffects=[make('D01',l3,{scope:'stop'}),make('E10',l3,{scope:'stop'})];
let v=create([l,l2,l3]);tick(v,200);const rain=node(root,'ACG_D01'),audio=all(root,AudioSource).find(a=>a.clip.key==='music');assert.equal(audio.plays,1);emit(root,'StoryNextCatch');assert.equal(node(root,'ACG_D01'),rain);assert.equal(all(root,AudioSource).find(a=>a.clip.key==='music'),audio);tick(v,300);near(audio.volume,.7);emit(root,'StoryPause');tick(v,400);near(audio.volume,.7);assert.equal(audio.pauses,1);emit(root,'StoryPause');tick(v,200);near(audio.volume,.5);emit(root,'StoryNextCatch');assert.ok(!find(root,'ACG_D01'));assert.equal(audio.stops,1);emit(root,'StorySkip');assert.equal(root.children.length,0);
// Authored fade terminal state even on fast next; normal next preserves audio source.
l=line();l.acgEffects=[make('E10',l,{scope:'phase',audio:'music'}),make('E12',l,{mode:'out'})];v=create([l,line()]);tick(v,100);const m=all(root,AudioSource)[0];emit(root,'StoryNextCatch');assert.equal(all(root,AudioSource)[0],m);near(m.volume,0);v.destroy();
// Typing: first click reveals, second advances. Auto waits; pause freezes clock.
l=line();l.acgEffects=[make('E01',l,{durationMs:4000}),make('E03',l,{atChar:2,durationMs:500})];v=create([l,line()]);tick(v,100);assert.equal(node(root,'DialogueText').getComponent(cc.Label).string,'');emit(root,'StoryNextCatch');assert.equal(node(root,'DialogueText').getComponent(cc.Label).string,l.text);assert.equal(v.historyCount,0);emit(root,'StoryNextCatch');assert.equal(v.historyCount,1);v.destroy();
v=create([l,line()]);emit(root,'StoryAuto');tick(v,3000);assert.equal(v.historyCount,0);tick(v,1600);assert.equal(v.historyCount,1);v.destroy();
// Async callback after phase destruction cannot restart sound.
l=line();l.acgEffects=[make('E09',l,{audio:'defer'})];v=create([l]);const late=all(root,AudioSource)[0];v.destroy();deferred.splice(0).forEach(f=>f());assert.equal(late.plays,0);
// Missing frame falls back to current portrait; invalid data remains static; battle parent unaffected.
l=line();l.acgEffects=[make('A03',l,{fromImage:'missing'})];v=create([l]);tick(v,500);assert.ok(!find(root,'ACG_PreviousExpression'));v.destroy();
l=line();l.acgEffects=[{...make('A06',l),target:'unknown'}];v=create([l]);tick(v,500);near(node(root,'StoryCastCharacter_0').getPosition().x,-292);v.destroy();
l=line();l.acgEffects=[make('C03',l),make('D01',l,{scope:'phase'})];const battle=new cc.Node('BattleMap');root.addChild(battle);v=create([l],'inBattle');tick(v,350);near(battle.getPosition().x,0);assert.ok(!find(root,'StorySingleBackground'));v.destroy();assert.equal(root.children[0],battle);battle.destroy();
// Resolution rebuild retains carry node; line reset; phase close removes everything.
l=line();l.acgEffects=[make('D02',l,{scope:'phase'})];v=create([l]);const snow=node(root,'ACG_D02');cc.screen.windowSize={width:390,height:844};v.tick(0);assert.equal(node(root,'ACG_D02'),snow);near(snow.getComponent(cc.UITransform).contentSize.width,720*390/844);v.destroy();assert.equal(root.children.length,0);
console.log('ACG_CLIENT_LIFECYCLE_OK carry, fade, pause, typing, auto, late audio, fallback, battle isolation, resize');

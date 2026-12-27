const assert=require('node:assert/strict'),path=require('node:path'),Module=require('node:module');
const base=path.join(__dirname,'.build-view-run');const cc=require(path.join(base,'tests/cc-runtime-stub.js'));const old=Module._load;Module._load=function(n,...a){return old.call(this,n==='cc'?path.join(base,'tests/cc-runtime-stub.js'):n,...a)};
const {StoryDialogueView}=require(path.join(base,'assets/scripts/Story/StoryDialogueView.js'));
const layout=require(path.join(base,'assets/scripts/Story/StoryLayout.js'));
const find=(n,name)=>n.name===name?n:n.children.map(c=>find(c,name)).find(Boolean);
const load=cc.resources.load;cc.resources.load=(p,ctor,cb)=>ctor===cc.SpriteFrame?cb(null,new cc.SpriteFrame(p.includes('bg')?1920:600,p.includes('bg')?1080:1000)):load(p,ctor,cb);
const root=new cc.Node('root');const pos={x:0,y:0,scale:1,anchor:{horizontal:'left',vertical:'dialogueTop',offsetX:30,offsetY:0},sizeMode:'viewportHeight',sizeRatio:.5};
const lines=[{text:'test',speaker:'洛恩',speakerCharacterId:'lorn',dimAll:true,cast:[{characterId:'lorn',expression:'normal',portrait:'lorn',position:pos},{characterId:'kai',expression:'normal',portrait:'kai',position:{...pos,anchor:{horizontal:'center',vertical:'dialogueTop',offsetX:0,offsetY:0}}}]}];
let count=0;const near=(a,b)=>{assert.ok(Math.abs(a-b)<.01,`${a} != ${b}`);count++};
const view=new StoryDialogueView(root,lines,'scene',()=>{},'bg');
for(const [w,h] of [[1560,720],[1280,720],[2160,1620],[3440,1440],[1920,1200],[390,844]]){
 cc.screen.windowSize={width:w,height:h};view.tick(0);const width=720*w/h;
 const a=find(root,'StoryCastCharacter_0'),b=find(root,'StoryCastCharacter_1'),box=find(root,'StoryTextBackdrop'),bg=find(root,'StorySingleBackground'),modal=find(root,'StoryDialogueModal');
 const size=n=>n.getComponent(cc.UITransform).contentSize;
 near(size(modal).width,width);near(a.getPosition().x-size(a).width/2,-width/2+30);near(a.getPosition().y-size(a).height/2,box.getPosition().y+size(box).height/2);near(size(a).height,360);near(b.getPosition().x,0);assert.equal(a.getComponent(cc.UIOpacity).opacity,135);assert.equal(b.getComponent(cc.UIOpacity).opacity,135);count+=2;
 assert.ok(size(bg).width>=width-.01&&size(bg).height>=720-.01);count++;near(size(bg).width/size(bg).height,1920/1080);
 assert.equal(view.historyCount,0);count++;
}
view.destroy();cc.resources.load=load;
const p=layout.figureRect(960,true,{x:0,y:0,scale:1,anchor:{horizontal:'right',vertical:'dialogueBottom',offsetX:20,offsetY:0}},600,1000);near(p.x+p.width/2,460);near(p.y+p.height/2,245-155/2);
console.log('STORY_S31_LAYOUT_OK',count);

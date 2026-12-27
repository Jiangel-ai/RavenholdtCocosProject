/** P2-B headless real TS client modules — text, logs, controls, gate and input guard. */
const assert=require('assert');
const Module=require('module');
const path=require('path');
const base=path.join(__dirname,'.build-view-run');
const stub=require(path.join(base,'tests/cc-runtime-stub.js'));
const old=Module._load;
Module._load=function(name,parent,isMain){return old.call(this,name==='cc'?path.join(base,'tests/cc-runtime-stub.js'):name,parent,isMain);};
const {StoryDialogueFlow,previewStoryCatalog,setStorySelection,getStorySelection,clearStorySelection}=require(path.join(base,'assets/scripts/Story/StoryModel.js'));
const {StoryCombatTriggers}=require(path.join(base,'assets/scripts/Story/StoryCombatTriggers.js'));
const {StoryDialogueView}=require(path.join(base,'assets/scripts/Story/StoryDialogueView.js'));
const {StorySelectView}=require(path.join(base,'assets/scripts/Story/StorySelectView.js'));
const {TacticalUIFactory}=require(path.join(base,'assets/scripts/BattleView/common/TacticalUIFactory.js'));
const {StoryOnlineClient}=require(path.join(base,'assets/scripts/Story/StoryOnlineClient.js'));
const catalog=require('../assets/resources/story/story_catalog.json');
let n=0; const ok=(b,m)=>{assert(b,m);n++};
const find=(root,name)=>root.name===name?root:root.children.map(c=>find(c,name)).find(Boolean);
const emit=(root,name)=>{const node=find(root,name);ok(!!node,'node '+name);node.emit(stub.Button.EventType.CLICK,{propagationStopped:false});};
(async()=>{
  const local=previewStoryCatalog(catalog);
  ok(local.books[0].chapters.length===8,'first book 8 chapters');
  ok(local.books[0].chapters.flatMap(c=>c.sections).length===42,'first book 42 sections');
  ok(local.books[0].chapters[0].sections[0].status==='current','first node current');
  ok(local.books[0].chapters[0].sections[1].status==='locked','later node locked');
  const root=new stub.Node('root');
  let chosen=null;
  const sel=new StorySelectView(root,local,async(s)=>{chosen=s.id},()=>{});
  const b2=find(root,'Section_0-2');ok(!!b2,'locked section is rendered');
  ok(!b2.getComponent(stub.Button).interactable,'locked section not clickable');
  emit(root,'Section_0-1');await Promise.resolve();ok(chosen==='0-1','select current');sel.destroy();
  setStorySelection({nodeId:'0-1',status:'current',scenarioId:null,catalogVersion:catalog.version});
  ok(getStorySelection().nodeId==='0-1','scene handoff carries node only');
  let denied=false;try{setStorySelection({nodeId:'0-2',status:'locked',scenarioId:null,catalogVersion:catalog.version})}catch(e){denied=true}
  ok(denied,'locked handoff denied');clearStorySelection();
  const lines=[{speaker:'甲',text:'第一句'},{speaker:'乙',text:'第二句'},{speaker:'甲',text:'第三句'}];
  const flow=new StoryDialogueFlow(lines);ok(flow.history.length===0&&flow.current.text==='第一句','not pre-exposed');
  flow.next();ok(flow.history.length===1&&flow.current.text==='第二句','history only seen');
  flow.skip();ok(flow.finished&&flow.history.length===3,'skip finishes');
  let done=0;
  const overlay=new StoryDialogueView(root,lines,'inBattle',()=>done++);
  ok(find(root,'StoryDialogueModal')!==null,'battlefield modal created');
  ok(find(root,'StoryLog')!==null&&find(root,'StoryNextCatch')!==null,'log + click next');
  emit(root,'StoryLog');ok(find(root,'StoryDialogueHistory')!==null,'log popup');
  emit(root,'StoryLogClose');ok(!find(root,'StoryDialogueHistory'),'log can close');
  emit(root,'StoryAuto');ok(find(root,'StoryAutoLabel').getComponent(stub.Label).string==='自动:开','auto mode');
  emit(root,'StorySkip');ok(done===1&&!find(root,'StoryDialogueModal'),'skip closes modal');
  // S2: resolved cast paths must render multiple figures in the real Cocos dialogue view.
  const multi=[{speaker:'洛恩',text:'凯伊，准备！',speakerCharacterId:'lorn',cast:[
    {characterId:'lorn',expression:'normal',portrait:'ravenholdt/portraits/lorn',position:{x:-.6,y:-.1,scale:.9}},
    {characterId:'kai',expression:'normal',portrait:'ravenholdt/portraits/kai',position:{x:.6,y:-.1,scale:.9}}
  ]}];
  const castOverlay=new StoryDialogueView(root,multi,'scene',()=>{});
  ok(!!find(root,'StoryCastCharacter_0'),'first S2 cast figure renders');
  ok(!!find(root,'StoryCastCharacter_1'),'second S2 cast figure renders');
  ok(!find(root,'StoryCharacterOrImage'),'S2 cast does not double-render legacy portrait');
  castOverlay.destroy();

  const triggers=new StoryCombatTriggers([
    {id:'round-2',when:{kind:'roundAtLeast',round:2},lines},
    {id:'dead-unit',when:{kind:'unitDefeated',unitId:'enemy.1'},lines},
  ]);
  ok(triggers.observe({round:1,defeatedUnitIds:[]})===null,'not premature');
  ok(triggers.observe({round:2,defeatedUnitIds:[]}).id==='round-2','round2 triggers once');
  ok(triggers.observe({round:2,defeatedUnitIds:[]})===null,'cannot double trigger');
  ok(triggers.observe({round:2,defeatedUnitIds:['enemy.1']}).id==='dead-unit','defeated trigger');
  let blocked=true, pressed=0;
  const hud=new stub.Node('HUD');
  const factory=new TacticalUIFactory(()=>hud,()=>null,()=>blocked);
  const btn=factory.button('Action','attack',0,0,100,()=>pressed++);
  btn.emit(stub.Button.EventType.CLICK,{});ok(pressed===0,'battle UI blocked');
  blocked=false;btn.emit(stub.Button.EventType.CLICK,{});ok(pressed===1,'UI resumed after dialogue');
  const wire={send:async(method,url,token,body)=>{
    ok(token==='x'.repeat(40),'bearer supplied');
    if(url.endsWith('/authorize'))return{status:403,body:JSON.stringify({code:4503,data:null})};
    return{status:200,body:JSON.stringify({code:0,data:local})};
  }};
  const online=new StoryOnlineClient({baseUrl:'https://local.example',accessToken:'x'.repeat(40),wire});
  ok((await online.catalog()).activeNodeId==='0-1','online catalog accepted');
  await assert.rejects(online.authorize('0-2'),/STORY_REQUEST_REJECTED/);n++;
  console.log('P2B_STORY_CLIENT_OK',n);
})().catch(e=>{console.error(e.stack||e);process.exitCode=1});

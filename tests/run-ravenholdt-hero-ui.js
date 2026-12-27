/** Headless UI flow: fortress bottom nav -> hero details -> inventory -> potion -> hero progress. */
const assert=require('assert'),path=require('path'),Module=require('module');
const build=path.join(__dirname,'.build-view-run');
const ccPath=path.join(build,'tests/cc-runtime-stub.js');
const original=Module._load;
Module._load=function(name,parent,isMain){return original.call(this,name==='cc'?ccPath:name,parent,isMain)};
const cc=require(ccPath);
const {GameLauncher}=require(path.join(build,'assets/scripts/Entry/GameLauncher.js'));
cc.ResolutionPolicy={FIXED_HEIGHT:1,SHOW_ALL:2};
cc.Widget.prototype.updateAlignment=function(){};
cc.view.getFrameSize=()=>({width:1560,height:720});
const findNode=(root,name)=>{
 if(root.name===name)return root;
 for(const child of root.children){const found=findNode(child,name);if(found)return found;}
 return null;
};
const press=(root,name)=>{
 const node=findNode(root,name);assert(node,'UI missing '+name);
 assert(node.emit(cc.Button.EventType.CLICK),'UI button not wired '+name);
};
let n=0;const ok=(p,m)=>{assert(p,m);n++};
const flush=async()=>{for(let i=0;i<30;i++)await Promise.resolve()};
(async()=>{
 cc.sys.localStorage.clear();cc.director.__setScene(new cc.Node('Scene'));
 const launcher=new GameLauncher();launcher.sceneRole='fortress';launcher.node=new cc.Node('Root');
 cc.director.getScene().addChild(launcher.node);launcher.onLoad();launcher.start();await flush();
 ok(launcher.heroRosterButton?.active,'hero bottom entry visible');
 ok(launcher.inventoryButton?.active,'inventory bottom entry visible');
 launcher.inventoryButton.emit('touch-end');await flush();
 const view=launcher.heroRosterPanel;
 ok(view?.tab==='bag','inventory bottom entry opens inventory tab');
 ok(view.heroes.length===4&&view.heroes.every(h=>h.star===3&&h.level===1),'four owned SR start star3 level1');
 const account=launcher.developmentAccount();
 ok(account.quantity()===100,'100 initial consumables');
 const bagRoot=view.root;
 ok(!!findNode(bagRoot,'PotionItemSprite'),'potion asset wired to backpack');
 ok(!!findNode(bagRoot,'PotionStackCount'),'inventory stack label');
 press(bagRoot,'PotionUseFromInventory');
 ok(view.popup===true,'inventory opens quantity modal');
 press(bagRoot,'PotionTargetNext');
 ok(view.current().heroId==='kai','backpack potion can choose a different owned hero');
 press(bagRoot,'PotionTargetPrevious');
 ok(view.current().heroId==='lorn','backpack selector can return to Lorn');

 press(bagRoot,'PotionIncrement');
 ok(view.itemUseCount===2,'increase item usage amount');
 press(bagRoot,'PotionConfirm');
 ok(account.quantity()===98,'confirm deducts two items exactly once');
 const first=account.snapshot().roster.heroes[0];
 ok(first.build.level===2&&first.experience===100,'two potions grant 200 XP -> Lv2 100/150');
 view.showTab('heroes');
 ok(view.tab==='heroes','bottom hero navigation switches tab');
 ok(!!findNode(bagRoot,'HeroPortrait_'+first.build.heroId),'character portrait asset wired');
 ok(!!findNode(bagRoot,'StatVal_0'),'four-stat display wired');
 const charTitle=findNode(bagRoot,'HeroFullName').getComponent(cc.Label).string;
 ok(charTitle.includes('洛恩'),'first owned hero name displayed');
 const hpBefore=findNode(bagRoot,'StatVal_0').getComponent(cc.Label).string;
 ok(hpBefore!=='—' && Number(hpBefore)>0,'three-star real four stat from growth config');
 const expBefore=findNode(bagRoot,'HeroExperience').getComponent(cc.Label).string;
 ok(expBefore==='100 / 150','experience and required amount shown');
 ok(!!findNode(bagRoot,'HeroXPFill'),'experience bar uses XP fraction');
 const chooseKai=findNode(bagRoot,'HeroChoose_1');
 ok(!!chooseKai && chooseKai.emit('touch-end'),'hero roster portrait selection active');
 ok(view.current().heroId==='kai','Kai selected through roster');
 ok(findNode(bagRoot,'HeroFullName').getComponent(cc.Label).string.includes('凯伊'),'Kai details render');
 view.chosenId=first.instanceId;view.render();

 ok(!!findNode(bagRoot,'HeroEquipmentHeader'),'equipment slots present');
 ok(!!findNode(bagRoot,'HeroSkillsHeader'),'skill slots present');
 press(bagRoot,'ExperienceAdd');press(bagRoot,'PotionConfirm');
 ok(account.quantity()===97,'hero plus consumes one potion');
 ok(account.snapshot().roster.heroes[0].build.level===3&&account.snapshot().roster.heroes[0].experience===50,
   'level 2 100/150 + 100 -> Lv3 50/200');
 view.destroy();launcher.heroRosterPanel=null;
 await launcher.openHeroRosterPanel('heroes');
 ok(launcher.heroRosterPanel.heroes[0].level===3,'hero progress persisted after reentry');
 ok(account.quantity()===97,'no inventory reset on reentry');
 launcher.onDestroy();
 console.log('HERO_CULTIVATION_UI_OK '+n);
})().catch(e=>{console.error(e.stack||e);process.exitCode=1});

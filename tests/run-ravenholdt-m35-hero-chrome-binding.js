/** Exercises the production HeroRosterView with a serialized editor chrome prefab.
 * Headless deserialization is deliberately minimal and does not render pixels. */
const assert=require('assert'),fs=require('fs'),path=require('path'),Module=require('module');
const build=path.join(__dirname,'.build-view-run');const stub=path.join(build,'tests/cc-runtime-stub.js');
const old=Module._load;Module._load=function(n,p,m){return old.call(this,n==='cc'?stub:n,p,m)};
const cc=require(stub);const {HeroRosterViewRH}=require(path.join(build,'assets/scripts/HeroState/HeroRosterViewRH.js'));
const prefab=JSON.parse(fs.readFileSync(path.join(__dirname,'../assets/resources/ravenholdt/ui/HeroCollectionChromeRH.prefab')));
const nodeAt=id=>{
 const raw=prefab[id],n=new cc.Node(raw._name);n.setPosition(raw._lpos?.x||0,raw._lpos?.y||0);
 for(const c of raw._components||[]){const obj=prefab[c.__id__];
  if(obj.__type__==='cc.UITransform'){const u=n.addComponent(cc.UITransform);u.setContentSize(obj._contentSize.width,obj._contentSize.height)}
  if(obj.__type__==='cc.Label'){const l=n.addComponent(cc.Label);l.string=obj._string}
  if(obj.__type__==='cc.Button')n.addComponent(cc.Button);
 }
 for(const c of raw._children||[])n.addChild(nodeAt(c.__id__));return n;
};
cc.Prefab=class Prefab{};cc.instantiate=()=>nodeAt(1);
const load=cc.resources.load;cc.resources.load=function(p,ctor,cb){
 if(p==='ravenholdt/ui/HeroCollectionChromeRH')return cb(null,{});
 return load(p,ctor,cb);
};
cc.screen.windowSize={width:2160,height:1620};
let closed=0,count=0;
const v=new HeroRosterViewRH(new cc.Node('Parent'),()=>{closed++},{initialTab:'heroes'});
const find=(n,name)=>n.name===name?n:n.children.map(c=>find(c,name)).find(Boolean);
const chrome=find(v.root,'HeroCollectionChromeRH');assert(chrome);count++;
for(const name of ['TopHUD','BottomDock','HeaderTitle','Button_Close','Button_Home','Button_Heroes','Button_Bag']){
 assert(find(v.root,name),name);count++;
}
assert(find(v.root,'Button_Bag').emit(cc.Button.EventType.CLICK));count++;
assert.strictEqual(v.tab,'bag');count++;
assert(find(v.root,'HeaderTitle').getComponent(cc.Label).string.includes('背包'));count++;
assert(find(v.root,'Button_Heroes').emit(cc.Button.EventType.CLICK));count++;
assert.strictEqual(v.tab,'heroes');count++;
cc.screen.windowSize={width:3440,height:1440};v.refreshViewport();
assert.strictEqual(v.layout.mode,'expanded');count++;
assert(find(v.root,'Button_Close').emit(cc.Button.EventType.CLICK));count++;
assert.strictEqual(closed,1);count++;
v.destroy();
console.log('M35_HERO_PREFAB_BINDING_OK '+count);

import {Button,Color,Graphics,Label,Layers,Node,Sprite,SpriteFrame,UITransform,resources} from 'cc';
export const ST_BG=new Color(15,18,25,246), ST_PANEL=new Color(22,26,35,224),
 ST_INK=new Color(239,229,211,255),ST_DIM=new Color(169,170,178,255),ST_GOLD=new Color(184,142,75,255);
export function uiNode(parent:Node,name:string,x:number,y:number,w:number,h:number):Node{
 const n=new Node(name);n.layer=Layers.Enum.UI_2D;parent.addChild(n);
 n.addComponent(UITransform).setContentSize(w,h);n.setPosition(x,y);return n;
}
export function panel(parent:Node,name:string,x:number,y:number,w:number,h:number,c=ST_PANEL):Node{
 const n=uiNode(parent,name,x,y,w,h);const g=n.addComponent(Graphics);g.fillColor=c;
 g.rect(-w/2,-h/2,w,h);g.fill();return n;
}
export function label(parent:Node,name:string,text:string,x:number,y:number,w:number,h:number,size=21,color=ST_INK):Node{
 const n=uiNode(parent,name,x,y,w,h);const l=n.addComponent(Label);l.string=text;
 l.fontSize=size;l.lineHeight=Math.round(size*1.4);l.overflow=Label.Overflow.SHRINK;
 l.horizontalAlign=Label.HorizontalAlign.CENTER;l.verticalAlign=Label.VerticalAlign.CENTER;l.color=color;
 return n;
}
export function button(parent:Node,name:string,caption:string,x:number,y:number,w:number,h:number,
 onClick:()=>void, enabled=true):Node{
 const n=panel(parent,name,x,y,w,h,enabled?new Color(50,55,66,242):new Color(30,33,40,212));
 label(n,name+'Label',caption,0,0,w-12,h-4,Math.min(20,Math.max(14,h/3)),enabled?ST_INK:ST_DIM);
 const b=n.addComponent(Button);b.transition=Button.Transition.NONE;b.interactable=enabled;
 if(enabled) n.on(Button.EventType.CLICK,onClick);return n;
}
/** Asynchronous resource SpriteFrame loading; never use screenshot reference images as game art. */
export function sprite(parent:Node,name:string,path:string,x:number,y:number,w:number,h:number,fit:'stretch'|'contain'|'cover'='stretch',onSize?:(width:number,height:number)=>void):Node{
 const n=uiNode(parent,name,x,y,w,h);const s=n.addComponent(Sprite);s.sizeMode=Sprite.SizeMode.CUSTOM;
 const setFrame=(frame:SpriteFrame)=>{
   s.spriteFrame=frame;
   const f=frame as unknown as {originalSize?:{width:number;height:number};rect?:{width:number;height:number}};
   const rect=f.originalSize?.width&&f.originalSize?.height?f.originalSize:f.rect;
   // Use the original image rectangle, including transparent margins, as in the browser.
   (s as unknown as {trim:boolean}).trim=false;
   if(fit!=='stretch'){ 
     if(rect&&rect.width>0&&rect.height>0){
       const ratio=(fit==='cover'?Math.max:Math.min)(w/rect.width,h/rect.height);
       n.getComponent(UITransform)?.setContentSize(rect.width*ratio,rect.height*ratio);
     }
   }
   if(rect&&rect.width>0&&rect.height>0)onSize?.(rect.width,rect.height);
 };
 // Cocos Creator 3.8 normally registers PNG SpriteFrame as path + "/spriteFrame".
 // Custom SpriteFrame assets may be registered directly as path: try both.
 resources.load(path+'/spriteFrame',SpriteFrame,(err,asset)=>{
   if(!n.isValid)return;
   if(!err&&asset){setFrame(asset);return;}
   resources.load(path,SpriteFrame,(fallbackErr,fallbackAsset)=>{
     if(!fallbackErr&&fallbackAsset&&n.isValid)setFrame(fallbackAsset);
   });
 });
 return n;
}
export function swallow(e:any):void{if(e)e.propagationStopped=true;}

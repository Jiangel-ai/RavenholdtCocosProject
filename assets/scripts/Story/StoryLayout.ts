/** S3-1 shared geometry. Logical height 720, centered Cocos coordinates (+Y up).
 * Offsets are logical pixels, not device pixels. Anchor edges refer to the fitted image rectangle. */
export type StoryAnchorX='left'|'center'|'right';
export type StoryAnchorY='top'|'center'|'bottom'|'dialogueTop'|'dialogueBottom';
export interface StoryAnchor {horizontal:StoryAnchorX;vertical:StoryAnchorY;offsetX:number;offsetY:number;}
export interface StoryPosition {x:number;y:number;scale?:number;anchor?:StoryAnchor;sizeMode?:'scale'|'viewportWidth'|'viewportHeight';sizeRatio?:number;}
export interface StoryRect {x:number;y:number;width:number;height:number;}
export function dialogueRect(width:number,combat:boolean):StoryRect {
 return {x:0,y:combat?245:-250,width:Math.max(1,width-20),height:combat?155:205};
}
export function fitImage(width:number,height:number,sourceWidth:number,sourceHeight:number,fit:'contain'|'cover'|'stretch'='contain'):{width:number;height:number} {
 if(fit==='stretch'||!(sourceWidth>0&&sourceHeight>0))return {width,height};
 const r=fit==='cover'?Math.max(width/sourceWidth,height/sourceHeight):Math.min(width/sourceWidth,height/sourceHeight);
 return {width:sourceWidth*r,height:sourceHeight*r};
}
export function figureRect(width:number,combat:boolean,pos:StoryPosition,sourceWidth=330,sourceHeight=400,legacyStretch=false):StoryRect {
 const scale=Math.max(.3,Math.min(2,pos.scale??1));
 const ratio=Math.max(.05,Math.min(1.5,pos.sizeRatio??.5));
 const aspect=sourceWidth>0&&sourceHeight>0?sourceWidth/sourceHeight:330/400;
 const size=pos.sizeMode==='viewportWidth'?{width:width*ratio,height:width*ratio/aspect}:pos.sizeMode==='viewportHeight'?{width:720*ratio*aspect,height:720*ratio}:fitImage(330*scale,400*scale,sourceWidth,sourceHeight,legacyStretch&&!pos.anchor?'stretch':'contain');
 const a=pos.anchor;
 if(!a)return {x:Math.max(-1,Math.min(1,pos.x))*730,y:Math.max(-1,Math.min(1,pos.y))*310,...size};
 const box=dialogueRect(width,combat);
 const x=a.horizontal==='left'?-width/2+size.width/2+a.offsetX:a.horizontal==='right'?width/2-size.width/2-a.offsetX:a.offsetX;
 const y=a.vertical==='top'?360-size.height/2-a.offsetY:a.vertical==='bottom'?-360+size.height/2+a.offsetY:a.vertical==='dialogueTop'?box.y+box.height/2+size.height/2+a.offsetY:a.vertical==='dialogueBottom'?box.y-box.height/2-size.height/2-a.offsetY:a.offsetY;
 return {x,y,...size};
}
export function isDimmed(line:{dimAll?:boolean;speakerCharacterId?:string},characterId?:string):boolean {
 return line.dimAll===true||!!(characterId&&line.speakerCharacterId&&line.speakerCharacterId!==characterId);
}

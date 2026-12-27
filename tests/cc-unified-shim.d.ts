declare module 'cc' {
    export const Input: {EventType:{TOUCH_MOVE:string;TOUCH_END:string;TOUCH_CANCEL:string;MOUSE_MOVE:string;MOUSE_UP:string;MOUSE_LEAVE?:string}};
    export const input: {on(event:string,handler:(event:any)=>void,target?:unknown):void;off(event:string,handler:(event:any)=>void,target?:unknown):void};
    export const sys:{localStorage:{getItem(key:string):string|null;setItem(key:string,value:string):void}};
    export class Component {node:Node;scheduleOnce(callback:()=>void,delay:number):void;}
    export const _decorator:{ccclass(name:string):ClassDecorator;property(options?:{tooltip:string}):PropertyDecorator};
    export class JsonAsset {json:unknown;}
    export const resources:{load<T>(path:string,ctor:new (...args:any[])=>T,callback:(err:Error|null,asset:T|null)=>void):void};
    export class Color {constructor(r?:number,g?:number,b?:number,a?:number);}
    export class Node {
        static EventType:{TOUCH_END:string;TOUCH_START:string;TOUCH_MOVE:string;TOUCH_CANCEL:string;MOUSE_ENTER:string;MOUSE_LEAVE:string;MOUSE_WHEEL:string};
        constructor(name?:string);
        name:string;
        parent:Node|null;
        layer:number;
        isValid:boolean;
        active:boolean;
        children:Node[];
        addComponent<T>(ctor:new (...args:any[])=>T):T;
        getComponent<T>(ctor:new (...args:any[])=>T):T|null;
        setPosition(x:number,y:number,z?:number):void;
        setScale(x:number,y:number,z?:number):void;
        on(event:string,handler:(event:any)=>void,target?:unknown):void;
        addChild(node:Node):void;
        destroyAllChildren():void;
        destroy():void;
    }
    export class UITransform {
        contentSize:{width:number;height:number};
        anchorX:number;anchorY:number;
        setContentSize(width:number,height:number):void;
        convertToNodeSpaceAR(v:Vec3):Vec3;
        convertToWorldSpaceAR(v:Vec3):Vec3;
    }
    export class Button {
        static EventType: { CLICK: string };
        static Transition: { NONE: number };
        transition: number;
        interactable: boolean;
    }
    export class Canvas {}
    export class Camera {
        static ClearFlag:{SOLID_COLOR:number};
        static ProjectionType:{ORTHO:number};
        clearFlags:number;clearColor:Color;projection:number;orthoHeight:number;visibility:number;priority:number;
    }
    export class Vec3 {constructor(x?:number,y?:number,z?:number);x:number;y:number;z:number;}
    export class Widget {
        isAlignTop:boolean;isAlignBottom:boolean;isAlignLeft:boolean;isAlignRight:boolean;
        top:number;bottom:number;left:number;right:number;
        updateAlignment():void;
    }
    export class Graphics extends Component {
        fillColor:Color;strokeColor:Color;lineWidth:number;
        clear():void;rect(x:number,y:number,w:number,h:number):void;fill():void;stroke():void;
        moveTo(x:number,y:number):void;lineTo(x:number,y:number):void;circle(x:number,y:number,r:number):void;
    }
    export class Mask {static Type:{RECT:number};type:number;}
    export class SpriteFrame {originalSize:{width:number;height:number};}
    export class Sprite {static SizeMode:{CUSTOM:number};sizeMode:number;spriteFrame:SpriteFrame|null;}
    export class UIOpacity extends Component {opacity:number;}
    export class EventTouch {
        getAllTouches():{getUILocation():{x:number;y:number}}[];
    }
    export class Label {
        static HorizontalAlign:{CENTER:number};
        static VerticalAlign:{CENTER:number};
        static Overflow:{SHRINK:number};
        node:Node;string:string;fontSize:number;lineHeight:number;color:Color;
        horizontalAlign:number;verticalAlign:number;overflow:number;
    }
    export namespace Label {type HorizontalAlign=number;}
    export const Layers:{Enum:{UI_2D:number};BitMask:{UI_2D:number}};
    export const director:{getScene():Node|null};
    export const screen:{windowSize:{width:number;height:number}};
    export const view:{getDesignResolutionSize():{width:number;height:number}};
    export function find(path:string):Node|null;
}

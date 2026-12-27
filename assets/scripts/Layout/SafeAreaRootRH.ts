/** Reusable screen-UI prefab binding. No gameplay state or scene-camera changes. */
import {Node,UITransform} from 'cc';
import * as cocosRuntime from 'cc';
import type {ScreenLayoutRH} from './ScreenLayoutServiceRH';
export interface SafeAreaHostsRH {
    screenUIRoot:Node;safeAreaRoot:Node;topHUD:Node;leftRail:Node;rightRail:Node;
    bottomDock:Node;panelHost:Node;popupHost:Node;toastHost:Node;
}
function child(parent:Node,name:string):Node {
    const node=parent.children.find(n=>n.name===name);
    if(!node)throw Error(`[SafeAreaRootRH] ${parent.name}/${name} is missing`);
    return node;
}
/** Bind only editor-authored nodes. Never create fixed UI nodes with new Node(). */
export function bindSafeAreaHostsRH(screenUIRoot:Node):SafeAreaHostsRH {
    const safeAreaRoot=child(screenUIRoot,'SafeAreaRoot');
    return {screenUIRoot,safeAreaRoot,topHUD:child(safeAreaRoot,'TopHUD'),
        leftRail:child(safeAreaRoot,'LeftRail'),rightRail:child(safeAreaRoot,'RightRail'),
        bottomDock:child(safeAreaRoot,'BottomDock'),panelHost:child(safeAreaRoot,'PanelHost'),
        popupHost:child(safeAreaRoot,'PopupHost'),toastHost:child(safeAreaRoot,'ToastHost')};
}
/**
 * Call after instantiating the prefab on a Canvas. Creator's native SafeArea
 * component then handles notches/rounded corners. Do NOT also apply manual
 * pixel insets in this mode (that would double-inset the HUD).
 */
export function ensureNativeSafeAreaRH(hosts:SafeAreaHostsRH):boolean {
    const ctor=(cocosRuntime as unknown as {SafeArea?:new()=>object}).SafeArea;
    if(!ctor)return false;
    const node=hosts.safeAreaRoot as unknown as {
        getComponent:(ctor:new()=>object)=>object|null;
        addComponent:(ctor:new()=>object)=>object;
    };
    if(!node.getComponent(ctor))node.addComponent(ctor);
    return true;
}
/**
 * Layout the editor-authored host rectangles *inside* an already-sized safe
 * area. Call after native SafeArea has updated its UITransform, or from the
 * manual fallback. A host is an empty slot, not a dynamically built button.
 */
export function layoutSafeAreaHostsRH(hosts:SafeAreaHostsRH):void {
    const transform=hosts.safeAreaRoot.getComponent(UITransform);
    if(!transform)throw Error('[SafeAreaRootRH] SafeAreaRoot needs UITransform');
    const w=transform.contentSize.width,h=transform.contentSize.height;
    if(!Number.isFinite(w)||!Number.isFinite(h)||w<=0||h<=0){
        throw Error('[SafeAreaRootRH] invalid safe area dimensions');
    }
    const barH=Math.min(74,h/6),railW=Math.min(160,w/5);
    const railH=Math.max(0,h-2*barH);
    const place=(node:Node,x:number,y:number,width:number,height:number)=>{
        const ui=node.getComponent(UITransform);
        if(!ui)throw Error(`[SafeAreaRootRH] ${node.name} needs UITransform`);
        node.setPosition(x,y);ui.setContentSize(width,height);
    };
    place(hosts.topHUD,0,h/2-barH/2,w,barH);
    place(hosts.bottomDock,0,-h/2+barH/2,w,barH);
    place(hosts.leftRail,-w/2+railW/2,0,railW,railH);
    place(hosts.rightRail,w/2-railW/2,0,railW,railH);
    for(const host of [hosts.panelHost,hosts.popupHost,hosts.toastHost]){
        place(host,0,0,w,h);
    }
}
/** Explicit manual fallback for headless tests / platforms without native SafeArea. */
export function applyManualSafeAreaRH(hosts:SafeAreaHostsRH,layout:ScreenLayoutRH):void {
    const root=hosts.safeAreaRoot;
    const transform=root.getComponent(UITransform);
    if(!transform)throw Error('[SafeAreaRootRH] SafeAreaRoot needs UITransform');
    root.setPosition(layout.safeCenterX,layout.safeCenterY);
    transform.setContentSize(layout.safeWidth,layout.safeHeight);
    layoutSafeAreaHostsRH(hosts);
}

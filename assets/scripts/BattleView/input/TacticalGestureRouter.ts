import { input, Input } from 'cc';

/** One scene-wide pointer capture. Gesture ownership never leaks into authority or save data.
 * The global input stream is the only place where a gesture is committed/cancelled.
 * A source-node TOUCH_END may also occur; its handler is safe to call because
 * release() is idempotent, and the owning controller clears its session first.
 */
export type TacticalGestureOwner = 'map-deployment' | 'prediction';
export interface TacticalGestureHandlers {
    move(event: any): void;
    end(event: any): void;
    cancel(): void;
}
export class TacticalGestureRouter {
    private owner: TacticalGestureOwner | null = null;
    private handlers: TacticalGestureHandlers | null = null;
    private pointerId: number | null = null;
    get activeOwner(): TacticalGestureOwner | null { return this.owner; }
    capture(owner: TacticalGestureOwner, handlers: TacticalGestureHandlers, startEvent?: any): boolean {
        if (this.owner === owner) return true;
        if (this.owner !== null) return false;
        this.owner = owner;
        this.handlers = handlers;
        this.pointerId = typeof startEvent?.getID === 'function' ? startEvent.getID() : null;
        for (const kind of [Input.EventType.TOUCH_MOVE, Input.EventType.MOUSE_MOVE])
            input.on(kind, this.onMove, this);
        for (const kind of [Input.EventType.TOUCH_END, Input.EventType.MOUSE_UP])
            input.on(kind, this.onEnd, this);
        input.on(Input.EventType.TOUCH_CANCEL, this.onCancel, this);
        if ('MOUSE_LEAVE' in Input.EventType && Input.EventType.MOUSE_LEAVE)
            input.on(Input.EventType.MOUSE_LEAVE, this.onCancel, this);
        return true;
    }
    release(owner: TacticalGestureOwner): void {
        if (this.owner !== owner) return;
        this.detach();
    }
    cancelActive(): void {
        const handlers = this.handlers;
        if (!handlers) return;
        this.detach();
        handlers.cancel();
    }
    dispose(): void { this.cancelActive(); }
    private accepts(event: any): boolean {
        // Mouse streams may complete a touch initiated in a desktop browser.
        return this.pointerId === null || typeof event?.getID !== 'function' ||
            event.getID() === this.pointerId;
    }
    private readonly onMove = (event: any): void => {
        if (this.accepts(event)) this.handlers?.move(event);
    };
    private readonly onEnd = (event: any): void => {
        if (!this.accepts(event)) return;
        const handlers = this.handlers;
        this.detach();
        handlers?.end(event);
    };
    private readonly onCancel = (event?: any): void => {
        if (!this.accepts(event)) return;
        const handlers = this.handlers;
        this.detach();
        handlers?.cancel();
    };
    private detach(): void {
        if (!this.owner) return;
        for (const kind of [Input.EventType.TOUCH_MOVE, Input.EventType.MOUSE_MOVE])
            input.off(kind, this.onMove, this);
        for (const kind of [Input.EventType.TOUCH_END, Input.EventType.MOUSE_UP])
            input.off(kind, this.onEnd, this);
        input.off(Input.EventType.TOUCH_CANCEL, this.onCancel, this);
        if ('MOUSE_LEAVE' in Input.EventType && Input.EventType.MOUSE_LEAVE)
            input.off(Input.EventType.MOUSE_LEAVE, this.onCancel, this);
        this.owner = null;
        this.handlers = null;
        this.pointerId = null;
    }
}

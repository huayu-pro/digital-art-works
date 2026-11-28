/**
 * Round 12 unified pointer gesture finite-state machine.
 *
 * DOM-free: the adapter feeds raw events in and receives exactly one semantic
 * action per gesture through a single `dispatch`. Pointer capture is requested
 * through callbacks, clicks are deferred to `pointerup` so a drag never fires a
 * stray strum, and cancel/blur/lost-capture clear state without committing a
 * latent click.
 *
 * Round 13 adds the long-press "gather" (a still left press held for
 * `GESTURE_HOLD_MS`, promoted by `update(nowMs)`) and an optional Shift-drag
 * "cut" that replaces the Round 12 Shift orbit when the adapter asks for it.
 */

export const GESTURE_DRAG_THRESHOLD_PX = 3;
export const GESTURE_DOUBLE_CLICK_MS = 300;
export const GESTURE_DOUBLE_CLICK_DIST_PX = 12;
export const GESTURE_HOLD_MS = 550;

export type GestureState = "idle" | "pendingClick" | "pan" | "orbit" | "soil" | "quantum" | "gather" | "cut";
type DragState = "pan" | "orbit" | "soil" | "quantum" | "gather" | "cut";

function isDragState(state: GestureState): state is DragState {
  return state === "pan" || state === "orbit" || state === "soil" || state === "quantum" || state === "gather" || state === "cut";
}

export type DragPhase = "begin" | "move" | "end" | "cancel";

export type GestureAction =
  | { readonly type: "strum"; readonly x: number; readonly y: number }
  | { readonly type: "touchInk"; readonly x: number; readonly y: number }
  | {
      readonly type: "stir";
      readonly phase: DragPhase;
      readonly x: number;
      readonly y: number;
      readonly prevX: number;
      readonly prevY: number;
    }
  | { readonly type: "collapse"; readonly x: number; readonly y: number }
  | {
      readonly type: "potential";
      readonly phase: DragPhase;
      readonly x: number;
      readonly y: number;
      readonly prevX: number;
      readonly prevY: number;
    }
  | {
      readonly type: "orbit";
      readonly phase: DragPhase;
      readonly x: number;
      readonly y: number;
      readonly prevX: number;
      readonly prevY: number;
    }
  | {
      readonly type: "pan";
      readonly phase: DragPhase;
      readonly x: number;
      readonly y: number;
      readonly prevX: number;
      readonly prevY: number;
    }
  | {
      readonly type: "gather";
      readonly phase: DragPhase;
      readonly x: number;
      readonly y: number;
      readonly prevX: number;
      readonly prevY: number;
    }
  | {
      readonly type: "cut";
      readonly phase: DragPhase;
      readonly x: number;
      readonly y: number;
      readonly prevX: number;
      readonly prevY: number;
    }
  | { readonly type: "pause" }
  | { readonly type: "zoom"; readonly deltaY: number; readonly x: number; readonly y: number };

export type GestureDispatch = (action: GestureAction) => void;

export interface PointerDownInput {
  readonly pointerId: number;
  readonly button: number;
  readonly clientX: number;
  readonly clientY: number;
  readonly shiftKey: boolean;
}

export interface PointerMoveInput {
  readonly pointerId: number;
  readonly clientX: number;
  readonly clientY: number;
}

export interface PointerUpInput {
  readonly pointerId: number;
  readonly clientX: number;
  readonly clientY: number;
}

export interface GestureHooks {
  /** Ask the adapter to call `setPointerCapture(pointerId)`. */
  readonly capture?: (pointerId: number) => void;
  /** Ask the adapter to release capture. */
  readonly release?: (pointerId: number) => void;
  /** Injectable clock for deterministic tests. */
  readonly now?: () => number;
}

export interface GestureOptions {
  /** What a Shift + primary drag means: the Round 12 orbit (default) or the Round 13 wall cut. */
  readonly shiftAction?: "orbit" | "cut";
  /** Still-press duration that promotes a pending left click to a gather. */
  readonly holdMs?: number;
}

const LEFT = 0;
const MIDDLE = 1;
const RIGHT = 2;

export class PointerGestureFSM {
  private state: GestureState = "idle";
  private pointerId = -1;
  private button = -1;
  private startX = 0;
  private startY = 0;
  private prevX = 0;
  private prevY = 0;
  private lastX = 0;
  private lastY = 0;
  private spaceDown = false;
  private spaceUsedInDrag = false;
  private exceededThreshold = false;
  private lastLeftClickTime = -Infinity;
  private lastLeftClickX = 0;
  private lastLeftClickY = 0;
  private downTime = 0;

  private readonly dispatch: GestureDispatch;
  private readonly hooks: GestureHooks;
  private readonly now: () => number;
  private readonly shiftAction: "orbit" | "cut";
  private readonly holdMs: number;

  public constructor(dispatch: GestureDispatch, hooks: GestureHooks = {}, options: GestureOptions = {}) {
    this.dispatch = dispatch;
    this.hooks = hooks;
    this.now = hooks.now ?? (() => (typeof performance !== "undefined" ? performance.now() : Date.now()));
    this.shiftAction = options.shiftAction ?? "orbit";
    this.holdMs = options.holdMs ?? GESTURE_HOLD_MS;
  }

  public getState(): GestureState {
    return this.state;
  }

  public isDragging(): boolean {
    return isDragState(this.state);
  }

  public isSpaceDown(): boolean {
    return this.spaceDown;
  }

  public handlePointerDown(input: PointerDownInput): void {
    // Ignore extra pointers while one gesture owns the canvas.
    if (this.pointerId !== -1 && input.pointerId !== this.pointerId) return;
    this.pointerId = input.pointerId;
    this.button = input.button;
    this.startX = input.clientX;
    this.startY = input.clientY;
    this.prevX = input.clientX;
    this.prevY = input.clientY;
    this.lastX = input.clientX;
    this.lastY = input.clientY;
    this.exceededThreshold = false;
    this.downTime = this.now();

    if (input.shiftKey) {
      this.beginDrag(this.shiftAction);
      return;
    }
    if (input.button === MIDDLE) {
      this.beginDrag("pan");
      return;
    }
    if (input.button === LEFT && this.spaceDown) {
      this.spaceUsedInDrag = true;
      this.beginDrag("pan");
      return;
    }
    if (input.button === LEFT) {
      this.state = "pendingClick";
      this.hooks.capture?.(input.pointerId);
      return;
    }
    if (input.button === RIGHT) {
      this.state = "pendingClick";
      this.hooks.capture?.(input.pointerId);
    }
  }

  private beginDrag(state: "pan" | "orbit" | "cut"): void {
    this.state = state;
    this.hooks.capture?.(this.pointerId);
    this.emitDrag(state, "begin");
  }

  public handlePointerMove(input: PointerMoveInput): void {
    if (input.pointerId !== this.pointerId) return;
    this.lastX = input.clientX;
    this.lastY = input.clientY;
    if (this.state === "pendingClick") {
      const dx = input.clientX - this.startX;
      const dy = input.clientY - this.startY;
      if (Math.hypot(dx, dy) > GESTURE_DRAG_THRESHOLD_PX) {
        this.exceededThreshold = true;
        this.state = this.button === RIGHT ? "quantum" : "soil";
        this.emitDrag(this.state, "begin");
      }
      return;
    }
    if (this.isDragging()) {
      this.emitDrag(this.state, "move");
      this.prevX = input.clientX;
      this.prevY = input.clientY;
    }
  }

  public handlePointerUp(input: PointerUpInput): void {
    if (input.pointerId !== this.pointerId) return;
    this.lastX = input.clientX;
    this.lastY = input.clientY;
    const state = this.state;
    if (state === "pendingClick") {
      if (!this.exceededThreshold) {
        if (this.button === LEFT) this.commitLeftClick(input.clientX, input.clientY);
        else if (this.button === RIGHT) this.dispatch({ type: "collapse", x: input.clientX, y: input.clientY });
      }
      this.finish();
      return;
    }
    if (isDragState(state)) this.emitDrag(state, "end");
    this.finish();
  }

  /**
   * Frame tick: promotes a still left press held for `holdMs` to a gather.
   * Returns true on the frame the gather begins.
   */
  public update(nowMs: number): boolean {
    if (this.state !== "pendingClick" || this.button !== LEFT || this.exceededThreshold) return false;
    if (nowMs - this.downTime < this.holdMs) return false;
    this.state = "gather";
    this.prevX = this.lastX;
    this.prevY = this.lastY;
    this.emitDrag("gather", "begin");
    return true;
  }

  private commitLeftClick(x: number, y: number): void {
    const t = this.now();
    const dt = t - this.lastLeftClickTime;
    const dist = Math.hypot(x - this.lastLeftClickX, y - this.lastLeftClickY);
    if (dt <= GESTURE_DOUBLE_CLICK_MS && dist <= GESTURE_DOUBLE_CLICK_DIST_PX) {
      this.lastLeftClickTime = -Infinity; // do not chain a triple into a second double
      this.dispatch({ type: "touchInk", x, y });
      return;
    }
    this.lastLeftClickTime = t;
    this.lastLeftClickX = x;
    this.lastLeftClickY = y;
    this.dispatch({ type: "strum", x, y });
  }

  public handlePointerCancel(pointerId: number): void {
    if (pointerId !== this.pointerId) return;
    if (this.isDragging()) this.emitDrag(this.state, "cancel");
    this.finish(false);
  }

  /** Window blur or capture loss: abort without committing a latent click. */
  public handleAbort(): void {
    if (this.isDragging()) this.emitDrag(this.state, "cancel");
    this.finish(false);
  }

  private finish(releaseCapture = true): void {
    if (releaseCapture && this.pointerId !== -1) this.hooks.release?.(this.pointerId);
    this.state = "idle";
    this.pointerId = -1;
    this.button = -1;
    this.exceededThreshold = false;
  }

  private emitDrag(state: GestureState, phase: DragPhase): void {
    if (!isDragState(state)) return;
    const x = this.lastX;
    const y = this.lastY;
    const prevX = phase === "begin" ? this.startX : this.prevX;
    const prevY = phase === "begin" ? this.startY : this.prevY;
    switch (state) {
      case "pan":
        this.dispatch({ type: "pan", phase, x, y, prevX, prevY });
        break;
      case "orbit":
        this.dispatch({ type: "orbit", phase, x, y, prevX, prevY });
        break;
      case "soil":
        this.dispatch({ type: "stir", phase, x, y, prevX, prevY });
        break;
      case "quantum":
        this.dispatch({ type: "potential", phase, x, y, prevX, prevY });
        break;
      case "gather":
        this.dispatch({ type: "gather", phase, x, y, prevX, prevY });
        break;
      case "cut":
        this.dispatch({ type: "cut", phase, x, y, prevX, prevY });
        break;
    }
  }

  public handleKeyDown(code: string, repeat: boolean): void {
    if (code !== "Space" || repeat) return;
    this.spaceDown = true;
    // A fresh press is "unused" until a drag consumes it.
    this.spaceUsedInDrag = false;
    if (this.isDragging()) this.spaceUsedInDrag = true;
  }

  public handleKeyUp(code: string): void {
    if (code !== "Space") return;
    const wasDown = this.spaceDown;
    this.spaceDown = false;
    if (wasDown && !this.spaceUsedInDrag) this.dispatch({ type: "pause" });
    this.spaceUsedInDrag = false;
  }

  public handleWheel(deltaY: number, x: number, y: number): void {
    if (!Number.isFinite(deltaY)) return;
    this.dispatch({ type: "zoom", deltaY, x, y });
  }
}

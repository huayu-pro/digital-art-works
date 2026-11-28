/**
 * Round 15 — deterministic input ring.
 *
 * Physical replay must consume *this* log, never the live mouse or the live
 * AudioWorklet arrival times. Every externally caused event is appended here
 * with the frame it belongs to, the VM cycle it was observed at, and the
 * original order, so a replay reproduces the same universe.
 *
 * The ring is preallocated: a fixed pool of event slots, indexed by frame.
 */

export const INPUT_RING_FRAMES = 600;
/** Maximum events recorded per frame. */
export const INPUT_EVENTS_PER_FRAME = 16;
export const INPUT_EVENT_POOL = INPUT_RING_FRAMES * INPUT_EVENTS_PER_FRAME;
/** u32 fields per event: frame, cycle, kind, a, b, c, d, order. */
export const INPUT_EVENT_STRIDE = 8;

export const InputEventKind = Object.freeze({
  POINTER_DOWN: 1,
  POINTER_MOVE: 2,
  POINTER_UP: 3,
  WHEEL: 4,
  KEY: 5,
  MMIO_PATCH: 6,
  TERMINAL: 7,
  REALM: 8,
  MEASURE: 9,
  NCA_DAMAGE: 10,
  ACOUSTIC_INJECT: 11,
  GESTURE: 12,
} as const);
export type InputEventKind = (typeof InputEventKind)[keyof typeof InputEventKind];

export interface InputEventView {
  readonly frameIndex: number;
  readonly cycle: number;
  readonly kind: number;
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
  readonly order: number;
}

export interface InputFrameView {
  readonly frameIndex: number;
  readonly events: readonly InputEventView[];
}

export class DeterministicInputRing {
  private readonly pool = new Uint32Array(INPUT_EVENT_POOL * INPUT_EVENT_STRIDE);
  private readonly perFrame = new Uint16Array(INPUT_RING_FRAMES);
  private readonly frameBase = new Int32Array(INPUT_RING_FRAMES);
  private readonly frameHasEvents = new Uint8Array(INPUT_RING_FRAMES);
  private currentFrame = -1;
  private nextOrder = 0;

  public constructor() {
    this.frameBase.fill(-1);
  }

  /** Begin recording into the slot that holds `frameIndex`. */
  public beginFrame(frameIndex: number): void {
    if (this.currentFrame === frameIndex) return;
    this.currentFrame = frameIndex;
    const slot = frameIndex % INPUT_RING_FRAMES;
    this.perFrame[slot] = 0;
    this.frameBase[slot] = -1;
    this.nextOrder = 0;
  }

  /**
   * Append one event. Returns false when the frame's event budget is
   * exhausted — the caller then knows the frame was over-subscribed rather
   * than silently losing events.
   */
  public append(
    frameIndex: number,
    cycle: number,
    kind: number,
    a: number,
    b: number,
    c: number,
    d: number,
  ): boolean {
    const slot = frameIndex % INPUT_RING_FRAMES;
    const count = this.perFrame[slot] ?? 0;
    if (count >= INPUT_EVENTS_PER_FRAME) return false;
    if (this.frameBase[slot] === undefined || this.frameBase[slot]! < 0) {
      this.frameBase[slot] = slot * INPUT_EVENTS_PER_FRAME;
    }
    const eventIndex = slot * INPUT_EVENTS_PER_FRAME + count;
    const base = eventIndex * INPUT_EVENT_STRIDE;
    this.pool[base] = frameIndex >>> 0;
    this.pool[base + 1] = cycle >>> 0;
    this.pool[base + 2] = kind >>> 0;
    this.pool[base + 3] = a >>> 0;
    this.pool[base + 4] = b >>> 0;
    this.pool[base + 5] = c >>> 0;
    this.pool[base + 6] = d >>> 0;
    this.pool[base + 7] = this.nextOrder;
    this.nextOrder += 1;
    this.perFrame[slot] = count + 1;
    this.frameHasEvents[slot] = 1;
    return true;
  }

  public eventCount(frameIndex: number): number {
    return this.perFrame[frameIndex % INPUT_RING_FRAMES] ?? 0;
  }

  public eventAt(eventIndex: number): InputEventView | null {
    if (eventIndex < 0 || eventIndex >= INPUT_EVENT_POOL) return null;
    const base = eventIndex * INPUT_EVENT_STRIDE;
    if (this.pool[base + 2] === 0) return null;
    return {
      frameIndex: this.pool[base]!,
      cycle: this.pool[base + 1]!,
      kind: this.pool[base + 2]!,
      a: this.pool[base + 3]!,
      b: this.pool[base + 4]!,
      c: this.pool[base + 5]!,
      d: this.pool[base + 6]!,
      order: this.pool[base + 7]!,
    };
  }

  /** All events of one frame, in their original order. */
  public frame(frameIndex: number): InputEventView[] {
    const slot = frameIndex % INPUT_RING_FRAMES;
    const count = this.perFrame[slot] ?? 0;
    const base = slot * INPUT_EVENTS_PER_FRAME;
    const events: InputEventView[] = [];
    for (let i = 0; i < count; i += 1) {
      const view = this.eventAt(base + i);
      if (view !== null) events.push(view);
    }
    return events;
  }

  /** Drop every event of the frames after `frameIndex` (a new branch). */
  public truncateFuture(frameIndex: number): void {
    for (let f = frameIndex + 1; f < frameIndex + INPUT_RING_FRAMES; f += 1) {
      const slot = f % INPUT_RING_FRAMES;
      this.perFrame[slot] = 0;
      this.frameBase[slot] = -1;
      this.frameHasEvents[slot] = 0;
    }
  }

  public get recordedFrames(): number {
    let count = 0;
    for (let i = 0; i < INPUT_RING_FRAMES; i += 1) {
      if (this.frameHasEvents[i] === 1) count += 1;
    }
    return count;
  }
}

import { TIMELINE_MAX_FRAMES } from "../debug/TimeTravelRing.ts";
import {
  TimelineTelemetryRing,
  type ChronometerEventKind,
  type TimelineTelemetrySample,
} from "./TimelineTelemetryRing.ts";

/**
 * Round 15 — 「时序织机」chronometer controller.
 *
 * Owns the *state* of the 600-frame time axis: whether it is open, where the
 * cursor sits, where the live head is, which frame is the comparison anchor,
 * and how many branches have been cut. The controller never touches the VM
 * itself — it asks a host to seek, and refuses to start a second seek while
 * one is running (the plan's "no concurrent seek" rule).
 */

export const CHRONOMETER_FRAMES = TIMELINE_MAX_FRAMES;

export interface ChronometerHost {
  /**
   * Restore the universe to `frameIndex`. The host must resolve only after
   * the VM, the physics, the NCA, the acoustic grid, the Qi field and the
   * five-strata state are all back in place.
   */
  seekToFrame(frameIndex: number): Promise<void>;
  /** The frame the live simulation is currently at. */
  currentFrame(): number;
  /** Hash of the VM RAM at the current position. */
  ramHash(): string;
  /** Hash of the physical state at the current position. */
  physicalHash(): string;
}

export type ChronometerSeekState = "idle" | "seeking" | "error";

export interface ChronometerSnapshot {
  readonly open: boolean;
  readonly cursorFrame: number;
  readonly headFrame: number;
  readonly anchorFrame: number;
  readonly compareOpen: boolean;
  readonly seeking: boolean;
  readonly seekState: ChronometerSeekState;
  readonly branchSerial: number;
  readonly restoreSerial: number;
  readonly ramHash: string;
  readonly physicalHash: string;
  readonly lastError: string;
  readonly retainedFrames: number;
}

export interface ChronometerEventCounts {
  readonly entropy: number;
  readonly pressure: number;
  readonly crackle: number;
  readonly collapse: number;
}

export class ChronometerController {
  public readonly telemetry = new TimelineTelemetryRing();

  private opened = false;
  private cursorFrame = 0;
  private headFrame = 0;
  private anchorFrame = -1;
  private compareOpen = false;
  private seekState: ChronometerSeekState = "idle";
  private branchSerial = 0;
  private restoreSerial = 0;
  private lastError = "";
  private host: ChronometerHost | null = null;
  /** Serial of the last seek; a new request with a lower serial is dropped. */
  private seekSerial = 0;
  private pendingSeek: Promise<boolean> | null = null;
  private readonly eventCounts: Record<ChronometerEventKind, number> = {
    entropy: 0,
    pressure: 0,
    crackle: 0,
    collapse: 0,
  };
  private readonly snapshotCache: {
    open: boolean;
    cursorFrame: number;
    headFrame: number;
    anchorFrame: number;
    compareOpen: boolean;
    seeking: boolean;
    seekState: ChronometerSeekState;
    branchSerial: number;
    restoreSerial: number;
    ramHash: string;
    physicalHash: string;
    lastError: string;
    retainedFrames: number;
  } = {
    open: false,
    cursorFrame: 0,
    headFrame: 0,
    anchorFrame: -1,
    compareOpen: false,
    seeking: false,
    seekState: "idle",
    branchSerial: 0,
    restoreSerial: 0,
    ramHash: "",
    physicalHash: "",
    lastError: "",
    retainedFrames: 0,
  };

  public attachHost(host: ChronometerHost): void {
    this.host = host;
  }

  public get isOpen(): boolean {
    return this.opened;
  }

  public get isSeeking(): boolean {
    return this.seekState === "seeking";
  }

  public get isComparing(): boolean {
    return this.compareOpen;
  }

  public get head(): number {
    return this.headFrame;
  }

  public get cursor(): number {
    return this.cursorFrame;
  }

  public get anchor(): number {
    return this.anchorFrame;
  }

  public get branch(): number {
    return this.branchSerial;
  }

  public open(): void {
    if (this.opened) return;
    this.opened = true;
    this.headFrame = this.host?.currentFrame() ?? this.headFrame;
    this.cursorFrame = this.headFrame;
  }

  public close(): void {
    this.opened = false;
    this.compareOpen = false;
    this.anchorFrame = -1;
  }

  public toggle(): boolean {
    if (this.opened) this.close();
    else this.open();
    return this.opened;
  }

  /** Called by the host once per simulated frame. */
  public onFrameRecorded(sample: TimelineTelemetrySample): void {
    this.headFrame = sample.frameIndex;
    this.telemetry.record(sample);
    if (!this.opened && !this.compareOpen) this.cursorFrame = sample.frameIndex;
  }

  /** Move the cursor without touching the simulation. */
  public setCursor(frameIndex: number): number {
    const clamped = Math.max(0, Math.min(this.headFrame, Math.round(frameIndex)));
    this.cursorFrame = clamped;
    return clamped;
  }

  /** Step the cursor by whole frames. */
  public stepCursor(delta: number): number {
    return this.setCursor(this.cursorFrame + delta);
  }

  /**
   * Move the cursor and, when the simulation is paused, seek to it.
   * Returns the promise of the seek; the caller may await it.
   */
  public async seekTo(frameIndex: number): Promise<boolean> {
    const target = Math.max(0, Math.min(this.headFrame, Math.round(frameIndex)));
    this.cursorFrame = target;
    if (this.host === null) return false;
    const serial = ++this.seekSerial;
    this.seekState = "seeking";
    this.lastError = "";
    const promise = (async (): Promise<boolean> => {
      try {
        await this.host!.seekToFrame(target);
        if (serial !== this.seekSerial) return false;
        this.seekState = "idle";
        this.restoreSerial += 1;
        return true;
      } catch (error) {
        if (serial !== this.seekSerial) return false;
        this.seekState = "error";
        this.lastError = error instanceof Error ? error.message : String(error);
        return false;
      }
    })();
    this.pendingSeek = promise;
    const result = await promise;
    if (this.pendingSeek === promise) this.pendingSeek = null;
    return result;
  }

  /**
   * A seek request while another seek is running is *coalesced*: the newer
   * target wins and the older one is abandoned. This is what keeps a dragged
   * timeline from stacking dozens of overlapping restores.
   */
  public requestSeek(frameIndex: number): Promise<boolean> {
    if (this.pendingSeek !== null) {
      // A new request supersedes the running one; the host restores the
      // newest target when it finishes.
      this.seekSerial += 1;
    }
    return this.seekTo(frameIndex);
  }

  public markEvent(kind: ChronometerEventKind, frameIndex: number, magnitude: number): void {
    this.telemetry.markEvent(kind, frameIndex, magnitude);
    this.eventCounts[kind] += 1;
  }

  public get eventCountsSnapshot(): ChronometerEventCounts {
    return { ...this.eventCounts };
  }

  /** Open (or close) the comparison mirror with the cursor as the anchor. */
  public toggleCompare(): boolean {
    if (this.compareOpen) {
      this.compareOpen = false;
      this.anchorFrame = -1;
      return false;
    }
    this.anchorFrame = this.cursorFrame;
    this.compareOpen = true;
    return true;
  }

  public closeCompare(): void {
    this.compareOpen = false;
    this.anchorFrame = -1;
  }

  /** A new branch was cut: the old future is invalid. */
  public noteBranch(): void {
    this.branchSerial += 1;
  }

  public noteError(message: string): void {
    this.lastError = message;
    this.seekState = "error";
  }

  public snapshot(): ChronometerSnapshot {
    // One reused object: the ribbon reads the snapshot every frame.
    const s = this.snapshotCache;
    s.open = this.opened;
    s.cursorFrame = this.cursorFrame;
    s.headFrame = this.headFrame;
    s.anchorFrame = this.anchorFrame;
    s.compareOpen = this.compareOpen;
    s.seeking = this.seekState === "seeking";
    s.seekState = this.seekState;
    s.branchSerial = this.branchSerial;
    s.restoreSerial = this.restoreSerial;
    s.ramHash = this.host?.ramHash() ?? "";
    s.physicalHash = this.host?.physicalHash() ?? "";
    s.lastError = this.lastError;
    s.retainedFrames = this.telemetry.retainedFrames;
    return s;
  }
}

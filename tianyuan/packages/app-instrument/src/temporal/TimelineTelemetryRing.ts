/**
 * Round 15 — 流年刻漏 telemetry ring.
 *
 * One fixed slot per retained frame. Struct-of-arrays, preallocated, zero
 * allocation on the hot path. The ribbon draws from this ring; the physical
 * keyframes live in their own arena.
 *
 * The four event classes the ribbon marks are real, measured quantities:
 *   - entropy   : Shannon entropy of the VM screen state (bits)
 *   - pressure  : FDTD peak absolute pressure of the frame
 *   - crackle   : the VM's real call-stack overflow serial
 *   - collapse  : the TDSE Born-collapse serial
 *
 * Nothing here is decorated on a timer: a mark appears only when the
 * underlying counter actually moved.
 */

export const TIMELINE_TELEMETRY_SLOTS = 600;

/** The four marked event classes. */
export const CHRONOMETER_EVENT_KINDS = Object.freeze([
  "entropy",
  "pressure",
  "crackle",
  "collapse",
] as const);

export type ChronometerEventKind = (typeof CHRONOMETER_EVENT_KINDS)[number];

export interface TimelineTelemetrySample {
  readonly frameIndex: number;
  /** Shannon entropy of the screen state, in bits. */
  readonly entropyBits: number;
  /** Number of RAM words that changed during the frame. */
  readonly ramMutationCount: number;
  /** FDTD peak absolute pressure of the frame. */
  readonly pressurePeak: number;
  /** The VM's call-stack overflow serial (Crackle). */
  readonly crackleSerial: number;
  /** The TDSE Born-collapse serial. */
  readonly collapseSerial: number;
  /** Hash of the physical state at this frame (0 when the backend has none). */
  readonly physicalHash: number;
}

export interface ChronometerEventMark {
  readonly frameIndex: number;
  readonly kind: ChronometerEventKind;
  readonly magnitude: number;
}

export interface TimelineTelemetrySnapshot {
  readonly slots: number;
  readonly oldestFrame: number;
  readonly newestFrame: number;
  readonly events: readonly ChronometerEventMark[];
}

/**
 * Rolling statistics used to separate a real event from the noise floor.
 * The plan requires at least 300 steady frames before any threshold is
 * trusted, so the estimator refuses to report a threshold before then.
 */
export class TelemetryThresholds {
  private readonly values: number[] = [];
  private readonly kind: ChronometerEventKind;
  private readonly minimumSamples: number;

  public constructor(kind: ChronometerEventKind, minimumSamples = 300) {
    this.kind = kind;
    this.minimumSamples = minimumSamples;
  }

  public observe(value: number): void {
    if (!Number.isFinite(value)) return;
    if (this.values.length >= this.minimumSamples * 2) this.values.shift();
    this.values.push(value);
  }

  public get sampleCount(): number {
    return this.values.length;
  }

  public get ready(): boolean {
    return this.values.length >= this.minimumSamples;
  }

  /** Median and median absolute deviation of the observed samples. */
  public stats(): { readonly median: number; readonly mad: number } | null {
    if (this.values.length === 0) return null;
    const sorted = [...this.values].sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    const median =
      sorted.length % 2 === 1
        ? sorted[mid]!
        : (sorted[mid - 1]! + sorted[mid]!) * 0.5;
    const deviations = this.values.map((v) => Math.abs(v - median)).sort((a, b) => a - b);
    const dmid = deviations.length >> 1;
    const mad =
      deviations.length % 2 === 1
        ? deviations[dmid]!
        : (deviations[dmid - 1]! + deviations[dmid]!) * 0.5;
    return { median, mad };
  }

  /**
   * The threshold above which a sample counts as a real event: the median
   * plus a robust multiple of the median absolute deviation, never below
   * the absolute floor.
   */
  public threshold(absoluteFloor: number, k = 6): number | null {
    const stats = this.stats();
    if (stats === null || !this.ready) return null;
    return Math.max(absoluteFloor, stats.median + k * stats.mad);
  }

  public get eventKind(): ChronometerEventKind {
    return this.kind;
  }
}

/**
 * Fixed-size telemetry ring. `record` never allocates.
 */
export class TimelineTelemetryRing {
  public readonly slots = TIMELINE_TELEMETRY_SLOTS;
  private readonly frameIndex = new Int32Array(TIMELINE_TELEMETRY_SLOTS);
  private readonly entropyBits = new Float32Array(TIMELINE_TELEMETRY_SLOTS);
  private readonly ramMutationCount = new Uint32Array(TIMELINE_TELEMETRY_SLOTS);
  private readonly pressurePeak = new Float32Array(TIMELINE_TELEMETRY_SLOTS);
  private readonly crackleSerial = new Int32Array(TIMELINE_TELEMETRY_SLOTS);
  private readonly collapseSerial = new Int32Array(TIMELINE_TELEMETRY_SLOTS);
  private readonly physicalHash = new Uint32Array(TIMELINE_TELEMETRY_SLOTS);
  private readonly filled = new Uint8Array(TIMELINE_TELEMETRY_SLOTS);
  private writeIndex = 0;
  private count = 0;
  private readonly marks: ChronometerEventMark[] = [];
  private readonly lastCrackle = new Map<number, number>();
  private readonly lastCollapse = new Map<number, number>();

  public constructor() {
    this.frameIndex.fill(-1);
    this.crackleSerial.fill(-1);
    this.collapseSerial.fill(-1);
  }

  public record(sample: TimelineTelemetrySample): void {
    const slot = this.writeIndex;
    this.frameIndex[slot] = sample.frameIndex;
    this.entropyBits[slot] = sample.entropyBits;
    this.ramMutationCount[slot] = sample.ramMutationCount;
    this.pressurePeak[slot] = sample.pressurePeak;
    this.crackleSerial[slot] = sample.crackleSerial;
    this.collapseSerial[slot] = sample.collapseSerial;
    this.physicalHash[slot] = sample.physicalHash;
    this.filled[slot] = 1;
    this.writeIndex = (slot + 1) % TIMELINE_TELEMETRY_SLOTS;
    if (this.count < TIMELINE_TELEMETRY_SLOTS) this.count += 1;
  }

  public get retainedFrames(): number {
    return this.count;
  }

  /** Slot that holds `frameIndex`, or -1. */
  public slotOf(frameIndex: number): number {
    for (let i = 0; i < this.count; i += 1) {
      const slot = (this.writeIndex - 1 - i + TIMELINE_TELEMETRY_SLOTS * 2) % TIMELINE_TELEMETRY_SLOTS;
      if (this.frameIndex[slot] === frameIndex) return slot;
    }
    return -1;
  }

  public sampleAt(slot: number): TimelineTelemetrySample | null {
    if (slot < 0 || slot >= TIMELINE_TELEMETRY_SLOTS || this.filled[slot] === 0) return null;
    return {
      frameIndex: this.frameIndex[slot]!,
      entropyBits: this.entropyBits[slot]!,
      ramMutationCount: this.ramMutationCount[slot]!,
      pressurePeak: this.pressurePeak[slot]!,
      crackleSerial: this.crackleSerial[slot]!,
      collapseSerial: this.collapseSerial[slot]!,
      physicalHash: this.physicalHash[slot]!,
    };
  }

  public get oldestFrame(): number {
    if (this.count === 0) return 0;
    const slot = (this.writeIndex - this.count + TIMELINE_TELEMETRY_SLOTS) % TIMELINE_TELEMETRY_SLOTS;
    return this.frameIndex[slot]!;
  }

  public get newestFrame(): number {
    if (this.count === 0) return 0;
    const slot = (this.writeIndex - 1 + TIMELINE_TELEMETRY_SLOTS) % TIMELINE_TELEMETRY_SLOTS;
    return this.frameIndex[slot]!;
  }

  /**
   * Record a real event. The caller has already decided that the underlying
   * counter actually moved; this only stores the mark.
   */
  public markEvent(kind: ChronometerEventKind, frameIndex: number, magnitude: number): void {
    this.marks.push({ frameIndex, kind, magnitude });
    if (this.marks.length > 4096) this.marks.shift();
  }

  /** True when the frame carries a new Crackle (stack overflow) serial. */
  public noteCrackle(frameIndex: number, serial: number): boolean {
    const previous = this.lastCrackle.get(frameIndex);
    if (previous !== undefined && previous === serial) return false;
    this.lastCrackle.set(frameIndex, serial);
    return true;
  }

  /** True when the frame carries a new Born-collapse serial. */
  public noteCollapse(frameIndex: number, serial: number): boolean {
    const previous = this.lastCollapse.get(frameIndex);
    if (previous !== undefined && previous === serial) return false;
    this.lastCollapse.set(frameIndex, serial);
    return true;
  }

  public snapshot(): TimelineTelemetrySnapshot {
    // The marks array is handed out as-is: the ribbon reads it every frame
    // and a copy would add GC pressure to the hot path.
    return {
      slots: this.count,
      oldestFrame: this.oldestFrame,
      newestFrame: this.newestFrame,
      events: this.marks,
    };
  }
}

/**
 * Shannon entropy of the byte histogram of the VM screen state, in bits.
 * The screen is 32768 words; only the low byte is used for the glyph code.
 */
const ENTROPY_HISTOGRAM = new Uint32Array(256);

export function screenEntropyBits(ram: Uint16Array, length = 32768): number {
  const histogram = ENTROPY_HISTOGRAM;
  histogram.fill(0);
  for (let i = 0; i < length; i += 1) {
    const word = ram[i] ?? 0;
    const code = word > 0x20 && word < 0x7f ? word - 0x20 : 0;
    histogram[code] = (histogram[code] ?? 0) + 1;
  }
  let entropy = 0;
  for (let i = 0; i < 256; i += 1) {
    const count = histogram[i] ?? 0;
    if (count === 0) continue;
    const p = count / length;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

/**
 * Round 14 Mode 4 — 因果丝线 · 机枢剧场.
 *
 * Every entry is a real instrument event (typed command, VM patch, measurement,
 * gather, wall cut, pointer input) with its entropy before/after, VM cycle,
 * simulation time and sequence numbers. Classification is a deterministic MDL
 * test, mirrored one-for-one by `causal_thread.wgsl` so the GPU readback and
 * this CPU reference agree.
 *
 *   IntentionalClick        an input event matches this event's pointer/time
 *                           window and the direct model residual is small.
 *   ConditionalEntanglement no direct input match, but conditioning on a prior
 *                           event shortens the description by ≥ 0.25 bit.
 *   Autonomous              neither test passes.
 *
 * There is no keyword colouring: the kind alone never decides the class.
 */

export const CAUSAL_EVENT_CAPACITY = 8192;
export const CAUSAL_EVENT_BYTES = 64;
export const CAUSAL_READBACK_BYTES = CAUSAL_EVENT_CAPACITY * CAUSAL_EVENT_BYTES;
/** GPU storage buffer holds u32 words; 16 words per 64-byte event. */
export const CAUSAL_EVENT_WORDS = CAUSAL_EVENT_BYTES / 4;

export const CausalKind = Object.freeze({
  IntentionalClick: 0,
  ConditionalEntanglement: 1,
  Autonomous: 2,
} as const);
export type CausalKind = (typeof CausalKind)[keyof typeof CausalKind];

export type CausalSource = "input" | "vm" | "measure" | "gather" | "cut" | "command";

export interface CausalEventInput {
  readonly seq: number;
  readonly cycle: number;
  readonly simTime: number;
  readonly source: CausalSource;
  readonly pointerSeq: number;
  readonly entropyBefore: number;
  readonly entropyAfter: number;
}

export interface CausalEvent extends CausalEventInput {
  readonly id: number;
}

export interface CausalClassification {
  readonly kind: CausalKind;
  readonly score: number;
  readonly mdlResidual: number;
  readonly parentId: number;
}

export interface CausalEventRecord extends CausalEvent {
  readonly classification: CausalClassification;
}

export const CAUSAL_DIRECT_RESIDUAL_MAX = 0.5;
export const CAUSAL_CONDITIONAL_MIN_GAIN = 0.25;
export const CAUSAL_INPUT_WINDOW_SEC = 0.25;
export const CAUSAL_PARENT_WINDOW = 32;

const SOURCE_CODE: Readonly<Record<CausalSource, number>> = {
  input: 0,
  vm: 1,
  measure: 2,
  gather: 3,
  cut: 4,
  command: 5,
};

export function sourceCode(source: CausalSource): number {
  return SOURCE_CODE[source];
}

/**
 * Deterministic MDL classification of `events[index]` given the events before
 * it. Pure and allocation-free, so the same function backs the unit tests and
 * the shader's reference results.
 */
export function classifyEvent(
  events: readonly CausalEvent[],
  index: number,
): CausalClassification {
  const event = events[index];
  if (event === undefined) {
    return { kind: CausalKind.Autonomous, score: 0, mdlResidual: 0, parentId: -1 };
  }
  const delta = event.entropyAfter - event.entropyBefore;
  const directResidual = Math.abs(delta);
  let hasInputWindow = false;
  for (let j = index - 1; j >= 0 && j >= index - CAUSAL_PARENT_WINDOW; j -= 1) {
    const prev = events[j]!;
    if (prev.source !== "input") continue;
    if (event.pointerSeq >= 0 && prev.pointerSeq === event.pointerSeq) {
      hasInputWindow = true;
      break;
    }
    if (Math.abs(event.simTime - prev.simTime) <= CAUSAL_INPUT_WINDOW_SEC) {
      hasInputWindow = true;
      break;
    }
  }
  if (hasInputWindow && directResidual <= CAUSAL_DIRECT_RESIDUAL_MAX) {
    return {
      kind: CausalKind.IntentionalClick,
      score: 1 - directResidual,
      mdlResidual: directResidual,
      parentId: -1,
    };
  }
  let bestGain = 0;
  let bestParent = -1;
  let bestResidual = directResidual;
  for (let j = index - 1; j >= 0 && j >= index - CAUSAL_PARENT_WINDOW; j -= 1) {
    const prev = events[j]!;
    const prevDelta = prev.entropyAfter - prev.entropyBefore;
    // Conditioning absorbs the shared component; what remains is the
    // description length of the part that is not explained by the parent.
    const residual = Math.abs(delta - prevDelta);
    const gain = directResidual - residual;
    if (gain > bestGain + 1e-9) {
      bestGain = gain;
      bestParent = prev.id;
      bestResidual = residual;
    }
  }
  if (bestParent >= 0 && bestGain >= CAUSAL_CONDITIONAL_MIN_GAIN) {
    return {
      kind: CausalKind.ConditionalEntanglement,
      score: bestGain,
      mdlResidual: bestResidual,
      parentId: bestParent,
    };
  }
  return {
    kind: CausalKind.Autonomous,
    score: 0,
    mdlResidual: directResidual,
    parentId: -1,
  };
}

/**
 * Packs the event and its classification into the exact 64-byte GPU layout:
 *   0  id              u32
 *   4  seq             u32
 *   8  cycle           u32
 *  12  source          u32
 *  16  simTime         f32
 *  20  entropyBefore   f32
 *  24  entropyAfter    f32
 *  28  pointerSeq      i32
 *  32  kind            u32
 *  36  parentId        u32
 *  40  score           f32
 *  44  mdlResidual     f32
 *  48..63              reserved
 */
export function packCausalEvent(record: CausalEventRecord, view: DataView, byteOffset: number): void {
  view.setUint32(byteOffset + 0, record.id >>> 0, true);
  view.setUint32(byteOffset + 4, record.seq >>> 0, true);
  view.setUint32(byteOffset + 8, record.cycle >>> 0, true);
  view.setUint32(byteOffset + 12, sourceCode(record.source) >>> 0, true);
  view.setFloat32(byteOffset + 16, record.simTime, true);
  view.setFloat32(byteOffset + 20, record.entropyBefore, true);
  view.setFloat32(byteOffset + 24, record.entropyAfter, true);
  view.setInt32(byteOffset + 28, record.pointerSeq, true);
  view.setUint32(byteOffset + 32, record.classification.kind >>> 0, true);
  view.setInt32(byteOffset + 36, record.classification.parentId, true);
  view.setFloat32(byteOffset + 40, record.classification.score, true);
  view.setFloat32(byteOffset + 44, record.classification.mdlResidual, true);
}

export class CausalThreadSession {
  private readonly events: CausalEvent[] = [];
  private readonly records: CausalEventRecord[] = [];
  private nextId = 0;
  private readonly payload = new ArrayBuffer(CAUSAL_READBACK_BYTES);
  private readonly payloadView = new DataView(this.payload);
  private version = 0;
  private lastClassificationVersion = -1;

  public get eventCount(): number {
    return this.events.length;
  }

  public get readbackBytes(): number {
    return CAUSAL_READBACK_BYTES;
  }

  public get payloadBuffer(): ArrayBuffer {
    return this.payload;
  }

  public get currentVersion(): number {
    return this.version;
  }

  /** Appends one real instrument event; returns its id. */
  public append(input: CausalEventInput): number {
    const id = this.nextId;
    this.nextId += 1;
    const event: CausalEvent = { ...input, id };
    if (this.events.length >= CAUSAL_EVENT_CAPACITY) {
      this.events.shift();
      this.records.shift();
    }
    this.events.push(event);
    this.version += 1;
    return id;
  }

  /** Re-runs classification only when the log changed. */
  public classifyAll(): readonly CausalEventRecord[] {
    if (this.lastClassificationVersion === this.version) return this.records;
    this.records.length = 0;
    for (let i = 0; i < this.events.length; i += 1) {
      const event = this.events[i]!;
      this.records.push({ ...event, classification: classifyEvent(this.events, i) });
    }
    this.repack();
    this.lastClassificationVersion = this.version;
    return this.records;
  }

  private repack(): void {
    const n = Math.min(this.records.length, CAUSAL_EVENT_CAPACITY);
    for (let i = 0; i < n; i += 1) {
      const record = this.records[i]!;
      packCausalEvent(record, this.payloadView, i * CAUSAL_EVENT_BYTES);
    }
    // Zero the tail so a stale classification can never be read back.
    for (let i = n * CAUSAL_EVENT_BYTES; i < CAUSAL_READBACK_BYTES; i += 1) {
      this.payloadView.setUint8(i, 0);
    }
  }

  public recordAt(index: number): CausalEventRecord | null {
    this.classifyAll();
    return this.records[index] ?? null;
  }

  public findById(id: number): CausalEventRecord | null {
    this.classifyAll();
    for (const record of this.records) {
      if (record.id === id) return record;
    }
    return null;
  }

  public snapshot(): readonly CausalEventRecord[] {
    return this.classifyAll();
  }

  /** Explanation text for the node inspector, derived only from real fields. */
  public explain(record: CausalEventRecord): string {
    const delta = record.entropyAfter - record.entropyBefore;
    switch (record.classification.kind) {
      case CausalKind.IntentionalClick:
        return `直接输入匹配 pointer#${record.pointerSeq}，残差 ${record.classification.mdlResidual.toFixed(3)} bit ≤ ${CAUSAL_DIRECT_RESIDUAL_MAX}，熵变 ${delta.toFixed(3)} bit。`;
      case CausalKind.ConditionalEntanglement: {
        const parent = this.findById(record.classification.parentId);
        const parentText = parent === null ? `event#${record.classification.parentId}` : `${parent.source}@${parent.cycle}`;
        return `无直接输入匹配；以 ${parentText} 为条件后描述长度改善 ${record.classification.score.toFixed(3)} bit ≥ ${CAUSAL_CONDITIONAL_MIN_GAIN}，残差 ${record.classification.mdlResidual.toFixed(3)} bit。`;
      }
      default:
        return `输入与条件证据均不足：残差 ${record.classification.mdlResidual.toFixed(3)} bit，熵变 ${delta.toFixed(3)} bit。`;
    }
  }

  public clear(): void {
    this.events.length = 0;
    this.records.length = 0;
    this.nextId = 0;
    this.version += 1;
    this.lastClassificationVersion = -1;
    this.payloadView.setBigUint64(0, 0n, true);
  }
}

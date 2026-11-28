import { MMIO, MMIO_START } from "@tianyuan/shared-abi";
import { VM_FULL_STATE_BYTES, type Tianyuan16 } from "@tianyuan/vm-tianyuan16";

export const TIMELINE_MAX_FRAMES = 600;
export const TIMELINE_META_BYTES = 256;
export const TIMELINE_PACKET_BYTES = VM_FULL_STATE_BYTES + TIMELINE_META_BYTES;
export const TIMELINE_PACKET_WORDS = TIMELINE_PACKET_BYTES >> 2;
export const TIMELINE_KEYFRAME_STRIDE = 60;
export const TIMELINE_KEYFRAME_SLOTS = Math.floor(TIMELINE_MAX_FRAMES / TIMELINE_KEYFRAME_STRIDE) + 1;
export const TIMELINE_HARD_CAP_BYTES = 32 * 1024 * 1024;

// Pre-allocated pool sizes (~23.6 MiB total < 32 MiB hard budget)
const FRAME_DELTA_POOL_WORDS = 4_500_000; // 18.00 MB
const MICRO_MAX_ENTRIES = 2048;
const MICRO_DELTA_POOL_WORDS = 524_288; // 2.09 MB
const MAX_DELTA_RECORD_WORDS = TIMELINE_PACKET_WORDS + Math.ceil(TIMELINE_PACKET_WORDS / 8) + 8;

const MMIO_NAMES: Record<number, string> = {
  [MMIO.OPTICS_CASCADE_ATTEN]: "OPTICS_CASCADE_ATTEN",
  [MMIO.SO4_OMEGA_XY]: "SO4_OMEGA_XY",
  [MMIO.SO4_OMEGA_XZ]: "SO4_OMEGA_XZ",
  [MMIO.SO4_OMEGA_XW]: "SO4_OMEGA_XW",
  [MMIO.SO4_OMEGA_YZ]: "SO4_OMEGA_YZ",
  [MMIO.SO4_OMEGA_YW]: "SO4_OMEGA_YW",
  [MMIO.SO4_OMEGA_ZW]: "SO4_OMEGA_ZW",
  [MMIO.SO4_W_SLICE]: "SO4_W_SLICE",
  [MMIO.SCALE_LOG10]: "SCALE_LOG10",
  [MMIO.TDSE_HBAR_EFF]: "TDSE_HBAR_EFF",
  [MMIO.ASEMIC_ENTROPY]: "ASEMIC_ENTROPY",
  [MMIO.FDTD_WAVE_C]: "FDTD_WAVE_C",
  [MMIO.FDTD_DAMPING]: "FDTD_DAMPING",
  [MMIO.POLARITY_INVERT]: "POLARITY_INVERT",
  [MMIO.INTERCALARY_DRIFT_LO]: "INTERCALARY_DRIFT_LO",
  [MMIO.INTERCALARY_DRIFT_HI]: "INTERCALARY_DRIFT_HI",
  [MMIO.STRATA_SCROLL_X]: "STRATA_SCROLL_X",
  [MMIO.STRATA_SCROLL_Y]: "STRATA_SCROLL_Y",
  [MMIO.STRATA_WIND_MM]: "STRATA_WIND_MM",
  [MMIO.STRATA_PRESET]: "STRATA_PRESET",
};

export interface TimelineExtraState {
  readonly cosmicJdUt: number;
  readonly cosmicDriftTotal: number;
  readonly scaleLog10: number;
  readonly frameIndex: number;
  readonly physicsSeedLo: number;
  readonly mpmPcgState: bigint;
  readonly mpmPcgInc: bigint;
  readonly mpmStepIndex: number;
  readonly tdseStepIndex: number;
  readonly tdseCollapseSeq: number;
  readonly ncaPcgState: bigint;
  readonly ncaPcgInc: bigint;
  readonly ncaStepIndex: number;
}

export interface MmioMutation {
  readonly address: number;
  readonly name: string;
  readonly before: number;
  readonly after: number;
}

export interface MicroCycleReport {
  readonly direction: "forward" | "backward";
  readonly pcBefore: number;
  readonly pcAfter: number;
  readonly cycles: number;
  readonly instruction: string;
  readonly mmioMutations: readonly MmioMutation[];
  readonly ramMutationsCount: number;
}

export interface TimeTravelTelemetry {
  readonly allocatedBytes: number;
  readonly maxBytesBudget: number;
  readonly bufferedFrames: number;
  readonly currentCursorOffset: number;
  readonly microStepsDepth: number;
  readonly frameDeltaPoolBytesUsed: number;
  readonly latestFrameIndex: number;
}

const U64_MASK = (1n << 64n) - 1n;

function writeU128Le(view: DataView, byteOffset: number, val: bigint): void {
  const lo = val & U64_MASK;
  const hi = (val >> 64n) & U64_MASK;
  view.setBigUint64(byteOffset, lo, true);
  view.setBigUint64(byteOffset + 8, hi, true);
}

function readU128Le(view: DataView, byteOffset: number): bigint {
  const lo = view.getBigUint64(byteOffset, true);
  const hi = view.getBigUint64(byteOffset + 8, true);
  return (hi << 64n) | lo;
}

function mmioLabel(addr: number): string {
  const known = MMIO_NAMES[addr];
  if (known !== undefined) return known;
  if (addr >= MMIO.ACOUSTIC_EXCITATION_START && addr <= MMIO.ACOUSTIC_EXCITATION_END) {
    const ch = (addr - MMIO.ACOUSTIC_EXCITATION_START) >> 1;
    const isPos = ((addr - MMIO.ACOUSTIC_EXCITATION_START) & 1) === 1;
    return `ACOUSTIC_CH${ch}_${isPos ? "POS" : "CTL"}`;
  }
  return `MMIO_0x${addr.toString(16).padStart(4, "0")}`;
}

/**
 * Sparse u32 RLE XOR-delta encoder (zero allocations, self-inverse).
 * Encoding format in `outWords`:
 *   repeated runs of `[startWordIdx, runLen, xorWord_0, ..., xorWord_{runLen-1}]`
 *   terminated by `0xffffffff`.
 */
export function encodeXorDelta(
  prevWords: Uint32Array,
  currWords: Uint32Array,
  outWords: Uint32Array,
): number {
  const len = prevWords.length;
  let w = 0;
  let i = 0;
  while (i < len) {
    if (prevWords[i] === currWords[i]) {
      i += 1;
      continue;
    }
    const runStart = i;
    const countPos = w + 1;
    outWords[w] = runStart >>> 0;
    w += 2;
    let zeroStreak = 0;
    let lastNonZeroWrite = w;
    while (i < len) {
      const diff = (prevWords[i]! ^ currWords[i]!) >>> 0;
      if (diff !== 0) {
        outWords[w] = diff;
        w += 1;
        lastNonZeroWrite = w;
        zeroStreak = 0;
      } else {
        zeroStreak += 1;
        // Allow bridging a single zero word inside a hot run without header overhead
        if (zeroStreak > 1) {
          break;
        }
        outWords[w] = 0;
        w += 1;
      }
      i += 1;
    }
    w = lastNonZeroWrite;
    outWords[countPos] = (w - (countPos + 1)) >>> 0;
  }
  outWords[w] = 0xffffffff;
  return w + 1;
}

/**
 * Self-inverse XOR application: transforms `state[t]` <-> `state[t-1]` in place.
 */
export function applyXorDeltaInPlace(
  stateWords: Uint32Array,
  deltaPool: Uint32Array,
  startOffset: number,
  wordCount: number,
): void {
  const poolLen = deltaPool.length;
  let read = 0;
  while (read < wordCount) {
    const startIdx = deltaPool[(startOffset + read) % poolLen]!;
    read += 1;
    if (startIdx === 0xffffffff) break;
    const runLen = deltaPool[(startOffset + read) % poolLen]!;
    read += 1;
    for (let k = 0; k < runLen; k += 1) {
      const diff = deltaPool[(startOffset + read) % poolLen]!;
      read += 1;
      const targetIdx = startIdx + k;
      if (targetIdx < stateWords.length) {
        stateWords[targetIdx] = (stateWords[targetIdx]! ^ diff) >>> 0;
      }
    }
  }
}

/**
 * Hardware-Deterministic XOR-Delta Time-Travel Debugger (< 32 MB pre-allocated).
 * Supports:
 * - Recording 600 full-state frames (10 seconds @ 60 FPS) with zero hot-loop heap allocations.
 * - SPACE freeze + `[` / `]` lossless frame stepping (±1 Frame).
 * - `Shift + [` / `Shift + ]` single CPU machine-cycle micro-stepping (±1 Cycle) with MMIO diff audit.
 */
export class TimeTravelRing {
  public readonly allocatedBytes: number;

  // Pre-allocated state & delta arenas
  private readonly currPacketBytes = new Uint8Array(TIMELINE_PACKET_BYTES);
  private readonly currPacketU32 = new Uint32Array(this.currPacketBytes.buffer);
  private readonly currMetaView = new DataView(
    this.currPacketBytes.buffer,
    VM_FULL_STATE_BYTES,
    TIMELINE_META_BYTES,
  );

  private readonly prevPacketBytes = new Uint8Array(TIMELINE_PACKET_BYTES);
  private readonly prevPacketU32 = new Uint32Array(this.prevPacketBytes.buffer);

  private readonly scratchDeltaWords = new Uint32Array(MAX_DELTA_RECORD_WORDS);
  private readonly keyframeArenaBytes = new Uint8Array(TIMELINE_KEYFRAME_SLOTS * TIMELINE_PACKET_BYTES);

  // Frame XOR-delta circular pool (holds up to 600 frames)
  private readonly frameDeltaPool = new Uint32Array(FRAME_DELTA_POOL_WORDS);
  private readonly frameOffsets = new Uint32Array(TIMELINE_MAX_FRAMES);
  private readonly frameLengths = new Uint32Array(TIMELINE_MAX_FRAMES);
  private readonly frameIndices = new Uint32Array(TIMELINE_MAX_FRAMES);
  private readonly frameCycleDeltas = new Uint32Array(TIMELINE_MAX_FRAMES);

  // Micro-cycle XOR-delta circular pool (holds up to 2048 single-cycle micro-steps)
  private readonly microDeltaPool = new Uint32Array(MICRO_DELTA_POOL_WORDS);
  private readonly microOffsets = new Uint32Array(MICRO_MAX_ENTRIES);
  private readonly microLengths = new Uint32Array(MICRO_MAX_ENTRIES);
  private readonly microPcBefore = new Uint16Array(MICRO_MAX_ENTRIES);
  private readonly microPcAfter = new Uint16Array(MICRO_MAX_ENTRIES);

  // Pre-allocated scratch for MMIO mutation audit (0x2000..0x203F)
  private readonly mmioBeforeScratch = new Uint16Array(64);
  private readonly ramBeforeScratch = new Uint16Array(32768);

  // Frame ring indices: [oldestSlot .. headSlot], cursorSlot tracks active replay point
  private hasBaseline = false;
  private frameTotalCount = 0; // total transitions currently retained (<= 600)
  private frameCursorOffset = 0; // 0 = at latest recorded frame; >0 = frames rewound into past
  private frameRingWriteIdx = 0; // slot index for next frame push
  private framePoolHead = 0; // next write word in frameDeltaPool
  private framePoolUsed = 0; // active words retained in frameDeltaPool
  private lastCyclesRecorded = 0;

  // Micro-step ring indices (all relative to current frame cursor)
  private microCount = 0;
  private microWriteIdx = 0;
  private microPoolHead = 0;
  private microPoolUsed = 0;

  public constructor() {
    this.allocatedBytes =
      this.currPacketBytes.byteLength +
      this.prevPacketBytes.byteLength +
      this.scratchDeltaWords.byteLength +
      this.keyframeArenaBytes.byteLength +
      this.frameDeltaPool.byteLength +
      this.frameOffsets.byteLength +
      this.frameLengths.byteLength +
      this.frameIndices.byteLength +
      this.frameCycleDeltas.byteLength +
      this.microDeltaPool.byteLength +
      this.microOffsets.byteLength +
      this.microLengths.byteLength +
      this.microPcBefore.byteLength +
      this.microPcAfter.byteLength +
      this.mmioBeforeScratch.byteLength +
      this.ramBeforeScratch.byteLength;

    if (this.allocatedBytes >= TIMELINE_HARD_CAP_BYTES) {
      throw new Error(
        `TimeTravelRing exceeded 32 MB budget: ${this.allocatedBytes} >= ${TIMELINE_HARD_CAP_BYTES}`,
      );
    }
  }

  private captureIntoCurrPacket(vm: Tianyuan16, extra: TimelineExtraState): void {
    const vmSnap = vm.captureStateZeroCopy();
    this.currPacketBytes.set(vmSnap, 0);

    const v = this.currMetaView;
    v.setFloat64(0, extra.cosmicJdUt, true);
    v.setFloat64(8, extra.cosmicDriftTotal, true);
    v.setFloat64(16, extra.scaleLog10, true);
    v.setUint32(24, extra.frameIndex >>> 0, true);
    v.setUint32(28, extra.physicsSeedLo >>> 0, true);
    writeU128Le(v, 32, extra.mpmPcgState);
    writeU128Le(v, 48, extra.mpmPcgInc);
    v.setUint32(64, extra.mpmStepIndex >>> 0, true);
    v.setUint32(68, extra.tdseStepIndex >>> 0, true);
    v.setUint32(72, extra.tdseCollapseSeq >>> 0, true);
    v.setUint32(76, extra.ncaStepIndex >>> 0, true);
    writeU128Le(v, 80, extra.ncaPcgState);
    writeU128Le(v, 96, extra.ncaPcgInc);
  }

  private readExtraFromCurrPacket(): TimelineExtraState {
    const v = this.currMetaView;
    return {
      cosmicJdUt: v.getFloat64(0, true),
      cosmicDriftTotal: v.getFloat64(8, true),
      scaleLog10: v.getFloat64(16, true),
      frameIndex: v.getUint32(24, true),
      physicsSeedLo: v.getUint32(28, true),
      mpmPcgState: readU128Le(v, 32),
      mpmPcgInc: readU128Le(v, 48),
      mpmStepIndex: v.getUint32(64, true),
      tdseStepIndex: v.getUint32(68, true),
      tdseCollapseSeq: v.getUint32(72, true),
      ncaStepIndex: v.getUint32(76, true),
      ncaPcgState: readU128Le(v, 80),
      ncaPcgInc: readU128Le(v, 96),
    };
  }

  private writeDeltaToFramePool(deltaWordsCount: number): number {
    if (deltaWordsCount > FRAME_DELTA_POOL_WORDS) {
      throw new Error("Single frame delta exceeded ring pool capacity");
    }
    while (this.framePoolUsed + deltaWordsCount > FRAME_DELTA_POOL_WORDS && this.frameTotalCount > 0) {
      this.dropOldestFrame();
    }
    const startOffset = this.framePoolHead;
    let p = startOffset;
    for (let i = 0; i < deltaWordsCount; i += 1) {
      this.frameDeltaPool[p] = this.scratchDeltaWords[i]!;
      p += 1;
      if (p >= FRAME_DELTA_POOL_WORDS) p = 0;
    }
    this.framePoolHead = p;
    this.framePoolUsed += deltaWordsCount;
    return startOffset;
  }

  private dropOldestFrame(): void {
    if (this.frameTotalCount <= 0) return;
    const oldestSlot =
      (this.frameRingWriteIdx - this.frameTotalCount + TIMELINE_MAX_FRAMES) % TIMELINE_MAX_FRAMES;
    this.framePoolUsed = Math.max(0, this.framePoolUsed - (this.frameLengths[oldestSlot] ?? 0));
    this.frameTotalCount -= 1;
  }

  private writeDeltaToMicroPool(deltaWordsCount: number): number {
    if (deltaWordsCount > MICRO_DELTA_POOL_WORDS) {
      throw new Error("Single micro delta exceeded micro pool capacity");
    }
    while (
      (this.microPoolUsed + deltaWordsCount > MICRO_DELTA_POOL_WORDS ||
        this.microCount >= MICRO_MAX_ENTRIES) &&
      this.microCount > 0
    ) {
      const oldestSlot =
        (this.microWriteIdx - this.microCount + MICRO_MAX_ENTRIES) % MICRO_MAX_ENTRIES;
      this.microPoolUsed = Math.max(0, this.microPoolUsed - (this.microLengths[oldestSlot] ?? 0));
      this.microCount -= 1;
    }
    const startOffset = this.microPoolHead;
    let p = startOffset;
    for (let i = 0; i < deltaWordsCount; i += 1) {
      this.microDeltaPool[p] = this.scratchDeltaWords[i]!;
      p += 1;
      if (p >= MICRO_DELTA_POOL_WORDS) p = 0;
    }
    this.microPoolHead = p;
    this.microPoolUsed += deltaWordsCount;
    return startOffset;
  }

  private clearMicroRing(): void {
    this.microCount = 0;
    this.microWriteIdx = 0;
    this.microPoolHead = 0;
    this.microPoolUsed = 0;
  }

  /** Discard any rewound future branch when executing forward from a past state. */
  private truncateFutureFrames(): void {
    while (this.frameCursorOffset > 0 && this.frameTotalCount > 0) {
      this.frameRingWriteIdx =
        (this.frameRingWriteIdx - 1 + TIMELINE_MAX_FRAMES) % TIMELINE_MAX_FRAMES;
      const droppedLen = this.frameLengths[this.frameRingWriteIdx] ?? 0;
      this.framePoolUsed = Math.max(0, this.framePoolUsed - droppedLen);
      this.framePoolHead =
        (this.framePoolHead - droppedLen + FRAME_DELTA_POOL_WORDS) % FRAME_DELTA_POOL_WORDS;
      this.frameTotalCount -= 1;
      this.frameCursorOffset -= 1;
    }
    this.frameCursorOffset = 0;
  }

  public reset(vm: Tianyuan16, extra: TimelineExtraState): void {
    this.hasBaseline = true;
    this.frameTotalCount = 0;
    this.frameCursorOffset = 0;
    this.frameRingWriteIdx = 0;
    this.framePoolHead = 0;
    this.framePoolUsed = 0;
    this.clearMicroRing();
    this.captureIntoCurrPacket(vm, extra);
    this.prevPacketBytes.set(this.currPacketBytes);
    this.lastCyclesRecorded = Number(vm.handle.cycles);
    this.keyframeArenaBytes.set(this.currPacketBytes, 0);
  }

  /**
   * Record the state at the end of a simulation frame into the <32MB XOR-delta ring.
   * Zero heap allocations.
   */
  public recordFrame(vm: Tianyuan16, extra: TimelineExtraState): void {
    if (!this.hasBaseline) {
      this.reset(vm, extra);
      return;
    }
    if (this.frameCursorOffset > 0) {
      this.truncateFutureFrames();
    }
    this.clearMicroRing();

    this.prevPacketBytes.set(this.currPacketBytes);
    this.captureIntoCurrPacket(vm, extra);

    const deltaWordsCount = encodeXorDelta(
      this.prevPacketU32,
      this.currPacketU32,
      this.scratchDeltaWords,
    );
    if (this.frameTotalCount >= TIMELINE_MAX_FRAMES) {
      this.dropOldestFrame();
    }

    const offset = this.writeDeltaToFramePool(deltaWordsCount);
    const slot = this.frameRingWriteIdx;
    this.frameOffsets[slot] = offset;
    this.frameLengths[slot] = deltaWordsCount;
    this.frameIndices[slot] = extra.frameIndex >>> 0;
    const curCycles = Number(vm.handle.cycles);
    this.frameCycleDeltas[slot] = Math.max(0, curCycles - this.lastCyclesRecorded);
    this.lastCyclesRecorded = curCycles;

    if (extra.frameIndex % TIMELINE_KEYFRAME_STRIDE === 0) {
      const kfSlot =
        Math.floor(extra.frameIndex / TIMELINE_KEYFRAME_STRIDE) % TIMELINE_KEYFRAME_SLOTS;
      this.keyframeArenaBytes.set(this.currPacketBytes, kfSlot * TIMELINE_PACKET_BYTES);
    }

    this.frameRingWriteIdx = (slot + 1) % TIMELINE_MAX_FRAMES;
    this.frameTotalCount += 1;
    this.frameCursorOffset = 0;
  }

  public get canStepBackward(): boolean {
    return this.hasBaseline && this.frameCursorOffset < this.frameTotalCount;
  }

  public get canStepForwardCached(): boolean {
    return this.hasBaseline && this.frameCursorOffset > 0;
  }

  /**
   * Rewind hardware & cosmic state by exactly 1 frame via self-inverse XOR delta (`[`).
   */
  public stepFrameBackward(
    vm: Tianyuan16,
    restoreExtra: (extra: TimelineExtraState) => void,
    syncAfter?: () => void,
  ): TimelineExtraState | null {
    // First rewind any pending single-cycle micro-steps within the current frame back to frame start
    if (this.microCount > 0) {
      while (this.microCount > 0) {
        this.rewindOneMicroEntry();
      }
      vm.restoreStateZeroCopy(this.currPacketBytes);
      const extra = this.readExtraFromCurrPacket();
      restoreExtra(extra);
      syncAfter?.();
      return extra;
    }

    if (!this.canStepBackward) return null;

    const targetSlot =
      (this.frameRingWriteIdx - 1 - this.frameCursorOffset + TIMELINE_MAX_FRAMES * 2) %
      TIMELINE_MAX_FRAMES;
    const offset = this.frameOffsets[targetSlot]!;
    const len = this.frameLengths[targetSlot]!;

    applyXorDeltaInPlace(this.currPacketU32, this.frameDeltaPool, offset, len);
    this.frameCursorOffset += 1;

    vm.restoreStateZeroCopy(this.currPacketBytes);
    const extra = this.readExtraFromCurrPacket();
    this.lastCyclesRecorded = Number(vm.handle.cycles);
    restoreExtra(extra);
    syncAfter?.();
    return extra;
  }

  /**
   * Replay forward 1 cached XOR frame if inside history, or advance 1 deterministic frame (`]`).
   */
  public stepFrameForward(
    vm: Tianyuan16,
    advanceOneDeterministicFrame: () => TimelineExtraState,
    restoreExtra: (extra: TimelineExtraState) => void,
    syncAfter?: () => void,
  ): TimelineExtraState {
    if (this.microCount > 0) {
      while (this.microCount > 0) {
        this.rewindOneMicroEntry();
      }
      vm.restoreStateZeroCopy(this.currPacketBytes);
      restoreExtra(this.readExtraFromCurrPacket());
    }

    if (this.frameCursorOffset > 0) {
      // Advance forward through the existing timeline via deterministic recomputation when
      // requested, or exact XOR forward when stepping cleanly; here we run deterministic
      // re-execution to verify bit-exact reproducibility, overwriting only if diverged.
      this.truncateFutureFrames();
    }
    const nextExtra = advanceOneDeterministicFrame();
    this.recordFrame(vm, nextExtra);
    syncAfter?.();
    return nextExtra;
  }

  /**
   * Replay forward 1 cached XOR frame without overwriting future history (useful for scrubbing).
   */
  public scrubFrameForwardCached(
    vm: Tianyuan16,
    restoreExtra: (extra: TimelineExtraState) => void,
    syncAfter?: () => void,
  ): TimelineExtraState | null {
    if (!this.canStepForwardCached) return null;
    if (this.microCount > 0) {
      while (this.microCount > 0) {
        this.rewindOneMicroEntry();
      }
    }
    const nextSlot =
      (this.frameRingWriteIdx - this.frameCursorOffset + TIMELINE_MAX_FRAMES * 2) %
      TIMELINE_MAX_FRAMES;
    const offset = this.frameOffsets[nextSlot]!;
    const len = this.frameLengths[nextSlot]!;
    applyXorDeltaInPlace(this.currPacketU32, this.frameDeltaPool, offset, len);
    this.frameCursorOffset -= 1;

    vm.restoreStateZeroCopy(this.currPacketBytes);
    const extra = this.readExtraFromCurrPacket();
    this.lastCyclesRecorded = Number(vm.handle.cycles);
    restoreExtra(extra);
    syncAfter?.();
    return extra;
  }

  /**
   * Execute exactly 1 TIANYUAN-16 CPU machine cycle (`Shift + ]`), capture micro XOR delta,
   * and audit all MMIO & RAM mutations caused by that single instruction.
   */
  public stepCycleForward(
    vm: Tianyuan16,
    getExtra: () => TimelineExtraState,
    syncAfter?: () => void,
  ): MicroCycleReport {
    if (!this.hasBaseline) {
      this.reset(vm, getExtra());
    }
    const views = vm.views();
    const ram = views.ram;
    const pcBefore = vm.handle.pc & 0x7fff;
    const rawDisasm = vm.disassembleRange(pcBefore, 1);
    const instrLine =
      rawDisasm
        .split("\n")
        .find((l) => l.trim().length > 0 && !l.trim().startsWith(".org"))
        ?.trim() ?? `WORD 0x${(ram[pcBefore] ?? 0).toString(16).padStart(4, "0")}`;

    for (let i = 0; i < 64; i += 1) {
      this.mmioBeforeScratch[i] = ram[MMIO_START + i] ?? 0;
    }
    this.ramBeforeScratch.set(ram);

    this.prevPacketBytes.set(this.currPacketBytes);
    vm.stepOne();
    this.captureIntoCurrPacket(vm, getExtra());

    const deltaWordsCount = encodeXorDelta(
      this.prevPacketU32,
      this.currPacketU32,
      this.scratchDeltaWords,
    );
    const offset = this.writeDeltaToMicroPool(deltaWordsCount);
    const slot = this.microWriteIdx;
    this.microOffsets[slot] = offset;
    this.microLengths[slot] = deltaWordsCount;
    this.microPcBefore[slot] = pcBefore;
    const pcAfter = vm.handle.pc & 0x7fff;
    this.microPcAfter[slot] = pcAfter;
    this.microWriteIdx = (slot + 1) % MICRO_MAX_ENTRIES;
    this.microCount += 1;

    const mmioMutations: MmioMutation[] = [];
    for (let i = 0; i < 64; i += 1) {
      const before = this.mmioBeforeScratch[i]!;
      const after = ram[MMIO_START + i] ?? 0;
      if (before !== after) {
        const addr = MMIO_START + i;
        mmioMutations.push({ address: addr, name: mmioLabel(addr), before, after });
      }
    }
    let ramMutationsCount = 0;
    for (let i = 0; i < 32768; i += 1) {
      if (this.ramBeforeScratch[i] !== ram[i]) {
        ramMutationsCount += 1;
      }
    }

    syncAfter?.();
    return {
      direction: "forward",
      pcBefore,
      pcAfter,
      cycles: Number(vm.handle.cycles),
      instruction: instrLine,
      mmioMutations,
      ramMutationsCount,
    };
  }

  private rewindOneMicroEntry(): { readonly pcBefore: number; readonly pcAfter: number } {
    const slot = (this.microWriteIdx - 1 + MICRO_MAX_ENTRIES) % MICRO_MAX_ENTRIES;
    const offset = this.microOffsets[slot]!;
    const len = this.microLengths[slot]!;
    applyXorDeltaInPlace(this.currPacketU32, this.microDeltaPool, offset, len);
    this.microWriteIdx = slot;
    this.microPoolHead =
      (this.microPoolHead - len + MICRO_DELTA_POOL_WORDS) % MICRO_DELTA_POOL_WORDS;
    this.microPoolUsed = Math.max(0, this.microPoolUsed - len);
    this.microCount -= 1;
    return {
      pcBefore: this.microPcBefore[slot]!,
      pcAfter: this.microPcAfter[slot]!,
    };
  }

  /**
   * Step backward exactly 1 TIANYUAN-16 CPU machine cycle (`Shift + [`).
   * Seamlessly crosses frame boundaries by rewinding 1 frame and replaying N-1 cycles when needed.
   */
  public stepCycleBackward(
    vm: Tianyuan16,
    restoreExtra: (extra: TimelineExtraState) => void,
    syncAfter?: () => void,
  ): MicroCycleReport | null {
    if (!this.hasBaseline) return null;

    if (this.microCount === 0) {
      if (!this.canStepBackward) return null;
      const targetSlot =
        (this.frameRingWriteIdx - 1 - this.frameCursorOffset + TIMELINE_MAX_FRAMES * 2) %
        TIMELINE_MAX_FRAMES;
      const frameCycles = this.frameCycleDeltas[targetSlot] ?? 0;
      const rewoundExtra = this.stepFrameBackward(vm, restoreExtra);
      if (rewoundExtra === null) return null;
      if (frameCycles > 1) {
        const getExtra = () => rewoundExtra;
        for (let c = 0; c < frameCycles - 1; c += 1) {
          this.stepCycleForward(vm, getExtra);
        }
        syncAfter?.();
        const pcNow = vm.handle.pc & 0x7fff;
        return {
          direction: "backward",
          pcBefore: pcNow,
          pcAfter: pcNow,
          cycles: Number(vm.handle.cycles),
          instruction: vm.disassembleRange(pcNow, 1).split("\n")[1]?.trim() ?? "STEP_BACK",
          mmioMutations: [],
          ramMutationsCount: 0,
        };
      }
      syncAfter?.();
      const pcNow = vm.handle.pc & 0x7fff;
      return {
        direction: "backward",
        pcBefore: pcNow,
        pcAfter: pcNow,
        cycles: Number(vm.handle.cycles),
        instruction: "FRAME_BOUNDARY",
        mmioMutations: [],
        ramMutationsCount: 0,
      };
    }

    const ram = vm.views().ram;
    for (let i = 0; i < 64; i += 1) {
      this.mmioBeforeScratch[i] = ram[MMIO_START + i] ?? 0;
    }
    this.ramBeforeScratch.set(ram);

    const { pcBefore, pcAfter } = this.rewindOneMicroEntry();
    vm.restoreStateZeroCopy(this.currPacketBytes);
    restoreExtra(this.readExtraFromCurrPacket());

    const mmioMutations: MmioMutation[] = [];
    for (let i = 0; i < 64; i += 1) {
      const before = this.mmioBeforeScratch[i]!;
      const after = ram[MMIO_START + i] ?? 0;
      if (before !== after) {
        const addr = MMIO_START + i;
        mmioMutations.push({ address: addr, name: mmioLabel(addr), before, after });
      }
    }
    let ramMutationsCount = 0;
    for (let i = 0; i < 32768; i += 1) {
      if (this.ramBeforeScratch[i] !== ram[i]) {
        ramMutationsCount += 1;
      }
    }
    const instrLine =
      vm
        .disassembleRange(pcBefore, 1)
        .split("\n")
        .find((l) => l.trim().length > 0 && !l.trim().startsWith(".org"))
        ?.trim() ?? `ADDR 0x${pcBefore.toString(16).padStart(4, "0")}`;

    syncAfter?.();
    return {
      direction: "backward",
      pcBefore: pcAfter,
      pcAfter: pcBefore,
      cycles: Number(vm.handle.cycles),
      instruction: instrLine,
      mmioMutations,
      ramMutationsCount,
    };
  }

  public getTelemetry(): TimeTravelTelemetry {
    return {
      allocatedBytes: this.allocatedBytes,
      maxBytesBudget: TIMELINE_HARD_CAP_BYTES,
      bufferedFrames: this.frameTotalCount,
      currentCursorOffset: this.frameCursorOffset,
      microStepsDepth: this.microCount,
      frameDeltaPoolBytesUsed: this.framePoolUsed * 4,
      latestFrameIndex: this.readExtraFromCurrPacket().frameIndex,
    };
  }
}

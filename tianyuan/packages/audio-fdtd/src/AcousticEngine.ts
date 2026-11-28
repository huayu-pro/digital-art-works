import {
  ACOUSTIC_CHANNELS,
  ACOUSTIC_COMMAND_BYTES,
  ACOUSTIC_OCCUPANCY_BYTES,
  ACOUSTIC_OCCUPANCY_OFFSET,
  ACOUSTIC_PRESSURE_OFFSET,
  ACOUSTIC_PRESSURE_PIXELS,
  ACOUSTIC_PRESSURE_SAB_BYTES,
  ACOUSTIC_RING_PAYLOAD_BYTES,
  ACOUSTIC_TELEMETRY_BYTES,
  ACOUSTIC_TELEMETRY_HEADER_BYTES,
  AcousticCommandTag,
  EMPTY_WALL_DIFF_ENTRY,
  FDTD_BOUNDARY_EDGE_FLOATS,
  FDTD_BOUNDARY_HEADER_BYTES,
  FDTD_BOUNDARY_SAB_BYTES,
  FDTD_EDGE_BOTTOM,
  FDTD_EDGE_LEFT,
  FDTD_EDGE_MAX_LEN,
  FDTD_EDGE_RIGHT,
  FDTD_EDGE_TOP,
  FDTD_GRID_CELLS,
  FDTD_GRID_HEIGHT,
  FDTD_GRID_WIDTH,
  FDTD_PREVIEW_CELLS,
  LU12_BASE_FREQ_HZ,
  LU12_NOTES_PER_OCTAVE,
  LU12_OCTAVES,
  LU12_TABLE_LEN,
  MMIO,
  PRESSURE_HEADER_I32,
  SPATIAL_VM_COLS,
  SPATIAL_VM_ROWS,
  SpscRingBuffer,
  TELEMETRY_F32,
  TELEMETRY_I32,
  encodeAcousticCommand,
  encodeR12MaskCommand,
  packAcousticControl,
  packAcousticPosition,
  packEarCoordQ88,
  packWallDiffEntry,
  projectSpatialRamToFdtdWalls,
  type AcousticInstrument,
} from "@tianyuan/shared-abi";
import {
  FDTD_WORKLET_PROCESSOR_NAME,
  type FdtdWorkletInitMessage,
  type FdtdWorkletOutboundMessage,
} from "./fdtdWorklet.ts";

export interface AcousticEngineOptions {
  readonly wasmUrl?: string;
  readonly wasmBytes?: BufferSource;
  readonly wasmModule?: WebAssembly.Module;
  readonly workletUrl?: string;
  readonly sampleRate?: number;
  readonly masterGain?: number;
}

export interface AcousticTelemetry {
  readonly blockCount: number;
  readonly activeVoices: number;
  readonly droppedCommands: number;
  readonly rmsLeft: number;
  readonly rmsRight: number;
  readonly peakAbs: number;
  readonly effectiveLambda: number;
  readonly lastBlockUs: number;
  readonly dampingGamma: number;
  readonly sampleRate: number;
  readonly ready: boolean;
}

function computeLu12FallbackTable(): Float64Array {
  const ratios = new Float64Array(LU12_NOTES_PER_OCTAVE);
  let len = 1.0;
  for (let step = 0; step < LU12_NOTES_PER_OCTAVE; step += 1) {
    if (step > 0) {
      len *= step % 2 === 1 ? 2.0 / 3.0 : 4.0 / 3.0;
    }
    let freq = 1.0 / len;
    while (freq >= 2.0) freq *= 0.5;
    while (freq < 1.0) freq *= 2.0;
    ratios[step] = freq;
  }
  ratios.sort();
  const table = new Float64Array(LU12_TABLE_LEN);
  for (let oct = 0; oct < LU12_OCTAVES; oct += 1) {
    const scale = 1 << oct;
    for (let lu = 0; lu < LU12_NOTES_PER_OCTAVE; lu += 1) {
      table[oct * LU12_NOTES_PER_OCTAVE + lu] =
        LU12_BASE_FREQ_HZ * scale * (ratios[lu] ?? 1);
    }
  }
  return table;
}

async function compileWasmModule(options: AcousticEngineOptions): Promise<WebAssembly.Module> {
  if (options.wasmModule) {
    return options.wasmModule;
  }
  if (options.wasmBytes) {
    return WebAssembly.compile(options.wasmBytes);
  }
  const url =
    options.wasmUrl ?? new URL("../pkg/audio_fdtd.wasm", import.meta.url).href;
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch audio_fdtd.wasm (${response.status}): ${url}`);
  }
  if (typeof WebAssembly.compileStreaming === "function") {
    try {
      return await WebAssembly.compileStreaming(response.clone());
    } catch {
      // Fallback if server MIME type is not application/wasm.
    }
  }
  const bytes = await response.arrayBuffer();
  return WebAssembly.compile(bytes);
}

/**
 * Main-thread physical acoustic controller, AudioContext lifecycle manager,
 * and bidirectional MMIO bridge for `TIANYUAN-16`.
 */
export const ACOUSTIC_PCM_SAMPLES = 128;
export const ACOUSTIC_PCM_BYTES = 16 + ACOUSTIC_PCM_SAMPLES * 2 * 4;

export class AcousticEngine {
  public readonly ringBuffer: SharedArrayBuffer;
  public readonly telemetryBuffer: SharedArrayBuffer;
  public readonly pcmBuffer: SharedArrayBuffer;
  public readonly boundaryBuffer: SharedArrayBuffer;
  public readonly pressureBuffer: SharedArrayBuffer;
  public readonly ring: SpscRingBuffer;

  private readonly audioContext: AudioContext | null;
  private readonly workletNode: AudioWorkletNode | null;
  private readonly telemetryI32: Int32Array;
  private readonly telemetryF32: Float32Array;
  private readonly telemetryField: Float32Array;
  private readonly pcmHeaderI32: Int32Array;
  private readonly pcmLeftF32: Float32Array;
  private readonly pcmRightF32: Float32Array;
  private readonly boundaryHeaderI32: Int32Array;
  private readonly boundaryDataF32: Float32Array;
  private readonly pressureHeaderI32: Int32Array;
  private readonly pressureF32: Float32Array;
  private readonly occupancyU8: Uint8Array;
  private prevR12Seq = -1;
  private r12CommandSeq = 0;
  private readonly prevR12Door = new Uint16Array(3);
  private readonly prevR12Wall = new Uint16Array(2);

  // Pre-allocated command staging (zero heap allocation in syncFromVm).
  private readonly cmdBytes = new Uint8Array(ACOUSTIC_COMMAND_BYTES);
  private readonly cmdU32 = new Uint32Array(this.cmdBytes.buffer);

  // Pre-allocated VM diff shadow buffers.
  private readonly prevRamSpatial = new Uint16Array(SPATIAL_VM_ROWS * SPATIAL_VM_COLS);
  private readonly prevAcousticWords = new Uint16Array(ACOUSTIC_CHANNELS * 2);
  private readonly nextWalls = new Float32Array(FDTD_GRID_CELLS);
  private readonly committedWalls = new Float32Array(FDTD_GRID_CELLS);
  private readonly changedWallIndices = new Uint16Array(FDTD_GRID_CELLS);

  private wallShadowInitialized = false;
  private prevWaveCQ88 = -1;
  private prevDampingQ88 = -1;
  private droppedCommands = 0;
  private lu12Table: Float64Array;
  private unlockDetach: (() => void) | null = null;
  private disposed = false;

  private constructor(
    audioContext: AudioContext | null,
    workletNode: AudioWorkletNode | null,
    ringBuffer: SharedArrayBuffer,
    telemetryBuffer: SharedArrayBuffer,
    pcmBuffer: SharedArrayBuffer,
    boundaryBuffer: SharedArrayBuffer,
    pressureBuffer: SharedArrayBuffer,
    lu12Table: Float64Array,
  ) {
    this.audioContext = audioContext;
    this.workletNode = workletNode;
    this.ringBuffer = ringBuffer;
    this.telemetryBuffer = telemetryBuffer;
    this.pcmBuffer = pcmBuffer;
    this.boundaryBuffer = boundaryBuffer;
    this.pressureBuffer = pressureBuffer;
    this.ring = new SpscRingBuffer(ringBuffer);
    this.telemetryI32 = new Int32Array(telemetryBuffer, 0, 16);
    this.telemetryF32 = new Float32Array(telemetryBuffer, 0, 16);
    this.telemetryField = new Float32Array(
      telemetryBuffer,
      ACOUSTIC_TELEMETRY_HEADER_BYTES,
      FDTD_PREVIEW_CELLS,
    );
    this.pcmHeaderI32 = new Int32Array(pcmBuffer, 0, 4);
    this.pcmLeftF32 = new Float32Array(pcmBuffer, 16, ACOUSTIC_PCM_SAMPLES);
    this.pcmRightF32 = new Float32Array(pcmBuffer, 16 + ACOUSTIC_PCM_SAMPLES * 4, ACOUSTIC_PCM_SAMPLES);
    this.boundaryHeaderI32 = new Int32Array(boundaryBuffer, 0, 16);
    this.boundaryDataF32 = new Float32Array(
      boundaryBuffer,
      FDTD_BOUNDARY_HEADER_BYTES,
      8 * FDTD_BOUNDARY_EDGE_FLOATS,
    );
    this.pressureHeaderI32 = new Int32Array(pressureBuffer, 0, 16);
    this.pressureF32 = new Float32Array(pressureBuffer, ACOUSTIC_PRESSURE_OFFSET, ACOUSTIC_PRESSURE_PIXELS);
    this.occupancyU8 = new Uint8Array(pressureBuffer, ACOUSTIC_OCCUPANCY_OFFSET, ACOUSTIC_OCCUPANCY_BYTES);
    this.lu12Table = lu12Table;
  }

  /**
   * Create and start the AudioWorklet-backed FDTD acoustic engine.
   * Pre-compiles `WebAssembly.Module` on the main thread and transfers it to
   * the AudioWorklet thread (bypassing Worklet `fetch` restrictions).
   */
  public static async create(
    options: AcousticEngineOptions = {},
  ): Promise<AcousticEngine> {
    if (typeof crossOriginIsolated !== "undefined" && !crossOriginIsolated) {
      throw new Error(
        "AcousticEngine requires cross-origin isolation (COOP/COEP) for SharedArrayBuffer",
      );
    }
    if (typeof SharedArrayBuffer === "undefined") {
      throw new Error("SharedArrayBuffer is unavailable in this environment");
    }

    const AudioCtx =
      globalThis.AudioContext ??
      (globalThis as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) {
      throw new Error("Web Audio API AudioContext is unavailable");
    }

    const wasmModule = await compileWasmModule(options);
    const audioContext = new AudioCtx(
      options.sampleRate ? { sampleRate: options.sampleRate } : undefined,
    );

    const workletUrl =
      options.workletUrl ?? new URL("./fdtdWorklet.ts", import.meta.url).href;
    await audioContext.audioWorklet.addModule(workletUrl);

    const ringBuffer = new SharedArrayBuffer(16 + ACOUSTIC_RING_PAYLOAD_BYTES);
    const telemetryBuffer = new SharedArrayBuffer(ACOUSTIC_TELEMETRY_BYTES);
    const pcmBuffer = new SharedArrayBuffer(ACOUSTIC_PCM_BYTES);
    const boundaryBuffer = new SharedArrayBuffer(FDTD_BOUNDARY_SAB_BYTES);
    const pressureBuffer = new SharedArrayBuffer(ACOUSTIC_PRESSURE_SAB_BYTES);

    const workletNode = new AudioWorkletNode(
      audioContext,
      FDTD_WORKLET_PROCESSOR_NAME,
      {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2],
      },
    );
    // Direct connection to speakers: strictly zero ConvolverNode or BiquadFilterNode.
    workletNode.connect(audioContext.destination);

    const lu12FromWorklet = await new Promise<Float64Array>((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error("Timed out waiting for FDTD AudioWorklet ready handshake"));
      }, 10_000);

      workletNode.port.onmessage = (event: MessageEvent<unknown>) => {
        const msg = event.data as FdtdWorkletOutboundMessage | null;
        if (!msg || typeof msg !== "object") return;
        if (msg.type === "ready") {
          clearTimeout(timeout);
          resolve(Float64Array.from(msg.lu12Frequencies));
        } else if (msg.type === "error") {
          clearTimeout(timeout);
          reject(new Error(`FDTD AudioWorklet init failed: ${msg.message}`));
        }
      };

      const initMsg: FdtdWorkletInitMessage = {
        type: "init",
        wasmModule,
        ringBuffer,
        telemetryBuffer,
        pcmBuffer,
        boundaryBuffer,
        pressureBuffer,
        sampleRate: audioContext.sampleRate,
      };
      workletNode.port.postMessage(initMsg);
    });

    const engine = new AcousticEngine(
      audioContext,
      workletNode,
      ringBuffer,
      telemetryBuffer,
      pcmBuffer,
      boundaryBuffer,
      pressureBuffer,
      lu12FromWorklet,
    );
    if (options.masterGain !== undefined) {
      engine.setMasterGain(options.masterGain);
    }
    return engine;
  }

  /**
   * Create a headless engine pair (SharedArrayBuffer ring + telemetry) for Node tests
   * or offline simulation without requiring a browser `AudioContext`.
   */
  public static createHeadless(): AcousticEngine {
    const ringBuffer = new SharedArrayBuffer(16 + ACOUSTIC_RING_PAYLOAD_BYTES);
    const telemetryBuffer = new SharedArrayBuffer(ACOUSTIC_TELEMETRY_BYTES);
    const pcmBuffer = new SharedArrayBuffer(ACOUSTIC_PCM_BYTES);
    const boundaryBuffer = new SharedArrayBuffer(FDTD_BOUNDARY_SAB_BYTES);
    const pressureBuffer = new SharedArrayBuffer(ACOUSTIC_PRESSURE_SAB_BYTES);
    return new AcousticEngine(
      null,
      null,
      ringBuffer,
      telemetryBuffer,
      pcmBuffer,
      boundaryBuffer,
      pressureBuffer,
      computeLu12FallbackTable(),
    );
  }

  public get state(): AudioContextState | "headless" {
    return this.audioContext ? this.audioContext.state : "headless";
  }

  public get sampleRate(): number {
    if (this.audioContext) return this.audioContext.sampleRate;
    const reported = Atomics.load(this.telemetryI32, TELEMETRY_I32.SAMPLE_RATE);
    return reported > 0 ? reported : 48_000;
  }

  public getLu12Frequencies(): Float64Array {
    return this.lu12Table;
  }

  public getLu12Frequency(luIndex: number, octave = 0): number {
    const lu = ((luIndex % LU12_NOTES_PER_OCTAVE) + LU12_NOTES_PER_OCTAVE) % LU12_NOTES_PER_OCTAVE;
    const oct = Math.max(0, Math.min(LU12_OCTAVES - 1, octave | 0));
    return this.lu12Table[oct * LU12_NOTES_PER_OCTAVE + lu] ?? LU12_BASE_FREQ_HZ;
  }

  /** Gracefully unlock/resume AudioContext inside a user gesture handler. */
  public async unlock(): Promise<AudioContextState | "headless"> {
    if (!this.audioContext) return "headless";
    if (this.audioContext.state === "suspended") {
      await this.audioContext.resume();
    }
    return this.audioContext.state;
  }

  /** Attach one-shot gesture listeners to unlock audio automatically on first interaction. */
  public attachAutoUnlock(target: EventTarget = globalThis): () => void {
    this.unlockDetach?.();
    const handler = () => {
      void this.unlock().then((st) => {
        if (st === "running") {
          this.unlockDetach?.();
          this.unlockDetach = null;
        }
      });
    };
    const events = ["pointerdown", "keydown", "touchstart"] as const;
    for (const ev of events) {
      target.addEventListener(ev, handler, { passive: true });
    }
    const detach = () => {
      for (const ev of events) {
        target.removeEventListener(ev, handler);
      }
    };
    this.unlockDetach = detach;
    return detach;
  }

  public async suspend(): Promise<void> {
    if (this.audioContext && this.audioContext.state === "running") {
      await this.audioContext.suspend();
    }
  }

  private pushCommand(
    tag: AcousticCommandTag,
    arg0 = 0,
    arg1 = 0,
    arg2 = 0,
  ): boolean {
    if (this.disposed) return false;
    encodeAcousticCommand(this.cmdU32, tag, arg0, arg1, arg2);
    const written = this.ring.write(this.cmdBytes);
    if (written < ACOUSTIC_COMMAND_BYTES) {
      this.droppedCommands += 1;
      return false;
    }
    return true;
  }

  public setWaveSpeedQ88(q88: number): boolean {
    const val = q88 & 0xffff;
    this.prevWaveCQ88 = val;
    return this.pushCommand(AcousticCommandTag.SET_WAVE_C_Q88, val);
  }

  public setDampingQ88(q88: number): boolean {
    const val = q88 & 0xffff;
    this.prevDampingQ88 = val;
    return this.pushCommand(AcousticCommandTag.SET_DAMPING_Q88, val);
  }

  public setEars(lx: number, ly: number, rx: number, ry: number): boolean {
    return this.pushCommand(
      AcousticCommandTag.SET_EARS,
      packEarCoordQ88(lx, ly),
      packEarCoordQ88(rx, ry),
    );
  }

  public setMasterGain(gain: number): boolean {
    const q16 = Math.max(0, Math.min(0x000f_ffff, Math.round(gain * 65_536)));
    return this.pushCommand(AcousticCommandTag.SET_MASTER_GAIN, q16);
  }

  public clearWalls(): boolean {
    this.committedWalls.fill(0);
    return this.pushCommand(AcousticCommandTag.CLEAR_WALLS);
  }

  public clearPressure(): boolean {
    return this.pushCommand(AcousticCommandTag.CLEAR_PRESSURE);
  }

  public setWallCell(gx: number, gy: number, reflectance: number): boolean {
    const ix = Math.max(0, Math.min(FDTD_GRID_WIDTH - 1, gx | 0));
    const iy = Math.max(0, Math.min(FDTD_GRID_HEIGHT - 1, gy | 0));
    const idx = iy * FDTD_GRID_WIDTH + ix;
    const reflU8 = Math.max(0, Math.min(255, Math.round(reflectance * 255)));
    this.committedWalls[idx] = reflU8 >= 180 ? 1.0 : reflU8 / 255.0;
    return this.pushCommand(
      AcousticCommandTag.SET_WALL_DIFF3,
      packWallDiffEntry(idx, reflU8),
      EMPTY_WALL_DIFF_ENTRY,
      EMPTY_WALL_DIFF_ENTRY,
    );
  }

  /**
   * Submit one Round 12 door/wall mask word. `kind` 0 = door, 1 = wall.
   * Each command carries a strictly increasing sequence so the AudioWorklet's
   * batched apply never regresses on an out-of-order write.
   */
  public applyR12Mask(
    wordIndex: number,
    bits: number,
    kind: number,
    seq?: number,
  ): boolean {
    if (this.disposed) return false;
    this.r12CommandSeq = (seq ?? this.r12CommandSeq + 1) & 0xffff;
    encodeR12MaskCommand(this.cmdU32, kind, wordIndex, bits, this.r12CommandSeq);
    const written = this.ring.write(this.cmdBytes);
    if (written < ACOUSTIC_COMMAND_BYTES) {
      this.droppedCommands += 1;
      return false;
    }
    return true;
  }

  /**
   * Diff the Round 12 extended MMIO window (28 words: door 0..2, wall 0..2 at
   * 3..4, sequence at 5) against the last submitted values and push only the
   * changed words. Mirrors `syncFromVm` for the legacy 0x3000..0x5FFF walls.
   */
  public syncR12Mask(extended: Uint16Array): void {
    if (extended.length < 6) return;
    const seq = extended[5] ?? 0;
    if (seq === this.prevR12Seq) return;
    this.prevR12Seq = seq;
    for (let i = 0; i < 3; i += 1) {
      const value = extended[i] ?? 0;
      if (value !== this.prevR12Door[i]) {
        this.prevR12Door[i] = value;
        this.applyR12Mask(i, value, 0);
      }
    }
    for (let i = 0; i < 2; i += 1) {
      const value = extended[3 + i] ?? 0;
      if (value !== this.prevR12Wall[i]) {
        this.prevR12Wall[i] = value;
        this.applyR12Mask(i, value, 1);
      }
    }
  }

  /**
   * Tear-free read of the published full-resolution pressure field. Returns
   * false when no fresh snapshot was available (caller keeps its last frame).
   */
  public readPressurePixels(out: Float32Array): boolean {
    if (out.length < ACOUSTIC_PRESSURE_PIXELS) {
      throw new RangeError(`out must have length >= ${ACOUSTIC_PRESSURE_PIXELS}`);
    }
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const seqStart = Atomics.load(this.pressureHeaderI32, PRESSURE_HEADER_I32.SEQ);
      if ((seqStart & 1) !== 0) continue;
      out.set(this.pressureF32);
      const seqEnd = Atomics.load(this.pressureHeaderI32, PRESSURE_HEADER_I32.SEQ);
      if (seqStart === seqEnd) return true;
    }
    return false;
  }

  /** Tear-free read of the particle occupancy mask. */
  public readOccupancyMask(out: Uint8Array): boolean {
    if (out.length < ACOUSTIC_OCCUPANCY_BYTES) {
      throw new RangeError(`out must have length >= ${ACOUSTIC_OCCUPANCY_BYTES}`);
    }
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const seqStart = Atomics.load(this.pressureHeaderI32, PRESSURE_HEADER_I32.SEQ);
      if ((seqStart & 1) !== 0) continue;
      out.set(this.occupancyU8);
      const seqEnd = Atomics.load(this.pressureHeaderI32, PRESSURE_HEADER_I32.SEQ);
      if (seqStart === seqEnd) return true;
    }
    return false;
  }

  /** Pressure at a discrete FDTD cell from the last published snapshot. */
  public probePressure(x: number, y: number): number {
    if (x < 0 || x >= FDTD_GRID_WIDTH || y < 0 || y >= FDTD_GRID_HEIGHT) return 0;
    return this.pressureF32[y * FDTD_GRID_WIDTH + x] ?? 0;
  }

  /** Last consumed Round 12 mask sequence (diagnostics). */
  public get r12MaskSequence(): number {
    return this.prevR12Seq;
  }

  public triggerNote(
    instrument: AcousticInstrument | number,
    luIndex: number,
    octave: number,
    x: number,
    y: number,
    velocity = 3,
    channel = 0,
  ): boolean {
    const control = packAcousticControl(instrument, luIndex, octave, 1, velocity);
    const position = packAcousticPosition(x, y);
    return this.pushCommand(
      AcousticCommandTag.TRIGGER_EXCITATION,
      ((position & 0xffff) << 16) | (control & 0xffff),
      channel & 0x0f,
    );
  }

  /** Push a conditioned external PCM sample S(x,y,t) (e.g. from MicFdtdInjector) into FDTD. */
  public pushExternalPcmSample(sample: number, gridX: number, gridY: number): boolean {
    const clamped = Math.max(-1, Math.min(1, sample));
    const q15 = Math.round(clamped * 32767) | 0;
    const pos = ((gridY & 0xff) << 8) | (gridX & 0xff);
    return this.pushCommand(AcousticCommandTag.INJECT_PCM_SOURCE, q15, pos);
  }

  public setCoupledEdges(edgeMask: number): boolean {
    return this.pushCommand(AcousticCommandTag.SET_COUPLED_EDGES, edgeMask & 0x0f);
  }

  /** Write incoming Huygens strip into shared memory and notify AudioWorklet to inject it. */
  public injectBoundaryStrip(
    edge: number,
    pressure: Float32Array,
    normalVel: Float32Array,
    offset = 0,
  ): boolean {
    const slot =
      edge === FDTD_EDGE_LEFT
        ? 0
        : edge === FDTD_EDGE_RIGHT
          ? 1
          : edge === FDTD_EDGE_TOP
            ? 2
            : edge === FDTD_EDGE_BOTTOM
              ? 3
              : -1;
    if (slot < 0) return false;
    const len = Math.min(FDTD_EDGE_MAX_LEN, pressure.length, normalVel.length);
    const base = (4 + slot) * FDTD_BOUNDARY_EDGE_FLOATS;
    for (let i = 0; i < len; i += 1) {
      this.boundaryDataF32[base + i] = pressure[i] ?? 0;
      this.boundaryDataF32[base + FDTD_EDGE_MAX_LEN + i] = normalVel[i] ?? 0;
    }
    return this.pushCommand(AcousticCommandTag.INJECT_BOUNDARY_STRIP, edge & 0x0f, len, offset | 0);
  }

  /** Lock-free seqlock read of an outbound edge strip published by the AudioWorklet. */
  public readOutboundBoundaryEdge(
    edge: number,
    outPressure: Float32Array,
    outNormalVel: Float32Array,
  ): number {
    const slot =
      edge === FDTD_EDGE_LEFT
        ? 0
        : edge === FDTD_EDGE_RIGHT
          ? 1
          : edge === FDTD_EDGE_TOP
            ? 2
            : edge === FDTD_EDGE_BOTTOM
              ? 3
              : -1;
    if (slot < 0) return 0;
    const len = edge === FDTD_EDGE_LEFT || edge === FDTD_EDGE_RIGHT ? FDTD_GRID_HEIGHT : FDTD_GRID_WIDTH;
    const cap = Math.min(len, outPressure.length, outNormalVel.length);
    const base = slot * FDTD_BOUNDARY_EDGE_FLOATS;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const seq0 = Atomics.load(this.boundaryHeaderI32, 0);
      if ((seq0 & 1) !== 0) continue;
      for (let i = 0; i < cap; i += 1) {
        outPressure[i] = this.boundaryDataF32[base + i] ?? 0;
        outNormalVel[i] = this.boundaryDataF32[base + FDTD_EDGE_MAX_LEN + i] ?? 0;
      }
      const seq1 = Atomics.load(this.boundaryHeaderI32, 0);
      if (seq0 === seq1) return cap;
    }
    return 0;
  }

  /**
   * Synchronize `TIANYUAN-16` MMIO (`0x200B`, `0x200C`, `0x2020..0x203F`) and
   * spatial architectural wall memory (`0x3000..0x5FFF`) to the AudioWorklet
   * with zero heap allocations.
   */
  public syncFromVm(
    ram: Uint16Array,
    options?: {
      readonly syncExcitations?: boolean;
      readonly syncHeadEars?: boolean;
    },
  ): void {
    const waveC = ram[MMIO.FDTD_WAVE_C] ?? 0;
    if (waveC !== this.prevWaveCQ88) {
      this.setWaveSpeedQ88(waveC);
    }

    const damping = ram[MMIO.FDTD_DAMPING] ?? 0;
    if (damping !== this.prevDampingQ88) {
      this.setDampingQ88(damping);
    }

    if (options?.syncHeadEars) {
      const dx = ((ram[MMIO.HEAD_DX] ?? 0) << 16) >> 16;
      const dy = ((ram[MMIO.HEAD_DY] ?? 0) << 16) >> 16;
      const cx = 80 + Math.max(-24, Math.min(24, dx / 256));
      const cy = 40 + Math.max(-16, Math.min(16, dy / 256));
      this.setEars(cx - 10, cy, cx + 10, cy);
    }

    if (options?.syncExcitations !== false) {
      for (let ch = 0; ch < ACOUSTIC_CHANNELS; ch += 1) {
        const base = MMIO.ACOUSTIC_EXCITATION_START + ch * 2;
        const ctrl = ram[base] ?? 0;
        const pos = ram[base + 1] ?? 0;
        const prevCtrl = this.prevAcousticWords[ch * 2] ?? 0;
        const prevPos = this.prevAcousticWords[ch * 2 + 1] ?? 0;
        if (ctrl !== prevCtrl || pos !== prevPos) {
          this.prevAcousticWords[ch * 2] = ctrl;
          this.prevAcousticWords[ch * 2 + 1] = pos;
          if ((ctrl & 0x0004) !== 0) {
            this.pushCommand(
              AcousticCommandTag.TRIGGER_EXCITATION,
              ((pos & 0xffff) << 16) | (ctrl & 0xffff),
              ch,
            );
          }
        }
      }
    }

    // Check if any word in 0x3000..0x5FFF changed before recomputing wall projection.
    const spatialLen = SPATIAL_VM_ROWS * SPATIAL_VM_COLS;
    let spatialDirty = !this.wallShadowInitialized;
    for (let i = 0; i < spatialLen; i += 1) {
      const w = ram[0x3000 + i] ?? 0;
      if (w !== this.prevRamSpatial[i]) {
        this.prevRamSpatial[i] = w;
        spatialDirty = true;
      }
    }

    if (spatialDirty) {
      projectSpatialRamToFdtdWalls(ram, this.nextWalls);
      let diffCount = 0;
      for (let idx = 0; idx < FDTD_GRID_CELLS; idx += 1) {
        const nextVal = this.nextWalls[idx] ?? 0;
        const prevVal = this.committedWalls[idx] ?? 0;
        if (Math.abs(nextVal - prevVal) > 1e-4) {
          this.committedWalls[idx] = nextVal;
          this.changedWallIndices[diffCount] = idx;
          diffCount += 1;
        }
      }
      this.wallShadowInitialized = true;

      for (let i = 0; i < diffCount; i += 3) {
        const i0 = this.changedWallIndices[i] ?? 0xffff;
        const e0 =
          i < diffCount
            ? packWallDiffEntry(
                i0,
                Math.round((this.committedWalls[i0] ?? 0) * 255),
              )
            : EMPTY_WALL_DIFF_ENTRY;

        const i1 = i + 1 < diffCount ? (this.changedWallIndices[i + 1] ?? 0xffff) : 0xffff;
        const e1 =
          i + 1 < diffCount
            ? packWallDiffEntry(
                i1,
                Math.round((this.committedWalls[i1] ?? 0) * 255),
              )
            : EMPTY_WALL_DIFF_ENTRY;

        const i2 = i + 2 < diffCount ? (this.changedWallIndices[i + 2] ?? 0xffff) : 0xffff;
        const e2 =
          i + 2 < diffCount
            ? packWallDiffEntry(
                i2,
                Math.round((this.committedWalls[i2] ?? 0) * 255),
              )
            : EMPTY_WALL_DIFF_ENTRY;

        this.pushCommand(AcousticCommandTag.SET_WALL_DIFF3, e0, e1, e2);
      }
    }
  }

  /**
   * Lock-free seqlock reader returning tear-free telemetry and (if `destField` is supplied)
   * the latest 60 Hz 80x40 downsampled `p_curr` snapshot for GPU/Canvas visualization.
   */
  public readSnapshot(destField?: Float32Array): AcousticTelemetry {
    if (destField && destField.length < FDTD_PREVIEW_CELLS) {
      throw new RangeError(
        `destField must have length >= ${FDTD_PREVIEW_CELLS}`,
      );
    }
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const seqStart = Atomics.load(this.telemetryI32, TELEMETRY_I32.SEQ);
      if ((seqStart & 1) !== 0) continue;

      const blockCount = this.telemetryI32[TELEMETRY_I32.BLOCK_COUNT] ?? 0;
      const activeVoices = this.telemetryI32[TELEMETRY_I32.ACTIVE_VOICES] ?? 0;
      const rmsLeft = this.telemetryF32[TELEMETRY_F32.RMS_L] ?? 0;
      const rmsRight = this.telemetryF32[TELEMETRY_F32.RMS_R] ?? 0;
      const peakAbs = this.telemetryF32[TELEMETRY_F32.PEAK_ABS] ?? 0;
      const effectiveLambda =
        this.telemetryF32[TELEMETRY_F32.EFFECTIVE_LAMBDA] ?? 0;
      const lastBlockUs = this.telemetryF32[TELEMETRY_F32.LAST_BLOCK_US] ?? 0;
      const dampingGamma = this.telemetryF32[TELEMETRY_F32.DAMPING_GAMMA] ?? 0;
      const sampleRate =
        Atomics.load(this.telemetryI32, TELEMETRY_I32.SAMPLE_RATE) ||
        this.sampleRate;
      const ready =
        Atomics.load(this.telemetryI32, TELEMETRY_I32.READY_FLAG) !== 0;

      if (destField) {
        destField.set(this.telemetryField);
      }

      const seqEnd = Atomics.load(this.telemetryI32, TELEMETRY_I32.SEQ);
      if (seqStart === seqEnd) {
        return {
          blockCount,
          activeVoices,
          droppedCommands: this.droppedCommands,
          rmsLeft,
          rmsRight,
          peakAbs,
          effectiveLambda,
          lastBlockUs,
          dampingGamma,
          sampleRate,
          ready,
        };
      }
    }

    return {
      blockCount: this.telemetryI32[TELEMETRY_I32.BLOCK_COUNT] ?? 0,
      activeVoices: this.telemetryI32[TELEMETRY_I32.ACTIVE_VOICES] ?? 0,
      droppedCommands: this.droppedCommands,
      rmsLeft: this.telemetryF32[TELEMETRY_F32.RMS_L] ?? 0,
      rmsRight: this.telemetryF32[TELEMETRY_F32.RMS_R] ?? 0,
      peakAbs: this.telemetryF32[TELEMETRY_F32.PEAK_ABS] ?? 0,
      effectiveLambda: this.telemetryF32[TELEMETRY_F32.EFFECTIVE_LAMBDA] ?? 0,
      lastBlockUs: this.telemetryF32[TELEMETRY_F32.LAST_BLOCK_US] ?? 0,
      dampingGamma: this.telemetryF32[TELEMETRY_F32.DAMPING_GAMMA] ?? 0,
      sampleRate: this.sampleRate,
      ready: Atomics.load(this.telemetryI32, TELEMETRY_I32.READY_FLAG) !== 0,
    };
  }

  /** Lock-free seqlock reader for the latest 128-sample raw FDTD PCM block (mono mix). */
  public readPcmBlock(outMono: Float32Array): number {
    const cap = Math.min(ACOUSTIC_PCM_SAMPLES, outMono.length);
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const seqStart = Atomics.load(this.pcmHeaderI32, 0);
      if ((seqStart & 1) !== 0) continue;
      const frames = Math.min(cap, this.pcmHeaderI32[1] ?? 0);
      for (let i = 0; i < frames; i += 1) {
        outMono[i] = 0.5 * ((this.pcmLeftF32[i] ?? 0) + (this.pcmRightF32[i] ?? 0));
      }
      const seqEnd = Atomics.load(this.pcmHeaderI32, 0);
      if (seqStart === seqEnd) {
        return frames;
      }
    }
    return 0;
  }

  /** Quantize stereo RMS [0..1] to Q0.16 u16 for feeding back into VM `MIC_RMS`. */
  public readRmsU16(): number {
    const t = this.readSnapshot();
    const rms = Math.min(1, 0.5 * (t.rmsLeft + t.rmsRight));
    return Math.round(rms * 0xffff) & 0xffff;
  }

  public getCommittedWalls(): Float32Array {
    return this.committedWalls;
  }

  public async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    this.unlockDetach?.();
    this.unlockDetach = null;
    if (this.workletNode) {
      this.workletNode.port.postMessage({ type: "dispose" });
      this.workletNode.disconnect();
    }
    if (this.audioContext && this.audioContext.state !== "closed") {
      await this.audioContext.close();
    }
  }
}

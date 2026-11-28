import {
  ACOUSTIC_COMMAND_BYTES,
  ACOUSTIC_OCCUPANCY_BYTES,
  ACOUSTIC_OCCUPANCY_OFFSET,
  ACOUSTIC_PRESSURE_OFFSET,
  ACOUSTIC_PRESSURE_SAB_BYTES,
  ACOUSTIC_TELEMETRY_HEADER_BYTES,
  AcousticCommandTag,
  FDTD_AUDIO_BLOCK_FRAMES,
  FDTD_BOUNDARY_EDGE_FLOATS,
  FDTD_BOUNDARY_HEADER_BYTES,
  FDTD_BOUNDARY_SAB_BYTES,
  FDTD_EDGE_BOTTOM,
  FDTD_EDGE_LEFT,
  FDTD_EDGE_MAX_LEN,
  FDTD_EDGE_RIGHT,
  FDTD_EDGE_TOP,
  FDTD_GRID_CELLS,
  FDTD_PREVIEW_CELLS,
  LU12_TABLE_LEN,
  PRESSURE_HEADER_I32,
  SpscRingBuffer,
  TELEMETRY_F32,
  TELEMETRY_I32,
  unpackEarCoordQ88,
} from "@tianyuan/shared-abi";
import type {
  AudioWorkletProcessorBase,
  WorkletGlobalScopeLike,
} from "./workletTypes.d.ts";

export const FDTD_WORKLET_PROCESSOR_NAME = "tianyuan-fdtd-processor";

export interface FdtdWasmExports extends WebAssembly.Exports {
  readonly memory: WebAssembly.Memory;
  fdtd_init(outputSampleRate: number): void;
  fdtd_set_wave_c_q88(q88: number): void;
  fdtd_set_damping_q88(q88: number): void;
  fdtd_set_ears(lx: number, ly: number, rx: number, ry: number): void;
  fdtd_set_master_gain(gain: number): void;
  fdtd_trigger_excitation(control: number, position: number, channel: number): void;
  fdtd_set_wall_cell(idx: number, reflectance: number): void;
  fdtd_mark_walls_dirty(): void;
  fdtd_clear_walls(): void;
  fdtd_clear_pressure(): void;
  fdtd_render_block(frames: number): void;
  fdtd_write_preview(): void;
  fdtd_out_left_ptr(): number;
  fdtd_out_right_ptr(): number;
  fdtd_preview_ptr(): number;
  fdtd_wall_ptr(): number;
  fdtd_wall_len(): number;
  fdtd_lu12_freqs_ptr(): number;
  fdtd_effective_lambda(): number;
  fdtd_damping_gamma(): number;
  fdtd_active_voices(): number;
  fdtd_rms_left(): number;
  fdtd_rms_right(): number;
  fdtd_peak_abs(): number;
  fdtd_push_external_pcm(sample: number, x: number, y: number): void;
  fdtd_step_once(): void;
  fdtd_set_coupled_edges(mask: number): void;
  fdtd_extract_edge(edge: number): number;
  fdtd_inject_edge(edge: number, len: number, offset: number): void;
  fdtd_edge_out_p_ptr(): number;
  fdtd_edge_out_vn_ptr(): number;
  fdtd_edge_in_p_ptr(): number;
  fdtd_edge_in_vn_ptr(): number;
  fdtd_sample_bilinear(x: number, y: number): number;
  fdtd_apply_r12_mask(kind: number, wordIndex: number, bits: number, seq: number): number;
  fdtd_pressure_ptr(): number;
  fdtd_pressure_len(): number;
  fdtd_probe_cell(x: number, y: number): number;
  fdtd_write_occupancy(threshold: number): void;
  fdtd_occupancy_ptr(): number;
  fdtd_r12_mask_sequence(): number;
}

export interface FdtdWorkletInitMessage {
  readonly type: "init";
  readonly wasmModule: WebAssembly.Module;
  readonly ringBuffer: SharedArrayBuffer;
  readonly telemetryBuffer: SharedArrayBuffer;
  readonly pcmBuffer?: SharedArrayBuffer;
  readonly boundaryBuffer?: SharedArrayBuffer;
  readonly pressureBuffer?: SharedArrayBuffer;
  readonly sampleRate: number;
}

export type FdtdWorkletOutboundMessage =
  | {
      readonly type: "ready";
      readonly sampleRate: number;
      readonly lu12Frequencies: number[];
    }
  | {
      readonly type: "error";
      readonly message: string;
    };

/**
 * Zero-allocation real-time kernel executed by `FdtdWorkletProcessor.process()`
 * and directly testable in Node without browser audio hardware.
 */
export class FdtdWorkletKernel {
  public readonly exports: FdtdWasmExports;
  public readonly ring: SpscRingBuffer;
  public readonly sampleRate: number;

  private readonly telemetryI32: Int32Array;
  private readonly telemetryF32: Float32Array;
  private readonly telemetryField: Float32Array;
  private readonly pcmHeaderI32: Int32Array | null;
  private readonly pcmLeftF32: Float32Array | null;
  private readonly pcmRightF32: Float32Array | null;
  private readonly boundaryHeaderI32: Int32Array | null;
  private readonly boundaryDataF32: Float32Array | null;
  private readonly pressureHeaderI32: Int32Array | null;
  private readonly pressureF32: Float32Array | null;
  private readonly occupancyU8: Uint8Array | null;

  // Pre-allocated command staging buffer (never re-allocated in processBlock).
  private readonly cmdBytes = new Uint8Array(ACOUSTIC_COMMAND_BYTES);
  private readonly cmdU32 = new Uint32Array(this.cmdBytes.buffer);

  private cachedBuffer: ArrayBuffer | null = null;
  private wasmLeft = new Float32Array(0);
  private wasmRight = new Float32Array(0);
  private wasmPreview = new Float32Array(0);
  private wasmEdgeOutP = new Float32Array(0);
  private wasmEdgeOutVn = new Float32Array(0);
  private wasmEdgeInP = new Float32Array(0);
  private wasmEdgeInVn = new Float32Array(0);
  private wasmPressure = new Float32Array(0);
  private wasmOccupancy = new Uint8Array(0);
  private r12MaskDirty = false;

  private readonly previewStrideBlocks: number;
  private coupledEdgesMask = 0;
  private blockCount = 0;

  private constructor(
    exports: FdtdWasmExports,
    ringBuffer: SharedArrayBuffer,
    telemetryBuffer: SharedArrayBuffer,
    sampleRate: number,
    pcmBuffer?: SharedArrayBuffer,
    boundaryBuffer?: SharedArrayBuffer,
    pressureBuffer?: SharedArrayBuffer,
  ) {
    this.exports = exports;
    this.ring = new SpscRingBuffer(ringBuffer);
    this.sampleRate = sampleRate;
    this.telemetryI32 = new Int32Array(telemetryBuffer, 0, 16);
    this.telemetryF32 = new Float32Array(telemetryBuffer, 0, 16);
    this.telemetryField = new Float32Array(
      telemetryBuffer,
      ACOUSTIC_TELEMETRY_HEADER_BYTES,
      FDTD_PREVIEW_CELLS,
    );
    if (pcmBuffer !== undefined && pcmBuffer.byteLength >= 16 + 128 * 8) {
      this.pcmHeaderI32 = new Int32Array(pcmBuffer, 0, 4);
      this.pcmLeftF32 = new Float32Array(pcmBuffer, 16, 128);
      this.pcmRightF32 = new Float32Array(pcmBuffer, 16 + 128 * 4, 128);
    } else {
      this.pcmHeaderI32 = null;
      this.pcmLeftF32 = null;
      this.pcmRightF32 = null;
    }
    if (boundaryBuffer !== undefined && boundaryBuffer.byteLength >= FDTD_BOUNDARY_SAB_BYTES) {
      this.boundaryHeaderI32 = new Int32Array(boundaryBuffer, 0, 16);
      this.boundaryDataF32 = new Float32Array(
        boundaryBuffer,
        FDTD_BOUNDARY_HEADER_BYTES,
        8 * FDTD_BOUNDARY_EDGE_FLOATS,
      );
    } else {
      this.boundaryHeaderI32 = null;
      this.boundaryDataF32 = null;
    }
    if (pressureBuffer !== undefined && pressureBuffer.byteLength >= ACOUSTIC_PRESSURE_SAB_BYTES) {
      this.pressureHeaderI32 = new Int32Array(pressureBuffer, 0, 16);
      this.pressureF32 = new Float32Array(pressureBuffer, ACOUSTIC_PRESSURE_OFFSET, FDTD_GRID_CELLS);
      this.occupancyU8 = new Uint8Array(pressureBuffer, ACOUSTIC_OCCUPANCY_OFFSET, ACOUSTIC_OCCUPANCY_BYTES);
    } else {
      this.pressureHeaderI32 = null;
      this.pressureF32 = null;
      this.occupancyU8 = null;
    }
    this.previewStrideBlocks = Math.max(
      1,
      Math.round(sampleRate / (FDTD_AUDIO_BLOCK_FRAMES * 60)),
    );

    this.exports.fdtd_init(sampleRate);
    this.refreshWasmViews();

    Atomics.store(this.telemetryI32, TELEMETRY_I32.SAMPLE_RATE, Math.round(sampleRate));
    Atomics.store(this.telemetryI32, TELEMETRY_I32.READY_FLAG, 1);
  }

  public static async instantiate(
    wasmModule: WebAssembly.Module,
    ringBuffer: SharedArrayBuffer,
    telemetryBuffer: SharedArrayBuffer,
    sampleRate: number,
    pcmBuffer?: SharedArrayBuffer,
    boundaryBuffer?: SharedArrayBuffer,
    pressureBuffer?: SharedArrayBuffer,
  ): Promise<FdtdWorkletKernel> {
    // Pure zero-import WASM binary: instantiate directly without any browser/JS bindings.
    const instance = await WebAssembly.instantiate(wasmModule, {});
    const exports = instance.exports as unknown as FdtdWasmExports;
    return new FdtdWorkletKernel(
      exports,
      ringBuffer,
      telemetryBuffer,
      sampleRate,
      pcmBuffer,
      boundaryBuffer,
      pressureBuffer,
    );
  }

  public readLu12Frequencies(): number[] {
    const ptr = this.exports.fdtd_lu12_freqs_ptr();
    const view = new Float64Array(this.exports.memory.buffer, ptr, LU12_TABLE_LEN);
    return Array.from(view);
  }

  /** Zero-copy view over `p_curr` for same-thread (headless) inspection. */
  public pressureView(): Float32Array {
    return this.wasmPressure;
  }

  /** Particle occupancy mask view (rebuilt by `publishPressureField`). */
  public occupancyView(): Uint8Array {
    return this.wasmOccupancy;
  }

  /** Zero-copy view over the live wall reflectance plane (diagnostics/tests). */
  public wallView(): Float32Array {
    return new Float32Array(
      this.exports.memory.buffer,
      this.exports.fdtd_wall_ptr(),
      this.exports.fdtd_wall_len(),
    );
  }

  /** Direct discrete-cell pressure probe. */
  public probeCell(x: number, y: number): number {
    return this.exports.fdtd_probe_cell(x & 0xffff, y & 0xffff);
  }

  /** Apply a door/wall mask word directly (bypasses the SPSC ring). */
  public applyR12Mask(kind: number, wordIndex: number, bits: number, seq: number): boolean {
    return this.exports.fdtd_apply_r12_mask(kind, wordIndex, bits & 0xffff, seq & 0xffff) === 1;
  }

  public maskSequence(): number {
    return this.exports.fdtd_r12_mask_sequence();
  }

  private refreshWasmViews(): void {
    const buf = this.exports.memory.buffer as ArrayBuffer;
    if (this.cachedBuffer === buf) return;
    this.cachedBuffer = buf;
    this.wasmLeft = new Float32Array(buf, this.exports.fdtd_out_left_ptr(), 256);
    this.wasmRight = new Float32Array(buf, this.exports.fdtd_out_right_ptr(), 256);
    this.wasmPreview = new Float32Array(
      buf,
      this.exports.fdtd_preview_ptr(),
      FDTD_PREVIEW_CELLS,
    );
    this.wasmEdgeOutP = new Float32Array(buf, this.exports.fdtd_edge_out_p_ptr(), FDTD_EDGE_MAX_LEN);
    this.wasmEdgeOutVn = new Float32Array(buf, this.exports.fdtd_edge_out_vn_ptr(), FDTD_EDGE_MAX_LEN);
    this.wasmEdgeInP = new Float32Array(buf, this.exports.fdtd_edge_in_p_ptr(), FDTD_EDGE_MAX_LEN);
    this.wasmEdgeInVn = new Float32Array(buf, this.exports.fdtd_edge_in_vn_ptr(), FDTD_EDGE_MAX_LEN);
    this.wasmPressure = new Float32Array(
      buf,
      this.exports.fdtd_pressure_ptr(),
      this.exports.fdtd_pressure_len(),
    );
    this.wasmOccupancy = new Uint8Array(
      buf,
      this.exports.fdtd_occupancy_ptr(),
      FDTD_GRID_CELLS,
    );
  }

  private applyWallEntry(entry: number): void {
    const cellIdx = entry & 0xffff;
    if (cellIdx >= FDTD_GRID_CELLS) return;
    const reflU8 = (entry >>> 16) & 0xff;
    const refl = reflU8 >= 180 ? 1.0 : reflU8 / 255.0;
    this.exports.fdtd_set_wall_cell(cellIdx, refl);
  }

  private drainCommands(): void {
    const u32 = this.cmdU32;
    this.r12MaskDirty = false;
    while (this.ring.availableToRead() >= ACOUSTIC_COMMAND_BYTES) {
      const readBytes = this.ring.read(this.cmdBytes);
      if (readBytes < ACOUSTIC_COMMAND_BYTES) break;

      const tag = u32[0] ?? 0;
      const arg0 = u32[1] ?? 0;
      const arg1 = u32[2] ?? 0;
      const arg2 = u32[3] ?? 0;

      switch (tag) {
        case AcousticCommandTag.TRIGGER_EXCITATION: {
          const control = arg0 & 0xffff;
          const position = (arg0 >>> 16) & 0xffff;
          this.exports.fdtd_trigger_excitation(control, position, arg1);
          break;
        }
        case AcousticCommandTag.SET_WAVE_C_Q88: {
          this.exports.fdtd_set_wave_c_q88(arg0 & 0xffff);
          break;
        }
        case AcousticCommandTag.SET_DAMPING_Q88: {
          this.exports.fdtd_set_damping_q88(arg0 & 0xffff);
          break;
        }
        case AcousticCommandTag.SET_EARS: {
          const left = unpackEarCoordQ88(arg0);
          const right = unpackEarCoordQ88(arg1);
          this.exports.fdtd_set_ears(left.x, left.y, right.x, right.y);
          break;
        }
        case AcousticCommandTag.SET_WALL_DIFF3: {
          this.applyWallEntry(arg0);
          this.applyWallEntry(arg1);
          this.applyWallEntry(arg2);
          break;
        }
        case AcousticCommandTag.CLEAR_WALLS: {
          this.exports.fdtd_clear_walls();
          break;
        }
        case AcousticCommandTag.CLEAR_PRESSURE: {
          this.exports.fdtd_clear_pressure();
          break;
        }
        case AcousticCommandTag.SET_MASTER_GAIN: {
          this.exports.fdtd_set_master_gain(arg0 / 65_536);
          break;
        }
        case AcousticCommandTag.INJECT_PCM_SOURCE: {
          const sample = ((arg0 << 0) >> 0) / 32768.0;
          const x = arg1 & 0xff;
          const y = (arg1 >>> 8) & 0xff;
          this.exports.fdtd_push_external_pcm(sample, x, y);
          break;
        }
        case AcousticCommandTag.SET_COUPLED_EDGES: {
          this.coupledEdgesMask = arg0 & 0x0f;
          this.exports.fdtd_set_coupled_edges(this.coupledEdgesMask);
          break;
        }
        case AcousticCommandTag.INJECT_BOUNDARY_STRIP: {
          if (this.boundaryHeaderI32 !== null && this.boundaryDataF32 !== null) {
            const edge = arg0 & 0x0f;
            const len = Math.min(FDTD_EDGE_MAX_LEN, arg1 & 0xffff);
            const offset = arg2 | 0;
            const edgeSlot = edgeToSlot(edge);
            if (edgeSlot >= 0) {
              const base = (4 + edgeSlot) * FDTD_BOUNDARY_EDGE_FLOATS;
              for (let i = 0; i < len; i += 1) {
                this.wasmEdgeInP[i] = this.boundaryDataF32[base + i] ?? 0;
                this.wasmEdgeInVn[i] = this.boundaryDataF32[base + FDTD_EDGE_MAX_LEN + i] ?? 0;
              }
              this.exports.fdtd_inject_edge(edge, len, offset);
            }
          }
          break;
        }
        case AcousticCommandTag.APPLY_R12_MASK: {
          const kind = (arg0 >>> 16) & 1;
          const wordIndex = arg0 & 0xffff;
          this.exports.fdtd_apply_r12_mask(kind, wordIndex, arg1 & 0xffff, arg2 & 0xffff);
          this.r12MaskDirty = true;
          break;
        }
        default:
          break;
      }
    }
    // Batch all mask writes into a single stencil rebuild for this audio block.
    if (this.r12MaskDirty) this.exports.fdtd_mark_walls_dirty();
  }

  /**
   * Publish full-resolution pressure + occupancy under an odd/even seqlock so
   * the main thread can read a tear-free snapshot. Zero allocation.
   */
  private publishPressureField(): void {
    if (this.pressureHeaderI32 === null || this.pressureF32 === null || this.occupancyU8 === null) {
      return;
    }
    const seq = Atomics.load(this.pressureHeaderI32, PRESSURE_HEADER_I32.SEQ);
    Atomics.store(this.pressureHeaderI32, PRESSURE_HEADER_I32.SEQ, seq + 1);
    this.exports.fdtd_write_occupancy(1e-4);
    this.pressureF32.set(this.wasmPressure);
    this.occupancyU8.set(this.wasmOccupancy);
    Atomics.store(this.pressureHeaderI32, PRESSURE_HEADER_I32.BLOCK_COUNT, this.blockCount);
    Atomics.store(this.pressureHeaderI32, PRESSURE_HEADER_I32.SEQ, seq + 2);
  }

  /**
   * Zero-allocation per-block audio + PDE step executed inside AudioWorklet.process().
   */
  public processBlock(outLeft: Float32Array, outRight: Float32Array): void {
    const startUs =
      typeof performance !== "undefined" ? performance.now() * 1000 : 0;

    this.drainCommands();
    this.refreshWasmViews();

    const frames = outLeft.length <= 256 ? outLeft.length : 256;
    this.exports.fdtd_render_block(frames);

    const srcL = this.wasmLeft;
    const srcR = this.wasmRight;
    for (let i = 0; i < frames; i += 1) {
      outLeft[i] = srcL[i] ?? 0;
      outRight[i] = srcR[i] ?? 0;
    }

    this.blockCount += 1;
    const publishField = this.blockCount % this.previewStrideBlocks === 0;
    if (publishField) {
      this.exports.fdtd_write_preview();
      this.publishPressureField();
    }

    const endUs = typeof performance !== "undefined" ? performance.now() * 1000 : 0;
    const elapsedUs = endUs >= startUs ? endUs - startUs : 0;

    // Publish telemetry and (at 60 Hz) downsampled pressure field under an atomic seqlock.
    const seq0 = Atomics.load(this.telemetryI32, TELEMETRY_I32.SEQ);
    Atomics.store(this.telemetryI32, TELEMETRY_I32.SEQ, (seq0 + 1) | 0);

    this.telemetryI32[TELEMETRY_I32.BLOCK_COUNT] = this.blockCount | 0;
    this.telemetryI32[TELEMETRY_I32.ACTIVE_VOICES] =
      this.exports.fdtd_active_voices() | 0;
    this.telemetryF32[TELEMETRY_F32.RMS_L] = this.exports.fdtd_rms_left();
    this.telemetryF32[TELEMETRY_F32.RMS_R] = this.exports.fdtd_rms_right();
    this.telemetryF32[TELEMETRY_F32.PEAK_ABS] = this.exports.fdtd_peak_abs();
    this.telemetryF32[TELEMETRY_F32.EFFECTIVE_LAMBDA] =
      this.exports.fdtd_effective_lambda();
    this.telemetryF32[TELEMETRY_F32.LAST_BLOCK_US] = elapsedUs;
    this.telemetryF32[TELEMETRY_F32.DAMPING_GAMMA] =
      this.exports.fdtd_damping_gamma();

    if (publishField) {
      this.telemetryField.set(this.wasmPreview);
    }

    if (
      this.coupledEdgesMask !== 0 &&
      this.boundaryHeaderI32 !== null &&
      this.boundaryDataF32 !== null
    ) {
      const bSeq = Atomics.load(this.boundaryHeaderI32, 0);
      Atomics.store(this.boundaryHeaderI32, 0, (bSeq + 1) | 0);
      const edges = [FDTD_EDGE_LEFT, FDTD_EDGE_RIGHT, FDTD_EDGE_TOP, FDTD_EDGE_BOTTOM] as const;
      for (let s = 0; s < edges.length; s += 1) {
        const edgeBit = edges[s]!;
        if ((this.coupledEdgesMask & edgeBit) !== 0) {
          const len = this.exports.fdtd_extract_edge(edgeBit);
          const base = s * FDTD_BOUNDARY_EDGE_FLOATS;
          for (let i = 0; i < len; i += 1) {
            this.boundaryDataF32[base + i] = this.wasmEdgeOutP[i] ?? 0;
            this.boundaryDataF32[base + FDTD_EDGE_MAX_LEN + i] = this.wasmEdgeOutVn[i] ?? 0;
          }
        }
      }
      this.boundaryHeaderI32[1] = this.blockCount | 0;
      Atomics.store(this.boundaryHeaderI32, 0, (bSeq + 2) | 0);
    }

    if (this.pcmHeaderI32 !== null && this.pcmLeftF32 !== null && this.pcmRightF32 !== null) {
      const pSeq = Atomics.load(this.pcmHeaderI32, 0);
      Atomics.store(this.pcmHeaderI32, 0, (pSeq + 1) | 0);
      const copyLen = frames < 128 ? frames : 128;
      this.pcmHeaderI32[1] = copyLen;
      for (let i = 0; i < copyLen; i += 1) {
        this.pcmLeftF32[i] = srcL[i] ?? 0;
        this.pcmRightF32[i] = srcR[i] ?? 0;
      }
      Atomics.store(this.pcmHeaderI32, 0, (pSeq + 2) | 0);
    }

    Atomics.store(this.telemetryI32, TELEMETRY_I32.SEQ, (seq0 + 2) | 0);
  }
}

function edgeToSlot(edge: number): number {
  if (edge === FDTD_EDGE_LEFT) return 0;
  if (edge === FDTD_EDGE_RIGHT) return 1;
  if (edge === FDTD_EDGE_TOP) return 2;
  if (edge === FDTD_EDGE_BOTTOM) return 3;
  return -1;
}

const workletScope = globalThis as unknown as WorkletGlobalScopeLike;

if (
  typeof workletScope.AudioWorkletProcessor === "function" &&
  typeof workletScope.registerProcessor === "function"
) {
  const BaseProcessor: typeof AudioWorkletProcessorBase =
    workletScope.AudioWorkletProcessor;

  class FdtdWorkletProcessor extends BaseProcessor {
    private kernel: FdtdWorkletKernel | null = null;
    private disposed = false;

    public constructor() {
      super();
      this.port.onmessage = (event: MessageEvent<unknown>) => {
        const data = event.data as FdtdWorkletInitMessage | { readonly type: "dispose" } | null;
        if (!data || typeof data !== "object") return;
        if (data.type === "dispose") {
          this.disposed = true;
          this.kernel = null;
          return;
        }
        if (data.type === "init") {
          void this.initializeKernel(data);
        }
      };
    }

    private async initializeKernel(msg: FdtdWorkletInitMessage): Promise<void> {
      try {
        const rate =
          typeof workletScope.sampleRate === "number" && workletScope.sampleRate > 0
            ? workletScope.sampleRate
            : msg.sampleRate;
        this.kernel = await FdtdWorkletKernel.instantiate(
          msg.wasmModule,
          msg.ringBuffer,
          msg.telemetryBuffer,
          rate,
          msg.pcmBuffer,
          msg.boundaryBuffer,
          msg.pressureBuffer,
        );
        const reply: FdtdWorkletOutboundMessage = {
          type: "ready",
          sampleRate: rate,
          lu12Frequencies: this.kernel.readLu12Frequencies(),
        };
        this.port.postMessage(reply);
      } catch (err) {
        const reply: FdtdWorkletOutboundMessage = {
          type: "error",
          message: err instanceof Error ? err.message : String(err),
        };
        this.port.postMessage(reply);
      }
    }

    public override process(
      _inputs: Float32Array[][],
      outputs: Float32Array[][],
      _parameters: Record<string, Float32Array>,
    ): boolean {
      if (this.disposed) return false;
      const outChannels = outputs[0];
      if (!outChannels || outChannels.length === 0) return true;
      const outLeft = outChannels[0];
      const outRight = outChannels[1] ?? outChannels[0];
      if (!outLeft || !outRight) return true;

      if (this.kernel !== null) {
        this.kernel.processBlock(outLeft, outRight);
      } else {
        outLeft.fill(0);
        outRight.fill(0);
      }
      return true;
    }
  }

  workletScope.registerProcessor(FDTD_WORKLET_PROCESSOR_NAME, FdtdWorkletProcessor);
}

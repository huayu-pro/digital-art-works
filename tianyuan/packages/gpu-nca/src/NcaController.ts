import {
  NCA_ALIVE_THRESHOLD_DEFAULT,
  NCA_COMPOSE_UNIFORM_BYTES,
  NCA_DAMAGE_UNIFORM_BYTES,
  NCA_FIRE_RATE_DEFAULT,
  NCA_GRID_HEIGHT,
  NCA_GRID_WIDTH,
  NCA_PARAM_COUNT,
  NCA_STATE_BYTES,
  NCA_UNIFORM_BYTES,
  NcaDamageShape,
  OPTICS_FIELD_HEIGHT,
  OPTICS_FIELD_WIDTH,
  Pcg64,
  TIANYUAN_SEED,
} from "@tianyuan/shared-abi";
import type { OpticsDevice } from "@tianyuan/gpu-optics";
import ncaStepWgsl from "./shaders/nca_step.wgsl?raw";
import ncaStepF16Wgsl from "./shaders/nca_step_f16.wgsl?raw";
import ncaComposeWgsl from "./shaders/nca_optics_compose.wgsl?raw";
import { makeNcaSeedState, parseNcaWeights, type NcaWeights } from "./NcaWeights.ts";

export interface NcaControllerOptions {
  readonly fireRate?: number;
  readonly aliveThreshold?: number;
  readonly stepScale?: number;
  readonly seed?: bigint;
  readonly enableReadback?: boolean;
  readonly forceF32?: boolean;
}

export interface NcaTimingStats {
  readonly medianMs: number;
  readonly p95Ms: number;
  readonly minMs: number;
  readonly samples: number;
}

export interface NcaDamageRecord {
  readonly shape: NcaDamageShape;
  readonly p0x: number;
  readonly p0y: number;
  readonly p1x: number;
  readonly p1y: number;
  readonly radius: number;
  readonly scarAmplitude: number;
  readonly seed: number;
}

export interface NcaDeterministicState {
  readonly pcgStateHex: string;
  readonly pcgIncHex: string;
  readonly stepIndex: number;
  readonly seedX: number;
  readonly seedY: number;
  readonly damageLog: readonly NcaDamageRecord[];
}

const STEP_UNIFORM_STRIDE = 256;
const MAX_BATCHED_STEPS = 256;

async function compileShader(gpu: GPUDevice, code: string, label: string): Promise<GPUShaderModule> {
  const mod = gpu.createShaderModule({ code, label });
  const info = await mod.getCompilationInfo();
  const errs = info.messages.filter((m) => m.type === "error");
  if (errs.length > 0) {
    throw new Error(`${label} WGSL error:\n${errs.map((m) => m.message).join("\n")}`);
  }
  return mod;
}

export class NcaController {
  public readonly width = NCA_GRID_WIDTH;
  public readonly height = NCA_GRID_HEIGHT;

  private readonly gpu: GPUDevice;
  private readonly device: OpticsDevice;
  private readonly enableReadback: boolean;

  private readonly stateBufA: GPUBuffer;
  private readonly stateBufMid: GPUBuffer;
  private readonly stateBufB: GPUBuffer;
  private readonly weightsBuf: GPUBuffer;
  private readonly stepUniformBuf: GPUBuffer;
  private readonly damageUniformBuf: GPUBuffer;
  private readonly composeUniformBuf: GPUBuffer;
  private readonly readbackBuf: GPUBuffer | null;

  private readonly stepUniformStaging = new ArrayBuffer(MAX_BATCHED_STEPS * STEP_UNIFORM_STRIDE);
  private readonly stepUniformView = new DataView(this.stepUniformStaging);
  private readonly damageStaging = new ArrayBuffer(NCA_DAMAGE_UNIFORM_BYTES);
  private readonly damageView = new DataView(this.damageStaging);
  private readonly composeStaging = new ArrayBuffer(NCA_COMPOSE_UNIFORM_BYTES);
  private readonly composeView = new DataView(this.composeStaging);
  private readonly stateOut: Float32Array<ArrayBuffer>;

  private readonly stepPipeline: GPUComputePipeline;
  private readonly alivePipeline: GPUComputePipeline;
  private readonly damagePipeline: GPUComputePipeline;
  private readonly composePipeline: GPUComputePipeline;

  private readonly stepGroupAB: GPUBindGroup;
  private readonly stepGroupBA: GPUBindGroup;
  private readonly damageGroupA: GPUBindGroup;
  private readonly damageGroupB: GPUBindGroup;
  private readonly composeBgl: GPUBindGroupLayout;
  private composeGroupA: GPUBindGroup | null = null;
  private composeGroupB: GPUBindGroup | null = null;
  private boundSpectralBuf: GPUBuffer | null = null;

  private readonly querySet: GPUQuerySet | null;
  private readonly queryResolveBuf: GPUBuffer | null;
  private readonly queryReadbackBuf: GPUBuffer | null;

  private readonly fireRate: number;
  private readonly aliveThreshold: number;
  private readonly stepScale: number;
  private prng: Pcg64;
  private parity = 0; // 0 => active state is stateBufA, 1 => active state is stateBufB
  private stepIndex = 0;
  private readonly damageLog: NcaDamageRecord[] = [];
  private seedX = Math.floor(NCA_GRID_WIDTH / 2);
  private seedY = Math.floor(NCA_GRID_HEIGHT / 2);
  private disposed = false;

  public static async create(
    device: OpticsDevice,
    options: NcaControllerOptions = {},
  ): Promise<NcaController> {
    const gpu = device.gpu;
    if (gpu === null) throw new Error("NcaController requires a WebGPU device");
    const useF16 = device.capabilities.shaderF16 && options.forceF32 !== true;
    const stepShaderCode = useF16 ? ncaStepF16Wgsl : ncaStepWgsl;
    const [stepMod, composeMod] = await Promise.all([
      compileShader(gpu, stepShaderCode, "nca_step.wgsl"),
      compileShader(gpu, ncaComposeWgsl, "nca_optics_compose.wgsl"),
    ]);
    return new NcaController(device, stepMod, composeMod, options);
  }

  private constructor(
    device: OpticsDevice,
    stepMod: GPUShaderModule,
    composeMod: GPUShaderModule,
    options: NcaControllerOptions,
  ) {
    const gpu = device.gpu;
    if (gpu === null) throw new Error("NcaController requires a WebGPU device");
    this.device = device;
    this.gpu = gpu;
    this.enableReadback = options.enableReadback ?? false;
    this.fireRate = options.fireRate ?? NCA_FIRE_RATE_DEFAULT;
    this.aliveThreshold = options.aliveThreshold ?? NCA_ALIVE_THRESHOLD_DEFAULT;
    this.stepScale = options.stepScale ?? 1.0;
    this.prng = new Pcg64(options.seed ?? TIANYUAN_SEED);
    this.stateOut = new Float32Array(
      new ArrayBuffer(this.enableReadback ? NCA_STATE_BYTES : 0),
    );

    this.stateBufA = gpu.createBuffer({
      size: NCA_STATE_BYTES,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    });
    this.stateBufMid = gpu.createBuffer({
      size: NCA_STATE_BYTES,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.stateBufB = gpu.createBuffer({
      size: NCA_STATE_BYTES,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    });
    this.weightsBuf = gpu.createBuffer({
      size: NCA_PARAM_COUNT * 4,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });

    this.stepUniformBuf = gpu.createBuffer({
      size: MAX_BATCHED_STEPS * STEP_UNIFORM_STRIDE,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.damageUniformBuf = gpu.createBuffer({
      size: NCA_DAMAGE_UNIFORM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.composeUniformBuf = gpu.createBuffer({
      size: NCA_COMPOSE_UNIFORM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.readbackBuf = this.enableReadback
      ? gpu.createBuffer({
          size: NCA_STATE_BYTES,
          usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
        })
      : null;

    const stepBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
        {
          binding: 4,
          visibility: GPUShaderStage.COMPUTE,
          buffer: { type: "uniform", hasDynamicOffset: true },
        },
      ],
    });
    const damageBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
      ],
    });
    const stepLayout = gpu.createPipelineLayout({ bindGroupLayouts: [stepBgl, damageBgl] });

    this.stepPipeline = gpu.createComputePipeline({
      layout: stepLayout,
      compute: { module: stepMod, entryPoint: "nca_step_mlp" },
    });
    this.alivePipeline = gpu.createComputePipeline({
      layout: stepLayout,
      compute: { module: stepMod, entryPoint: "nca_alive_mask" },
    });
    this.damagePipeline = gpu.createComputePipeline({
      layout: stepLayout,
      compute: { module: stepMod, entryPoint: "nca_damage" },
    });

    const makeStepGroup = (inBuf: GPUBuffer, outBuf: GPUBuffer) =>
      gpu.createBindGroup({
        layout: stepBgl,
        entries: [
          { binding: 0, resource: { buffer: inBuf } },
          { binding: 1, resource: { buffer: this.stateBufMid } },
          { binding: 2, resource: { buffer: outBuf } },
          { binding: 3, resource: { buffer: this.weightsBuf } },
          { binding: 4, resource: { buffer: this.stepUniformBuf, size: NCA_UNIFORM_BYTES } },
        ],
      });

    this.stepGroupAB = makeStepGroup(this.stateBufA, this.stateBufB);
    this.stepGroupBA = makeStepGroup(this.stateBufB, this.stateBufA);
    this.damageGroupA = gpu.createBindGroup({
      layout: damageBgl,
      entries: [{ binding: 0, resource: { buffer: this.damageUniformBuf } }],
    });
    this.damageGroupB = this.damageGroupA;

    this.composeBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
      ],
    });
    this.composePipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [this.composeBgl] }),
      compute: { module: composeMod, entryPoint: "compose_nca_spectral" },
    });

    this.querySet = device.capabilities.timestampQuery
      ? gpu.createQuerySet({ type: "timestamp", count: 2 })
      : null;
    this.queryResolveBuf =
      this.querySet === null
        ? null
        : gpu.createBuffer({
            size: 16,
            usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
          });
    this.queryReadbackBuf =
      this.querySet === null
        ? null
        : gpu.createBuffer({
            size: 16,
            usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
          });

    device.ledger.reserve(
      "r07-nca-buffers",
      NCA_STATE_BYTES * 3 +
        NCA_PARAM_COUNT * 4 +
        MAX_BATCHED_STEPS * STEP_UNIFORM_STRIDE +
        NCA_DAMAGE_UNIFORM_BYTES +
        NCA_COMPOSE_UNIFORM_BYTES +
        (this.enableReadback ? NCA_STATE_BYTES : 0),
      "buffer",
    );

    this.resetSeed();
  }

  public loadWeights(source: ArrayBuffer | Uint8Array | NcaWeights): NcaWeights {
    const parsed =
      source instanceof ArrayBuffer || source instanceof Uint8Array
        ? parseNcaWeights(source)
        : source;
    this.seedX = parsed.seedX;
    this.seedY = parsed.seedY;
    this.gpu.queue.writeBuffer(this.weightsBuf, 0, parsed.packed);
    return parsed;
  }

  public resetSeed(cx = this.seedX, cy = this.seedY): void {
    const seed = makeNcaSeedState(this.width, this.height, cx, cy);
    this.gpu.queue.writeBuffer(this.stateBufA, 0, seed);
    this.gpu.queue.writeBuffer(this.stateBufB, 0, seed);
    this.parity = 0;
    this.stepIndex = 0;
    this.damageLog.length = 0;
  }

  public uploadState(state: Float32Array): void {
    if (state.length !== this.width * this.height * 16) {
      throw new RangeError(`Expected ${this.width * this.height * 16} floats`);
    }
    const target = this.parity === 0 ? this.stateBufA : this.stateBufB;
    this.gpu.queue.writeBuffer(target, 0, state as Float32Array<ArrayBuffer>);
  }

  private writeStepUniformSlot(
    slot: number,
    stepIdx: number,
    seedLo: number,
    seedHi: number,
  ): void {
    const base = slot * STEP_UNIFORM_STRIDE;
    this.stepUniformView.setUint32(base + 0, this.width, true);
    this.stepUniformView.setUint32(base + 4, this.height, true);
    this.stepUniformView.setUint32(base + 8, stepIdx >>> 0, true);
    this.stepUniformView.setUint32(base + 12, 0, true);
    this.stepUniformView.setUint32(base + 16, seedLo >>> 0, true);
    this.stepUniformView.setUint32(base + 20, seedHi >>> 0, true);
    this.stepUniformView.setUint32(base + 24, 0, true);
    this.stepUniformView.setUint32(base + 28, 0, true);
    this.stepUniformView.setFloat32(base + 32, this.fireRate, true);
    this.stepUniformView.setFloat32(base + 36, this.aliveThreshold, true);
    this.stepUniformView.setFloat32(base + 40, this.stepScale, true);
    this.stepUniformView.setFloat32(base + 44, 0.0, true);
  }

  public encodeSteps(
    encoder: GPUCommandEncoder,
    count: number,
    fixedSeed?: readonly [number, number],
  ): void {
    if (count <= 0) return;
    if (count > MAX_BATCHED_STEPS) {
      throw new RangeError(`encodeSteps supports up to ${MAX_BATCHED_STEPS} steps per batch`);
    }

    for (let i = 0; i < count; i += 1) {
      const sLo = fixedSeed !== undefined ? fixedSeed[0] : this.prng.nextU32();
      const sHi = fixedSeed !== undefined ? fixedSeed[1] : this.prng.nextU32();
      this.writeStepUniformSlot(i, this.stepIndex + i, sLo, sHi);
    }
    this.gpu.queue.writeBuffer(
      this.stepUniformBuf,
      0,
      this.stepUniformStaging,
      0,
      count * STEP_UNIFORM_STRIDE,
    );

    const wgX = Math.ceil(this.width / 8);
    const wgY = Math.ceil(this.height / 8);

    const pass = encoder.beginComputePass();
    for (let i = 0; i < count; i += 1) {
      const group = this.parity === 0 ? this.stepGroupAB : this.stepGroupBA;
      const offset = i * STEP_UNIFORM_STRIDE;
      pass.setPipeline(this.stepPipeline);
      pass.setBindGroup(0, group, [offset]);
      pass.setBindGroup(1, this.damageGroupA);
      pass.dispatchWorkgroups(wgX, wgY);

      pass.setPipeline(this.alivePipeline);
      pass.setBindGroup(0, group, [offset]);
      pass.setBindGroup(1, this.damageGroupA);
      pass.dispatchWorkgroups(wgX, wgY);

      this.parity = 1 - this.parity;
      this.stepIndex += 1;
    }
    pass.end();
  }

  public async step(
    count = 1,
    fixedSeed?: readonly [number, number],
  ): Promise<void> {
    if (this.disposed) throw new Error("NcaController has been disposed");
    let remaining = count;
    while (remaining > 0) {
      const chunk = Math.min(remaining, MAX_BATCHED_STEPS);
      const encoder = this.gpu.createCommandEncoder();
      this.encodeSteps(encoder, chunk, fixedSeed);
      this.gpu.queue.submit([encoder.finish()]);
      remaining -= chunk;
    }
    await this.gpu.queue.onSubmittedWorkDone();
  }

  private applyDamage(
    shape: NcaDamageShape,
    p0x: number,
    p0y: number,
    p1x: number,
    p1y: number,
    radius: number,
    scarAmplitude: number,
    explicitSeed?: number,
    recordLog = true,
  ): void {
    const seed = explicitSeed !== undefined ? explicitSeed >>> 0 : this.prng.nextU32();
    if (recordLog) {
      this.damageLog.push({ shape, p0x, p0y, p1x, p1y, radius, scarAmplitude, seed });
      if (this.damageLog.length > 128) {
        this.damageLog.shift();
      }
    }
    this.damageView.setUint32(0, this.width, true);
    this.damageView.setUint32(4, this.height, true);
    this.damageView.setUint32(8, shape, true);
    this.damageView.setUint32(12, seed >>> 0, true);
    this.damageView.setFloat32(16, p0x, true);
    this.damageView.setFloat32(20, p0y, true);
    this.damageView.setFloat32(24, p1x, true);
    this.damageView.setFloat32(28, p1y, true);
    this.damageView.setFloat32(32, radius, true);
    this.damageView.setFloat32(36, scarAmplitude, true);
    this.gpu.queue.writeBuffer(this.damageUniformBuf, 0, this.damageStaging);

    // nca_damage modifies `state_out` (binding 2), so pick the bind group whose binding 2 is active.
    const activeGroup = this.parity === 0 ? this.stepGroupBA : this.stepGroupAB;
    const encoder = this.gpu.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(this.damagePipeline);
    pass.setBindGroup(0, activeGroup, [0]);
    pass.setBindGroup(1, this.damageGroupB);
    pass.dispatchWorkgroups(Math.ceil(this.width / 8), Math.ceil(this.height / 8));
    pass.end();
    this.gpu.queue.submit([encoder.finish()]);
  }

  /** Circular interactive tissue excision with subtle organic healing scar perturbation. */
  public exciseRegion(cx: number, cy: number, radius: number, scarAmplitude = 0.03): void {
    this.applyDamage(NcaDamageShape.CIRCLE, cx, cy, 0, 0, radius, scarAmplitude);
  }

  /** Line-segment blade excision between p0 and p1. */
  public sliceLine(
    p0: readonly [number, number],
    p1: readonly [number, number],
    thickness = 3.0,
    scarAmplitude = 0.03,
  ): void {
    this.applyDamage(NcaDamageShape.LINE, p0[0], p0[1], p1[0], p1[1], thickness, scarAmplitude);
  }

  /** Axis-aligned rectangular excision [x0..x1, y0..y1]. */
  public exciseRect(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    scarAmplitude = 0.025,
  ): void {
    this.applyDamage(NcaDamageShape.RECT, x0, y0, x1, y1, 0, scarAmplitude);
  }

  public async readState(): Promise<Float32Array<ArrayBuffer>> {
    if (!this.enableReadback || this.readbackBuf === null) {
      throw new Error("NcaController was created without enableReadback");
    }
    const activeBuf = this.parity === 0 ? this.stateBufA : this.stateBufB;
    const encoder = this.gpu.createCommandEncoder();
    encoder.copyBufferToBuffer(activeBuf, 0, this.readbackBuf, 0, NCA_STATE_BYTES);
    this.gpu.queue.submit([encoder.finish()]);
    await this.gpu.queue.onSubmittedWorkDone();

    await this.readbackBuf.mapAsync(GPUMapMode.READ);
    this.stateOut.set(new Float32Array(this.readbackBuf.getMappedRange()));
    this.readbackBuf.unmap();
    return this.stateOut;
  }

  public async measureSingleStepTimings(warmup = 20, samples = 60): Promise<NcaTimingStats> {
    if (this.querySet === null || this.queryResolveBuf === null || this.queryReadbackBuf === null) {
      throw new Error("Hardware timestamp-query is required to measure single-step GPU latency");
    }
    const wgX = Math.ceil(this.width / 8);
    const wgY = Math.ceil(this.height / 8);
    const stepsPerBurst = 16;
    const durations: number[] = [];

    for (let i = 0; i < warmup + samples; i += 1) {
      for (let s = 0; s < stepsPerBurst; s += 1) {
        this.writeStepUniformSlot(s, this.stepIndex + s, this.prng.nextU32(), this.prng.nextU32());
      }
      this.gpu.queue.writeBuffer(
        this.stepUniformBuf,
        0,
        this.stepUniformStaging,
        0,
        stepsPerBurst * STEP_UNIFORM_STRIDE,
      );

      const encoder = this.gpu.createCommandEncoder();
      const pass = encoder.beginComputePass({
        timestampWrites: {
          querySet: this.querySet,
          beginningOfPassWriteIndex: 0,
          endOfPassWriteIndex: 1,
        },
      });
      for (let s = 0; s < stepsPerBurst; s += 1) {
        const group = this.parity === 0 ? this.stepGroupAB : this.stepGroupBA;
        const offset = s * STEP_UNIFORM_STRIDE;
        pass.setPipeline(this.stepPipeline);
        pass.setBindGroup(0, group, [offset]);
        pass.setBindGroup(1, this.damageGroupA);
        pass.dispatchWorkgroups(wgX, wgY);

        pass.setPipeline(this.alivePipeline);
        pass.setBindGroup(0, group, [offset]);
        pass.setBindGroup(1, this.damageGroupA);
        pass.dispatchWorkgroups(wgX, wgY);

        this.parity = 1 - this.parity;
        this.stepIndex += 1;
      }
      pass.end();

      encoder.resolveQuerySet(this.querySet, 0, 2, this.queryResolveBuf, 0);
      encoder.copyBufferToBuffer(this.queryResolveBuf, 0, this.queryReadbackBuf, 0, 16);
      this.gpu.queue.submit([encoder.finish()]);
      await this.gpu.queue.onSubmittedWorkDone();

      await this.queryReadbackBuf.mapAsync(GPUMapMode.READ);
      const ticks = new BigUint64Array(this.queryReadbackBuf.getMappedRange());
      const ms = Number((ticks[1] ?? 0n) - (ticks[0] ?? 0n)) / (1e6 * stepsPerBurst);
      this.queryReadbackBuf.unmap();

      if (i >= warmup) durations.push(ms);
    }

    const sorted = [...durations].sort((a, b) => a - b);
    const at = (q: number): number =>
      sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
    return {
      medianMs: at(0.5),
      p95Ms: at(0.95),
      minMs: sorted[0] ?? 0,
      samples: sorted.length,
    };
  }

  public encodeBeforeTonemap(
    encoder: GPUCommandEncoder,
    radianceSpectralBuf: GPUBuffer,
    blendWeight = 0.85,
    polarity = 0.0,
  ): void {
    if (blendWeight <= 1e-4) return;
    if (this.boundSpectralBuf !== radianceSpectralBuf) {
      this.boundSpectralBuf = radianceSpectralBuf;
      this.composeGroupA = this.gpu.createBindGroup({
        layout: this.composeBgl,
        entries: [
          { binding: 0, resource: { buffer: this.stateBufA } },
          { binding: 1, resource: { buffer: radianceSpectralBuf } },
          { binding: 2, resource: { buffer: this.composeUniformBuf } },
        ],
      });
      this.composeGroupB = this.gpu.createBindGroup({
        layout: this.composeBgl,
        entries: [
          { binding: 0, resource: { buffer: this.stateBufB } },
          { binding: 1, resource: { buffer: radianceSpectralBuf } },
          { binding: 2, resource: { buffer: this.composeUniformBuf } },
        ],
      });
    }

    this.composeView.setUint32(0, this.width, true);
    this.composeView.setUint32(4, this.height, true);
    this.composeView.setUint32(8, OPTICS_FIELD_WIDTH, true);
    this.composeView.setUint32(12, OPTICS_FIELD_HEIGHT, true);
    this.composeView.setFloat32(16, blendWeight, true);
    this.composeView.setFloat32(20, polarity, true);
    this.composeView.setFloat32(24, 0.0, true);
    this.composeView.setUint32(28, 0, true);
    this.gpu.queue.writeBuffer(this.composeUniformBuf, 0, this.composeStaging);

    const group = this.parity === 0 ? this.composeGroupA : this.composeGroupB;
    if (group === null) return;
    const pass = encoder.beginComputePass();
    pass.setPipeline(this.composePipeline);
    pass.setBindGroup(0, group);
    pass.dispatchWorkgroups(OPTICS_FIELD_WIDTH / 8, OPTICS_FIELD_HEIGHT / 8);
    pass.end();
  }

  public getPcgState(): readonly [bigint, bigint] {
    return this.prng.getState();
  }

  public getStepIndex(): number {
    return this.stepIndex;
  }

  public exportDeterministicState(): NcaDeterministicState {
    const [s, inc] = this.prng.getState();
    return {
      pcgStateHex: s.toString(16),
      pcgIncHex: inc.toString(16),
      stepIndex: this.stepIndex,
      seedX: this.seedX,
      seedY: this.seedY,
      damageLog: this.damageLog.map((d) => ({ ...d })),
    };
  }

  public async restoreDeterministicState(state: NcaDeterministicState): Promise<void> {
    if (this.disposed) throw new Error("NcaController has been disposed");
    this.seedX = state.seedX;
    this.seedY = state.seedY;
    this.resetSeed(state.seedX, state.seedY);
    this.prng = new Pcg64(TIANYUAN_SEED);
    await this.step(Math.min(48, Math.max(0, state.stepIndex)));
    for (const d of state.damageLog) {
      this.applyDamage(
        d.shape,
        d.p0x,
        d.p0y,
        d.p1x,
        d.p1y,
        d.radius,
        d.scarAmplitude,
        d.seed,
        true,
      );
    }
    this.prng = Pcg64.restore(BigInt(`0x${state.pcgStateHex}`), BigInt(`0x${state.pcgIncHex}`));
    this.stepIndex = state.stepIndex >>> 0;
  }

  public restorePcgAndStep(pcgState: bigint, pcgInc: bigint, stepIndex: number): void {
    this.prng = Pcg64.restore(pcgState, pcgInc);
    this.stepIndex = stepIndex >>> 0;
  }

  public dispose(): void {
    if (this.disposed) return;
    for (const buf of [
      this.stateBufA,
      this.stateBufMid,
      this.stateBufB,
      this.weightsBuf,
      this.stepUniformBuf,
      this.damageUniformBuf,
      this.composeUniformBuf,
      this.readbackBuf,
      this.queryResolveBuf,
      this.queryReadbackBuf,
    ]) {
      buf?.destroy();
    }
    this.querySet?.destroy();
    this.device.ledger.release("r07-nca-buffers");
    this.disposed = true;
  }
}

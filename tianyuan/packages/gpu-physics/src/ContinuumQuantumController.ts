import {
  ADDRESS_SPACE_WORDS,
  DEFAULT_LAMBDA_EDGE,
  DEFAULT_LAMBDA_RATE,
  FFT_UNIFORM_BYTES,
  MMIO,
  MPM_BOUNDARY_MARGIN,
  MPM_FIXED_SCALE,
  MPM_GRID_ATOMIC_BYTES,
  MPM_GRID_CELLS,
  MPM_GRID_CELL_BYTES,
  MPM_GRID_SIZE,
  MPM_MASS_STATS_SCALE,
  MPM_PARTICLE_BYTES,
  MPM_PARTICLE_COUNT,
  MPM_STATS_BYTES,
  MPM_UNIFORM_BYTES,
  OPTICS_FIELD_HEIGHT,
  OPTICS_FIELD_WIDTH,
  Pcg64,
  SCREEN_COLS,
  SCREEN_ROWS,
  TDSE_COLLAPSE_STATE_BYTES,
  TDSE_FFT_AXIS_SCALE,
  TDSE_GRID_CELLS,
  TDSE_GRID_SIZE,
  TDSE_MASS_DEFAULT,
  TDSE_UNIFORM_BYTES,
  TIANYUAN_SEED,
  decodePolarityWord,
} from "@tianyuan/shared-abi";
import type { OpticsDevice } from "@tianyuan/gpu-optics";
import {
  DEFAULT_MPM_MATERIAL_CONFIG,
  buildDualMaterialParticles,
  buildFftTwiddleTableDf256,
  buildGaussianWavepacket256,
  decodeTdseHbarMmio,
  guardMpmDt,
  guardTdseDt,
  lameParameters,
  type DualMaterialInitOptions,
  type MpmMaterialConfig,
  type WavepacketConfig,
} from "./continuumQuantumMath.ts";
import mlsMpmWgsl from "./shaders/mls_mpm.wgsl?raw";
import fftStockham2dWgsl from "./shaders/fft_stockham_2d.wgsl?raw";
import tdseSplitStepWgsl from "./shaders/tdse_split_step.wgsl?raw";

export type ContinuumQuantumShaderName =
  | "mls_mpm.wgsl"
  | "fft_stockham_2d.wgsl"
  | "tdse_split_step.wgsl";

export function continuumQuantumShaderSource(name: ContinuumQuantumShaderName): string {
  if (name === "mls_mpm.wgsl") return mlsMpmWgsl;
  if (name === "fft_stockham_2d.wgsl") return fftStockham2dWgsl;
  return tdseSplitStepWgsl;
}

async function compileCheckedShader(
  gpu: GPUDevice,
  code: string,
  label: string,
): Promise<GPUShaderModule> {
  const module = gpu.createShaderModule({ code, label });
  const info = await module.getCompilationInfo();
  const problems = info.messages.filter((m) => m.type !== "info");
  if (problems.length > 0) {
    throw new Error(
      `${label} WGSL compilation failed:\n${problems.map((m) => `${m.type}: ${m.message}`).join("\n")}`,
    );
  }
  return module;
}

export interface ContinuumQuantumControllerOptions {
  readonly seed?: bigint;
  readonly mpmMaterial?: Partial<MpmMaterialConfig>;
  readonly mpmDt?: number;
  readonly tdseDt?: number;
  readonly tdseMass?: number;
  readonly wallV0?: number;
  readonly epigraphyV0?: number;
  readonly enablePsiReadback?: boolean;
}

export interface MpmStepOptions {
  readonly dt?: number;
  readonly gravityX?: number;
  readonly gravityY?: number;
  readonly impulseX?: number;
  readonly impulseY?: number;
  readonly impulseVx?: number;
  readonly impulseVy?: number;
  /** Brush impulse radius; a negative value turns it into an inward gather. */
  readonly impulseRadius?: number;
  readonly enableVmWalls?: boolean;
  readonly scaleWeight?: number;
  readonly polarity?: number;
  /** Optional adaptive quality knob: fraction [0.25..1.0] of 131,072 particles to simulate. */
  readonly activeParticleRatio?: number;
}

export interface TdseStepOptions {
  readonly dt?: number;
  readonly hbarEff?: number;
  readonly mass?: number;
  readonly wallV0?: number;
  readonly epigraphyV0?: number;
  readonly visualGain?: number;
  readonly scaleWeight?: number;
  readonly polarity?: number;
}

export interface MpmTelemetry {
  readonly nanCount: number;
  readonly oobCount: number;
  readonly maxSpeed: number;
  readonly activeCount: number;
  readonly fracturedCount: number;
  readonly particleTotalMass: number;
  readonly gridTotalMass: number;
  readonly initialTotalMass: number;
  readonly particleMassRelError: number;
  readonly gridMassRelError: number;
  readonly maxInkShearRate: number;
}

export interface TdseTelemetry {
  readonly x0: number;
  readonly y0: number;
  readonly regionProb: number;
  readonly totalNorm: number;
  readonly invSqrtNorm: number;
  readonly nanCount: number;
  readonly collapseSeq: number;
}

export interface CombinedFrameTimings {
  readonly mpmMs: number;
  readonly tdseMs: number;
  readonly combinedMs: number;
}

export interface CircuitBreakerStatus {
  readonly mpmTrips: number;
  readonly tdseTrips: number;
  readonly mpmTriggered: boolean;
  readonly tdseTriggered: boolean;
  readonly mpmStats: MpmTelemetry;
  readonly tdseStats: TdseTelemetry;
}

export interface VmSyncInput {
  readonly ram: Uint16Array;
  readonly measureEvents?: bigint | number;
  readonly lastMeasureAddress?: number;
  readonly updateWalls?: boolean;
}

export interface ContinuumQuantumState {
  readonly pcgStateHex: string;
  readonly pcgIncHex: string;
  readonly mpmStepIndex: number;
  readonly tdseStepIndex: number;
  readonly collapseSeq: number;
  readonly lastSeenVmMeasureEvents: string;
  readonly collapseLog: readonly {
    readonly targetX: number;
    readonly targetY: number;
    readonly regionRadius: number;
    readonly collapseSigma: number;
  }[];
}

const FFT_UNIFORM_STRIDE = 256;

/**
 * Unified WebGPU orchestrator for Round 06:
 * - Micro scale (10^-3): 131,072-particle dual-material MLS-MPM (`mls_mpm.wgsl`)
 * - Planck scale (10^-6): 256x256 2D Stockham FFT Split-Step TDSE (`fft_stockham_2d.wgsl` + `tdse_split_step.wgsl`)
 * - Deterministic PCG64 Born-Rule collapse coupled to `TIANYUAN-16` `MEASURE` opcode & pointer clicks
 * - Built-in CFL / Nyquist-phase stability guards and NaN/divergence circuit-breaker auto-reset
 * - Direct 8-band spectral & orientation-steered RD-ASCII hooks into `OpticsPipeline`
 */
export class ContinuumQuantumController {
  private readonly device: OpticsDevice;
  private readonly gpu: GPUDevice;
  private rng: Pcg64;
  private readonly enablePsiReadback: boolean;

  private readonly mpmConfig: MpmMaterialConfig;
  private readonly defaultMpmDt: number;
  private readonly defaultTdseDt: number;
  private readonly defaultTdseMass: number;
  private readonly defaultWallV0: number;
  private readonly defaultEpigraphyV0: number;

  // Shared VM RAM mirror buffer
  private readonly vmRamBuf: GPUBuffer;

  // MLS-MPM GPU resources
  private readonly mpmParticlesBuf: GPUBuffer;
  private readonly mpmResetParticlesBuf: GPUBuffer;
  private readonly mpmGridHotBuf: GPUBuffer;
  private readonly mpmGridAuxBuf: GPUBuffer;
  private readonly mpmGridResolvedBuf: GPUBuffer;
  private readonly mpmTileMetaBuf: GPUBuffer;
  private readonly mpmSortedPidBuf: GPUBuffer;
  private readonly mpmStatsBuf: GPUBuffer;
  private readonly mpmStatsReadbackBuf: GPUBuffer;
  private readonly mpmUniformBuf: GPUBuffer;
  private readonly mpmFieldTex: GPUTexture;
  private readonly mpmFieldView: GPUTextureView;
  private readonly mpmMaterialTex: GPUTexture;
  private readonly mpmMaterialView: GPUTextureView;

  // TDSE + 2D Stockham FFT GPU resources
  private readonly tdsePsiBufA: GPUBuffer;
  private readonly tdsePsiBufB: GPUBuffer;
  private readonly tdseResetPsiBuf: GPUBuffer;
  private readonly tdsePotentialBuf: GPUBuffer;
  private readonly fftTwiddleBuf: GPUBuffer;
  private readonly tdseRowScratchBuf: GPUBuffer;
  private readonly tdseCollapseStateBuf: GPUBuffer;
  private readonly tdseCollapseReadbackBuf: GPUBuffer;
  private readonly tdsePsiReadbackBuf: GPUBuffer | null;
  private readonly tdseUniformBuf: GPUBuffer;
  private readonly fftUniformBuf: GPUBuffer;
  private readonly tdseFieldTex: GPUTexture;
  private readonly tdseFieldView: GPUTextureView;

  // MLS-MPM Compute Pipelines & BindGroups
  private readonly mpmClearPipeline: GPUComputePipeline;
  private readonly mpmBinCountPipeline: GPUComputePipeline;
  private readonly mpmBinPrefixPipeline: GPUComputePipeline;
  private readonly mpmBinScatterPipeline: GPUComputePipeline;
  private readonly mpmP2gPipeline: GPUComputePipeline;
  private readonly mpmGridUpdatePipeline: GPUComputePipeline;
  private readonly mpmExportFieldPipeline: GPUComputePipeline;
  private readonly mpmG2pPipeline: GPUComputePipeline;
  private readonly mpmInjectScenePipeline: GPUComputePipeline;
  private readonly mpmInjectSceneBgl: GPUBindGroupLayout;
  private readonly mpmCompositeOpticsPipeline: GPUComputePipeline;
  private readonly mpmCompositeOpticsBgl: GPUBindGroupLayout;
  private readonly mpmSteerRdPipeline: GPUComputePipeline;
  private readonly mpmSteerRdBgl: GPUBindGroupLayout;

  private readonly mpmClearGroup: GPUBindGroup;
  private readonly mpmBinCountGroup: GPUBindGroup;
  private readonly mpmBinPrefixGroup: GPUBindGroup;
  private readonly mpmBinScatterGroup: GPUBindGroup;
  private readonly mpmP2gGroup: GPUBindGroup;
  private readonly mpmGridUpdateGroup: GPUBindGroup;
  private readonly mpmExportFieldGroup: GPUBindGroup;
  private readonly mpmG2pGroup: GPUBindGroup;

  // FFT & TDSE Compute Pipelines & BindGroups
  private readonly fftHorizPipeline: GPUComputePipeline;
  private readonly fftVertPipeline: GPUComputePipeline;
  private readonly fftHorizABGroup: GPUBindGroup;
  private readonly fftVertBAGroup: GPUBindGroup;

  private readonly tdsePotFromVmPipeline: GPUComputePipeline;
  private readonly tdseHalfPotPipeline: GPUComputePipeline;
  private readonly tdseKineticPipeline: GPUComputePipeline;
  private readonly tdseRowCdfPipeline: GPUComputePipeline;
  private readonly tdseBornSamplePipeline: GPUComputePipeline;
  private readonly tdseProjectGaussPipeline: GPUComputePipeline;
  private readonly tdseReduceNorm1Pipeline: GPUComputePipeline;
  private readonly tdseReduceNorm2Pipeline: GPUComputePipeline;
  private readonly tdseRenormPipeline: GPUComputePipeline;
  private readonly tdseExportFieldPipeline: GPUComputePipeline;
  private readonly tdseCompositeOpticsPipeline: GPUComputePipeline;
  private readonly tdseCompositeOpticsBgl: GPUBindGroupLayout;
  private readonly tdseSteerRdPipeline: GPUComputePipeline;
  private readonly tdseSteerRdBgl: GPUBindGroupLayout;

  private readonly tdsePotFromVmGroup: GPUBindGroup;
  private readonly tdseHalfPotGroup: GPUBindGroup;
  private readonly tdseKineticGroup: GPUBindGroup;
  private readonly tdseRowCdfGroup: GPUBindGroup;
  private readonly tdseBornSampleGroup: GPUBindGroup;
  private readonly tdseProjectGaussGroup: GPUBindGroup;
  private readonly tdseReduceNorm1Group: GPUBindGroup;
  private readonly tdseReduceNorm2Group: GPUBindGroup;
  private readonly tdseRenormGroup: GPUBindGroup;
  private readonly tdseExportFieldGroup: GPUBindGroup;

  // Cached external OpticsPipeline bind groups (avoid per-frame GPUBindGroup churn)
  private cachedSceneBuf: GPUBuffer | null = null;
  private cachedMpmInjectGroup: GPUBindGroup | null = null;
  private cachedRadianceBuf: GPUBuffer | null = null;
  private cachedMpmCompositeGroup: GPUBindGroup | null = null;
  private cachedTdseCompositeGroup: GPUBindGroup | null = null;
  private cachedQuantizedBuf: GPUBuffer | null = null;
  private cachedMpmSteerGroup: GPUBindGroup | null = null;
  private cachedTdseSteerGroup: GPUBindGroup | null = null;

  // Hardware timestamp profiling
  private readonly querySet: GPUQuerySet | null;
  private readonly queryResolveBuf: GPUBuffer | null;
  private readonly queryReadbackBuf: GPUBuffer | null;

  // Pre-allocated zero-alloc uniform staging buffers
  private readonly mpmUniformStaging = new ArrayBuffer(MPM_UNIFORM_BYTES);
  private readonly mpmUniformView = new DataView(this.mpmUniformStaging);
  private readonly tdseUniformStaging = new ArrayBuffer(TDSE_UNIFORM_BYTES);
  private readonly tdseUniformView = new DataView(this.tdseUniformStaging);
  private readonly psiProfileOut = new Float32Array(TDSE_GRID_SIZE);

  // Runtime state & guards
  private mpmStepIndex = 0;
  private activeMpmParticleCount = MPM_PARTICLE_COUNT;
  private tdseStepIndex = 0;
  private collapseSeq = 0;
  private readonly collapseLog: {
    readonly targetX: number;
    readonly targetY: number;
    readonly regionRadius: number;
    readonly collapseSigma: number;
  }[] = [];
  private initialMpmMass = 0;
  private lastMpmMaxSpeed = 24.0;
  private currentHbarEff = 0.25;
  private currentPolarity = 0.0;
  private lastSeenVmMeasureEvents = 0n;
  private pendingVmMeasureAddr: number | null = null;
  private mpmCircuitTrips = 0;
  private tdseCircuitTrips = 0;
  private disposed = false;

  public static async create(
    device: OpticsDevice,
    options: ContinuumQuantumControllerOptions = {},
  ): Promise<ContinuumQuantumController> {
    const gpu = device.gpu;
    if (gpu === null) {
      throw new Error("ContinuumQuantumController requires a WebGPU device");
    }
    const [mpmMod, fftMod, tdseMod] = await Promise.all([
      compileCheckedShader(gpu, mlsMpmWgsl, "mls_mpm.wgsl"),
      compileCheckedShader(gpu, fftStockham2dWgsl, "fft_stockham_2d.wgsl"),
      compileCheckedShader(gpu, tdseSplitStepWgsl, "tdse_split_step.wgsl"),
    ]);
    return new ContinuumQuantumController(device, options, mpmMod, fftMod, tdseMod);
  }

  private constructor(
    device: OpticsDevice,
    options: ContinuumQuantumControllerOptions,
    mpmMod: GPUShaderModule,
    fftMod: GPUShaderModule,
    tdseMod: GPUShaderModule,
  ) {
    const gpu = device.gpu;
    if (gpu === null) {
      throw new Error("ContinuumQuantumController requires a WebGPU device");
    }
    this.device = device;
    this.gpu = gpu;
    this.rng = new Pcg64(options.seed ?? TIANYUAN_SEED);
    this.enablePsiReadback = options.enablePsiReadback ?? false;
    this.mpmConfig = { ...DEFAULT_MPM_MATERIAL_CONFIG, ...options.mpmMaterial };
    this.defaultMpmDt = options.mpmDt ?? 0.01;
    this.defaultTdseDt = options.tdseDt ?? 0.075;
    this.defaultTdseMass = options.tdseMass ?? TDSE_MASS_DEFAULT;
    this.defaultWallV0 = options.wallV0 ?? 4.0;
    this.defaultEpigraphyV0 = options.epigraphyV0 ?? 1.2;

    const particleBytes = MPM_PARTICLE_COUNT * MPM_PARTICLE_BYTES;
    const gridHotBytes = MPM_GRID_CELLS * 12; // 3 atomic<i32> per cell = 192 KiB hot P2G grid
    const gridAuxBytes = MPM_GRID_CELLS * MPM_GRID_ATOMIC_BYTES; // 32 B cold aux grid
    const gridResolvedBytes = MPM_GRID_CELLS * MPM_GRID_CELL_BYTES;
    const tileMetaBytes = 64 * 4 * 3; // 768 B (counts + offsets + cursors)
    const sortedPidBytes = MPM_PARTICLE_COUNT * 4; // 512 KiB
    const psiBytes = TDSE_GRID_CELLS * 8;
    const potBytes = TDSE_GRID_CELLS * 4;

    // Shared VM RAM mirror
    this.vmRamBuf = gpu.createBuffer({
      size: ADDRESS_SPACE_WORDS * 2,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });

    // MLS-MPM buffers & textures
    this.mpmParticlesBuf = gpu.createBuffer({
      size: particleBytes,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    });
    this.mpmResetParticlesBuf = gpu.createBuffer({
      size: particleBytes,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    });
    this.mpmGridHotBuf = gpu.createBuffer({
      size: gridHotBytes,
      usage: GPUBufferUsage.STORAGE,
    });
    this.mpmGridAuxBuf = gpu.createBuffer({
      size: gridAuxBytes,
      usage: GPUBufferUsage.STORAGE,
    });
    this.mpmGridResolvedBuf = gpu.createBuffer({
      size: gridResolvedBytes,
      usage: GPUBufferUsage.STORAGE,
    });
    this.mpmTileMetaBuf = gpu.createBuffer({
      size: tileMetaBytes,
      usage: GPUBufferUsage.STORAGE,
    });
    this.mpmSortedPidBuf = gpu.createBuffer({
      size: sortedPidBytes,
      usage: GPUBufferUsage.STORAGE,
    });
    this.mpmStatsBuf = gpu.createBuffer({
      size: MPM_STATS_BYTES,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    });
    this.mpmStatsReadbackBuf = gpu.createBuffer({
      size: MPM_STATS_BYTES,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
    this.mpmUniformBuf = gpu.createBuffer({
      size: MPM_UNIFORM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });

    this.mpmFieldTex = gpu.createTexture({
      size: [MPM_GRID_SIZE, MPM_GRID_SIZE],
      format: "rgba16float",
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC,
    });
    this.mpmFieldView = this.mpmFieldTex.createView();

    this.mpmMaterialTex = gpu.createTexture({
      size: [MPM_GRID_SIZE, MPM_GRID_SIZE],
      format: "rgba16float",
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC,
    });
    this.mpmMaterialView = this.mpmMaterialTex.createView();

    // TDSE + FFT buffers & textures
    this.tdsePsiBufA = gpu.createBuffer({
      size: psiBytes,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    });
    this.tdsePsiBufB = gpu.createBuffer({
      size: psiBytes,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    });
    this.tdseResetPsiBuf = gpu.createBuffer({
      size: psiBytes,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    });
    this.tdsePotentialBuf = gpu.createBuffer({
      size: potBytes,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });

    const twiddle = buildFftTwiddleTableDf256();
    this.fftTwiddleBuf = gpu.createBuffer({
      size: twiddle.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    gpu.queue.writeBuffer(this.fftTwiddleBuf, 0, twiddle);

    // 512 f32: [0..255] = row norm/prob sums, [256..511] = per-row NaN counts
    this.tdseRowScratchBuf = gpu.createBuffer({
      size: TDSE_GRID_SIZE * 2 * 4,
      usage: GPUBufferUsage.STORAGE,
    });
    this.tdseCollapseStateBuf = gpu.createBuffer({
      size: TDSE_COLLAPSE_STATE_BYTES,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    });
    this.tdseCollapseReadbackBuf = gpu.createBuffer({
      size: TDSE_COLLAPSE_STATE_BYTES,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
    this.tdsePsiReadbackBuf = this.enablePsiReadback
      ? gpu.createBuffer({
          size: psiBytes,
          usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
        })
      : null;

    this.tdseUniformBuf = gpu.createBuffer({
      size: TDSE_UNIFORM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });

    // Two dynamic-offset slots for FftUniform: offset 0 = forward (-1.0), offset 256 = inverse (+1.0)
    this.fftUniformBuf = gpu.createBuffer({
      size: FFT_UNIFORM_STRIDE * 2,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const fftInit = new ArrayBuffer(FFT_UNIFORM_STRIDE * 2);
    const fftView = new DataView(fftInit);
    // Slot 0: Forward FFT
    fftView.setUint32(0, TDSE_GRID_SIZE, true);
    fftView.setUint32(4, 0, true);
    fftView.setFloat32(8, -1.0, true);
    fftView.setFloat32(12, TDSE_FFT_AXIS_SCALE, true);
    // Slot 1: Inverse FFT
    fftView.setUint32(FFT_UNIFORM_STRIDE + 0, TDSE_GRID_SIZE, true);
    fftView.setUint32(FFT_UNIFORM_STRIDE + 4, 1, true);
    fftView.setFloat32(FFT_UNIFORM_STRIDE + 8, 1.0, true);
    fftView.setFloat32(FFT_UNIFORM_STRIDE + 12, TDSE_FFT_AXIS_SCALE, true);
    gpu.queue.writeBuffer(this.fftUniformBuf, 0, fftInit);

    this.tdseFieldTex = gpu.createTexture({
      size: [TDSE_GRID_SIZE, TDSE_GRID_SIZE],
      format: "rgba16float",
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC,
    });
    this.tdseFieldView = this.tdseFieldTex.createView();

    // =========================================================================
    // Explicit non-aliasing BindGroupLayouts & Compute Pipelines: MLS-MPM
    // =========================================================================
    const mpmClearBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 15, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 18, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
      ],
    });
    this.mpmClearPipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [mpmClearBgl] }),
      compute: { module: mpmMod, entryPoint: "mpm_clear_grid" },
    });
    this.mpmClearGroup = gpu.createBindGroup({
      layout: mpmClearBgl,
      entries: [
        { binding: 2, resource: { buffer: this.mpmGridHotBuf } },
        { binding: 4, resource: { buffer: this.mpmStatsBuf } },
        { binding: 15, resource: { buffer: this.mpmGridAuxBuf } },
        { binding: 18, resource: { buffer: this.mpmTileMetaBuf } },
      ],
    });

    const mpmBinCountBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
        { binding: 16, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 18, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
      ],
    });
    this.mpmBinCountPipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [mpmBinCountBgl] }),
      compute: { module: mpmMod, entryPoint: "mpm_bin_count" },
    });
    this.mpmBinCountGroup = gpu.createBindGroup({
      layout: mpmBinCountBgl,
      entries: [
        { binding: 0, resource: { buffer: this.mpmUniformBuf } },
        { binding: 16, resource: { buffer: this.mpmParticlesBuf } },
        { binding: 18, resource: { buffer: this.mpmTileMetaBuf } },
      ],
    });

    const mpmBinPrefixBgl = gpu.createBindGroupLayout({
      entries: [{ binding: 18, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } }],
    });
    this.mpmBinPrefixPipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [mpmBinPrefixBgl] }),
      compute: { module: mpmMod, entryPoint: "mpm_bin_prefix" },
    });
    this.mpmBinPrefixGroup = gpu.createBindGroup({
      layout: mpmBinPrefixBgl,
      entries: [{ binding: 18, resource: { buffer: this.mpmTileMetaBuf } }],
    });

    const mpmBinScatterBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
        { binding: 16, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 18, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 19, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
      ],
    });
    this.mpmBinScatterPipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [mpmBinScatterBgl] }),
      compute: { module: mpmMod, entryPoint: "mpm_bin_scatter" },
    });
    this.mpmBinScatterGroup = gpu.createBindGroup({
      layout: mpmBinScatterBgl,
      entries: [
        { binding: 0, resource: { buffer: this.mpmUniformBuf } },
        { binding: 16, resource: { buffer: this.mpmParticlesBuf } },
        { binding: 18, resource: { buffer: this.mpmTileMetaBuf } },
        { binding: 19, resource: { buffer: this.mpmSortedPidBuf } },
      ],
    });

    const mpmP2gBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 15, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 16, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 18, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 20, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
      ],
    });
    this.mpmP2gPipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [mpmP2gBgl] }),
      compute: { module: mpmMod, entryPoint: "mpm_p2g" },
    });
    this.mpmP2gGroup = gpu.createBindGroup({
      layout: mpmP2gBgl,
      entries: [
        { binding: 0, resource: { buffer: this.mpmUniformBuf } },
        { binding: 2, resource: { buffer: this.mpmGridHotBuf } },
        { binding: 15, resource: { buffer: this.mpmGridAuxBuf } },
        { binding: 16, resource: { buffer: this.mpmParticlesBuf } },
        { binding: 18, resource: { buffer: this.mpmTileMetaBuf } },
        { binding: 20, resource: { buffer: this.mpmSortedPidBuf } },
      ],
    });

    const mpmGridUpdateBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 15, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
      ],
    });
    this.mpmGridUpdatePipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [mpmGridUpdateBgl] }),
      compute: { module: mpmMod, entryPoint: "mpm_grid_update" },
    });
    this.mpmGridUpdateGroup = gpu.createBindGroup({
      layout: mpmGridUpdateBgl,
      entries: [
        { binding: 0, resource: { buffer: this.mpmUniformBuf } },
        { binding: 2, resource: { buffer: this.mpmGridHotBuf } },
        { binding: 3, resource: { buffer: this.mpmGridResolvedBuf } },
        { binding: 4, resource: { buffer: this.mpmStatsBuf } },
        { binding: 5, resource: { buffer: this.vmRamBuf } },
        { binding: 15, resource: { buffer: this.mpmGridAuxBuf } },
      ],
    });

    const mpmExportFieldBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        {
          binding: 6,
          visibility: GPUShaderStage.COMPUTE,
          storageTexture: { access: "write-only", format: "rgba16float" },
        },
        {
          binding: 7,
          visibility: GPUShaderStage.COMPUTE,
          storageTexture: { access: "write-only", format: "rgba16float" },
        },
      ],
    });
    this.mpmExportFieldPipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [mpmExportFieldBgl] }),
      compute: { module: mpmMod, entryPoint: "mpm_export_field" },
    });
    this.mpmExportFieldGroup = gpu.createBindGroup({
      layout: mpmExportFieldBgl,
      entries: [
        { binding: 3, resource: { buffer: this.mpmGridResolvedBuf } },
        { binding: 6, resource: this.mpmFieldView },
        { binding: 7, resource: this.mpmMaterialView },
      ],
    });

    const mpmG2pBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 17, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 18, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 20, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
      ],
    });
    this.mpmG2pPipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [mpmG2pBgl] }),
      compute: { module: mpmMod, entryPoint: "mpm_g2p" },
    });
    this.mpmG2pGroup = gpu.createBindGroup({
      layout: mpmG2pBgl,
      entries: [
        { binding: 0, resource: { buffer: this.mpmUniformBuf } },
        { binding: 1, resource: { buffer: this.mpmParticlesBuf } },
        { binding: 4, resource: { buffer: this.mpmStatsBuf } },
        { binding: 17, resource: { buffer: this.mpmGridResolvedBuf } },
        { binding: 18, resource: { buffer: this.mpmTileMetaBuf } },
        { binding: 20, resource: { buffer: this.mpmSortedPidBuf } },
      ],
    });

    this.mpmInjectSceneBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
        { binding: 8, visibility: GPUShaderStage.COMPUTE, texture: { sampleType: "unfilterable-float" } },
        { binding: 9, visibility: GPUShaderStage.COMPUTE, texture: { sampleType: "unfilterable-float" } },
        { binding: 11, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
      ],
    });
    this.mpmInjectScenePipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [this.mpmInjectSceneBgl] }),
      compute: { module: mpmMod, entryPoint: "inject_mpm_scene_optics" },
    });

    this.mpmCompositeOpticsBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
        { binding: 8, visibility: GPUShaderStage.COMPUTE, texture: { sampleType: "unfilterable-float" } },
        { binding: 9, visibility: GPUShaderStage.COMPUTE, texture: { sampleType: "unfilterable-float" } },
        { binding: 10, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
      ],
    });
    this.mpmCompositeOpticsPipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [this.mpmCompositeOpticsBgl] }),
      compute: { module: mpmMod, entryPoint: "composite_mpm_into_optics" },
    });

    this.mpmSteerRdBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
        { binding: 8, visibility: GPUShaderStage.COMPUTE, texture: { sampleType: "unfilterable-float" } },
        { binding: 9, visibility: GPUShaderStage.COMPUTE, texture: { sampleType: "unfilterable-float" } },
        { binding: 12, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 13, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 14, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
      ],
    });
    this.mpmSteerRdPipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [this.mpmSteerRdBgl] }),
      compute: { module: mpmMod, entryPoint: "steer_mpm_rd_ascii" },
    });

    // =========================================================================
    // Explicit non-aliasing BindGroupLayouts & Compute Pipelines: FFT + TDSE
    // =========================================================================
    const fftBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform", hasDynamicOffset: true } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
      ],
    });
    const fftLayout = gpu.createPipelineLayout({ bindGroupLayouts: [fftBgl] });
    this.fftHorizPipeline = gpu.createComputePipeline({
      layout: fftLayout,
      compute: { module: fftMod, entryPoint: "fft_stockham_horizontal" },
    });
    this.fftVertPipeline = gpu.createComputePipeline({
      layout: fftLayout,
      compute: { module: fftMod, entryPoint: "fft_stockham_vertical" },
    });
    this.fftHorizABGroup = gpu.createBindGroup({
      layout: fftBgl,
      entries: [
        { binding: 0, resource: { buffer: this.fftUniformBuf, size: FFT_UNIFORM_BYTES } },
        { binding: 1, resource: { buffer: this.fftTwiddleBuf } },
        { binding: 2, resource: { buffer: this.tdsePsiBufA } },
        { binding: 3, resource: { buffer: this.tdsePsiBufB } },
      ],
    });
    this.fftVertBAGroup = gpu.createBindGroup({
      layout: fftBgl,
      entries: [
        { binding: 0, resource: { buffer: this.fftUniformBuf, size: FFT_UNIFORM_BYTES } },
        { binding: 1, resource: { buffer: this.fftTwiddleBuf } },
        { binding: 2, resource: { buffer: this.tdsePsiBufB } },
        { binding: 3, resource: { buffer: this.tdsePsiBufA } },
      ],
    });

    const tdsePotFromVmBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
      ],
    });
    this.tdsePotFromVmPipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [tdsePotFromVmBgl] }),
      compute: { module: tdseMod, entryPoint: "tdse_potential_from_vm" },
    });
    this.tdsePotFromVmGroup = gpu.createBindGroup({
      layout: tdsePotFromVmBgl,
      entries: [
        { binding: 0, resource: { buffer: this.tdseUniformBuf } },
        { binding: 2, resource: { buffer: this.tdsePotentialBuf } },
        { binding: 3, resource: { buffer: this.vmRamBuf } },
      ],
    });

    const tdseHalfPotBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
      ],
    });
    this.tdseHalfPotPipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [tdseHalfPotBgl] }),
      compute: { module: tdseMod, entryPoint: "tdse_half_potential" },
    });
    this.tdseHalfPotGroup = gpu.createBindGroup({
      layout: tdseHalfPotBgl,
      entries: [
        { binding: 0, resource: { buffer: this.tdseUniformBuf } },
        { binding: 1, resource: { buffer: this.tdsePsiBufA } },
        { binding: 2, resource: { buffer: this.tdsePotentialBuf } },
      ],
    });

    const tdseKineticBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
      ],
    });
    this.tdseKineticPipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [tdseKineticBgl] }),
      compute: { module: tdseMod, entryPoint: "tdse_kinetic_momentum" },
    });
    this.tdseKineticGroup = gpu.createBindGroup({
      layout: tdseKineticBgl,
      entries: [
        { binding: 0, resource: { buffer: this.tdseUniformBuf } },
        { binding: 1, resource: { buffer: this.tdsePsiBufA } },
      ],
    });

    const tdseRowCdfBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
      ],
    });
    this.tdseRowCdfPipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [tdseRowCdfBgl] }),
      compute: { module: tdseMod, entryPoint: "tdse_region_row_cdf" },
    });
    this.tdseRowCdfGroup = gpu.createBindGroup({
      layout: tdseRowCdfBgl,
      entries: [
        { binding: 0, resource: { buffer: this.tdseUniformBuf } },
        { binding: 1, resource: { buffer: this.tdsePsiBufA } },
        { binding: 4, resource: { buffer: this.tdseRowScratchBuf } },
      ],
    });

    const tdseBornSampleBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
      ],
    });
    this.tdseBornSamplePipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [tdseBornSampleBgl] }),
      compute: { module: tdseMod, entryPoint: "tdse_born_sample_xy" },
    });
    this.tdseBornSampleGroup = gpu.createBindGroup({
      layout: tdseBornSampleBgl,
      entries: [
        { binding: 0, resource: { buffer: this.tdseUniformBuf } },
        { binding: 1, resource: { buffer: this.tdsePsiBufA } },
        { binding: 4, resource: { buffer: this.tdseRowScratchBuf } },
        { binding: 5, resource: { buffer: this.tdseCollapseStateBuf } },
      ],
    });

    const tdseProjectBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
      ],
    });
    this.tdseProjectGaussPipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [tdseProjectBgl] }),
      compute: { module: tdseMod, entryPoint: "tdse_project_gaussian" },
    });
    this.tdseProjectGaussGroup = gpu.createBindGroup({
      layout: tdseProjectBgl,
      entries: [
        { binding: 0, resource: { buffer: this.tdseUniformBuf } },
        { binding: 1, resource: { buffer: this.tdsePsiBufA } },
        { binding: 5, resource: { buffer: this.tdseCollapseStateBuf } },
      ],
    });

    const tdseReduce1Bgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
      ],
    });
    this.tdseReduceNorm1Pipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [tdseReduce1Bgl] }),
      compute: { module: tdseMod, entryPoint: "tdse_reduce_norm_stage1" },
    });
    this.tdseReduceNorm1Group = gpu.createBindGroup({
      layout: tdseReduce1Bgl,
      entries: [
        { binding: 1, resource: { buffer: this.tdsePsiBufA } },
        { binding: 4, resource: { buffer: this.tdseRowScratchBuf } },
      ],
    });

    const tdseReduce2Bgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
      ],
    });
    this.tdseReduceNorm2Pipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [tdseReduce2Bgl] }),
      compute: { module: tdseMod, entryPoint: "tdse_reduce_norm_stage2" },
    });
    this.tdseReduceNorm2Group = gpu.createBindGroup({
      layout: tdseReduce2Bgl,
      entries: [
        { binding: 0, resource: { buffer: this.tdseUniformBuf } },
        { binding: 4, resource: { buffer: this.tdseRowScratchBuf } },
        { binding: 5, resource: { buffer: this.tdseCollapseStateBuf } },
      ],
    });

    const tdseRenormBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
      ],
    });
    this.tdseRenormPipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [tdseRenormBgl] }),
      compute: { module: tdseMod, entryPoint: "tdse_renormalize" },
    });
    this.tdseRenormGroup = gpu.createBindGroup({
      layout: tdseRenormBgl,
      entries: [
        { binding: 1, resource: { buffer: this.tdsePsiBufA } },
        { binding: 5, resource: { buffer: this.tdseCollapseStateBuf } },
      ],
    });

    const tdseExportBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        {
          binding: 6,
          visibility: GPUShaderStage.COMPUTE,
          storageTexture: { access: "write-only", format: "rgba16float" },
        },
      ],
    });
    this.tdseExportFieldPipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [tdseExportBgl] }),
      compute: { module: tdseMod, entryPoint: "tdse_export_field" },
    });
    this.tdseExportFieldGroup = gpu.createBindGroup({
      layout: tdseExportBgl,
      entries: [
        { binding: 1, resource: { buffer: this.tdsePsiBufA } },
        { binding: 2, resource: { buffer: this.tdsePotentialBuf } },
        { binding: 6, resource: this.tdseFieldView },
      ],
    });

    this.tdseCompositeOpticsBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
        { binding: 7, visibility: GPUShaderStage.COMPUTE, texture: { sampleType: "unfilterable-float" } },
        { binding: 8, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
      ],
    });
    this.tdseCompositeOpticsPipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [this.tdseCompositeOpticsBgl] }),
      compute: { module: tdseMod, entryPoint: "composite_tdse_into_optics" },
    });

    this.tdseSteerRdBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
        { binding: 7, visibility: GPUShaderStage.COMPUTE, texture: { sampleType: "unfilterable-float" } },
        { binding: 9, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 10, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 11, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
      ],
    });
    this.tdseSteerRdPipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [this.tdseSteerRdBgl] }),
      compute: { module: tdseMod, entryPoint: "steer_tdse_rd_ascii" },
    });

    // Hardware timestamp queries (12 timestamps: combined [0..3], or detailed per-pass [0..11])
    this.querySet = device.capabilities.timestampQuery
      ? gpu.createQuerySet({ type: "timestamp", count: 12 })
      : null;
    this.queryResolveBuf =
      this.querySet === null
        ? null
        : gpu.createBuffer({
            size: 12 * 8,
            usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
          });
    this.queryReadbackBuf =
      this.querySet === null
        ? null
        : gpu.createBuffer({
            size: 12 * 8,
            usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
          });

    // Strict VRAM ledger accounting (total ~20.2 MiB << 320 MiB budget)
    device.ledger.reserve(
      "r06-continuum-quantum-textures",
      MPM_GRID_CELLS * 8 * 2 + TDSE_GRID_CELLS * 8,
      "texture",
    );
    device.ledger.reserve(
      "r06-continuum-quantum-buffers",
      ADDRESS_SPACE_WORDS * 2 +
        particleBytes * 2 +
        gridHotBytes +
        gridAuxBytes +
        gridResolvedBytes +
        tileMetaBytes +
        sortedPidBytes +
        MPM_STATS_BYTES * 2 +
        MPM_UNIFORM_BYTES +
        psiBytes * (this.enablePsiReadback ? 4 : 3) +
        potBytes +
        twiddle.byteLength +
        TDSE_GRID_SIZE * 2 * 4 +
        TDSE_COLLAPSE_STATE_BYTES * 2 +
        TDSE_UNIFORM_BYTES +
        FFT_UNIFORM_STRIDE * 2,
      "buffer",
    );

    // Initialize default valid physics states immediately
    this.initDualMaterialScene();
    this.initWavepacket();
  }

  public get mpmFieldTexture(): GPUTexture {
    return this.mpmFieldTex;
  }

  public get mpmMaterialTexture(): GPUTexture {
    return this.mpmMaterialTex;
  }

  public get tdseFieldTexture(): GPUTexture {
    return this.tdseFieldTex;
  }

  public get currentHbar(): number {
    return this.currentHbarEff;
  }

  public get circuitBreakerCounts(): { readonly mpm: number; readonly tdse: number } {
    return { mpm: this.mpmCircuitTrips, tdse: this.tdseCircuitTrips };
  }

  /** Initialize 131,072 dual-material particles and snapshot GPU reset buffer for NaN auto-reset. */
  public initDualMaterialScene(options: DualMaterialInitOptions = {}): number {
    if (this.disposed) throw new Error("ContinuumQuantumController has been disposed");
    const init = buildDualMaterialParticles(options);
    this.initialMpmMass = init.totalMass;
    this.lastMpmMaxSpeed = Math.max(24.0, options.shearSpeed ?? 22.0, options.dropSpeed ?? 14.0);
    this.mpmStepIndex = 0;

    this.gpu.queue.writeBuffer(this.mpmParticlesBuf, 0, init.buffer);
    this.gpu.queue.writeBuffer(this.mpmResetParticlesBuf, 0, init.buffer);
    return init.totalMass;
  }

  /** Initialize 256x256 L2-normalized Gaussian wavepacket and snapshot GPU reset buffer. */
  public initWavepacket(config: WavepacketConfig = {}): void {
    if (this.disposed) throw new Error("ContinuumQuantumController has been disposed");
    const psi = buildGaussianWavepacket256(config);
    this.tdseStepIndex = 0;
    this.gpu.queue.writeBuffer(this.tdsePsiBufA, 0, psi);
    this.gpu.queue.writeBuffer(this.tdseResetPsiBuf, 0, psi);
  }

  /**
   * Records a return to the snapshotted initial states into an existing encoder:
   * the untouched dual-material ink scroll (MPM) and/or the wavepacket poised in
   * front of the double slit (TDSE). Used by the Round 13 realm flights; no
   * buffers are created, only the circuit-breaker reset copies are reused.
   */
  public encodeShowcaseReset(encoder: GPUCommandEncoder, options: { readonly mpm?: boolean; readonly tdse?: boolean }): void {
    if (this.disposed) throw new Error("ContinuumQuantumController has been disposed");
    if (options.mpm === true) {
      encoder.copyBufferToBuffer(this.mpmResetParticlesBuf, 0, this.mpmParticlesBuf, 0, MPM_PARTICLE_COUNT * MPM_PARTICLE_BYTES);
      const pass = encoder.beginComputePass();
      pass.setPipeline(this.mpmClearPipeline);
      pass.setBindGroup(0, this.mpmClearGroup);
      pass.dispatchWorkgroups(MPM_GRID_SIZE / 8, MPM_GRID_SIZE / 8);
      pass.end();
      this.mpmStepIndex = 0;
      this.lastMpmMaxSpeed = 24.0;
    }
    if (options.tdse === true) {
      encoder.copyBufferToBuffer(this.tdseResetPsiBuf, 0, this.tdsePsiBufA, 0, TDSE_GRID_CELLS * 8);
      const pass = encoder.beginComputePass();
      pass.setPipeline(this.tdseExportFieldPipeline);
      pass.setBindGroup(0, this.tdseExportFieldGroup);
      pass.dispatchWorkgroups(TDSE_GRID_SIZE / 8, TDSE_GRID_SIZE / 8);
      pass.end();
      this.tdseStepIndex = 0;
    }
  }

  /** Upload arbitrary pre-normalized complex wavefunction directly (e.g., bimodal Born-rule test). */
  public uploadWavefunction(psiReIm: Float32Array): void {
    if (this.disposed) throw new Error("ContinuumQuantumController has been disposed");
    if (psiReIm.length < TDSE_GRID_CELLS * 2) {
      throw new RangeError(`Expected at least ${TDSE_GRID_CELLS * 2} floats for 256x256 complex psi`);
    }
    this.tdseStepIndex = 0;
    this.gpu.queue.writeBuffer(
      this.tdsePsiBufA,
      0,
      psiReIm.buffer,
      psiReIm.byteOffset,
      TDSE_GRID_CELLS * 8,
    );
    this.gpu.queue.writeBuffer(
      this.tdseResetPsiBuf,
      0,
      psiReIm.buffer,
      psiReIm.byteOffset,
      TDSE_GRID_CELLS * 8,
    );
  }

  /** Upload custom real-space potential grid V(x,y) (256x256 floats). */
  public uploadPotentialGrid(potential: Float32Array): void {
    if (this.disposed) throw new Error("ContinuumQuantumController has been disposed");
    if (potential.length < TDSE_GRID_CELLS) {
      throw new RangeError(`Expected at least ${TDSE_GRID_CELLS} floats for 256x256 potential`);
    }
    this.gpu.queue.writeBuffer(
      this.tdsePotentialBuf,
      0,
      potential.buffer,
      potential.byteOffset,
      TDSE_GRID_CELLS * 4,
    );
  }

  /**
   * Synchronize live TIANYUAN-16 state:
   * - Uploads VM RAM (`0x0000..0x7FFF`) and projects `0x3000..0x5FFF` ASCII walls to TDSE potential V(x,y)
   * - Decodes MMIO `0x2009` (`TDSE_HBAR_EFF`) and `0x200D` (`POLARITY_INVERT`)
   * - Detects new `TIANYUAN-16` `MEASURE` opcode executions and queues Born-Rule collapse at target address
   */
  public syncFromVm(input: VmSyncInput): { readonly hbarEff: number; readonly measureTriggered: boolean; readonly measureAddress: number | null } {
    if (this.disposed) throw new Error("ContinuumQuantumController has been disposed");
    this.currentHbarEff = decodeTdseHbarMmio(input.ram[MMIO.TDSE_HBAR_EFF] ?? 64);
    this.currentPolarity = decodePolarityWord(input.ram[MMIO.POLARITY_INVERT] ?? 0);

    this.gpu.queue.writeBuffer(
      this.vmRamBuf,
      0,
      input.ram.buffer,
      input.ram.byteOffset,
      Math.min(input.ram.byteLength, ADDRESS_SPACE_WORDS * 2),
    );

    if (input.updateWalls !== false) {
      this.writeTdseUniform({ hbarEff: this.currentHbarEff, polarity: this.currentPolarity });
      const encoder = this.gpu.createCommandEncoder();
      const pass = encoder.beginComputePass();
      pass.setPipeline(this.tdsePotFromVmPipeline);
      pass.setBindGroup(0, this.tdsePotFromVmGroup);
      pass.dispatchWorkgroups(TDSE_GRID_SIZE / 8, TDSE_GRID_SIZE / 8);
      pass.end();
      this.gpu.queue.submit([encoder.finish()]);
    }

    let measureTriggered = false;
    let measureAddress: number | null = null;
    if (input.measureEvents !== undefined) {
      const ev = typeof input.measureEvents === "bigint" ? input.measureEvents : BigInt(input.measureEvents);
      if (ev > this.lastSeenVmMeasureEvents) {
        this.lastSeenVmMeasureEvents = ev;
        measureTriggered = true;
        measureAddress = (input.lastMeasureAddress ?? 0x4880) & 0x7fff;
        this.pendingVmMeasureAddr = measureAddress;
      }
    }

    return { hbarEff: this.currentHbarEff, measureTriggered, measureAddress };
  }

  /** Consume any pending VM `MEASURE` opcode trigger and run deterministic PCG64 Born-Rule collapse. */
  public async consumePendingVmMeasure(
    regionRadius = 28.0,
    collapseSigma = 3.0,
  ): Promise<TdseTelemetry | null> {
    if (this.pendingVmMeasureAddr === null) return null;
    const addr = this.pendingVmMeasureAddr;
    this.pendingVmMeasureAddr = null;
    const targetX = addr & 0xff;
    const targetY = ((addr >> 8) & 0x7f) * 2;
    return this.triggerMeasurement(targetX, targetY, regionRadius, collapseSigma);
  }

  private writeMpmUniform(opts: MpmStepOptions = {}): number {
    const dt = guardMpmDt(opts.dt ?? this.defaultMpmDt, this.lastMpmMaxSpeed, this.mpmConfig);
    const { mu, lambda } = lameParameters(this.mpmConfig.youngsE, this.mpmConfig.poissonNu);
    const ratio = Math.max(0.25, Math.min(1.0, opts.activeParticleRatio ?? 1.0));
    const activeCount = Math.max(128, Math.min(MPM_PARTICLE_COUNT, Math.floor(MPM_PARTICLE_COUNT * ratio) & ~127));
    this.activeMpmParticleCount = activeCount;
    const v = this.mpmUniformView;

    v.setUint32(0, MPM_GRID_SIZE, true);
    v.setUint32(4, activeCount, true);
    v.setUint32(8, this.mpmStepIndex >>> 0, true);
    v.setUint32(12, opts.enableVmWalls ? 1 : 0, true);

    v.setFloat32(16, dt, true);
    v.setFloat32(20, 1.0, true);
    v.setFloat32(24, opts.gravityX ?? 0.0, true);
    v.setFloat32(28, opts.gravityY ?? -9.8, true);

    v.setFloat32(32, this.mpmConfig.taitBulkB, true);
    v.setFloat32(36, this.mpmConfig.taitGamma, true);
    v.setFloat32(40, this.mpmConfig.restDensity, true);
    v.setFloat32(44, this.mpmConfig.crossEta0, true);

    v.setFloat32(48, this.mpmConfig.crossEtaInf, true);
    v.setFloat32(52, this.mpmConfig.crossLambda, true);
    v.setFloat32(56, this.mpmConfig.crossM, true);
    v.setFloat32(60, this.mpmConfig.inkElasticMu, true);

    v.setFloat32(64, this.mpmConfig.youngsE, true);
    v.setFloat32(68, this.mpmConfig.poissonNu, true);
    v.setFloat32(72, mu, true);
    v.setFloat32(76, lambda, true);

    v.setFloat32(80, this.mpmConfig.vonMisesYield, true);
    v.setFloat32(84, this.mpmConfig.tensileFracture, true);
    v.setFloat32(88, this.mpmConfig.softeningRate, true);
    v.setFloat32(92, this.mpmConfig.residualStiffness, true);

    v.setFloat32(96, opts.impulseX ?? 64.0, true);
    v.setFloat32(100, opts.impulseY ?? 64.0, true);
    v.setFloat32(104, opts.impulseVx ?? 0.0, true);
    v.setFloat32(108, opts.impulseVy ?? 0.0, true);

    v.setFloat32(112, opts.impulseRadius ?? 0.0, true);
    v.setFloat32(116, MPM_BOUNDARY_MARGIN, true);
    v.setFloat32(120, opts.scaleWeight ?? 1.0, true);
    v.setFloat32(124, opts.polarity ?? this.currentPolarity, true);

    this.gpu.queue.writeBuffer(this.mpmUniformBuf, 0, this.mpmUniformStaging);
    return dt;
  }

  private writeTdseUniform(
    opts: TdseStepOptions & {
      readonly targetX?: number;
      readonly targetY?: number;
      readonly targetRadius?: number;
      readonly collapseSigma?: number;
      readonly uRow?: number;
      readonly uCol?: number;
    } = {},
  ): number {
    const hbar = opts.hbarEff ?? this.currentHbarEff;
    const mass = opts.mass ?? this.defaultTdseMass;
    const wallV0 = opts.wallV0 ?? this.defaultWallV0;
    const dt = guardTdseDt(opts.dt ?? this.defaultTdseDt, hbar, mass, wallV0);
    const v = this.tdseUniformView;

    v.setUint32(0, TDSE_GRID_SIZE, true);
    v.setUint32(4, this.tdseStepIndex >>> 0, true);
    v.setUint32(8, 0, true);
    v.setUint32(12, this.collapseSeq >>> 0, true);

    v.setFloat32(16, dt, true);
    v.setFloat32(20, hbar, true);
    v.setFloat32(24, mass, true);
    v.setFloat32(28, 1.0, true); // cell_area dA = 1.0

    v.setFloat32(32, wallV0, true);
    v.setFloat32(36, opts.epigraphyV0 ?? this.defaultEpigraphyV0, true);
    v.setFloat32(40, opts.visualGain ?? 1800.0, true);
    v.setFloat32(44, opts.polarity ?? this.currentPolarity, true);

    v.setFloat32(48, opts.targetX ?? 128.0, true);
    v.setFloat32(52, opts.targetY ?? 144.0, true);
    v.setFloat32(56, opts.targetRadius ?? 28.0, true);
    v.setFloat32(60, opts.collapseSigma ?? 3.0, true);

    v.setFloat32(64, opts.uRow ?? 0.5, true);
    v.setFloat32(68, opts.uCol ?? 0.5, true);
    v.setFloat32(72, opts.scaleWeight ?? 1.0, true);
    v.setFloat32(76, 1.0, true);

    v.setUint32(80, OPTICS_FIELD_WIDTH, true);
    v.setUint32(84, OPTICS_FIELD_HEIGHT, true);
    v.setUint32(88, SCREEN_COLS, true);
    v.setUint32(92, SCREEN_ROWS, true);

    v.setFloat32(96, DEFAULT_LAMBDA_EDGE, true);
    v.setFloat32(100, DEFAULT_LAMBDA_RATE, true);
    v.setFloat32(104, 0.45, true);
    v.setFloat32(108, 1.0, true);

    v.setFloat32(112, 0.0, true);
    v.setFloat32(116, 0.0, true);
    v.setFloat32(120, 0.0, true);
    v.setFloat32(124, 0.0, true);

    this.gpu.queue.writeBuffer(this.tdseUniformBuf, 0, this.tdseUniformStaging);
    return dt;
  }

  /** Encode 1 full 4-pass MLS-MPM step (+ density/vorticity/principal-stress texture export) in a single compute pass. */
  public encodeMpmFrame(
    encoder: GPUCommandEncoder,
    opts: MpmStepOptions = {},
    timestampIndices?: readonly [number, number],
  ): void {
    this.writeMpmUniform(opts);
    this.encodeMpmStep(encoder, timestampIndices);
  }

  public encodeTdseFrame(
    encoder: GPUCommandEncoder,
    opts: TdseStepOptions = {},
    exportField = true,
    timestampIndices?: readonly [number, number],
  ): void {
    this.writeTdseUniform(opts);
    this.encodeTdseStep(encoder, exportField, timestampIndices);
  }

  public encodeMpmStep(
    encoder: GPUCommandEncoder,
    timestampIndices?: readonly [number, number],
  ): void {
    const desc: GPUComputePassDescriptor =
      timestampIndices !== undefined && this.querySet !== null
        ? {
            timestampWrites: {
              querySet: this.querySet,
              beginningOfPassWriteIndex: timestampIndices[0],
              endOfPassWriteIndex: timestampIndices[1],
            },
          }
        : {};
    const pass = encoder.beginComputePass(desc);
    const gridWg = MPM_GRID_SIZE / 8;
    const binWg = Math.ceil(this.activeMpmParticleCount / 128);

    pass.setPipeline(this.mpmClearPipeline);
    pass.setBindGroup(0, this.mpmClearGroup);
    pass.dispatchWorkgroups(gridWg, gridWg);

    pass.setPipeline(this.mpmBinCountPipeline);
    pass.setBindGroup(0, this.mpmBinCountGroup);
    pass.dispatchWorkgroups(binWg);

    pass.setPipeline(this.mpmBinPrefixPipeline);
    pass.setBindGroup(0, this.mpmBinPrefixGroup);
    pass.dispatchWorkgroups(1);

    pass.setPipeline(this.mpmBinScatterPipeline);
    pass.setBindGroup(0, this.mpmBinScatterGroup);
    pass.dispatchWorkgroups(binWg);

    pass.setPipeline(this.mpmP2gPipeline);
    pass.setBindGroup(0, this.mpmP2gGroup);
    pass.dispatchWorkgroups(8, 64);

    pass.setPipeline(this.mpmGridUpdatePipeline);
    pass.setBindGroup(0, this.mpmGridUpdateGroup);
    pass.dispatchWorkgroups(gridWg, gridWg);

    pass.setPipeline(this.mpmExportFieldPipeline);
    pass.setBindGroup(0, this.mpmExportFieldGroup);
    pass.dispatchWorkgroups(gridWg, gridWg);

    pass.setPipeline(this.mpmG2pPipeline);
    pass.setBindGroup(0, this.mpmG2pGroup);
    pass.dispatchWorkgroups(8, 64);

    pass.end();
    this.mpmStepIndex += 1;
  }

  /**
   * Encode 1 complete Split-Step Fourier 2D TDSE step in a single compute pass:
   *   Half-V -> Horizontal 256-pt Stockham FFT -> Vertical 256-pt Stockham FFT
   *   -> Momentum Kinetic exp(-i hbar k^2 dt / 2m)
   *   -> Inverse Horizontal 256-pt Stockham FFT -> Inverse Vertical 256-pt Stockham FFT
   *   -> Half-V -> Field Export Texture
   */
  public encodeTdseStep(
    encoder: GPUCommandEncoder,
    exportField = true,
    timestampIndices?: readonly [number, number],
  ): void {
    const desc: GPUComputePassDescriptor =
      timestampIndices !== undefined && this.querySet !== null
        ? {
            timestampWrites: {
              querySet: this.querySet,
              beginningOfPassWriteIndex: timestampIndices[0],
              endOfPassWriteIndex: timestampIndices[1],
            },
          }
        : {};
    const pass = encoder.beginComputePass(desc);
    const wg2d = TDSE_GRID_SIZE / 8;

    // 1. Half-step potential in real space (psiA)
    pass.setPipeline(this.tdseHalfPotPipeline);
    pass.setBindGroup(0, this.tdseHalfPotGroup);
    pass.dispatchWorkgroups(wg2d, wg2d);

    // 2. Forward 2D Stockham Radix-2 FFT (horizontal A->B, vertical B->A)
    pass.setPipeline(this.fftHorizPipeline);
    pass.setBindGroup(0, this.fftHorizABGroup, [0]);
    pass.dispatchWorkgroups(TDSE_GRID_SIZE);

    pass.setPipeline(this.fftVertPipeline);
    pass.setBindGroup(0, this.fftVertBAGroup, [0]);
    pass.dispatchWorkgroups(TDSE_GRID_SIZE);

    // 3. Full-step kinetic operator in momentum space (psiA)
    pass.setPipeline(this.tdseKineticPipeline);
    pass.setBindGroup(0, this.tdseKineticGroup);
    pass.dispatchWorkgroups(wg2d, wg2d);

    // 4. Inverse 2D Stockham Radix-2 FFT (horizontal A->B, vertical B->A)
    pass.setPipeline(this.fftHorizPipeline);
    pass.setBindGroup(0, this.fftHorizABGroup, [FFT_UNIFORM_STRIDE]);
    pass.dispatchWorkgroups(TDSE_GRID_SIZE);

    pass.setPipeline(this.fftVertPipeline);
    pass.setBindGroup(0, this.fftVertBAGroup, [FFT_UNIFORM_STRIDE]);
    pass.dispatchWorkgroups(TDSE_GRID_SIZE);

    // 5. Half-step potential in real space (psiA)
    pass.setPipeline(this.tdseHalfPotPipeline);
    pass.setBindGroup(0, this.tdseHalfPotGroup);
    pass.dispatchWorkgroups(wg2d, wg2d);

    if (exportField) {
      pass.setPipeline(this.tdseExportFieldPipeline);
      pass.setBindGroup(0, this.tdseExportFieldGroup);
      pass.dispatchWorkgroups(wg2d, wg2d);
    }

    pass.end();
    this.tdseStepIndex += 1;
  }

  /** Batch-run N MLS-MPM steps efficiently on GPU. */
  public async runMpmSteps(stepCount: number, opts: MpmStepOptions = {}): Promise<void> {
    if (this.disposed) throw new Error("ContinuumQuantumController has been disposed");
    this.writeMpmUniform(opts);
    const chunk = 50;
    let remaining = stepCount;
    while (remaining > 0) {
      const batch = Math.min(chunk, remaining);
      const encoder = this.gpu.createCommandEncoder();
      for (let i = 0; i < batch; i += 1) {
        this.encodeMpmStep(encoder);
      }
      this.gpu.queue.submit([encoder.finish()]);
      await this.gpu.queue.onSubmittedWorkDone();
      remaining -= batch;
    }
  }

  /** Batch-run N Split-Step Fourier TDSE steps efficiently on GPU (strictly unitary, NO renormalization). */
  public async runTdseSteps(stepCount: number, opts: TdseStepOptions = {}): Promise<void> {
    if (this.disposed) throw new Error("ContinuumQuantumController has been disposed");
    this.writeTdseUniform(opts);
    const chunk = 100;
    let remaining = stepCount;
    while (remaining > 0) {
      const batch = Math.min(chunk, remaining);
      const encoder = this.gpu.createCommandEncoder();
      for (let i = 0; i < batch; i += 1) {
        this.encodeTdseStep(encoder, remaining - i === 1);
      }
      this.gpu.queue.submit([encoder.finish()]);
      await this.gpu.queue.onSubmittedWorkDone();
      remaining -= batch;
    }
  }

  /**
   * Born-Rule Measurement Collapse:
   * 1. Draws exact (uRow, uCol) in [0, 1) from deterministic PCG64.
   * 2. Executes GPU parallel marginal reduction + 2D conditional inverse-CDF sampling strictly from |psi|^2 in region R.
   * 3. Projects psi with narrow Gaussian centered at sampled (x0, y0).
   * 4. Executes two-stage GPU parallel reduction & strictly renormalizes total probability to 1.0.
   */
  public async triggerMeasurement(
    targetX: number,
    targetY: number,
    regionRadius = 28.0,
    collapseSigma = 3.0,
  ): Promise<TdseTelemetry> {
    if (this.disposed) throw new Error("ContinuumQuantumController has been disposed");
    this.collapseSeq += 1;
    this.collapseLog.push({ targetX, targetY, regionRadius, collapseSigma });
    if (this.collapseLog.length > 64) {
      this.collapseLog.shift();
    }
    const uRow = this.rng.nextF64();
    const uCol = this.rng.nextF64();
    this.writeTdseUniform({
      targetX,
      targetY,
      targetRadius: regionRadius,
      collapseSigma,
      uRow,
      uCol,
    });

    const encoder = this.gpu.createCommandEncoder();
    const pass = encoder.beginComputePass();
    const wg2d = TDSE_GRID_SIZE / 8;

    // 1. Marginal row probabilities inside target region R
    pass.setPipeline(this.tdseRowCdfPipeline);
    pass.setBindGroup(0, this.tdseRowCdfGroup);
    pass.dispatchWorkgroups(TDSE_GRID_SIZE);

    // 2. Exact 2D conditional inverse-CDF Born sampling using PCG64 (uRow, uCol)
    pass.setPipeline(this.tdseBornSamplePipeline);
    pass.setBindGroup(0, this.tdseBornSampleGroup);
    pass.dispatchWorkgroups(1);

    // 3. Apply narrow Gaussian projection operator around sampled (x0, y0)
    pass.setPipeline(this.tdseProjectGaussPipeline);
    pass.setBindGroup(0, this.tdseProjectGaussGroup);
    pass.dispatchWorkgroups(wg2d, wg2d);

    // 4. Two-stage GPU Parallel Reduction for exact total probability
    pass.setPipeline(this.tdseReduceNorm1Pipeline);
    pass.setBindGroup(0, this.tdseReduceNorm1Group);
    pass.dispatchWorkgroups(TDSE_GRID_SIZE);

    pass.setPipeline(this.tdseReduceNorm2Pipeline);
    pass.setBindGroup(0, this.tdseReduceNorm2Group);
    pass.dispatchWorkgroups(1);

    // 5. Strict renormalization back to sum(|psi|^2 dA) = 1.0
    pass.setPipeline(this.tdseRenormPipeline);
    pass.setBindGroup(0, this.tdseRenormGroup);
    pass.dispatchWorkgroups(wg2d, wg2d);

    // 6. Verify post-renormalization norm & update visual field texture
    pass.setPipeline(this.tdseReduceNorm1Pipeline);
    pass.setBindGroup(0, this.tdseReduceNorm1Group);
    pass.dispatchWorkgroups(TDSE_GRID_SIZE);

    pass.setPipeline(this.tdseReduceNorm2Pipeline);
    pass.setBindGroup(0, this.tdseReduceNorm2Group);
    pass.dispatchWorkgroups(1);

    pass.setPipeline(this.tdseExportFieldPipeline);
    pass.setBindGroup(0, this.tdseExportFieldGroup);
    pass.dispatchWorkgroups(wg2d, wg2d);

    pass.end();
    encoder.copyBufferToBuffer(
      this.tdseCollapseStateBuf,
      0,
      this.tdseCollapseReadbackBuf,
      0,
      TDSE_COLLAPSE_STATE_BYTES,
    );
    this.gpu.queue.submit([encoder.finish()]);
    await this.gpu.queue.onSubmittedWorkDone();

    return this.mapCollapseStateReadback();
  }

  /** Execute hardware-timestamped single-frame combined MLS-MPM (131K) + TDSE (256x256 2D FFT) step. */
  public async measureCombinedFrameTimings(
    mpmOpts: MpmStepOptions = {},
    tdseOpts: TdseStepOptions = {},
  ): Promise<CombinedFrameTimings | null> {
    if (this.disposed) throw new Error("ContinuumQuantumController has been disposed");
    this.writeMpmUniform(mpmOpts);
    this.writeTdseUniform(tdseOpts);

    const encoder = this.gpu.createCommandEncoder();
    this.encodeMpmStep(encoder, [0, 1]);
    this.encodeTdseStep(encoder, true, [2, 3]);

    if (this.querySet !== null && this.queryResolveBuf !== null && this.queryReadbackBuf !== null) {
      encoder.resolveQuerySet(this.querySet, 0, 4, this.queryResolveBuf, 0);
      encoder.copyBufferToBuffer(this.queryResolveBuf, 0, this.queryReadbackBuf, 0, 4 * 8);
    }

    this.gpu.queue.submit([encoder.finish()]);
    await this.gpu.queue.onSubmittedWorkDone();

    if (this.queryReadbackBuf === null) return null;
    await this.queryReadbackBuf.mapAsync(GPUMapMode.READ);
    const ticks = new BigUint64Array(this.queryReadbackBuf.getMappedRange());
    const mpmMs = Number((ticks[1] ?? 0n) - (ticks[0] ?? 0n)) / 1e6;
    const tdseMs = Number((ticks[3] ?? 0n) - (ticks[2] ?? 0n)) / 1e6;
    this.queryReadbackBuf.unmap();
    return { mpmMs, tdseMs, combinedMs: mpmMs + tdseMs };
  }

  /** Diagnostic per-pass GPU timestamp breakdown across all 5 MPM passes + TDSE. */
  public async measurePassBreakdown(): Promise<Record<string, number> | null> {
    if (this.querySet === null || this.queryResolveBuf === null || this.queryReadbackBuf === null) return null;
    this.writeMpmUniform();
    this.writeTdseUniform();
    const encoder = this.gpu.createCommandEncoder();
    const gridWg = MPM_GRID_SIZE / 8;
    const binWg = MPM_PARTICLE_COUNT / 128;
    const ts = (a: number, b: number): GPUComputePassDescriptor => ({
      timestampWrites: { querySet: this.querySet!, beginningOfPassWriteIndex: a, endOfPassWriteIndex: b },
    });

    const p0 = encoder.beginComputePass(ts(0, 1));
    p0.setPipeline(this.mpmClearPipeline); p0.setBindGroup(0, this.mpmClearGroup); p0.dispatchWorkgroups(gridWg, gridWg);
    p0.setPipeline(this.mpmBinCountPipeline); p0.setBindGroup(0, this.mpmBinCountGroup); p0.dispatchWorkgroups(binWg);
    p0.setPipeline(this.mpmBinPrefixPipeline); p0.setBindGroup(0, this.mpmBinPrefixGroup); p0.dispatchWorkgroups(1);
    p0.setPipeline(this.mpmBinScatterPipeline); p0.setBindGroup(0, this.mpmBinScatterGroup); p0.dispatchWorkgroups(binWg);
    p0.end();
    const p1 = encoder.beginComputePass(ts(2, 3));
    p1.setPipeline(this.mpmP2gPipeline); p1.setBindGroup(0, this.mpmP2gGroup); p1.dispatchWorkgroups(8, 64); p1.end();
    const p2 = encoder.beginComputePass(ts(4, 5));
    p2.setPipeline(this.mpmGridUpdatePipeline); p2.setBindGroup(0, this.mpmGridUpdateGroup); p2.dispatchWorkgroups(gridWg, gridWg); p2.end();
    const p3 = encoder.beginComputePass(ts(6, 7));
    p3.setPipeline(this.mpmExportFieldPipeline); p3.setBindGroup(0, this.mpmExportFieldGroup); p3.dispatchWorkgroups(gridWg, gridWg); p3.end();
    const p4 = encoder.beginComputePass(ts(8, 9));
    p4.setPipeline(this.mpmG2pPipeline); p4.setBindGroup(0, this.mpmG2pGroup); p4.dispatchWorkgroups(8, 64); p4.end();
    this.encodeTdseStep(encoder, true, [10, 11]);

    encoder.resolveQuerySet(this.querySet, 0, 12, this.queryResolveBuf, 0);
    encoder.copyBufferToBuffer(this.queryResolveBuf, 0, this.queryReadbackBuf, 0, 12 * 8);
    this.gpu.queue.submit([encoder.finish()]);
    await this.gpu.queue.onSubmittedWorkDone();

    await this.queryReadbackBuf.mapAsync(GPUMapMode.READ);
    const ticks = new BigUint64Array(this.queryReadbackBuf.getMappedRange());
    const ms = (a: number, b: number) => Number((ticks[b] ?? 0n) - (ticks[a] ?? 0n)) / 1e6;
    const out = {
      clearMs: ms(0, 1),
      p2gMs: ms(2, 3),
      gridUpdateMs: ms(4, 5),
      exportFieldMs: ms(6, 7),
      g2pMs: ms(8, 9),
      tdseMs: ms(10, 11),
    };
    this.queryReadbackBuf.unmap();
    return out;
  }

  /** Read latest MLS-MPM conservation, fracture, shear, and NaN telemetry from GPU. */
  public async readMpmStats(): Promise<MpmTelemetry> {
    if (this.disposed) throw new Error("ContinuumQuantumController has been disposed");
    const encoder = this.gpu.createCommandEncoder();
    encoder.copyBufferToBuffer(this.mpmStatsBuf, 0, this.mpmStatsReadbackBuf, 0, MPM_STATS_BYTES);
    this.gpu.queue.submit([encoder.finish()]);
    await this.gpu.queue.onSubmittedWorkDone();

    await this.mpmStatsReadbackBuf.mapAsync(GPUMapMode.READ);
    const u32 = new Uint32Array(this.mpmStatsReadbackBuf.getMappedRange());
    const nanCount = u32[0] ?? 0;
    const oobCount = u32[1] ?? 0;
    const maxSpeed = (u32[2] ?? 0) / MPM_FIXED_SCALE;
    const activeCount = u32[3] ?? 0;
    const fracturedCount = u32[4] ?? 0;
    const particleTotalMass = (u32[5] ?? 0) / MPM_MASS_STATS_SCALE;
    const gridTotalMass = (u32[6] ?? 0) / MPM_MASS_STATS_SCALE;
    const maxInkShearRate = (u32[7] ?? 0) / 1024.0;
    this.mpmStatsReadbackBuf.unmap();

    if (Number.isFinite(maxSpeed) && maxSpeed > 0) {
      this.lastMpmMaxSpeed = maxSpeed;
    }
    const denom = Math.max(1e-6, this.initialMpmMass);
    return {
      nanCount,
      oobCount,
      maxSpeed,
      activeCount,
      fracturedCount,
      particleTotalMass,
      gridTotalMass,
      initialTotalMass: this.initialMpmMass,
      particleMassRelError: Math.abs(particleTotalMass - this.initialMpmMass) / denom,
      gridMassRelError: Math.abs(gridTotalMass - this.initialMpmMass) / denom,
      maxInkShearRate,
    };
  }

  /** Run GPU parallel reduction on current TDSE wavefunction (without altering psi) and read exact norm & NaNs. */
  public async readTdseNormAndStats(): Promise<TdseTelemetry> {
    if (this.disposed) throw new Error("ContinuumQuantumController has been disposed");
    const encoder = this.gpu.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(this.tdseReduceNorm1Pipeline);
    pass.setBindGroup(0, this.tdseReduceNorm1Group);
    pass.dispatchWorkgroups(TDSE_GRID_SIZE);
    pass.setPipeline(this.tdseReduceNorm2Pipeline);
    pass.setBindGroup(0, this.tdseReduceNorm2Group);
    pass.dispatchWorkgroups(1);
    pass.end();
    encoder.copyBufferToBuffer(
      this.tdseCollapseStateBuf,
      0,
      this.tdseCollapseReadbackBuf,
      0,
      TDSE_COLLAPSE_STATE_BYTES,
    );
    this.gpu.queue.submit([encoder.finish()]);
    await this.gpu.queue.onSubmittedWorkDone();
    return this.mapCollapseStateReadback();
  }

  private async mapCollapseStateReadback(): Promise<TdseTelemetry> {
    await this.tdseCollapseReadbackBuf.mapAsync(GPUMapMode.READ);
    const buf = this.tdseCollapseReadbackBuf.getMappedRange();
    const f32 = new Float32Array(buf);
    const u32 = new Uint32Array(buf);
    const res: TdseTelemetry = {
      x0: f32[0] ?? 0,
      y0: f32[1] ?? 0,
      regionProb: f32[2] ?? 0,
      totalNorm: f32[3] ?? 0,
      invSqrtNorm: f32[4] ?? 1,
      nanCount: u32[5] ?? 0,
      collapseSeq: u32[6] ?? 0,
    };
    this.tdseCollapseReadbackBuf.unmap();
    return res;
  }

  /** Read back full 256x256 complex wavefunction (requires `enablePsiReadback: true`). */
  public async readTdseWavefunction(): Promise<Float32Array> {
    if (!this.enablePsiReadback || this.tdsePsiReadbackBuf === null) {
      throw new Error("ContinuumQuantumController was created without enablePsiReadback");
    }
    const encoder = this.gpu.createCommandEncoder();
    encoder.copyBufferToBuffer(this.tdsePsiBufA, 0, this.tdsePsiReadbackBuf, 0, TDSE_GRID_CELLS * 8);
    this.gpu.queue.submit([encoder.finish()]);
    await this.gpu.queue.onSubmittedWorkDone();

    await this.tdsePsiReadbackBuf.mapAsync(GPUMapMode.READ);
    const copy = new Float32Array(this.tdsePsiReadbackBuf.getMappedRange().slice(0));
    this.tdsePsiReadbackBuf.unmap();
    return copy;
  }

  /** Extract 1D vertical probability density profile |psi(colX, y)|^2 averaged over [colX-halfWin, colX+halfWin]. */
  public async readTdseIntensityProfile(colX: number, halfWindow = 2): Promise<Float32Array> {
    const psi = await this.readTdseWavefunction();
    const x0 = Math.max(0, Math.round(colX) - halfWindow);
    const x1 = Math.min(TDSE_GRID_SIZE - 1, Math.round(colX) + halfWindow);
    const count = Math.max(1, x1 - x0 + 1);
    for (let y = 0; y < TDSE_GRID_SIZE; y += 1) {
      let sum = 0;
      for (let x = x0; x <= x1; x += 1) {
        const idx = (y * TDSE_GRID_SIZE + x) * 2;
        const re = psi[idx] ?? 0;
        const im = psi[idx + 1] ?? 0;
        sum += re * re + im * im;
      }
      this.psiProfileOut[y] = sum / count;
    }
    return this.psiProfileOut;
  }

  /**
   * NaN & Divergence Circuit-Breaker Auto-Reset Guard:
   * Inspects both MLS-MPM and TDSE GPU health counters; if any NaN, lost particle, or catastrophic
   * norm divergence is detected, immediately auto-resets that solver from its GPU checkpoint snapshot.
   */
  public async checkHealthAndCircuitBreak(): Promise<CircuitBreakerStatus> {
    const [mpmStats, tdseStats] = await Promise.all([
      this.readMpmStats(),
      this.readTdseNormAndStats(),
    ]);
    let mpmTriggered = false;
    let tdseTriggered = false;

    const encoder = this.gpu.createCommandEncoder();
    const mpmBad =
      mpmStats.nanCount > 0 ||
      mpmStats.oobCount > 0 ||
      !Number.isFinite(mpmStats.particleTotalMass) ||
      (this.mpmStepIndex > 0 && mpmStats.activeCount < MPM_PARTICLE_COUNT);

    if (mpmBad) {
      mpmTriggered = true;
      this.mpmCircuitTrips += 1;
      this.lastMpmMaxSpeed = 24.0;
      encoder.copyBufferToBuffer(
        this.mpmResetParticlesBuf,
        0,
        this.mpmParticlesBuf,
        0,
        MPM_PARTICLE_COUNT * MPM_PARTICLE_BYTES,
      );
      const pass = encoder.beginComputePass();
      pass.setPipeline(this.mpmClearPipeline);
      pass.setBindGroup(0, this.mpmClearGroup);
      pass.dispatchWorkgroups(MPM_GRID_SIZE / 8, MPM_GRID_SIZE / 8);
      pass.end();
    }

    const tdseBad =
      tdseStats.nanCount > 0 ||
      !Number.isFinite(tdseStats.totalNorm) ||
      Math.abs(tdseStats.totalNorm - 1.0) > 0.05;

    if (tdseBad) {
      tdseTriggered = true;
      this.tdseCircuitTrips += 1;
      encoder.copyBufferToBuffer(
        this.tdseResetPsiBuf,
        0,
        this.tdsePsiBufA,
        0,
        TDSE_GRID_CELLS * 8,
      );
      const pass = encoder.beginComputePass();
      pass.setPipeline(this.tdseExportFieldPipeline);
      pass.setBindGroup(0, this.tdseExportFieldGroup);
      pass.dispatchWorkgroups(TDSE_GRID_SIZE / 8, TDSE_GRID_SIZE / 8);
      pass.end();
    }

    if (mpmTriggered || tdseTriggered) {
      this.gpu.queue.submit([encoder.finish()]);
      await this.gpu.queue.onSubmittedWorkDone();
    }

    return {
      mpmTrips: this.mpmCircuitTrips,
      tdseTrips: this.tdseCircuitTrips,
      mpmTriggered,
      tdseTriggered,
      mpmStats,
      tdseStats,
    };
  }

  /** Fault-injection helper for verifying NaN circuit-breaker auto-reset in automated tests. */
  public injectNaNForCircuitBreakerTest(target: "mpm" | "tdse" | "both"): void {
    const nanBuf = new Float32Array([Number.NaN, Number.NaN, Number.NaN, Number.NaN]);
    if (target === "mpm" || target === "both") {
      this.gpu.queue.writeBuffer(this.mpmParticlesBuf, 0, nanBuf);
    }
    if (target === "tdse" || target === "both") {
      this.gpu.queue.writeBuffer(this.tdsePsiBufA, 0, nanBuf.subarray(0, 2));
    }
  }

  // ===========================================================================
  // Direct Rate-Distortion ASCII Pipeline (`OpticsPipeline`) Coupling Hooks
  // ===========================================================================

  /** `OpticsPipeline.afterVmInject` hook: injects brittle stone fracture wear into SceneCellOptics. */
  public encodeAfterVmInject(
    encoder: GPUCommandEncoder,
    sceneOpticsBuf: GPUBuffer,
    microWeight: number,
    polarity = this.currentPolarity,
  ): void {
    if (microWeight <= 1e-4) return;
    this.writeMpmUniform({ scaleWeight: microWeight, polarity });
    if (this.cachedSceneBuf !== sceneOpticsBuf || this.cachedMpmInjectGroup === null) {
      this.cachedSceneBuf = sceneOpticsBuf;
      this.cachedMpmInjectGroup = this.gpu.createBindGroup({
        layout: this.mpmInjectSceneBgl,
        entries: [
          { binding: 0, resource: { buffer: this.mpmUniformBuf } },
          { binding: 8, resource: this.mpmFieldView },
          { binding: 9, resource: this.mpmMaterialView },
          { binding: 11, resource: { buffer: sceneOpticsBuf } },
        ],
      });
    }
    const pass = encoder.beginComputePass();
    pass.setPipeline(this.mpmInjectScenePipeline);
    pass.setBindGroup(0, this.cachedMpmInjectGroup);
    pass.dispatchWorkgroups(SCREEN_COLS / 8, SCREEN_ROWS / 8);
    pass.end();
  }

  /**
   * `OpticsPipeline.beforeTonemap` hook: composites 8-band physical mineral spectra for BOTH
   * MLS-MPM (Pine-Soot Ink + Xuan flying-white + fractured Gold/Cinnabar stone) and
   * TDSE (|psi|^2 density + arg(psi) Azurite/Cinnabar phase dispersion) weighted by ScaleRenormalizer.
   */
  public encodeBeforeTonemap(
    encoder: GPUCommandEncoder,
    radianceSpectralBuf: GPUBuffer,
    microWeight: number,
    planckWeight: number,
    polarity = this.currentPolarity,
  ): void {
    if (microWeight <= 1e-4 && planckWeight <= 1e-4) return;

    if (this.cachedRadianceBuf !== radianceSpectralBuf) {
      this.cachedRadianceBuf = radianceSpectralBuf;
      this.cachedMpmCompositeGroup = this.gpu.createBindGroup({
        layout: this.mpmCompositeOpticsBgl,
        entries: [
          { binding: 0, resource: { buffer: this.mpmUniformBuf } },
          { binding: 8, resource: this.mpmFieldView },
          { binding: 9, resource: this.mpmMaterialView },
          { binding: 10, resource: { buffer: radianceSpectralBuf } },
        ],
      });
      this.cachedTdseCompositeGroup = this.gpu.createBindGroup({
        layout: this.tdseCompositeOpticsBgl,
        entries: [
          { binding: 0, resource: { buffer: this.tdseUniformBuf } },
          { binding: 7, resource: this.tdseFieldView },
          { binding: 8, resource: { buffer: radianceSpectralBuf } },
        ],
      });
    }

    const wx = OPTICS_FIELD_WIDTH / 16;
    const wy = OPTICS_FIELD_HEIGHT / 8;

    if (microWeight > 1e-4 && this.cachedMpmCompositeGroup !== null) {
      this.writeMpmUniform({ scaleWeight: microWeight, polarity });
      const pass = encoder.beginComputePass();
      pass.setPipeline(this.mpmCompositeOpticsPipeline);
      pass.setBindGroup(0, this.cachedMpmCompositeGroup);
      pass.dispatchWorkgroups(wx, wy);
      pass.end();
    }

    if (planckWeight > 1e-4 && this.cachedTdseCompositeGroup !== null) {
      this.writeTdseUniform({ scaleWeight: planckWeight, polarity });
      const pass = encoder.beginComputePass();
      pass.setPipeline(this.tdseCompositeOpticsPipeline);
      pass.setBindGroup(0, this.cachedTdseCompositeGroup);
      pass.dispatchWorkgroups(wx, wy);
      pass.end();
    }
  }

  /**
   * `OpticsPipeline.afterRdQuantize` hook: directly steers rate-distortion ASCII glyph selection
   * using MPM maximum principal stress orientation and TDSE complex phase tilt arg(psi).
   */
  public encodeAfterRdQuantize(
    encoder: GPUCommandEncoder,
    quantizedBuf: GPUBuffer,
    glyphBucketsBuf: GPUBuffer,
    glyphFastBuf: GPUBuffer,
    microWeight: number,
    planckWeight: number,
  ): void {
    if (microWeight <= 0.15 && planckWeight <= 0.15) return;

    if (this.cachedQuantizedBuf !== quantizedBuf) {
      this.cachedQuantizedBuf = quantizedBuf;
      this.cachedMpmSteerGroup = this.gpu.createBindGroup({
        layout: this.mpmSteerRdBgl,
        entries: [
          { binding: 0, resource: { buffer: this.mpmUniformBuf } },
          { binding: 8, resource: this.mpmFieldView },
          { binding: 9, resource: this.mpmMaterialView },
          { binding: 12, resource: { buffer: quantizedBuf } },
          { binding: 13, resource: { buffer: glyphBucketsBuf } },
          { binding: 14, resource: { buffer: glyphFastBuf } },
        ],
      });
      this.cachedTdseSteerGroup = this.gpu.createBindGroup({
        layout: this.tdseSteerRdBgl,
        entries: [
          { binding: 0, resource: { buffer: this.tdseUniformBuf } },
          { binding: 7, resource: this.tdseFieldView },
          { binding: 9, resource: { buffer: quantizedBuf } },
          { binding: 10, resource: { buffer: glyphBucketsBuf } },
          { binding: 11, resource: { buffer: glyphFastBuf } },
        ],
      });
    }

    const pass = encoder.beginComputePass();
    if (microWeight > 0.15 && this.cachedMpmSteerGroup !== null) {
      pass.setPipeline(this.mpmSteerRdPipeline);
      pass.setBindGroup(0, this.cachedMpmSteerGroup);
      pass.dispatchWorkgroups(SCREEN_COLS / 8, SCREEN_ROWS / 8);
    }
    if (planckWeight > 0.15 && this.cachedTdseSteerGroup !== null) {
      pass.setPipeline(this.tdseSteerRdPipeline);
      pass.setBindGroup(0, this.cachedTdseSteerGroup);
      pass.dispatchWorkgroups(SCREEN_COLS / 8, SCREEN_ROWS / 8);
    }
    pass.end();
  }

  public get mpmFieldTextureView(): GPUTextureView {
    return this.mpmFieldView;
  }

  public get mpmMaterialTextureView(): GPUTextureView {
    return this.mpmMaterialView;
  }

  public get tdsePsiBuffer(): GPUBuffer {
    return this.tdsePsiBufA;
  }

  public get tdseFieldTextureView(): GPUTextureView {
    return this.tdseFieldView;
  }

  public getPcgState(): readonly [bigint, bigint] {
    return this.rng.getState();
  }

  public getStepCounts(): { readonly mpm: number; readonly tdse: number; readonly collapseSeq: number } {
    return { mpm: this.mpmStepIndex, tdse: this.tdseStepIndex, collapseSeq: this.collapseSeq };
  }

  public exportDeterministicState(): ContinuumQuantumState {
    const [s, inc] = this.rng.getState();
    return {
      pcgStateHex: s.toString(16),
      pcgIncHex: inc.toString(16),
      mpmStepIndex: this.mpmStepIndex,
      tdseStepIndex: this.tdseStepIndex,
      collapseSeq: this.collapseSeq,
      lastSeenVmMeasureEvents: this.lastSeenVmMeasureEvents.toString(),
      collapseLog: this.collapseLog.map((c) => ({ ...c })),
    };
  }

  public async restoreDeterministicState(
    state: ContinuumQuantumState,
    vmRam: Uint16Array,
  ): Promise<void> {
    if (this.disposed) throw new Error("ContinuumQuantumController has been disposed");
    this.initDualMaterialScene();
    this.initWavepacket();
    this.syncFromVm({ ram: vmRam, updateWalls: true });
    this.rng = new Pcg64(TIANYUAN_SEED);
    this.collapseLog.length = 0;
    this.collapseSeq = 0;
    for (const c of state.collapseLog) {
      await this.triggerMeasurement(c.targetX, c.targetY, c.regionRadius, c.collapseSigma);
    }
    this.rng = Pcg64.restore(BigInt(`0x${state.pcgStateHex}`), BigInt(`0x${state.pcgIncHex}`));
    this.mpmStepIndex = state.mpmStepIndex >>> 0;
    this.tdseStepIndex = state.tdseStepIndex >>> 0;
    this.collapseSeq = state.collapseSeq >>> 0;
    this.lastSeenVmMeasureEvents = BigInt(state.lastSeenVmMeasureEvents);
  }

  public restorePcgAndSteps(
    pcgState: bigint,
    pcgInc: bigint,
    mpmStepIndex: number,
    tdseStepIndex: number,
    collapseSeq: number,
  ): void {
    this.rng = Pcg64.restore(pcgState, pcgInc);
    this.mpmStepIndex = mpmStepIndex >>> 0;
    this.tdseStepIndex = tdseStepIndex >>> 0;
    this.collapseSeq = collapseSeq >>> 0;
  }

  public dispose(): void {
    if (this.disposed) return;
    for (const tex of [this.mpmFieldTex, this.mpmMaterialTex, this.tdseFieldTex]) {
      tex.destroy();
    }
    for (const buf of [
      this.vmRamBuf,
      this.mpmParticlesBuf,
      this.mpmResetParticlesBuf,
      this.mpmGridHotBuf,
      this.mpmGridAuxBuf,
      this.mpmGridResolvedBuf,
      this.mpmTileMetaBuf,
      this.mpmSortedPidBuf,
      this.mpmStatsBuf,
      this.mpmStatsReadbackBuf,
      this.mpmUniformBuf,
      this.tdsePsiBufA,
      this.tdsePsiBufB,
      this.tdseResetPsiBuf,
      this.tdsePotentialBuf,
      this.fftTwiddleBuf,
      this.tdseRowScratchBuf,
      this.tdseCollapseStateBuf,
      this.tdseCollapseReadbackBuf,
      this.tdsePsiReadbackBuf,
      this.tdseUniformBuf,
      this.fftUniformBuf,
      this.queryResolveBuf,
      this.queryReadbackBuf,
    ]) {
      buf?.destroy();
    }
    this.querySet?.destroy();
    this.device.ledger.release("r06-continuum-quantum-textures");
    this.device.ledger.release("r06-continuum-quantum-buffers");
    this.disposed = true;
  }
}

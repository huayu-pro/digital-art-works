import {
  ADDRESS_SPACE_WORDS,
  GEODESIC_PROBE_RESULT_BYTES,
  OPTICS_FIELD_HEIGHT,
  OPTICS_FIELD_WIDTH,
  SCHWARZSCHILD_RK4_STEPS,
  SCHWARZSCHILD_UNIFORM_BYTES,
  SCREEN_COLS,
  SCREEN_ROWS,
  SO4_UNIFORM_BYTES,
  STAR_BIN_TOTAL,
  STAR_GPU_RECORD_BYTES,
  So4Shape,
  SpatialMaterial,
  TWENTY_EIGHT_XIU_COUNT,
} from "@tianyuan/shared-abi";
import type { OpticsDevice } from "@tianyuan/gpu-optics";
import type { GpuStarFieldBuffers } from "@tianyuan/sim-wasm";
import { ScaleRenormalizer } from "./ScaleRenormalizer.ts";
import so4PolychoronWgsl from "./shaders/so4_polychoron.wgsl?raw";
import schwarzschildLensingWgsl from "./shaders/schwarzschild_lensing.wgsl?raw";

export function physicsShaderSource(name: "so4_polychoron.wgsl" | "schwarzschild_lensing.wgsl"): string {
  return name === "so4_polychoron.wgsl" ? so4PolychoronWgsl : schwarzschildLensingWgsl;
}

async function compileCheckedShader(gpu: GPUDevice, code: string, label: string): Promise<GPUShaderModule> {
  const module = gpu.createShaderModule({ code, label });
  const info = await module.getCompilationInfo();
  const problems = info.messages.filter((m) => m.type !== "info");
  if (problems.length > 0) {
    throw new Error(`${label} WGSL compilation failed:\n${problems.map((m) => `${m.type}: ${m.message}`).join("\n")}`);
  }
  return module;
}

export interface MacroSpacePipelineOptions {
  readonly width4k?: number;
  readonly height4k?: number;
  readonly fieldWidth?: number;
  readonly fieldHeight?: number;
  readonly enableReadback?: boolean;
  readonly maxGeodesicProbes?: number;
}

export interface So4RenderParams {
  readonly ram: Uint16Array;
  readonly shape?: So4Shape;
  readonly projectionBlend?: number;
  readonly radius?: number;
  readonly tubeRadius?: number;
  readonly stereoRadius?: number;
  readonly cameraPos?: readonly [number, number, number];
  readonly cameraTarget?: readonly [number, number, number];
  readonly offAxisFrustum?: boolean;
  readonly fovYRad?: number;
  readonly omegaTimeScale?: number;
  readonly wSliceBias?: number;
  readonly primaryMaterial?: SpatialMaterial;
  readonly accentMaterial?: SpatialMaterial;
  readonly emissionGain?: number;
  readonly polarity?: number;
  readonly scaleWeight?: number;
  readonly timeSec?: number;
}

export interface LensingRenderParams {
  readonly rs?: number;
  readonly observerR?: number;
  readonly fovYRad?: number;
  readonly scaleWeight?: number;
  readonly exposure?: number;
  readonly lstRad?: number;
  readonly obsLatRad?: number;
  readonly obliquityRad?: number;
  readonly polarity?: number;
  readonly gridIntensity?: number;
  readonly starGain?: number;
  readonly photonRingGain?: number;
  readonly timeSec?: number;
  readonly cameraForward?: readonly [number, number, number];
  readonly cameraRight?: readonly [number, number, number];
  readonly cameraUp?: readonly [number, number, number];
  readonly bhDir?: readonly [number, number, number];
}

export interface GeodesicBatchOutput {
  readonly impactB: Float32Array;
  readonly deflectionRad: Float32Array;
  readonly minROverRs: Float32Array;
  readonly status: Uint32Array;
}

export interface Macro4kTimings {
  readonly so4Ms: number;
  readonly lensingMs: number;
}

const DEFAULT_RK4_H_MIN = 0.11;
const DEFAULT_RK4_H_MAX = 0.52;
const DEFAULT_ESCAPE_U = 1.0e-5;
const MAX_STAR_CAPACITY = 1024;
const MAX_STAR_INDEX_CAPACITY = 8192;
const SKY_BAKE_WIDTH = 2048;
const SKY_BAKE_HEIGHT = 1024;

/**
 * WebGPU compute orchestrator for Round 05:
 * - `so4_polychoron.wgsl` (4D SO(4) Tesseract / 24-Cell / Clifford Torus + OpticsPipeline injection)
 * - `schwarzschild_lensing.wgsl` (64-step RK4 Schwarzschild geodesic lensing + 28 Mansions / Su Song grid)
 * - `ScaleRenormalizer` continuous 12-decade blending (`[-6.0, +6.0]`)
 * - Hardware `timestamp-query` 4K (`3840x2160`) profiling and GPU/CPU geodesic cross-check batch runner
 */
export class MacroSpacePipeline {
  public readonly width4k: number;
  public readonly height4k: number;
  public readonly fieldWidth: number;
  public readonly fieldHeight: number;
  public readonly renormalizer: ScaleRenormalizer;

  private readonly device: OpticsDevice;
  private readonly gpu: GPUDevice;
  private readonly maxGeodesicProbes: number;
  private readonly enableReadback: boolean;

  private readonly vmRamBuf: GPUBuffer;
  private readonly so4UniformBuf: GPUBuffer;
  private readonly lensingUniformBuf: GPUBuffer;
  private readonly xiuBoundaryUniformBuf: GPUBuffer;
  private readonly starRecordsBuf: GPUBuffer;
  private readonly starBinsBuf: GPUBuffer;
  private readonly starIndicesBuf: GPUBuffer;
  private readonly fieldSpectralBuf: GPUBuffer;
  private readonly probeInBuf: GPUBuffer;
  private readonly probeOutBuf: GPUBuffer;
  private readonly probeReadbackBuf: GPUBuffer;
  private readonly fieldReadbackBuf: GPUBuffer | null;

  private readonly gbufferTex: GPUTexture;
  private readonly gbufferView: GPUTextureView;
  private readonly celestialSkyTex: GPUTexture;
  private readonly celestialSkyView: GPUTextureView;
  private readonly skySampler: GPUSampler;
  private readonly so4Color4kTex: GPUTexture;
  private readonly so4Color4kView: GPUTextureView;
  private readonly lensingColor4kTex: GPUTexture;
  private readonly lensingColor4kView: GPUTextureView;

  private readonly so4FieldPipeline: GPUComputePipeline;
  private readonly so4InjectPipeline: GPUComputePipeline;
  private readonly so4InjectBgl: GPUBindGroupLayout;
  private readonly so44kPipeline: GPUComputePipeline;
  private readonly skyBakePipeline: GPUComputePipeline;
  private readonly lensingFieldPipeline: GPUComputePipeline;
  private readonly lensing4kPipeline: GPUComputePipeline;
  private readonly geodesicVerifyPipeline: GPUComputePipeline;

  private readonly so4FieldGroup: GPUBindGroup;
  private readonly so44kGroup: GPUBindGroup;
  private readonly skyBakeGroup: GPUBindGroup;
  private readonly lensingFieldGroup: GPUBindGroup;
  private readonly lensing4kGroup: GPUBindGroup;
  private readonly geodesicVerifyGroup: GPUBindGroup;

  private readonly querySet: GPUQuerySet | null;
  private readonly queryResolveBuf: GPUBuffer | null;
  private readonly queryReadbackBuf: GPUBuffer | null;

  private readonly so4Staging = new ArrayBuffer(SO4_UNIFORM_BYTES);
  private readonly so4View = new DataView(this.so4Staging);
  private readonly lensingStaging = new ArrayBuffer(SCHWARZSCHILD_UNIFORM_BYTES);
  private readonly lensingView = new DataView(this.lensingStaging);
  private readonly xiuStaging = new Float32Array(TWENTY_EIGHT_XIU_COUNT);

  private uploadedStarCount = 0;
  private disposed = false;

  public static async create(
    device: OpticsDevice,
    options: MacroSpacePipelineOptions = {},
  ): Promise<MacroSpacePipeline> {
    const gpu = device.gpu;
    if (gpu === null) throw new Error("MacroSpacePipeline requires a WebGPU device");
    const [so4Mod, lensingMod] = await Promise.all([
      compileCheckedShader(gpu, so4PolychoronWgsl, "so4_polychoron.wgsl"),
      compileCheckedShader(gpu, schwarzschildLensingWgsl, "schwarzschild_lensing.wgsl"),
    ]);
    return new MacroSpacePipeline(device, options, so4Mod, lensingMod);
  }

  private constructor(
    device: OpticsDevice,
    options: MacroSpacePipelineOptions,
    so4Mod: GPUShaderModule,
    lensingMod: GPUShaderModule,
  ) {
    const gpu = device.gpu;
    if (gpu === null) throw new Error("MacroSpacePipeline requires a WebGPU device");
    this.device = device;
    this.gpu = gpu;
    this.width4k = options.width4k ?? 3840;
    this.height4k = options.height4k ?? 2160;
    this.fieldWidth = options.fieldWidth ?? OPTICS_FIELD_WIDTH;
    this.fieldHeight = options.fieldHeight ?? OPTICS_FIELD_HEIGHT;
    this.maxGeodesicProbes = options.maxGeodesicProbes ?? 2048;
    this.enableReadback = options.enableReadback ?? false;
    this.renormalizer = new ScaleRenormalizer({ initialLog10Scale: 0.0 });

    const fieldPixels = this.fieldWidth * this.fieldHeight;

    // Buffers
    this.vmRamBuf = gpu.createBuffer({
      size: ADDRESS_SPACE_WORDS * 2,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.so4UniformBuf = gpu.createBuffer({
      size: SO4_UNIFORM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.lensingUniformBuf = gpu.createBuffer({
      size: SCHWARZSCHILD_UNIFORM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.xiuBoundaryUniformBuf = gpu.createBuffer({
      size: TWENTY_EIGHT_XIU_COUNT * 4,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.starRecordsBuf = gpu.createBuffer({
      size: MAX_STAR_CAPACITY * STAR_GPU_RECORD_BYTES,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.starBinsBuf = gpu.createBuffer({
      size: STAR_BIN_TOTAL * 8,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.starIndicesBuf = gpu.createBuffer({
      size: MAX_STAR_INDEX_CAPACITY * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.fieldSpectralBuf = gpu.createBuffer({
      size: fieldPixels * 16,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    });
    this.probeInBuf = gpu.createBuffer({
      size: this.maxGeodesicProbes * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.probeOutBuf = gpu.createBuffer({
      size: this.maxGeodesicProbes * GEODESIC_PROBE_RESULT_BYTES,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
    });
    this.probeReadbackBuf = gpu.createBuffer({
      size: this.maxGeodesicProbes * GEODESIC_PROBE_RESULT_BYTES,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
    this.fieldReadbackBuf = this.enableReadback
      ? gpu.createBuffer({
          size: fieldPixels * 16,
          usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
        })
      : null;

    // Textures
    this.gbufferTex = gpu.createTexture({
      size: [this.fieldWidth, this.fieldHeight],
      format: "rgba16float",
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.gbufferView = this.gbufferTex.createView();

    this.celestialSkyTex = gpu.createTexture({
      size: [SKY_BAKE_WIDTH, SKY_BAKE_HEIGHT],
      format: "rgba16float",
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.celestialSkyView = this.celestialSkyTex.createView();
    this.skySampler = gpu.createSampler({
      addressModeU: "repeat",
      addressModeV: "clamp-to-edge",
      minFilter: "linear",
      magFilter: "linear",
    });

    this.so4Color4kTex = gpu.createTexture({
      size: [this.width4k, this.height4k],
      format: "rgba8unorm",
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC,
    });
    this.so4Color4kView = this.so4Color4kTex.createView();

    this.lensingColor4kTex = gpu.createTexture({
      size: [this.width4k, this.height4k],
      format: "rgba8unorm",
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC,
    });
    this.lensingColor4kView = this.lensingColor4kTex.createView();

    // Explicit BindGroupLayouts (zero buffer aliasing across passes)
    const so4FieldBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, storageTexture: { access: "write-only", format: "rgba16float" } },
      ],
    });
    this.so4FieldPipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [so4FieldBgl] }),
      compute: { module: so4Mod, entryPoint: "render_so4_field" },
    });
    this.so4FieldGroup = gpu.createBindGroup({
      layout: so4FieldBgl,
      entries: [
        { binding: 0, resource: { buffer: this.vmRamBuf } },
        { binding: 1, resource: { buffer: this.so4UniformBuf } },
        { binding: 2, resource: { buffer: this.fieldSpectralBuf } },
        { binding: 3, resource: this.gbufferView },
      ],
    });

    this.so4InjectBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 6, visibility: GPUShaderStage.COMPUTE, texture: { sampleType: "unfilterable-float" } },
      ],
    });
    this.so4InjectPipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [this.so4InjectBgl] }),
      compute: { module: so4Mod, entryPoint: "inject_so4_into_optics" },
    });

    const so44kBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, storageTexture: { access: "write-only", format: "rgba8unorm" } },
      ],
    });
    this.so44kPipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [so44kBgl] }),
      compute: { module: so4Mod, entryPoint: "render_so4_4k" },
    });
    this.so44kGroup = gpu.createBindGroup({
      layout: so44kBgl,
      entries: [
        { binding: 0, resource: { buffer: this.vmRamBuf } },
        { binding: 1, resource: { buffer: this.so4UniformBuf } },
        { binding: 4, resource: this.so4Color4kView },
      ],
    });

    const lensingFieldBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
      ],
    });
    this.lensingFieldPipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [lensingFieldBgl] }),
      compute: { module: lensingMod, entryPoint: "render_lensing_field" },
    });
    this.lensingFieldGroup = gpu.createBindGroup({
      layout: lensingFieldBgl,
      entries: [
        { binding: 0, resource: { buffer: this.lensingUniformBuf } },
        { binding: 1, resource: { buffer: this.starRecordsBuf } },
        { binding: 2, resource: { buffer: this.starBinsBuf } },
        { binding: 3, resource: { buffer: this.starIndicesBuf } },
        { binding: 4, resource: { buffer: this.xiuBoundaryUniformBuf } },
        { binding: 5, resource: { buffer: this.fieldSpectralBuf } },
      ],
    });

    const skyBakeBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
        { binding: 9, visibility: GPUShaderStage.COMPUTE, storageTexture: { access: "write-only", format: "rgba16float" } },
      ],
    });
    this.skyBakePipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [skyBakeBgl] }),
      compute: { module: lensingMod, entryPoint: "bake_celestial_sky" },
    });
    this.skyBakeGroup = gpu.createBindGroup({
      layout: skyBakeBgl,
      entries: [
        { binding: 0, resource: { buffer: this.lensingUniformBuf } },
        { binding: 1, resource: { buffer: this.starRecordsBuf } },
        { binding: 2, resource: { buffer: this.starBinsBuf } },
        { binding: 3, resource: { buffer: this.starIndicesBuf } },
        { binding: 4, resource: { buffer: this.xiuBoundaryUniformBuf } },
        { binding: 9, resource: this.celestialSkyView },
      ],
    });

    const lensing4kBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
        { binding: 6, visibility: GPUShaderStage.COMPUTE, storageTexture: { access: "write-only", format: "rgba8unorm" } },
        { binding: 10, visibility: GPUShaderStage.COMPUTE, texture: { sampleType: "float" } },
        { binding: 11, visibility: GPUShaderStage.COMPUTE, sampler: { type: "filtering" } },
      ],
    });
    this.lensing4kPipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [lensing4kBgl] }),
      compute: { module: lensingMod, entryPoint: "render_lensing_4k" },
    });
    this.lensing4kGroup = gpu.createBindGroup({
      layout: lensing4kBgl,
      entries: [
        { binding: 0, resource: { buffer: this.lensingUniformBuf } },
        { binding: 6, resource: this.lensingColor4kView },
        { binding: 10, resource: this.celestialSkyView },
        { binding: 11, resource: this.skySampler },
      ],
    });

    const geodesicVerifyBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
        { binding: 7, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 8, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
      ],
    });
    this.geodesicVerifyPipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [geodesicVerifyBgl] }),
      compute: { module: lensingMod, entryPoint: "verify_geodesic_batch" },
    });
    this.geodesicVerifyGroup = gpu.createBindGroup({
      layout: geodesicVerifyBgl,
      entries: [
        { binding: 0, resource: { buffer: this.lensingUniformBuf } },
        { binding: 7, resource: { buffer: this.probeInBuf } },
        { binding: 8, resource: { buffer: this.probeOutBuf } },
      ],
    });

    // Hardware timestamp queries (2 passes: SO(4) 4K [0,1], Schwarzschild 4K [2,3])
    this.querySet = device.capabilities.timestampQuery
      ? gpu.createQuerySet({ type: "timestamp", count: 4 })
      : null;
    this.queryResolveBuf =
      this.querySet === null
        ? null
        : gpu.createBuffer({
            size: 4 * 8,
            usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
          });
    this.queryReadbackBuf =
      this.querySet === null
        ? null
        : gpu.createBuffer({
            size: 4 * 8,
            usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
          });

    // Account all VRAM allocations strictly in VramLedger (320 MiB budget)
    device.ledger.reserve(
      "r05-macro-textures",
      fieldPixels * 8 + SKY_BAKE_WIDTH * SKY_BAKE_HEIGHT * 8 + this.width4k * this.height4k * 4 * 2,
      "texture",
    );
    device.ledger.reserve(
      "r05-macro-buffers",
      ADDRESS_SPACE_WORDS * 2 +
        SO4_UNIFORM_BYTES +
        SCHWARZSCHILD_UNIFORM_BYTES +
        TWENTY_EIGHT_XIU_COUNT * 4 +
        MAX_STAR_CAPACITY * STAR_GPU_RECORD_BYTES +
        STAR_BIN_TOTAL * 8 +
        MAX_STAR_INDEX_CAPACITY * 4 +
        fieldPixels * 16 * (this.enableReadback ? 2 : 1) +
        this.maxGeodesicProbes * (4 + GEODESIC_PROBE_RESULT_BYTES * 2),
      "buffer",
    );
  }

  public get spectralFieldBuffer(): GPUBuffer {
    return this.fieldSpectralBuf;
  }

  public get so44kTexture(): GPUTexture {
    return this.so4Color4kTex;
  }

  public get lensing4kTexture(): GPUTexture {
    return this.lensingColor4kTex;
  }

  /** Upload precessed J2000->Date Three Enclosures & 28 Mansions star bins from `@tianyuan/sim-wasm`. */
  public uploadStarField(field: GpuStarFieldBuffers): void {
    if (this.disposed) throw new Error("MacroSpacePipeline has been disposed");
    const starCount = Math.min(field.starCount, MAX_STAR_CAPACITY);
    const indexCount = Math.min(field.binIndicesU32.length, MAX_STAR_INDEX_CAPACITY);
    this.uploadedStarCount = starCount;

    this.gpu.queue.writeBuffer(
      this.starRecordsBuf,
      0,
      field.starsF32.buffer,
      field.starsF32.byteOffset,
      starCount * STAR_GPU_RECORD_BYTES,
    );
    this.gpu.queue.writeBuffer(
      this.starBinsBuf,
      0,
      field.binMetaU32.buffer,
      field.binMetaU32.byteOffset,
      STAR_BIN_TOTAL * 8,
    );
    if (indexCount > 0) {
      this.gpu.queue.writeBuffer(
        this.starIndicesBuf,
        0,
        field.binIndicesU32.buffer,
        field.binIndicesU32.byteOffset,
        indexCount * 4,
      );
    }
    this.xiuStaging.set(field.xiuRaRadF32.subarray(0, TWENTY_EIGHT_XIU_COUNT));
    this.gpu.queue.writeBuffer(this.xiuBoundaryUniformBuf, 0, this.xiuStaging);

    // Pre-bake 2048x1024 equirectangular HDR celestial sphere (407 precessed stars + Su Song 28-Xiu grid).
    this.writeLensingUniform(SKY_BAKE_WIDTH, SKY_BAKE_HEIGHT, {
      scaleWeight: 1.0,
      gridIntensity: 0.95,
      starGain: 3.8,
    });
    const encoder = this.gpu.createCommandEncoder();
    const bakePass = encoder.beginComputePass();
    bakePass.setPipeline(this.skyBakePipeline);
    bakePass.setBindGroup(0, this.skyBakeGroup);
    bakePass.dispatchWorkgroups(Math.ceil(SKY_BAKE_WIDTH / 16), Math.ceil(SKY_BAKE_HEIGHT / 8));
    bakePass.end();
    this.gpu.queue.submit([encoder.finish()]);
  }

  private writeSo4Uniform(width: number, height: number, params: So4RenderParams): void {
    const state = this.renormalizer.snapshot();
    const v = this.so4View;
    const cam = params.cameraPos ?? [0.0, 0.35, 3.6];
    const tgt = params.cameraTarget ?? [0.0, 0.0, 0.0];

    v.setUint32(0, width, true);
    v.setUint32(4, height, true);
    v.setUint32(8, params.shape ?? So4Shape.CELL_24, true);
    v.setUint32(12, params.offAxisFrustum ? 1 : 0, true);

    v.setFloat32(16, state.so4Angles[0] ?? 0, true);
    v.setFloat32(20, state.so4Angles[1] ?? 0, true);
    v.setFloat32(24, state.so4Angles[2] ?? 0, true);
    v.setFloat32(28, state.so4Angles[3] ?? 0, true);

    v.setFloat32(32, state.so4Angles[4] ?? 0, true);
    v.setFloat32(36, state.so4Angles[5] ?? 0, true);
    v.setFloat32(40, params.omegaTimeScale ?? 1.0, true);
    v.setFloat32(44, params.wSliceBias ?? 0.0, true);

    v.setFloat32(48, params.radius ?? 1.18, true);
    v.setFloat32(52, params.tubeRadius ?? 0.036, true);
    v.setFloat32(56, params.stereoRadius ?? 1.85, true);
    v.setFloat32(60, params.projectionBlend ?? state.so4ProjectionBlend, true);

    v.setFloat32(64, cam[0], true);
    v.setFloat32(68, cam[1], true);
    v.setFloat32(72, cam[2], true);
    v.setFloat32(76, params.fovYRad ?? 0.85, true);

    v.setFloat32(80, tgt[0], true);
    v.setFloat32(84, tgt[1], true);
    v.setFloat32(88, tgt[2], true);
    v.setFloat32(92, params.scaleWeight ?? Math.max(0.001, state.weights.meso), true);

    v.setFloat32(96, state.logC, true);
    v.setFloat32(100, state.zFar, true);
    v.setFloat32(104, state.invLogDenom, true);
    v.setFloat32(108, params.polarity ?? 0.0, true);

    v.setFloat32(112, params.primaryMaterial ?? SpatialMaterial.GOLD_LEAF_AU, true);
    v.setFloat32(116, params.accentMaterial ?? SpatialMaterial.CINNABAR_HGS, true);
    v.setFloat32(120, params.emissionGain ?? 2.4, true);
    v.setFloat32(124, params.timeSec ?? 0.0, true);

    this.gpu.queue.writeBuffer(this.so4UniformBuf, 0, this.so4Staging);
    this.gpu.queue.writeBuffer(
      this.vmRamBuf,
      0,
      params.ram.buffer,
      params.ram.byteOffset,
      Math.min(params.ram.byteLength, ADDRESS_SPACE_WORDS * 2),
    );
  }

  private writeLensingUniform(width: number, height: number, params: LensingRenderParams): void {
    const state = this.renormalizer.snapshot();
    const v = this.lensingView;
    const rs = params.rs ?? state.rsEffective;
    const rObs = params.observerR ?? state.observerREffective;
    const fwd = params.cameraForward ?? [0.0, 0.0, 1.0];
    const right = params.cameraRight ?? [1.0, 0.0, 0.0];
    const up = params.cameraUp ?? [0.0, 1.0, 0.0];
    const bh = params.bhDir ?? [0.0, 0.0, 1.0];

    v.setUint32(0, width, true);
    v.setUint32(4, height, true);
    v.setUint32(8, this.uploadedStarCount, true);
    v.setUint32(12, SCHWARZSCHILD_RK4_STEPS, true);

    v.setFloat32(16, rs, true);
    v.setFloat32(20, rObs, true);
    v.setFloat32(24, params.fovYRad ?? 0.92, true);
    v.setFloat32(28, params.scaleWeight ?? Math.max(0.001, state.weights.macro), true);

    v.setFloat32(32, fwd[0], true);
    v.setFloat32(36, fwd[1], true);
    v.setFloat32(40, fwd[2], true);
    v.setFloat32(44, params.exposure ?? 1.25, true);

    v.setFloat32(48, right[0], true);
    v.setFloat32(52, right[1], true);
    v.setFloat32(56, right[2], true);
    v.setFloat32(60, width / Math.max(1, height), true);

    v.setFloat32(64, up[0], true);
    v.setFloat32(68, up[1], true);
    v.setFloat32(72, up[2], true);
    v.setFloat32(76, params.timeSec ?? 0.0, true);

    v.setFloat32(80, bh[0], true);
    v.setFloat32(84, bh[1], true);
    v.setFloat32(88, bh[2], true);
    v.setFloat32(92, rObs, true);

    v.setFloat32(96, params.lstRad ?? 0.0, true);
    v.setFloat32(100, params.obsLatRad ?? 0.696459, true);
    v.setFloat32(104, params.obliquityRad ?? 0.409093, true);
    v.setFloat32(108, params.polarity ?? 0.0, true);

    v.setFloat32(112, params.gridIntensity ?? 0.95, true);
    v.setFloat32(116, params.starGain ?? 3.8, true);
    v.setFloat32(120, state.logC, true);
    v.setFloat32(124, state.invLogDenom, true);

    v.setFloat32(128, DEFAULT_RK4_H_MIN, true);
    v.setFloat32(132, DEFAULT_RK4_H_MAX, true);
    v.setFloat32(136, DEFAULT_ESCAPE_U, true);
    v.setFloat32(140, params.photonRingGain ?? 1.85, true);

    this.gpu.queue.writeBuffer(this.lensingUniformBuf, 0, this.lensingStaging);
  }

  /**
   * Encode continuous cross-scale 8-band spectral field rendering (driven by `ScaleRenormalizer`)
   * and optionally inject 4D SO(4) geometry directly into Round 02-03 `OpticsPipeline`'s
   * `scene_optics` buffer so Radiance Cascades & RD-ASCII couple physically.
   */
  public encodeScaleFieldPasses(
    encoder: GPUCommandEncoder,
    so4Params: So4RenderParams,
    lensingParams: LensingRenderParams,
    targetSceneOpticsBuf?: GPUBuffer,
  ): void {
    const state = this.renormalizer.snapshot();
    const wx = Math.ceil(this.fieldWidth / 16);
    const wy = Math.ceil(this.fieldHeight / 8);

    if (state.weights.meso > 1e-4) {
      this.writeSo4Uniform(this.fieldWidth, this.fieldHeight, {
        ...so4Params,
        scaleWeight: state.weights.meso,
      });
      const pSo4 = encoder.beginComputePass();
      pSo4.setPipeline(this.so4FieldPipeline);
      pSo4.setBindGroup(0, this.so4FieldGroup);
      pSo4.dispatchWorkgroups(wx, wy);
      pSo4.end();

      if (targetSceneOpticsBuf !== undefined) {
        const injectGroup = this.gpu.createBindGroup({
          layout: this.so4InjectBgl,
          entries: [
            { binding: 1, resource: { buffer: this.so4UniformBuf } },
            { binding: 2, resource: { buffer: this.fieldSpectralBuf } },
            { binding: 5, resource: { buffer: targetSceneOpticsBuf } },
            { binding: 6, resource: this.gbufferView },
          ],
        });
        const pInject = encoder.beginComputePass();
        pInject.setPipeline(this.so4InjectPipeline);
        pInject.setBindGroup(0, injectGroup);
        pInject.dispatchWorkgroups(SCREEN_COLS / 8, SCREEN_ROWS / 8);
        pInject.end();
      }
    }

    if (state.weights.macro > 1e-4) {
      this.writeLensingUniform(this.fieldWidth, this.fieldHeight, {
        ...lensingParams,
        scaleWeight: state.weights.macro,
      });
      const pLens = encoder.beginComputePass();
      pLens.setPipeline(this.lensingFieldPipeline);
      pLens.setBindGroup(0, this.lensingFieldGroup);
      pLens.dispatchWorkgroups(wx, wy);
      pLens.end();
    }
  }

  /**
   * Round 02-03 `OpticsPipeline.beforeTonemap` hook: seamlessly blends Schwarzschild-lensed
   * 8-band celestial radiance into `OpticsPipeline`'s `radiance_spectral` buffer so the curved
   * 28-Mansion sky and Su Song equatorial grid pass directly into CIE Tonemap & RD-ASCII.
   */
  public encodeMacroCompositeIntoOptics(
    encoder: GPUCommandEncoder,
    radianceSpectralBuf: GPUBuffer,
    lensingParams: LensingRenderParams,
  ): void {
    const state = this.renormalizer.snapshot();
    if (state.weights.macro <= 1e-4) return;
    const fieldBytes = this.fieldWidth * this.fieldHeight * 16;
    const wx = Math.ceil(this.fieldWidth / 16);
    const wy = Math.ceil(this.fieldHeight / 8);

    if (state.weights.macro < 0.999) {
      encoder.copyBufferToBuffer(radianceSpectralBuf, 0, this.fieldSpectralBuf, 0, fieldBytes);
    }
    this.writeLensingUniform(this.fieldWidth, this.fieldHeight, {
      ...lensingParams,
      scaleWeight: state.weights.macro,
    });
    const pLens = encoder.beginComputePass();
    pLens.setPipeline(this.lensingFieldPipeline);
    pLens.setBindGroup(0, this.lensingFieldGroup);
    pLens.dispatchWorkgroups(wx, wy);
    pLens.end();
    encoder.copyBufferToBuffer(this.fieldSpectralBuf, 0, radianceSpectralBuf, 0, fieldBytes);
  }

  /** Render continuous scale-blended 8-band spectral field and read back packed f16 energy (for tests). */
  public async renderScaleFieldAndReadMeanLuma(
    so4Params: So4RenderParams,
    lensingParams: LensingRenderParams,
  ): Promise<number> {
    if (!this.enableReadback || this.fieldReadbackBuf === null) {
      throw new Error("MacroSpacePipeline created without enableReadback");
    }
    const encoder = this.gpu.createCommandEncoder();
    this.encodeScaleFieldPasses(encoder, so4Params, lensingParams);
    encoder.copyBufferToBuffer(
      this.fieldSpectralBuf,
      0,
      this.fieldReadbackBuf,
      0,
      this.fieldWidth * this.fieldHeight * 16,
    );
    this.gpu.queue.submit([encoder.finish()]);
    await this.gpu.queue.onSubmittedWorkDone();

    await this.fieldReadbackBuf.mapAsync(GPUMapMode.READ);
    const words = new Uint16Array(this.fieldReadbackBuf.getMappedRange());
    let sum = 0;
    const step = 8;
    const pixels = this.fieldWidth * this.fieldHeight;
    for (let i = 0; i < pixels; i += step) {
      const base = i * 8;
      sum +=
        decodeFloat16(words[base + 2] ?? 0) +
        decodeFloat16(words[base + 3] ?? 0) +
        decodeFloat16(words[base + 4] ?? 0) +
        decodeFloat16(words[base + 5] ?? 0);
    }
    this.fieldReadbackBuf.unmap();
    return sum / (pixels / step);
  }

  /**
   * Dispatch BOTH `so4_polychoron` (render_so4_4k) AND `schwarzschild_lensing` (render_lensing_4k)
   * at full native 4K (`3840x2160`) with independent hardware GPU `timestamp-query` brackets.
   */
  public async render4kPair(
    so4Params: So4RenderParams,
    lensingParams: LensingRenderParams,
  ): Promise<Macro4kTimings | null> {
    if (this.disposed) throw new Error("MacroSpacePipeline has been disposed");
    this.writeSo4Uniform(this.width4k, this.height4k, { ...so4Params, scaleWeight: 1.0 });
    this.writeLensingUniform(this.width4k, this.height4k, { ...lensingParams, scaleWeight: 1.0 });

    const encoder = this.gpu.createCommandEncoder();
    const wx = Math.ceil(this.width4k / 16);
    const wy = Math.ceil(this.height4k / 8);

    const pSo4 = encoder.beginComputePass(
      this.querySet === null
        ? {}
        : { timestampWrites: { querySet: this.querySet, beginningOfPassWriteIndex: 0, endOfPassWriteIndex: 1 } },
    );
    pSo4.setPipeline(this.so44kPipeline);
    pSo4.setBindGroup(0, this.so44kGroup);
    pSo4.dispatchWorkgroups(wx, wy);
    pSo4.end();

    const pLens = encoder.beginComputePass(
      this.querySet === null
        ? {}
        : { timestampWrites: { querySet: this.querySet, beginningOfPassWriteIndex: 2, endOfPassWriteIndex: 3 } },
    );
    pLens.setPipeline(this.lensing4kPipeline);
    pLens.setBindGroup(0, this.lensing4kGroup);
    pLens.dispatchWorkgroups(wx, wy);
    pLens.end();

    if (this.querySet !== null && this.queryResolveBuf !== null && this.queryReadbackBuf !== null) {
      encoder.resolveQuerySet(this.querySet, 0, 4, this.queryResolveBuf, 0);
      encoder.copyBufferToBuffer(this.queryResolveBuf, 0, this.queryReadbackBuf, 0, 32);
    }

    this.gpu.queue.submit([encoder.finish()]);
    await this.gpu.queue.onSubmittedWorkDone();

    if (this.queryReadbackBuf === null) return null;
    await this.queryReadbackBuf.mapAsync(GPUMapMode.READ);
    const ticks = new BigUint64Array(this.queryReadbackBuf.getMappedRange());
    const so4Ms = Number((ticks[1] ?? 0n) - (ticks[0] ?? 0n)) / 1e6;
    const lensingMs = Number((ticks[3] ?? 0n) - (ticks[2] ?? 0n)) / 1e6;
    this.queryReadbackBuf.unmap();
    return { so4Ms, lensingMs };
  }

  /**
   * Execute `verify_geodesic_batch` on real WebGPU hardware over a batch of impact parameters `b`
   * for direct Rust <-> WGSL numerical cross-check verification of $b_c = \frac{3\sqrt{3}}{2} r_s$.
   */
  public async runGeodesicCrossCheck(
    impactParams: Float32Array,
    rs = 1.0,
    observerR = 18.0,
  ): Promise<GeodesicBatchOutput> {
    if (this.disposed) throw new Error("MacroSpacePipeline has been disposed");
    const count = Math.min(impactParams.length, this.maxGeodesicProbes);
    this.writeLensingUniform(count, 1, { rs, observerR, scaleWeight: 1.0 });
    this.gpu.queue.writeBuffer(
      this.probeInBuf,
      0,
      impactParams.buffer,
      impactParams.byteOffset,
      count * 4,
    );

    const encoder = this.gpu.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(this.geodesicVerifyPipeline);
    pass.setBindGroup(0, this.geodesicVerifyGroup);
    pass.dispatchWorkgroups(Math.ceil(count / 64));
    pass.end();
    encoder.copyBufferToBuffer(
      this.probeOutBuf,
      0,
      this.probeReadbackBuf,
      0,
      count * GEODESIC_PROBE_RESULT_BYTES,
    );
    this.gpu.queue.submit([encoder.finish()]);
    await this.gpu.queue.onSubmittedWorkDone();

    await this.probeReadbackBuf.mapAsync(GPUMapMode.READ);
    const mapped = this.probeReadbackBuf.getMappedRange(0, count * GEODESIC_PROBE_RESULT_BYTES);
    const f32 = new Float32Array(mapped);
    const u32 = new Uint32Array(mapped);

    const impactB = new Float32Array(count);
    const deflectionRad = new Float32Array(count);
    const minROverRs = new Float32Array(count);
    const status = new Uint32Array(count);
    for (let i = 0; i < count; i++) {
      const base = i * 4;
      impactB[i] = f32[base] ?? 0;
      deflectionRad[i] = f32[base + 1] ?? 0;
      minROverRs[i] = f32[base + 2] ?? 0;
      status[i] = u32[base + 3] ?? 0;
    }
    this.probeReadbackBuf.unmap();
    return { impactB, deflectionRad, minROverRs, status };
  }

  public dispose(): void {
    if (this.disposed) return;
    for (const tex of [this.gbufferTex, this.celestialSkyTex, this.so4Color4kTex, this.lensingColor4kTex]) {
      tex.destroy();
    }
    for (const buf of [
      this.vmRamBuf,
      this.so4UniformBuf,
      this.lensingUniformBuf,
      this.xiuBoundaryUniformBuf,
      this.starRecordsBuf,
      this.starBinsBuf,
      this.starIndicesBuf,
      this.fieldSpectralBuf,
      this.probeInBuf,
      this.probeOutBuf,
      this.probeReadbackBuf,
      this.fieldReadbackBuf,
      this.queryResolveBuf,
      this.queryReadbackBuf,
    ]) {
      buf?.destroy();
    }
    this.querySet?.destroy();
    this.device.ledger.release("r05-macro-textures");
    this.device.ledger.release("r05-macro-buffers");
    this.disposed = true;
  }
}

function decodeFloat16(h: number): number {
  const s = (h & 0x8000) !== 0 ? -1 : 1;
  const e = (h >> 10) & 0x1f;
  const f = h & 0x03ff;
  if (e === 0) return s * Math.pow(2, -14) * (f / 1024);
  if (e === 0x1f) return f === 0 ? s * Infinity : NaN;
  return s * Math.pow(2, e - 15) * (1 + f / 1024);
}

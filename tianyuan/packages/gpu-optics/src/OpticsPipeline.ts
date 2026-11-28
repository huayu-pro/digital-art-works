import {
  ACOUSTIC_WEAR_CELL_BYTES,
  DEFAULT_LAMBDA_EDGE,
  DEFAULT_LAMBDA_RATE,
  DYNAMIC_ASEMIC_ATLAS_LAYER,
  DYNAMIC_ASEMIC_ATLAS_OFFSET,
  DYNAMIC_ASEMIC_SLOT_COUNT,
  FDTD_GRID_HEIGHT,
  FDTD_GRID_WIDTH,
  JFA_JUMP_PASSES,
  MMIO,
  MSDF_ATLAS_CELL_SIZE,
  MSDF_ATLAS_COLUMNS,
  OPTICS_FIELD_HEIGHT,
  OPTICS_FIELD_WIDTH,
  RC_BASE_ANGULAR_DIRS,
  RC_BASE_PROBE_SPACING,
  RC_CASCADE_COUNT,
  RC_MAX_ALBEDO,
  RD_GLYPH_COUNT,
  SCREEN_COLS,
  SCREEN_ROWS,
  decodePolarityWord,
  q8_8ToFloat,
} from "@tianyuan/shared-abi";
import { buildBucketShellPool, buildFastGlyphTable, makeUniform, type OpticsAssetData } from "./assets.ts";
import { doubleClickEnvelope } from "./AcousticWear.ts";
import type { OpticsDevice } from "./device.ts";
import { decodeGlyphLut } from "./rdReference.ts";
import { checkedShader } from "./renderer.ts";
import { SPECTRAL_REFERENCE_EXPOSURE } from "./spectral.ts";
import { settledPolarityWave, type PolarityWaveUniforms } from "./PolarityWave.ts";
import {
  DepthStrataController,
  STRATA_DEFAULT_APERTURE,
  STRATA_DEFAULT_FOCUS_DEPTH,
  STRATA_DEFAULT_MAX_COC,
  decodeStrataMmio,
  windMillimetersToSceneUnits,
} from "./DepthStrataController.ts";

export interface OpticsPipelineOptions {
  readonly width: number;
  readonly height: number;
  readonly targetFormat?: GPUTextureFormat;
  readonly enableReadback?: boolean;
  readonly exposure?: number;
  readonly baseWear?: number;
  readonly wearScale?: number;
  readonly lambdaEdge?: number;
  readonly lambdaRate?: number;
  /** Round 11 five-strata controller. Supplied by the host after a successful GPU attach. */
  readonly depthStrata?: DepthStrataController;
  /** Enables the depth-strata composition path instead of direct Pass 6 output. */
  readonly enableDepthStrata?: boolean;
}

export interface OpticsOverlayResources {
  readonly quantizedBuf: GPUBuffer;
  readonly wearBuf: GPUBuffer;
  readonly radianceSpectralBuf: GPUBuffer;
  readonly codepointLutBuf: GPUBuffer;
  readonly vmRamBuf: GPUBuffer;
}

/** Round 12 pressure-driven acoustic-wear frame input. */
export interface AcousticWearFrameInput {
  /** Full-resolution FDTD pressure field (`FDTD_GRID_WIDTH * FDTD_GRID_HEIGHT` samples). */
  readonly pressure: Float32Array;
  /** Frames elapsed since the last double click, or `-1` when none is pending. */
  readonly framesSinceDoubleClick: number;
  /** Circle-of-confusion fraction in `[0,1]`; far scratches soften with `1 - cocT`. */
  readonly cocT: number;
  /** Screen-cell size in scene units; drives the `exp(-2 (d/sigma)^2)` main peak. */
  readonly pixelSize: number;
  /** Overall scratch gain. */
  readonly intensity: number;
  /** Pressure below this magnitude never produces a scratch. */
  readonly pressureThreshold: number;
  /** Deterministic salt for the four hashed crack directions. */
  readonly salt: number;
  /** Current exposure of the optical frame. */
  readonly exposure: number;
  /** Lens aperture number of the main entry (`f/8` in Round 12). */
  readonly fNumber: number;
  /** Effective aperture radius, `1 / fNumber` scaled. */
  readonly apertureRadius: number;
}

/** Handle the host uses to run the acoustic-wear pass inside `beforeMsdfWear`. */
export interface AcousticWearPass {
  readonly gridWidth: number;
  readonly gridHeight: number;
  readonly screenWidth: number;
  readonly screenHeight: number;
  /** Copy the current pressure field into the GPU staging buffer. */
  uploadPressure(field: Float32Array): void;
  /** Write the acoustic-wear uniform block. */
  writeParams(input: AcousticWearFrameInput): void;
  /** Encode the sidecar compute pass into the frame encoder. */
  dispatch(encoder: GPUCommandEncoder): void;
}

export interface OpticsPipelineFrameInput {
  readonly ram: Uint16Array;
  readonly heatmap: Uint32Array;
  readonly faults: Uint8Array;
  readonly pc: number;
  readonly cycles: number;
  readonly baseWear?: number;
  readonly wearScale?: number;
  readonly exposure?: number;
  readonly bounceGain?: number;
  readonly polarityOverride?: number;
  /** Round 15 阴阳墨浪: the wave front that carries the polarity inversion. */
  readonly polarityWave?: PolarityWaveUniforms;
  readonly attenOverride?: number;
  /** Optional adaptive quality knob: Cascade-0 probe spacing (2=full 4-cascade, 4=3-cascade, 8=2-cascade). */
  readonly rcBaseSpacing?: 2 | 4 | 8;
  /** Optional target view (e.g. swapchain texture) to draw pass 6 directly without copying. */
  readonly targetView?: GPUTextureView;
  /** Optional Round 05 hook: inject 4D SO(4) geometry into SceneCellOptics right after VM injection. */
  readonly afterVmInject?: (encoder: GPUCommandEncoder, sceneOpticsBuf: GPUBuffer) => void;
  /** Optional Round 05 hook: composite macroscopic spectral fields before CIE tonemap & RD-ASCII. */
  readonly beforeTonemap?: (encoder: GPUCommandEncoder, radianceSpectralBuf: GPUBuffer) => void;
  /** Optional Round 06 hook: steer RD-ASCII glyph selection from MPM principal stress & TDSE phase. */
  readonly afterRdQuantize?: (
    encoder: GPUCommandEncoder,
    quantizedBuf: GPUBuffer,
    glyphBucketsBuf: GPUBuffer,
    glyphFastBuf: GPUBuffer,
  ) => void;
  /** Optional Round 08 hook: render GPU scientific HUD & Braille scopes directly into quantized/wear cells. */
  readonly afterVmOverlay?: (encoder: GPUCommandEncoder, resources: OpticsOverlayResources) => void;
  /** Optional Round 12 hook: run the pressure-driven acoustic-wear sidecar pass just before MSDF wear. */
  readonly beforeMsdfWear?: (encoder: GPUCommandEncoder, wear: AcousticWearPass) => void;
}

export interface OpticsPipelineTimings {
  readonly vmInjectMs: number;
  readonly jfaMs: number;
  readonly radianceCascadesMs: number;
  readonly spectralTonemapMs: number;
  readonly rdQuantizeMs: number;
  readonly vmOverlayMs: number;
  readonly msdfWearMs: number;
  readonly volumetricMs: number;
  readonly depthStrataMs: number;
  readonly totalMs: number;
}

const TOTAL_CELLS = SCREEN_COLS * SCREEN_ROWS;
const FIELD_PIXELS = OPTICS_FIELD_WIDTH * OPTICS_FIELD_HEIGHT;
/** Round 15: the fusion uniform grew by the two wave vec4s. */
const VM_FUSION_UNIFORM_BYTES = 80;
/** Round 15: the JFA uniform grew by the same two wave vec4s. */
const JFA_UNIFORM_BYTES = 64;
const RC_RAYS_PER_CASCADE = (OPTICS_FIELD_WIDTH / RC_BASE_PROBE_SPACING) * (OPTICS_FIELD_HEIGHT / RC_BASE_PROBE_SPACING) * RC_BASE_ANGULAR_DIRS;
const UNIFORM_STRIDE = 256;
const CASCADE_T_RANGES: readonly (readonly [number, number])[] = [
  [0.0, 6.0],
  [6.0, 24.0],
  [24.0, 96.0],
  [96.0, 400.0],
];
const CASCADE_T_RANGES_3: readonly (readonly [number, number])[] = [
  [0.0, 12.0],
  [12.0, 64.0],
  [64.0, 400.0],
];
const CASCADE_T_RANGES_2: readonly (readonly [number, number])[] = [
  [0.0, 32.0],
  [32.0, 400.0],
];

function buildCodepointLut(lutBuffer: ArrayBuffer): Uint32Array<ArrayBuffer> {
  const { records } = decodeGlyphLut(lutBuffer);
  const table = new Uint32Array(new ArrayBuffer(65536 * 4));
  table.fill(0xffffffff);
  // Prefer layer 2 (Song) for Hanzi and layer 1 (ASCII/box/Braille) for Latin/UI, then layer 0.
  for (const record of records) {
    if (record.codepoint >= 0 && record.codepoint < 65536 && record.layer <= 2) {
      if (table[record.codepoint] === 0xffffffff || record.layer === 2) {
        table[record.codepoint] = record.glyphId;
      }
    }
  }
  return table;
}

export class OpticsPipeline {
  public readonly width: number;
  public readonly height: number;
  public readonly targetFormat: GPUTextureFormat;
  private readonly gpu: GPUDevice;
  private readonly device: OpticsDevice;
  private readonly enableReadback: boolean;

  private readonly atlasTex: GPUTexture;
  private readonly atlasWidth: number;
  private readonly atlasHeight: number;
  private readonly sceneSdfTex: GPUTexture;
  private readonly sceneSdfView: GPUTextureView;
  private readonly tonemappedTex: GPUTexture;
  private readonly tonemappedView: GPUTextureView;
  private readonly colorTex: GPUTexture;
  private readonly colorView: GPUTextureView;
  private readonly sampler: GPUSampler;

  private readonly lutBuf: GPUBuffer;
  private readonly bucketsBuf: GPUBuffer;
  private readonly glyphFastBuf: GPUBuffer;
  private readonly codepointLutBuf: GPUBuffer;
  private readonly baseCodepointLut: Uint32Array<ArrayBuffer>;
  private readonly liveCodepointLut: Uint32Array<ArrayBuffer>;
  private codepointLutDirty = false;
  private readonly vmRamBuf: GPUBuffer;
  private readonly vmHeatmapBuf: GPUBuffer;
  private readonly vmFaultBuf: GPUBuffer;
  private readonly sceneOpticsBuf: GPUBuffer;
  private readonly jfaBufA: GPUBuffer;
  private readonly jfaBufB: GPUBuffer;
  private readonly cascadeBufA: GPUBuffer;
  private readonly cascadeBufB: GPUBuffer;
  private readonly bounceBufA: GPUBuffer;
  private readonly bounceBufB: GPUBuffer;
  private readonly radianceSpectralBuf: GPUBuffer;
  private readonly quantizedBuf: GPUBuffer;
  private readonly wearBuf: GPUBuffer;
  private readonly cellWearBuf: GPUBuffer;
  private readonly borderIrradianceBuf: GPUBuffer;
  private readonly borderReadbackBuf: GPUBuffer;

  private readonly vmFusionUniformBuf: GPUBuffer;
  private readonly jfaUniformBuf: GPUBuffer;
  private readonly rcUniformBuf: GPUBuffer;
  private readonly tonemapUniformBuf: GPUBuffer;
  private readonly renderUniformBuf: GPUBuffer;
  // Round 12: Qi glyph overlay inputs and the acoustic-wear sidecar.
  private readonly qiSourceBuf: GPUBuffer;
  private readonly qiGlyphBuf: GPUBuffer;
  private readonly qiMaskBuf: GPUBuffer;
  private readonly qiOverlayPipeline: GPUComputePipeline;
  private readonly qiOverlayGroup: GPUBindGroup;
  private readonly acousticPressureBuf: GPUBuffer;
  private readonly acousticSidecarBuf: GPUBuffer;
  private readonly acousticReadbackBuf: GPUBuffer;
  private readonly acousticUniformBuf: GPUBuffer;
  private readonly acousticWearPipeline: GPUComputePipeline;
  private readonly acousticWearGroup: GPUBindGroup;
  private readonly acousticUniformStaging = new ArrayBuffer(64);
  private readonly acousticUniformView = new DataView(this.acousticUniformStaging);
  private readonly qiGlyphStaging = new Uint32Array(TOTAL_CELLS);
  private readonly qiMaskStaging = new Uint32Array(TOTAL_CELLS);
  private readonly acousticWearPass: AcousticWearPass;
  private qiOverlayEnabled = false;

  private readonly vmFusionStaging = new ArrayBuffer(VM_FUSION_UNIFORM_BYTES);
  private readonly vmFusionView = new DataView(this.vmFusionStaging);
  private readonly jfaStaging = new ArrayBuffer(11 * UNIFORM_STRIDE);
  private readonly jfaView = new DataView(this.jfaStaging);
  private readonly rcStaging = new ArrayBuffer(5 * UNIFORM_STRIDE);
  private readonly rcView = new DataView(this.rcStaging);
  private readonly tonemapStaging = new ArrayBuffer(32);
  private readonly tonemapView = new DataView(this.tonemapStaging);
  private readonly renderUniformStaging = makeUniform(1, 1, 0, 0, DEFAULT_LAMBDA_EDGE, DEFAULT_LAMBDA_RATE);

  private readonly vmInjectPipeline: GPUComputePipeline;
  private readonly vmOverlayPipeline: GPUComputePipeline;
  private readonly jfaSeedPipeline: GPUComputePipeline;
  private readonly jfaStepPipeline: GPUComputePipeline;
  private readonly jfaResolvePipeline: GPUComputePipeline;
  private readonly rcTracePipeline: GPUComputePipeline;
  private readonly rcResolvePipeline: GPUComputePipeline;
  private readonly tonemapPipeline: GPUComputePipeline;
  private readonly quantizePipeline: GPUComputePipeline;
  private readonly msdfRenderPipeline: GPURenderPipeline;

  private readonly vmInjectGroup: GPUBindGroup;
  private readonly vmOverlayGroup: GPUBindGroup;
  private readonly jfaSeedGroup: GPUBindGroup;
  private readonly jfaStepGroupAB: GPUBindGroup;
  private readonly jfaStepGroupBA: GPUBindGroup;
  private readonly jfaResolveGroupA: GPUBindGroup;
  private readonly jfaResolveGroupB: GPUBindGroup;
  private readonly rcTraceGroups: readonly [GPUBindGroup, GPUBindGroup, GPUBindGroup, GPUBindGroup];
  private readonly rcResolveGroups: readonly [GPUBindGroup, GPUBindGroup];
  private readonly tonemapGroup: GPUBindGroup;
  private readonly quantizeGroup: GPUBindGroup;
  private readonly msdfRenderGroup: GPUBindGroup;

  // Round 11 five-strata path (opt-in; null on the legacy path).
  private depthStrata: DepthStrataController | null = null;
  private depthStrataEnabled = false;
  private glyphTex: GPUTexture | null = null;
  private glyphView: GPUTextureView | null = null;
  private volPipeline: GPUComputePipeline | null = null;
  private volGroup: GPUBindGroup | null = null;
  private depthPipeline: GPURenderPipeline | null = null;
  private depthGroup: GPUBindGroup | null = null;
  private volUniformBuf: GPUBuffer | null = null;
  private readonly volStaging = new ArrayBuffer(48);
  private readonly volView = new DataView(this.volStaging);

  private readonly querySet: GPUQuerySet | null;
  private readonly queryResolveBuf: GPUBuffer | null;
  private readonly queryReadbackBuf: GPUBuffer | null;
  private readonly colorReadbackBuf: GPUBuffer | null;
  private readonly spectralReadbackBuf: GPUBuffer | null;
  private readonly quantizedReadbackBuf: GPUBuffer;
  private readonly zeroBounceBytes: Uint8Array<ArrayBuffer>;
  private readonly colorOut: Uint8Array;
  private readonly spectralOut: Float32Array;
  private readonly quantizedOut: Uint32Array;
  private readonly colorStride: number;

  private readonly defaultExposure: number;
  private readonly defaultBaseWear: number;
  private readonly defaultWearScale: number;
  private readonly lambdaEdge: number;
  private readonly lambdaRate: number;
  private bounceParity = 0;
  private frameIndex = 0;
  private disposed = false;

  public static async create(
    device: OpticsDevice,
    assets: OpticsAssetData,
    options: OpticsPipelineOptions,
  ): Promise<OpticsPipeline> {
    const gpu = device.gpu;
    if (gpu === null) throw new Error("OpticsPipeline requires a WebGPU device");
    const [
      vmFusionMod,
      jfaMod,
      rcMod,
      tonemapMod,
      quantizeMod,
      msdfMod,
      volumetricMod,
      depthMod,
      qiMod,
      acousticMod,
    ] = await Promise.all([
      checkedShader(gpu, "vm_optics_fusion.wgsl"),
      checkedShader(gpu, "jfa_sdf.wgsl"),
      checkedShader(gpu, "radiance_cascades.wgsl"),
      checkedShader(gpu, "spectral_tonemap.wgsl"),
      checkedShader(gpu, "rd_ascii_quantize.wgsl"),
      checkedShader(gpu, "msdf_wear_render.wgsl"),
      checkedShader(gpu, "volumetric_godrays.wgsl"),
      checkedShader(gpu, "depth_strata.wgsl"),
      checkedShader(gpu, "qi_glyph_overlay.wgsl"),
      checkedShader(gpu, "acoustic_wear.wgsl"),
    ]);
    return new OpticsPipeline(
      device,
      assets,
      options,
      vmFusionMod,
      jfaMod,
      rcMod,
      tonemapMod,
      quantizeMod,
      msdfMod,
      volumetricMod,
      depthMod,
      qiMod,
      acousticMod,
    );
  }

  private constructor(
    device: OpticsDevice,
    assets: OpticsAssetData,
    options: OpticsPipelineOptions,
    vmFusionMod: GPUShaderModule,
    jfaMod: GPUShaderModule,
    rcMod: GPUShaderModule,
    tonemapMod: GPUShaderModule,
    quantizeMod: GPUShaderModule,
    msdfMod: GPUShaderModule,
    volumetricMod: GPUShaderModule,
    depthMod: GPUShaderModule,
    qiMod: GPUShaderModule,
    acousticMod: GPUShaderModule,
  ) {
    const gpu = device.gpu;
    if (gpu === null) throw new Error("OpticsPipeline requires a WebGPU device");
    this.device = device;
    this.gpu = gpu;
    this.width = options.width;
    this.height = options.height;
    this.targetFormat = options.targetFormat ?? "rgba8unorm";
    this.enableReadback = options.enableReadback ?? false;
    this.defaultExposure = options.exposure ?? SPECTRAL_REFERENCE_EXPOSURE;
    this.defaultBaseWear = options.baseWear ?? 0.25;
    this.defaultWearScale = options.wearScale ?? 1.0;
    this.lambdaEdge = options.lambdaEdge ?? DEFAULT_LAMBDA_EDGE;
    this.lambdaRate = options.lambdaRate ?? DEFAULT_LAMBDA_RATE;
    this.colorStride = Math.ceil((this.width * 4) / 256) * 256;
    this.zeroBounceBytes = new Uint8Array(new ArrayBuffer(FIELD_PIXELS * 16));
    this.colorOut = new Uint8Array(this.enableReadback ? this.width * this.height * 4 : 0);
    this.spectralOut = new Float32Array(FIELD_PIXELS * 8);
    this.quantizedOut = new Uint32Array(TOTAL_CELLS * 4);

    // Textures
    this.atlasWidth = assets.atlasWidth;
    this.atlasHeight = assets.atlasHeight;
    this.atlasTex = gpu.createTexture({
      size: [assets.atlasWidth, assets.atlasHeight, 6],
      format: "rgba8unorm",
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    for (let layer = 0; layer < 6; layer++) {
      const pixels = assets.atlas[layer];
      if (pixels === undefined) throw new Error(`Missing MSDF atlas layer ${layer}`);
      gpu.queue.writeTexture(
        { texture: this.atlasTex, origin: [0, 0, layer] },
        new Uint8Array(pixels),
        { bytesPerRow: assets.atlasWidth * 4, rowsPerImage: assets.atlasHeight },
        [assets.atlasWidth, assets.atlasHeight, 1],
      );
    }

    this.sceneSdfTex = gpu.createTexture({
      size: [OPTICS_FIELD_WIDTH, OPTICS_FIELD_HEIGHT],
      format: "r32float",
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.sceneSdfView = this.sceneSdfTex.createView();

    this.tonemappedTex = gpu.createTexture({
      size: [OPTICS_FIELD_WIDTH, OPTICS_FIELD_HEIGHT],
      format: "rgba8unorm",
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.tonemappedView = this.tonemappedTex.createView();

    this.colorTex = gpu.createTexture({
      size: [this.width, this.height],
      format: this.targetFormat,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.colorView = this.colorTex.createView();

    this.sampler = gpu.createSampler({
      minFilter: "linear",
      magFilter: "linear",
      mipmapFilter: "nearest",
    });

    // Storage buffers
    this.lutBuf = gpu.createBuffer({
      size: assets.lut.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    gpu.queue.writeBuffer(this.lutBuf, 0, assets.lut);

    const shellPool = buildBucketShellPool(assets.buckets);
    this.bucketsBuf = gpu.createBuffer({
      size: assets.buckets.byteLength + shellPool.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    gpu.queue.writeBuffer(this.bucketsBuf, 0, new Uint32Array(assets.buckets));
    gpu.queue.writeBuffer(this.bucketsBuf, assets.buckets.byteLength, shellPool);

    const fastTable = buildFastGlyphTable(assets.lut);
    this.glyphFastBuf = gpu.createBuffer({
      size: fastTable.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    gpu.queue.writeBuffer(this.glyphFastBuf, 0, fastTable);

    const cpLut = buildCodepointLut(assets.lut);
    this.baseCodepointLut = new Uint32Array(cpLut.slice(0));
    this.liveCodepointLut = cpLut;
    this.codepointLutBuf = gpu.createBuffer({
      size: cpLut.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    gpu.queue.writeBuffer(this.codepointLutBuf, 0, cpLut);

    this.vmRamBuf = gpu.createBuffer({
      size: TOTAL_CELLS * 2,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.vmHeatmapBuf = gpu.createBuffer({
      size: TOTAL_CELLS * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.vmFaultBuf = gpu.createBuffer({
      size: TOTAL_CELLS,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.sceneOpticsBuf = gpu.createBuffer({
      size: TOTAL_CELLS * 48,
      usage: GPUBufferUsage.STORAGE,
    });
    this.jfaBufA = gpu.createBuffer({
      size: FIELD_PIXELS * 4,
      usage: GPUBufferUsage.STORAGE,
    });
    this.jfaBufB = gpu.createBuffer({
      size: FIELD_PIXELS * 4,
      usage: GPUBufferUsage.STORAGE,
    });
    this.cascadeBufA = gpu.createBuffer({
      size: RC_RAYS_PER_CASCADE * 16,
      usage: GPUBufferUsage.STORAGE,
    });
    this.cascadeBufB = gpu.createBuffer({
      size: RC_RAYS_PER_CASCADE * 16,
      usage: GPUBufferUsage.STORAGE,
    });
    this.bounceBufA = gpu.createBuffer({
      size: FIELD_PIXELS * 16,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.bounceBufB = gpu.createBuffer({
      size: FIELD_PIXELS * 16,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.radianceSpectralBuf = gpu.createBuffer({
      size: FIELD_PIXELS * 16,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    });
    this.quantizedBuf = gpu.createBuffer({
      size: TOTAL_CELLS * 16,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
    });
    this.quantizedReadbackBuf = gpu.createBuffer({
      size: TOTAL_CELLS * 16,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
    this.wearBuf = gpu.createBuffer({
      size: TOTAL_CELLS * 16,
      usage: GPUBufferUsage.STORAGE,
    });
    this.cellWearBuf = gpu.createBuffer({
      size: TOTAL_CELLS * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.borderIrradianceBuf = gpu.createBuffer({
      size: (OPTICS_FIELD_HEIGHT * 2 + OPTICS_FIELD_WIDTH * 2) * 16,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.borderReadbackBuf = gpu.createBuffer({
      size: FIELD_PIXELS * 16,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });

    this.vmFusionUniformBuf = gpu.createBuffer({
      size: VM_FUSION_UNIFORM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.jfaUniformBuf = gpu.createBuffer({
      size: 11 * UNIFORM_STRIDE,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.rcUniformBuf = gpu.createBuffer({
      size: 5 * UNIFORM_STRIDE,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.tonemapUniformBuf = gpu.createBuffer({
      size: 32,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.renderUniformBuf = gpu.createBuffer({
      size: 64,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });

    // Round 12: Qi glyph overlay inputs (source cells, glyph ids, source mask).
    this.qiSourceBuf = gpu.createBuffer({
      size: TOTAL_CELLS * 4 * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.qiGlyphBuf = gpu.createBuffer({
      size: TOTAL_CELLS * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.qiMaskBuf = gpu.createBuffer({
      size: TOTAL_CELLS * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    // Round 12: full-resolution pressure field and the 16 B/cell wear sidecar.
    this.acousticPressureBuf = gpu.createBuffer({
      size: FDTD_GRID_WIDTH * FDTD_GRID_HEIGHT * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.acousticSidecarBuf = gpu.createBuffer({
      size: TOTAL_CELLS * ACOUSTIC_WEAR_CELL_BYTES,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
    });
    this.acousticReadbackBuf = gpu.createBuffer({
      size: TOTAL_CELLS * ACOUSTIC_WEAR_CELL_BYTES,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
    this.acousticUniformBuf = gpu.createBuffer({
      size: 64,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });

    // Explicit BindGroupLayouts to guarantee zero buffer-aliasing across compute passes
    const vmInjectBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 7, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
        { binding: 8, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
      ],
    });
    this.vmInjectPipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [vmInjectBgl] }),
      compute: { module: vmFusionMod, entryPoint: "inject_vm_scene" },
    });
    this.vmInjectGroup = gpu.createBindGroup({
      layout: vmInjectBgl,
      entries: [
        { binding: 0, resource: { buffer: this.vmRamBuf } },
        { binding: 1, resource: { buffer: this.vmHeatmapBuf } },
        { binding: 2, resource: { buffer: this.vmFaultBuf } },
        { binding: 3, resource: { buffer: this.codepointLutBuf } },
        { binding: 4, resource: { buffer: this.sceneOpticsBuf } },
        { binding: 7, resource: { buffer: this.vmFusionUniformBuf } },
        { binding: 8, resource: { buffer: this.cellWearBuf } },
      ],
    });

    const vmOverlayBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 6, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 7, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
      ],
    });
    this.vmOverlayPipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [vmOverlayBgl] }),
      compute: { module: vmFusionMod, entryPoint: "fuse_vm_glyphs" },
    });
    this.vmOverlayGroup = gpu.createBindGroup({
      layout: vmOverlayBgl,
      entries: [
        { binding: 4, resource: { buffer: this.sceneOpticsBuf } },
        { binding: 5, resource: { buffer: this.quantizedBuf } },
        { binding: 6, resource: { buffer: this.wearBuf } },
        { binding: 7, resource: { buffer: this.vmFusionUniformBuf } },
      ],
    });

    const jfaSeedBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform", hasDynamicOffset: true } },
      ],
    });
    const jfaStepBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform", hasDynamicOffset: true } },
      ],
    });
    const jfaResolveBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, storageTexture: { access: "write-only", format: "r32float" } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform", hasDynamicOffset: true } },
      ],
    });

    this.jfaSeedPipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [jfaSeedBgl] }),
      compute: { module: jfaMod, entryPoint: "jfa_seed" },
    });
    this.jfaStepPipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [jfaStepBgl] }),
      compute: { module: jfaMod, entryPoint: "jfa_step" },
    });
    this.jfaResolvePipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [jfaResolveBgl] }),
      compute: { module: jfaMod, entryPoint: "jfa_resolve" },
    });

    this.jfaSeedGroup = gpu.createBindGroup({
      layout: jfaSeedBgl,
      entries: [
        { binding: 0, resource: { buffer: this.sceneOpticsBuf } },
        { binding: 2, resource: { buffer: this.jfaBufA } },
        { binding: 4, resource: { buffer: this.jfaUniformBuf, size: JFA_UNIFORM_BYTES } },
      ],
    });
    this.jfaStepGroupAB = gpu.createBindGroup({
      layout: jfaStepBgl,
      entries: [
        { binding: 1, resource: { buffer: this.jfaBufA } },
        { binding: 2, resource: { buffer: this.jfaBufB } },
        { binding: 4, resource: { buffer: this.jfaUniformBuf, size: JFA_UNIFORM_BYTES } },
      ],
    });
    this.jfaStepGroupBA = gpu.createBindGroup({
      layout: jfaStepBgl,
      entries: [
        { binding: 1, resource: { buffer: this.jfaBufB } },
        { binding: 2, resource: { buffer: this.jfaBufA } },
        { binding: 4, resource: { buffer: this.jfaUniformBuf, size: JFA_UNIFORM_BYTES } },
      ],
    });
    this.jfaResolveGroupA = gpu.createBindGroup({
      layout: jfaResolveBgl,
      entries: [
        { binding: 0, resource: { buffer: this.sceneOpticsBuf } },
        { binding: 1, resource: { buffer: this.jfaBufA } },
        { binding: 3, resource: this.sceneSdfView },
        { binding: 4, resource: { buffer: this.jfaUniformBuf, size: JFA_UNIFORM_BYTES } },
      ],
    });
    this.jfaResolveGroupB = gpu.createBindGroup({
      layout: jfaResolveBgl,
      entries: [
        { binding: 0, resource: { buffer: this.sceneOpticsBuf } },
        { binding: 1, resource: { buffer: this.jfaBufB } },
        { binding: 3, resource: this.sceneSdfView },
        { binding: 4, resource: { buffer: this.jfaUniformBuf, size: JFA_UNIFORM_BYTES } },
      ],
    });

    const rcTraceBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, texture: { sampleType: "unfilterable-float" } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 7, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform", hasDynamicOffset: true } },
        { binding: 8, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
      ],
    });
    const rcResolveBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, texture: { sampleType: "unfilterable-float" } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 6, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 7, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform", hasDynamicOffset: true } },
      ],
    });
    this.rcTracePipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [rcTraceBgl] }),
      compute: { module: rcMod, entryPoint: "rc_trace_merge" },
    });
    this.rcResolvePipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [rcResolveBgl] }),
      compute: { module: rcMod, entryPoint: "rc_resolve" },
    });

    const makeTraceGroup = (prevBounce: GPUBuffer, upperCascade: GPUBuffer, outCascade: GPUBuffer) =>
      gpu.createBindGroup({
        layout: rcTraceBgl,
        entries: [
          { binding: 0, resource: this.sceneSdfView },
          { binding: 1, resource: { buffer: this.sceneOpticsBuf } },
          { binding: 2, resource: { buffer: prevBounce } },
          { binding: 3, resource: { buffer: upperCascade } },
          { binding: 4, resource: { buffer: outCascade } },
          { binding: 7, resource: { buffer: this.rcUniformBuf, size: 64 } },
          { binding: 8, resource: { buffer: this.borderIrradianceBuf } },
        ],
      });
    this.rcTraceGroups = [
      makeTraceGroup(this.bounceBufA, this.cascadeBufB, this.cascadeBufA),
      makeTraceGroup(this.bounceBufA, this.cascadeBufA, this.cascadeBufB),
      makeTraceGroup(this.bounceBufB, this.cascadeBufB, this.cascadeBufA),
      makeTraceGroup(this.bounceBufB, this.cascadeBufA, this.cascadeBufB),
    ];

    const makeResolveGroup = (nextBounce: GPUBuffer) =>
      gpu.createBindGroup({
        layout: rcResolveBgl,
        entries: [
          { binding: 0, resource: this.sceneSdfView },
          { binding: 1, resource: { buffer: this.sceneOpticsBuf } },
          { binding: 3, resource: { buffer: this.cascadeBufB } },
          { binding: 5, resource: { buffer: nextBounce } },
          { binding: 6, resource: { buffer: this.radianceSpectralBuf } },
          { binding: 7, resource: { buffer: this.rcUniformBuf, size: 64 } },
        ],
      });
    this.rcResolveGroups = [
      makeResolveGroup(this.bounceBufB),
      makeResolveGroup(this.bounceBufA),
    ];

    const tonemapBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, storageTexture: { access: "write-only", format: "rgba8unorm" } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
      ],
    });
    this.tonemapPipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [tonemapBgl] }),
      compute: { module: tonemapMod, entryPoint: "main" },
    });
    this.tonemapGroup = gpu.createBindGroup({
      layout: tonemapBgl,
      entries: [
        { binding: 0, resource: { buffer: this.radianceSpectralBuf } },
        { binding: 1, resource: this.tonemappedView },
        { binding: 2, resource: { buffer: this.tonemapUniformBuf } },
      ],
    });

    const quantizeBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, texture: { sampleType: "float" } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
      ],
    });
    this.quantizePipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [quantizeBgl] }),
      compute: { module: quantizeMod, entryPoint: "main" },
    });
    this.quantizeGroup = gpu.createBindGroup({
      layout: quantizeBgl,
      entries: [
        { binding: 0, resource: this.tonemappedView },
        { binding: 1, resource: { buffer: this.lutBuf } },
        { binding: 2, resource: { buffer: this.bucketsBuf } },
        { binding: 3, resource: { buffer: this.quantizedBuf } },
        { binding: 4, resource: { buffer: this.renderUniformBuf } },
        { binding: 5, resource: { buffer: this.glyphFastBuf } },
      ],
    });

    const msdfBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float", viewDimension: "2d-array" } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: "filtering" } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "read-only-storage" } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "read-only-storage" } },
        { binding: 4, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "uniform" } },
        { binding: 5, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
        { binding: 6, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "read-only-storage" } },
        { binding: 7, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "read-only-storage" } },
      ],
    });
    this.msdfRenderPipeline = gpu.createRenderPipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [msdfBgl] }),
      vertex: { module: msdfMod, entryPoint: "vertex" },
      fragment: { module: msdfMod, entryPoint: "render", targets: [{ format: this.targetFormat }] },
      primitive: { topology: "triangle-list" },
    });
    this.msdfRenderGroup = gpu.createBindGroup({
      layout: msdfBgl,
      entries: [
        { binding: 0, resource: this.atlasTex.createView({ dimension: "2d-array" }) },
        { binding: 1, resource: this.sampler },
        { binding: 2, resource: { buffer: this.quantizedBuf } },
        { binding: 3, resource: { buffer: this.wearBuf } },
        { binding: 4, resource: { buffer: this.renderUniformBuf } },
        { binding: 5, resource: this.tonemappedView },
        { binding: 6, resource: { buffer: this.lutBuf } },
        { binding: 7, resource: { buffer: this.acousticSidecarBuf } },
      ],
    });

    // Round 12: Qi glyph overlay pass (source cells, glyph ids, source mask).
    const qiBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
      ],
    });
    this.qiOverlayPipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [qiBgl] }),
      compute: { module: qiMod, entryPoint: "main" },
    });
    this.qiOverlayGroup = gpu.createBindGroup({
      layout: qiBgl,
      entries: [
        { binding: 0, resource: { buffer: this.qiSourceBuf } },
        { binding: 1, resource: { buffer: this.qiGlyphBuf } },
        { binding: 2, resource: { buffer: this.qiMaskBuf } },
        { binding: 3, resource: { buffer: this.quantizedBuf } },
      ],
    });

    // Round 12: acoustic-wear sidecar pass (pressure field -> 16 B/cell sidecar).
    const acousticBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
      ],
    });
    this.acousticWearPipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [acousticBgl] }),
      compute: { module: acousticMod, entryPoint: "main" },
    });
    this.acousticWearGroup = gpu.createBindGroup({
      layout: acousticBgl,
      entries: [
        { binding: 0, resource: { buffer: this.acousticUniformBuf } },
        { binding: 1, resource: { buffer: this.acousticPressureBuf } },
        { binding: 2, resource: { buffer: this.acousticSidecarBuf } },
      ],
    });

    // Round 12: the host drives the acoustic-wear pass through `beforeMsdfWear`.
    this.acousticWearPass = {
      gridWidth: FDTD_GRID_WIDTH,
      gridHeight: FDTD_GRID_HEIGHT,
      screenWidth: SCREEN_COLS,
      screenHeight: SCREEN_ROWS,
      uploadPressure: (field: Float32Array): void => {
        if (field.length < FDTD_GRID_WIDTH * FDTD_GRID_HEIGHT) {
          throw new RangeError("Acoustic pressure field must cover the whole FDTD grid");
        }
        gpu.queue.writeBuffer(
          this.acousticPressureBuf,
          0,
          field.buffer,
          field.byteOffset,
          FDTD_GRID_WIDTH * FDTD_GRID_HEIGHT * 4,
        );
      },
      writeParams: (input: AcousticWearFrameInput): void => {
        const view = this.acousticUniformView;
        const envelope = input.framesSinceDoubleClick >= 0
          ? doubleClickEnvelope(input.framesSinceDoubleClick)
          : 0;
        view.setUint32(0, FDTD_GRID_WIDTH, true);
        view.setUint32(4, FDTD_GRID_HEIGHT, true);
        view.setUint32(8, SCREEN_COLS, true);
        view.setUint32(12, SCREEN_ROWS, true);
        view.setUint32(16, this.frameIndex, true);
        view.setUint32(20, input.salt >>> 0, true);
        view.setFloat32(24, input.pixelSize, true);
        view.setFloat32(28, input.cocT, true);
        view.setFloat32(32, envelope, true);
        view.setFloat32(36, input.intensity, true);
        view.setFloat32(40, input.pressureThreshold, true);
        view.setFloat32(44, input.exposure, true);
        view.setFloat32(48, input.apertureRadius, true);
        view.setFloat32(52, input.fNumber, true);
        view.setFloat32(56, 0, true);
        view.setFloat32(60, 0, true);
        gpu.queue.writeBuffer(this.acousticUniformBuf, 0, this.acousticUniformStaging);
      },
      dispatch: (encoder: GPUCommandEncoder): void => {
        const pass = encoder.beginComputePass();
        pass.setPipeline(this.acousticWearPipeline);
        pass.setBindGroup(0, this.acousticWearGroup);
        pass.dispatchWorkgroups(SCREEN_COLS / 8, SCREEN_ROWS / 8);
        pass.end();
      },
    };

    this.querySet = device.capabilities.timestampQuery
      ? gpu.createQuerySet({ type: "timestamp", count: 18 })
      : null;
    this.queryResolveBuf = this.querySet === null
      ? null
      : gpu.createBuffer({ size: 18 * 8, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
    this.queryReadbackBuf = this.querySet === null
      ? null
      : gpu.createBuffer({ size: 18 * 8, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });

    this.colorReadbackBuf = this.enableReadback
      ? gpu.createBuffer({ size: this.colorStride * this.height, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST })
      : null;
    this.spectralReadbackBuf = this.enableReadback
      ? gpu.createBuffer({ size: FIELD_PIXELS * 16, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST })
      : null;

    // Account all VRAM allocations strictly against the 320 MiB ledger.
    device.ledger.reserve("st3-atlas", assets.atlasWidth * assets.atlasHeight * 6 * 4, "texture");
    device.ledger.reserve("st3-field-textures", FIELD_PIXELS * 8 + this.width * this.height * 4, "texture");
    device.ledger.reserve(
      "st3-buffers",
      assets.lut.byteLength +
        assets.buckets.byteLength +
        fastTable.byteLength +
        cpLut.byteLength +
        TOTAL_CELLS * (2 + 4 + 1 + 48 + 16 + 16 + 4 + 16) +
        (OPTICS_FIELD_HEIGHT * 2 + OPTICS_FIELD_WIDTH * 2) * 16 +
        FIELD_PIXELS * (4 * 2 + 16 * 3) +
        RC_RAYS_PER_CASCADE * 16 * 2,
      "buffer",
    );
    if (this.enableReadback) {
      device.ledger.reserve("st3-readback", this.colorStride * this.height + FIELD_PIXELS * 16, "buffer");
    }
    // Round 12: Qi overlay staging plus the acoustic-wear sidecar (256x128x16 B).
    device.ledger.reserve(
      "r12-qi-acoustic",
      TOTAL_CELLS * (4 * 4 + 4 + 4) +
        FDTD_GRID_WIDTH * FDTD_GRID_HEIGHT * 4 +
        TOTAL_CELLS * ACOUSTIC_WEAR_CELL_BYTES * 2 +
        64,
      "buffer",
    );

    if (options.enableDepthStrata === true && options.depthStrata !== undefined) {
      this.initDepthStrata(options.depthStrata, volumetricMod, depthMod);
    }
  }

  /**
   * Wire the opt-in five-strata path: Pass 6 renders into `glyph_tex`, then a
   * 64-step volumetric compute writes the half-resolution scatter, and the
   * depth-strata fragment pass composites S0..S4 + DoF to the swapchain.
   * Any failure leaves the legacy direct-Pass-6 path untouched.
   */
  private initDepthStrata(
    controller: DepthStrataController,
    volumetricMod: GPUShaderModule,
    depthMod: GPUShaderModule,
  ): void {
    const gpu = this.gpu;
    const resources = controller.gpuResources;
    if (resources === null) return;
    try {
      this.glyphTex = gpu.createTexture({
        size: [this.width, this.height],
        format: "rgba8unorm",
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      });
      this.glyphView = this.glyphTex.createView();

      this.volUniformBuf = gpu.createBuffer({
        size: 48,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      });

      const volBgl = gpu.createBindGroupLayout({
        entries: [
          { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
          { binding: 1, visibility: GPUShaderStage.COMPUTE, texture: { sampleType: "float" } },
          { binding: 2, visibility: GPUShaderStage.COMPUTE, texture: { sampleType: "float" } },
          { binding: 3, visibility: GPUShaderStage.COMPUTE, sampler: { type: "filtering" } },
          { binding: 4, visibility: GPUShaderStage.COMPUTE, storageTexture: { access: "write-only", format: "rgba16float" } },
        ],
      });
      this.volPipeline = gpu.createComputePipeline({
        layout: gpu.createPipelineLayout({ bindGroupLayouts: [volBgl] }),
        compute: { module: volumetricMod, entryPoint: "main" },
      });
      this.volGroup = gpu.createBindGroup({
        layout: volBgl,
        entries: [
          { binding: 0, resource: { buffer: this.volUniformBuf } },
          { binding: 1, resource: this.glyphView },
          { binding: 2, resource: resources.noiseAtlasView },
          { binding: 3, resource: this.sampler },
          { binding: 4, resource: resources.halfVolumeView },
        ],
      });

      const depthBgl = gpu.createBindGroupLayout({
        entries: [
          { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "uniform" } },
          { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
          { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
          { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
          { binding: 4, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
          { binding: 5, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
          { binding: 6, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
          { binding: 7, visibility: GPUShaderStage.FRAGMENT, sampler: { type: "filtering" } },
        ],
      });
      this.depthPipeline = gpu.createRenderPipeline({
        layout: gpu.createPipelineLayout({ bindGroupLayouts: [depthBgl] }),
        vertex: { module: depthMod, entryPoint: "vertex" },
        fragment: { module: depthMod, entryPoint: "fragment", targets: [{ format: this.targetFormat }] },
        primitive: { topology: "triangle-list" },
      });
      this.depthGroup = gpu.createBindGroup({
        layout: depthBgl,
        entries: [
          { binding: 0, resource: { buffer: resources.uniform } },
          { binding: 1, resource: this.tonemappedView },
          { binding: 2, resource: this.glyphView },
          { binding: 3, resource: this.tonemappedView },
          { binding: 4, resource: resources.noiseAtlasView },
          { binding: 5, resource: resources.paperView },
          { binding: 6, resource: resources.halfVolumeView },
          { binding: 7, resource: this.sampler },
        ],
      });

      this.depthStrata = controller;
      this.depthStrataEnabled = true;
      this.device.ledger.reserve(
        "r11-strata-textures",
        this.width * this.height * 4 + resources.noiseAtlas.width * resources.noiseAtlas.height * 8 + resources.paper.width * resources.paper.height * 4 + resources.halfVolume.width * resources.halfVolume.height * 8,
        "texture",
      );
      this.device.ledger.reserve("r11-strata-buffer", 48, "buffer");
    } catch {
      // Keep the legacy direct-Pass-6 path if any strata resource fails.
      this.depthStrataEnabled = false;
      this.glyphTex?.destroy();
      this.glyphTex = null;
      this.glyphView = null;
      this.volUniformBuf?.destroy();
      this.volUniformBuf = null;
      this.volPipeline = null;
      this.volGroup = null;
      this.depthPipeline = null;
      this.depthGroup = null;
      this.depthStrata = null;
    }
  }

  /** Upload per-cell accumulated stone-stele wear [0..1] (32,768 floats). */
  /**
   * Round 12 diagnostic readback: the acoustic-wear sidecar statistics.
   *
   * This is a test-only path; ordinary frames never read the GPU back.
   */
  public async readAcousticWearStats(): Promise<{ nonzero: number; max: number; mean: number }> {
    if (this.disposed) throw new Error("OpticsPipeline has been disposed");
    const encoder = this.gpu.createCommandEncoder();
    encoder.copyBufferToBuffer(
      this.acousticSidecarBuf,
      0,
      this.acousticReadbackBuf,
      0,
      TOTAL_CELLS * ACOUSTIC_WEAR_CELL_BYTES,
    );
    this.gpu.queue.submit([encoder.finish()]);
    await this.acousticReadbackBuf.mapAsync(GPUMapMode.READ);
    const data = new Float32Array(this.acousticReadbackBuf.getMappedRange());
    let nonzero = 0;
    let max = 0;
    let sum = 0;
    for (let cell = 0; cell < TOTAL_CELLS; cell += 1) {
      const value = data[cell * 4] ?? 0;
      if (value > 0) nonzero += 1;
      if (value > max) max = value;
      sum += value;
    }
    this.acousticReadbackBuf.unmap();
    return { nonzero, max, mean: sum / TOTAL_CELLS };
  }

  public uploadCellWear(wear: Float32Array): void {
    if (this.disposed) return;
    const len = Math.min(wear.length, TOTAL_CELLS);
    this.gpu.queue.writeBuffer(this.cellWearBuf, 0, wear.buffer, wear.byteOffset, len * 4);
  }

  /**
   * Upload the Round 12 Qi glyph overlay inputs.
   *
   * `sourceCells` holds `(rho, u, v, salt)` per screen cell, `glyphIds` the
   * logical Round 12 ids (`0x100..0x19F`) and `sourceMask` the cells the Qi ink
   * owns. The overlay pass turns them into ordinary quantized cells so the
   * Round 12 glyphs travel through the existing RD LUT and MSDF atlas.
   */
  public uploadQiGlyphOverlay(
    sourceCells: Float32Array,
    glyphIds: Uint16Array,
    sourceMask: Uint8Array,
  ): void {
    if (this.disposed) return;
    if (sourceCells.length < TOTAL_CELLS * 4 || glyphIds.length < TOTAL_CELLS || sourceMask.length < TOTAL_CELLS) {
      throw new RangeError("Qi glyph overlay buffers must cover 256x128 cells");
    }
    const gpu = this.gpu;
    gpu.queue.writeBuffer(this.qiSourceBuf, 0, sourceCells.buffer, sourceCells.byteOffset, TOTAL_CELLS * 16);
    for (let cell = 0; cell < TOTAL_CELLS; cell += 1) {
      this.qiGlyphStaging[cell] = glyphIds[cell] ?? 0;
      this.qiMaskStaging[cell] = sourceMask[cell] ?? 0;
    }
    gpu.queue.writeBuffer(this.qiGlyphBuf, 0, this.qiGlyphStaging);
    gpu.queue.writeBuffer(this.qiMaskBuf, 0, this.qiMaskStaging);
    this.qiOverlayEnabled = true;
  }

  /** Upload incoming 8-band packed spectral irradiance from an adjacent window edge. */
  public uploadBorderIrradiance(
    edge: "left" | "right" | "top" | "bottom",
    packedU32: Uint32Array,
  ): void {
    if (this.disposed) return;
    const offsetTexels =
      edge === "left"
        ? 0
        : edge === "right"
          ? OPTICS_FIELD_HEIGHT
          : edge === "top"
            ? OPTICS_FIELD_HEIGHT * 2
            : OPTICS_FIELD_HEIGHT * 2 + OPTICS_FIELD_WIDTH;
    const maxTexels =
      edge === "left" || edge === "right" ? OPTICS_FIELD_HEIGHT : OPTICS_FIELD_WIDTH;
    const texels = Math.min(maxTexels, Math.floor(packedU32.length / 4));
    if (texels <= 0) return;
    this.gpu.queue.writeBuffer(
      this.borderIrradianceBuf,
      offsetTexels * 16,
      packedU32.buffer,
      packedU32.byteOffset,
      texels * 16,
    );
  }

  /** Clear cross-window border irradiance for an edge when a neighbor disconnects. */
  public clearBorderIrradiance(edge: "left" | "right" | "top" | "bottom"): void {
    const len = edge === "left" || edge === "right" ? OPTICS_FIELD_HEIGHT : OPTICS_FIELD_WIDTH;
    this.uploadBorderIrradiance(edge, new Uint32Array(len * 4));
  }

  /** Extract packed 8-band spectral border strip from the latest resolved Radiance Cascades field. */
  public async extractBorderIrradiance(
    edge: "left" | "right" | "top" | "bottom",
  ): Promise<Uint32Array> {
    if (this.disposed || this.borderReadbackBuf.mapState !== "unmapped") {
      return new Uint32Array(0);
    }
    const encoder = this.gpu.createCommandEncoder();
    encoder.copyBufferToBuffer(
      this.radianceSpectralBuf,
      0,
      this.borderReadbackBuf,
      0,
      FIELD_PIXELS * 16,
    );
    this.gpu.queue.submit([encoder.finish()]);
    await this.borderReadbackBuf.mapAsync(GPUMapMode.READ);
    const all = new Uint32Array(this.borderReadbackBuf.getMappedRange());
    const len = edge === "left" || edge === "right" ? OPTICS_FIELD_HEIGHT : OPTICS_FIELD_WIDTH;
    const out = new Uint32Array(len * 4);
    if (edge === "left" || edge === "right") {
      const x = edge === "left" ? 0 : OPTICS_FIELD_WIDTH - 1;
      for (let y = 0; y < OPTICS_FIELD_HEIGHT; y += 1) {
        const src = (y * OPTICS_FIELD_WIDTH + x) * 4;
        const dst = y * 4;
        out[dst] = all[src] ?? 0;
        out[dst + 1] = all[src + 1] ?? 0;
        out[dst + 2] = all[src + 2] ?? 0;
        out[dst + 3] = all[src + 3] ?? 0;
      }
    } else {
      const y = edge === "top" ? 0 : OPTICS_FIELD_HEIGHT - 1;
      const rowBase = y * OPTICS_FIELD_WIDTH * 4;
      out.set(all.subarray(rowBase, rowBase + OPTICS_FIELD_WIDTH * 4));
    }
    this.borderReadbackBuf.unmap();
    return out;
  }

  public resetBounceHistory(): void {
    this.gpu.queue.writeBuffer(this.bounceBufA, 0, this.zeroBounceBytes);
    this.gpu.queue.writeBuffer(this.bounceBufB, 0, this.zeroBounceBytes);
    this.bounceParity = 0;
    this.frameIndex = 0;
  }

  /** Upload a streaming MSDF atlas layer (`0..5`), preserving layer-2 dynamic asemic slots `>= 512`. */
  public uploadAtlasLayer(layer: number, pixels: Uint8Array): void {
    if (this.disposed || layer < 0 || layer >= 6) return;
    const rows =
      layer === DYNAMIC_ASEMIC_ATLAS_LAYER
        ? Math.floor(DYNAMIC_ASEMIC_ATLAS_OFFSET / MSDF_ATLAS_COLUMNS) * MSDF_ATLAS_CELL_SIZE
        : this.atlasHeight;
    this.gpu.queue.writeTexture(
      { texture: this.atlasTex, origin: [0, 0, layer] },
      pixels as Uint8Array<ArrayBuffer>,
      { bytesPerRow: this.atlasWidth * 4, rowsPerImage: rows },
      [this.atlasWidth, rows, 1],
    );
  }

  /** Upload a dynamically baked 64×64 RGBA8 MSDF tile into Layer-2 Song slot `0..127`. */
  public uploadDynamicMsdfSlot(slotIndex: number, rgba64x64: Uint8Array): void {
    if (this.disposed) throw new Error("OpticsPipeline has been disposed");
    if (slotIndex < 0 || slotIndex >= DYNAMIC_ASEMIC_SLOT_COUNT) {
      throw new RangeError(`Dynamic MSDF slot out of range: ${slotIndex}`);
    }
    const expectedBytes = MSDF_ATLAS_CELL_SIZE * MSDF_ATLAS_CELL_SIZE * 4;
    if (rgba64x64.byteLength !== expectedBytes) {
      throw new RangeError(`Expected ${expectedBytes} bytes for 64x64 MSDF tile, got ${rgba64x64.byteLength}`);
    }
    const atlasIndex = DYNAMIC_ASEMIC_ATLAS_OFFSET + slotIndex;
    const tileX = (atlasIndex % MSDF_ATLAS_COLUMNS) * MSDF_ATLAS_CELL_SIZE;
    const tileY = Math.floor(atlasIndex / MSDF_ATLAS_COLUMNS) * MSDF_ATLAS_CELL_SIZE;
    this.gpu.queue.writeTexture(
      { texture: this.atlasTex, origin: [tileX, tileY, DYNAMIC_ASEMIC_ATLAS_LAYER] },
      rgba64x64 as Uint8Array<ArrayBuffer>,
      { bytesPerRow: MSDF_ATLAS_CELL_SIZE * 4, rowsPerImage: MSDF_ATLAS_CELL_SIZE },
      [MSDF_ATLAS_CELL_SIZE, MSDF_ATLAS_CELL_SIZE, 1],
    );
  }

  /** Rebind a UTF-16 codepoint in the live VM codepoint LUT (e.g. to dynamic glyphId 2432+slot). */
  public setCodepointDynamicGlyph(codepoint: number, glyphId: number): void {
    const cp = codepoint & 0xffff;
    if (this.liveCodepointLut[cp] !== glyphId) {
      this.liveCodepointLut[cp] = glyphId >>> 0;
      this.codepointLutDirty = true;
    }
  }

  /** Restore all codepoint mappings to the static six-era atlas. */
  public resetCodepointLut(): void {
    this.liveCodepointLut.set(this.baseCodepointLut);
    this.codepointLutDirty = true;
    this.flushCodepointLut();
  }

  /** Flush any pending dynamic codepoint LUT updates to the GPU buffer. */
  public flushCodepointLut(): void {
    if (!this.codepointLutDirty || this.disposed) return;
    this.gpu.queue.writeBuffer(this.codepointLutBuf, 0, this.liveCodepointLut);
    this.codepointLutDirty = false;
  }

  private writeStageUniforms(input: OpticsPipelineFrameInput): void {
    const polarity = input.polarityOverride ?? decodePolarityWord(input.ram[MMIO.POLARITY_INVERT] ?? 0);
    const attenWord = input.ram[MMIO.OPTICS_CASCADE_ATTEN] ?? 186;
    const attenQ88 = input.attenOverride ?? Math.max(0, q8_8ToFloat(attenWord));
    const attenSigma = attenQ88 * 0.008;
    const asemicEntropy = (input.ram[MMIO.ASEMIC_ENTROPY] ?? 0) / 65535;
    const baseWear = input.baseWear ?? this.defaultBaseWear;
    const wearScale = input.wearScale ?? this.defaultWearScale;
    const exposure = input.exposure ?? this.defaultExposure;
    const bounceGain = input.bounceGain ?? 1.0;

    // Round 15 阴阳墨浪: the front that carries the polarity inversion across
    // the world. When the host does not supply one, the field simply sits on
    // the target polarity.
    const wave = input.polarityWave ?? settledPolarityWave(polarity);

    // 1. VmFusionUniform (80 bytes)
    this.vmFusionView.setUint32(0, SCREEN_COLS, true);
    this.vmFusionView.setUint32(4, SCREEN_ROWS, true);
    this.vmFusionView.setUint32(8, input.pc & 0x7fff, true);
    this.vmFusionView.setUint32(12, input.cycles >>> 0, true);
    this.vmFusionView.setFloat32(16, polarity, true);
    this.vmFusionView.setFloat32(20, attenQ88, true);
    this.vmFusionView.setFloat32(24, asemicEntropy, true);
    this.vmFusionView.setFloat32(28, baseWear, true);
    this.vmFusionView.setFloat32(32, 64.0, true);
    this.vmFusionView.setFloat32(36, 0.65, true);
    this.vmFusionView.setUint32(40, 0, true);
    this.vmFusionView.setUint32(44, 0, true);
    this.vmFusionView.setFloat32(48, wave.originX, true);
    this.vmFusionView.setFloat32(52, wave.originY, true);
    this.vmFusionView.setFloat32(56, wave.radius, true);
    this.vmFusionView.setFloat32(60, wave.feather, true);
    this.vmFusionView.setFloat32(64, wave.from, true);
    this.vmFusionView.setFloat32(68, wave.to, true);
    this.vmFusionView.setFloat32(72, 0, true);
    this.vmFusionView.setFloat32(76, 0, true);
    this.gpu.queue.writeBuffer(this.vmFusionUniformBuf, 0, this.vmFusionStaging);

    // 2. JfaUniform (11 slots: seed + 9 jump steps + resolve)
    for (let slot = 0; slot < 11; slot++) {
      const base = slot * UNIFORM_STRIDE;
      const stepSize = slot >= 1 && slot <= JFA_JUMP_PASSES ? 1 << (JFA_JUMP_PASSES - slot) : 0;
      this.jfaView.setUint32(base + 0, OPTICS_FIELD_WIDTH, true);
      this.jfaView.setUint32(base + 4, OPTICS_FIELD_HEIGHT, true);
      this.jfaView.setUint32(base + 8, SCREEN_COLS, true);
      this.jfaView.setUint32(base + 12, SCREEN_ROWS, true);
      this.jfaView.setUint32(base + 16, stepSize, true);
      this.jfaView.setFloat32(base + 20, polarity, true);
      this.jfaView.setUint32(base + 24, 0, true);
      this.jfaView.setUint32(base + 28, 0, true);
      this.jfaView.setFloat32(base + 32, wave.originX, true);
      this.jfaView.setFloat32(base + 36, wave.originY, true);
      this.jfaView.setFloat32(base + 40, wave.radius, true);
      this.jfaView.setFloat32(base + 44, wave.feather, true);
      this.jfaView.setFloat32(base + 48, wave.from, true);
      this.jfaView.setFloat32(base + 52, wave.to, true);
      this.jfaView.setFloat32(base + 56, 0, true);
      this.jfaView.setFloat32(base + 60, 0, true);
    }
    this.gpu.queue.writeBuffer(this.jfaUniformBuf, 0, this.jfaStaging);

    // 3. RcUniform (slots 0..levels.length-1 for active cascades, slot 4 for resolve)
    const rcBaseSpacing = input.rcBaseSpacing ?? 2;
    const cascadeCount = rcBaseSpacing === 8 ? 2 : rcBaseSpacing === 4 ? 3 : RC_CASCADE_COUNT;
    const tRangeTable =
      cascadeCount === 2
        ? CASCADE_T_RANGES_2
        : cascadeCount === 3
          ? CASCADE_T_RANGES_3
          : CASCADE_T_RANGES;
    for (let slot = 0; slot < 5; slot++) {
      const c = slot === 4 ? 0 : Math.max(0, cascadeCount - 1 - slot);
      const base = slot * UNIFORM_STRIDE;
      const spacing = rcBaseSpacing << c;
      const dirs = RC_BASE_ANGULAR_DIRS << (c * 2);
      const probesX = OPTICS_FIELD_WIDTH / spacing;
      const probesY = OPTICS_FIELD_HEIGHT / spacing;
      const [tMin, tMax] = tRangeTable[c] ?? [0, 6];
      this.rcView.setUint32(base + 0, OPTICS_FIELD_WIDTH, true);
      this.rcView.setUint32(base + 4, OPTICS_FIELD_HEIGHT, true);
      this.rcView.setUint32(base + 8, c, true);
      this.rcView.setUint32(base + 12, cascadeCount, true);
      this.rcView.setUint32(base + 16, spacing, true);
      this.rcView.setUint32(base + 20, dirs, true);
      this.rcView.setUint32(base + 24, probesX, true);
      this.rcView.setUint32(base + 28, probesY, true);
      this.rcView.setFloat32(base + 32, tMin, true);
      this.rcView.setFloat32(base + 36, tMax, true);
      this.rcView.setFloat32(base + 40, attenSigma, true);
      this.rcView.setFloat32(base + 44, polarity, true);
      this.rcView.setFloat32(base + 48, RC_MAX_ALBEDO, true);
      this.rcView.setFloat32(base + 52, bounceGain, true);
      this.rcView.setUint32(base + 56, this.frameIndex, true);
      this.rcView.setUint32(base + 60, 0, true);
    }
    this.gpu.queue.writeBuffer(this.rcUniformBuf, 0, this.rcStaging);

    // 4. SpectralTonemapUniform (32 bytes)
    this.tonemapView.setUint32(0, OPTICS_FIELD_WIDTH, true);
    this.tonemapView.setUint32(4, OPTICS_FIELD_HEIGHT, true);
    this.tonemapView.setFloat32(8, exposure, true);
    this.tonemapView.setFloat32(12, polarity, true);
    this.tonemapView.setFloat32(16, 1.0, true);
    this.tonemapView.setUint32(20, 0, true);
    this.tonemapView.setUint32(24, 0, true);
    this.tonemapView.setUint32(28, 0, true);
    this.gpu.queue.writeBuffer(this.tonemapUniformBuf, 0, this.tonemapStaging);

    // 5. OpticsUniform (64 bytes, active_layer = 1 signals St3 fused RC+Xuan mode)
    makeUniform(
      this.width,
      this.height,
      polarity,
      wearScale,
      this.lambdaEdge,
      this.lambdaRate,
      this.renderUniformStaging,
    );
    const renderView = new DataView(this.renderUniformStaging);
    renderView.setUint32(8, this.frameIndex, true);
    renderView.setUint32(12, 1, true);
    this.gpu.queue.writeBuffer(this.renderUniformBuf, 0, this.renderUniformStaging);
  }

  public async renderFrame(input: OpticsPipelineFrameInput): Promise<void> {
    if (this.disposed) throw new Error("OpticsPipeline has been disposed");
    const gpu = this.gpu;
    this.flushCodepointLut();
    gpu.queue.writeBuffer(this.vmRamBuf, 0, input.ram.buffer, input.ram.byteOffset, TOTAL_CELLS * 2);
    gpu.queue.writeBuffer(this.vmHeatmapBuf, 0, input.heatmap.buffer, input.heatmap.byteOffset, TOTAL_CELLS * 4);
    gpu.queue.writeBuffer(this.vmFaultBuf, 0, input.faults.buffer, input.faults.byteOffset, TOTAL_CELLS);
    this.writeStageUniforms(input);

    const encoder = gpu.createCommandEncoder();
    const computeDesc = (start: number, end: number): GPUComputePassDescriptor =>
      this.querySet === null
        ? {}
        : { timestampWrites: { querySet: this.querySet, beginningOfPassWriteIndex: start, endOfPassWriteIndex: end } };

    // Pass 0: VM Optics Injection
    const p0 = encoder.beginComputePass(computeDesc(0, 1));
    p0.setPipeline(this.vmInjectPipeline);
    p0.setBindGroup(0, this.vmInjectGroup);
    p0.dispatchWorkgroups(SCREEN_COLS / 8, SCREEN_ROWS / 8);
    p0.end();

    if (input.afterVmInject !== undefined) {
      input.afterVmInject(encoder, this.sceneOpticsBuf);
    }

    // Pass 1: JFA SDF (seed + 9 jumps + resolve)
    const p1 = encoder.beginComputePass(computeDesc(2, 3));
    p1.setPipeline(this.jfaSeedPipeline);
    p1.setBindGroup(0, this.jfaSeedGroup, [0]);
    p1.dispatchWorkgroups(OPTICS_FIELD_WIDTH / 8, OPTICS_FIELD_HEIGHT / 8);
    p1.setPipeline(this.jfaStepPipeline);
    let jfaInIsA = true;
    for (let step = 1; step <= JFA_JUMP_PASSES; step++) {
      p1.setBindGroup(0, jfaInIsA ? this.jfaStepGroupAB : this.jfaStepGroupBA, [step * UNIFORM_STRIDE]);
      p1.dispatchWorkgroups(OPTICS_FIELD_WIDTH / 8, OPTICS_FIELD_HEIGHT / 8);
      jfaInIsA = !jfaInIsA;
    }
    p1.setPipeline(this.jfaResolvePipeline);
    p1.setBindGroup(0, jfaInIsA ? this.jfaResolveGroupA : this.jfaResolveGroupB, [10 * UNIFORM_STRIDE]);
    p1.dispatchWorkgroups(OPTICS_FIELD_WIDTH / 8, OPTICS_FIELD_HEIGHT / 8);
    p1.end();

    // Pass 2: Adaptive Multi-Cascade 8-Band Spectral Radiance Cascades + Resolve
    const rcBaseSpacing = input.rcBaseSpacing ?? 2;
    const cascadeCount = rcBaseSpacing === 8 ? 2 : rcBaseSpacing === 4 ? 3 : RC_CASCADE_COUNT;
    const raysPerCascade =
      (OPTICS_FIELD_WIDTH / rcBaseSpacing) *
      (OPTICS_FIELD_HEIGHT / rcBaseSpacing) *
      RC_BASE_ANGULAR_DIRS;
    const rcWorkgroups = Math.ceil(raysPerCascade / 64);
    const p2 = encoder.beginComputePass(computeDesc(4, 5));
    p2.setPipeline(this.rcTracePipeline);
    const traceBase = this.bounceParity * 2;
    for (let slot = 0; slot < cascadeCount; slot++) {
      // Ensure cascade 0 (slot === cascadeCount - 1) always writes into cascadeBufB (traceBase + 1)
      const isBOut = (cascadeCount - 1 - slot) % 2 === 0;
      p2.setBindGroup(0, this.rcTraceGroups[traceBase + (isBOut ? 1 : 0)]!, [slot * UNIFORM_STRIDE]);
      p2.dispatchWorkgroups(rcWorkgroups);
    }
    p2.setPipeline(this.rcResolvePipeline);
    p2.setBindGroup(0, this.rcResolveGroups[this.bounceParity]!, [4 * UNIFORM_STRIDE]);
    p2.dispatchWorkgroups(OPTICS_FIELD_WIDTH / 8, OPTICS_FIELD_HEIGHT / 8);
    p2.end();

    if (input.beforeTonemap !== undefined) {
      input.beforeTonemap(encoder, this.radianceSpectralBuf);
    }

    // Pass 3: 8-Band Spectral -> CIE 1931 -> Rec.2020 -> ACES -> sRGB Tonemap
    const p3 = encoder.beginComputePass(computeDesc(6, 7));
    p3.setPipeline(this.tonemapPipeline);
    p3.setBindGroup(0, this.tonemapGroup);
    p3.dispatchWorkgroups(OPTICS_FIELD_WIDTH / 8, OPTICS_FIELD_HEIGHT / 8);
    p3.end();

    // Pass 4: Shannon Rate-Distortion ASCII Quantization
    const p4 = encoder.beginComputePass(computeDesc(8, 9));
    p4.setPipeline(this.quantizePipeline);
    p4.setBindGroup(0, this.quantizeGroup);
    p4.dispatchWorkgroups(SCREEN_COLS, SCREEN_ROWS / 4);
    p4.end();

    if (input.afterRdQuantize !== undefined) {
      input.afterRdQuantize(encoder, this.quantizedBuf, this.bucketsBuf, this.glyphFastBuf);
    }

    // Pass 4b: Round 12 Qi glyph overlay. It sits between the RD-ASCII
    // quantization and the VM fusion, so an explicit VM glyph and a user
    // repair both keep their priority over the ink.
    if (this.qiOverlayEnabled) {
      const pQi = encoder.beginComputePass();
      pQi.setPipeline(this.qiOverlayPipeline);
      pQi.setBindGroup(0, this.qiOverlayGroup);
      pQi.dispatchWorkgroups(SCREEN_COLS / 8, SCREEN_ROWS / 8);
      pQi.end();
    }

    // Pass 5: VM Glyph & Crackle Fault Overlay
    const p5 = encoder.beginComputePass(computeDesc(10, 11));
    p5.setPipeline(this.vmOverlayPipeline);
    p5.setBindGroup(0, this.vmOverlayGroup);
    p5.dispatchWorkgroups(SCREEN_COLS / 8, SCREEN_ROWS / 8);
    p5.end();

    if (input.afterVmOverlay !== undefined) {
      input.afterVmOverlay(encoder, {
        quantizedBuf: this.quantizedBuf,
        wearBuf: this.wearBuf,
        radianceSpectralBuf: this.radianceSpectralBuf,
        codepointLutBuf: this.codepointLutBuf,
        vmRamBuf: this.vmRamBuf,
      });
    }

    // Pass 6: Full-Resolution MSDF + Voronoi Wear + Xuan Paper Fiber
    if (input.beforeMsdfWear !== undefined) {
      input.beforeMsdfWear(encoder, this.acousticWearPass);
    }
    const sceneTarget =
      this.depthStrataEnabled && this.glyphView !== null
        ? this.glyphView
        : (input.targetView ?? this.colorView);
    const renderDesc: GPURenderPassDescriptor = {
      colorAttachments: [{
        view: sceneTarget,
        clearValue: { r: 0, g: 0, b: 0, a: 1 },
        loadOp: "clear",
        storeOp: "store",
      }],
      ...(this.querySet === null
        ? {}
        : { timestampWrites: { querySet: this.querySet, beginningOfPassWriteIndex: 12, endOfPassWriteIndex: 13 } }),
    };
    const p6 = encoder.beginRenderPass(renderDesc);
    p6.setPipeline(this.msdfRenderPipeline);
    p6.setBindGroup(0, this.msdfRenderGroup);
    p6.draw(3);
    p6.end();

    // Round 11: volumetric god-rays + five-strata composite (opt-in).
    if (
      this.depthStrataEnabled &&
      this.depthStrata !== null &&
      this.volPipeline !== null &&
      this.volGroup !== null &&
      this.depthPipeline !== null &&
      this.depthGroup !== null &&
      this.volUniformBuf !== null
    ) {
      const resources = this.depthStrata.gpuResources;
      if (resources !== null) {
        const strata = decodeStrataMmio(input.ram);
        const depthInput = {
          viewport: { width: this.width, height: this.height },
          scroll: { x: strata.scrollX, y: strata.scrollY },
          focusDepth: STRATA_DEFAULT_FOCUS_DEPTH,
          aperture: STRATA_DEFAULT_APERTURE,
          maxCoc: STRATA_DEFAULT_MAX_COC,
          windMm: strata.windMm,
          preset: strata.preset,
        };
        gpu.queue.writeBuffer(resources.uniform, 0, this.depthStrata.writeUniform(depthInput));

        const halfW = Math.max(64, Math.ceil(this.width / 2));
        const halfH = Math.max(64, Math.ceil(this.height / 2));
        const windScene = windMillimetersToSceneUnits(strata.windMm);
        const phase = ((this.frameIndex % 3600) / 3600) * Math.PI * 2;
        this.volView.setUint32(0, halfW, true);
        this.volView.setUint32(4, halfH, true);
        this.volView.setUint32(8, 64, true);
        this.volView.setUint32(12, this.frameIndex, true);
        this.volView.setFloat32(16, windScene, true);
        this.volView.setFloat32(20, phase, true);
        this.volView.setFloat32(24, 0.6, true);
        this.volView.setFloat32(28, 0.35, true);
        this.volView.setFloat32(32, 0.4, true);
        this.volView.setFloat32(36, 0.7, true);
        this.volView.setFloat32(40, 0.5, true);
        this.volView.setFloat32(44, 0, true);
        gpu.queue.writeBuffer(this.volUniformBuf, 0, this.volStaging);

        const pv = encoder.beginComputePass(computeDesc(14, 15));
        pv.setPipeline(this.volPipeline);
        pv.setBindGroup(0, this.volGroup);
        pv.dispatchWorkgroups(Math.ceil(halfW / 8), Math.ceil(halfH / 8));
        pv.end();

        const depthDesc: GPURenderPassDescriptor = {
          colorAttachments: [{
            view: input.targetView ?? this.colorView,
            clearValue: { r: 0, g: 0, b: 0, a: 1 },
            loadOp: "clear",
            storeOp: "store",
          }],
          ...(this.querySet === null
            ? {}
            : { timestampWrites: { querySet: this.querySet, beginningOfPassWriteIndex: 16, endOfPassWriteIndex: 17 } }),
        };
        const pd = encoder.beginRenderPass(depthDesc);
        pd.setPipeline(this.depthPipeline);
        pd.setBindGroup(0, this.depthGroup);
        pd.draw(3);
        pd.end();
      }
    }

    if (this.enableReadback && this.colorReadbackBuf !== null && this.spectralReadbackBuf !== null) {
      encoder.copyTextureToBuffer(
        { texture: this.colorTex },
        { buffer: this.colorReadbackBuf, bytesPerRow: this.colorStride },
        [this.width, this.height],
      );
      encoder.copyBufferToBuffer(
        this.radianceSpectralBuf,
        0,
        this.spectralReadbackBuf,
        0,
        FIELD_PIXELS * 16,
      );
    }

    if (this.querySet !== null && this.queryResolveBuf !== null && this.queryReadbackBuf !== null) {
      encoder.resolveQuerySet(this.querySet, 0, 18, this.queryResolveBuf, 0);
      encoder.copyBufferToBuffer(this.queryResolveBuf, 0, this.queryReadbackBuf, 0, 18 * 8);
    }

    gpu.queue.submit([encoder.finish()]);
    await gpu.queue.onSubmittedWorkDone();

    this.bounceParity = 1 - this.bounceParity;
    this.frameIndex = (this.frameIndex + 1) >>> 0;
  }

  public async readColorPixels(): Promise<Uint8Array> {
    if (!this.enableReadback || this.colorReadbackBuf === null) {
      throw new Error("OpticsPipeline was created without enableReadback");
    }
    await this.colorReadbackBuf.mapAsync(GPUMapMode.READ);
    const mapped = new Uint8Array(this.colorReadbackBuf.getMappedRange());
    const rowBytes = this.width * 4;
    for (let y = 0; y < this.height; y++) {
      this.colorOut.set(mapped.subarray(y * this.colorStride, y * this.colorStride + rowBytes), y * rowBytes);
    }
    this.colorReadbackBuf.unmap();
    return this.colorOut;
  }

  public async readSpectralField(): Promise<Float32Array> {
    if (!this.enableReadback || this.spectralReadbackBuf === null) {
      throw new Error("OpticsPipeline was created without enableReadback");
    }
    await this.spectralReadbackBuf.mapAsync(GPUMapMode.READ);
    const mapped = new Uint16Array(this.spectralReadbackBuf.getMappedRange());
    for (let i = 0; i < FIELD_PIXELS * 8; i++) {
      this.spectralOut[i] = decodeFloat16(mapped[i] ?? 0);
    }
    this.spectralReadbackBuf.unmap();
    return this.spectralOut;
  }

  /** Cold-path readback of the latest resolved 512x256 8-band spectral radiance field. */
  public async readLiveSpectralField(): Promise<Float32Array> {
    if (this.disposed || this.borderReadbackBuf.mapState !== "unmapped") {
      return this.spectralOut;
    }
    const encoder = this.gpu.createCommandEncoder();
    encoder.copyBufferToBuffer(
      this.radianceSpectralBuf,
      0,
      this.borderReadbackBuf,
      0,
      FIELD_PIXELS * 16,
    );
    this.gpu.queue.submit([encoder.finish()]);
    await this.gpu.queue.onSubmittedWorkDone();
    await this.borderReadbackBuf.mapAsync(GPUMapMode.READ);
    const mapped = new Uint16Array(this.borderReadbackBuf.getMappedRange());
    for (let i = 0; i < FIELD_PIXELS * 8; i++) {
      this.spectralOut[i] = decodeFloat16(mapped[i] ?? 0);
    }
    this.borderReadbackBuf.unmap();
    return this.spectralOut;
  }

  /** Cold-path readback of the 256x128 quantized cell buffer (4 u32 words per cell). */
  public async readQuantizedCells(): Promise<Uint32Array> {
    if (this.disposed || this.quantizedReadbackBuf.mapState !== "unmapped") {
      return this.quantizedOut;
    }
    const encoder = this.gpu.createCommandEncoder();
    encoder.copyBufferToBuffer(
      this.quantizedBuf,
      0,
      this.quantizedReadbackBuf,
      0,
      TOTAL_CELLS * 16,
    );
    this.gpu.queue.submit([encoder.finish()]);
    await this.gpu.queue.onSubmittedWorkDone();
    await this.quantizedReadbackBuf.mapAsync(GPUMapMode.READ);
    this.quantizedOut.set(new Uint32Array(this.quantizedReadbackBuf.getMappedRange()));
    this.quantizedReadbackBuf.unmap();
    return this.quantizedOut;
  }

  public getCodepointLut(): Uint32Array {
    return this.liveCodepointLut;
  }

  public async readTimings(): Promise<OpticsPipelineTimings | null> {
    if (this.queryReadbackBuf === null) return null;
    await this.queryReadbackBuf.mapAsync(GPUMapMode.READ);
    const ticks = new BigUint64Array(this.queryReadbackBuf.getMappedRange());
    const ms = (a: number, b: number) => Number((ticks[b] ?? 0n) - (ticks[a] ?? 0n)) / 1e6;
    const vmInjectMs = ms(0, 1);
    const jfaMs = ms(2, 3);
    const radianceCascadesMs = ms(4, 5);
    const spectralTonemapMs = ms(6, 7);
    const rdQuantizeMs = ms(8, 9);
    const vmOverlayMs = ms(10, 11);
    const msdfWearMs = ms(12, 13);
    const volumetricMs = this.depthStrataEnabled ? ms(14, 15) : 0;
    const depthStrataMs = this.depthStrataEnabled ? ms(16, 17) : 0;
    this.queryReadbackBuf.unmap();
    return {
      vmInjectMs,
      jfaMs,
      radianceCascadesMs,
      spectralTonemapMs,
      rdQuantizeMs,
      vmOverlayMs,
      msdfWearMs,
      volumetricMs,
      depthStrataMs,
      totalMs:
        vmInjectMs +
        jfaMs +
        radianceCascadesMs +
        spectralTonemapMs +
        rdQuantizeMs +
        vmOverlayMs +
        msdfWearMs +
        volumetricMs +
        depthStrataMs,
    };
  }

  public get outputTexture(): GPUTexture {
    return this.colorTex;
  }

  /** Texture view for the Round 14 vellum compositor (world sampling). */
  public get outputTextureView(): GPUTextureView {
    return this.colorView;
  }

  public get sceneOpticsBuffer(): GPUBuffer {
    return this.sceneOpticsBuf;
  }

  public get radianceSpectralBuffer(): GPUBuffer {
    return this.radianceSpectralBuf;
  }

  public dispose(): void {
    if (this.disposed) return;
    for (const tex of [this.atlasTex, this.sceneSdfTex, this.tonemappedTex, this.colorTex]) {
      tex.destroy();
    }
    this.glyphTex?.destroy();
    this.volUniformBuf?.destroy();
    for (const buf of [
      this.lutBuf,
      this.bucketsBuf,
      this.glyphFastBuf,
      this.codepointLutBuf,
      this.vmRamBuf,
      this.vmHeatmapBuf,
      this.vmFaultBuf,
      this.sceneOpticsBuf,
      this.jfaBufA,
      this.jfaBufB,
      this.cascadeBufA,
      this.cascadeBufB,
      this.bounceBufA,
      this.bounceBufB,
      this.radianceSpectralBuf,
      this.quantizedBuf,
      this.wearBuf,
      this.cellWearBuf,
      this.borderIrradianceBuf,
      this.borderReadbackBuf,
      this.vmFusionUniformBuf,
      this.jfaUniformBuf,
      this.rcUniformBuf,
      this.tonemapUniformBuf,
      this.renderUniformBuf,
      this.qiSourceBuf,
      this.qiGlyphBuf,
      this.qiMaskBuf,
      this.acousticPressureBuf,
      this.acousticSidecarBuf,
      this.acousticReadbackBuf,
      this.acousticUniformBuf,
      this.queryResolveBuf,
      this.queryReadbackBuf,
      this.colorReadbackBuf,
      this.spectralReadbackBuf,
      this.quantizedReadbackBuf,
    ]) {
      buf?.destroy();
    }
    this.querySet?.destroy();
    this.device.ledger.dispose();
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

export { RD_GLYPH_COUNT };

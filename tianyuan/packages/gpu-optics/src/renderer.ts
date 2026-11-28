import { DEFAULT_LAMBDA_EDGE, DEFAULT_LAMBDA_RATE, SCREEN_COLS, SCREEN_ROWS, decodePolarityWord } from "@tianyuan/shared-abi";
import { buildBucketShellPool, buildFastGlyphTable, makeUniform, type OpticsAssetData } from "./assets.ts";
import { OpticsDevice } from "./device.ts";
import { shaderSource } from "./msdfWear.ts";

/**
 * Round 12 acoustic-wear uniforms. The WebGPU path rebuilds them inside the
 * sidecar compute pass; the WebGL2 fallback needs the same values to evaluate
 * the identical scratch formula in the fragment shader.
 */
export interface AcousticWearUniforms {
  /** Circle-of-confusion fraction in `[0,1]`; far scratches soften with `1 - cocT`. */
  readonly cocT: number;
  /** Double-click impulse envelope in `[0,1]`. */
  readonly impulseEnvelope: number;
  /** Overall scratch gain. */
  readonly intensity: number;
  /** Pressure below this magnitude never produces a scratch. */
  readonly pressureThreshold: number;
  /** Screen-cell size in scene units. */
  readonly pixelSize: number;
  /** Deterministic salt for the four hashed crack directions. */
  readonly salt: number;
}

export interface OpticsFrame {
  readonly source: Uint8Array; readonly width: number; readonly height: number;
  readonly polarity: number; readonly wear: number;
  readonly lambdaEdge?: number; readonly lambdaRate?: number;
  readonly cells?: Uint32Array;
  readonly skipQuantize?: boolean;
  /** Round 12 acoustic-wear state; absent means a silent field. */
  readonly acousticWear?: AcousticWearUniforms;
}

/** Duty is evaluated at half viewport resolution, bounded to 1024x512 (4x4 physical samples per logical cell). */
export function dutyResolution(width: number, height: number): [number, number] {
  return [
    Math.min(1024, Math.max(SCREEN_COLS * 4, Math.ceil(width / 2))),
    Math.min(512, Math.max(SCREEN_ROWS * 4, Math.ceil(height / 2))),
  ];
}

export async function checkedShader(gpu: GPUDevice, relative: string): Promise<GPUShaderModule> {
  const module = gpu.createShaderModule({ code: shaderSource(relative) });
  const info = await module.getCompilationInfo();
  const problems = info.messages.filter((message) => message.type !== "info");
  if (problems.length > 0) throw new Error(problems.map((message) => `${message.type}: ${message.message}`).join("\n"));
  return module;
}

export class WebGpuOptics {
  private readonly source: GPUTexture;
  private readonly lut: GPUBuffer;
  private readonly buckets: GPUBuffer;
  private readonly glyphFast: GPUBuffer;
  private readonly cells: GPUBuffer;
  private readonly wear: GPUBuffer;
  /** Round 12 acoustic-wear sidecar bound to the MSDF shader; silent by default here. */
  private readonly acousticSidecar: GPUBuffer;
  private readonly uniform: GPUBuffer;
  private readonly atlas: GPUTexture;
  private readonly pigment: GPUTexture;
  private readonly color: GPUTexture;
  private readonly colorView: GPUTextureView;
  private readonly duty: GPUTexture;
  private readonly dutyView: GPUTextureView;
  private readonly sampler: GPUSampler;
  private readonly quantize: GPUComputePipeline;
  private readonly renderPipeline: GPURenderPipeline;
  private readonly mask: GPURenderPipeline;
  private readonly quantizeGroup: GPUBindGroup;
  private readonly renderGroup: GPUBindGroup;
  private readonly query: GPUQuerySet | null;
  private readonly timing: GPUBuffer | null;
  private readonly readback: GPUBuffer | null;
  private readonly output: GPUBuffer;
  private readonly dutyReadback: GPUBuffer;
  private readonly dutyStride: number;
  private readonly sourceBytes: Uint8Array<ArrayBuffer>;
  private readonly uniformBytes = makeUniform(1, 1, 0, 0, DEFAULT_LAMBDA_EDGE, DEFAULT_LAMBDA_RATE);
  private readonly wearBuffer = new ArrayBuffer(SCREEN_COLS * SCREEN_ROWS * 16);
  private readonly wearFloats = new Float32Array(this.wearBuffer);
  private readonly wearWords = new Uint32Array(this.wearBuffer);
  private readonly cellBytes = new Uint32Array(SCREEN_COLS * SCREEN_ROWS * 4);
  private readonly dutyBytes: Uint8Array;
  private disposed = false;

  public static async create(device: OpticsDevice, assets: OpticsAssetData, width: number, height: number): Promise<WebGpuOptics> {
    const gpu = device.gpu;
    if (gpu === null) throw new Error("WebGPU renderer requires a WebGPU device");
    const quantizeModule = await checkedShader(gpu, "rd_ascii_quantize.wgsl");
    const renderModule = await checkedShader(gpu, "msdf_wear_render.wgsl");
    return new WebGpuOptics(device, assets, width, height, quantizeModule, renderModule);
  }

  public constructor(private readonly device: OpticsDevice, assets: OpticsAssetData, width: number, height: number, quantizeModule: GPUShaderModule, renderModule: GPUShaderModule) {
    const gpu = device.gpu;
    if (gpu === null) throw new Error("WebGPU renderer requires a WebGPU device");
    const [dutyWidth, dutyHeight] = dutyResolution(width, height);
    this.dutyStride = Math.ceil(dutyWidth / 256) * 256;
    this.sourceBytes = new Uint8Array(new ArrayBuffer(width * height * 4));
    const whitePigment = new Uint8Array(new ArrayBuffer(width * height * 4)).fill(255);
    this.dutyBytes = new Uint8Array(width * height);
    this.source = gpu.createTexture({ size: [width, height], format: "rgba8unorm", usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    this.atlas = gpu.createTexture({ size: [assets.atlasWidth, assets.atlasHeight, 6], format: "rgba8unorm", usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    for (let layer = 0; layer < 6; layer++) {
      const pixels = assets.atlas[layer];
      if (pixels === undefined) throw new Error("Missing authentic MSDF atlas layer");
      gpu.queue.writeTexture({ texture: this.atlas, origin: [0, 0, layer] }, new Uint8Array(pixels), { bytesPerRow: assets.atlasWidth * 4, rowsPerImage: assets.atlasHeight }, [assets.atlasWidth, assets.atlasHeight, 1]);
    }
    const shellPool = buildBucketShellPool(assets.buckets);
    const fastTable = buildFastGlyphTable(assets.lut);
    this.lut = gpu.createBuffer({ size: assets.lut.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    this.buckets = gpu.createBuffer({ size: assets.buckets.byteLength + shellPool.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    this.glyphFast = gpu.createBuffer({ size: fastTable.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    this.cells = gpu.createBuffer({ size: SCREEN_COLS * SCREEN_ROWS * 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC });
    this.wear = gpu.createBuffer({ size: SCREEN_COLS * SCREEN_ROWS * 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    // Round 12: the diagnostic harness never drives the acoustic wear, so it
    // binds a zero-filled 16 B/cell sidecar and the scratch stays silent.
    this.acousticSidecar = gpu.createBuffer({ size: SCREEN_COLS * SCREEN_ROWS * 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    this.uniform = gpu.createBuffer({ size: 64, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.pigment = gpu.createTexture({ size: [width, height], format: "rgba8unorm", usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    gpu.queue.writeTexture({ texture: this.pigment }, whitePigment, { bytesPerRow: width * 4 }, [width, height]);
    this.color = gpu.createTexture({ size: [width, height], format: "rgba8unorm", usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
    this.colorView = this.color.createView();
    this.duty = gpu.createTexture({ size: [dutyWidth, dutyHeight], format: "r8uint", usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
    this.dutyView = this.duty.createView();
    this.sampler = gpu.createSampler({ minFilter: "linear", magFilter: "linear", mipmapFilter: "nearest" });
    gpu.queue.writeBuffer(this.lut, 0, assets.lut);
    gpu.queue.writeBuffer(this.buckets, 0, new Uint32Array(assets.buckets));
    gpu.queue.writeBuffer(this.buckets, assets.buckets.byteLength, shellPool);
    gpu.queue.writeBuffer(this.glyphFast, 0, fastTable);
    const computeLayout = gpu.createPipelineLayout({ bindGroupLayouts: [gpu.createBindGroupLayout({ entries: [
      { binding: 0, visibility: GPUShaderStage.COMPUTE, texture: { sampleType: "float" } },
      { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
      { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
      { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
      { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
      { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
    ] })] });
    this.quantize = gpu.createComputePipeline({ layout: computeLayout, compute: { module: quantizeModule, entryPoint: "main" } });
    const renderLayout = gpu.createPipelineLayout({ bindGroupLayouts: [gpu.createBindGroupLayout({ entries: [
      { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float", viewDimension: "2d-array" } },
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: "filtering" } },
      { binding: 2, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "read-only-storage" } },
      { binding: 3, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "read-only-storage" } },
      { binding: 4, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "uniform" } },
      { binding: 5, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
      { binding: 6, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "read-only-storage" } },
      { binding: 7, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "read-only-storage" } },
    ] })] });
    this.renderPipeline = gpu.createRenderPipeline({ layout: renderLayout, vertex: { module: renderModule, entryPoint: "vertex" }, fragment: { module: renderModule, entryPoint: "render", targets: [{ format: "rgba8unorm" }] }, primitive: { topology: "triangle-list" } });
    this.mask = gpu.createRenderPipeline({ layout: renderLayout, vertex: { module: renderModule, entryPoint: "vertex" }, fragment: { module: renderModule, entryPoint: "duty_mask", targets: [{ format: "r8uint" }] }, primitive: { topology: "triangle-list" } });
    this.quantizeGroup = gpu.createBindGroup({ layout: this.quantize.getBindGroupLayout(0), entries: [
      { binding: 0, resource: this.source.createView() }, { binding: 1, resource: { buffer: this.lut } },
      { binding: 2, resource: { buffer: this.buckets } }, { binding: 3, resource: { buffer: this.cells } },
      { binding: 4, resource: { buffer: this.uniform } }, { binding: 5, resource: { buffer: this.glyphFast } },
    ] });
    this.renderGroup = gpu.createBindGroup({ layout: this.renderPipeline.getBindGroupLayout(0), entries: [
      { binding: 0, resource: this.atlas.createView({ dimension: "2d-array" }) }, { binding: 1, resource: this.sampler },
      { binding: 2, resource: { buffer: this.cells } }, { binding: 3, resource: { buffer: this.wear } },
      { binding: 4, resource: { buffer: this.uniform } }, { binding: 5, resource: this.pigment.createView() }, { binding: 6, resource: { buffer: this.lut } },
      { binding: 7, resource: { buffer: this.acousticSidecar } },
    ] });
    this.query = device.capabilities.timestampQuery ? gpu.createQuerySet({ type: "timestamp", count: 6 }) : null;
    this.timing = this.query === null ? null : gpu.createBuffer({ size: 48, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
    this.readback = this.timing === null ? null : gpu.createBuffer({ size: 48, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    this.output = gpu.createBuffer({ size: SCREEN_COLS * SCREEN_ROWS * 16, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    this.dutyReadback = gpu.createBuffer({ size: this.dutyStride * dutyHeight, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    device.ledger.reserve("atlas", assets.atlasWidth * assets.atlasHeight * 6 * 4, "texture");
    device.ledger.reserve("rd-lut", assets.lut.byteLength + assets.buckets.byteLength + fastTable.byteLength, "buffer");
    device.ledger.reserve("quantized-cells", SCREEN_COLS * SCREEN_ROWS * 16, "buffer");
    device.ledger.reserve("source-color-duty", width * height * 9 + dutyWidth * dutyHeight, "texture");
  }

  public async render(frame: OpticsFrame): Promise<void> {
    if (this.disposed) throw new Error("Renderer has been disposed");
    const gpu = this.device.gpu;
    if (gpu === null || frame.source.length !== this.sourceBytes.length) throw new Error("Invalid optical source dimensions");
    this.sourceBytes.set(frame.source);
    gpu.queue.writeTexture({ texture: this.source }, this.sourceBytes, { bytesPerRow: frame.width * 4 }, [frame.width, frame.height]);
    const polarity = decodePolarityWord(frame.polarity);
    gpu.queue.writeBuffer(this.uniform, 0, makeUniform(frame.width, frame.height, polarity, frame.wear, frame.lambdaEdge ?? DEFAULT_LAMBDA_EDGE, frame.lambdaRate ?? DEFAULT_LAMBDA_RATE, this.uniformBytes));
    for (let i = 0; i < SCREEN_COLS * SCREEN_ROWS; i++) {
      this.wearFloats[i * 4] = 1.0;
      this.wearWords[i * 4 + 1] = frame.cells?.[i * 4 + 2] ?? 0;
    }
    gpu.queue.writeBuffer(this.wear, 0, this.wearBuffer);
    const encoder = gpu.createCommandEncoder();
    const timestamps = this.query === null ? undefined : { querySet: this.query, beginningOfPassWriteIndex: 0, endOfPassWriteIndex: 1 };
    const compute = encoder.beginComputePass(timestamps === undefined ? {} : { timestampWrites: timestamps });
    compute.setPipeline(this.quantize); compute.setBindGroup(0, this.quantizeGroup); compute.dispatchWorkgroups(SCREEN_COLS, SCREEN_ROWS / 4); compute.end();
    const maskDescriptor: GPURenderPassDescriptor = { colorAttachments: [{ view: this.dutyView, clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: "clear", storeOp: "store" }] };
    if (this.query !== null) maskDescriptor.timestampWrites = { querySet: this.query, beginningOfPassWriteIndex: 2, endOfPassWriteIndex: 3 };
    const maskPass = encoder.beginRenderPass(maskDescriptor);
    maskPass.setPipeline(this.mask); maskPass.setBindGroup(0, this.renderGroup); maskPass.draw(3); maskPass.end();
    const renderDescriptor: GPURenderPassDescriptor = { colorAttachments: [{ view: this.colorView, clearValue: { r: 0, g: 0, b: 0, a: 1 }, loadOp: "clear", storeOp: "store" }] };
    if (this.query !== null) renderDescriptor.timestampWrites = { querySet: this.query, beginningOfPassWriteIndex: 4, endOfPassWriteIndex: 5 };
    const renderPass = encoder.beginRenderPass(renderDescriptor);
    renderPass.setPipeline(this.renderPipeline); renderPass.setBindGroup(0, this.renderGroup); renderPass.draw(3); renderPass.end();
    encoder.copyBufferToBuffer(this.cells, 0, this.output, 0, this.cells.size);
    encoder.copyTextureToBuffer({ texture: this.duty }, { buffer: this.dutyReadback, bytesPerRow: this.dutyStride }, [this.duty.width, this.duty.height]);
    if (this.query !== null && this.timing !== null && this.readback !== null) {
      encoder.resolveQuerySet(this.query, 0, 6, this.timing, 0); encoder.copyBufferToBuffer(this.timing, 0, this.readback, 0, 48);
    }
    gpu.queue.submit([encoder.finish()]);
    await gpu.queue.onSubmittedWorkDone();
  }

  public async readCells(): Promise<Uint32Array> {
    await this.output.mapAsync(GPUMapMode.READ);
    this.cellBytes.set(new Uint32Array(this.output.getMappedRange())); this.output.unmap(); return this.cellBytes;
  }

  public async readDutyMask(): Promise<Uint8Array> {
    await this.dutyReadback.mapAsync(GPUMapMode.READ);
    const packed = new Uint8Array(this.dutyReadback.getMappedRange());
    const width = this.duty.width, height = this.duty.height, output = this.dutyBytes;
    for (let y = 0; y < height; y++) output.set(packed.subarray(y * this.dutyStride, y * this.dutyStride + width), y * width);
    this.dutyReadback.unmap();
    return output.subarray(0, width * height);
  }

  public async timings(): Promise<{ quantizeMs: number; wearMs: number } | null> {
    if (this.readback === null) return null;
    await this.readback.mapAsync(GPUMapMode.READ);
    const ticks = new BigUint64Array(this.readback.getMappedRange());
    const maskNs = Number((ticks[3] ?? 0n) - (ticks[2] ?? 0n));
    const renderNs = Number((ticks[5] ?? 0n) - (ticks[4] ?? 0n));
    const result = { quantizeMs: Number((ticks[1] ?? 0n) - (ticks[0] ?? 0n)) / 1e6, wearMs: (maskNs + renderNs) / 1e6 };
    this.readback.unmap(); return result;
  }

  public dispose(): void {
    if (this.disposed) return;
    for (const texture of [this.source, this.atlas, this.pigment, this.color, this.duty]) texture.destroy();
    for (const buffer of [this.lut, this.buckets, this.glyphFast, this.cells, this.wear, this.acousticSidecar, this.uniform, this.output, this.dutyReadback, this.timing, this.readback]) buffer?.destroy();
    this.query?.destroy(); this.device.ledger.dispose(); this.disposed = true;
  }
}

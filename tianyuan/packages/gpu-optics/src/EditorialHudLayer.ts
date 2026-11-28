import {
  EDITORIAL_INSTANCE_BYTES,
  EDITORIAL_INSTANCE_FLOATS,
  EDITORIAL_MAX_INSTANCES,
  EDITORIAL_UNIFORM_BYTES,
} from "@tianyuan/shared-abi";
import type { VramLedger } from "./device.ts";
import type { EditorialBatch, EditorialFont } from "./editorialAtlas.ts";
import { shaderSource } from "./msdfWear.ts";
import { VellumWorldSource } from "./VellumPass.ts";

/** Frame-level inputs of the editorial layer besides the instance batch. */
export interface EditorialFrameUniforms {
  timeSec: number;
  revealCenterX: number;
  revealHalfWidth: number;
  revealFeather: number;
  revealEnabled: boolean;
  layerAlpha: number;
  /** 0 = yang paper/ink, 1 = yin rubbing (night polarity). */
  nightPolarity: number;
}

export function createEditorialFrameUniforms(): EditorialFrameUniforms {
  return { timeSec: 0, revealCenterX: 0, revealHalfWidth: 0, revealFeather: 1, revealEnabled: false, layerAlpha: 1, nightPolarity: 0 };
}

/**
 * Change tracking shared by both backends: a frame is drawn only when the
 * instance batch, the uniforms or the backing size differ from the last
 * presented frame, so a still guide costs zero draws.
 */
export class EditorialChangeTracker {
  private readonly previous = new Float32Array(EDITORIAL_MAX_INSTANCES * EDITORIAL_INSTANCE_FLOATS);
  private previousCount = -1;
  private readonly previousUniforms = new Float32Array(EDITORIAL_UNIFORM_BYTES / 4);
  public readonly uniforms = new Float32Array(EDITORIAL_UNIFORM_BYTES / 4);
  /** Why the last `update` decided to redraw; for diagnostics only. */
  public lastDirtyReason = "initial";

  /** Packs the uniforms and returns true when the frame must be redrawn. */
  public update(batch: EditorialBatch, frame: EditorialFrameUniforms, cssWidth: number, cssHeight: number): boolean {
    const u = this.uniforms;
    u[0] = cssWidth; u[1] = cssHeight; u[2] = batch.dpr; u[3] = 0;
    u[4] = frame.revealCenterX; u[5] = frame.revealHalfWidth; u[6] = frame.revealFeather; u[7] = frame.revealEnabled ? 1 : 0;
    u[8] = frame.layerAlpha; u[9] = frame.nightPolarity; u[10] = 0; u[11] = 0;
    let reason = "clean";
    if (batch.count !== this.previousCount) reason = "count";
    for (let i = 0; reason === "clean" && i < u.length; i += 1) {
      if (u[i] !== this.previousUniforms[i]) reason = "uniforms";
    }
    const floats = batch.count * EDITORIAL_INSTANCE_FLOATS;
    for (let i = 0; reason === "clean" && i < floats; i += 1) {
      if (batch.data[i] !== this.previous[i]) reason = "instances";
    }
    if (reason === "clean") {
      this.lastDirtyReason = reason;
      return false;
    }
    this.lastDirtyReason = reason;
    this.previous.set(batch.data.subarray(0, floats));
    this.previousUniforms.set(u);
    this.previousCount = batch.count;
    // Shader time is not used for animation (the CPU bakes it into alpha), so
    // it is written after the comparison and never forces a redraw by itself.
    u[3] = frame.timeSec;
    return true;
  }

  public invalidate(): void {
    this.previousCount = -1;
    this.lastDirtyReason = "invalidated";
  }
}

/**
 * WebGPU editorial layer: its own premultiplied-alpha canvas configured on
 * the instrument's GPUDevice, one render pass and one instanced draw.
 */
export class EditorialHudLayer {
  public drawCount = 0;
  public presentedFrames = 0;
  private readonly gpu: GPUDevice;
  private readonly context: GPUCanvasContext;
  private readonly canvas: HTMLCanvasElement;
  private readonly pipeline: GPURenderPipeline;
  private bindGroup: GPUBindGroup;
  private readonly bindGroupLayout: GPUBindGroupLayout;
  private readonly vellum: VellumWorldSource;
  private readonly uniformBuffer: GPUBuffer;
  private readonly instanceBuffer: GPUBuffer;
  private readonly atlas: GPUTexture;
  private readonly tracker = new EditorialChangeTracker();
  private readonly colorAttachment: GPURenderPassColorAttachment;
  private readonly passDescriptor: GPURenderPassDescriptor;
  private readonly ledger: VramLedger | null;
  private disposed = false;

  public constructor(gpu: GPUDevice, canvas: HTMLCanvasElement, format: GPUTextureFormat, font: EditorialFont, atlasPixels: Uint8Array<ArrayBuffer>, ledger: VramLedger | null = null) {
    if (atlasPixels.byteLength !== font.atlasWidth * font.atlasHeight * 4) throw new Error("Editorial atlas pixels do not match the manifest size");
    const context = canvas.getContext("webgpu");
    if (context === null) throw new Error("Editorial canvas has no WebGPU context");
    this.gpu = gpu;
    this.canvas = canvas;
    this.context = context;
    this.ledger = ledger;
    context.configure({ device: gpu, format, alphaMode: "premultiplied" });
    this.atlas = gpu.createTexture({ label: "r13-editorial-atlas", size: [font.atlasWidth, font.atlasHeight], format: "rgba8unorm", usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    gpu.queue.writeTexture({ texture: this.atlas }, atlasPixels, { bytesPerRow: font.atlasWidth * 4, rowsPerImage: font.atlasHeight }, [font.atlasWidth, font.atlasHeight]);
    this.uniformBuffer = gpu.createBuffer({ label: "r13-editorial-uniforms", size: EDITORIAL_UNIFORM_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.instanceBuffer = gpu.createBuffer({ label: "r13-editorial-instances", size: EDITORIAL_MAX_INSTANCES * EDITORIAL_INSTANCE_BYTES, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    ledger?.reserve("r13-editorial-atlas", font.atlasWidth * font.atlasHeight * 4, "texture");
    ledger?.reserve("r13-editorial-instances", EDITORIAL_MAX_INSTANCES * EDITORIAL_INSTANCE_BYTES + EDITORIAL_UNIFORM_BYTES, "buffer");
    const module = gpu.createShaderModule({ label: "r13-editorial-hud", code: shaderSource("guide_editorial_hud.wgsl") });
    const layout = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: "uniform" } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: "filtering" } },
        { binding: 3, visibility: GPUShaderStage.VERTEX, buffer: { type: "read-only-storage" } },
        // Round 14 vellum: the live world frame sampled under the paper sheet.
        { binding: 4, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
        { binding: 5, visibility: GPUShaderStage.FRAGMENT, sampler: { type: "filtering" } },
      ],
    });
    this.bindGroupLayout = layout;
    this.vellum = new VellumWorldSource(gpu);
    this.pipeline = gpu.createRenderPipeline({
      label: "r13-editorial-hud",
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [layout] }),
      vertex: { module, entryPoint: "vs_main" },
      fragment: {
        module,
        entryPoint: "fs_main",
        targets: [{
          format,
          blend: {
            color: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
            alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
          },
        }],
      },
      primitive: { topology: "triangle-strip" },
    });
    this.bindGroup = this.buildBindGroup();
    // The view is replaced by the swap-chain texture before every pass; the
    // descriptor itself is reused so presenting a frame allocates no literals.
    this.colorAttachment = { view: this.atlas.createView(), clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: "clear", storeOp: "store" };
    this.passDescriptor = { label: "r13-editorial-pass", colorAttachments: [this.colorAttachment] };
  }

  private buildBindGroup(): GPUBindGroup {
    return this.gpu.createBindGroup({
      layout: this.bindGroupLayout,
      entries: [
        { binding: 0, resource: { buffer: this.uniformBuffer } },
        { binding: 1, resource: this.atlas.createView() },
        { binding: 2, resource: this.vellum.samplerRef },
        { binding: 3, resource: { buffer: this.instanceBuffer } },
        { binding: 4, resource: this.vellum.sampleSource },
        { binding: 5, resource: this.vellum.samplerRef },
      ],
    });
  }

  /**
   * Supplies the real world frame for vellum sampling. Recreates the bind
   * group only when the view changes (resize, backend swap).
   */
  public setWorldView(view: GPUTextureView | null): void {
    if (!this.vellum.setWorldView(view)) return;
    this.bindGroup = this.buildBindGroup();
    this.tracker.invalidate();
  }

  /** True when a real world frame (not the fallback) is bound for vellum. */
  public get hasWorld(): boolean {
    return this.vellum.hasWorld;
  }

  /** Sizes the backing store in device pixels; returns the effective DPR. */
  public resize(cssWidth: number, cssHeight: number, dpr: number): number {
    const limit = this.gpu.limits.maxTextureDimension2D;
    const effective = Math.max(0.5, Math.min(dpr, limit / Math.max(1, cssWidth), limit / Math.max(1, cssHeight)));
    const width = Math.max(1, Math.round(cssWidth * effective));
    const height = Math.max(1, Math.round(cssHeight * effective));
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
      this.tracker.invalidate();
    }
    return effective;
  }

  /** Draws the batch if anything changed; returns true when a frame was presented. */
  public render(batch: EditorialBatch, frame: EditorialFrameUniforms, cssWidth: number, cssHeight: number): boolean {
    if (this.disposed) return false;
    if (!this.tracker.update(batch, frame, cssWidth, cssHeight)) return false;
    const queue = this.gpu.queue;
    queue.writeBuffer(this.uniformBuffer, 0, this.tracker.uniforms);
    if (batch.count > 0) queue.writeBuffer(this.instanceBuffer, 0, batch.data, 0, batch.count * EDITORIAL_INSTANCE_FLOATS);
    this.colorAttachment.view = this.context.getCurrentTexture().createView();
    const encoder = this.gpu.createCommandEncoder({ label: "r13-editorial" });
    const pass = encoder.beginRenderPass(this.passDescriptor);
    if (batch.count > 0) {
      pass.setPipeline(this.pipeline);
      pass.setBindGroup(0, this.bindGroup);
      pass.draw(4, batch.count);
      this.drawCount += 1;
    }
    pass.end();
    queue.submit([encoder.finish()]);
    this.presentedFrames += 1;
    return true;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.context.unconfigure();
    this.atlas.destroy();
    this.vellum.dispose();
    this.uniformBuffer.destroy();
    this.instanceBuffer.destroy();
    this.ledger?.release("r13-editorial-atlas");
    this.ledger?.release("r13-editorial-instances");
  }
}

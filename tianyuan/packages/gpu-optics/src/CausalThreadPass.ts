/**
 * Round 14 causal-thread compute pass.
 *
 * Uploads the packed 64-byte events to a storage buffer, classifies up to
 * `CAUSAL_EVENT_CAPACITY` (8,192) events on the GPU and asynchronously reads
 * back the full 524,288-byte ring through two staging buffers. Nothing here
 * blocks a frame: the caller encodes the pass only when the log version changed
 * and awaits the readback when it actually needs the classification.
 */

import {
  CAUSAL_EVENT_BYTES,
  CAUSAL_EVENT_CAPACITY,
  CAUSAL_READBACK_BYTES,
} from "@tianyuan/shared-abi";
import { shaderSource } from "./msdfWear.ts";

export const CAUSAL_DIRECT_RESIDUAL_MAX = 0.5;
export const CAUSAL_CONDITIONAL_MIN_GAIN = 0.25;
export const CAUSAL_INPUT_WINDOW_SEC = 0.25;
export const CAUSAL_PARENT_WINDOW = 32;

export interface CausalThreadStats {
  readonly capacity: number;
  readonly readbackBytes: number;
  readonly dispatches: number;
  readonly readbacks: number;
}

export class CausalThreadPass {
  public dispatches = 0;
  public readbacks = 0;
  private readonly gpu: GPUDevice;
  private readonly capacity: number;
  private readonly pipeline: GPUComputePipeline;
  private readonly bindGroup: GPUBindGroup;
  private readonly paramsBuf: GPUBuffer;
  private readonly inputBuf: GPUBuffer;
  private readonly outputBuf: GPUBuffer;
  private readonly staging: GPUBuffer[];
  private readonly params = new ArrayBuffer(48);
  private readonly paramsView = new DataView(this.params);
  private nextStaging = 0;
  private disposed = false;

  private constructor(gpu: GPUDevice, capacity: number) {
    this.gpu = gpu;
    this.capacity = capacity;
    const bytes = capacity * CAUSAL_EVENT_BYTES;
    this.paramsBuf = gpu.createBuffer({
      label: "causal-params",
      size: 48,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.inputBuf = gpu.createBuffer({
      label: "causal-events-in",
      size: bytes,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.outputBuf = gpu.createBuffer({
      label: "causal-events-out",
      size: bytes,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
    });
    this.staging = [0, 1].map((i) =>
      gpu.createBuffer({
        label: `causal-staging-${i}`,
        size: bytes,
        usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
      }),
    );
    this.paramsView.setUint32(0, 0, true);
    this.paramsView.setUint32(4, capacity, true);
    this.paramsView.setFloat32(16, CAUSAL_DIRECT_RESIDUAL_MAX, true);
    this.paramsView.setFloat32(20, CAUSAL_CONDITIONAL_MIN_GAIN, true);
    this.paramsView.setFloat32(24, CAUSAL_INPUT_WINDOW_SEC, true);
    this.paramsView.setUint32(32, CAUSAL_PARENT_WINDOW, true);
    gpu.queue.writeBuffer(this.paramsBuf, 0, this.params);

    const module = gpu.createShaderModule({ label: "causal_thread.wgsl", code: shaderSource("causal_thread.wgsl") });
    const layout = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
      ],
    });
    this.pipeline = gpu.createComputePipeline({
      label: "causal-classify",
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [layout] }),
      compute: { module, entryPoint: "causal_classify" },
    });
    this.bindGroup = gpu.createBindGroup({
      layout,
      entries: [
        { binding: 0, resource: { buffer: this.paramsBuf } },
        { binding: 1, resource: { buffer: this.inputBuf } },
        { binding: 2, resource: { buffer: this.outputBuf } },
      ],
    });
  }

  public static async create(gpu: GPUDevice, capacity = CAUSAL_EVENT_CAPACITY): Promise<CausalThreadPass> {
    const pass = new CausalThreadPass(gpu, capacity);
    // Surface shader compile errors at creation, not on the first classify.
    const module = gpu.createShaderModule({ label: "causal_thread-check", code: shaderSource("causal_thread.wgsl") });
    const info = await module.getCompilationInfo();
    const errors = info.messages.filter((m) => m.type === "error");
    if (errors.length > 0) {
      pass.dispose();
      throw new Error(`causal_thread.wgsl failed to compile:\n${errors.map((m) => m.message).join("\n")}`);
    }
    return pass;
  }

  public get readbackBytes(): number {
    return this.capacity * CAUSAL_EVENT_BYTES;
  }

  /** Uploads the packed ring; `payload.byteLength` must cover the live events. */
  public upload(payload: ArrayBuffer, count: number): void {
    const live = Math.max(0, Math.min(count, this.capacity));
    if (live === 0) return;
    const bytes = live * CAUSAL_EVENT_BYTES;
    this.gpu.queue.writeBuffer(this.inputBuf, 0, payload, 0, bytes);
    this.paramsView.setUint32(0, live, true);
    this.gpu.queue.writeBuffer(this.paramsBuf, 0, this.params);
  }

  /** Encodes the classify dispatch + async readback copy into `encoder`. */
  public encode(encoder: GPUCommandEncoder, count: number): number {
    const live = Math.max(0, Math.min(count, this.capacity));
    const workgroups = Math.max(1, Math.ceil(live / 64));
    const pass = encoder.beginComputePass({ label: "causal-classify" });
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.bindGroup);
    pass.dispatchWorkgroups(workgroups);
    pass.end();
    const slot = this.nextStaging;
    this.nextStaging = (this.nextStaging + 1) % 2;
    encoder.copyBufferToBuffer(this.outputBuf, 0, this.staging[slot]!, 0, live * CAUSAL_EVENT_BYTES);
    this.dispatches += 1;
    return slot;
  }

  /** Awaits the GPU and returns the classified words of one staging slot. */
  public async read(slot: number): Promise<Uint32Array> {
    await this.gpu.queue.onSubmittedWorkDone();
    const buffer = this.staging[slot]!;
    await buffer.mapAsync(GPUMapMode.READ);
    const copy = new Uint32Array(buffer.getMappedRange().slice(0));
    buffer.unmap();
    this.readbacks += 1;
    return copy;
  }

  public stats(): CausalThreadStats {
    return {
      capacity: this.capacity,
      readbackBytes: this.readbackBytes,
      dispatches: this.dispatches,
      readbacks: this.readbacks,
    };
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.paramsBuf.destroy();
    this.inputBuf.destroy();
    this.outputBuf.destroy();
    for (const buffer of this.staging) buffer.destroy();
  }
}

export { CAUSAL_READBACK_BYTES };

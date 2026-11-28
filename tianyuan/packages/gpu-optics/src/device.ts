import { VRAM_BUDGET_BYTES } from "@tianyuan/shared-abi";

export type OpticsBackend = "webgpu" | "webgl2";
export interface OpticsCapabilities {
  readonly backend: OpticsBackend;
  readonly timestampQuery: boolean;
  readonly shaderF16: boolean;
  readonly software: boolean;
  readonly adapter: string;
}
export interface OpticsDeviceOptions {
  readonly backend?: "auto" | OpticsBackend;
  readonly canvas?: HTMLCanvasElement | OffscreenCanvas;
  readonly webgpu?: GPUDevice;
  readonly webgl2?: WebGL2RenderingContext;
}
interface LedgerRecord { readonly id: string; bytes: number; readonly kind: "buffer" | "texture" }

/** Owns accounting, never GPU memory implicitly allocated by another package. */
export class VramLedger {
  private readonly allocations = new Map<string, LedgerRecord>();
  public constructor(private readonly report: (message: string) => void = console.warn) {}
  public reserve(id: string, bytes: number, kind: LedgerRecord["kind"]): void {
    if (!Number.isSafeInteger(bytes) || bytes < 0) throw new RangeError(`Invalid VRAM allocation: ${id}`);
    const old = this.allocations.get(id)?.bytes ?? 0;
    const total = this.bytes - old + bytes;
    if (total > VRAM_BUDGET_BYTES) {
      this.report(`VRAM budget exceeded: ${id} requests ${bytes} bytes; ledger ${total}/${VRAM_BUDGET_BYTES} bytes.`);
    }
    this.allocations.set(id, { id, bytes, kind });
  }
  public release(id: string): void { this.allocations.delete(id); }
  public get bytes(): number { let total = 0; for (const item of this.allocations.values()) total += item.bytes; return total; }
  public snapshot(): readonly LedgerRecord[] { return [...this.allocations.values()]; }
  public dispose(): void { this.allocations.clear(); }
}

export class OpticsDevice {
  public readonly ledger = new VramLedger();
  private constructor(
    public readonly capabilities: OpticsCapabilities,
    public readonly gpu: GPUDevice | null,
    public readonly gl: WebGL2RenderingContext | null,
  ) {}

  public static async create(options: OpticsDeviceOptions = {}): Promise<OpticsDevice> {
    if (options.webgpu !== undefined) return OpticsDevice.fromGpu(options.webgpu);
    if (options.webgl2 !== undefined) return OpticsDevice.fromGl(options.webgl2);
    if (options.backend !== "webgl2" && typeof navigator !== "undefined" && navigator.gpu !== undefined) {
      try {
        const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
        if (adapter !== null) {
          const features: GPUFeatureName[] = [];
          if (adapter.features.has("timestamp-query")) features.push("timestamp-query");
          if (adapter.features.has("shader-f16")) features.push("shader-f16");
          const device = await adapter.requestDevice({ requiredFeatures: features });
          const info = adapter.info;
          return new OpticsDevice({
            backend: "webgpu", timestampQuery: features.includes("timestamp-query"),
            shaderF16: features.includes("shader-f16"), adapter: `${info.vendor} ${info.architecture} ${info.device}`,
            software: /swiftshader|llvmpipe|lavapipe|software/i.test(`${info.vendor} ${info.architecture} ${info.device} ${info.description}`),
          }, device, null);
        }
      } catch {
        if (options.backend === "webgpu") throw new Error("WebGPU was explicitly requested but could not be initialized");
      }
    }
    if (options.backend === "webgpu") throw new Error("WebGPU is unavailable");
    if (options.canvas === undefined) throw new Error("WebGL2 fallback requires an OffscreenCanvas or HTMLCanvasElement");
    const gl = options.canvas.getContext("webgl2", { antialias: false, alpha: false });
    if (gl === null) throw new Error("Neither WebGPU nor WebGL2 is available");
    return OpticsDevice.fromGl(gl);
  }

  private static fromGpu(gpu: GPUDevice): OpticsDevice {
    return new OpticsDevice({ backend: "webgpu", timestampQuery: gpu.features.has("timestamp-query"), shaderF16: gpu.features.has("shader-f16"), software: false, adapter: "externally supplied WebGPU device" }, gpu, null);
  }
  private static fromGl(gl: WebGL2RenderingContext): OpticsDevice {
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const name = info === null ? gl.getParameter(gl.RENDERER) as string : gl.getParameter(info.UNMASKED_RENDERER_WEBGL) as string;
    return new OpticsDevice({ backend: "webgl2", timestampQuery: gl.getExtension("EXT_disjoint_timer_query_webgl2") !== null, shaderF16: false, software: /swiftshader|llvmpipe|lavapipe|software/i.test(name), adapter: name }, null, gl);
  }

  public dispose(): void {
    if (this.gl !== null) {
      const lose = this.gl.getExtension("WEBGL_lose_context");
      lose?.loseContext();
    }
    this.ledger.dispose();
  }
}

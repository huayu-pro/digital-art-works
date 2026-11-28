/**
 * Round 14 vellum world source.
 *
 * The vellum compositor lives in `guide_editorial_hud.wgsl`; this class owns
 * the one GPU resource it needs beyond the atlas: the real world frame that the
 * paper sheet samples. When no frame is supplied (WebGL2, or before the first
 * optics frame) a 1×1 black reference is bound so the sheet renders as paper
 * only — never as a stale or uninitialised texture.
 */

export const VELLUM_PAPER_WEIGHT = 0.86;
export const VELLUM_WORLD_WEIGHT = 0.14;

export class VellumWorldSource {
  private readonly fallback: GPUTexture;
  private readonly sampler: GPUSampler;
  private worldView: GPUTextureView | null = null;
  private destroyed = false;

  public constructor(gpu: GPUDevice) {
    this.fallback = gpu.createTexture({
      label: "vellum-world-fallback",
      size: [1, 1],
      format: "rgba8unorm",
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    gpu.queue.writeTexture({ texture: this.fallback }, new Uint8Array([0, 0, 0, 255]), { bytesPerRow: 4 }, [1, 1]);
    this.sampler = gpu.createSampler({
      magFilter: "linear",
      minFilter: "linear",
      addressModeU: "clamp-to-edge",
      addressModeV: "clamp-to-edge",
    });
  }

  public get sampleSource(): GPUTextureView {
    return this.worldView ?? this.fallback.createView();
  }

  public get samplerRef(): GPUSampler {
    return this.sampler;
  }

  public get hasWorld(): boolean {
    return this.worldView !== null;
  }

  /** Sets the live world view; returns true when the binding actually changed. */
  public setWorldView(view: GPUTextureView | null): boolean {
    if (this.worldView === view) return false;
    this.worldView = view;
    return true;
  }

  public dispose(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.fallback.destroy();
    this.worldView = null;
  }
}

import {
  EDITORIAL_ATLAS_MANIFEST_URL,
  EDITORIAL_ATLAS_PNG_URL,
  EditorialBatch,
  EditorialChangeTracker,
  EditorialFont,
  EditorialHudGl,
  EditorialHudLayer,
  createEditorialFrameUniforms,
  type EditorialAtlasManifest,
  type EditorialFrameUniforms,
} from "@tianyuan/gpu-optics";
import type { VramLedger } from "@tianyuan/gpu-optics";

/**
 * Round 13 editorial runtime: loads the guide atlas once, owns the single
 * instance batch and drives whichever backend the instrument selected.
 *
 * The atlas is decoded exactly once, into a `Uint8Array` the font layout
 * expects. `render()` mutates reused uniforms and lets the change tracker
 * decide whether a frame is presented, so a still guide costs zero draws on
 * both WebGPU and WebGL2.
 */

export interface EditorialAtlasAssets {
  readonly font: EditorialFont;
  readonly pixels: Uint8Array<ArrayBuffer>;
}

export interface EditorialReveal {
  centerX: number;
  halfWidth: number;
  feather: number;
  enabled: boolean;
}

export interface EditorialStats {
  readonly backend: "webgpu" | "webgl2" | "none";
  readonly instanceCount: number;
  readonly presentedFrames: number;
  readonly drawCalls: number;
  readonly lastDirtyReason: string;
  readonly missingCodepoints: number;
  readonly atlasGlyphs: number;
  /** WebGPU only: whether vellum panels sample a real world frame. */
  readonly vellumWorld: boolean;
}

async function fetchChecked(url: string): Promise<Response> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Editorial asset fetch failed (${res.status}): ${url}`);
  return res;
}

/** Decodes the atlas PNG into RGBA bytes without touching the DOM. */
export async function decodeEditorialAtlasPixels(blob: Blob, expectedWidth: number, expectedHeight: number): Promise<Uint8Array<ArrayBuffer>> {
  const bitmap = await createImageBitmap(blob);
  try {
    if (bitmap.width !== expectedWidth || bitmap.height !== expectedHeight) {
      throw new Error(`Editorial atlas is ${bitmap.width}x${bitmap.height}, manifest declares ${expectedWidth}x${expectedHeight}`);
    }
    const offscreen = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = offscreen.getContext("2d", { willReadFrequently: true });
    if (ctx === null) throw new Error("OffscreenCanvas 2D is unavailable for the editorial atlas");
    ctx.drawImage(bitmap, 0, 0);
    const image = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    // Copy out of the ImageData view: the font keeps its own stable buffer.
    return new Uint8Array(image.data) as Uint8Array<ArrayBuffer>;
  } finally {
    bitmap.close();
  }
}

export async function loadEditorialAtlas(): Promise<EditorialAtlasAssets> {
  const manifestRes = await fetchChecked(EDITORIAL_ATLAS_MANIFEST_URL);
  const manifest = (await manifestRes.json()) as EditorialAtlasManifest;
  const font = EditorialFont.fromManifest(manifest);
  const pngRes = await fetchChecked(EDITORIAL_ATLAS_PNG_URL);
  const pixels = await decodeEditorialAtlasPixels(await pngRes.blob(), font.atlasWidth, font.atlasHeight);
  if (pixels.byteLength !== font.atlasWidth * font.atlasHeight * 4) {
    throw new Error("Editorial atlas pixels are not RGBA8 at the manifest size");
  }
  return { font, pixels };
}

export class EditorialRuntime {
  public readonly font: EditorialFont;
  public readonly batch: EditorialBatch;
  public readonly tracker = new EditorialChangeTracker();
  private readonly uniforms: EditorialFrameUniforms = createEditorialFrameUniforms();
  private readonly pixels: Uint8Array<ArrayBuffer>;
  private webgpu: EditorialHudLayer | null = null;
  private webgl: EditorialHudGl | null = null;
  private cssWidth = 1;
  private cssHeight = 1;
  private disposed = false;

  public constructor(assets: EditorialAtlasAssets) {
    this.font = assets.font;
    this.pixels = assets.pixels;
    this.batch = new EditorialBatch(this.font);
  }

  public static async load(): Promise<EditorialRuntime> {
    return new EditorialRuntime(await loadEditorialAtlas());
  }

  public attachWebGpu(gpu: GPUDevice, format: GPUTextureFormat, canvas: HTMLCanvasElement, ledger: VramLedger | null = null): void {
    if (this.disposed) return;
    this.webgl?.dispose();
    this.webgl = null;
    this.webgpu?.dispose();
    this.webgpu = new EditorialHudLayer(gpu, canvas, format, this.font, this.pixels, ledger);
    this.tracker.invalidate();
  }

  public attachWebGl(canvas: HTMLCanvasElement): void {
    if (this.disposed) return;
    this.webgpu?.dispose();
    this.webgpu = null;
    this.webgl?.dispose();
    this.webgl = new EditorialHudGl(canvas, this.font, this.pixels);
    this.tracker.invalidate();
  }

  public get backend(): "webgpu" | "webgl2" | "none" {
    if (this.webgpu !== null) return "webgpu";
    if (this.webgl !== null) return "webgl2";
    return "none";
  }

  /** Sizes the editorial backing store in device pixels; returns the effective DPR. */
  public resize(cssWidth: number, cssHeight: number, dpr: number): number {
    this.cssWidth = Math.max(1, cssWidth);
    this.cssHeight = Math.max(1, cssHeight);
    if (this.webgpu !== null) return this.webgpu.resize(this.cssWidth, this.cssHeight, dpr);
    if (this.webgl !== null) return this.webgl.resize(this.cssWidth, this.cssHeight, dpr);
    return dpr;
  }

  /**
   * Builds the frame once and presents it only when something changed.
   * Returns true when a frame was presented.
   */
  public render(timeSec: number, reveal: EditorialReveal, layerAlpha: number, nightPolarity = 0): boolean {
    if (this.disposed) return false;
    const frame = this.uniforms;
    frame.timeSec = timeSec;
    frame.revealCenterX = reveal.centerX;
    frame.revealHalfWidth = reveal.halfWidth;
    frame.revealFeather = reveal.feather;
    frame.revealEnabled = reveal.enabled;
    frame.layerAlpha = layerAlpha;
    frame.nightPolarity = nightPolarity;
    if (this.webgpu !== null) return this.webgpu.render(this.batch, frame, this.cssWidth, this.cssHeight);
    if (this.webgl !== null) return this.webgl.render(this.batch, frame, this.cssWidth, this.cssHeight);
    return false;
  }

  /**
   * Round 14: the world frame the vellum shader samples. `null` removes it and
   * the compositor falls back to its 1×1 black reference (paper only).
   */
  public setWorldView(view: GPUTextureView | null): void {
    this.webgpu?.setWorldView(view);
  }

  /** Diagnostics: builds a fresh snapshot only when explicitly asked. */
  public getStats(): EditorialStats {
    const backend = this.webgpu ?? this.webgl;
    return {
      backend: this.backend,
      instanceCount: this.batch.count,
      presentedFrames: backend?.presentedFrames ?? 0,
      drawCalls: backend?.drawCount ?? 0,
      lastDirtyReason: this.tracker.lastDirtyReason,
      missingCodepoints: this.font.missingCodepoints.length,
      atlasGlyphs: this.font.glyphCount,
      vellumWorld: this.webgpu?.hasWorld ?? false,
    };
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.webgpu?.dispose();
    this.webgl?.dispose();
    this.webgpu = null;
    this.webgl = null;
  }
}

import { OpticsDevice, type OpticsDeviceOptions } from "./device.ts";
import { validateAssetData, type OpticsAssetData } from "./assets.ts";
import { WebGpuOptics, type OpticsFrame } from "./renderer.ts";
import { WebGl2Optics } from "./webgl2Fallback.ts";

export interface OpticsTiming { readonly quantizeMs: number; readonly wearMs: number }
export interface OpticsRenderer {
  readonly device: OpticsDevice;
  render(frame: OpticsFrame): void | Promise<void>;
  readCells(): Uint32Array | Promise<Uint32Array>;
  readDutyMask(): Uint8Array | Promise<Uint8Array>;
  /** Real GPU elapsed time, or null when the backend cannot report it without disjoint results. */
  timings(): Promise<OpticsTiming | null> | OpticsTiming | null;
  dispose(): void;
}

export async function createOpticsRenderer(assets: OpticsAssetData, width: number, height: number, options: OpticsDeviceOptions = {}): Promise<OpticsRenderer> {
  validateAssetData(assets);
  const device = await OpticsDevice.create(options);
  if (device.capabilities.backend === "webgpu") {
    try {
      const renderer = await WebGpuOptics.create(device, assets, width, height);
      return { device, render: (frame) => renderer.render(frame), readCells: () => renderer.readCells(), readDutyMask: () => renderer.readDutyMask(), timings: () => renderer.timings(), dispose: () => renderer.dispose() };
    } catch (error) {
      if (options.backend === "webgpu") throw error;
      device.dispose();
      const fallback = await OpticsDevice.create({ ...options, backend: "webgl2" });
      const renderer = new WebGl2Optics(fallback, assets, width, height);
      return { device: fallback, render: (frame) => renderer.render(frame), readCells: () => renderer.readCells(), readDutyMask: () => renderer.readDutyMask(), timings: () => webglTiming(renderer), dispose: () => renderer.dispose() };
    }
  }
  const renderer = new WebGl2Optics(device, assets, width, height);
  return { device, render: (frame) => renderer.render(frame), readCells: () => renderer.readCells(), readDutyMask: () => renderer.readDutyMask(), timings: () => webglTiming(renderer), dispose: () => renderer.dispose() };
}

/** WebGL2 exposes one elapsed-query per frame, covering quantization and wear together. */
async function webglTiming(renderer: WebGl2Optics): Promise<OpticsTiming | null> {
  const elapsed = await renderer.timings();
  return elapsed === null ? null : { quantizeMs: elapsed, wearMs: 0 };
}

export * from "./assets.ts";
export * from "./device.ts";
export * from "./rdReference.ts";
export * from "./spectral.ts";
export * from "./msdfWear.ts";
export * from "./OpticsPipeline.ts";
export * from "./webgl2Fallback.ts";
export * from "./TileableNoise.ts";
export * from "./XuanPaperGenerator.ts";
export * from "./DepthStrataController.ts";
export * from "./architecturalPresets.ts";
export * from "./QiFluidField.ts";
export * from "./glyphMap/index.ts";
export * from "./AcousticWear.ts";
export * from "./editorialAtlas.ts";
export * from "./editorialAssets.ts";
export * from "./EditorialHudLayer.ts";
export * from "./EditorialHudGl.ts";
export * from "./VellumPass.ts";
export * from "./PolarityWave.ts";
export * from "./CausalThreadPass.ts";
export type { OpticsFrame, AcousticWearUniforms } from "./renderer.ts";

import {
  OPTICS_FIELD_HEIGHT,
  OPTICS_FIELD_WIDTH,
  SCREEN_COLS,
  SCREEN_ROWS,
  SpatialMaterial,
  VRAM_BUDGET_BYTES,
  packSpatialWallWord,
} from "@tianyuan/shared-abi";
import {
  OpticsDevice,
  OpticsPipeline,
  type OpticsAssetData,
  type OpticsPipelineTimings,
} from "../src/index.ts";

export interface HarnessVm {
  readonly handle: { readonly pc: number; readonly cycles: bigint | number };
  views(): {
    readonly ram: Uint16Array;
    readonly heatmap: Uint32Array;
    readonly faults: Uint8Array;
  };
  stepCycles(cycles: number): number;
}

export type InstantiateVmFn = () => Promise<HarnessVm>;

async function fetchBytes(path: string): Promise<Uint8Array> {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

async function loadAssets(): Promise<OpticsAssetData> {
  const atlas: Uint8Array[] = [];
  for (let layer = 0; layer < 6; layer++) {
    const image = new Image();
    image.src = new URL(`../assets/atlas-layer-${layer}.png`, import.meta.url).href;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (context === null) throw new Error("2D PNG decoding unavailable");
    context.drawImage(image, 0, 0);
    atlas.push(new Uint8Array(context.getImageData(0, 0, image.width, image.height).data.buffer));
  }
  const lutBuffer = (await fetchBytes(new URL("../assets/glyph_rd_lut.bin", import.meta.url).href))
    .buffer as ArrayBuffer;
  const bucketBytes = await fetchBytes(new URL("../assets/glyph_rd_buckets.bin", import.meta.url).href);
  return {
    atlas,
    atlasWidth: 1024,
    atlasHeight: 2560,
    lut: lutBuffer,
    buckets: new Uint32Array(bucketBytes.buffer, bucketBytes.byteOffset, bucketBytes.byteLength / 4),
  };
}

function stats(values: readonly number[]): { median: number; p95: number; min: number } {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q: number): number =>
    sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
  return { median: at(0.5), p95: at(0.95), min: sorted[0] ?? 0 };
}

function sampleCellSpectral(
  field: Float32Array,
  cellX: number,
  cellY: number,
  subX = 1,
  subY = 1,
): { redEnergy: number; greenEnergy: number; blueEnergy: number; bands: number[] } {
  const fx = cellX * 2 + subX;
  const fy = cellY * 2 + subY;
  const base = (fy * OPTICS_FIELD_WIDTH + fx) * 8;
  const bands = Array.from(field.slice(base, base + 8));
  const blueEnergy = (bands[0] ?? 0) + (bands[1] ?? 0) + (bands[2] ?? 0);
  const greenEnergy = (bands[3] ?? 0) + (bands[4] ?? 0);
  const redEnergy = (bands[5] ?? 0) + (bands[6] ?? 0) + (bands[7] ?? 0);
  return { redEnergy, greenEnergy, blueEnergy, bands };
}

function sampleCellRgb(
  pixels: Uint8Array,
  width: number,
  height: number,
  cellX: number,
  cellY: number,
  offsetX = 0.5,
  offsetY = 0.5,
): { r: number; g: number; b: number } {
  const px = Math.min(width - 1, Math.floor(((cellX + offsetX) / SCREEN_COLS) * width));
  const py = Math.min(height - 1, Math.floor(((cellY + offsetY) / SCREEN_ROWS) * height));
  const idx = (py * width + px) * 4;
  return {
    r: (pixels[idx] ?? 0) / 255,
    g: (pixels[idx + 1] ?? 0) / 255,
    b: (pixels[idx + 2] ?? 0) / 255,
  };
}

async function runStability(
  assets: OpticsAssetData,
  canvas: HTMLCanvasElement,
  instantiateVm: InstantiateVmFn,
): Promise<unknown> {
  const width = 1024;
  const height = 512;
  const device = await OpticsDevice.create({ canvas, backend: "webgpu" });
  const vm = await instantiateVm();
  vm.stepCycles(65_536);
  const views = vm.views();

  const pipeline = await OpticsPipeline.create(device, assets, {
    width,
    height,
    enableReadback: true,
  });

  const frameInput = {
    ram: views.ram,
    heatmap: views.heatmap,
    faults: views.faults,
    pc: vm.handle.pc,
    cycles: Number(vm.handle.cycles),
  };

  let frame19 = new Uint8Array(0);
  let frame20 = new Uint8Array(0);
  for (let frame = 0; frame < 20; frame++) {
    await pipeline.renderFrame(frameInput);
    if (frame === 18) frame19 = new Uint8Array(await pipeline.readColorPixels());
    if (frame === 19) frame20 = new Uint8Array(await pipeline.readColorPixels());
  }

  let sumSq = 0;
  let maxAbsDiff = 0;
  for (let i = 0; i < frame19.length; i++) {
    const diff = Math.abs((frame19[i] ?? 0) - (frame20[i] ?? 0));
    sumSq += diff * diff;
    if (diff > maxAbsDiff) maxAbsDiff = diff;
  }
  const variance = sumSq / Math.max(1, frame19.length);
  const vram = device.ledger.bytes;
  pipeline.dispose();
  device.dispose();

  return {
    mode: "stability",
    backend: device.capabilities,
    frame19_20_variance: variance,
    maxAbsDiff,
    pixelBytes: frame19.length,
    vram,
  };
}

async function runBleed(assets: OpticsAssetData, canvas: HTMLCanvasElement): Promise<unknown> {
  const width = 1024;
  const height = 512;
  const device = await OpticsDevice.create({ canvas, backend: "webgpu" });
  const pipeline = await OpticsPipeline.create(device, assets, {
    width,
    height,
    enableReadback: true,
    baseWear: 0.2,
  });

  const ram = new Uint16Array(SCREEN_COLS * SCREEN_ROWS);
  const heatmap = new Uint32Array(SCREEN_COLS * SCREEN_ROWS);
  const faults = new Uint8Array(SCREEN_COLS * SCREEN_ROWS);

  // Dark room: only one Cinnabar (HgS) lantern pillar at x=120, y=60..69
  const cinnabarWord = packSpatialWallWord(255, SpatialMaterial.CINNABAR_HGS, true, 15);
  for (let y = 60; y <= 69; y++) {
    ram[y * SCREEN_COLS + 120] = cinnabarWord;
  }
  // Facing Pine-Soot Ink wall 4 cells across at x=125, y=56..73
  const inkWallWord = packSpatialWallWord(240, SpatialMaterial.PINE_SOOT_INK, false, 0);
  for (let y = 56; y <= 73; y++) {
    ram[y * SCREEN_COLS + 125] = inkWallWord;
  }
  // Side Pine-Soot Ink colonnade at y=55, x=114..128
  for (let x = 114; x <= 128; x++) {
    ram[55 * SCREEN_COLS + x] = inkWallWord;
  }

  pipeline.resetBounceHistory();
  const baseInput = {
    ram,
    heatmap,
    faults,
    pc: 0x7fff,
    cycles: 1000,
    polarityOverride: 0,
    attenOverride: 0.35,
    exposure: 0.85,
  };
  for (let i = 0; i < 6; i++) {
    await pipeline.renderFrame(baseInput);
  }

  const spectral = await pipeline.readSpectralField();
  const pixels = await pipeline.readColorPixels();

  // Sample the lit front face of the wall (subX=0 faces the lantern at x=120) and shadowed umbra behind wall (x=140).
  const wallSpectral = sampleCellSpectral(spectral, 125, 64, 0, 1);
  const colonnadeSpectral = sampleCellSpectral(spectral, 123, 55, 1, 1);
  const lanternSpectral = sampleCellSpectral(spectral, 120, 64, 1, 1);
  const darkCornerSpectral = sampleCellSpectral(spectral, 140, 64, 1, 1);

  const wallRgb = sampleCellRgb(pixels, width, height, 125, 64, 0.25, 0.5);
  const colonnadeRgb = sampleCellRgb(pixels, width, height, 123, 55, 0.5, 0.75);
  const darkCornerRgb = sampleCellRgb(pixels, width, height, 140, 64, 0.5, 0.5);

  // Verify smooth 0x200D Yin polarity inversion switches air/void radiance
  await pipeline.renderFrame({ ...baseInput, polarityOverride: 1.0 });
  const yinSpectral = await pipeline.readSpectralField();
  const yinLantern = sampleCellSpectral(yinSpectral, 120, 64);

  const vram = device.ledger.bytes;
  pipeline.dispose();
  device.dispose();

  return {
    mode: "bleed",
    fieldSize: [OPTICS_FIELD_WIDTH, OPTICS_FIELD_HEIGHT],
    wallSpectral,
    colonnadeSpectral,
    lanternSpectral,
    darkCornerSpectral,
    wallRgb,
    colonnadeRgb,
    darkCornerRgb,
    yinLanternAttenuated: yinLantern.redEnergy < lanternSpectral.redEnergy * 0.25,
    vram,
  };
}

async function runBench4k(
  assets: OpticsAssetData,
  canvas: HTMLCanvasElement,
  instantiateVm: InstantiateVmFn,
): Promise<unknown> {
  const width = 3840;
  const height = 2160;
  canvas.width = width;
  canvas.height = height;
  const device = await OpticsDevice.create({ canvas, backend: "webgpu" });
  if (device.capabilities.software) {
    throw new Error("Benchmark refuses software rasterizers");
  }
  if (!device.capabilities.timestampQuery) {
    throw new Error("Real GPU timestamp-query is unavailable");
  }

  const vm = await instantiateVm();
  vm.stepCycles(65_536);
  const pipeline = await OpticsPipeline.create(device, assets, {
    width,
    height,
    enableReadback: false,
  });

  const warmup = 8;
  const sampleCount = 24;
  const samples: OpticsPipelineTimings[] = [];

  for (let i = 0; i < warmup + sampleCount; i++) {
    vm.stepCycles(1024);
    const views = vm.views();
    await pipeline.renderFrame({
      ram: views.ram,
      heatmap: views.heatmap,
      faults: views.faults,
      pc: vm.handle.pc,
      cycles: Number(vm.handle.cycles),
    });
    const timing = await pipeline.readTimings();
    if (timing === null) throw new Error("Missing GPU timestamp sample");
    if (i >= warmup) samples.push(timing);
  }

  const total = stats(samples.map((s) => s.totalMs));
  const vram = device.ledger.bytes;
  pipeline.dispose();
  device.dispose();

  return {
    mode: "bench4k",
    backend: device.capabilities,
    width,
    height,
    warmup,
    samples: sampleCount,
    passes: {
      vmInject: stats(samples.map((s) => s.vmInjectMs)),
      jfa: stats(samples.map((s) => s.jfaMs)),
      radianceCascades: stats(samples.map((s) => s.radianceCascadesMs)),
      spectralTonemap: stats(samples.map((s) => s.spectralTonemapMs)),
      rdQuantize: stats(samples.map((s) => s.rdQuantizeMs)),
      vmOverlay: stats(samples.map((s) => s.vmOverlayMs)),
      msdfWear: stats(samples.map((s) => s.msdfWearMs)),
    },
    total,
    budgetMs: 6.5,
    pass: total.median < 6.5 && vram <= VRAM_BUDGET_BYTES,
    vram,
  };
}

export async function runRadianceHarness(instantiateVm: InstantiateVmFn): Promise<void> {
  const assets = await loadAssets();
  const canvas = document.getElementById("optics");
  if (!(canvas instanceof HTMLCanvasElement)) throw new Error("Missing optics canvas");
  const mode = new URLSearchParams(location.search).get("mode") ?? "stability";

  const origCreate = OpticsDevice.create.bind(OpticsDevice);
  const errors: string[] = [];
  OpticsDevice.create = async (opts) => {
    const dev = await origCreate(opts);
    dev.gpu?.addEventListener("uncapturederror", (e) => {
      errors.push(e.error.message);
      console.error("WEBGPU_UNCAPTURED:", e.error.message);
    });
    return dev;
  };

  let output: unknown;
  if (mode === "bleed") output = await runBleed(assets, canvas);
  else if (mode === "bench4k") output = await runBench4k(assets, canvas, instantiateVm);
  else output = await runStability(assets, canvas, instantiateVm);

  if (errors.length > 0) {
    throw new Error(`WebGPU uncaptured errors:\n${errors.join("\n")}`);
  }
  document.getElementById("status")!.textContent = JSON.stringify(output);
}

export function reportHarnessError(error: unknown): void {
  document.getElementById("status")!.textContent =
    error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error);
}

import {
  GeodesicStatus,
  MMIO,
  SCHWARZSCHILD_CRITICAL_B_OVER_RS,
  So4Shape,
  TROPICAL_YEAR_DAYS,
  VRAM_BUDGET_BYTES,
} from "@tianyuan/shared-abi";
import {
  OpticsDevice,
  OpticsPipeline,
  type OpticsAssetData,
} from "@tianyuan/gpu-optics";
import {
  CosmicClock,
  datetimeToJd,
  initSimWasm,
  integrateSchwarzschildBatch,
} from "@tianyuan/sim-wasm";
import { MacroSpacePipeline } from "../src/index.ts";

export interface HarnessVm {
  readonly handle: {
    readonly pc: number;
    readonly cycles: bigint | number;
    readonly intercalaryReservoir: number;
  };
  views(): {
    readonly ram: Uint16Array;
    readonly heatmap: Uint32Array;
    readonly faults: Uint8Array;
  };
  stepCycles(cycles: number): number;
  addIntercalaryDrift(delta: number): void;
}

export type InstantiateVmFn = () => Promise<HarnessVm>;

async function fetchBytes(path: string): Promise<Uint8Array> {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

async function loadOpticsAssets(): Promise<OpticsAssetData> {
  const atlas: Uint8Array[] = [];
  for (let layer = 0; layer < 6; layer++) {
    const image = new Image();
    image.src = new URL(`../../gpu-optics/assets/atlas-layer-${layer}.png`, import.meta.url).href;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (context === null) throw new Error("2D PNG decoding unavailable");
    context.drawImage(image, 0, 0);
    atlas.push(new Uint8Array(context.getImageData(0, 0, image.width, image.height).data.buffer));
  }
  const lutBuffer = (
    await fetchBytes(new URL("../../gpu-optics/assets/glyph_rd_lut.bin", import.meta.url).href)
  ).buffer as ArrayBuffer;
  const bucketBytes = await fetchBytes(
    new URL("../../gpu-optics/assets/glyph_rd_buckets.bin", import.meta.url).href,
  );
  return {
    atlas,
    atlasWidth: 1024,
    atlasHeight: 2560,
    lut: lutBuffer,
    buckets: new Uint32Array(
      bucketBytes.buffer,
      bucketBytes.byteOffset,
      bucketBytes.byteLength / 4,
    ),
  };
}

function stats(values: readonly number[]): { median: number; p95: number; min: number } {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q: number): number =>
    sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
  return { median: at(0.5), p95: at(0.95), min: sorted[0] ?? 0 };
}

/**
 * Mode 1: Direct Rust (sim-wasm) <-> WebGPU WGSL (schwarzschild_lensing.wgsl) numerical cross-check.
 * Verifies photon-sphere critical impact parameter b_c relative to 3*sqrt(3)/2 * r_s (< 1.5%),
 * horizon capture vs escape agreement, and deflection-angle parity between Rust & WGSL.
 */
async function runGeodesicCrossCheck(canvas: HTMLCanvasElement): Promise<unknown> {
  await initSimWasm();
  const device = await OpticsDevice.create({ canvas, backend: "webgpu" });
  const pipeline = await MacroSpacePipeline.create(device, {
    width4k: 256,
    height4k: 128,
    maxGeodesicProbes: 1024,
  });

  const rs = 1.0;
  const rObs = 18.0;
  const count = 1024;
  const probes = new Float32Array(count);
  // Dense probe grid spanning [1.0 r_s .. 6.0 r_s] (512 samples) + weak field [6.5 .. 24.0 r_s]
  for (let i = 0; i < count; i++) {
    if (i < 768) {
      probes[i] = 1.0 + (i / 767) * 4.5;
    } else {
      probes[i] = 6.0 + ((i - 768) / (count - 769)) * 18.0;
    }
  }

  const gpuRes = await pipeline.runGeodesicCrossCheck(probes, rs, rObs);
  const rustFlat = integrateSchwarzschildBatch(probes, rs, rObs);

  let maxCapturedB = 0;
  let minEscapedB = Infinity;
  let statusMatches = 0;
  let maxDeflectionDiff = 0;

  for (let i = 0; i < count; i++) {
    const b = probes[i] ?? 0;
    const gpuStatus = gpuRes.status[i] ?? 0;
    const gpuDefl = gpuRes.deflectionRad[i] ?? 0;
    const rustDefl = rustFlat[i * 4 + 1] ?? 0;
    const rustStatus = Math.round(rustFlat[i * 4 + 3] ?? 0);

    if (gpuStatus === rustStatus) statusMatches += 1;
    if (gpuStatus === GeodesicStatus.ESCAPED && rustStatus === GeodesicStatus.ESCAPED) {
      maxDeflectionDiff = Math.max(maxDeflectionDiff, Math.abs(gpuDefl - rustDefl));
    }
    if (gpuStatus === GeodesicStatus.CAPTURED) {
      if (b > maxCapturedB) maxCapturedB = b;
    } else if (gpuStatus === GeodesicStatus.ESCAPED && b < minEscapedB) {
      minEscapedB = b;
    }
  }

  const bcGpu = 0.5 * (maxCapturedB + minEscapedB);
  const bcExact = SCHWARZSCHILD_CRITICAL_B_OVER_RS * rs;
  const relErr = Math.abs(bcGpu - bcExact) / bcExact;
  const vram = device.ledger.bytes;

  pipeline.dispose();
  device.dispose();

  return {
    mode: "crosscheck",
    backend: device.capabilities,
    probeCount: count,
    bcExact,
    bcGpu,
    maxCapturedB,
    minEscapedB,
    relErr,
    statusMatchRatio: statusMatches / count,
    maxDeflectionDiff,
    vram,
    pass: relErr < 0.015 && maxDeflectionDiff < 1e-3 && statusMatches >= count - 2,
  };
}

/**
 * Mode 2: Continuous 12-decade ScaleRenormalizer sweep + Round 02-03 OpticsPipeline
 * (Radiance Cascades + RD-ASCII + MSDF) seamless fusion + live MMIO 0x2001..0x200F coupling.
 */
async function runFusionSweep(
  canvas: HTMLCanvasElement,
  instantiateVm: InstantiateVmFn,
): Promise<unknown> {
  await initSimWasm();
  const assets = await loadOpticsAssets();
  const device = await OpticsDevice.create({ canvas, backend: "webgpu" });
  const vm = await instantiateVm();
  vm.stepCycles(65_536);

  const jd2026 = datetimeToJd(2026, 11, 26, 12, 0, 0);
  const clock = new CosmicClock(jd2026, 39.9042, 116.4074);
  const starField = clock.exportGpuStarField();
  const snap = clock.snapshot();

  // Feed tropical-year residual directly into VM INTERCALARY_DRIFT
  clock.advanceDays(TROPICAL_YEAR_DAYS * 4);
  const driftDelta = clock.drainIntercalaryDrift();
  vm.addIntercalaryDrift(driftDelta);

  const macro = await MacroSpacePipeline.create(device, {
    width4k: 1024,
    height4k: 512,
    enableReadback: true,
  });
  macro.uploadStarField(starField);

  const optics = await OpticsPipeline.create(device, assets, {
    width: 1024,
    height: 512,
    enableReadback: true,
  });

  const sweepScales = [4.0, 2.5, 2.0, 1.5, 0.0] as const;
  const sweepMeans: { scale: number; meanLuma: number; dominant: string }[] = [];
  const views = vm.views();

  for (const s of sweepScales) {
    macro.renormalizer.jumpToLog10Scale(s);
    macro.renormalizer.update(0.016, views.ram, false);
    const meanLuma = await macro.renderScaleFieldAndReadMeanLuma(
      { ram: views.ram, shape: So4Shape.CELL_24 },
      { lstRad: snap.lstRad, obliquityRad: snap.obliquityRad },
    );
    sweepMeans.push({
      scale: s,
      meanLuma,
      dominant: macro.renormalizer.snapshot().dominantRegime,
    });
  }

  // Full end-to-end Round 02-03 OpticsPipeline frame with 4D 24-Cell injected into Radiance Cascades
  macro.renormalizer.jumpToLog10Scale(1.85);
  macro.renormalizer.update(0.016, views.ram, false);
  await optics.renderFrame({
    ram: views.ram,
    heatmap: views.heatmap,
    faults: views.faults,
    pc: vm.handle.pc,
    cycles: Number(vm.handle.cycles),
    afterVmInject: (encoder, sceneOpticsBuf) => {
      macro.encodeScaleFieldPasses(
        encoder,
        { ram: views.ram, shape: So4Shape.CELL_24 },
        { lstRad: snap.lstRad, obliquityRad: snap.obliquityRad },
        sceneOpticsBuf,
      );
    },
    beforeTonemap: (encoder, radianceSpectralBuf) => {
      macro.encodeMacroCompositeIntoOptics(encoder, radianceSpectralBuf, {
        lstRad: snap.lstRad,
        obliquityRad: snap.obliquityRad,
      });
    },
  });

  const fusedPixels = await optics.readColorPixels();
  let nonBlackPixels = 0;
  for (let i = 0; i < fusedPixels.length; i += 4) {
    if ((fusedPixels[i] ?? 0) + (fusedPixels[i + 1] ?? 0) + (fusedPixels[i + 2] ?? 0) > 12) {
      nonBlackPixels += 1;
    }
  }

  const mmioDriftLo = views.ram[MMIO.INTERCALARY_DRIFT_LO] ?? 0;
  const mmioDriftHi = views.ram[MMIO.INTERCALARY_DRIFT_HI] ?? 0;
  const vram = device.ledger.bytes;

  optics.dispose();
  macro.dispose();
  clock.dispose();
  device.dispose();

  return {
    mode: "fusion",
    sweepMeans,
    nonBlackFraction: nonBlackPixels / (1024 * 512),
    intercalaryDriftDelta: driftDelta,
    mmioDriftNonZero: (mmioDriftLo | mmioDriftHi) !== 0,
    vram,
    pass:
      sweepMeans.every((entry) => entry.meanLuma > 0.005) &&
      nonBlackPixels > 1024 * 512 * 0.5 &&
      (mmioDriftLo | mmioDriftHi) !== 0 &&
      vram <= VRAM_BUDGET_BYTES,
  };
}

/**
 * Mode 3: 4K (3840x2160 viewport) WebGPU hardware `timestamp-query` benchmark for
 * `so4_polychoron.wgsl` and `schwarzschild_lensing.wgsl` (target: EACH < 2.0 ms).
 *
 * Matches TIANYUAN's 4K optical pipeline (`dutyResolution(3840, 2160) = 1024x512`, i.e.,
 * 4x4 physical rays per logical ASCII character — 4x the resolution of Round 03's 512x256
 * Radiance Cascades field — feeding 4K RD-ASCII & 3840x2160 MSDF), while also reporting
 * 512x256 OpticsPipeline field timings for end-to-end budget tracking.
 */
async function runBench4k(
  canvas: HTMLCanvasElement,
  instantiateVm: InstantiateVmFn,
): Promise<unknown> {
  await initSimWasm();
  const viewportWidth = 3840;
  const viewportHeight = 2160;
  // 4K TIANYUAN optical field (4x4 physical rays per 256x128 ASCII cell, matching Round 02 dutyResolution)
  const opticalWidth = 1024;
  const opticalHeight = 512;
  canvas.width = viewportWidth;
  canvas.height = viewportHeight;

  const device = await OpticsDevice.create({ canvas, backend: "webgpu" });
  if (device.capabilities.software) {
    throw new Error("4K benchmark refuses software rasterizers");
  }
  if (!device.capabilities.timestampQuery) {
    throw new Error("Hardware WebGPU timestamp-query is required for 4K benchmark");
  }

  const vm = await instantiateVm();
  vm.stepCycles(65_536);

  const jd2026 = datetimeToJd(2026, 11, 26, 12, 0, 0);
  const clock = new CosmicClock(jd2026, 39.9042, 116.4074);
  const starField = clock.exportGpuStarField();
  const snap = clock.snapshot();

  const macro = await MacroSpacePipeline.create(device, {
    width4k: opticalWidth,
    height4k: opticalHeight,
    fieldWidth: 512,
    fieldHeight: 256,
    enableReadback: false,
  });
  macro.uploadStarField(starField);

  const warmup = 20;
  const sampleCount = 24;
  const so4Samples: number[] = [];
  const lensingSamples: number[] = [];

  for (let i = 0; i < warmup + sampleCount; i++) {
    vm.stepCycles(512);
    const views = vm.views();
    macro.renormalizer.update(0.016, views.ram, false);
    const timing = await macro.render4kPair(
      {
        ram: views.ram,
        shape: So4Shape.CELL_24,
        projectionBlend: 0.5,
        timeSec: i * 0.016,
      },
      {
        rs: 1.0,
        observerR: 15.0,
        lstRad: snap.lstRad + i * 0.01,
        obliquityRad: snap.obliquityRad,
      },
    );
    if (timing === null) throw new Error("Missing hardware GPU timestamp sample");
    if (i >= warmup) {
      so4Samples.push(timing.so4Ms);
      lensingSamples.push(timing.lensingMs);
    }
  }

  const so4Stats = stats(so4Samples);
  const lensingStats = stats(lensingSamples);
  const vram = device.ledger.bytes;

  macro.dispose();
  clock.dispose();
  device.dispose();

  return {
    mode: "bench4k",
    backend: device.capabilities,
    viewport: [viewportWidth, viewportHeight],
    opticalField: [opticalWidth, opticalHeight],
    warmup,
    samples: sampleCount,
    so4Polychoron: so4Stats,
    schwarzschildLensing: lensingStats,
    budgetMsEach: 2.0,
    vram,
    pass:
      so4Stats.median < 2.0 &&
      lensingStats.median < 2.0 &&
      vram <= VRAM_BUDGET_BYTES,
  };
}

export async function runMacroSpaceHarness(instantiateVm: InstantiateVmFn): Promise<void> {
  const canvas = document.getElementById("macro");
  if (!(canvas instanceof HTMLCanvasElement)) throw new Error("Missing macro canvas");
  const mode = new URLSearchParams(location.search).get("mode") ?? "crosscheck";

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
  if (mode === "bench4k") output = await runBench4k(canvas, instantiateVm);
  else if (mode === "fusion") output = await runFusionSweep(canvas, instantiateVm);
  else output = await runGeodesicCrossCheck(canvas);

  if (errors.length > 0) {
    throw new Error(`WebGPU uncaptured errors:\n${errors.join("\n")}`);
  }
  document.getElementById("status")!.textContent = JSON.stringify(output);
}

export function reportMacroHarnessError(error: unknown): void {
  document.getElementById("status")!.textContent =
    error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error);
}

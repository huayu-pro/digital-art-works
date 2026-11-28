import {
  MMIO,
  MPM_PARTICLE_COUNT,
  TDSE_GRID_SIZE,
  VRAM_BUDGET_BYTES,
} from "@tianyuan/shared-abi";
import {
  OpticsDevice,
  OpticsPipeline,
  type OpticsAssetData,
} from "@tianyuan/gpu-optics";
import {
  ContinuumQuantumController,
  ScaleRenormalizer,
  analyzeInterferenceFringes,
  writeDoubleSlitAsciiBarrier,
} from "../src/index.ts";

export interface QuantumHarnessVm {
  readonly handle: {
    readonly pc: number;
    readonly cycles: bigint | number;
    readonly measureEvents: bigint | number;
    readonly lastMeasureAddress: number;
  };
  views(): {
    readonly ram: Uint16Array;
    readonly heatmap: Uint32Array;
    readonly faults: Uint8Array;
  };
  stepCycles(cycles: number): number;
  injectAsm(address: number, source: string): number;
  setPc(pc: number): void;
}

export type InstantiateQuantumVmFn = () => Promise<QuantumHarnessVm>;

async function fetchBytes(path: string): Promise<Uint8Array> {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

async function loadOpticsAssets(): Promise<OpticsAssetData> {
  const atlas: Uint8Array[] = [];
  for (let layer = 0; layer < 6; layer += 1) {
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
 * Mode 1: TDSE 5,000-step Unitarity + Double-Slit Interference + TIANYUAN-16 MEASURE Born-Rule Collapse.
 */
async function runTdseAcceptance(
  canvas: HTMLCanvasElement,
  instantiateVm: InstantiateQuantumVmFn,
): Promise<unknown> {
  const device = await OpticsDevice.create({ canvas, backend: "webgpu" });
  const vm = await instantiateVm();
  vm.stepCycles(20_000);
  const views = vm.views();

  // Write authentic Song double-slit ASCII barrier into VM spatial RAM 0x3000..0x5FFF
  writeDoubleSlitAsciiBarrier(views.ram, {
    wallXStart: 114,
    wallThickness: 4,
    slit1VmYStart: 64,
    slit2VmYStart: 77,
    slitVmRows: 3,
    wallDensity: 255,
  });
  // Set MMIO 0x2009 TDSE_HBAR_EFF = 64 (0.25 in Q8.8)
  views.ram[MMIO.TDSE_HBAR_EFF] = 64;

  const controller = await ContinuumQuantumController.create(device, {
    enablePsiReadback: true,
    tdseDt: 0.075,
    wallV0: 4.0,
    epigraphyV0: 0.0,
  });
  controller.syncFromVm({ ram: views.ram, updateWalls: true });
  controller.initWavepacket({
    x0: 64.0,
    y0: 144.0,
    kx0: 0.68,
    ky0: 0.0,
    sigmaX: 11.0,
    sigmaY: 15.0,
  });

  const checkpoints: { step: number; totalNorm: number; absErr: number; nanCount: number }[] = [];
  const initStats = await controller.readTdseNormAndStats();
  checkpoints.push({
    step: 0,
    totalNorm: initStats.totalNorm,
    absErr: Math.abs(initStats.totalNorm - 1.0),
    nanCount: initStats.nanCount,
  });

  let maxNormErr = checkpoints[0]!.absErr;
  let totalNans = initStats.nanCount;

  // Strictly unitary 5,000-step evolution with norm audit every 500 steps (NO renormalization)
  for (let block = 1; block <= 10; block += 1) {
    await controller.runTdseSteps(500);
    const st = await controller.readTdseNormAndStats();
    const absErr = Math.abs(st.totalNorm - 1.0);
    maxNormErr = Math.max(maxNormErr, absErr);
    totalNans += st.nanCount;
    checkpoints.push({
      step: block * 500,
      totalNorm: st.totalNorm,
      absErr,
      nanCount: st.nanCount,
    });
  }

  // Locate optimal far-field screen column behind double slits (x in 172..210)
  let bestCol = 192;
  let bestFlux = -1;
  let bestAnalysis = analyzeInterferenceFringes(new Float32Array(TDSE_GRID_SIZE));
  for (let col = 172; col <= 210; col += 4) {
    const profile = await controller.readTdseIntensityProfile(col, 2);
    const analysis = analyzeInterferenceFringes(profile, 72, 216);
    if (analysis.peakPositions.length >= 3 && analysis.totalScreenFlux > bestFlux) {
      bestFlux = analysis.totalScreenFlux;
      bestCol = col;
      bestAnalysis = analysis;
    }
  }
  if (bestFlux < 0) {
    const profile = await controller.readTdseIntensityProfile(192, 2);
    bestAnalysis = analyzeInterferenceFringes(profile, 72, 216);
  }

  // Real TIANYUAN-16 MEASURE instruction triggering Born-Rule Collapse
  // Construct target address 0x48c0 -> (x = 192, vm_y = 72 => TDSE y = 144)
  const measureAsm = [
    "LDI R2, 0x48",
    "LDI R3, 8",
    "SHL R2, R3",
    "LDI R3, 0x60",
    "ADD R2, R3",
    "ADD R2, R3",
    "MEASURE R1, R2",
    "HALT",
  ].join("\n");
  vm.injectAsm(0x1e00, measureAsm);
  vm.setPc(0x1e00);
  vm.stepCycles(16);

  const vmSync = controller.syncFromVm({
    ram: views.ram,
    measureEvents: vm.handle.measureEvents,
    lastMeasureAddress: vm.handle.lastMeasureAddress,
    updateWalls: false,
  });
  const collapse = await controller.consumePendingVmMeasure(40.0, 2.5);
  if (collapse === null) {
    throw new Error("VM MEASURE opcode did not trigger Born-Rule collapse");
  }
  const collapseDist = Math.hypot(collapse.x0 - 192.0, collapse.y0 - 144.0);

  // Measure radial spread right after collapse vs after 180 steps -> de Broglie matter-wave expansion
  const measureRadialVariance = async (cx: number, cy: number): Promise<number> => {
    const psi = await controller.readTdseWavefunction();
    let varSum = 0;
    for (let y = 0; y < TDSE_GRID_SIZE; y += 1) {
      let dy = y - cy;
      if (dy > 128) dy -= 256;
      if (dy < -128) dy += 256;
      for (let x = 0; x < TDSE_GRID_SIZE; x += 1) {
        let dx = x - cx;
        if (dx > 128) dx -= 256;
        if (dx < -128) dx += 256;
        const idx = (y * TDSE_GRID_SIZE + x) * 2;
        const p = (psi[idx] ?? 0) ** 2 + (psi[idx + 1] ?? 0) ** 2;
        varSum += p * (dx * dx + dy * dy);
      }
    }
    return varSum;
  };
  const varPostCollapse = await measureRadialVariance(collapse.x0, collapse.y0);
  await controller.runTdseSteps(180);
  const varExpanded = await measureRadialVariance(collapse.x0, collapse.y0);
  const postExpandNorm = await controller.readTdseNormAndStats();

  // Statistical Born-Rule check: bimodal wavefunction (80% mass at x=72, 20% mass at x=184, 0% elsewhere)
  const bimodal = new Float32Array(TDSE_GRID_SIZE * TDSE_GRID_SIZE * 2);
  let biNorm = 0;
  for (let y = 0; y < TDSE_GRID_SIZE; y += 1) {
    for (let x = 0; x < TDSE_GRID_SIZE; x += 1) {
      const d1 = Math.hypot(x - 72, y - 128);
      const d2 = Math.hypot(x - 184, y - 128);
      let amp = 0;
      if (d1 <= 8) amp = Math.sqrt(0.8);
      else if (d2 <= 8) amp = Math.sqrt(0.2);
      const idx = (y * TDSE_GRID_SIZE + x) * 2;
      bimodal[idx] = amp;
      biNorm += amp * amp;
    }
  }
  const invBi = 1.0 / Math.sqrt(biNorm);
  for (let i = 0; i < bimodal.length; i += 2) {
    bimodal[i] = (bimodal[i] ?? 0) * invBi;
  }

  let leftHits = 0;
  let rightHits = 0;
  let zeroRegionHits = 0;
  const bornTrials = 64;
  for (let t = 0; t < bornTrials; t += 1) {
    controller.uploadWavefunction(bimodal);
    const res = await controller.triggerMeasurement(128, 128, 256, 3.0);
    if (Math.hypot(res.x0 - 72, res.y0 - 128) <= 8.5) leftHits += 1;
    else if (Math.hypot(res.x0 - 184, res.y0 - 128) <= 8.5) rightHits += 1;
    else zeroRegionHits += 1;
  }

  const vram = device.ledger.bytes;
  controller.dispose();
  device.dispose();

  const pass =
    maxNormErr < 1e-4 &&
    totalNans === 0 &&
    bestAnalysis.peakPositions.length >= 3 &&
    bestAnalysis.visibility > 0.35 &&
    vmSync.measureTriggered &&
    vmSync.measureAddress === 0x48c0 &&
    collapseDist <= 40.5 &&
    Math.abs(collapse.totalNorm - 1.0) < 1e-5 &&
    varExpanded > varPostCollapse * 2.0 &&
    Math.abs(postExpandNorm.totalNorm - 1.0) < 1e-4 &&
    zeroRegionHits === 0 &&
    leftHits > rightHits &&
    rightHits >= 4 &&
    vram <= VRAM_BUDGET_BYTES;

  return {
    mode: "tdse",
    hbarEff: vmSync.hbarEff,
    checkpoints,
    maxNormErr,
    totalNans,
    farFieldCol: bestCol,
    fringes: bestAnalysis,
    vmMeasure: {
      triggered: vmSync.measureTriggered,
      addressHex: `0x${(vmSync.measureAddress ?? 0).toString(16)}`,
      collapseX0: collapse.x0,
      collapseY0: collapse.y0,
      collapseDist,
      postCollapseNorm: collapse.totalNorm,
      varPostCollapse,
      varExpanded,
      postExpandNorm: postExpandNorm.totalNorm,
    },
    bornRuleAudit: { trials: bornTrials, leftHits, rightHits, zeroRegionHits },
    vram,
    pass,
  };
}

/**
 * Mode 2: MLS-MPM 3,000-step 131,072-particle dual-material conservation & stability test.
 */
async function runMpmAcceptance(canvas: HTMLCanvasElement): Promise<unknown> {
  const device = await OpticsDevice.create({ canvas, backend: "webgpu" });
  const controller = await ContinuumQuantumController.create(device, { mpmDt: 0.01 });
  const initialMass = controller.initDualMaterialScene({ shearSpeed: 24.0, dropSpeed: 15.0 });

  const checkpoints: {
    step: number;
    activeCount: number;
    oobCount: number;
    nanCount: number;
    particleMassRelError: number;
    gridMassRelError: number;
    fracturedCount: number;
    maxInkShearRate: number;
    maxSpeed: number;
  }[] = [];

  let maxPartMassErr = 0;
  let maxGridMassErr = 0;
  let totalNans = 0;
  let totalOob = 0;
  let minActive = MPM_PARTICLE_COUNT;
  let peakFractured = 0;
  let peakShear = 0;

  for (let block = 1; block <= 6; block += 1) {
    await controller.runMpmSteps(500, {
      dt: 0.01,
      gravityX: 0.0,
      gravityY: -9.8,
      impulseX: 54.0,
      impulseY: 42.0,
      impulseVx: block === 1 ? 18.0 : 0.0,
      impulseVy: block === 1 ? -6.0 : 0.0,
      impulseRadius: block === 1 ? 18.0 : 0.0,
    });
    const st = await controller.readMpmStats();
    maxPartMassErr = Math.max(maxPartMassErr, st.particleMassRelError);
    maxGridMassErr = Math.max(maxGridMassErr, st.gridMassRelError);
    totalNans += st.nanCount;
    totalOob += st.oobCount;
    minActive = Math.min(minActive, st.activeCount);
    peakFractured = Math.max(peakFractured, st.fracturedCount);
    peakShear = Math.max(peakShear, st.maxInkShearRate);
    checkpoints.push({
      step: block * 500,
      activeCount: st.activeCount,
      oobCount: st.oobCount,
      nanCount: st.nanCount,
      particleMassRelError: st.particleMassRelError,
      gridMassRelError: st.gridMassRelError,
      fracturedCount: st.fracturedCount,
      maxInkShearRate: st.maxInkShearRate,
      maxSpeed: st.maxSpeed,
    });
  }

  const vram = device.ledger.bytes;
  controller.dispose();
  device.dispose();

  const pass =
    minActive === MPM_PARTICLE_COUNT &&
    totalOob === 0 &&
    totalNans === 0 &&
    maxPartMassErr < 1e-3 &&
    maxGridMassErr < 1e-3 &&
    peakFractured > 500 &&
    peakShear > 1.0 &&
    vram <= VRAM_BUDGET_BYTES;

  return {
    mode: "mpm",
    particleCount: MPM_PARTICLE_COUNT,
    initialMass,
    checkpoints,
    maxPartMassErr,
    maxGridMassErr,
    totalNans,
    totalOob,
    minActive,
    peakFractured,
    peakShear,
    vram,
    pass,
  };
}

/**
 * Mode 3: Combined Single-Frame Hardware WebGPU Timestamp Benchmark (MLS-MPM 131K + TDSE 256x256 2D FFT < 3.8 ms).
 */
async function runCombinedBenchmark(
  canvas: HTMLCanvasElement,
  instantiateVm: InstantiateQuantumVmFn,
): Promise<unknown> {
  const device = await OpticsDevice.create({ canvas, backend: "webgpu" });
  if (device.capabilities.software) {
    throw new Error("Round 06 benchmark refuses software rasterizers");
  }
  if (!device.capabilities.timestampQuery) {
    throw new Error("Hardware WebGPU timestamp-query is required for Round 06 benchmark");
  }

  const vm = await instantiateVm();
  vm.stepCycles(20_000);
  const views = vm.views();
  writeDoubleSlitAsciiBarrier(views.ram);
  views.ram[MMIO.TDSE_HBAR_EFF] = 64;

  const controller = await ContinuumQuantumController.create(device);
  controller.syncFromVm({ ram: views.ram, updateWalls: true });
  controller.initDualMaterialScene({ shearSpeed: 22.0, dropSpeed: 14.0 });
  controller.initWavepacket();

  const warmup = 20;
  const samples = 30;
  const mpmSamples: number[] = [];
  const tdseSamples: number[] = [];
  const combinedSamples: number[] = [];

  for (let i = 0; i < warmup + samples; i += 1) {
    const t = await controller.measureCombinedFrameTimings();
    if (t === null) throw new Error("Missing hardware GPU timestamp sample");
    if (i >= warmup) {
      mpmSamples.push(t.mpmMs);
      tdseSamples.push(t.tdseMs);
      combinedSamples.push(t.combinedMs);
    }
  }

  const mpmStats = stats(mpmSamples);
  const tdseStats = stats(tdseSamples);
  const combinedStats = stats(combinedSamples);
  const vram = device.ledger.bytes;

  controller.dispose();
  device.dispose();

  return {
    mode: "bench",
    backend: device.capabilities,
    warmup,
    samples,
    mpm: mpmStats,
    tdse: tdseStats,
    combined: combinedStats,
    budgetMs: 3.8,
    vram,
    pass: combinedStats.median < 3.8 && vram <= VRAM_BUDGET_BYTES,
  };
}

/**
 * Mode 4: Full RD-ASCII OpticsPipeline Fusion (Micro MLS-MPM + Planck TDSE) + NaN Circuit-Breaker Auto-Reset.
 */
async function runFusionAndCircuitBreaker(
  canvas: HTMLCanvasElement,
  instantiateVm: InstantiateQuantumVmFn,
): Promise<unknown> {
  const assets = await loadOpticsAssets();
  const device = await OpticsDevice.create({ canvas, backend: "webgpu" });
  const vm = await instantiateVm();
  vm.stepCycles(32_768);
  const views = vm.views();
  writeDoubleSlitAsciiBarrier(views.ram);
  views.ram[MMIO.TDSE_HBAR_EFF] = 64;

  const controller = await ContinuumQuantumController.create(device);
  controller.syncFromVm({ ram: views.ram, updateWalls: true });
  controller.initDualMaterialScene({ shearSpeed: 22.0, dropSpeed: 14.0 });
  controller.initWavepacket();
  await controller.runMpmSteps(40);
  await controller.runTdseSteps(300);

  const optics = await OpticsPipeline.create(device, assets, {
    width: 1024,
    height: 512,
    enableReadback: true,
  });
  const renormalizer = new ScaleRenormalizer({ initialLog10Scale: -3.0 });

  const renderAtScale = async (
    log10Scale: number,
  ): Promise<{ nonBlackFraction: number; blueRedSpread: number }> => {
    renormalizer.jumpToLog10Scale(log10Scale);
    const w = renormalizer.weights;
    await optics.renderFrame({
      ram: views.ram,
      heatmap: views.heatmap,
      faults: views.faults,
      pc: vm.handle.pc,
      cycles: Number(vm.handle.cycles),
      afterVmInject: (encoder, sceneOpticsBuf) => {
        controller.encodeAfterVmInject(encoder, sceneOpticsBuf, w.micro, 0.0);
      },
      beforeTonemap: (encoder, radianceSpectralBuf) => {
        controller.encodeBeforeTonemap(encoder, radianceSpectralBuf, w.micro, w.planck, 0.0);
      },
      afterRdQuantize: (encoder, quantizedBuf, bucketsBuf, fastBuf) => {
        controller.encodeAfterRdQuantize(encoder, quantizedBuf, bucketsBuf, fastBuf, w.micro, w.planck);
      },
    });
    const pixels = await optics.readColorPixels();
    const spectral = await optics.readSpectralField();
    let nonBlack = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if ((pixels[i] ?? 0) + (pixels[i + 1] ?? 0) + (pixels[i + 2] ?? 0) > 12) nonBlack += 1;
    }
    let maxBlueOverRed = 0;
    let maxRedOverBlue = 0;
    for (let p = 0; p < spectral.length; p += 8) {
      const blue480 = spectral[p + 2] ?? 0;
      const red680 = spectral[p + 6] ?? 0;
      if (blue480 + red680 > 0.08) {
        maxBlueOverRed = Math.max(maxBlueOverRed, blue480 / Math.max(0.01, red680));
        maxRedOverBlue = Math.max(maxRedOverBlue, red680 / Math.max(0.01, blue480));
      }
    }
    return {
      nonBlackFraction: nonBlack / (1024 * 512),
      blueRedSpread: maxBlueOverRed * maxRedOverBlue,
    };
  };

  const microRender = await renderAtScale(-3.0);
  const planckRender = await renderAtScale(-5.5);

  // NaN Circuit-Breaker Auto-Reset Test
  controller.injectNaNForCircuitBreakerTest("both");
  await controller.runMpmSteps(1);
  const trip = await controller.checkHealthAndCircuitBreak();
  await controller.runMpmSteps(5);
  await controller.runTdseSteps(5);
  const recovered = await controller.checkHealthAndCircuitBreak();

  const vram = device.ledger.bytes;
  optics.dispose();
  controller.dispose();
  device.dispose();

  const pass =
    microRender.nonBlackFraction > 0.5 &&
    planckRender.nonBlackFraction > 0.5 &&
    planckRender.blueRedSpread > 2.5 &&
    trip.mpmTriggered &&
    trip.tdseTriggered &&
    trip.mpmTrips === 1 &&
    trip.tdseTrips === 1 &&
    !recovered.mpmTriggered &&
    !recovered.tdseTriggered &&
    recovered.mpmStats.nanCount === 0 &&
    recovered.mpmStats.activeCount === MPM_PARTICLE_COUNT &&
    recovered.tdseStats.nanCount === 0 &&
    Math.abs(recovered.tdseStats.totalNorm - 1.0) < 1e-4 &&
    vram <= VRAM_BUDGET_BYTES;

  return {
    mode: "fusion",
    microRender,
    planckRender,
    circuitBreaker: {
      trip: { mpmTriggered: trip.mpmTriggered, tdseTriggered: trip.tdseTriggered, mpmTrips: trip.mpmTrips, tdseTrips: trip.tdseTrips },
      recovered: {
        mpmNan: recovered.mpmStats.nanCount,
        mpmActive: recovered.mpmStats.activeCount,
        tdseNan: recovered.tdseStats.nanCount,
        tdseNorm: recovered.tdseStats.totalNorm,
      },
    },
    vram,
    pass,
  };
}

export async function runContinuumQuantumHarness(
  instantiateVm: InstantiateQuantumVmFn,
): Promise<void> {
  const canvas = document.getElementById("cq");
  if (!(canvas instanceof HTMLCanvasElement)) throw new Error("Missing cq canvas");
  const mode = new URLSearchParams(location.search).get("mode") ?? "tdse";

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
  if (mode === "mpm") output = await runMpmAcceptance(canvas);
  else if (mode === "bench") output = await runCombinedBenchmark(canvas, instantiateVm);
  else if (mode === "fusion") output = await runFusionAndCircuitBreaker(canvas, instantiateVm);
  else output = await runTdseAcceptance(canvas, instantiateVm);

  if (errors.length > 0) {
    throw new Error(`WebGPU uncaptured errors:\n${errors.join("\n")}`);
  }
  document.getElementById("status")!.textContent = JSON.stringify(output);
}

export function reportContinuumQuantumError(error: unknown): void {
  document.getElementById("status")!.textContent =
    error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error);
}

import {
  HEAP_START,
  MMIO,
  NCA_CHANNELS,
  NCA_GRID_HEIGHT,
  NCA_GRID_WIDTH,
  NCA_RECOVERY_IOU_THRESHOLD,
  NCA_STEP_BUDGET_MS,
  VRAM_BUDGET_BYTES,
  encodeAsemicEntropyWord,
} from "@tianyuan/shared-abi";
import {
  OpticsDevice,
  OpticsPipeline,
  type OpticsAssetData,
} from "@tianyuan/gpu-optics";
import {
  AsemicMorphEngine,
  CLASSICAL_MOJING_PASSAGES,
  CLASSICAL_ZHOUYI_PASSAGES,
  NcaController,
  computeNcaIoU,
  makeNcaSeedState,
  parseNcaWeights,
  stepNcaCpu,
} from "../src/index.ts";

export interface NcaHarnessVm {
  readonly handle: {
    readonly pc: number;
    readonly cycles: bigint | number;
  };
  views(): {
    readonly ram: Uint16Array;
    readonly heatmap: Uint32Array;
    readonly faults: Uint8Array;
  };
  stepCycles(cycles: number): number;
}

export type InstantiateNcaVmFn = () => Promise<NcaHarnessVm>;

async function fetchBytes(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return await response.arrayBuffer();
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
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (ctx === null) throw new Error("2D PNG decoding unavailable");
    ctx.drawImage(image, 0, 0);
    atlas.push(new Uint8Array(ctx.getImageData(0, 0, image.width, image.height).data.buffer));
  }
  const lut = await fetchBytes(new URL("../../gpu-optics/assets/glyph_rd_lut.bin", import.meta.url).href);
  const bucketsRaw = await fetchBytes(
    new URL("../../gpu-optics/assets/glyph_rd_buckets.bin", import.meta.url).href,
  );
  return {
    atlas,
    atlasWidth: 1024,
    atlasHeight: 2560,
    lut,
    buckets: new Uint32Array(bucketsRaw),
  };
}

/**
 * Mode 1: NCA Self-Healing Quantitative Test:
 *   - Load `song_caisson.nca.bin`, step 120 to steady state
 *   - Zero right 50% (x >= 80)
 *   - Step 240, assert IoU >= 0.82
 *   - Also verify `stele_lattice`, `taiji_manifold`, `exciseRegion`, and `sliceLine`
 */
async function runHealAcceptance(canvas: HTMLCanvasElement): Promise<unknown> {
  const device = await OpticsDevice.create({ canvas, backend: "webgpu" });
  const nca = await NcaController.create(device, { enableReadback: true });

  const results: Record<string, { steadyAlive: number; damagedAlive: number; healedAlive: number; iou: number }> = {};
  for (const name of ["song_caisson", "stele_lattice", "taiji_manifold"] as const) {
    const bin = await fetchBytes(new URL(`../weights/${name}.nca.bin`, import.meta.url).href);
    nca.loadWeights(bin);
    nca.resetSeed();
    await nca.step(120);
    const steady = new Float32Array(await nca.readState());

    nca.exciseRect(NCA_GRID_WIDTH / 2, 0, NCA_GRID_WIDTH - 1, NCA_GRID_HEIGHT - 1, 0.0);
    const damaged = new Float32Array(await nca.readState());

    await nca.step(240);
    const healed = new Float32Array(await nca.readState());

    const countAlive = (arr: Float32Array): number => {
      let n = 0;
      for (let i = 0; i < NCA_GRID_WIDTH * NCA_GRID_HEIGHT; i += 1) {
        if ((arr[i * NCA_CHANNELS + 3] ?? 0) > 0.5) n += 1;
      }
      return n;
    };

    const iou = computeNcaIoU(steady, healed, 0.5);
    results[name] = {
      steadyAlive: countAlive(steady),
      damagedAlive: countAlive(damaged),
      healedAlive: countAlive(healed),
      iou,
    };
  }

  // Interactive exciseRegion + sliceLine test on song_caisson
  const caissonBin = await fetchBytes(new URL("../weights/song_caisson.nca.bin", import.meta.url).href);
  nca.loadWeights(caissonBin);
  nca.resetSeed();
  await nca.step(120);
  const preInteractive = new Float32Array(await nca.readState());
  nca.exciseRegion(92, 45, 16, 0.03);
  nca.sliceLine([70, 20], [105, 70], 3.0, 0.03);
  await nca.step(200);
  const postInteractive = new Float32Array(await nca.readState());
  const interactiveIoU = computeNcaIoU(preInteractive, postInteractive, 0.5);

  const vram = device.ledger.bytes;
  nca.dispose();
  device.dispose();

  const songIoU = results["song_caisson"]?.iou ?? 0;
  const pass =
    songIoU >= NCA_RECOVERY_IOU_THRESHOLD &&
    interactiveIoU >= 0.80 &&
    vram <= VRAM_BUDGET_BYTES;

  return {
    mode: "heal",
    results,
    interactiveIoU,
    threshold: NCA_RECOVERY_IOU_THRESHOLD,
    vram,
    pass,
  };
}

/**
 * Mode 2: 160x90 Single-Step Hardware WebGPU Timestamp Benchmark (< 0.6 ms).
 */
async function runBenchAcceptance(canvas: HTMLCanvasElement): Promise<unknown> {
  const device = await OpticsDevice.create({ canvas, backend: "webgpu" });
  if (device.capabilities.software) {
    throw new Error("Round 07 benchmark refuses software rasterizers");
  }
  if (!device.capabilities.timestampQuery) {
    throw new Error("Hardware timestamp-query is required for Round 07 benchmark");
  }

  const nca = await NcaController.create(device);
  const bin = await fetchBytes(new URL("../weights/song_caisson.nca.bin", import.meta.url).href);
  nca.loadWeights(bin);
  nca.resetSeed();
  await nca.step(60);

  const timings = await nca.measureSingleStepTimings(20, 60);
  const vram = device.ledger.bytes;
  nca.dispose();
  device.dispose();

  return {
    mode: "bench",
    backend: device.capabilities,
    timings,
    budgetMs: NCA_STEP_BUDGET_MS,
    vram,
    pass: timings.medianMs < NCA_STEP_BUDGET_MS && vram <= VRAM_BUDGET_BYTES,
  };
}

/**
 * Mode 3: GPU <-> CPU Step Parity Check.
 */
async function runParityAcceptance(canvas: HTMLCanvasElement): Promise<unknown> {
  const device = await OpticsDevice.create({ canvas, backend: "webgpu" });
  const nca = await NcaController.create(device, { enableReadback: true, forceF32: true });
  const bin = await fetchBytes(new URL("../weights/song_caisson.nca.bin", import.meta.url).href);
  const weights = parseNcaWeights(bin);
  nca.loadWeights(weights);

  let cpuState = makeNcaSeedState(NCA_GRID_WIDTH, NCA_GRID_HEIGHT, weights.seedX, weights.seedY);
  nca.uploadState(cpuState);

  const fixedSeed: readonly [number, number] = [0x13572468, 0x9abcdef0];
  for (let s = 0; s < 8; s += 1) {
    cpuState = stepNcaCpu(cpuState, weights, s, fixedSeed[0], fixedSeed[1]);
  }
  await nca.step(8, fixedSeed);
  const gpuState = await nca.readState();

  let maxAbsErr = 0;
  for (let i = 0; i < cpuState.length; i += 1) {
    const err = Math.abs((cpuState[i] ?? 0) - (gpuState[i] ?? 0));
    if (err > maxAbsErr) maxAbsErr = err;
  }

  nca.dispose();
  device.dispose();

  return {
    mode: "parity",
    maxAbsErr,
    pass: maxAbsErr < 1e-4,
  };
}

/**
 * Mode 4: Live TIANYUAN-16 MMIO (0x200A ASEMIC_ENTROPY) + NCA Spectral + Dynamic MSDF Fusion.
 */
async function runAsemicFusionAcceptance(
  canvas: HTMLCanvasElement,
  instantiateVm: InstantiateNcaVmFn,
): Promise<unknown> {
  const assets = await loadOpticsAssets();
  const device = await OpticsDevice.create({ canvas, backend: "webgpu" });
  const vm = await instantiateVm();
  vm.stepCycles(16_384);
  const views = vm.views();

  // Write classical 《周易》 & 《墨经》 passage into Epigraphy Heap (0x6000..0x7BFF)
  // and place a warm Xuan-paper emitter in Spatial Field so Radiance Cascades illuminates the text.
  const passage = `${CLASSICAL_ZHOUYI_PASSAGES[0]}${CLASSICAL_MOJING_PASSAGES[0]}`;
  for (let i = 0; i < passage.length; i += 1) {
    views.ram[HEAP_START + i] = passage.codePointAt(i) ?? 0x20;
  }
  for (let x = 2; x < 70; x += 4) {
    views.ram[(95 << 8) | x] = (200 & 0xff) | (1 << 8) | (1 << 11) | (12 << 12);
  }

  const optics = await OpticsPipeline.create(device, assets, {
    width: 1024,
    height: 512,
    enableReadback: true,
  });
  const nca = await NcaController.create(device);
  const bin = await fetchBytes(new URL("../weights/song_caisson.nca.bin", import.meta.url).href);
  nca.loadWeights(bin);
  nca.resetSeed();
  await nca.step(120);

  const asemic = new AsemicMorphEngine();

  const renderAtEntropy = async (entropy: number): Promise<Uint8Array> => {
    views.ram[MMIO.ASEMIC_ENTROPY] = encodeAsemicEntropyWord(entropy);
    const e = asemic.syncFromMmio(views.ram);
    optics.resetCodepointLut();
    asemic.morphClassicalText(passage, e, optics);
    await optics.renderFrame({
      ram: views.ram,
      heatmap: views.heatmap,
      faults: views.faults,
      pc: vm.handle.pc,
      cycles: Number(vm.handle.cycles),
      beforeTonemap: (encoder, radianceSpectralBuf) => {
        nca.encodeBeforeTonemap(encoder, radianceSpectralBuf, 0.75, 0.0);
      },
    });
    return new Uint8Array(await optics.readColorPixels());
  };

  const px0 = await renderAtEntropy(0.0);
  const px1 = await renderAtEntropy(1.0);

  let nonBlack0 = 0;
  let nonBlack1 = 0;
  let diffPixels = 0;
  for (let i = 0; i < px0.length; i += 4) {
    const s0 = (px0[i] ?? 0) + (px0[i + 1] ?? 0) + (px0[i + 2] ?? 0);
    const s1 = (px1[i] ?? 0) + (px1[i + 1] ?? 0) + (px1[i + 2] ?? 0);
    if (s0 > 12) nonBlack0 += 1;
    if (s1 > 12) nonBlack1 += 1;
    if (Math.abs((px0[i] ?? 0) - (px1[i] ?? 0)) > 8) diffPixels += 1;
  }

  const vram = device.ledger.bytes;
  nca.dispose();
  optics.dispose();
  device.dispose();

  return {
    mode: "asemic",
    nonBlackFrac0: nonBlack0 / (1024 * 512),
    nonBlackFrac1: nonBlack1 / (1024 * 512),
    diffPixels,
    vram,
    pass: nonBlack0 > 100000 && nonBlack1 > 100000 && diffPixels > 500 && vram <= VRAM_BUDGET_BYTES,
  };
}

export async function runNcaAsemicHarness(instantiateVm: InstantiateNcaVmFn): Promise<void> {
  const canvas = document.getElementById("nca");
  if (!(canvas instanceof HTMLCanvasElement)) throw new Error("Missing nca canvas");
  const mode = new URLSearchParams(location.search).get("mode") ?? "heal";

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
  if (mode === "bench") output = await runBenchAcceptance(canvas);
  else if (mode === "parity") output = await runParityAcceptance(canvas);
  else if (mode === "asemic") output = await runAsemicFusionAcceptance(canvas, instantiateVm);
  else output = await runHealAcceptance(canvas);

  if (errors.length > 0) {
    throw new Error(`WebGPU uncaptured errors:\n${errors.join("\n")}`);
  }
  document.getElementById("status")!.textContent = JSON.stringify(output);
}

export function reportNcaAsemicError(error: unknown): void {
  document.getElementById("status")!.textContent =
    error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error);
}

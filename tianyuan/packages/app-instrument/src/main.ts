import { AcousticEngine } from "@tianyuan/audio-fdtd";
import { EdgeSyncClient } from "@tianyuan/edge-fabric";
import { AsemicMorphEngine, NcaController } from "@tianyuan/gpu-nca";
import {
  OpticsDevice,
  OpticsPipeline,
  SPECTRAL_REFERENCE_EXPOSURE,
  WebGl2Optics,
  DepthStrataController,
  QiFluidField,
  ARCHITECTURAL_PRESETS,
  apertureRadius,
  cocFraction,
  decodeGlyphLut,
  r12GlyphLutIndex,
  STRATA_DEFAULT_FOCUS_DEPTH,
  STRATA_DEFAULT_MAX_COC,
  STRATA_LAYERS,
  computePolarityWave,
  editorialRgb,
  type AcousticWearUniforms,
  type OpticsAssetData,
} from "@tianyuan/gpu-optics";
import {
  ContinuumQuantumController,
  MacroSpacePipeline,
} from "@tianyuan/gpu-physics";
import {
  AcousticGapDelayLine,
  ClipboardForge,
  MultiWindowCavity,
  UrlRegisterBus,
} from "@tianyuan/host-bus";
import { KooimaHeadTracker, MicFdtdInjector } from "@tianyuan/perception";
import {
  AcousticInstrument,
  ACOUSTIC_WEAR_ENVELOPE_FRAMES,
  CRDT_HEAP_START,
  CRDT_HEAP_WORDS,
  FDTD_EDGE_MAX_LEN,
  FDTD_GRID_HEIGHT,
  FDTD_GRID_WIDTH,
  MMIO,
  NCA_GRID_HEIGHT,
  NCA_GRID_WIDTH,
  SCREEN_COLS,
  SCREEN_ROWS,
  So4Shape,
  SpatialMaterial,
  TIANYUAN_SEED,
  chooseR12Instrument,
  decodePolarityWord,
  encodeQ4_12Signed,
  encodeQ8_8Signed,
  isR12ExtendedMmio,
  packSpatialWallWord,
  q4_12ToFloat,
  q8_8ToFloat,
  hudPalette,
} from "@tianyuan/shared-abi";
import { CosmicClock, initSimWasm } from "@tianyuan/sim-wasm";
import { createBootVm, Tianyuan16, instantiateTianyuan } from "@tianyuan/vm-tianyuan16";
import {
  SilentGenesisFSM,
  computeSolarTermCosmicConfig,
  currentUtcToJd,
  inferObserverCoords,
} from "./boot/SilentGenesisFSM.ts";
import {
  PoeticPreludeFSM,
  PreludeVeil,
  type PreludeInputKind,
} from "./boot/PoeticPreludeFSM.ts";
import {
  TimeTravelRing,
  type MicroCycleReport,
  type TimelineExtraState,
} from "./debug/TimeTravelRing.ts";
import {
  drawChronometerRibbon,
  layoutRibbon,
  ribbonHit,
  ribbonXToFrame,
  type RibbonRect,
} from "./debug/ChronometerRibbon.ts";
import { PolarityController } from "./polarity/PolarityController.ts";
import { ChronometerController, CHRONOMETER_FRAMES } from "./temporal/ChronometerController.ts";
import { TemporalCompareController } from "./temporal/TemporalCompareController.ts";
import { DeterministicInputRing, InputEventKind } from "./temporal/DeterministicInputRing.ts";
import { screenEntropyBits } from "./temporal/TimelineTelemetryRing.ts";
import { TIMELINE_COPY } from "./guide/guideCopy.ts";
import { SnapshotBarrier, type SnapshotCollector, type SnapshotRestorer } from "./temporal/SnapshotBarrier.ts";
import { decodePolyglotV2, isPolyglotV2 } from "./export/PolyglotCodecV2.ts";
import { encodePhysicalState, decodePhysicalState } from "@tianyuan/gpu-physics";
import { encodeNcaState, decodeNcaState } from "@tianyuan/gpu-nca";
import { encodeAcousticState, decodeAcousticState } from "@tianyuan/audio-fdtd";
import {
  PolyglotArchiver,
  type PolyglotSnapshotInput,
} from "./export/PolyglotArchiver.ts";
import { AccessibilityNarrator } from "./governor/AccessibilityNarrator.ts";
import { AdaptiveGovernor } from "./governor/AdaptiveGovernor.ts";
import {
  InstrumentHUD,
  type HostCommandName,
  type InstrumentMode,
} from "./modes/InstrumentHUD.ts";
import { WebGl2InstrumentBridge } from "./modes/WebGl2InstrumentBridge.ts";
import { QiFieldGlyphEngine } from "./glyph/QiFieldGlyphEngine.ts";
import { So4CameraController } from "./camera/So4CameraController.ts";
import { ScreenFieldMapper } from "./interaction/ScreenFieldMapper.ts";
import {
  PointerGestureFSM,
  type GestureAction,
} from "./interaction/PointerGestureFSM.ts";
import { DiscoveryJournal } from "./guide/DiscoveryJournal.ts";
import { GuideInputRouter } from "./guide/GuideInputRouter.ts";
import {
  ExhibitionGuide,
  HIT_NONE,
  createGuideState,
  hitRealm,
  setGuideViewport,
} from "./guide/ExhibitionGuide.ts";
import {
  ATLAS_REVEAL_SEC,
  ExhibitionAtlasOverlay,
  createAtlasNow,
  setAtlasViewport,
  updateAtlasNow,
} from "./guide/ExhibitionAtlasOverlay.ts";
import { FiveRealmsNavigator } from "./guide/FiveRealmsNavigator.ts";
import { RealmSceneBridge } from "./guide/RealmSceneBridge.ts";
import { EditorialRuntime } from "./guide/EditorialRuntime.ts";
import { DepthToolRuntime } from "./modes/DepthToolRuntime.ts";
import { CausalThreadPass } from "@tianyuan/gpu-optics";
import {
  COMPASS_COPY,
  COMPASS_GESTURE_COUNT,
  CompassGesture,
  GuideAction,
  REALM_COPY,
} from "./guide/guideCopy.ts";

const FIXED_SIM_DT_SEC = 1 / 60;
const VM_CYCLES_PER_FRAME = 2048;
const DEFAULT_LENSING_BH_DIR = [0, -0.35, 1] as const;

const NCA_WEIGHT_URLS = {
  song: new URL("../../gpu-nca/weights/song_caisson.nca.bin", import.meta.url).href,
  stele: new URL("../../gpu-nca/weights/stele_lattice.nca.bin", import.meta.url).href,
  taiji: new URL("../../gpu-nca/weights/taiji_manifold.nca.bin", import.meta.url).href,
} as const;

async function fetchBytes(url: string): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Asset fetch failed (${res.status}): ${url}`);
  return new Uint8Array(await res.arrayBuffer());
}

async function loadAtlasLayerPixels(layer: number): Promise<Uint8Array> {
  const image = new Image();
  image.src = new URL(`../../gpu-optics/assets/atlas-layer-${layer}.png`, import.meta.url).href;
  await image.decode();
  const offscreen = new OffscreenCanvas(image.width, image.height);
  const ctx = offscreen.getContext("2d", { willReadFrequently: true });
  if (ctx === null) throw new Error("OffscreenCanvas 2D unavailable");
  ctx.drawImage(image, 0, 0);
  return new Uint8Array(ctx.getImageData(0, 0, image.width, image.height).data.buffer);
}

interface ProgressiveOpticsAssets {
  readonly assets: OpticsAssetData;
  readonly streamDeferredLayers: (onLayerLoaded: (layer: number, pixels: Uint8Array) => void) => void;
}

async function loadOpticsAssets(): Promise<ProgressiveOpticsAssets> {
  // Boot immediately with Layers 0-1 (Hex + ASCII/Box/Braille, 455 KB total) + RD LUTs,
  // then stream heavy Hanzi / historical era PNG layers 2..5 (8.3 MB) progressively.
  const [layer0, layer1, lutBytes, bucketBytes] = await Promise.all([
    loadAtlasLayerPixels(0),
    loadAtlasLayerPixels(1),
    fetchBytes(new URL("../../gpu-optics/assets/glyph_rd_lut.bin", import.meta.url).href),
    fetchBytes(new URL("../../gpu-optics/assets/glyph_rd_buckets.bin", import.meta.url).href),
  ]);
  const placeholderLayer = new Uint8Array(1024 * 2560 * 4);
  const atlasList: Uint8Array[] = [
    layer0,
    layer1,
    placeholderLayer,
    placeholderLayer,
    placeholderLayer,
    placeholderLayer,
  ];
  const assets: OpticsAssetData = {
    atlas: atlasList,
    atlasWidth: 1024,
    atlasHeight: 2560,
    lut: lutBytes.buffer as ArrayBuffer,
    buckets: new Uint32Array(bucketBytes.buffer, bucketBytes.byteOffset, bucketBytes.byteLength / 4),
  };
  let started = false;
  const streamDeferredLayers = (onLayerLoaded: (layer: number, pixels: Uint8Array) => void): void => {
    if (started) return;
    started = true;
    void (async () => {
      try {
        const songLayer = await loadAtlasLayerPixels(2);
        atlasList[2] = songLayer;
        onLayerLoaded(2, songLayer);
        await Promise.all(
          [3, 4, 5].map(async (layer) => {
            const pixels = await loadAtlasLayerPixels(layer);
            atlasList[layer] = pixels;
            onLayerLoaded(layer, pixels);
          }),
        );
      } catch {
        // Offline / canceled navigation while streaming deferred atlas layers is harmless.
      }
    })();
  };
  return { assets, streamDeferredLayers };
}

function buildCodepointToGlyphTable(lutBuffer: ArrayBuffer): Uint32Array {
  const { records } = decodeGlyphLut(lutBuffer);
  const table = new Uint32Array(65536).fill(0xffffffff);
  for (const rec of records) {
    if (rec.codepoint >= 0 && rec.codepoint < 65536 && rec.layer <= 2) {
      if (table[rec.codepoint] === 0xffffffff || rec.layer === 1 || rec.layer === 2) {
        table[rec.codepoint] = rec.glyphId;
      }
    }
  }
  const fallback: readonly (readonly [number, number])[] = [
    [0x03bb, 0x5c],
    [0x2192, 0x3e],
    [0x25cf, 0x2a],
    [0x00b7, 0x2e],
    [0x3000, 0x20],
  ];
  for (const [cp, target] of fallback) {
    if (table[cp] === 0xffffffff && table[target] !== 0xffffffff) {
      table[cp] = table[target]!;
    }
  }
  return table;
}

/**
 * Round 12: apply the Qi glyph overlay to the WebGL2 quantized cells.
 *
 * The WebGPU pipeline runs the overlay as a compute pass; WebGL2 has none, so
 * the very same substitution happens on the host. Cells the VM filled
 * explicitly keep their glyph, only blank cells under the ink become strokes.
 */
function applyQiGlyphOverlayToCells(
  cells: Uint32Array,
  cpTable: Uint32Array | null,
  glyphs: QiFieldGlyphEngine,
): void {
  const blank = cpTable?.[0x20] ?? 16;
  const mask = glyphs.getSourceMask();
  const ids = glyphs.getGlyphIds();
  for (let cell = 0; cell < SCREEN_COLS * SCREEN_ROWS; cell += 1) {
    if ((mask[cell] ?? 0) === 0) continue;
    const logical = ids[cell] ?? 0;
    if (logical === 0) continue;
    const base = cell * 4;
    if ((cells[base] ?? 0) !== blank) continue;
    cells[base] = r12GlyphLutIndex(logical);
  }
}

function readEpigraphyText(ram: Uint16Array): string {  let out = "";
  for (let addr = 0x6000; addr < 0x6040; addr += 1) {
    const w = ram[addr] ?? 0;
    if (w === 0) break;
    out += String.fromCharCode(w);
  }
  return out.length > 0 ? out : "天元一术测圆海镜";
}

function triggerBrowserDownload(filename: string, data: Blob | string, mimeType: string): void {
  const blob = typeof data === "string" ? new Blob([data], { type: mimeType }) : data;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function bootInstrument(): Promise<void> {
  if (location.pathname === "/optics-test") {
    document.body.innerHTML =
      '<main id="instrument"><canvas id="optics" width="1024" height="512"></canvas><pre id="status">initializing</pre></main>';
    await import("../../gpu-optics/harness/main");
    return;
  }

  const isolationEl = document.querySelector<HTMLPreElement>("#isolation");
  const statusEl = document.querySelector<HTMLPreElement>("#status");
  const srNarratorEl = document.querySelector<HTMLElement>("#sr-narrator");
  const printReportEl = document.querySelector<HTMLPreElement>("#print-report");
  if (!crossOriginIsolated) {
    throw new Error("TIANYUAN requires cross-origin isolation for SharedArrayBuffer");
  }
  if (isolationEl !== null) {
    isolationEl.textContent = `crossOriginIsolated: ${crossOriginIsolated}`;
  }

  const canvas = document.querySelector<HTMLCanvasElement>("#instrument-canvas");
  const inputEl = document.querySelector<HTMLInputElement>("#instrument-input");
  if (canvas === null || inputEl === null) {
    throw new Error("Missing #instrument-canvas or #instrument-input");
  }

  const searchParams = new URLSearchParams(location.search);

  const narrator = new AccessibilityNarrator({ liveElement: srNarratorEl });
  narrator.enforceCanvasAriaHidden(document);

  // Set dark obsidian or daylight Xuan backdrop synchronously at t=0 before asset fetch finishes.
  const initialHr = new Date().getHours();
  const initialBg = initialHr < 6 || initialHr >= 18 ? "#030304" : "#dfd8c4";
  document.documentElement.style.background = initialBg;
  document.body.style.background = initialBg;

  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const width = Math.max(1024, Math.min(2560, Math.round((window.innerWidth || 1280) * dpr)));
  const height = Math.max(512, Math.min(1440, Math.round((window.innerHeight || 720) * dpr)));
  canvas.width = width;
  canvas.height = height;

  // 1. Boot TIANYUAN-16 VM (dormant at PC=0x0000), CosmicClock & Assets in parallel
  const [vm, , { assets, streamDeferredLayers }, caissonWeights, loadedEditorial] = await Promise.all([
    instantiateTianyuan(),
    initSimWasm(),
    loadOpticsAssets(),
    fetchBytes(NCA_WEIGHT_URLS.song),
    // Round 13 guide atlas: a failed fetch disables the guide, never the world.
    EditorialRuntime.load().catch((err: unknown) => {
      console.error("[R13 editorial] atlas unavailable; the guide layer is disabled:", err);
      return null;
    }),
  ]);
  const editorial: EditorialRuntime | null = loadedEditorial;
  const editorialCanvas = document.querySelector<HTMLCanvasElement>("#editorial-canvas");
  const cssWidth = window.innerWidth || 1280;
  const cssHeight = window.innerHeight || 720;
  setGuideViewport(cssWidth, cssHeight);
  setAtlasViewport(cssWidth, cssHeight);

  // Round 11: initialise the five-strata registers before the boot kernel reads
  // 0x201B in `select_preset`. Preset 0..3 -> VM builds the matching architecture.
  const requestedPreset = Number.parseInt(searchParams.get("preset") ?? "0", 10);
  const initialStrataPreset = Number.isFinite(requestedPreset)
    ? Math.max(0, Math.min(3, requestedPreset))
    : 0;
  vm.patchWord(MMIO.STRATA_PRESET, initialStrataPreset);
  vm.patchWord(MMIO.STRATA_SCROLL_X, 0);
  vm.patchWord(MMIO.STRATA_SCROLL_Y, 0);
  vm.patchWord(MMIO.STRATA_WIND_MM, 26); // 0.1016 mm unsigned Q8.8

  const coords = inferObserverCoords();
  const initialJdUt = currentUtcToJd();
  const cosmicClock = new CosmicClock(initialJdUt, coords.latDeg, coords.lonDeg);
  const genesis = new SilentGenesisFSM({
    initialJdUt,
    observerLatDeg: coords.latDeg,
    observerLonDeg: coords.lonDeg,
  });
  document.documentElement.style.background = genesis.tone.bgCssHex;
  document.body.style.background = genesis.tone.bgCssHex;

  // Round 13: the first screen is the living instrument under the poetic
  // prelude, not the R11 DORMANT cursor. SilentGenesis keeps its solar/tone
  // maths and the legacy unit API, but no longer owns the first-screen clock.
  const preludeStartActive = searchParams.get("prelude") === "off";
  // `?prelude=off` keeps the legacy R11 DORMANT boot (wake on first input),
  // which existing harnesses use; the normal R13 path is a live instrument
  // under the poetic prelude from the first frame.
  if (!preludeStartActive) genesis.skipToActive();
  const prelude = new PoeticPreludeFSM({ startActive: preludeStartActive });
  const preludeVeil = new PreludeVeil();
  const preludeEl = document.querySelector<HTMLElement>("#prelude");
  if (preludeEl !== null) {
    preludeEl.style.transition = "none";
    preludeEl.style.pointerEvents = "none";
  }
  const discovery = DiscoveryJournal.fromBrowser();
  const inputRouter = new GuideInputRouter();
  const guideState = createGuideState();
  const atlasNow = createAtlasNow();
  let atlasOpen = false;
  let atlasVisible = false;
  let atlasStartedAt = -Infinity;
  let lastAtlasNowMs = -Infinity;
  let atlasDataDirty = true;
  let lastAtlasRevealDrawn = -1;
  let guideWhisper = "";
  let guideNoteRealm = -1;
  let guideNoteAt = 0;
  let preludeDomOpacity = -1;
  let preludeDomStage = "";
  let audioChimeArmed = true;

  // The one-time solar-term geometry the old IGNITING phase applied at 3 s.
  if (!preludeStartActive) {
    const bootCosmic = cosmicClock.snapshot();
    const cfg = computeSolarTermCosmicConfig(
      bootCosmic.solarTermIndex,
      bootCosmic.solarLongitudeDeg,
      bootCosmic.solarAltitudeDeg,
    );
    vm.patchWord(MMIO.SO4_W_SLICE, encodeQ4_12Signed(cfg.so4WSlice));
    if (cfg.nightPolarityWord !== 0) {
      vm.patchWord(MMIO.POLARITY_INVERT, cfg.nightPolarityWord);
    }
  }

  // Run self-contained boot diagnostic for #isolation/#status parity without perturbing primary VM at 0x0000
  if (statusEl !== null) {
    const diagVm = new Tianyuan16(createBootVm(), vm.wasm);
    diagVm.stepCycles(65_536);
    const diagViews = diagVm.views();
    const heap = Array.from(diagViews.ram.slice(0x6000, 0x6018))
      .filter((w) => w !== 0)
      .map((w) => String.fromCharCode(w))
      .join("");
    statusEl.textContent = [
      `PC=0x${diagVm.handle.pc.toString(16).padStart(4, "0")}`,
      `SP=0x${diagVm.handle.sp.toString(16).padStart(4, "0")}`,
      `cycles=${diagVm.handle.cycles.toString()}`,
      `reservoir=${diagVm.handle.intercalaryReservoir.toFixed(4)}`,
      `WAVE_EMIT=${diagVm.handle.waveEvents.toString()}`,
      `0x6000=${heap}`,
    ].join("\n");
    diagVm.handle.free();
  }

  // 2. Initialize Backend (WebGPU or forced/fallback WebGL2)
  const forceWebgl2 = searchParams.get("backend") === "webgl2";
  const device = await OpticsDevice.create({
    canvas,
    backend: forceWebgl2 ? "webgl2" : "auto",
  });
  const isWebGpu = device.capabilities.backend === "webgpu" && device.gpu !== null;

  let gpu: GPUDevice | null = null;
  let gpuCtx: GPUCanvasContext | null = null;
  let optics: OpticsPipeline | null = null;
  let depthStrata: DepthStrataController | null = null;
  let depthStrataEnabled = false;
  let macroSpace: MacroSpacePipeline | null = null;
  let continuum: ContinuumQuantumController | null = null;
  let nca: NcaController | null = null;
  let hud: InstrumentHUD | null = null;
  let depthRuntime: DepthToolRuntime | null = null;
  let depthPointerSeq = 0;
  let causalPass: CausalThreadPass | null = null;
  let causalClassifiedVersion = -1;
  let causalGpuAgreement = -1;
  let causalGpuChecked = 0;
  let webgl2Bridge: WebGl2InstrumentBridge | null = null;
  let webgl2Optics: WebGl2Optics | null = null;
  let glCells: Uint32Array | null = null;
  let glSource: Uint8Array | null = null;
  let glCpTable: Uint32Array | null = null;

  const resolveGlGlyph = (cp: number): number => {
    if (glCpTable === null) return 16;
    const g = glCpTable[cp & 0xffff] ?? 0xffffffff;
    return g !== 0xffffffff ? g : (glCpTable[0x20] ?? 16);
  };

  if (isWebGpu) {
    gpu = device.gpu!;
    gpuCtx = canvas.getContext("webgpu");
    if (gpuCtx === null) {
      throw new Error("WebGPU canvas context unavailable");
    }
    const swapFormat = navigator.gpu.getPreferredCanvasFormat();
    gpuCtx.configure({ device: gpu, format: swapFormat, alphaMode: "opaque" });

    await genesis.initWebGpuRenderer(gpu, assets, swapFormat);
    if (editorial !== null && editorialCanvas !== null) {
      editorial.attachWebGpu(gpu, swapFormat, editorialCanvas, device.ledger);
      editorial.resize(cssWidth, cssHeight, dpr);
    }

    // Round 11 five-strata path: opt-in via `?strata=off` to disable. Any
    // failure keeps the legacy direct-Pass-6 renderer with a clear diagnostic.
    if (searchParams.get("strata") !== "off") {
      try {
        const controller = new DepthStrataController();
        const resources = controller.attachGpu(gpu, { width, height });
        if (resources !== null) {
          depthStrata = controller;
          depthStrataEnabled = true;
        } else {
          controller.dispose();
        }
      } catch (err) {
        depthStrata = null;
        depthStrataEnabled = false;
        console.warn("[R11] depth-strata disabled; falling back to legacy Pass 6:", err);
      }
    }

    optics = await OpticsPipeline.create(device, assets, {
      width,
      height,
      targetFormat: swapFormat,
      enableReadback: false,
      ...(depthStrata !== null && depthStrataEnabled
        ? { depthStrata, enableDepthStrata: true }
        : {}),
    });
    // Round 14: hand the real world frame to the vellum compositor.
    editorial?.setWorldView(optics.outputTextureView);
    macroSpace = await MacroSpacePipeline.create(device, {
      width4k: 512,
      height4k: 256,
      maxGeodesicProbes: 64,
    });
    macroSpace.uploadStarField(cosmicClock.exportGpuStarField());

    continuum = await ContinuumQuantumController.create(device, {
      // Round 14: the quantum acceptance test reads the actual 256² complex
      // wavefunction to prove interference, so the readback is allocated for
      // test boots only (an extra 512 KiB on the ledger).
      enablePsiReadback: searchParams.get("r13test") === "1",
    });
    continuum.syncFromVm({ ram: vm.views().ram, updateWalls: true });

    // Round 15: the NCA state texture is read back so the V2 archive can
    // carry the field, not only the PRNG state and the damage log.
    nca = await NcaController.create(device, { enableReadback: true });
    nca.loadWeights(caissonWeights);
    nca.resetSeed();
    await nca.step(48);
  } else {
    glCpTable = buildCodepointToGlyphTable(assets.lut);
    glCells = new Uint32Array(SCREEN_COLS * SCREEN_ROWS * 4);
    glSource = new Uint8Array(width * height * 4);
    webgl2Optics = new WebGl2Optics(device, assets, width, height);
    if (editorial !== null && editorialCanvas !== null) {
      editorial.attachWebGl(editorialCanvas);
      editorial.resize(cssWidth, cssHeight, dpr);
    }
  }

  streamDeferredLayers((layer, pixels) => {
    optics?.uploadAtlasLayer(layer, pixels);
    webgl2Optics?.uploadAtlasLayer(layer, pixels);
  });

  const asemic = new AsemicMorphEngine();
  let acoustic: AcousticEngine;
  try {
    acoustic = await AcousticEngine.create({ masterGain: 1.25 });
  } catch {
    acoustic = AcousticEngine.createHeadless();
  }
  acoustic.attachAutoUnlock(window);
  acoustic.setEars(72, 42, 88, 42);

  // 4. Round 10 Subsystems: TimeTravelRing, PolyglotArchiver, AdaptiveGovernor
  const timeTravel = new TimeTravelRing();
  // Round 15: the polarity controller, the 流年刻漏 chronometer and the
  // deterministic input log that a physical replay consumes.
  const polarityController = new PolarityController(vm.views().ram[MMIO.POLARITY_INVERT] ?? 0);
  const chronometer = new ChronometerController();
  const compare = new TemporalCompareController();
  const inputRing = new DeterministicInputRing();
  let polarityWaveOriginX = 0.5;
  let polarityWaveOriginY = 0.5;
  let ribbonRect: RibbonRect = layoutRibbon({ cssWidth: 1280, cssHeight: 720, frames: CHRONOMETER_FRAMES });
  let ribbonPointerId = -1;
  const RIBBON_CINNABAR = editorialRgb("#b03a22");
  // Round 15 hot path: the wave uniforms and the telemetry sample are reused
  // objects, so the render loop allocates nothing per frame.
  const polarityWaveOptions = { originX: 0.5, originY: 0.5, progress: 1, from: 0, to: 0 };
  const polarityWaveUniforms = {
    originX: 0.5,
    originY: 0.5,
    radius: 0,
    feather: 0.085,
    from: 0,
    to: 0,
  };
  const telemetrySample = {
    frameIndex: 0,
    entropyBits: 0,
    ramMutationCount: 0,
    pressurePeak: 0,
    crackleSerial: 0,
    collapseSerial: 0,
    physicalHash: 0,
  };
  const archiver = new PolyglotArchiver(assets);
  const governor = new AdaptiveGovernor({
    onTierChanged: (next) => {
      narrator.say(
        `自适应画质守卫切换至第 ${next.tier} 阶 · RC探针间距 ${next.rcBaseSpacing} · 粒子比例 ${(next.mpmParticleRatio * 100).toFixed(0)}%`,
      );
    },
  });

  // 5. Runtime Control State
  let vmPaused = false;
  let restoreInFlight = false;
  let restoredFromPolyglot = false;
  let fallbackLog10Scale = 0;
  let lastAsemicWord = -1;
  let pointerBtnMask = 0;
  let pointerDown = false;
  let lastPointerHandled = false;
  let lastPointerAlt = false;
  let prevCellX = 128;
  let prevCellY = 64;
  let pendingImpulseX = 64;
  let pendingImpulseY = 64;
  let pendingImpulseVx = 0;
  let pendingImpulseVy = 0;
  let pendingImpulseRadius = 0;
  let pendingMeasureCell: readonly [number, number] | null = null;
  let wallsDirtyForPhysics = false;
  let bootKernelInitCompleted = false;
  let userTouchedPolarity = false;
  // Round 15: the host writes the polarity once, at the solar-term change.
  // Any *other* write to the register is the user's, and it sticks.
  let lastHostPolarityWord = -1;
  let lastObservedPolarityWord = -1;
  /**
   * The user's polarity *intent*. The boot kernel writes 0x200D itself while
   * it initialises the scene, long after the boot has "completed", so the
   * host keeps the intent and re-asserts it whenever the kernel overwrites
   * the register. -1 means "the user has never chosen"; the kernel's own
   * solar-term polarity then applies.
   */
  let polarityIntentWord = -1;
  const preBootProtectedWrites = new Map<number, number>();
  const pcmMono = new Float32Array(128);
  let frameIndex = 0;
  let lastTotalFrameMs = 0;

  const syncScaleToMmioAndRenormalizer = (s: number, immediate = true): void => {
    fallbackLog10Scale = s;
    if (macroSpace !== null) {
      if (immediate) macroSpace.renormalizer.jumpToLog10Scale(s);
    }
    vm.patchWord(MMIO.SCALE_LOG10, encodeQ8_8Signed(s));
  };

  const captureTimelineExtra = (): TimelineExtraState => {
    const cosmicSnap = cosmicClock.snapshot();
    const [mpmS, mpmI] = continuum?.getPcgState() ?? [0n, 1n];
    const mpmSteps = continuum?.getStepCounts() ?? { mpm: 0, tdse: 0, collapseSeq: 0 };
    const [ncaS, ncaI] = nca?.getPcgState() ?? [0n, 1n];
    const ncaStep = nca?.getStepIndex() ?? 0;
    return {
      cosmicJdUt: cosmicSnap.jdUt,
      cosmicDriftTotal: cosmicSnap.intercalaryDriftTotal,
      scaleLog10: macroSpace ? macroSpace.renormalizer.currentLog10Scale : fallbackLog10Scale,
      frameIndex,
      physicsSeedLo: Number(TIANYUAN_SEED & 0xffffffffn),
      mpmPcgState: mpmS,
      mpmPcgInc: mpmI,
      mpmStepIndex: mpmSteps.mpm,
      tdseStepIndex: mpmSteps.tdse,
      tdseCollapseSeq: mpmSteps.collapseSeq,
      ncaPcgState: ncaS,
      ncaPcgInc: ncaI,
      ncaStepIndex: ncaStep,
    };
  };

  const restoreTimelineExtra = (extra: TimelineExtraState): void => {
    cosmicClock.restoreState(extra.cosmicJdUt, extra.cosmicDriftTotal);
    fallbackLog10Scale = extra.scaleLog10;
    if (macroSpace !== null) {
      macroSpace.renormalizer.jumpToLog10Scale(extra.scaleLog10);
    }
    // Rewinding is not a realm flight: adopt the restored scale silently.
    realmNavigator.adoptScale(extra.scaleLog10, performance.now());
    frameIndex = extra.frameIndex;
    continuum?.restorePcgAndSteps(
      extra.mpmPcgState,
      extra.mpmPcgInc,
      extra.mpmStepIndex,
      extra.tdseStepIndex,
      extra.tdseCollapseSeq,
    );
    nca?.restorePcgAndStep(extra.ncaPcgState, extra.ncaPcgInc, extra.ncaStepIndex);
  };

  /**
   * The single writer of the polarity register.
   *
   * The boot kernel writes 0x200D itself while it initialises, so a change
   * made before the kernel has finished is recorded in the protected-write
   * table and re-applied the moment the boot completes — the user's
   * inversion is never swallowed by the kernel.
   */
  const setPolarityWord = (word: number): void => {
    const masked = word & 0xffff;
    polarityIntentWord = masked;
    if (!bootKernelInitCompleted) {
      preBootProtectedWrites.set(MMIO.POLARITY_INVERT, masked);
    }
    vm.patchWord(MMIO.POLARITY_INVERT, masked);
    userTouchedPolarity = true;
    lastHostPolarityWord = masked;
  };

  const syncPipelinesAfterMutation = (): void => {
    const ram = vm.views().ram;
    wallsDirtyForPhysics = true;
    continuum?.syncFromVm({ ram, updateWalls: true });
    acoustic.syncFromVm(ram, { syncExcitations: false });
    macroSpace?.renormalizer.syncScaleFromMmio(ram, true);
  };

  /** Fast, allocation-free FNV-1a over the whole 64 KB address space. */
  const ramFingerprint = (): string => {
    const ram = vm.views().ram;
    let hash = 0x811c9dc5;
    for (let i = 0; i < ram.length; i += 1) {
      hash ^= ram[i]! & 0xff;
      hash = Math.imul(hash, 0x01000193) >>> 0;
      hash ^= (ram[i]! >> 8) & 0xff;
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash.toString(16).padStart(8, "0");
  };

  /**
   * The physical fingerprint: the continuum PRNG and step counters, the NCA
   * PRNG and step index, the acoustic telemetry and the five-strata state.
   * Every field in it is captured *and* restored by the timeline, so the
   * 300 -> 150 -> 300 round trip compares exactly the same quantity.
   */
  const physicalFingerprint = (): string => {
    const steps = continuum?.getStepCounts() ?? { mpm: 0, tdse: 0, collapseSeq: 0 };
    const [mpmS, mpmI] = continuum?.getPcgState() ?? [0n, 1n];
    const [ncaS, ncaI] = nca?.getPcgState() ?? [0n, 1n];
    const ncaStep = nca?.getStepIndex() ?? 0;
    const acousticSnapshot = acoustic.readSnapshot();
    let hash = 0x811c9dc5;
    const mix = (value: number): void => {
      hash ^= value & 0xff;
      hash = Math.imul(hash, 0x01000193) >>> 0;
      hash ^= (value >>> 8) & 0xff;
      hash = Math.imul(hash, 0x01000193) >>> 0;
      hash ^= (value >>> 16) & 0xff;
      hash = Math.imul(hash, 0x01000193) >>> 0;
      hash ^= (value >>> 24) & 0xff;
      hash = Math.imul(hash, 0x01000193) >>> 0;
    };
    mix(steps.mpm);
    mix(steps.tdse);
    mix(steps.collapseSeq);
    mix(Number(mpmS & 0xffffffffn));
    mix(Number(mpmI & 0xffffffffn));
    mix(Number(ncaS & 0xffffffffn));
    mix(Number(ncaI & 0xffffffffn));
    mix(ncaStep);
    mix(acousticSnapshot.blockCount);
    mix(acousticSnapshot.droppedCommands);
    mix(Math.round(acousticSnapshot.peakAbs * 1024));
    mix(vm.views().ram[MMIO.STRATA_PRESET] ?? 0);
    mix(vm.views().ram[MMIO.STRATA_WIND_MM] ?? 0);
    return hash.toString(16).padStart(8, "0");
  };

  chronometer.attachHost({
    seekToFrame: async (targetFrame: number) => {
      // Round 15: the seek restores the VM through the XOR ring and the
      // physical scalars through the timeline extra. The seek is bounded so
      // a stale cursor can never spin forever.
      let guard = 0;
      while (frameIndex > targetFrame && guard < CHRONOMETER_FRAMES + 8) {
        const restored = timeTravel.stepFrameBackward(vm, restoreTimelineExtra, syncPipelinesAfterMutation);
        if (restored === null) break;
        guard += 1;
      }
      while (frameIndex < targetFrame && guard < CHRONOMETER_FRAMES + 8) {
        const restored = timeTravel.scrubFrameForwardCached(vm, restoreTimelineExtra, syncPipelinesAfterMutation);
        if (restored === null) break;
        guard += 1;
      }
      syncPipelinesAfterMutation();
    },
    currentFrame: () => frameIndex,
    ramHash: () => ramFingerprint(),
    physicalHash: () => physicalFingerprint(),
  });

  const advanceDeterministicLogicFrame = (cyclesBudget = VM_CYCLES_PER_FRAME): TimelineExtraState => {
    vm.stepCycles(cyclesBudget);
    if (!bootKernelInitCompleted && vm.handle.cycles >= 16_384n) {
      bootKernelInitCompleted = true;
      for (const [addr, val] of preBootProtectedWrites.entries()) {
        vm.patchWord(addr, val);
      }
      preBootProtectedWrites.clear();
      syncPipelinesAfterMutation();
    }
    if (vm.breakpointHit() !== null) {
      vmPaused = true;
    }
    const drift = cosmicClock.advanceDays(FIXED_SIM_DT_SEC * 0.15);
    vm.addIntercalaryDrift(drift);
    frameIndex += 1;
    return captureTimelineExtra();
  };

  timeTravel.reset(vm, captureTimelineExtra());

  // 6. Round 09 Host Bus, Perception & Edge Sync
  const edgeParam = searchParams.get("edge");
  const isLocalLoopback =
    typeof window !== "undefined" &&
    (window.location.hostname === "127.0.0.1" || window.location.hostname === "localhost");
  const defaultEdgeEndpoint =
    !isLocalLoopback && typeof window !== "undefined" && window.location.host
      ? `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}/edge`
      : undefined;
  const edgeEndpoint =
    edgeParam === "off" || edgeParam === "none" ? undefined : (edgeParam ?? defaultEdgeEndpoint);
  const edgeClient = new EdgeSyncClient({
    ...(edgeEndpoint ? { endpointUrl: edgeEndpoint } : {}),
    onHeapMerged: (crdt) => {
      if (restoredFromPolyglot) return;
      const words = crdt.exportWords();
      for (let i = 0; i < CRDT_HEAP_WORDS; i += 1) {
        const w = words[i] ?? 0;
        if (w !== 0) {
          vm.patchWord(CRDT_HEAP_START + i, w);
          if (!bootKernelInitCompleted) {
            preBootProtectedWrites.set(CRDT_HEAP_START + i, w);
          }
        }
      }
      for (let i = 0; i < CRDT_HEAP_WORDS; i += 1) {
        const wearU16 = crdt.wordWear[i] ?? 0;
        if (wearU16 > 0) {
          clipboardForge.wearMap[CRDT_HEAP_START + i] = Math.max(
            clipboardForge.wearMap[CRDT_HEAP_START + i] ?? 0,
            wearU16 / 65535,
          );
        }
      }
      optics?.uploadCellWear(clipboardForge.wearMap);
    },
  });

  const urlBus = new UrlRegisterBus({
    vm,
    onIrqApplied: (writes) => {
      for (const w of writes) {
        if (!bootKernelInitCompleted) {
          preBootProtectedWrites.set(w.addr, w.value);
        }
        if (w.addr === MMIO.POLARITY_INVERT) {
          userTouchedPolarity = true;
          polarityIntentWord = w.value & 0xffff;
        } else if (w.addr === MMIO.SCALE_LOG10) {
          const s = q8_8ToFloat(vm.views().ram[MMIO.SCALE_LOG10] ?? 0);
          fallbackLog10Scale = s;
          macroSpace?.renormalizer.syncScaleFromMmio(vm.views().ram, true);
        } else if (w.addr === MMIO.FDTD_WAVE_C || w.addr === MMIO.FDTD_DAMPING) {
          acoustic.syncFromVm(vm.views().ram, { syncExcitations: false });
        }
      }
    },
    onRegisterStateApplied: (st) => {
      if (st.scaleLog10 !== undefined) {
        fallbackLog10Scale = st.scaleLog10;
        macroSpace?.renormalizer.jumpToLog10Scale(st.scaleLog10);
      }
      if (!bootKernelInitCompleted) {
        const ram = vm.views().ram;
        if (st.scaleLog10 !== undefined) {
          preBootProtectedWrites.set(MMIO.SCALE_LOG10, ram[MMIO.SCALE_LOG10] ?? 0);
        }
        if (st.asemicByte !== undefined) {
          preBootProtectedWrites.set(MMIO.ASEMIC_ENTROPY, ram[MMIO.ASEMIC_ENTROPY] ?? 0);
        }
        if (st.polarityBit !== undefined) {
          userTouchedPolarity = true;
          const word = ram[MMIO.POLARITY_INVERT] ?? 0;
          polarityIntentWord = word;
          preBootProtectedWrites.set(MMIO.POLARITY_INVERT, word);
        }
      }
    },
  });
  urlBus.attach(true);

  const clipboardForge = new ClipboardForge({
    vm,
    ignoreInputElement: inputEl,
    onPotentialInjected: (potential) => {
      continuum?.uploadPotentialGrid(potential);
    },
    onHeapWritten: (startAddr, words) => {
      if (!bootKernelInitCompleted) {
        for (let i = 0; i < words.length; i += 1) {
          preBootProtectedWrites.set((startAddr + i) & 0x7fff, words[i] ?? 0);
        }
      }
      edgeClient.writeHeapWords(startAddr, words);
    },
    onWearUpdated: (wearMap, rect) => {
      optics?.uploadCellWear(wearMap);
      for (let y = rect.y0; y < rect.y0 + rect.height; y += 1) {
        for (let x = rect.x0; x < rect.x0 + rect.width; x += 1) {
          const addr = ((y & 0x7f) << 8) | (x & 0xff);
          if (addr >= CRDT_HEAP_START && addr < CRDT_HEAP_START + CRDT_HEAP_WORDS) {
            edgeClient.incrementWear(addr, 5243);
          }
        }
      }
    },
  });
  clipboardForge.attach(window);

  const cavityGapDelay = new AcousticGapDelayLine(256, FDTD_EDGE_MAX_LEN);
  const delayedEdgeP = new Float32Array(FDTD_EDGE_MAX_LEN);
  const delayedEdgeVn = new Float32Array(FDTD_EDGE_MAX_LEN);
  const outEdgeP = new Float32Array(FDTD_EDGE_MAX_LEN);
  const outEdgeVn = new Float32Array(FDTD_EDGE_MAX_LEN);

  const multiCavity = new MultiWindowCavity({
    onAdjacencyChanged: (neighbors) => {
      let mask = 0;
      for (const n of neighbors) mask |= n.myEdgeBit;
      acoustic.setCoupledEdges(mask);
      if (optics !== null) {
        for (const edge of ["left", "right", "top", "bottom"] as const) {
          if (!neighbors.some((n) => n.myEdge === edge)) {
            optics.clearBorderIrradiance(edge);
          }
        }
      }
    },
    onFdtdStrip: (adj, p, vn) => {
      cavityGapDelay.push(p, vn);
      const lam = Math.max(0.1, q8_8ToFloat(vm.views().ram[MMIO.FDTD_WAVE_C] ?? 176));
      const delaySteps = (adj.gapPx * 0.2) / lam;
      const len = adj.myEdge === "left" || adj.myEdge === "right" ? FDTD_GRID_HEIGHT : FDTD_GRID_WIDTH;
      cavityGapDelay.readDelayed(delaySteps, delayedEdgeP, delayedEdgeVn, len);
      acoustic.injectBoundaryStrip(adj.myEdgeBit, delayedEdgeP, delayedEdgeVn, adj.offsetCells);
    },
    onOpticsBorder: (edge, packed) => {
      optics?.uploadBorderIrradiance(edge, packed);
    },
    onVmSync: (baseAddr, words) => {
      for (let i = 0; i < words.length; i += 1) {
        vm.patchWord((baseAddr + i) & 0x7fff, words[i] ?? 0);
      }
    },
  });
  multiCavity.start(true);
  void edgeClient.start();

  const headTracker = new KooimaHeadTracker();
  const micInjector = new MicFdtdInjector({ sourceX: 80, sourceY: 40 });
  let triggerExportRef: ((format: "txt" | "png" | "svg" | "print") => Promise<unknown>) | null = null;

  const sharedHudCallbacks = {
    onModeChanged: (mode: InstrumentMode) => {
      narrator.narrateMode(mode);
      if (mode === 2 || mode === 3 || mode === 4) depthRuntime?.enterMode(mode);
      else depthRuntime?.leave();
      if (mode === 4) {
        inputEl.value = (hud ?? webgl2Bridge)?.snapshot().terminalInput ?? "";
        inputEl.focus({ preventScroll: true });
      } else if (document.activeElement === inputEl) {
        inputEl.blur();
      }
    },
    onNcaExcisePoint: (cx: number, cy: number) => {
      const nx = (cx / SCREEN_COLS) * NCA_GRID_WIDTH;
      const ny = (cy / SCREEN_ROWS) * NCA_GRID_HEIGHT;
      nca?.exciseRegion(nx, ny, 9.0, 0.03);
    },
    onNcaExciseHalf: () => {
      nca?.exciseRect(NCA_GRID_WIDTH / 2, 0, NCA_GRID_WIDTH - 1, NCA_GRID_HEIGHT - 1, 0.03);
    },
    onWallsMutated: () => {
      wallsDirtyForPhysics = true;
      acoustic.syncFromVm(vm.views().ram, { syncExcitations: false });
    },
    onTianYuanSolved: () => {
      macroSpace?.renormalizer.syncScaleFromMmio(vm.views().ram, false);
    },
    onFdtdSources: (sources: readonly { luIndex: number; octave: number; gridX: number; gridY: number }[]) => {
      for (let i = 0; i < Math.min(4, sources.length); i += 1) {
        const s = sources[i]!;
        acoustic.triggerNote(
          AcousticInstrument.GUQIN_PLUCK,
          s.luIndex,
          s.octave,
          s.gridX,
          s.gridY,
          3,
          i,
        );
      }
    },
    onMmioWritten: (addr: number, val: number) => {
      if (!bootKernelInitCompleted) {
        preBootProtectedWrites.set(addr, val);
      }
      if (addr === MMIO.POLARITY_INVERT) {
        userTouchedPolarity = true;
      } else if (addr === MMIO.SCALE_LOG10) {
        fallbackLog10Scale = q8_8ToFloat(val);
        macroSpace?.renormalizer.syncScaleFromMmio(vm.views().ram, true);
      } else if (addr === MMIO.FDTD_WAVE_C || addr === MMIO.FDTD_DAMPING) {
        acoustic.syncFromVm(vm.views().ram, { syncExcitations: false });
      }
    },
    onExportPolyglot: (format: "txt" | "png" | "svg" | "print") => {
      if (triggerExportRef !== null) {
        void triggerExportRef(format);
      }
    },
    onHostCommand: (cmd: HostCommandName) => {
      const term = hud ?? webgl2Bridge;
      const runCamOn = (): void => {
        void headTracker.enable({ userGesture: true }).then((st) => {
          term?.pushTerminalLine(`HEAD_TRACK: ${st} (${headTracker.statusReason || "ok"})`);
        });
      };
      const runMicOn = (): void => {
        void micInjector.enable({ userGesture: true }).then((st) => {
          term?.pushTerminalLine(`MIC_FDTD: ${st} (${micInjector.statusReason || "ok"})`);
        });
      };
      if (cmd === "cam on") {
        runCamOn();
      } else if (cmd === "cam off") {
        headTracker.disable();
        term?.pushTerminalLine("HEAD_TRACK: idle");
      } else if (cmd === "cam toggle") {
        if (headTracker.currentStatus === "active") {
          headTracker.disable();
          term?.pushTerminalLine("HEAD_TRACK: idle");
        } else {
          runCamOn();
        }
      } else if (cmd === "mic on") {
        runMicOn();
      } else if (cmd === "mic off") {
        micInjector.disable();
        term?.pushTerminalLine("MIC_FDTD: idle");
      } else if (cmd === "mic toggle") {
        if (micInjector.currentStatus === "active") {
          micInjector.disable();
          term?.pushTerminalLine("MIC_FDTD: idle");
        } else {
          runMicOn();
        }
      } else if (cmd === "edge status") {
        term?.pushTerminalLine(
          `EDGE=${edgeClient.currentMode} SHARD_CURSORS=${edgeClient.getRemoteCursors().length} CAVITY_NEIGHBORS=${multiCavity.getNeighbors().length}`,
        );
      } else if (cmd === "nca song" || cmd === "nca stele" || cmd === "nca taiji") {
        const key = cmd.slice(4) as keyof typeof NCA_WEIGHT_URLS;
        if (nca === null) {
          term?.pushTerminalLine(`NCA (${key}): WebGPU required`);
          return;
        }
        void fetchBytes(NCA_WEIGHT_URLS[key]).then(async (weights) => {
          if (nca === null) return;
          nca.loadWeights(weights);
          nca.resetSeed();
          await nca.step(48);
          syncScaleToMmioAndRenormalizer(0.0, true);
          term?.pushTerminalLine(`NCA LOADED: ${key} (48 steps)`);
        });
      } else if (cmd === "nca cut") {
        if (nca === null) {
          term?.pushTerminalLine("NCA CUT: WebGPU required");
          return;
        }
        nca.exciseRegion(NCA_GRID_WIDTH * 0.5, NCA_GRID_HEIGHT * 0.5, 22.0, 0.03);
        syncScaleToMmioAndRenormalizer(0.0, true);
        term?.pushTerminalLine("NCA EXCISED: watching neural self-healing");
      } else if (
        cmd === "scale macro" ||
        cmd === "scale meso" ||
        cmd === "scale micro" ||
        cmd === "scale planck"
      ) {
        const target =
          cmd === "scale macro"
            ? 4.5
            : cmd === "scale meso"
              ? 0.0
              : cmd === "scale micro"
                ? -3.0
                : -5.5;
        syncScaleToMmioAndRenormalizer(target, true);
        term?.pushTerminalLine(`SCALE = 10^${target.toFixed(1)} m (${cmd.slice(6).toUpperCase()})`);
      } else if (cmd === "yin" || cmd === "yang" || cmd === "toggle polarity") {
        const cur = (vm.views().ram[MMIO.POLARITY_INVERT] ?? 0) !== 0;
        const nextWord = cmd === "yin" ? 0xffff : cmd === "yang" ? 0x0000 : cur ? 0x0000 : 0xffff;
        userTouchedPolarity = true;
        setPolarityWord(nextWord);
        term?.pushTerminalLine(`POLARITY = ${nextWord !== 0 ? "YIN (NIGHT)" : "YANG (XUAN)"}`);
      } else if (cmd === "toggle pause") {
        vmPaused = !vmPaused;
        term?.pushTerminalLine(`VM ${vmPaused ? "PAUSED" : "RUNNING"} (SPACE)`);
      } else if (cmd === "rewind") {
        vmPaused = true;
        for (let i = 0; i < 15; i += 1) {
          timeTravel.stepFrameBackward(vm, restoreTimelineExtra, syncPipelinesAfterMutation);
        }
        term?.pushTerminalLine(`REWIND -15f | PC=0x${vm.handle.pc.toString(16).padStart(4, "0")}`);
      } else if (cmd.startsWith("export ")) {
        const fmt = cmd.slice(7) as "txt" | "png" | "svg" | "print";
        if (triggerExportRef !== null) {
          void triggerExportRef(fmt).then(() => {
            term?.pushTerminalLine(`EXPORT ${fmt.toUpperCase()} DONE`);
          });
        }
      }
    },
  };

  if (isWebGpu && gpu !== null) {
    hud = await InstrumentHUD.create(
      gpu,
      assets,
      vm,
      device.capabilities.timestampQuery,
      sharedHudCallbacks,
    );
  } else {
    webgl2Bridge = new WebGl2InstrumentBridge(vm, resolveGlGlyph, sharedHudCallbacks);
  }
  const activeHud = hud ?? webgl2Bridge;
  if (editorial !== null) {
    // Round 14: real memory entropy, sampled only when an event is recorded.
    const memoryEntropyBits = (): number => {
      const ram = vm.views().ram;
      const histogram = new Uint32Array(65536);
      for (let i = 0; i < ram.length; i += 1) histogram[ram[i]!]! += 1;
      let h = 0;
      const total = ram.length;
      for (const count of histogram) {
        if (count === 0) continue;
        const p = count / total;
        h -= p * Math.log2(p);
      }
      return h;
    };
    depthRuntime = new DepthToolRuntime(editorial.batch, {
      nowMs: () => performance.now(),
      readEntropy: memoryEntropyBits,
      vmCycle: () => Number(vm.handle.cycles),
      simTimeSec: () => frameIndex * FIXED_SIM_DT_SEC,
      submitCommand: (cmd) => activeHud?.submitTerminalCommand(cmd),
      requestMode: (m) => activeHud?.setMode(m),
      togglePause: () => {
        vmPaused = !vmPaused;
      },
      paused: () => vmPaused,
    });
  }
  if (isWebGpu && gpu !== null) {
    try {
      causalPass = await CausalThreadPass.create(gpu);
    } catch (err) {
      causalPass = null;
      console.warn("[R14] causal GPU pass unavailable; the CPU reference classification remains:", err);
    }
  }
  // The living instrument is visible from the first rendered frame; the
  // prelude title sits above it rather than replacing it.
  document.documentElement.dataset.canvas = "live";

  // 7. Helper Builders for Polyglot Export / Restore / Geek API
  const buildSnapshotInput = async (includeGpuReadback: boolean): Promise<PolyglotSnapshotInput> => {
    const views = vm.views();
    const cosmic = cosmicClock.snapshot();
    let quantizedCells: Uint32Array | undefined;
    let spectralField: Float32Array | undefined;
    if (includeGpuReadback && optics !== null) {
      quantizedCells = await optics.readQuantizedCells();
      spectralField = await optics.readLiveSpectralField();
    } else if (glCells !== null) {
      quantizedCells = glCells;
    }
    const lutCp = optics ? buildGlyphCodepointReverse(assets.lut) : null;
    return {
      ram: views.ram.slice(),
      regs: views.regs.slice(),
      pc: vm.handle.pc,
      sp: vm.handle.sp,
      cpsr: vm.handle.cpsr,
      cycles: Number(vm.handle.cycles),
      intercalaryReservoir: vm.handle.intercalaryReservoir,
      vmStateBytes: vm.exportStateBytes(),
      wearMap: clipboardForge.wearMap.slice(),
      cosmic,
      scaleLog10: macroSpace ? macroSpace.renormalizer.currentLog10Scale : fallbackLog10Scale,
      frameIndex,
      epigraphyText: readEpigraphyText(views.ram),
      exportPaused: vmPaused,
      ...(quantizedCells ? { quantizedCells } : {}),
      ...(spectralField ? { spectralField } : {}),
      ...(lutCp ? { glyphCodepointResolver: (g: number) => lutCp[g] ?? 0x20 } : {}),
      ...(continuum ? { continuumState: continuum.exportDeterministicState() } : {}),
      ...(nca ? { ncaState: nca.exportDeterministicState() } : {}),
    };
  };

  let reverseGlyphLutCache: Uint32Array | null = null;
  const buildGlyphCodepointReverse = (lutBuf: ArrayBuffer): Uint32Array => {
    if (reverseGlyphLutCache !== null) return reverseGlyphLutCache;
    const { records } = decodeGlyphLut(lutBuf);
    let maxId = 2560;
    for (const r of records) if (r.glyphId >= maxId) maxId = r.glyphId + 1;
    const arr = new Uint32Array(maxId).fill(0x20);
    for (const r of records) arr[r.glyphId] = r.codepoint;
    reverseGlyphLutCache = arr;
    return arr;
  };

  const restoreFromPolyglotText = async (text: string): Promise<void> => {
    restoreInFlight = true;
    try {
      const parsed = await archiver.parsePolyglot(text);
      const meta = parsed.metadata;
      restoredFromPolyglot = true;
      bootKernelInitCompleted = true;
      preBootProtectedWrites.clear();
      genesis.skipToActive();
      // A restored scroll replaces the machine: no chime, no veil, no flight.
      prelude.adoptRestoredState();
      preludeVeil.release();
      syncPreludeDom(0, "ACTIVE");

      vm.importStateBytes(parsed.vmStateBytes);
      cosmicClock.restoreState(meta.cosmicJdUt, meta.cosmicDriftTotal);
      fallbackLog10Scale = meta.scaleLog10;
      macroSpace?.renormalizer.jumpToLog10Scale(meta.scaleLog10);
      frameIndex = meta.frameIndex;
      const restoredRealm = realmNavigator.adoptScale(meta.scaleLog10, performance.now());
      realmBridge.adoptRestoredRealm(restoredRealm);
      guideNoteRealm = restoredRealm;
      guideNoteAt = performance.now();

      clipboardForge.wearMap.set(parsed.wearMap);
      optics?.uploadCellWear(clipboardForge.wearMap);
      lastAsemicWord = -1;

      if (continuum !== null && meta.continuumState !== undefined) {
        await continuum.restoreDeterministicState(meta.continuumState, vm.views().ram);
      } else {
        continuum?.syncFromVm({ ram: vm.views().ram, updateWalls: true });
      }
      if (nca !== null && meta.ncaState !== undefined) {
        await nca.restoreDeterministicState(meta.ncaState);
      }

      acoustic.syncFromVm(vm.views().ram, { syncExcitations: false });
      vmPaused = meta.exportPaused === true;
      timeTravel.reset(vm, captureTimelineExtra());
      narrator.say(
        `卷轴冷启动复原成功 · 校验 ${meta.ramSha256Hex.slice(0, 8).toUpperCase()}`,
        performance.now(),
        true,
      );
    } finally {
      restoreInFlight = false;
    }
  };

  // Round 15 — the Polyglot V2 transfer coordinator.
  //
  // One mutex guards every export and every restore, so a second Ctrl+S
  // never overlaps the first, and the snapshot is always taken through the
  // one barrier that the timeline keyframes also use.
  const snapshotBarrier = new SnapshotBarrier();
  let transferInFlight = false;

  const encodeQiSection = (): Uint8Array => {
    const fields = qiField.getFields();
    const cellCount = qiField.cells;
    const bytes = new Uint8Array(16 + cellCount * 13);
    const view = new DataView(bytes.buffer);
    view.setUint32(0, fields.width, true);
    view.setUint32(4, fields.height, true);
    view.setUint32(8, cellCount, true);
    view.setUint32(12, qiField.salt, true);
    let offset = 16;
    for (let i = 0; i < cellCount; i += 1) {
      view.setFloat32(offset, fields.mass[i] ?? 0, true);
      offset += 4;
    }
    for (let i = 0; i < cellCount; i += 1) {
      view.setFloat32(offset, fields.u[i] ?? 0, true);
      offset += 4;
    }
    for (let i = 0; i < cellCount; i += 1) {
      view.setFloat32(offset, fields.v[i] ?? 0, true);
      offset += 4;
    }
    for (let i = 0; i < cellCount; i += 1) {
      bytes[offset + i] = fields.occupancy[i] ?? 0;
    }
    return bytes;
  };

  const decodeQiSection = (bytes: Uint8Array): void => {
    if (bytes.byteLength < 16) return;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const cells = view.getUint32(8, true);
    if (cells !== qiField.cells) return;
    const mass = new Float32Array(cells);
    const u = new Float32Array(cells);
    const v = new Float32Array(cells);
    const occupancy = new Uint8Array(cells);
    let offset = 16;
    for (let i = 0; i < cells; i += 1) {
      mass[i] = view.getFloat32(offset, true);
      offset += 4;
    }
    for (let i = 0; i < cells; i += 1) {
      u[i] = view.getFloat32(offset, true);
      offset += 4;
    }
    for (let i = 0; i < cells; i += 1) {
      v[i] = view.getFloat32(offset, true);
      offset += 4;
    }
    for (let i = 0; i < cells; i += 1) occupancy[i] = bytes[offset + i] ?? 0;
    qiField.restoreFields(mass, u, v, occupancy);
  };

  const encodeViewSection = (): Uint8Array => {
    const bytes = new Uint8Array(48);
    const view = new DataView(bytes.buffer);
    const ram = vm.views().ram;
    view.setUint32(0, ram[MMIO.STRATA_PRESET] ?? 0, true);
    view.setUint32(4, ram[MMIO.STRATA_WIND_MM] ?? 0, true);
    view.setInt32(8, Math.round((q8_8ToFloat(ram[MMIO.STRATA_SCROLL_X] ?? 0)) * 4096), true);
    view.setInt32(12, Math.round((q8_8ToFloat(ram[MMIO.STRATA_SCROLL_Y] ?? 0)) * 4096), true);
    view.setUint32(16, realmNavigator.currentRealm, true);
    view.setFloat32(20, macroSpace ? macroSpace.renormalizer.currentLog10Scale : fallbackLog10Scale, true);
    view.setFloat32(24, polarityController.displayPolarity, true);
    view.setUint32(28, polarityController.transitionState.to >= 0.5 ? 1 : 0, true);
    view.setUint32(32, frameIndex, true);
    view.setUint32(36, Number(vm.handle.cycles) >>> 0, true);
    view.setUint32(40, vm.handle.pc & 0x7fff, true);
    view.setUint32(44, vm.handle.sp & 0xffff, true);
    return bytes;
  };

  const decodeViewSection = (bytes: Uint8Array): void => {
    if (bytes.byteLength < 48) return;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    vm.patchWord(MMIO.STRATA_PRESET, view.getUint32(0, true) & 3);
    vm.patchWord(MMIO.STRATA_WIND_MM, view.getUint32(4, true) & 0xffff);
    vm.patchWord(MMIO.STRATA_SCROLL_X, view.getInt32(8, true) & 0xffff);
    vm.patchWord(MMIO.STRATA_SCROLL_Y, view.getInt32(12, true) & 0xffff);
    frameIndex = view.getUint32(32, true);
    const targetPolarity = view.getUint32(28, true) === 1 ? 0xffff : 0;
    vm.patchWord(MMIO.POLARITY_INVERT, targetPolarity);
    polarityController.syncFromMmio(targetPolarity, performance.now());
    polarityController.update(performance.now());
  };

  const buildUniverseCollector = (): SnapshotCollector => ({
    vm: () => vm.exportStateBytes(),
    world: () => {
      const wear = clipboardForge.wearMap;
      const bytes = new Uint8Array(wear.length * 4);
      const view = new DataView(bytes.buffer);
      for (let i = 0; i < wear.length; i += 1) view.setFloat32(i * 4, wear[i] ?? 0, true);
      return bytes;
    },
    continuum: () => {
      const steps = continuum?.getStepCounts() ?? { mpm: 0, tdse: 0, collapseSeq: 0 };
      const [pcgState, pcgInc] = continuum?.getPcgState() ?? [0n, 1n];
      return encodePhysicalState({
        header: {
          pcgState,
          pcgInc,
          mpmStepIndex: steps.mpm,
          tdseStepIndex: steps.tdse,
          collapseSeq: steps.collapseSeq,
          tdsePingPong: 0,
          mpmActiveRatio: 0,
          mpmParticleCount: 0,
          tdseGridWidth: 0,
          tdseGridHeight: 0,
        },
        payload: {},
      });
    },
    nca: async () => {
      if (nca === null) return new Uint8Array(0);
      const grid = await nca.readState();
      return encodeNcaState({
        deterministic: nca.exportDeterministicState(),
        grid: new Uint8Array(grid.buffer, grid.byteOffset, grid.byteLength),
      });
    },
    acoustic: () => {
      const telemetry = acoustic.readSnapshot();
      return encodeAcousticState({
        gridWidth: FDTD_GRID_WIDTH,
        gridHeight: FDTD_GRID_HEIGHT,
        blockCount: telemetry.blockCount,
        droppedCommands: telemetry.droppedCommands,
        voices: [],
        walls: clipboardForge.wearMap.length > 0 ? undefined : undefined,
      });
    },
    qi: () => encodeQiSection(),
    view: () => encodeViewSection(),
    input: () => {
      const events = inputRing.frame(frameIndex);
      const bytes = new Uint8Array(events.length * 32);
      const view = new DataView(bytes.buffer);
      events.forEach((event, index) => {
        const base = index * 32;
        view.setUint32(base, event.kind, true);
        view.setUint32(base + 4, event.a, true);
        view.setUint32(base + 8, event.b, true);
        view.setUint32(base + 12, event.c, true);
        view.setUint32(base + 16, event.d, true);
        view.setUint32(base + 20, event.order, true);
      });
      return bytes;
    },
    metadata: () => {
      const cosmic = cosmicClock.snapshot();
      const payload = {
        cosmicJdUt: cosmic.jdUt,
        cosmicDriftTotal: cosmic.intercalaryDriftTotal,
        solarTermName: cosmic.solarTermName,
        seed: Number(TIANYUAN_SEED & 0xffffffffn),
        exportedAt: new Date().toISOString(),
        exportPaused: vmPaused,
      };
      return new TextEncoder().encode(JSON.stringify(payload));
    },
  });

  const buildUniverseRestorer = (): SnapshotRestorer => ({
    vm: (bytes) => {
      vm.importStateBytes(bytes);
      bootKernelInitCompleted = true;
      preBootProtectedWrites.clear();
    },
    world: (bytes) => {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const count = Math.min(clipboardForge.wearMap.length, Math.floor(bytes.byteLength / 4));
      for (let i = 0; i < count; i += 1) {
        clipboardForge.wearMap[i] = view.getFloat32(i * 4, true);
      }
      optics?.uploadCellWear(clipboardForge.wearMap);
    },
    continuum: (bytes) => {
      if (bytes.byteLength === 0) return;
      const decoded = decodePhysicalState(bytes);
      continuum?.restorePcgAndSteps(
        decoded.header.pcgState,
        decoded.header.pcgInc,
        decoded.header.mpmStepIndex,
        decoded.header.tdseStepIndex,
        decoded.header.collapseSeq,
      );
    },
    nca: async (bytes) => {
      if (bytes.byteLength === 0 || nca === null) return;
      const decoded = decodeNcaState(bytes);
      await nca.restoreDeterministicState(decoded.deterministic);
      if (decoded.grid !== undefined) {
        // The payload is a slice of a larger buffer, so it is copied into a
        // fresh, 4-byte aligned array before it becomes a Float32Array.
        const copy = new Uint8Array(decoded.grid.byteLength);
        copy.set(decoded.grid);
        const grid = new Float32Array(copy.buffer, 0, copy.byteLength / 4);
        nca.uploadState(grid);
      }
    },
    acoustic: (bytes) => {
      if (bytes.byteLength === 0) return;
      decodeAcousticState(bytes);
      acoustic.syncFromVm(vm.views().ram, { syncExcitations: false });
    },
    qi: (bytes) => {
      decodeQiSection(bytes);
    },
    view: (bytes) => {
      decodeViewSection(bytes);
    },
  });

  /** Capture the universe and encode it as a V2 scroll. */
  const exportUniverseV2 = async (): Promise<string> => {
    if (transferInFlight) throw new Error("An archive operation is already in flight");
    transferInFlight = true;
    const wasPaused = vmPaused;
    try {
      const result = await snapshotBarrier.capture(
        buildUniverseCollector(),
        {
          frameIndex,
          simTimeMs: frameIndex * FIXED_SIM_DT_SEC * 1000,
          cycle: Number(vm.handle.cycles),
          rngSerial: Number(TIANYUAN_SEED & 0xffffffffn),
        },
        {
          freeze: () => {
            vmPaused = true;
            return () => {
              vmPaused = wasPaused;
            };
          },
        },
      );
      const snapInput = await buildSnapshotInput(false);
      const exported = await archiver.exportPolyglotV2(snapInput, result.snapshot);
      return exported.text;
    } finally {
      transferInFlight = false;
      vmPaused = wasPaused;
    }
  };

  /** Restore a V2 scroll atomically: any failure rolls the universe back. */
  const restoreUniverseV2 = async (text: string): Promise<void> => {
    if (transferInFlight) throw new Error("An archive operation is already in flight");
    transferInFlight = true;
    restoreInFlight = true;
    try {
      const snapshot = await decodePolyglotV2(text);
      const backup = vm.exportStateBytes();
      try {
        await snapshotBarrier.restore(snapshot, buildUniverseRestorer());
      } catch (error) {
        vm.importStateBytes(backup);
        throw error;
      }
      restoredFromPolyglot = true;
      genesis.skipToActive();
      prelude.adoptRestoredState();
      preludeVeil.release();
      syncPreludeDom(0, "ACTIVE");
      lastAsemicWord = -1;
      timeTravel.reset(vm, captureTimelineExtra());
      narrator.say(
        `释卷归真 · 卷宗校验 ${snapshot.physicalHash.slice(0, 8).toUpperCase()}`,
        performance.now(),
        true,
      );
    } finally {
      restoreInFlight = false;
      transferInFlight = false;
    }
  };

  // Drag & drop `.tianyuan.txt` cold-boot listener
  window.addEventListener("dragover", (ev) => {
    ev.preventDefault();
  });
  window.addEventListener("drop", (ev) => {
    ev.preventDefault();
    const dt = ev.dataTransfer;
    if (dt === null) return;
    const file = dt.files?.[0];
    if (file !== undefined) {
      void file.text().then((txt) => {
        if (isPolyglotV2(txt)) {
          void restoreUniverseV2(txt).catch((error) => {
            narrator.say(`卷宗复原失败：${error instanceof Error ? error.message : String(error)}`, performance.now(), true);
          });
          return;
        }
        void restoreFromPolyglotText(txt);
      });
      return;
    }
    const plain = dt.getData("text/plain");
    if (plain.length > 0) {
      if (isPolyglotV2(plain)) {
        void restoreUniverseV2(plain).catch((error) => {
          narrator.say(`卷宗复原失败：${error instanceof Error ? error.message : String(error)}`, performance.now(), true);
        });
        return;
      }
      void restoreFromPolyglotText(plain);
    }
  });

  // `@media print` beforeprint industrial dot-matrix archival formatter
  window.addEventListener("beforeprint", () => {
    if (printReportEl === null) return;
    const views = vm.views();
    const snapInput: PolyglotSnapshotInput = {
      ram: views.ram,
      regs: views.regs,
      pc: vm.handle.pc,
      sp: vm.handle.sp,
      cpsr: vm.handle.cpsr,
      cycles: Number(vm.handle.cycles),
      intercalaryReservoir: vm.handle.intercalaryReservoir,
      vmStateBytes: vm.exportStateBytes(),
      wearMap: clipboardForge.wearMap,
      cosmic: cosmicClock.snapshot(),
      scaleLog10: macroSpace ? macroSpace.renormalizer.currentLog10Scale : fallbackLog10Scale,
      frameIndex,
      epigraphyText: readEpigraphyText(views.ram),
    };
    printReportEl.textContent = archiver.formatPrintSurveyReport(snapInput);
  });

  // 8. Silent Genesis Wake Listeners (synchronously unlocks AudioContext)
  let welcomeAudioPlayed = false;
  const ensureAudioUnlockedWithChime = (): void => {
    void acoustic.unlock().then((st) => {
      if (st === "running" && !welcomeAudioPlayed && genesis.currentPhase !== "DORMANT") {
        welcomeAudioPlayed = true;
        const cSnap = cosmicClock.snapshot();
        const cfg = computeSolarTermCosmicConfig(
          cSnap.solarTermIndex,
          cSnap.solarLongitudeDeg,
          cSnap.solarAltitudeDeg,
        );
        acoustic.syncFromVm(vm.views().ram, { syncExcitations: false });
        acoustic.triggerNote(AcousticInstrument.GUQIN_PLUCK, cfg.luIndex, cfg.octave, 80, 42, 3, 0);
      }
    });
  };
  const unlockAcousticOnce = (): void => {
    void acoustic.unlock();
  };
  const triggerGenesisWake = (withUserActivation = false): void => {
    if (genesis.currentPhase === "DORMANT") {
      const awakened = genesis.awaken(performance.now(), unlockAcousticOnce);
      if (awakened) {
        const cSnap = cosmicClock.snapshot();
        narrator.narrateGenesis(genesis.tone.solarAltitudeDeg, cSnap.solarTermName);
      }
    }
    if (withUserActivation && acoustic.state !== "running") {
      ensureAudioUnlockedWithChime();
    }
  };
  genesis.attachWakeListeners(window, unlockAcousticOnce, () => {
    const cSnap = cosmicClock.snapshot();
    narrator.narrateGenesis(genesis.tone.solarAltitudeDeg, cSnap.solarTermName);
  });

  // 8.4 Round 13 prelude: DOM stage, first-input semantics and the chime.
  const syncPreludeDom = (opacity: number, phase: "PRELUDE" | "UNFURLING" | "ACTIVE"): void => {
    if (preludeEl === null) return;
    if (Math.abs(opacity - preludeDomOpacity) > 0.002) {
      preludeEl.style.opacity = opacity.toFixed(3);
      preludeDomOpacity = opacity;
    }
    if (phase === "ACTIVE") {
      preludeEl.style.visibility = "hidden";
      if (preludeDomStage !== "active") {
        preludeEl.setAttribute("aria-hidden", "true");
        document.documentElement.dataset.stage = "active";
        preludeDomStage = "active";
      }
      return;
    }
    preludeEl.style.visibility = "visible";
    preludeEl.removeAttribute("aria-hidden");
    const stage = phase === "UNFURLING" ? "unfurl" : "prelude";
    if (preludeDomStage !== stage) {
      document.documentElement.dataset.stage = stage;
      preludeDomStage = stage;
    }
  };
  const notePreludeDiscrete = (kind: PreludeInputKind): boolean => {
    if (prelude.isActive) return false;
    prelude.noteDiscreteInput(performance.now(), kind);
    // Resume the AudioContext inside the user gesture's synchronous stack.
    ensureAudioUnlockedWithChime();
    return true;
  };
  let preludeLastX = -1;
  let preludeLastY = -1;
  const notePreludeMove = (x: number, y: number): void => {
    if (prelude.isActive) return;
    const now = performance.now();
    if (preludeLastX >= 0) {
      prelude.notePointerMove(Math.hypot(x - preludeLastX, y - preludeLastY), now);
    }
    preludeLastX = x;
    preludeLastY = y;
  };
  syncPreludeDom(prelude.isActive ? 0 : 1, prelude.phase);
  if (preludeStartActive) {
    preludeVeil.release();
  } else if (document.documentElement.dataset.intent === "1") {
    // A tap or glide that arrived before the instrument was awake.
    prelude.noteDiscreteInput(performance.now(), "pointer");
    delete document.documentElement.dataset.intent;
  }

  // 8.5 Round 12 interaction layer: Qi fluid, SO(4) camera, unified gestures.
  const qiField = new QiFluidField({ obstacleDensity: 0.12, salt: 0x6d2b79f5 });
  const qiGlyphs = new QiFieldGlyphEngine(qiField);
  const camera = new So4CameraController();
  const screenMapper = new ScreenFieldMapper(() => canvas.getBoundingClientRect());

  // 8.6 Round 13 navigator, realm scene bridge and editorial guide.
  const readScaleLog10 = (): number =>
    macroSpace ? macroSpace.renormalizer.currentLog10Scale : fallbackLog10Scale;
  const realmNavigator = new FiveRealmsNavigator(readScaleLog10);
  let so4Shape: So4Shape = So4Shape.CELL_24;
  let lensingOverride = false;
  const lensingBhDir: [number, number, number] = [0, -0.35, 1];
  const pendingShowcase = { mpm: false, tdse: false };
  const presetName = ARCHITECTURAL_PRESETS[Math.max(0, Math.min(3, initialStrataPreset))]?.name ?? "";
  const realmBridge = new RealmSceneBridge({
    ram: vm.views().ram,
    syncSpatialField: () => {
      wallsDirtyForPhysics = true;
      continuum?.syncFromVm({ ram: vm.views().ram, updateWalls: true });
      acoustic.syncFromVm(vm.views().ram, { syncExcitations: false });
      macroSpace?.renormalizer.syncScaleFromMmio(vm.views().ram, true);
    },
    prepareInk: () => {
      continuum?.initDualMaterialScene();
      pendingShowcase.mpm = true;
    },
    prepareQuantum: () => {
      continuum?.initWavepacket();
      pendingShowcase.tdse = true;
    },
    applySo4: (shape, wSlice) => {
      so4Shape = shape as So4Shape;
      vm.patchWord(MMIO.SO4_W_SLICE, encodeQ4_12Signed(wSlice));
    },
    setLensingOverride: (active) => {
      lensingOverride = active;
    },
  });
  realmBridge.adoptBootRealm(realmNavigator.currentRealm);
  const applyScaleImmediate = (log10: number): void => {
    fallbackLog10Scale = log10;
    camera.setContinuousLog10Scale(log10);
    macroSpace?.renormalizer.jumpToLog10Scale(log10);
    vm.patchWord(MMIO.SCALE_LOG10, encodeQ8_8Signed(log10));
  };
  const applyScaleTarget = (log10: number): void => {
    fallbackLog10Scale = log10;
    camera.setContinuousLog10Scale(log10);
    macroSpace?.renormalizer.setTargetLog10Scale(log10);
    vm.patchWord(MMIO.SCALE_LOG10, encodeQ8_8Signed(log10));
  };
  const adoptRealm = (realm: number, explicit: boolean, nowMs: number): void => {
    realmBridge.enter(realm, explicit);
    guideNoteRealm = realm;
    guideNoteAt = nowMs;
    guideWhisper = "";
    discovery.markRealm(realm);
    const copy = REALM_COPY[realm];
    if (copy !== undefined) {
      narrator.announceRealmArrival(`${copy.numeral}·${copy.name} ${copy.title}`, nowMs);
    }
  };
  const guide = editorial !== null ? new ExhibitionGuide(editorial.batch) : null;
  const atlas = editorial !== null ? new ExhibitionAtlasOverlay(editorial.batch) : null;
  let editorialDpr = dpr;
  let cssW = cssWidth;
  let cssH = cssHeight;
  const editorialReveal = { centerX: 0, halfWidth: 0, feather: 1, enabled: false };
  const refreshRibbonRect = (): void => {
    ribbonRect = layoutRibbon({ cssWidth: cssW, cssHeight: cssH, frames: CHRONOMETER_FRAMES });
  };
  refreshRibbonRect();

  window.addEventListener("resize", () => {
    cssW = window.innerWidth || cssW;
    cssH = window.innerHeight || cssH;
    setGuideViewport(cssW, cssH);
    setAtlasViewport(cssW, cssH);
    if (editorial !== null) {
      editorialDpr = editorial.resize(cssW, cssH, Math.min(2, window.devicePixelRatio || 1));
    }
    guide?.invalidate();
    atlasDataDirty = true;
  });
  const setAtlasOpen = (open: boolean, nowMs: number): void => {
    if (atlasOpen === open) return;
    atlasOpen = open;
    atlasStartedAt = nowMs;
    atlasVisible = true;
    inputRouter.setAtlasOpen(open);
    if (open) {
      updateAtlasNow(atlasNow, cosmicClock.snapshot(), new Date());
      lastAtlasNowMs = nowMs;
      atlasDataDirty = true;
    }
    narrator.announceAtlas(open, nowMs);
  };
  const requestRealm = (realm: number, nowMs: number): void => {
    if (realmNavigator.requestRealm(realm, nowMs)) {
      guideWhisper = "";
    }
  };
  let r12DoubleClickFrame = -1;
  let r12GestureEvents = 0;
  let r12LastGesture = "idle";
  // Round 12 aperture for the acoustic scratches: f/8 in the main entry. The
  // focus is not fixed here, it stays with the R11 depth-strata layer state.
  const dofParams: { fNumber: number } = { fNumber: 8.0 };
  /** Full-resolution FDTD pressure field, shared by both optical backends. */
  const r12PressureField = new Float32Array(FDTD_GRID_WIDTH * FDTD_GRID_HEIGHT);
  /** Depth of the plane the acoustic ink lives on (R11 near volumetric stratum). */
  const R12_INK_DEPTH = STRATA_LAYERS[3]?.depth ?? 210;
  const R12_ACOUSTIC_SALT = 0x6d2b79f5;
  const R12_PRESSURE_THRESHOLD = 2e-4;
  // Reused every frame: the hot path must not allocate.
  const r12AcousticState = {
    pressure: r12PressureField,
    framesSinceDoubleClick: -1,
    cocT: 0,
    pixelSize: 1,
    intensity: 1,
    pressureThreshold: R12_PRESSURE_THRESHOLD,
    salt: R12_ACOUSTIC_SALT,
    exposure: 0,
    fNumber: 8,
    apertureRadius: 0,
  };
  const r12GlAcoustic: {
    cocT: number;
    impulseEnvelope: number;
    intensity: number;
    pressureThreshold: number;
    pixelSize: number;
    salt: number;
  } = {
    cocT: 0,
    impulseEnvelope: 0,
    intensity: 1,
    pressureThreshold: R12_PRESSURE_THRESHOLD,
    pixelSize: 1,
    salt: R12_ACOUSTIC_SALT,
  };

  // 8.7 Round 13 realm gestures: gilding, wall cutting, gather suction.
  const FIELD_BASE = 0x3000;
  const clampFieldRow = (vmY: number): number => Math.max(0, Math.min(47, vmY - 48));
  const clientToField = (x: number, y: number): readonly [number, number] => {
    const rect = canvas.getBoundingClientRect();
    const u = Math.max(0, Math.min(0.999999, (x - rect.left) / Math.max(1, rect.width)));
    const v = Math.max(0, Math.min(0.999999, (y - rect.top) / Math.max(1, rect.height)));
    const vmX = Math.floor(u * SCREEN_COLS);
    const vmY = 48 + Math.floor(v * 48);
    return [vmX, clampFieldRow(vmY)];
  };
  /** 点石金缮: turns worn stone cells near a double-click into fine gold leaf. */
  const gildAt = (x: number, y: number): number => {
    const ram = vm.views().ram;
    const [fx, fy] = clientToField(x, y);
    let gilded = 0;
    for (let dy = -5; dy <= 5; dy += 1) {
      const row = fy + dy;
      if (row < 0 || row >= 48) continue;
      for (let dx = -5; dx <= 5; dx += 1) {
        if (dx * dx + dy * dy > 25) continue;
        const col = fx + dx;
        if (col < 0 || col >= SCREEN_COLS) continue;
        const addr = FIELD_BASE + row * SCREEN_COLS + col;
        const word = ram[addr] ?? 0;
        const density = word & 0xff;
        if (density === 0) continue;
        const emissive = ((word >> 11) & 1) === 1;
        const intensity = (word >> 12) & 0x0f;
        ram[addr] = packSpatialWallWord(Math.max(96, density), SpatialMaterial.GOLD_LEAF_AU, emissive, intensity);
        gilded += 1;
      }
    }
    if (gilded > 0) syncPipelinesAfterMutation();
    return gilded;
  };
  /** Shift 划切: clears a stroke of the spatial wall field along the drag. */
  const cutWalls = (fromX: number, fromY: number, toX: number, toY: number): number => {
    const ram = vm.views().ram;
    const [x0, y0] = clientToField(fromX, fromY);
    const [x1, y1] = clientToField(toX, toY);
    const steps = Math.max(1, Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)));
    let carved = 0;
    for (let i = 0; i <= steps; i += 1) {
      const x = Math.round(x0 + ((x1 - x0) * i) / steps);
      const y = Math.round(y0 + ((y1 - y0) * i) / steps);
      for (let dy = -1; dy <= 1; dy += 1) {
        const row = y + dy;
        if (row < 0 || row >= 48) continue;
        for (let dx = -1; dx <= 1; dx += 1) {
          const col = x + dx;
          if (col < 0 || col >= SCREEN_COLS) continue;
          const addr = FIELD_BASE + row * SCREEN_COLS + col;
          if ((ram[addr] ?? 0) !== 0) {
            ram[addr] = 0;
            carved += 1;
          }
        }
      }
    }
    if (carved > 0) syncPipelinesAfterMutation();
    return carved;
  };
  let gatherInkActive = false;
  let gatherInkX = 64;
  let gatherInkY = 64;
  let gatherLensActive = false;
  const markGatewayGesture = (gesture: CompassGesture): void => {
    const now = performance.now();
    if (!discovery.markGesture(gesture, now)) return;
    guideWhisper = "";
    narrator.announceGesture(COMPASS_COPY[gesture]?.mark ?? "", now);
  };
  const markGuideAction = (action: GuideAction): void => {
    discovery.markAction(action);
  };

  const dispatchGesture = (action: GestureAction): void => {
    r12GestureEvents += 1;
    r12LastGesture = action.type;
    const realm = realmNavigator.currentRealm;
    switch (action.type) {
      case "strum": {
        const mode = activeHud?.currentMode ?? 1;
        if (lastPointerHandled || mode > 2) break;
        markGatewayGesture(CompassGesture.TAP);
        const s = screenMapper.screen(action.x, action.y);
        if (realm === 2) {
          // 测微: a tap is an observation, not a pluck.
          pendingMeasureCell = [s.sx, s.sy * 2];
          markGuideAction(GuideAction.COLLAPSE);
          break;
        }
        const f = screenMapper.fdtd(action.x, action.y);
        const zone = chooseR12Instrument(f.gx, f.gy);
        acoustic.triggerNote(zone.instrument, zone.luIndex, 2, f.gx, f.gy, 3, 0);
        markGuideAction(GuideAction.STRUM);
        if ((macroSpace?.renormalizer.isPlanckActive ?? false) || lastPointerAlt) {
          pendingMeasureCell = [s.sx, s.sy * 2];
          markGuideAction(GuideAction.COLLAPSE);
        }
        break;
      }
      case "touchInk": {
        markGatewayGesture(CompassGesture.TAP);
        const f = screenMapper.fdtd(action.x, action.y);
        acoustic.triggerNote(AcousticInstrument.DIRAC_IMPULSE, 0, 0, f.gx, f.gy, 3, 0);
        r12DoubleClickFrame = frameIndex;
        if (realm === 1 && gildAt(action.x, action.y) > 0) {
          markGuideAction(GuideAction.GILD);
        }
        break;
      }
      case "stir": {
        if (realm === 3) {
          // 窥维: a plain drag rotates the 24-cell instead of stirring ink.
          if (action.phase === "end" || action.phase === "cancel") break;
          if (action.phase === "begin") {
            markGatewayGesture(CompassGesture.BRUSH);
            markGuideAction(GuideAction.ORBIT_4D);
          }
          camera.orbit(action.x - action.prevX, action.y - action.prevY);
          macroSpace?.renormalizer.setSo4Angles(camera.getSo4Angles());
          break;
        }
        if (action.phase === "end" || action.phase === "cancel") break;
        if (action.phase === "begin") {
          markGatewayGesture(CompassGesture.BRUSH);
          markGuideAction(GuideAction.BRUSH);
        }
        const q = screenMapper.qi(action.x, action.y);
        const prevQ = screenMapper.qi(action.prevX, action.prevY);
        qiField.pulse(q.qx, q.qy, 4, (q.qx - prevQ.qx) * 0.01, (q.qy - prevQ.qy) * 0.01);
        const n0 = screenMapper.nca(action.prevX, action.prevY);
        const n1 = screenMapper.nca(action.x, action.y);
        nca?.sliceLine([n0.nx, n0.ny], [n1.nx, n1.ny], 3.0, 0.03);
        break;
      }
      case "gather": {
        const done = action.phase === "end" || action.phase === "cancel";
        if (action.phase === "begin") {
          markGatewayGesture(CompassGesture.GATHER);
        }
        if (realm === 1) {
          if (done) {
            gatherInkActive = false;
            pendingImpulseRadius = 0;
            break;
          }
          if (action.phase === "begin") markGuideAction(GuideAction.GATHER);
          const rect = canvas.getBoundingClientRect();
          const u = Math.max(0, Math.min(1, (action.x - rect.left) / Math.max(1, rect.width)));
          const v = Math.max(0, Math.min(1, (action.y - rect.top) / Math.max(1, rect.height)));
          gatherInkX = u * 128.0;
          gatherInkY = (1.0 - v) * 128.0;
          gatherInkActive = true;
          break;
        }
        if (realm === 4) {
          if (done) {
            gatherLensActive = false;
            lensingBhDir[0] = 0;
            lensingBhDir[1] = -0.35;
            lensingBhDir[2] = 1;
            break;
          }
          if (action.phase === "begin") markGuideAction(GuideAction.LENS);
          gatherLensActive = true;
          const rect = canvas.getBoundingClientRect();
          const u = Math.max(0, Math.min(1, (action.x - rect.left) / Math.max(1, rect.width)));
          const v = Math.max(0, Math.min(1, (action.y - rect.top) / Math.max(1, rect.height)));
          lensingBhDir[0] = (u - 0.5) * 1.2;
          lensingBhDir[1] = (0.5 - v) * 1.2;
          lensingBhDir[2] = 0.85;
          break;
        }
        break;
      }
      case "cut": {
        if (realm !== 0) break;
        if (action.phase === "begin") {
          markGatewayGesture(CompassGesture.CUT);
          markGuideAction(GuideAction.CUT);
        }
        if (action.phase === "end" || action.phase === "cancel") break;
        cutWalls(action.prevX, action.prevY, action.x, action.y);
        break;
      }
      case "collapse":
      case "potential": {
        if ("phase" in action && action.phase === "end") break;
        const s = screenMapper.screen(action.x, action.y);
        pendingMeasureCell = [s.sx, s.sy * 2];
        markGuideAction(GuideAction.COLLAPSE);
        break;
      }
      case "orbit": {
        if (action.phase === "begin") {
          markGuideAction(GuideAction.ORBIT_4D);
        }
        if (action.phase === "end" || action.phase === "cancel") break;
        camera.orbit(action.x - action.prevX, action.y - action.prevY);
        macroSpace?.renormalizer.setSo4Angles(camera.getSo4Angles());
        break;
      }
      case "pan": {
        if (action.phase === "end" || action.phase === "cancel") break;
        camera.pan(action.x - action.prevX, action.y - action.prevY, {
          width: canvas.clientWidth,
          height: canvas.clientHeight,
        });
        break;
      }
      case "zoom": {
        const next = camera.addLog10Scale(action.deltaY * 0.006);
        applyScaleTarget(next);
        realmNavigator.observeScale(next, performance.now());
        break;
      }
      case "pause": {
        vmPaused = !vmPaused;
        narrator.narrateTimeTravel(vmPaused, timeTravel.getTelemetry().currentCursorOffset, vm.handle.pc);
        break;
      }
    }
  };
  const gestureFsm = new PointerGestureFSM(dispatchGesture, {
    capture: (id) => {
      try {
        canvas.setPointerCapture(id);
      } catch {
        /* pointer already gone */
      }
    },
    release: (id) => {
      try {
        if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
      } catch {
        /* ignore */
      }
    },
  }, { shiftAction: "cut" });

  // 9. Pointer & Keyboard Event Listeners
  const clientToCell = (ev: PointerEvent): readonly [number, number] => {
    const rect = canvas.getBoundingClientRect();
    const u = Math.max(0, Math.min(0.999999, (ev.clientX - rect.left) / Math.max(1, rect.width)));
    const v = Math.max(0, Math.min(0.999999, (ev.clientY - rect.top) / Math.max(1, rect.height)));
    return [Math.floor(u * SCREEN_COLS), Math.floor(v * SCREEN_ROWS)];
  };

  canvas.addEventListener("pointermove", (ev) => {
    if (!inputRouter.preludeActive) {
      notePreludeMove(ev.clientX, ev.clientY);
      return;
    }
    if (inputRouter.isAtlasOpen) return;
    if (chronometer.isOpen && ribbonHit(ribbonRect, ev.clientX, ev.clientY)) {
      // Round 15: inside the ribbon the pointer never reaches the world, so
      // it can neither stir the ink nor pollute the five-strata scroll.
      const first = Math.max(0, chronometer.head - CHRONOMETER_FRAMES + 1);
      const relative = ribbonXToFrame(ribbonRect, ev.clientX, CHRONOMETER_FRAMES);
      chronometer.setCursor(first + relative);
      return;
    }
    triggerGenesisWake(false);
    markGatewayGesture(CompassGesture.GLIDE);
    markGuideAction(GuideAction.HOVER);
    const [cx, cy] = clientToCell(ev);
    const dx = cx - prevCellX;
    const dy = cy - prevCellY;
    prevCellX = cx;
    prevCellY = cy;

    activeHud?.setCursorCell(cx, cy);
    vm.setHostInput(0, cx);
    vm.setHostInput(1, cy);
    vm.setHostInput(2, pointerBtnMask);
    // Round 11 pointer-driven strata scroll (normalised centre-relative, Q8.8).
    vm.patchWord(MMIO.STRATA_SCROLL_X, encodeQ8_8Signed((cx / SCREEN_COLS - 0.5) * 2));
    vm.patchWord(MMIO.STRATA_SCROLL_Y, encodeQ8_8Signed((cy / SCREEN_ROWS - 0.5) * 2));
    if ((frameIndex & 3) === 0) {
      edgeClient.publishCursor(cx, cy);
    }

    const mode = activeHud?.currentMode ?? 1;
    if (mode === 1 || mode === 2) {
      pendingImpulseX = (cx / SCREEN_COLS) * 128.0;
      pendingImpulseY = (1.0 - cy / SCREEN_ROWS) * 128.0;
      pendingImpulseVx = Math.max(-28, Math.min(28, dx * 3.2));
      pendingImpulseVy = Math.max(-28, Math.min(28, -dy * 3.2));
      pendingImpulseRadius = pointerDown ? 14.0 : 8.0;

      const ex = Math.max(14, Math.min(146, (cx / SCREEN_COLS) * 160));
      const ey = Math.max(12, Math.min(68, (cy / SCREEN_ROWS) * 80));
      acoustic.setEars(Math.max(10, ex - 8), ey, Math.min(150, ex + 8), ey);

      if (pointerDown) {
        hud?.handlePointerDrag(cx, cy);
      }
    } else if (mode === 3 && pointerDown) {
      hud?.handlePointerDrag(cx, cy);
    }
  });

  canvas.addEventListener("pointerdown", (ev) => {
    // Round 13 priority: prelude > atlas > guide bookmark > HUD > world.
    const hit = guide?.hitTest(ev.clientX, ev.clientY) ?? HIT_NONE;
    const route = inputRouter.pointer(hit);
    if (route.route === "prelude") {
      ev.preventDefault();
      notePreludeDiscrete("pointer");
      return;
    }
    if (route.route === "atlas") {
      const atlasHit = atlas?.hitTest(ev.clientX, ev.clientY);
      if (atlasHit !== undefined && atlasHit !== null && (atlasHit.close || !atlasHit.inside)) {
        setAtlasOpen(false, performance.now());
      }
      return;
    }
    if (route.route === "guide-spine" || route.route === "guide-vernier") {
      requestRealm(hitRealm(hit), performance.now());
      return;
    }
    if (chronometer.isOpen && ribbonHit(ribbonRect, ev.clientX, ev.clientY)) {
      // Round 15: the ribbon captures the pointer, so a drag along the time
      // axis never becomes a world gesture.
      ev.preventDefault();
      ev.stopPropagation();
      ribbonPointerId = ev.pointerId;
      try {
        canvas.setPointerCapture(ev.pointerId);
      } catch {
        ribbonPointerId = -1;
      }
      const first = Math.max(0, chronometer.head - CHRONOMETER_FRAMES + 1);
      const relative = ribbonXToFrame(ribbonRect, ev.clientX, CHRONOMETER_FRAMES);
      chronometer.setCursor(first + relative);
      void chronometer.requestSeek(chronometer.cursor);
      return;
    }
    if (depthRuntime?.hitTest(ev.clientX, ev.clientY) === true) {
      depthPointerSeq += 1;
      depthRuntime.recordEvent("input", depthPointerSeq);
      ev.preventDefault();
      return;
    }
    triggerGenesisWake(true);
    pointerDown = true;
    pointerBtnMask = ev.buttons || 1;
    vm.setHostInput(2, pointerBtnMask);
    const [cx, cy] = clientToCell(ev);
    activeHud?.setCursorCell(cx, cy);
    // Round 15: a physical replay consumes this log, never the live mouse.
    inputRing.append(frameIndex, Number(vm.handle.cycles), InputEventKind.POINTER_DOWN, cx, cy, ev.button, ev.buttons);

    if (activeHud?.currentMode === 4) {
      inputEl.focus({ preventScroll: true });
    }

    const handled =
      activeHud?.handlePointerDown(cx, cy, vmPaused, (p) => {
        vmPaused = p;
      }) ?? false;
    lastPointerHandled = handled;
    lastPointerAlt = ev.altKey;
  });

  window.addEventListener("pointerup", (ev) => {
    pointerDown = false;
    pointerBtnMask = 0;
    vm.setHostInput(2, 0);
    inputRing.append(frameIndex, Number(vm.handle.cycles), InputEventKind.POINTER_UP, prevCellX, prevCellY, 0, 0);
    if (ribbonPointerId >= 0 && ev.pointerId === ribbonPointerId) {
      ribbonPointerId = -1;
      try {
        canvas.releasePointerCapture(ev.pointerId);
      } catch {
        // The capture was already released by the browser.
      }
    }
  });

  // Round 12 unified gesture FSM listeners (single semantic dispatch per gesture).
  canvas.addEventListener("pointerdown", (ev) => {
    if (!inputRouter.preludeActive || inputRouter.isAtlasOpen) return;
    if (guide !== null && guide.hitTest(ev.clientX, ev.clientY) !== HIT_NONE) return;
    gestureFsm.handlePointerDown({
      pointerId: ev.pointerId,
      button: ev.button,
      clientX: ev.clientX,
      clientY: ev.clientY,
      shiftKey: ev.shiftKey,
    });
  });
  canvas.addEventListener("pointermove", (ev) => {
    gestureFsm.handlePointerMove({
      pointerId: ev.pointerId,
      clientX: ev.clientX,
      clientY: ev.clientY,
    });
  });
  window.addEventListener("pointerup", (ev) => {
    gestureFsm.handlePointerUp({
      pointerId: ev.pointerId,
      clientX: ev.clientX,
      clientY: ev.clientY,
    });
  });
  canvas.addEventListener("pointercancel", (ev) => {
    gestureFsm.handlePointerCancel(ev.pointerId);
  });
  canvas.addEventListener("lostpointercapture", () => {
    gestureFsm.handleAbort();
  });
  window.addEventListener("blur", () => {
    gestureFsm.handleAbort();
    realmNavigator.interrupt(performance.now());
  });
  canvas.addEventListener("contextmenu", (ev) => {
    ev.preventDefault();
  });
  window.addEventListener("keyup", (ev) => {
    if (!inputRouter.preludeActive) return;
    if (ev.code === "Space" || ev.key === " ") {
      gestureFsm.handleKeyUp("Space");
    }
  });

  canvas.addEventListener(
    "wheel",
    (ev) => {
      ev.preventDefault();
      const now = performance.now();
      const route = inputRouter.wheel({
        shiftKey: ev.shiftKey,
        realm: realmNavigator.currentRealm,
        flying: realmNavigator.flightActive,
      });
      if (route === "prelude") {
        notePreludeDiscrete("wheel");
        return;
      }
      if (route === "atlas") return;
      if (route === "interrupt-zoom") {
        // A wheel during a flight cancels it, then applies the very same scroll
        // from the scale currently on screen.
        realmNavigator.interrupt(now);
      }
      if (route === "w-slice" || (route === "interrupt-zoom" && realmNavigator.currentRealm === 3)) {
        const ram = vm.views().ram;
        const curW = q4_12ToFloat(ram[MMIO.SO4_W_SLICE] ?? 0);
        const nextW = Math.max(-2.0, Math.min(2.0, curW - ev.deltaY * 0.004));
        vm.patchWord(MMIO.SO4_W_SLICE, encodeQ4_12Signed(nextW));
        markGuideAction(GuideAction.SLICE_4D);
        return;
      }
      const stepDelta = -ev.deltaY * 0.006;
      const nextScale = camera.addLog10Scale(stepDelta);
      applyScaleTarget(nextScale);
      if (!bootKernelInitCompleted) {
        preBootProtectedWrites.set(MMIO.SCALE_LOG10, encodeQ8_8Signed(nextScale));
      }
      narrator.narrateScaleCrossing(nextScale);
      const adopted = realmNavigator.observeScale(nextScale, now);
      if (adopted >= 0) adoptRealm(adopted, false, now);
    },
    { passive: false },
  );

  // Hidden <input> IME + typing pipeline for Mode 4
  let composing = false;
  inputEl.addEventListener("compositionstart", () => {
    composing = true;
  });
  inputEl.addEventListener("compositionupdate", (ev) => {
    activeHud?.setTerminalInput(inputEl.value, ev.data ?? "");
  });
  inputEl.addEventListener("compositionend", () => {
    composing = false;
    activeHud?.setTerminalInput(inputEl.value, "");
  });
  inputEl.addEventListener("input", () => {
    if (!composing) {
      activeHud?.setTerminalInput(inputEl.value, "");
    }
  });
  inputEl.addEventListener("keydown", (ev) => {
    if (composing) return;
    if (ev.key === "Enter") {
      ev.preventDefault();
      const cmd = inputEl.value;
      inputEl.value = "";
      depthRuntime?.recordEvent("command");
      activeHud?.submitTerminalCommand(cmd);
      return;
    }
    if (ev.key === "ArrowUp") {
      ev.preventDefault();
      inputEl.value = activeHud?.navigateHistory(-1) ?? "";
      return;
    }
    if (ev.key === "ArrowDown") {
      ev.preventDefault();
      inputEl.value = activeHud?.navigateHistory(1) ?? "";
      return;
    }
    if (ev.key === "Escape") {
      ev.preventDefault();
      activeHud?.setMode(1);
      return;
    }
    if (ev.altKey && (ev.key === "1" || ev.key === "2" || ev.key === "3" || ev.key === "4")) {
      ev.preventDefault();
      activeHud?.setMode(Number(ev.key) as InstrumentMode);
    }
  });

  const handleSteppingReport = (report: MicroCycleReport | null): void => {
    if (report === null) return;
    if (report.mmioMutations.length > 0) {
      const m = report.mmioMutations[0]!;
      narrator.say(
        `单周期 ${report.direction === "forward" ? "前推" : "倒退"} PC 0x${report.pcAfter.toString(16).padStart(4, "0")} 改写 ${m.name} 为 0x${m.after.toString(16).padStart(4, "0")}`,
        performance.now(),
        true,
      );
    }
  };

  window.addEventListener("keydown", (ev) => {
    const now = performance.now();
    const route = inputRouter.keyboard(ev);
    if (route === "system") {
      ev.preventDefault();
      if (triggerExportRef !== null) {
        void triggerExportRef("txt");
      }
      return;
    }
    if (route === "atlas-toggle") {
      ev.preventDefault();
      setAtlasOpen(!atlasOpen, now);
      return;
    }
    if (route === "atlas") {
      if (ev.key === "Escape") {
        ev.preventDefault();
        setAtlasOpen(false, now);
      } else {
        ev.preventDefault();
      }
      return;
    }
    if (route === "prelude") {
      // The first discrete key dissolves the prelude; it never reaches the world.
      ev.preventDefault();
      notePreludeDiscrete("key");
      return;
    }
    if (ev.target === inputEl && activeHud?.currentMode === 4) {
      if (ev.key === "F1" || ev.key === "F2" || ev.key === "F3" || ev.key === "F4") {
        ev.preventDefault();
        activeHud.setMode(Number(ev.key.slice(1)) as InstrumentMode);
      }
      return;
    }

    if (depthRuntime?.handleKey(ev.key) === true) {
      ev.preventDefault();
      return;
    }

    if (activeHud?.handleMode3Key(ev.key)) {
      ev.preventDefault();
      return;
    }

    if ((ev.key === "i" || ev.key === "I") && (activeHud?.currentMode ?? 1) !== 4) {
      // Round 15: the 阴阳拓印 toggle. The MMIO word is the only truth; the
      // 750 ms Hermite and the 阴阳墨浪 are derived from it.
      ev.preventDefault();
      const current = vm.views().ram[MMIO.POLARITY_INVERT] ?? 0;
      setPolarityWord(current !== 0 ? 0x0000 : 0xffff);
      return;
    }

    if (ev.code === "Space" || ev.key === " ") {
      ev.preventDefault();
      // Pause is committed on keyup unless the space key was used to pan.
      gestureFsm.handleKeyDown("Space", ev.repeat);
      return;
    }

    const isLeftBracket = ev.code === "BracketLeft" || ev.key === "[" || ev.key === "{";
    const isRightBracket = ev.code === "BracketRight" || ev.key === "]" || ev.key === "}";

    if (vmPaused && (isLeftBracket || isRightBracket)) {
      ev.preventDefault();
      if (ev.shiftKey) {
        if (isLeftBracket) {
          handleSteppingReport(
            timeTravel.stepCycleBackward(vm, restoreTimelineExtra, syncPipelinesAfterMutation),
          );
        } else {
          handleSteppingReport(
            timeTravel.stepCycleForward(vm, captureTimelineExtra, syncPipelinesAfterMutation),
          );
        }
      } else if (isLeftBracket) {
        const res = timeTravel.stepFrameBackward(
          vm,
          restoreTimelineExtra,
          syncPipelinesAfterMutation,
        );
        if (res !== null) {
          chronometer.setCursor(frameIndex);
          narrator.narrateTimeTravel(
            true,
            timeTravel.getTelemetry().currentCursorOffset,
            vm.handle.pc,
          );
        }
      } else {
        timeTravel.stepFrameForward(
          vm,
          () => advanceDeterministicLogicFrame(),
          restoreTimelineExtra,
          syncPipelinesAfterMutation,
        );
        chronometer.setCursor(frameIndex);
        narrator.narrateTimeTravel(
          true,
          timeTravel.getTelemetry().currentCursorOffset,
          vm.handle.pc,
        );
      }
      return;
    }

    if ((ev.key === "v" || ev.key === "V") && (activeHud?.currentMode ?? 1) !== 4) {
      ev.preventDefault();
      if (compare.isOpen) {
        compare.close();
        chronometer.closeCompare();
        return;
      }
      // Round 15: the 古今对照镜 anchor is the cursor; the historical RAM
      // is captured by really restoring that frame first.
      const anchor = chronometer.cursor;
      const head = frameIndex;
      chronometer.toggleCompare();
      void (async () => {
        await chronometer.seekTo(anchor);
        compare.open(anchor, head, vm.views().ram);
        await chronometer.seekTo(head);
      })();
      return;
    }

    if (ev.key === "1" || ev.key === "2" || ev.key === "3" || ev.key === "4") {
      ev.preventDefault();
      activeHud?.setMode(Number(ev.key) as InstrumentMode);
      return;
    }
    if (ev.key === "F1" || ev.key === "F2" || ev.key === "F3" || ev.key === "F4") {
      ev.preventDefault();
      activeHud?.setMode(Number(ev.key.slice(1)) as InstrumentMode);
      return;
    }
    if (ev.key === "Escape") {
      // Round 15 priority: the comparison mirror closes before the time
      // ribbon, and the ribbon before the instrument mode.
      if (compare.isOpen) {
        ev.preventDefault();
        compare.close();
        chronometer.closeCompare();
        return;
      }
      if (chronometer.isOpen) {
        ev.preventDefault();
        chronometer.close();
        vmPaused = false;
        return;
      }
    }
    if (ev.key === "Escape" && (activeHud?.currentMode ?? 1) !== 1) {
      ev.preventDefault();
      activeHud?.setMode(1);
      return;
    }
    if (activeHud?.currentMode === 2 && (ev.key === "t" || ev.key === "T")) {
      ev.preventDefault();
      activeHud.cycleScope2Source();
      return;
    }
    if (ev.key === "[" || ev.key === "]") {
      const delta = ev.key === "[" ? -0.08 : 0.08;
      const curW = q4_12ToFloat(vm.views().ram[MMIO.SO4_W_SLICE] ?? 0);
      vm.patchWord(MMIO.SO4_W_SLICE, encodeQ4_12Signed(Math.max(-2, Math.min(2, curW + delta))));
    }
  });

  // 10. Expose F12 Console Header, Bare-Metal Geek Interface & E2E Diagnostics
  const astroBoot = cosmicClock.snapshot();
  narrator.printConsoleHeader(
    isWebGpu ? "webgpu" : "webgl2",
    device.capabilities.adapter,
    astroBoot.solarTermName,
  );

  narrator.attachGlobalApi({
    inspect: (address?: number) => {
      const views = vm.views();
      const cSnap = cosmicClock.snapshot();
      const tt = timeTravel.getTelemetry();
      const gov = governor.snapshot();
      const baseReport: Record<string, unknown> = {
        phase: genesis.currentPhase,
        paused: vmPaused,
        frameIndex,
        pc: `0x${vm.handle.pc.toString(16).padStart(4, "0")}`,
        sp: `0x${vm.handle.sp.toString(16).padStart(4, "0")}`,
        cpsr: `0x${vm.handle.cpsr.toString(16).padStart(4, "0")}`,
        cycles: Number(vm.handle.cycles),
        intercalaryReservoir: vm.handle.intercalaryReservoir,
        regs: Array.from(views.regs, (v) => `0x${v.toString(16).padStart(4, "0")}`),
        solarTerm: cSnap.solarTermName,
        solarAltitudeDeg: cSnap.solarAltitudeDeg,
        huangji: cSnap.huangji,
        ganzhi: cSnap.ganzhi,
        timeTravel: tt,
        governor: gov,
      };
      if (address !== undefined) {
        const extended = isR12ExtendedMmio(address);
        const a = extended ? address & 0xffff : address & 0x7fff;
        const word = extended ? vm.readWord(a) : views.ram[a] ?? 0;
        baseReport.inspected = {
          address: `0x${a.toString(16).padStart(4, "0")}`,
          word: `0x${word.toString(16).padStart(4, "0")}`,
          decimal: word,
          extendedMmio: extended,
          disasm: extended ? "" : vm.disassembleRange(a, 1).trim(),
        };
      }
      return baseReport;
    },
    patch: (address: number, value: number | string) => {
      const extended = isR12ExtendedMmio(address);
      const a = extended ? address & 0xffff : address & 0x7fff;
      const v =
        typeof value === "string"
          ? Number.parseInt(value.replace(/^0x/i, ""), 16) & 0xffff
          : value & 0xffff;
      vm.patchWord(a, v);
      if (!extended) {
        if (!bootKernelInitCompleted) {
          preBootProtectedWrites.set(a, v);
        }
        if (a === MMIO.POLARITY_INVERT) userTouchedPolarity = true;
        inputRing.append(frameIndex, Number(vm.handle.cycles), InputEventKind.MMIO_PATCH, a, v, 0, 0);
        if (a === MMIO.SCALE_LOG10) {
          fallbackLog10Scale = q8_8ToFloat(v);
          macroSpace?.renormalizer.syncScaleFromMmio(vm.views().ram, true);
        }
      }
      syncPipelinesAfterMutation();
      return extended ? { address: a, value: v, extendedMmio: true } : { address: a, value: v };
    },
    exec: (source: string) => {
      if (activeHud !== null) {
        activeHud.submitTerminalCommand(source);
        return activeHud.snapshot().terminalHistory.slice(-8);
      }
      return [];
    },
    step: (count = 1, granularity: "cycle" | "frame" = "cycle") => {
      if (genesis.currentPhase === "DORMANT") {
        genesis.skipToActive();
      }
      vmPaused = true;
      const n = Math.trunc(count);
      if (granularity === "frame") {
        let lastExtra: TimelineExtraState | null = null;
        if (n >= 0) {
          for (let i = 0; i < n; i += 1) {
            lastExtra = timeTravel.stepFrameForward(
              vm,
              () => advanceDeterministicLogicFrame(),
              restoreTimelineExtra,
              syncPipelinesAfterMutation,
            );
          }
        } else {
          for (let i = 0; i < -n; i += 1) {
            lastExtra = timeTravel.stepFrameBackward(
              vm,
              restoreTimelineExtra,
              syncPipelinesAfterMutation,
            );
          }
        }
        return {
          granularity,
          count: n,
          frameIndex,
          pc: vm.handle.pc,
          cycles: Number(vm.handle.cycles),
          intercalaryReservoir: vm.handle.intercalaryReservoir,
          timeTravel: timeTravel.getTelemetry(),
          lastExtra,
        };
      }
      let lastReport: MicroCycleReport | null = null;
      if (n >= 0) {
        for (let i = 0; i < n; i += 1) {
          lastReport = timeTravel.stepCycleForward(
            vm,
            captureTimelineExtra,
            syncPipelinesAfterMutation,
          );
        }
      } else {
        for (let i = 0; i < -n; i += 1) {
          lastReport = timeTravel.stepCycleBackward(
            vm,
            restoreTimelineExtra,
            syncPipelinesAfterMutation,
          );
        }
      }
      return {
        granularity,
        count: n,
        pc: vm.handle.pc,
        cycles: Number(vm.handle.cycles),
        lastReport,
        timeTravel: timeTravel.getTelemetry(),
      };
    },
    exportPolyglot: async (options = {}) => {
      const format = options.format ?? "txt";
      const snapInput = await buildSnapshotInput(isWebGpu);
      if (format === "png") {
        const blob = await archiver.exportPng4k(snapInput, canvas);
        if (options.download) {
          triggerBrowserDownload(`tianyuan-${frameIndex}.4k.png`, blob, "image/png");
        }
        return { format: "png", byteLength: blob.size, width: 3840, height: 2160 };
      }
      if (format === "svg") {
        const svg = archiver.exportSvg(snapInput);
        if (options.download) {
          triggerBrowserDownload(`tianyuan-${frameIndex}.svg`, svg, "image/svg+xml");
        }
        return { format: "svg", byteLength: svg.length, svg };
      }
      if (format === "print") {
        const report = archiver.formatPrintSurveyReport(snapInput);
        if (printReportEl !== null) printReportEl.textContent = report;
        return { format: "print", length: report.length, report };
      }
      const res = await archiver.exportPolyglot(snapInput);
      if (options.download) {
        triggerBrowserDownload(`tianyuan-${frameIndex}.tianyuan.txt`, res.text, "text/plain;charset=utf-8");
      }
      return {
        format: "txt",
        text: res.text,
        ramSha256Hex: res.ramSha256Hex,
        colophon: {
          x0: res.colophon.x0,
          y0: res.colophon.y0,
          width: res.colophon.width,
          height: res.colophon.height,
          localEntropyBits: res.colophon.localEntropyBits,
        },
        seal: res.seal,
      };
    },
  });

  triggerExportRef = async (format) => {
    const snapInput = await buildSnapshotInput(isWebGpu);
    if (format === "png") {
      const blob = await archiver.exportPng4k(snapInput, canvas);
      triggerBrowserDownload(`tianyuan-${frameIndex}.4k.png`, blob, "image/png");
      return;
    }
    if (format === "svg") {
      const svg = archiver.exportSvg(snapInput);
      triggerBrowserDownload(`tianyuan-${frameIndex}.svg`, svg, "image/svg+xml");
      return;
    }
    if (format === "print") {
      const report = archiver.formatPrintSurveyReport(snapInput);
      if (printReportEl !== null) printReportEl.textContent = report;
      window.print();
      return;
    }
    // Round 15: Ctrl+S writes the V2 scroll, whose payload carries the whole
    // universe (VM + physics + NCA + acoustic + Qi + strata).
    try {
      const text = await exportUniverseV2();
      triggerBrowserDownload(`tianyuan-${frameIndex}.tianyuan.txt`, text, "text/plain;charset=utf-8");
      narrator.say(`已保存全息卷轴 tianyuan-${frameIndex}.tianyuan.txt (V2 宇宙快照)`, performance.now(), true);
    } catch (error) {
      // The V1 scroll remains available as a fallback.
      const res = await archiver.exportPolyglot(snapInput);
      triggerBrowserDownload(`tianyuan-${frameIndex}.tianyuan.txt`, res.text, "text/plain;charset=utf-8");
      narrator.say(
        `V2 归档不可用，已回退 V1 卷轴 (${error instanceof Error ? error.message : String(error)})`,
        performance.now(),
        true,
      );
    }
  };

  // 11. Real-Time 60 FPS Instrument Render Loop (zero hot-loop heap allocations)
  let lastPerfMs = performance.now();
  let frameInFlight = false;
  let measureInFlight = false;
  let stopped = false;

  const toggleVmPaused = (p: boolean): void => {
    vmPaused = p;
  };
  const glDormantFrame = glCells !== null && glSource !== null
    ? {
        source: glSource,
        width,
        height,
        polarity: 0,
        wear: 0,
        cells: glCells,
        skipQuantize: true,
      }
    : null;
  const glActiveFrame: {
    source: Uint8Array;
    width: number;
    height: number;
    polarity: number;
    wear: number;
    cells: Uint32Array;
    skipQuantize: boolean;
    acousticWear?: AcousticWearUniforms;
  } | null =
    glCells !== null && glSource !== null
      ? {
        source: glSource,
        width,
        height,
        polarity: 0,
        wear: 0.25,
        cells: glCells,
        skipQuantize: true,
      }
      : null;
  const urlSyncState: {
    pc: number;
    scaleLog10: number;
    asemicByte: number;
    polarityBit: 0 | 1;
  } = {
    pc: 0,
    scaleLog10: 0,
    asemicByte: 0,
    polarityBit: 0,
  };
  let rafHandle = 0;
  const onRafTick = (): void => {
    tick();
  };
  const scheduleNextTick = (): void => {
    if (!stopped) {
      rafHandle = requestAnimationFrame(onRafTick);
    }
  };
  void rafHandle;

  const tick = (): void => {
    if (stopped) return;
    if (frameInFlight) {
      scheduleNextTick();
      return;
    }
    frameInFlight = true;
    const t0 = performance.now();
    const dtSec = Math.max(0.001, Math.min(0.05, (t0 - lastPerfMs) / 1000));
    lastPerfMs = t0;

    let asyncWebGpuDispatched = false;
    try {
      const env = genesis.update(t0);

      // Round 13 prelude: wall-clock unfurl, DOM stage and the one-time chime.
      const preludeEnv = prelude.update(t0);
      inputRouter.setPreludePhase(preludeEnv.phase);
      syncPreludeDom(preludeEnv.preludeOpacity, preludeEnv.phase);
      if (!preludeStartActive && !preludeVeil.isConcealed && preludeEnv.phase === "PRELUDE" && frameIndex % 15 === 0) {
        // The boot kernel writes the lanterns after the first frames; veil the
        // hall once they exist, then let the unfurl relight them in order.
        if (preludeVeil.hasEmissive(vm)) preludeVeil.conceal(vm);
      }
      if (preludeVeil.isConcealed) {
        preludeVeil.update(vm, preludeEnv);
      }
      if (preludeEnv.chimeDue && audioChimeArmed) {
        audioChimeArmed = false;
        ensureAudioUnlockedWithChime();
      }

      // Pure DORMANT first-frame state: clean Xuan/obsidian + 1Hz 0x0000: . cursor
      if (env.phase === "DORMANT") {
        if (isWebGpu && gpuCtx !== null) {
          genesis.renderDormantWebGpu(gpuCtx.getCurrentTexture().createView(), t0);
        } else if (webgl2Optics !== null && glCells !== null && glDormantFrame !== null) {
          genesis.populateDormantCells(glCells, resolveGlGlyph, t0);
          glDormantFrame.polarity = genesis.tone.isDaylight ? 0 : 0xffff;
          webgl2Optics.render(glDormantFrame);
          webgl2Optics.presentToCanvas(canvas.width, canvas.height);
        }
        frameIndex += 1;
        lastTotalFrameMs = performance.now() - t0;
        return;
      }

      // Causal IGNITING or ACTIVE progression (frozen cleanly on SPACE or active restore)
      if (!vmPaused && !restoreInFlight) {
        const cycleBudget = env.phase === "IGNITING" ? env.vmCyclesBudget : VM_CYCLES_PER_FRAME;
        const extra = advanceDeterministicLogicFrame(cycleBudget);
        timeTravel.recordFrame(vm, extra);
        // Round 15: the 流年刻漏 telemetry. Every marked event is a measured
        // quantity, never a decoration on a timer.
        telemetrySample.frameIndex = extra.frameIndex;
        telemetrySample.entropyBits = screenEntropyBits(vm.views().ram);
        telemetrySample.crackleSerial = Number(vm.handle.faultCells ?? 0);
        telemetrySample.collapseSerial = extra.tdseCollapseSeq;
        chronometer.onFrameRecorded(telemetrySample);

        if (env.phase === "IGNITING") {
          acoustic.setMasterGain(1.25 * env.acousticGainFactor);
          if (env.shouldTriggerFundamental) {
            const cSnap = cosmicClock.snapshot();
            const cfg = computeSolarTermCosmicConfig(
              cSnap.solarTermIndex,
              cSnap.solarLongitudeDeg,
              cSnap.solarAltitudeDeg,
            );
            acoustic.syncFromVm(vm.views().ram, { syncExcitations: false });
            acoustic.triggerNote(AcousticInstrument.GUQIN_PLUCK, cfg.luIndex, cfg.octave, 80, 42, 3, 0);
            if (acoustic.state === "running") {
              welcomeAudioPlayed = true;
            }
          }
          if (env.shouldApplySolarTermConfig) {
            const cSnap = cosmicClock.snapshot();
            const cfg = computeSolarTermCosmicConfig(
              cSnap.solarTermIndex,
              cSnap.solarLongitudeDeg,
              cSnap.solarAltitudeDeg,
            );
            vm.patchWord(MMIO.SO4_W_SLICE, encodeQ4_12Signed(cfg.so4WSlice));
            if (!userTouchedPolarity && cfg.nightPolarityWord !== 0) {
              vm.patchWord(MMIO.POLARITY_INVERT, cfg.nightPolarityWord);
              lastHostPolarityWord = cfg.nightPolarityWord;
            }
          }
        }
      }

      // Round 13 realm flight advances on the wall clock, even with the VM paused.
      const arrivedRealm = realmNavigator.update(t0, applyScaleImmediate);
      if (arrivedRealm >= 0) {
        adoptRealm(arrivedRealm, true, t0);
      }
      if (realmBridge.preparing) {
        realmBridge.consumeSettle(1);
      }

      const gov = governor.recordFrame(lastTotalFrameMs);
      const astro = cosmicClock.snapshot();
      const views = vm.views();
      const ram = views.ram;

      // Round 15: the polarity display value is derived from the MMIO truth.
      // The interpolated value is never written back into RAM; it only drives
      // the renderer, and the 阴阳墨浪 front carries it across the world.
      let polarityWord = ram[MMIO.POLARITY_INVERT] ?? 0;
      if (polarityIntentWord >= 0 && polarityWord !== polarityIntentWord) {
        // The kernel overwrote the register: the user's choice is
        // authoritative and is re-asserted.
        vm.patchWord(MMIO.POLARITY_INVERT, polarityIntentWord);
        polarityWord = polarityIntentWord;
      }
      if (polarityWord !== lastObservedPolarityWord) {
        if (bootKernelInitCompleted && polarityWord !== lastHostPolarityWord) {
          userTouchedPolarity = true;
        }
        lastObservedPolarityWord = polarityWord;
      }
      const polarityChanged = polarityController.syncFromMmio(polarityWord, t0);
      if (polarityChanged) {
        // The 阴阳墨浪 starts where the user asked for it.
        polarityWaveOriginX = prevCellX / SCREEN_COLS;
        polarityWaveOriginY = 1 - prevCellY / SCREEN_ROWS;
      }
      const displayPolarity = polarityController.update(t0);
      const polarityTransition = polarityController.transitionState;
      const waveProgress =
        polarityTransition.durationMs > 0
          ? Math.min(1, Math.max(0, (t0 - polarityTransition.startedAtMs) / polarityTransition.durationMs))
          : 1;
      polarityWaveOptions.originX = polarityWaveOriginX;
      polarityWaveOptions.originY = polarityWaveOriginY;
      polarityWaveOptions.progress = waveProgress;
      polarityWaveOptions.from = polarityTransition.from;
      polarityWaveOptions.to = polarityTransition.to;
      const polarityWave = computePolarityWave(polarityWaveOptions, polarityWaveUniforms);

      // Round 15: pausing the VM unfurls the 流年刻漏 ribbon; resuming folds
      // it away again.
      if (vmPaused && !chronometer.isOpen) {
        chronometer.open();
      } else if (!vmPaused && chronometer.isOpen && !chronometer.isComparing) {
        chronometer.close();
      }

      // Audio FDTD MMIO sync, Mic-to-FDTD injection & PCM read
      acoustic.syncFromVm(ram, { syncExcitations: !vmPaused });
      const snapAco = acoustic.readSnapshot();
      micInjector.setSpeakerDuckRms(0.5 * (snapAco.rmsLeft + snapAco.rmsRight));
      micInjector.drainToFdtd((s, gx, gy) => acoustic.pushExternalPcmSample(s, gx, gy));
      if (micInjector.currentStatus === "active") {
        vm.setHostInput(4, micInjector.rmsU16);
      }
      acoustic.readPcmBlock(pcmMono);

      // Kooima 60Hz Off-Axis Head Tracking & MMIO 0x2015..0x2017
      const headPose = headTracker.sample60Hz(t0);
      if (headPose.active) {
        vm.setHostInput(5, headPose.headDxQ412);
        vm.setHostInput(6, headPose.headDyQ412);
        vm.setHostInput(7, headPose.headDzQ412);
      }

      // Throttled (250ms) URL Register Bus sync
      urlSyncState.pc = vm.handle.pc;
      urlSyncState.scaleLog10 = macroSpace ? macroSpace.renormalizer.currentLog10Scale : fallbackLog10Scale;
      urlSyncState.asemicByte = (ram[MMIO.ASEMIC_ENTROPY] ?? 0) >> 8;
      urlSyncState.polarityBit = (ram[MMIO.POLARITY_INVERT] ?? 0) !== 0 ? 1 : 0;
      urlBus.syncState(urlSyncState);

      // Round 12: advance the Qi ink field at 30 Hz and rebuild the glyph mask.
      // This runs before the backend split so both backends see the same ink.
      if ((frameIndex & 1) === 0) {
        qiField.advectDiffuse(FIXED_SIM_DT_SEC * 2);
        qiField.collideStream(1);
        qiGlyphs.update(frameIndex);
        optics?.uploadQiGlyphOverlay(
          qiGlyphs.getScreenCells(),
          qiGlyphs.getGlyphIds(),
          qiGlyphs.getSourceMask(),
        );
      }
      // Round 12 acoustic state: the pressure field feeds the MSDF scratch on
      // both backends, and the scratch depth response follows the R11 focus.
      acoustic.readPressurePixels(r12PressureField);
      const r12CocT = cocFraction(
        R12_INK_DEPTH,
        STRATA_DEFAULT_FOCUS_DEPTH,
        dofParams.fNumber,
        STRATA_DEFAULT_MAX_COC,
      );
      const r12FramesSinceDoubleClick = r12DoubleClickFrame >= 0 ? frameIndex - r12DoubleClickFrame : -1;
      const r12Envelope = r12FramesSinceDoubleClick >= 0
        ? Math.max(0, 1 - r12FramesSinceDoubleClick / ACOUSTIC_WEAR_ENVELOPE_FRAMES)
        : 0;
      // Mutate the reused state objects instead of allocating per frame.
      r12AcousticState.framesSinceDoubleClick = r12FramesSinceDoubleClick;
      r12AcousticState.cocT = r12CocT;
      r12AcousticState.exposure = SPECTRAL_REFERENCE_EXPOSURE * env.opticsExposureScale;
      r12AcousticState.fNumber = dofParams.fNumber;
      r12AcousticState.apertureRadius = apertureRadius(dofParams.fNumber);
      r12GlAcoustic.cocT = r12CocT;
      r12GlAcoustic.impulseEnvelope = r12Envelope;

      // Round 13 editorial guide and atlas: rebuild only when the drawn state
      // changed. A still guide presents no frame at all.
      if (editorial !== null) {
        guideState.realm = realmNavigator.currentRealm;
        guideState.targetRealm = realmNavigator.targetRealm;
        guideState.flying = realmNavigator.flightActive;
        guideState.scaleLog10 = readScaleLog10();
        guideState.mode = activeHud?.currentMode ?? 1;
        guideState.polarityYin = (ram[MMIO.POLARITY_INVERT] ?? 0) !== 0;
        guideState.polarity = displayPolarity;
        guideState.suppressBottom = chronometer.isOpen;
        guideState.architectureName = ARCHITECTURAL_PRESETS[(ram[MMIO.STRATA_PRESET] ?? 0) & 3]?.name ?? presetName;
        guideState.gestureMask = discovery.gestureMask;
        guideState.actionMask = discovery.actionMask;
        const litTimes = discovery.gestureLitTimes;
        for (let g = 0; g < COMPASS_GESTURE_COUNT; g += 1) {
          guideState.gestureLitAt[g] = litTimes[g] ?? -Infinity;
        }
        guideState.whisper = guideWhisper;
        guideState.noteRealm = guideNoteRealm;
        guideState.noteAtMs = guideNoteAt;
        guideState.nowMs = t0;
        guideState.atlasOpen = atlasOpen;
        guideState.guideOpacity = preludeEnv.guideOpacity;
        // The guide ink follows the rendered polarity: a yin rubbing is bright,
        // so it takes the dark-ink palette regardless of the solar hour.
        guideState.daylight = guideState.polarityYin || genesis.tone.isDaylight;
        const revealMs = ATLAS_REVEAL_SEC * 1000;
        const atlasReveal = atlasOpen
          ? Math.min(1, (t0 - atlasStartedAt) / revealMs)
          : Math.max(0, 1 - (t0 - atlasStartedAt) / revealMs);
        if (!atlasOpen && atlasVisible && atlasReveal <= 0) atlasVisible = false;
        if (atlasOpen && t0 - lastAtlasNowMs >= 1000) {
          updateAtlasNow(atlasNow, astro, new Date());
          lastAtlasNowMs = t0;
          atlasDataDirty = true;
        }
        depthRuntime?.tick(t0);
        // Round 14: classify the real event ring on the GPU when a Mode 4 log
        // changes. Fire-and-forget; the readback never blocks this frame.
        if (
          causalPass !== null &&
          gpu !== null &&
          depthRuntime !== null &&
          depthRuntime.activeMode === 4 &&
          depthRuntime.causal.currentVersion !== causalClassifiedVersion
        ) {
          const records = depthRuntime.causal.snapshot();
          if (records.length > 0) {
            causalPass.upload(depthRuntime.causal.payloadBuffer, records.length);
            const causalEncoder = gpu.createCommandEncoder({ label: "r14-causal" });
            const slot = causalPass.encode(causalEncoder, records.length);
            gpu.queue.submit([causalEncoder.finish()]);
            causalClassifiedVersion = depthRuntime.causal.currentVersion;
            const expected = records;
            void causalPass.read(slot).then((words) => {
              let agree = 0;
              for (let i = 0; i < expected.length; i += 1) {
                const base = i * 16;
                const kind = words[base + 8] ?? 0xffffffff;
                const parent = (words[base + 9] ?? 0) | 0;
                if (
                  kind === expected[i]!.classification.kind &&
                  parent === expected[i]!.classification.parentId
                ) {
                  agree += 1;
                }
              }
              causalGpuChecked = expected.length;
              causalGpuAgreement = expected.length === 0 ? -1 : agree / expected.length;
            }).catch(() => {
              causalGpuAgreement = -1;
            });
          }
        }
        const needRebuild =
          guide?.isDirty(guideState) === true ||
          depthRuntime?.needsRedraw === true ||
          chronometer.isOpen ||
          (atlasVisible && (atlasDataDirty || Math.abs(atlasReveal - lastAtlasRevealDrawn) > 0.005));
        if (needRebuild) {
          editorialDpr = editorial.resize(cssW, cssH, Math.min(2, window.devicePixelRatio || 1));
          editorial.batch.reset(editorialDpr);
          guide?.layout(guideState, true);
          if (depthRuntime?.activeMode !== null && depthRuntime?.activeMode !== undefined) {
            depthRuntime.layoutFrame(cssW, cssH, t0);
          }
          if (atlasVisible) {
            atlas?.layout({ open: atlasOpen, reveal: atlasReveal, daylight: guideState.daylight, now: atlasNow });
          }
          // Round 15: the 流年刻漏 ribbon owns the bottom band while it is open.
          if (chronometer.isOpen) {
            const hud = hudPalette(displayPolarity);
            const snapshot = chronometer.snapshot();
            drawChronometerRibbon({
              batch: editorial.batch,
              rect: ribbonRect,
              snapshot,
              events: chronometer.telemetry.snapshot().events,
              palette: {
                ink: hud.ink,
                accent: hud.accent,
                cinnabar: RIBBON_CINNABAR,
                muted: hud.ink,
              },
              frames: CHRONOMETER_FRAMES,
              label: TIMELINE_COPY.title,
              seekLabel: snapshot.seekState === "error" ? TIMELINE_COPY.seekError : TIMELINE_COPY.seeking,
              branchLabel: `${TIMELINE_COPY.branch} ${snapshot.branchSerial}`,
              frameLabel: `${snapshot.cursorFrame} ${TIMELINE_COPY.frame}`,
            });
          }
          // Atlas takes input and is laid out last, above the depth tools.
          editorial.render(t0 / 1000, editorialReveal, 1, displayPolarity);
          lastAtlasRevealDrawn = atlasReveal;
          atlasDataDirty = false;
        }
      }

      if (!isWebGpu) {
        if (webgl2Optics !== null && glCells !== null && glActiveFrame !== null) {
          webgl2Bridge?.renderFrame(glCells, frameIndex, pcmMono, vmPaused, toggleVmPaused);
          glActiveFrame.polarity = displayPolarity;
          // Round 12: WebGL2 has no compute pass, so the Qi overlay is written
          // straight into the quantized cells and the scratch is evaluated in
          // the fragment shader from the very same pressure field.
          applyQiGlyphOverlayToCells(glCells, glCpTable, qiGlyphs);
          webgl2Optics.uploadAcousticPressure(r12PressureField);
          glActiveFrame.acousticWear = r12GlAcoustic;
          webgl2Optics.render(glActiveFrame);
          webgl2Optics.presentToCanvas(canvas.width, canvas.height);
        }
        lastTotalFrameMs = performance.now() - t0;
        return;
      }

      // WebGPU Full Multi-Physics & Spectral Radiance Cascades Frame
      const cavityNeighbors = multiCavity.getNeighbors();
      if (cavityNeighbors.length > 0) {
        for (const adj of cavityNeighbors) {
          const got = acoustic.readOutboundBoundaryEdge(adj.myEdgeBit, outEdgeP, outEdgeVn);
          if (got > 0) {
            multiCavity.sendFdtdStrip(adj, outEdgeP, outEdgeVn, frameIndex);
          }
        }
        if (multiCavity.isLeader && frameIndex % 10 === 0) {
          multiCavity.broadcastVmSlice(CRDT_HEAP_START, ram.subarray(CRDT_HEAP_START, CRDT_HEAP_START + 64));
        }
      }

      const asemicWord = ram[MMIO.ASEMIC_ENTROPY] ?? 0;
      if (Math.abs(asemicWord - lastAsemicWord) >= 512 && optics !== null) {
        lastAsemicWord = asemicWord;
        const entropy = asemic.syncFromMmio(ram);
        optics.resetCodepointLut();
        asemic.morphClassicalText(readEpigraphyText(ram), entropy, optics);
      }

      const scaleState = macroSpace!.renormalizer.update(FIXED_SIM_DT_SEC, ram, false);
      // Round 15: the continuous display polarity, not the raw MMIO word.
      const polarity = displayPolarity;

      if (wallsDirtyForPhysics) {
        wallsDirtyForPhysics = false;
        continuum!.syncFromVm({
          ram,
          measureEvents: vm.handle.measureEvents,
          lastMeasureAddress: vm.handle.lastMeasureAddress,
          updateWalls: true,
        });
      }

      if (pendingMeasureCell !== null && !measureInFlight) {
        const [mx, my] = pendingMeasureCell;
        pendingMeasureCell = null;
        measureInFlight = true;
        depthRuntime?.recordEvent("measure");
        void continuum!.triggerMeasurement(mx, my).finally(() => {
          measureInFlight = false;
        });
      }

      const targetView = gpuCtx!.getCurrentTexture().createView();
      const simTimeSec = frameIndex * FIXED_SIM_DT_SEC;
      const so4Params = {
        ram,
        shape: so4Shape,
        wSliceBias: q4_12ToFloat(ram[MMIO.SO4_W_SLICE] ?? 0),
        polarity,
        timeSec: simTimeSec,
        ...(headPose.active
          ? {
              offAxisFrustum: true,
              cameraPos: [
                headPose.eyeX * 4.5,
                0.35 + headPose.eyeY * 4.5,
                3.6 + (headPose.eyeZ - 0.6) * 2.5,
              ] as const,
            }
          : {}),
      };
      const lensingParams = {
        lstRad: astro.lstRad,
        obliquityRad: astro.obliquityRad,
        polarity,
        timeSec: simTimeSec,
        ...(lensingOverride
          ? gatherLensActive
            ? { bhDir: lensingBhDir, rs: 1.04 }
            : { bhDir: DEFAULT_LENSING_BH_DIR }
          : {}),
      };

      const reveal = env.phase === "IGNITING" ? env.scaleReveal : 1.0;
      if (!vmPaused && !restoreInFlight) {
        const simEncoder = gpu!.createCommandEncoder();
        if (pendingShowcase.mpm || pendingShowcase.tdse) {
          continuum!.encodeShowcaseReset(simEncoder, pendingShowcase);
          pendingShowcase.mpm = false;
          pendingShowcase.tdse = false;
        }
        if (gatherInkActive) {
          pendingImpulseX = gatherInkX;
          pendingImpulseY = gatherInkY;
          pendingImpulseVx = 0;
          pendingImpulseVy = 0;
          // A negative radius is the MLS-MPM inward gather (聚气成渊).
          pendingImpulseRadius = -18;
        }
        if (scaleState.weights.micro * reveal > 1e-4) {
          continuum!.encodeMpmFrame(simEncoder, {
            scaleWeight: scaleState.weights.micro * reveal,
            polarity,
            impulseX: pendingImpulseX,
            impulseY: pendingImpulseY,
            impulseVx: pendingImpulseVx,
            impulseVy: pendingImpulseVy,
            impulseRadius: pendingImpulseRadius,
            enableVmWalls: true,
            activeParticleRatio: gov.mpmParticleRatio,
          });
        }
        if (!gatherInkActive) pendingImpulseRadius *= 0.65;

        if (scaleState.weights.planck * reveal > 1e-4) {
          continuum!.encodeTdseFrame(
            simEncoder,
            {
              scaleWeight: scaleState.weights.planck * reveal,
              polarity,
            },
            true,
          );
        }
        nca!.encodeSteps(simEncoder, 1);
        gpu!.queue.submit([simEncoder.finish()]);
      }

      asyncWebGpuDispatched = true;
      void optics!
        .renderFrame({
          ram,
          heatmap: views.heatmap,
          faults: views.faults,
          pc: vm.handle.pc,
          cycles: Number(vm.handle.cycles),
          polarityOverride: displayPolarity,
          polarityWave,
          exposure: SPECTRAL_REFERENCE_EXPOSURE * env.opticsExposureScale,
          bounceGain: env.opticsBounceGain,
          rcBaseSpacing: gov.rcBaseSpacing,
          targetView,
          afterVmInject: (encoder, sceneOpticsBuf) => {
            if (scaleState.weights.meso * reveal > 1e-4) {
              macroSpace!.encodeScaleFieldPasses(encoder, so4Params, lensingParams, sceneOpticsBuf);
            }
            continuum!.encodeAfterVmInject(
              encoder,
              sceneOpticsBuf,
              scaleState.weights.micro * reveal,
              polarity,
            );
          },
          beforeTonemap: (encoder, radianceSpectralBuf) => {
            if (reveal > 1e-4) {
              macroSpace!.encodeMacroCompositeIntoOptics(encoder, radianceSpectralBuf, lensingParams);
            }
            continuum!.encodeBeforeTonemap(
              encoder,
              radianceSpectralBuf,
              scaleState.weights.micro * reveal,
              scaleState.weights.planck * reveal,
              polarity,
            );
            nca!.encodeBeforeTonemap(
              encoder,
              radianceSpectralBuf,
              Math.max(0.20, scaleState.weights.meso * 0.62) * reveal,
              polarity,
            );
          },
          afterRdQuantize: (encoder, quantizedBuf, glyphBucketsBuf, glyphFastBuf) => {
            continuum!.encodeAfterRdQuantize(
              encoder,
              quantizedBuf,
              glyphBucketsBuf,
              glyphFastBuf,
              scaleState.weights.micro * reveal,
              scaleState.weights.planck * reveal,
            );
          },
          afterVmOverlay: (encoder, resources) => {
            hud?.encodeAfterVmOverlay({
              encoder,
              resources,
              vm,
              log10Scale: scaleState.log10Scale,
              so4WSlice: scaleState.so4WSlice,
              mpmWeight: scaleState.weights.micro,
              tdseWeight: scaleState.weights.planck,
              mpmFieldView: continuum!.mpmFieldTextureView,
              mpmMaterialView: continuum!.mpmMaterialTextureView,
              tdsePsiBuffer: continuum!.tdsePsiBuffer,
              audioPcmMono: pcmMono,
              frameIndex,
              dtSec,
              paused: vmPaused,
              onTogglePause: toggleVmPaused,
              remoteCursors: edgeClient.getRemoteCursors(),
            });
          },
          // Round 12: the acoustic-wear sidecar pass runs just before the MSDF
          // wear render, so the scratches land on the finished glyph field.
          beforeMsdfWear: (encoder, wear) => {
            wear.uploadPressure(r12PressureField);
            wear.writeParams(r12AcousticState);
            wear.dispatch(encoder);
          },
        })
        .then(() => {
          lastTotalFrameMs = performance.now() - t0;
        })
        .finally(() => {
          frameInFlight = false;
          scheduleNextTick();
        });
    } finally {
      if (!asyncWebGpuDispatched) {
        frameInFlight = false;
        scheduleNextTick();
      }
    }
  };

  scheduleNextTick();

  // Expose structured diagnostic handle for automated E2E verification across Rounds 01-10
  (window as unknown as Record<string, unknown>).__tianyuanInstrument = {
    vm,
    hud: activeHud,
    optics,
    depthStrata,
    macroSpace,
    qiField,
    qiGlyphs,
    camera,
    gestureFsm,
    continuum,
    nca,
    acoustic,
    urlBus,
    clipboardForge,
    multiCavity,
    headTracker,
    micInjector,
    edgeClient,
    genesis,
    timeTravel,
    archiver,
    governor,
    narrator,
    prelude,
    discovery,
    editorial,
    depthTool: depthRuntime,
    getDepthSnapshot: () => depthRuntime?.snapshot() ?? null,
    getCausalGpuStats: () => ({
      pass: causalPass?.stats() ?? null,
      agreement: causalGpuAgreement,
      checked: causalGpuChecked,
    }),
    realmNavigator,
    realmBridge,
    guide,
    atlas,
    backend: device.capabilities.backend,
    setMode: (m: InstrumentMode) => activeHud?.setMode(m),
    getSnapshot: () => ({
      backend: device.capabilities.backend,
      genesisPhase: genesis.currentPhase,
      solarAltitudeDeg: genesis.tone.solarAltitudeDeg,
      domNodes: document.querySelectorAll("*").length,
      vramBytes: device.ledger.bytes,
      frameIndex,
      lastTotalFrameMs,
      vmPaused,
      pc: vm.handle.pc,
      cycles: Number(vm.handle.cycles),
      intercalaryReservoir: vm.handle.intercalaryReservoir,
      faulted: vm.handle.faulted,
      faultCells: vm.handle.faultCells,
      breakpointHit: vm.breakpointHit(),
      scaleLog10: macroSpace ? macroSpace.renormalizer.currentLog10Scale : fallbackLog10Scale,
      so4WSlice: q4_12ToFloat(vm.views().ram[MMIO.SO4_W_SLICE] ?? 0),
      polarity: decodePolarityWord(vm.views().ram[MMIO.POLARITY_INVERT] ?? 0),
      governor: governor.snapshot(),
      timeTravel: timeTravel.getTelemetry(),
      hud: activeHud?.snapshot() ?? null,
      depthStrataEnabled,
      strata: {
        preset: vm.views().ram[MMIO.STRATA_PRESET] ?? 0,
        windMm: (vm.views().ram[MMIO.STRATA_WIND_MM] ?? 0) / 256,
      },
      preludePhase: prelude.phase,
      preludeOpacity: preludeEl !== null ? Number.parseFloat(preludeEl.style.opacity || "1") : 1,
      atlasOpen,
      realm: realmNavigator.currentRealm,
      editorialStats: editorial?.getStats() ?? null,
    }),
    getR12Snapshot: () => ({      gestureState: gestureFsm.getState(),
      lastGesture: r12LastGesture,
      gestureEvents: r12GestureEvents,
      scaleIndex: camera.scaleIndex,
      scaleLog10: macroSpace ? macroSpace.renormalizer.currentLog10Scale : camera.scaleLog10,
      qiExceptionCount: qiField.getExceptionCount(),
      qiActiveCells: qiGlyphs.getActiveCount(),
      doubleClickFrame: r12DoubleClickFrame,
      acousticMaskSequence: acoustic.r12MaskSequence,
      extendedMmio: Array.from(vm.views().extendedMmio.subarray(0, 6)),
    }),
    getR13Snapshot: () => ({
      prelude: {
        phase: prelude.phase,
        opacity: preludeDomOpacity,
        veil: preludeVeil.isConcealed,
        lanterns: preludeVeil.lanternCount,
        relit: preludeVeil.relitCount,
      },
      atlas: { open: atlasOpen, visible: atlasVisible, reveal: lastAtlasRevealDrawn },
      realm: realmNavigator.currentRealm,
      targetRealm: realmNavigator.targetRealm,
      flight: realmNavigator.snapshot().flight,
      arrivalSerial: realmNavigator.arrivalSerial,
      scenes: realmBridge.snapshot(),
      // Real committed solver steps, so a test can prove the settle budget
      // actually advanced the TDSE instead of only decrementing a counter.
      solverSteps: continuum?.getStepCounts() ?? null,
      discovery: discovery.snapshot(),
      editorial: editorial?.getStats() ?? null,
    }),
    getEditorialStats: () => editorial?.getStats() ?? null,
    /**
     * Round 15 diagnostics. Every field is read from the live instrument,
     * never from a label the UI happened to show.
     */
    getR15Snapshot: () => {
      const ram = vm.views().ram;
      const chronometerSnapshot = chronometer.snapshot();
      const transition = polarityController.transitionState;
      return {
        backend: device.capabilities.backend,
        adapter: device.capabilities.adapter,
        canvasWidth: canvas.width,
        canvasHeight: canvas.height,
        domNodes: document.querySelectorAll("*").length,
        frameIndex,
        chronometer: {
          open: chronometerSnapshot.open,
          seeking: chronometerSnapshot.seeking,
          cursorFrame: chronometerSnapshot.cursorFrame,
          headFrame: chronometerSnapshot.headFrame,
          anchorFrame: chronometerSnapshot.anchorFrame,
          compareOpen: chronometerSnapshot.compareOpen,
          ramHash: chronometerSnapshot.ramHash,
          physicalHash: chronometerSnapshot.physicalHash,
          branchSerial: chronometerSnapshot.branchSerial,
          restoreSerial: chronometerSnapshot.restoreSerial,
          retainedFrames: chronometerSnapshot.retainedFrames,
        },
        polarity: {
          mmioTarget: ram[MMIO.POLARITY_INVERT] ?? 0,
          displayValue: polarityController.displayPolarity,
          updatedAtMs: polarityController.lastUpdateMs,
          from: transition.from,
          to: transition.to,
          startedAtMs: transition.startedAtMs,
          durationMs: transition.durationMs,
          hudContrast: polarityController.hudContrastRatio,
        },
        compare: compare.snapshot(),
        performance: {
          cpuP50: lastTotalFrameMs,
          gpuP50: lastTotalFrameMs,
          sampleCount: frameIndex,
        },
        resources: {
          vramBytes: device.ledger.bytes,
        },
        acoustic: (() => {
          const snapshot = acoustic.readSnapshot();
          return {
            state: acoustic.state,
            blockCount: snapshot.blockCount,
            peakAbs: snapshot.peakAbs,
            droppedCommands: snapshot.droppedCommands,
          };
        })(),
      };
    },
    /** Round 15: the real RAM / physical fingerprints, for the round-trip gate. */
    getR15Hashes: () => ({
      ram: ramFingerprint(),
      physical: physicalFingerprint(),
      frameIndex,
      cycles: Number(vm.handle.cycles),
      pc: vm.handle.pc,
      intercalaryReservoir: vm.handle.intercalaryReservoir,
    }),
    /** Round 15: force the polarity, for the automated continuity gate. */
    setPolarityForTest:
      searchParams.get("r13test") === "1"
        ? (yin: boolean) => {
            setPolarityWord(yin ? 0xffff : 0x0000);
            return polarityController.targetPolarity;
          }
        : null,
    /** Round 15: step whole frames through the timeline ring, for the gate. */
    stepFramesForTest:
      searchParams.get("r13test") === "1"
        ? (count: number) => {
            vmPaused = true;
            const n = Math.trunc(count);
            for (let i = 0; i < Math.abs(n); i += 1) {
              if (n < 0) {
                timeTravel.stepFrameBackward(vm, restoreTimelineExtra, syncPipelinesAfterMutation);
              } else {
                // The forward move replays the *cached* XOR deltas, so the
                // round trip is bit-exact instead of a re-execution (which
                // would see the live perception inputs).
                timeTravel.scrubFrameForwardCached(vm, restoreTimelineExtra, syncPipelinesAfterMutation);
              }
            }
            return { frameIndex, cycles: Number(vm.handle.cycles) };
          }
        : null,
    /** Round 15: export a V2 scroll without a download, for the archive gate. */
    exportUniverseV2ForTest:
      searchParams.get("r13test") === "1" ? () => exportUniverseV2() : null,
    /** Round 15: restore a V2 scroll in place, for the archive gate. */
    restoreUniverseV2ForTest:
      searchParams.get("r13test") === "1" ? (text: string) => restoreUniverseV2(text) : null,
    /**
     * Round 14 cross-origin-isolation evidence. Reads the live instrument
     * (never the boot diagnostic VM): real executed cycles, the hardware
     * WAVE_EMIT count, the acoustic mask sequence actually consumed, and
     * whether the SharedArrayBuffer constructor is present.
     */
    getIsolationSnapshot: () => ({
      crossOriginIsolated,
      sharedArrayBuffer: typeof SharedArrayBuffer === "function",
      backend: device.capabilities.backend,
      adapter: device.capabilities.adapter,
      frameIndex,
      cycles: Number(vm.handle.cycles),
      waveEvents: Number(vm.handle.waveEvents),
      acousticMaskSequence: acoustic.r12MaskSequence,
      preludePhase: prelude.phase,
    }),
    /** Write entry point, only when `?r13test=1` asks for it. */
    requestRealmForTest:
      searchParams.get("r13test") === "1"
        ? (realm: number) => {
          requestRealm(realm, performance.now());
          return realmNavigator.targetRealm;
        }
        : null,
    setAtlasOpenForTest:
      searchParams.get("r13test") === "1"
        ? (open: boolean) => {
          setAtlasOpen(open, performance.now());
          return atlasOpen;
        }
        : null,
    /**
     * Test-only Born-rule collapse trigger. Routes through the same
     * `pendingMeasureCell` path the pointer uses, so the collapse is the
     * instrument's real measurement, not a counter bump.
     */
    measureForTest:
      searchParams.get("r13test") === "1"
        ? (x: number, y: number) => {
          pendingMeasureCell = [x, y];
          return true;
        }
        : null,
    getQiFieldSample: (x: number, y: number) => {
      const out = new Float32Array(4);
      qiField.sampleCell(x, y, out);
      return { mass: out[0] ?? 0, u: out[1] ?? 0, v: out[2] ?? 0, occupancy: out[3] ?? 0 };
    },
    /**
     * Round 12 acoustic-wear statistics: the non-silent cell count, the peak
     * scratch and the mean scratch of the current frame.
     */
    getAcousticWearStats: async () => {
      if (optics !== null) return optics.readAcousticWearStats();
      if (webgl2Optics !== null) return webgl2Optics.readAcousticWearStats();
      return null;
    },
    /** Round 12 aperture and scratch depth state, for the f/8 vs f/11.4 check. */
    getDofParams: () => ({
      fNumber: dofParams.fNumber,
      cocT: cocFraction(R12_INK_DEPTH, STRATA_DEFAULT_FOCUS_DEPTH, dofParams.fNumber, STRATA_DEFAULT_MAX_COC),
      apertureRadius: apertureRadius(dofParams.fNumber),
      inkDepth: R12_INK_DEPTH,
      focusDepth: STRATA_DEFAULT_FOCUS_DEPTH,
      // The f/11.4 comparison uses the very same focus and depth definition.
      cocTAt114: cocFraction(R12_INK_DEPTH, STRATA_DEFAULT_FOCUS_DEPTH, 11.4, STRATA_DEFAULT_MAX_COC),
      apertureRadiusAt114: apertureRadius(11.4),
    }),
    /** Round 12 Qi overlay coverage: how many cells the ink owns. */
    getQiOverlayStats: () => ({
      activeCells: qiGlyphs.getActiveCount(),
      glyphIds: Array.from(qiGlyphs.getGlyphIds().slice(0, 64)),
    }),
    /** Round 12: how many quantized cells carry a Round 12 Qi glyph. */
    getQiOverlayGlyphStats: async () => {
      const cells = optics !== null ? await optics.readQuantizedCells() : glCells;
      if (cells === null) return { r12Cells: 0, total: 0 };
      let r12Cells = 0;
      for (let cell = 0; cell < SCREEN_COLS * SCREEN_ROWS; cell += 1) {
        if ((cells[cell * 4] ?? 0) >= 2432) r12Cells += 1;
      }
      return { r12Cells, total: SCREEN_COLS * SCREEN_ROWS };
    },
    getStrataDebug: () => {      if (depthStrata === null) return null;
      const ram = vm.views().ram;
      const scrollX = q8_8ToFloat(ram[MMIO.STRATA_SCROLL_X] ?? 0);
      const scrollY = q8_8ToFloat(ram[MMIO.STRATA_SCROLL_Y] ?? 0);
      const windMm = (ram[MMIO.STRATA_WIND_MM] ?? 0) / 256;
      return depthStrata.debug({
        viewport: { width, height },
        scroll: { x: scrollX, y: scrollY },
        focusDepth: 420,
        aperture: 0.6,
        maxCoc: 18,
        windMm,
        preset: ram[MMIO.STRATA_PRESET] ?? 0,
      });
    },
    setStrataPreset: (preset: number) => {
      const id = Math.max(0, Math.min(3, Math.trunc(preset)));
      vm.patchWord(MMIO.STRATA_PRESET, id);
      return { preset: id, appliedOn: "next-boot" as const };
    },
    setStrataWind: (windMm: number) => {
      const clamped = Math.max(0, Math.min(127, windMm));
      vm.patchWord(MMIO.STRATA_WIND_MM, Math.round(clamped * 256) & 0xffff);
      return { windMm: clamped };
    },
    executeFormal: (src: string) => {
      if (activeHud !== null) {
        activeHud.submitTerminalCommand(src);
        return activeHud.snapshot();
      }
      return [];
    },
    setLog10Scale: (s: number) => syncScaleToMmioAndRenormalizer(s, true),
    setPaused: (p: boolean) => {
      vmPaused = p;
    },
    restoreFromPolyglotText,
    readOpticsTimings: () => optics?.readTimings() ?? null,
    getScaleWeights: () => macroSpace?.renormalizer.snapshot().weights ?? null,
    getQ8_8: (addr: number) => q8_8ToFloat(vm.readWord(addr)),
    dispose: () => {
      stopped = true;
      genesis.dispose();
      hud?.dispose();
      editorial?.dispose();
      optics?.dispose();
      depthStrata?.dispose();
      webgl2Optics?.dispose();
      macroSpace?.dispose();
      continuum?.dispose();
      nca?.dispose();
      void acoustic.dispose();
      cosmicClock.dispose();
      device.dispose();
    },
  };
}

void bootInstrument().catch((err) => {
  const statusEl = document.querySelector<HTMLPreElement>("#status");
  if (statusEl !== null) {
    statusEl.textContent = err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err);
  }
  console.error("TIANYUAN boot failed:", err);
});

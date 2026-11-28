import { decodeGlyphLut, type OpticsAssetData } from "@tianyuan/gpu-optics";
import { SCREEN_COLS, SCREEN_ROWS } from "@tianyuan/shared-abi";
import { datetimeToJd, solarAltitudeDeg } from "@tianyuan/sim-wasm";
import dormantCursorWgsl from "./dormant_cursor.wgsl?raw";

export type GenesisPhase = "DORMANT" | "IGNITING" | "ACTIVE";

export const GENESIS_DURATION_SEC = 4.8;
export const GENESIS_CURSOR_TEXT = "0x0000: .";

export interface SolarToneProfile {
  readonly solarAltitudeDeg: number;
  readonly isDaylight: boolean;
  readonly bgRgb: readonly [number, number, number];
  readonly fgRgb: readonly [number, number, number];
  readonly bgCssHex: string;
  readonly fiberStrength: number;
}

export interface GenesisEnvelope {
  readonly phase: GenesisPhase;
  readonly elapsedSec: number;
  readonly progress: number;
  readonly cursorPulse: number;
  readonly vmCyclesBudget: number;
  readonly shouldTriggerFirstFetchPulse: boolean;
  readonly shouldTriggerFundamental: boolean;
  readonly acousticGainFactor: number;
  readonly opticsExposureScale: number;
  readonly opticsBounceGain: number;
  readonly shouldApplySolarTermConfig: boolean;
  readonly scaleReveal: number;
}

export interface SolarTermCosmicConfig {
  readonly solarTermIndex: number;
  readonly so4WSlice: number;
  readonly so4OmegaXw: number;
  readonly so4OmegaYw: number;
  readonly luIndex: number;
  readonly octave: number;
  readonly nightPolarityWord: number;
}

function clamp01(x: number): number {
  return x <= 0 ? 0 : x >= 1 ? 1 : x;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-6, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Derive physical Xuan-paper (daylight) vs obsidian-void (night) backdrop
 * from authentic astronomical solar altitude.
 */
export function computeSolarTone(solarAltDeg: number): SolarToneProfile {
  const isDaylight = solarAltDeg >= 0;
  if (isDaylight) {
    return {
      solarAltitudeDeg: solarAltDeg,
      isDaylight: true,
      bgRgb: [0.8745, 0.8471, 0.7686], // #dfd8c4 (XUAN_PAPER under CIE D65)
      fgRgb: [0.062, 0.055, 0.046], // Pine-soot ink
      bgCssHex: "#dfd8c4",
      fiberStrength: 1.0,
    };
  }
  return {
    solarAltitudeDeg: solarAltDeg,
    isDaylight: false,
    bgRgb: [0.0118, 0.0118, 0.0157], // #030304 (Absolute Xuan lacquer obsidian)
    fgRgb: [0.855, 0.824, 0.745], // Moonlit mulberry ink
    bgCssHex: "#030304",
    fiberStrength: 0.0,
  };
}

/**
 * Resolve observer latitude/longitude without prompting Geolocation permissions:
 * uses standard Beijing Observatory default or timezone longitude heuristic.
 */
export function inferObserverCoords(): { readonly latDeg: number; readonly lonDeg: number } {
  const tzOffsetMin = new Date().getTimezoneOffset(); // UTC - local in minutes
  const estLonDeg = Math.max(-180, Math.min(180, (-tzOffsetMin / 60) * 15));
  // Default temperate northern latitude if timezone is East Asia / generic
  const latDeg = Math.abs(estLonDeg - 120) <= 30 ? 39.9042 : 35.0;
  const lonDeg = Math.abs(estLonDeg - 120) <= 16 ? 116.4074 : estLonDeg;
  return { latDeg, lonDeg };
}

export function currentUtcToJd(now: Date = new Date()): number {
  return datetimeToJd(
    now.getUTCFullYear(),
    now.getUTCMonth() + 1,
    now.getUTCDate(),
    now.getUTCHours(),
    now.getUTCMinutes(),
    now.getUTCSeconds() + now.getUTCMilliseconds() / 1000,
  );
}

/**
 * Map current 24 Solar Term index & apparent solar longitude onto initial
 * 4D SO(4) geometry, 12-Lu acoustic fundamental, and nocturnal polarity.
 */
export function computeSolarTermCosmicConfig(
  solarTermIndex: number,
  solarLonDeg: number,
  solarAltDeg: number,
): SolarTermCosmicConfig {
  const rad = (solarLonDeg * Math.PI) / 180;
  const idx = ((solarTermIndex % 24) + 24) % 24;
  return {
    solarTermIndex: idx,
    so4WSlice: 0.42 * Math.sin(rad),
    so4OmegaXw: 0.14 * Math.cos(rad) + 0.04,
    so4OmegaYw: 0.11 * Math.sin(rad * 2.0),
    luIndex: idx % 12,
    octave: 2,
    nightPolarityWord: solarAltDeg < 0 ? 0xffff : 0x0000,
  };
}

function resolveDormantCursorGlyphIds(lutBuffer: ArrayBuffer): Uint32Array {
  const { records } = decodeGlyphLut(lutBuffer);
  const cpMap = new Uint32Array(128).fill(0xffffffff);
  for (const rec of records) {
    if (rec.codepoint >= 0 && rec.codepoint < 128 && (cpMap[rec.codepoint] === 0xffffffff || rec.layer === 1)) {
      cpMap[rec.codepoint] = rec.glyphId;
    }
  }
  const out = new Uint32Array(12).fill(0xffffffff);
  for (let i = 0; i < GENESIS_CURSOR_TEXT.length; i += 1) {
    const cp = GENESIS_CURSOR_TEXT.charCodeAt(i);
    out[i] = cp < 128 ? (cpMap[cp] ?? 0xffffffff) : 0xffffffff;
  }
  return out;
}

class DormantWebGpuRenderer {
  private readonly gpu: GPUDevice;
  private readonly atlasTex: GPUTexture;
  private readonly lutBuf: GPUBuffer;
  private readonly uniformBuf: GPUBuffer;
  private readonly uniformStaging = new ArrayBuffer(96);
  private readonly uniformView = new DataView(this.uniformStaging);
  private readonly pipeline: GPURenderPipeline;
  private readonly bindGroup: GPUBindGroup;
  private readonly glyphIds: Uint32Array;
  private disposed = false;

  public static async create(
    gpu: GPUDevice,
    assets: OpticsAssetData,
    targetFormat: GPUTextureFormat,
  ): Promise<DormantWebGpuRenderer> {
    const mod = gpu.createShaderModule({ code: dormantCursorWgsl, label: "dormant_cursor.wgsl" });
    const info = await mod.getCompilationInfo();
    const errs = info.messages.filter((m) => m.type === "error");
    if (errs.length > 0) {
      throw new Error(`dormant_cursor.wgsl failed: ${errs.map((m) => m.message).join("\n")}`);
    }
    return new DormantWebGpuRenderer(gpu, mod, assets, targetFormat);
  }

  private constructor(
    gpu: GPUDevice,
    mod: GPUShaderModule,
    assets: OpticsAssetData,
    targetFormat: GPUTextureFormat,
  ) {
    this.gpu = gpu;
    this.glyphIds = resolveDormantCursorGlyphIds(assets.lut);

    this.atlasTex = gpu.createTexture({
      size: [assets.atlasWidth, assets.atlasHeight, 6],
      format: "rgba8unorm",
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    for (let layer = 0; layer < 6; layer += 1) {
      const pixels = assets.atlas[layer];
      if (pixels !== undefined) {
        gpu.queue.writeTexture(
          { texture: this.atlasTex, origin: [0, 0, layer] },
          new Uint8Array(pixels),
          { bytesPerRow: assets.atlasWidth * 4, rowsPerImage: assets.atlasHeight },
          [assets.atlasWidth, assets.atlasHeight, 1],
        );
      }
    }

    this.lutBuf = gpu.createBuffer({
      size: assets.lut.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    gpu.queue.writeBuffer(this.lutBuf, 0, assets.lut);

    this.uniformBuf = gpu.createBuffer({
      size: 96,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });

    const sampler = gpu.createSampler({ minFilter: "linear", magFilter: "linear", mipmapFilter: "nearest" });
    const bgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float", viewDimension: "2d-array" } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: "filtering" } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "read-only-storage" } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "uniform" } },
      ],
    });
    this.pipeline = gpu.createRenderPipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [bgl] }),
      vertex: { module: mod, entryPoint: "vs_main" },
      fragment: { module: mod, entryPoint: "fs_main", targets: [{ format: targetFormat }] },
      primitive: { topology: "triangle-list" },
    });
    this.bindGroup = gpu.createBindGroup({
      layout: bgl,
      entries: [
        { binding: 0, resource: this.atlasTex.createView({ dimension: "2d-array" }) },
        { binding: 1, resource: sampler },
        { binding: 2, resource: { buffer: this.lutBuf } },
        { binding: 3, resource: { buffer: this.uniformBuf } },
      ],
    });
  }

  public render(targetView: GPUTextureView, tone: SolarToneProfile, pulse: number): void {
    if (this.disposed) return;
    const v = this.uniformView;
    v.setFloat32(0, tone.bgRgb[0], true);
    v.setFloat32(4, tone.bgRgb[1], true);
    v.setFloat32(8, tone.bgRgb[2], true);
    v.setFloat32(12, pulse, true);

    v.setFloat32(16, tone.fgRgb[0], true);
    v.setFloat32(20, tone.fgRgb[1], true);
    v.setFloat32(24, tone.fgRgb[2], true);
    v.setFloat32(28, tone.fiberStrength, true);

    v.setUint32(32, SCREEN_COLS, true);
    v.setUint32(36, SCREEN_ROWS, true);
    v.setUint32(40, Math.floor((SCREEN_COLS - GENESIS_CURSOR_TEXT.length) / 2), true);
    v.setUint32(44, Math.floor(SCREEN_ROWS / 2), true);

    for (let i = 0; i < 12; i += 1) {
      v.setUint32(48 + i * 4, this.glyphIds[i] ?? 0xffffffff, true);
    }

    this.gpu.queue.writeBuffer(this.uniformBuf, 0, this.uniformStaging);
    const encoder = this.gpu.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: targetView,
          clearValue: { r: tone.bgRgb[0], g: tone.bgRgb[1], b: tone.bgRgb[2], a: 1 },
          loadOp: "clear",
          storeOp: "store",
        },
      ],
    });
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.bindGroup);
    pass.draw(3);
    pass.end();
    this.gpu.queue.submit([encoder.finish()]);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.atlasTex.destroy();
    this.lutBuf.destroy();
    this.uniformBuf.destroy();
  }
}

export interface SilentGenesisOptions {
  readonly initialJdUt?: number;
  readonly observerLatDeg?: number;
  readonly observerLonDeg?: number;
  readonly explicitSolarAltDeg?: number;
}

/**
 * Zero-pollution Silent Genesis Finite State Machine:
 * - DORMANT: Pure Xuan paper / obsidian void driven by real astronomical solar altitude + 1Hz `0x0000: .` cursor.
 * - IGNITING: Triggered by first pointer micro-motion or keystroke; synchronously unlocks AudioContext and unfolds
 *   VM 0x0000 fetch -> FDTD cavity fundamental -> Radiance Cascades global bounce -> 24-Solar-Term cosmic config over 4.8s.
 * - ACTIVE: Full steady-state instrumentation.
 */
export class SilentGenesisFSM {
  public readonly tone: SolarToneProfile;
  private phase: GenesisPhase = "DORMANT";
  private ignitedAtMs = 0;
  private triggeredFetch = false;
  private triggeredFundamental = false;
  private appliedSolarTermConfig = false;
  private detachListenersFn: (() => void) | null = null;
  private gpuRenderer: DormantWebGpuRenderer | null = null;

  public constructor(options: SilentGenesisOptions = {}) {
    if (options.explicitSolarAltDeg !== undefined) {
      this.tone = computeSolarTone(options.explicitSolarAltDeg);
    } else {
      const coords =
        options.observerLatDeg !== undefined && options.observerLonDeg !== undefined
          ? { latDeg: options.observerLatDeg, lonDeg: options.observerLonDeg }
          : inferObserverCoords();
      const jdUt = options.initialJdUt ?? currentUtcToJd();
      const altDeg = solarAltitudeDeg(jdUt, coords.latDeg, coords.lonDeg);
      this.tone = computeSolarTone(altDeg);
    }
  }

  public get currentPhase(): GenesisPhase {
    return this.phase;
  }

  public async initWebGpuRenderer(
    gpu: GPUDevice,
    assets: OpticsAssetData,
    targetFormat: GPUTextureFormat,
  ): Promise<void> {
    this.gpuRenderer?.dispose();
    this.gpuRenderer = await DormantWebGpuRenderer.create(gpu, assets, targetFormat);
  }

  /**
   * Transition DORMANT -> IGNITING on the user's first pointer micro-motion or keystroke.
   * Synchronously executes `onUnlockAudio()` inside the user gesture call stack.
   */
  public awaken(nowMs: number, onUnlockAudio?: () => void): boolean {
    if (this.phase !== "DORMANT") return false;
    onUnlockAudio?.();
    this.phase = "IGNITING";
    this.ignitedAtMs = nowMs;
    this.detachListenersFn?.();
    this.detachListenersFn = null;
    return true;
  }

  /** Immediately jump to ACTIVE steady-state (used by cold-boot Polyglot drop restore). */
  public skipToActive(): void {
    this.phase = "ACTIVE";
    this.triggeredFetch = true;
    this.triggeredFundamental = true;
    this.appliedSolarTermConfig = true;
    this.detachListenersFn?.();
    this.detachListenersFn = null;
    this.gpuRenderer?.dispose();
    this.gpuRenderer = null;
  }

  /** Attach one-shot awakening listeners to window/canvas with clean automatic detachment. */
  public attachWakeListeners(
    target: EventTarget,
    onUnlockAudio?: () => void,
    onAwakened?: () => void,
  ): () => void {
    this.detachListenersFn?.();
    const handler = () => {
      const changed = this.awaken(performance.now(), onUnlockAudio);
      if (changed) {
        onAwakened?.();
      }
    };
    const events = ["pointermove", "pointerdown", "keydown", "wheel", "touchstart"] as const;
    for (const ev of events) {
      target.addEventListener(ev, handler, { passive: true });
    }
    const detach = () => {
      for (const ev of events) {
        target.removeEventListener(ev, handler);
      }
    };
    this.detachListenersFn = detach;
    return detach;
  }

  /** Evaluate causal physical envelope at `nowMs`. Pure monotonic progression over 4.8 seconds. */
  public update(nowMs: number): GenesisEnvelope {
    const pulse = 0.5 + 0.5 * Math.cos(2 * Math.PI * (nowMs * 0.001));

    if (this.phase === "DORMANT") {
      return {
        phase: "DORMANT",
        elapsedSec: 0,
        progress: 0,
        cursorPulse: pulse,
        vmCyclesBudget: 0,
        shouldTriggerFirstFetchPulse: false,
        shouldTriggerFundamental: false,
        acousticGainFactor: 0,
        opticsExposureScale: 0,
        opticsBounceGain: 0,
        shouldApplySolarTermConfig: false,
        scaleReveal: 0,
      };
    }

    if (this.phase === "ACTIVE") {
      return {
        phase: "ACTIVE",
        elapsedSec: GENESIS_DURATION_SEC,
        progress: 1,
        cursorPulse: pulse,
        vmCyclesBudget: 2048,
        shouldTriggerFirstFetchPulse: false,
        shouldTriggerFundamental: false,
        acousticGainFactor: 1,
        opticsExposureScale: 1,
        opticsBounceGain: 1,
        shouldApplySolarTermConfig: false,
        scaleReveal: 1,
      };
    }

    const elapsedSec = Math.max(0, (nowMs - this.ignitedAtMs) / 1000);
    const progress = clamp01(elapsedSec / GENESIS_DURATION_SEC);

    let shouldTriggerFirstFetchPulse = false;
    if (!this.triggeredFetch) {
      this.triggeredFetch = true;
      shouldTriggerFirstFetchPulse = true;
    }

    // Frame 0 shoots the exact 1-cycle fetch pulse from 0x0000; subsequent frames
    // ramp smoothly across Phase 1 (0..0.8s) so boot init completes well inside 0.2s.
    const vmRamp = smoothstep(0.02, 0.5, elapsedSec);
    const vmCyclesBudget = shouldTriggerFirstFetchPulse
      ? 1
      : Math.max(1024, Math.round(1024 + 1024 * vmRamp));

    let shouldTriggerFundamental = false;
    if (elapsedSec >= 0.8 && !this.triggeredFundamental) {
      this.triggeredFundamental = true;
      shouldTriggerFundamental = true;
    }

    let shouldApplySolarTermConfig = false;
    if (elapsedSec >= 3.0 && !this.appliedSolarTermConfig) {
      this.appliedSolarTermConfig = true;
      shouldApplySolarTermConfig = true;
    }

    const acousticGainFactor = smoothstep(0.8, 2.0, elapsedSec);
    const opticsExposureScale = 0.06 + 0.94 * smoothstep(1.6, 3.4, elapsedSec);
    const opticsBounceGain = smoothstep(1.8, 3.4, elapsedSec);
    const scaleReveal = smoothstep(3.0, 4.8, elapsedSec);

    if (elapsedSec >= GENESIS_DURATION_SEC) {
      this.phase = "ACTIVE";
      this.gpuRenderer?.dispose();
      this.gpuRenderer = null;
    }

    return {
      phase: this.phase,
      elapsedSec,
      progress,
      cursorPulse: pulse,
      vmCyclesBudget,
      shouldTriggerFirstFetchPulse,
      shouldTriggerFundamental,
      acousticGainFactor,
      opticsExposureScale,
      opticsBounceGain,
      shouldApplySolarTermConfig,
      scaleReveal,
    };
  }

  public renderDormantWebGpu(targetView: GPUTextureView, nowMs: number): void {
    const pulse = 0.5 + 0.5 * Math.cos(2 * Math.PI * (nowMs * 0.001));
    this.gpuRenderer?.render(targetView, this.tone, pulse);
  }

  /** Populate WebGL2 glyph cell matrix for the dormant 1Hz `0x0000: .` cursor. */
  public populateDormantCells(
    outCells: Uint32Array,
    resolveGlyph: (codepoint: number) => number,
    nowMs: number,
  ): void {
    const blankGlyph = resolveGlyph(0x20);
    for (let i = 0; i < SCREEN_COLS * SCREEN_ROWS; i += 1) {
      const base = i * 4;
      outCells[base + 0] = blankGlyph;
      outCells[base + 1] = 0;
      outCells[base + 2] = 0;
      outCells[base + 3] = 0;
    }
    const pulseOn = Math.cos(2 * Math.PI * (nowMs * 0.001)) >= -0.15;
    const x0 = Math.floor((SCREEN_COLS - GENESIS_CURSOR_TEXT.length) / 2);
    const y = Math.floor(SCREEN_ROWS / 2);
    for (let k = 0; k < GENESIS_CURSOR_TEXT.length; k += 1) {
      if (k === GENESIS_CURSOR_TEXT.length - 1 && !pulseOn) continue;
      const base = (y * SCREEN_COLS + x0 + k) * 4;
      outCells[base + 0] = resolveGlyph(GENESIS_CURSOR_TEXT.charCodeAt(k));
    }
  }

  public dispose(): void {
    this.detachListenersFn?.();
    this.detachListenersFn = null;
    this.gpuRenderer?.dispose();
    this.gpuRenderer = null;
  }
}

import {
  type FdtdRootSource,
  FormalLangError,
  FormalSession,
  type TianYuanSolveResult,
  formatComplex,
  formatExecutionSummary,
} from "@tianyuan/formal-lang";
import { decodeGlyphLut, type OpticsAssetData, type OpticsOverlayResources } from "@tianyuan/gpu-optics";
import {
  SCREEN_COLS,
  SCREEN_ROWS,
  SpatialMaterial,
  packSpatialWallWord,
} from "@tianyuan/shared-abi";
import type { Tianyuan16 } from "@tianyuan/vm-tianyuan16";
import brailleScopeWgsl from "./braille_scope.wgsl?raw";

export type InstrumentMode = 1 | 2 | 3 | 4;
export type DissectTool = "inspect" | "wall_add" | "wall_carve" | "scalpel";

export interface HudTelemetrySnapshot {
  readonly mode: InstrumentMode;
  readonly cursorX: number;
  readonly cursorY: number;
  readonly inspectAddr: number;
  readonly termAnimRows: number;
  readonly latestHudGpuMs: number;
  readonly terminalHistory: readonly string[];
  readonly terminalInput: string;
  readonly activeTool: DissectTool;
  readonly scope2Source: 0 | 1 | 2;
  readonly disasmBase: number;
}

export type HostCommandName =
  | "cam on"
  | "cam off"
  | "cam toggle"
  | "mic on"
  | "mic off"
  | "mic toggle"
  | "edge status"
  | "nca song"
  | "nca stele"
  | "nca taiji"
  | "nca cut"
  | "scale macro"
  | "scale meso"
  | "scale micro"
  | "scale planck"
  | "yin"
  | "yang"
  | "toggle polarity"
  | "toggle pause"
  | "rewind"
  | "export txt"
  | "export png"
  | "export svg"
  | "export print";

export interface HudCallbacks {
  readonly onModeChanged?: (mode: InstrumentMode) => void;
  readonly onNcaExcisePoint?: (cellX: number, cellY: number) => void;
  readonly onNcaExciseHalf?: () => void;
  readonly onWallsMutated?: () => void;
  readonly onTianYuanSolved?: (result: TianYuanSolveResult) => void;
  readonly onFdtdSources?: (sources: readonly FdtdRootSource[]) => void;
  readonly onMmioWritten?: (address: number, word: number, regName: string) => void;
  readonly onHostCommand?: (cmd: HostCommandName) => void;
  readonly onExportPolyglot?: (format: "txt" | "png" | "svg" | "print") => void;
}

export interface HudFrameInput {
  readonly encoder: GPUCommandEncoder;
  readonly resources: OpticsOverlayResources;
  readonly vm: Tianyuan16;
  readonly log10Scale: number;
  readonly so4WSlice: number;
  readonly mpmWeight: number;
  readonly tdseWeight: number;
  readonly mpmFieldView: GPUTextureView;
  readonly mpmMaterialView: GPUTextureView;
  readonly tdsePsiBuffer: GPUBuffer;
  readonly audioPcmMono: Float32Array;
  readonly frameIndex: number;
  readonly dtSec: number;
  readonly paused: boolean;
  readonly onTogglePause: (paused: boolean) => void;
  readonly remoteCursors?: readonly { readonly x: number; readonly y: number }[];
}

interface HitRegion {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly action: () => void;
}

interface TerminalLine {
  readonly text: string;
  readonly style: number;
}

const TOTAL_CELLS = SCREEN_COLS * SCREEN_ROWS;
const HUD_UNIFORM_BYTES = 80;
const SCOPE_STATE_BYTES = 1168;
const HUD_CELLS_BYTES = TOTAL_CELLS * 4;

const STYLE_INK = 3;
const STYLE_CINNABAR = 4;
const STYLE_AZURITE = 5;
const STYLE_GOLD = 6;

const DISSECT_PANEL_X0 = 172;


function buildCodepointResolver(lutBuffer: ArrayBuffer): Uint32Array {
  const { records } = decodeGlyphLut(lutBuffer);
  const table = new Uint32Array(65536);
  table.fill(0xffffffff);
  for (const rec of records) {
    if (rec.codepoint >= 0 && rec.codepoint < 65536) {
      // Layer 1 (ASCII, Box Drawing, Braille) & Layer 2 (Songti Hanzi) have priority
      const existing = table[rec.codepoint]!;
      if (existing === 0xffffffff || rec.layer === 1 || rec.layer === 2) {
        table[rec.codepoint] = rec.glyphId;
      }
    }
  }
  // Safe mappings for common mathematical/command symbols outside the 512 Songti set
  const asciiFallback: readonly (readonly [number, number])[] = [
    [0x03bb, 0x5c], // λ -> \
    [0x2192, 0x3e], // → -> >
    [0x25cf, 0x2a], // ● -> *
    [0x25b6, 0x3e], // ▶ -> >
    [0x25bc, 0x76], // ▼ -> v
    [0x25b2, 0x5e], // ▲ -> ^
    [0x25c6, 0x2a], // ◆ -> *
    [0x00b7, 0x2e], // · -> .
    [0x3000, 0x20], // fullwidth space -> space
    [0xff1e, 0x3e], // ＞ -> >
    [0xff1a, 0x3a], // ： -> :
    [0x3010, 0x5b], // 【 -> [
    [0x3011, 0x5d], // 】 -> ]
    [0xff08, 0x28], // （ -> (
    [0xff09, 0x29], // ） -> )
    [0x256d, 0x250c],
    [0x256e, 0x2510],
    [0x2570, 0x2514],
    [0x256f, 0x2518],
  ];
  for (const [cp, target] of asciiFallback) {
    if (table[cp] === 0xffffffff && table[target] !== 0xffffffff) {
      table[cp] = table[target]!;
    }
  }
  return table;
}

/**
 * Pure GPU Character-Matrix 4-Mode Scientific Instrument HUD & Braille Scope Controller.
 * Zero DOM widgets: renders all rulers, double-line Song borders, 4 live 60 FPS Braille
 * oscilloscopes, bare-metal memory/disassembly debugger, and formal calculus terminal
 * inside WebGPU `quantized` + `wear` buffers.
 */
export class InstrumentHUD {
  private readonly gpu: GPUDevice;
  private readonly codepoints: Uint32Array;
  private readonly vm: Tianyuan16;
  private readonly callbacks: HudCallbacks;

  private readonly hudUniformBuf: GPUBuffer;
  private readonly scopeStateBuf: GPUBuffer;
  private readonly hudCellsBuf: GPUBuffer;

  private readonly composePipeline: GPUComputePipeline;
  private readonly composeBgl: GPUBindGroupLayout;

  private composeGroup: GPUBindGroup | null = null;
  private cachedComposeKey: readonly unknown[] = [];

  private readonly querySet: GPUQuerySet | null;
  private readonly queryResolveBuf: GPUBuffer | null;
  private readonly queryReadbackBuf: GPUBuffer | null;
  private queryInFlight = false;
  private latestHudGpuMs = 0;

  // Zero-alloc per-frame CPU staging buffers
  private readonly hudCells = new Uint32Array(TOTAL_CELLS);
  private readonly hudUniformStaging = new ArrayBuffer(HUD_UNIFORM_BYTES);
  private readonly hudUniformView = new DataView(this.hudUniformStaging);
  private readonly hitRegions: HitRegion[] = [];
  private readonly disasmLinesCache: {
    base: number;
    pc: number;
    lines: { addr: number; text: string }[];
    lastSyncCycle: number;
  } = { base: 0, pc: 0, lines: [], lastSyncCycle: -1 };

  private mode: InstrumentMode = 1;
  private scope2Source: 0 | 1 | 2 = 0;
  private cursorX = 128;
  private cursorY = 64;
  private inspectAddr = 0x4458;
  private inspectLocked = false;
  private selectedBit = 0;
  private activeTool: DissectTool = "inspect";
  private hexEditActive = false;
  private hexEditBuffer = "";
  private disasmScrollBase = 0;

  private termAnimFloat = 0.0;
  private termInput = "";
  private readonly termHistory: TerminalLine[] = [
    { text: "TIANYUAN-16 REPL | CLICK TOP PILLS [SONG/STELE/CUT/LAM/SOLVE/YIN/BH/INK/TDSE/EXP] OR TYPE help", style: STYLE_AZURITE },
  ];
  private readonly commandHistory: string[] = [];
  private commandHistoryIdx = -1;


  public readonly session: FormalSession;
  private disposed = false;

  public static async create(
    gpu: GPUDevice,
    assets: OpticsAssetData,
    vm: Tianyuan16,
    hasTimestampQuery: boolean,
    callbacks: HudCallbacks = {},
  ): Promise<InstrumentHUD> {
    const mod = gpu.createShaderModule({ code: brailleScopeWgsl, label: "braille_scope.wgsl" });
    const info = await mod.getCompilationInfo();
    const errs = info.messages.filter((m) => m.type === "error");
    if (errs.length > 0) {
      throw new Error(`braille_scope.wgsl compilation failed:\n${errs.map((m) => m.message).join("\n")}`);
    }
    return new InstrumentHUD(gpu, mod, assets, vm, hasTimestampQuery, callbacks);
  }

  private constructor(
    gpu: GPUDevice,
    mod: GPUShaderModule,
    assets: OpticsAssetData,
    vm: Tianyuan16,
    hasTimestampQuery: boolean,
    callbacks: HudCallbacks,
  ) {
    this.gpu = gpu;
    this.vm = vm;
    this.callbacks = callbacks;
    this.codepoints = buildCodepointResolver(assets.lut);

    this.hudUniformBuf = gpu.createBuffer({
      size: HUD_UNIFORM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.scopeStateBuf = gpu.createBuffer({
      size: SCOPE_STATE_BYTES,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.hudCellsBuf = gpu.createBuffer({
      size: HUD_CELLS_BYTES,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });

    this.composeBgl = gpu.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
        { binding: 8, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 9, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 10, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 11, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
      ],
    });
    this.composePipeline = gpu.createComputePipeline({
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [this.composeBgl] }),
      compute: { module: mod, entryPoint: "hud_compose_cells" },
    });

    this.querySet = hasTimestampQuery ? gpu.createQuerySet({ type: "timestamp", count: 4 }) : null;
    this.queryResolveBuf =
      this.querySet === null
        ? null
        : gpu.createBuffer({ size: 32, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
    this.queryReadbackBuf =
      this.querySet === null
        ? null
        : gpu.createBuffer({ size: 32, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });

    this.session = new FormalSession({
      vm: this.vm,
      onTianYuanSolved: (result) => {
        this.callbacks.onTianYuanSolved?.(result);
      },
      onFdtdSources: (sources) => {
        this.callbacks.onFdtdSources?.(sources);
      },
      onMmioWritten: (address, word, regName) => {
        this.callbacks.onMmioWritten?.(address, word, regName);
      },
      onLambdaEvaluated: () => {
        // Round 14: the lambda trace is typeset by the depth tools' MSDF layer.
      },
      onAsmPatched: () => {
        this.disasmLinesCache.lastSyncCycle = -1;
      },
    });
  }

  public get currentMode(): InstrumentMode {
    return this.mode;
  }

  public setMode(next: InstrumentMode): void {
    if (this.mode === next) return;
    this.mode = next;
    if (next !== 3) {
      this.hexEditActive = false;
      this.hexEditBuffer = "";
    }
    this.callbacks.onModeChanged?.(next);
  }

  public cycleScope2Source(): void {
    this.scope2Source = ((this.scope2Source + 1) % 3) as 0 | 1 | 2;
  }

  public setDissectTool(tool: DissectTool): void {
    this.activeTool = tool;
  }

  public setCursorCell(x: number, y: number): void {
    const cx = Math.max(0, Math.min(SCREEN_COLS - 1, Math.floor(x)));
    const cy = Math.max(0, Math.min(SCREEN_ROWS - 1, Math.floor(y)));
    this.cursorX = cx;
    this.cursorY = cy;
    if (this.mode === 3 && !this.inspectLocked && cx < DISSECT_PANEL_X0) {
      this.inspectAddr = ((cy & 0x7f) << 8) | (cx & 0xff);
    }
  }

  public snapshot(): HudTelemetrySnapshot {
    return {
      mode: this.mode,
      cursorX: this.cursorX,
      cursorY: this.cursorY,
      inspectAddr: this.inspectAddr,
      termAnimRows: Math.round(this.termAnimFloat),
      latestHudGpuMs: this.latestHudGpuMs,
      terminalHistory: this.termHistory.map((t) => t.text),
      terminalInput: this.termInput,
      activeTool: this.activeTool,
      scope2Source: this.scope2Source,
      disasmBase: this.disasmScrollBase,
    };
  }

  public setTerminalInput(text: string, _composition = ""): void {
    this.termInput = text;
  }

  public pushTerminalLine(text: string, style = STYLE_INK): void {
    this.termHistory.push({ text, style });
    if (this.termHistory.length > 64) {
      this.termHistory.shift();
    }
  }

  public submitTerminalCommand(rawText: string): void {
    const trimmed = rawText.trim();
    this.termInput = "";
    if (trimmed.length === 0) return;

    this.commandHistory.push(trimmed);
    this.commandHistoryIdx = this.commandHistory.length;
    this.pushTerminalLine(`> ${trimmed}`, STYLE_GOLD);

    if (trimmed === "clear" || trimmed === "cls") {
      this.termHistory.length = 0;
      return;
    }

    const lower = trimmed.toLowerCase();
    if (lower === "help" || lower === "?") {
      this.pushTerminalLine("MATH : solve x^4-1=0 | let f = \\x.x | fact 5 | set SCALE_LOG10 -5.5 | set ASEMIC_ENTROPY 0.85", STYLE_AZURITE);
      this.pushTerminalLine("WORLD: nca song/stele/taiji/cut | scale macro/meso/micro/planck | yin/yang | pause | rewind", STYLE_AZURITE);
      this.pushTerminalLine("HOST : cam on/off | mic on/off | edge status | export txt/png/svg/print | Esc=ExitMode4", STYLE_AZURITE);
      return;
    }
    if (lower === "demo lambda") {
      this.submitTerminalCommand("let fact = Y (\\f.\\n. if (iszero n) then 1 else (mul n (f (pred n))))");
      this.submitTerminalCommand("fact 5");
      return;
    }
    if (lower === "demo solve") {
      this.submitTerminalCommand("solve x^4 - 1 = 0");
      return;
    }
    if (lower === "demo asm") {
      this.submitTerminalCommand("set SO4_W_SLICE 0.48");
      this.submitTerminalCommand("set ASEMIC_ENTROPY 0.72");
      return;
    }
    if (lower === "export") {
      this.callbacks.onHostCommand?.("export txt");
      return;
    }
    if (lower === "pause") {
      this.callbacks.onHostCommand?.("toggle pause");
      return;
    }
    if (lower === "rewind") {
      this.callbacks.onHostCommand?.("rewind");
      return;
    }
    if (lower === "cam" || lower === "mic") {
      this.callbacks.onHostCommand?.(lower === "cam" ? "cam toggle" : "mic toggle");
      return;
    }
    if (
      lower === "cam on" ||
      lower === "cam off" ||
      lower === "cam toggle" ||
      lower === "mic on" ||
      lower === "mic off" ||
      lower === "mic toggle" ||
      lower === "edge status" ||
      lower === "nca song" ||
      lower === "nca stele" ||
      lower === "nca taiji" ||
      lower === "nca cut" ||
      lower === "scale macro" ||
      lower === "scale meso" ||
      lower === "scale micro" ||
      lower === "scale planck" ||
      lower === "yin" ||
      lower === "yang" ||
      lower === "toggle polarity" ||
      lower === "toggle pause" ||
      lower === "rewind" ||
      lower === "export txt" ||
      lower === "export png" ||
      lower === "export svg" ||
      lower === "export print"
    ) {
      this.callbacks.onHostCommand?.(lower);
      return;
    }

    try {
      const records = this.session.execute(trimmed);
      const summary = formatExecutionSummary(records);
      for (const line of summary) {
        this.pushTerminalLine(line, STYLE_INK);
      }
    } catch (err) {
      if (err instanceof FormalLangError) {
        const lines = err.diagnostic.formatted.split("\n");
        for (const l of lines) {
          this.pushTerminalLine(l, STYLE_CINNABAR);
        }
      } else {
        this.pushTerminalLine(err instanceof Error ? err.message : String(err), STYLE_CINNABAR);
      }
    }
  }

  public navigateHistory(direction: -1 | 1): string {
    if (this.commandHistory.length === 0) return this.termInput;
    if (this.commandHistoryIdx < 0) this.commandHistoryIdx = this.commandHistory.length;
    this.commandHistoryIdx = Math.max(
      0,
      Math.min(this.commandHistory.length, this.commandHistoryIdx + direction),
    );
    const entry = this.commandHistory[this.commandHistoryIdx] ?? "";
    this.termInput = entry;
    return entry;
  }

  public handleMode3Key(key: string): boolean {
    if (this.mode !== 3) return false;
    if (this.hexEditActive) {
      if (key === "Escape") {
        this.hexEditActive = false;
        this.hexEditBuffer = "";
        return true;
      }
      if (key === "Backspace") {
        this.hexEditBuffer = this.hexEditBuffer.slice(0, -1);
        return true;
      }
      if (key === "Enter") {
        if (this.hexEditBuffer.length > 0) {
          const val = Number.parseInt(this.hexEditBuffer, 16) & 0xffff;
          this.vm.patchWord(this.inspectAddr, val);
          this.disasmLinesCache.lastSyncCycle = -1;
        }
        this.hexEditActive = false;
        this.hexEditBuffer = "";
        return true;
      }
      const upper = key.toUpperCase();
      if (upper.length === 1 && "0123456789ABCDEF".includes(upper)) {
        if (this.hexEditBuffer.length < 4) {
          this.hexEditBuffer += upper;
        }
        return true;
      }
      return false;
    }

    const upper = key.toUpperCase();
    if (upper === "H") {
      this.hexEditActive = true;
      this.hexEditBuffer = "";
      return true;
    }
    if (upper === "B") {
      this.vm.toggleBreakpoint(this.inspectAddr);
      return true;
    }
    if (upper === "G") {
      this.vm.triggerCrackleFault(this.inspectAddr);
      return true;
    }
    if (upper === "S") {
      this.vm.saveCheckpoint(0);
      return true;
    }
    if (upper === "R") {
      this.vm.rollbackCheckpoint(0);
      return true;
    }
    if (key === "ArrowUp") {
      this.disasmScrollBase = Math.max(0, this.disasmScrollBase - 4);
      return true;
    }
    if (key === "ArrowDown") {
      this.disasmScrollBase = Math.min(0x1f80, this.disasmScrollBase + 4);
      return true;
    }
    return false;
  }

  public handlePointerDown(
    cellX: number,
    cellY: number,
    paused: boolean,
    onTogglePause: (paused: boolean) => void,
  ): boolean {
    const cx = Math.max(0, Math.min(SCREEN_COLS - 1, Math.floor(cellX)));
    const cy = Math.max(0, Math.min(SCREEN_ROWS - 1, Math.floor(cellY)));
    this.cursorX = cx;
    this.cursorY = cy;

    if (this.mode === 2) {
      if (cx >= 220 && cx <= 253 && cy >= 13 && cy <= 23) {
        this.cycleScope2Source();
        return true;
      }
      return false;
    }

    if (this.mode === 3) {
      // Check Mode 3 surgical hit-regions on right panel first
      if (cx >= DISSECT_PANEL_X0) {
        for (const region of this.hitRegions) {
          if (cx >= region.x0 && cx <= region.x1 && cy >= region.y0 && cy <= region.y1) {
            region.action();
            return true;
          }
        }
        return true;
      }

      // Left-side memory matrix interaction according to active surgical tool
      const addr = ((cy & 0x7f) << 8) | (cx & 0xff);
      if (this.activeTool === "inspect") {
        if (this.inspectLocked && this.inspectAddr === addr) {
          this.inspectLocked = false;
        } else {
          this.inspectAddr = addr;
          this.inspectLocked = true;
        }
        return true;
      }
      if (this.activeTool === "wall_add" || this.activeTool === "wall_carve") {
        if (cy >= 48 && cy <= 95) {
          const word =
            this.activeTool === "wall_add"
              ? packSpatialWallWord(220, SpatialMaterial.PINE_SOOT_INK, false, 0)
              : 0;
          this.vm.patchWord(addr, word);
          this.callbacks.onWallsMutated?.();
        }
        return true;
      }
      if (this.activeTool === "scalpel") {
        this.callbacks.onNcaExcisePoint?.(cx, cy);
        return true;
      }
      void paused;
      void onTogglePause;
      return true;
    }

    if (this.mode === 4) {
      for (const region of this.hitRegions) {
        if (cx >= region.x0 && cx <= region.x1 && cy >= region.y0 && cy <= region.y1) {
          region.action();
          return true;
        }
      }
    }

    return false;
  }

  public handlePointerDrag(cellX: number, cellY: number): boolean {
    if (this.mode !== 3) return false;
    const cx = Math.max(0, Math.min(DISSECT_PANEL_X0 - 1, Math.floor(cellX)));
    const cy = Math.max(0, Math.min(SCREEN_ROWS - 1, Math.floor(cellY)));
    if (this.activeTool === "wall_add" || this.activeTool === "wall_carve") {
      if (cy >= 48 && cy <= 95) {
        const addr = ((cy & 0x7f) << 8) | (cx & 0xff);
        const word =
          this.activeTool === "wall_add"
            ? packSpatialWallWord(220, SpatialMaterial.PINE_SOOT_INK, false, 0)
            : 0;
        this.vm.patchWord(addr, word);
        this.callbacks.onWallsMutated?.();
      }
      return true;
    }
    if (this.activeTool === "scalpel") {
      this.callbacks.onNcaExcisePoint?.(cx, cy);
      return true;
    }
    return false;
  }

  private resolveGlyph(codepoint: number): number {
    if (codepoint >= 0 && codepoint < 65536) {
      const g = this.codepoints[codepoint]!;
      if (g !== 0xffffffff) return g;
    }
    return this.codepoints[0x3f] ?? 16; // '?' fallback
  }

  private clearHudCells(): void {
    this.hudCells.fill(0x0000ffff);
    this.hitRegions.length = 0;
  }

  private putCell(x: number, y: number, codepoint: number, style = STYLE_INK): void {
    if (x < 0 || x >= SCREEN_COLS || y < 0 || y >= SCREEN_ROWS) return;
    const glyphId = this.resolveGlyph(codepoint) & 0xffff;
    this.hudCells[y * SCREEN_COLS + x] = ((style & 0xff) << 16) | glyphId;
  }

  private ensureComposeGroup(frame: HudFrameInput): GPUBindGroup {
    const r = frame.resources;
    const composeChanged =
      this.composeGroup === null ||
      this.cachedComposeKey[0] !== r.quantizedBuf ||
      this.cachedComposeKey[1] !== r.wearBuf;
    if (composeChanged) {
      this.cachedComposeKey = [r.quantizedBuf, r.wearBuf];
      this.composeGroup = this.gpu.createBindGroup({
        layout: this.composeBgl,
        entries: [
          { binding: 0, resource: { buffer: this.hudUniformBuf } },
          { binding: 8, resource: { buffer: this.scopeStateBuf } },
          { binding: 9, resource: { buffer: this.hudCellsBuf } },
          { binding: 10, resource: { buffer: r.quantizedBuf } },
          { binding: 11, resource: { buffer: r.wearBuf } },
        ],
      });
    }
    return this.composeGroup!;
  }

  public encodeAfterVmOverlay(frame: HudFrameInput): void {
    if (this.disposed) return;

    // Smoothly animate bottom terminal height (0 <-> 8 rows)
    const targetRows = this.mode === 4 ? 8.0 : 0.0;
    const alpha = 1.0 - Math.exp(-16.0 * Math.max(0.001, Math.min(0.1, frame.dtSec)));
    this.termAnimFloat += (targetRows - this.termAnimFloat) * alpha;
    if (Math.abs(targetRows - this.termAnimFloat) < 0.08) {
      this.termAnimFloat = targetRows;
    }

    // Round 14: Modes 2/3/4 are deep tools typeset at device resolution on the
    // editorial MSDF layer. They no longer write panel text into the world
    // character matrix, and no `hud_compose_cells` pass runs for them.
    if (this.mode === 2 || this.mode === 3 || this.mode === 4) {
      this.latestHudGpuMs = 0;
      return;
    }

    // Mode 1 [OBSERVE]: 0% occlusion, zero GPU work when terminal animation has collapsed
    const hasRemoteCursors = frame.remoteCursors !== undefined && frame.remoteCursors.length > 0;
    if (this.mode === 1 && Math.round(this.termAnimFloat) === 0 && !hasRemoteCursors) {
      this.latestHudGpuMs = 0;
      return;
    }

    this.clearHudCells();
    if (hasRemoteCursors) {
      for (const rc of frame.remoteCursors!) {
        this.putCell(rc.x, rc.y, 0x253c, STYLE_CINNABAR);
      }
    }

    // Write HudUniform (80 bytes). After the Round 14 split this path only ever
    // composites Mode 1 world cursors; the deep tools never reach it.
    const v = this.hudUniformView;
    const activeModeForShader = Math.round(this.termAnimFloat) > 0 ? 4 : 1;
    v.setUint32(0, SCREEN_COLS, true);
    v.setUint32(4, SCREEN_ROWS, true);
    v.setUint32(8, activeModeForShader, true);
    v.setUint32(12, this.scope2Source, true);

    v.setUint32(16, this.cursorX, true);
    v.setUint32(20, this.cursorY, true);
    v.setUint32(24, frame.vm.handle.pc & 0x7fff, true);
    v.setUint32(28, frame.frameIndex >>> 0, true);

    v.setUint32(32, Math.round(this.termAnimFloat), true);
    v.setUint32(36, this.selectedBit, true);
    v.setUint32(40, frame.paused ? 1 : 0, true);
    v.setUint32(44, frame.vm.handle.breakpointCount, true);

    v.setFloat32(48, frame.log10Scale, true);
    v.setFloat32(52, frame.so4WSlice, true);
    v.setFloat32(56, frame.mpmWeight, true);
    v.setFloat32(60, frame.tdseWeight, true);

    v.setUint32(64, 221, true);
    v.setUint32(68, 32, true);
    v.setUint32(72, 0, true);
    v.setUint32(76, 0, true);

    this.gpu.queue.writeBuffer(this.hudUniformBuf, 0, this.hudUniformStaging);
    this.gpu.queue.writeBuffer(this.hudCellsBuf, 0, this.hudCells);

    const composeGroup = this.ensureComposeGroup(frame);
    const useTs =
      this.querySet !== null &&
      this.queryResolveBuf !== null &&
      this.queryReadbackBuf !== null &&
      !this.queryInFlight;

    const pCompose = frame.encoder.beginComputePass(
      useTs
        ? {
            timestampWrites: {
              querySet: this.querySet!,
              beginningOfPassWriteIndex: 0,
              endOfPassWriteIndex: 1,
            },
          }
          : {},
    );
    pCompose.setPipeline(this.composePipeline);
    pCompose.setBindGroup(0, composeGroup);
    pCompose.dispatchWorkgroups(SCREEN_COLS / 8, SCREEN_ROWS / 8);
    pCompose.end();

    if (useTs) {
      frame.encoder.resolveQuerySet(this.querySet!, 0, 2, this.queryResolveBuf!, 0);
      frame.encoder.copyBufferToBuffer(this.queryResolveBuf!, 0, this.queryReadbackBuf!, 0, 16);
      this.queryInFlight = true;
      void this.pollHudTimestamps(2);
    }
  }

  private async pollHudTimestamps(count: number): Promise<void> {
    if (this.queryReadbackBuf === null || this.disposed) {
      this.queryInFlight = false;
      return;
    }
    try {
      await this.gpu.queue.onSubmittedWorkDone();
      if (this.disposed) return;
      await this.queryReadbackBuf.mapAsync(GPUMapMode.READ);
      const ticks = new BigUint64Array(this.queryReadbackBuf.getMappedRange(0, count * 8));
      let ns = Number((ticks[1] ?? 0n) - (ticks[0] ?? 0n));
      if (count === 4) {
        ns += Number((ticks[3] ?? 0n) - (ticks[2] ?? 0n));
      }
      this.queryReadbackBuf.unmap();
      if (Number.isFinite(ns) && ns >= 0) {
        this.latestHudGpuMs = ns / 1e6;
      }
    } catch {
      // Ignore map abort during disposal
    } finally {
      this.queryInFlight = false;
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const buf of [
      this.hudUniformBuf,
      this.scopeStateBuf,
      this.hudCellsBuf,
      this.queryResolveBuf,
      this.queryReadbackBuf,
    ]) {
      buf?.destroy();
    }
    this.querySet?.destroy();
  }
}

export { formatComplex };

import { FormalLangError, FormalSession, formatExecutionSummary } from "@tianyuan/formal-lang";
import {
  MEMORY_REGIONS,
  MMIO,
  SCREEN_COLS,
  SCREEN_ROWS,
  q4_12ToFloat,
  q8_8ToFloat,
} from "@tianyuan/shared-abi";
import type { Tianyuan16 } from "@tianyuan/vm-tianyuan16";
import type { HudCallbacks, HudTelemetrySnapshot, InstrumentMode } from "./InstrumentHUD.ts";

const DISSECT_X0 = 172;
const DISSECT_W = SCREEN_COLS - DISSECT_X0;

interface BridgeHitRegion {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly action: () => void;
}

function regionTag(addr: number): string {
  const a = addr & 0x7fff;
  for (const reg of Object.values(MEMORY_REGIONS)) {
    if (a >= reg.start && a <= reg.end) {
      if (reg.start === 0x0000) return "BOOT";
      if (reg.start === 0x2000) return "MMIO";
      if (reg.start === 0x2080) return "SCRATCH";
      if (reg.start === 0x3000) return "SPATIAL";
      if (reg.start === 0x6000) return "CRDT";
      if (reg.start === 0x7c00) return "STACK";
      if (reg.start === 0x7f00) return "IVT";
    }
  }
  return "RAM";
}

interface ScaleBandInfo {
  readonly label: string;
  readonly macro: number;
  readonly meso: number;
  readonly micro: number;
  readonly planck: number;
}

const BAND_MACRO: ScaleBandInfo = { label: "MACRO/BH", macro: 1, meso: 0, micro: 0, planck: 0 };
const BAND_MESO: ScaleBandInfo = { label: "MESO/SO4", macro: 0, meso: 1, micro: 0, planck: 0 };
const BAND_MICRO: ScaleBandInfo = { label: "MICRO/MPM", macro: 0, meso: 0, micro: 1, planck: 0 };
const BAND_PLANCK: ScaleBandInfo = { label: "PLANCK/TDSE", macro: 0, meso: 0, micro: 0, planck: 1 };

function computeScaleBand(log10Scale: number): ScaleBandInfo {
  if (log10Scale >= 2.0) return BAND_MACRO;
  if (log10Scale >= -1.8) return BAND_MESO;
  if (log10Scale >= -4.2) return BAND_MICRO;
  return BAND_PLANCK;
}

/**
 * Interactive WebGL2 Instrument Bridge (zero hot-loop heap allocation).
 * Mirrors St1-10 character-matrix Modes 1-4, multi-scale physics projections,
 * acoustic courtyard walls, Mode-3 bare-metal dissection, and Mode-4 Formal REPL
 * when running on browsers/devices without WebGPU.
 */
export class WebGl2InstrumentBridge {
  private readonly vm: Tianyuan16;
  private readonly resolveGlyph: (cp: number) => number;
  private readonly callbacks: HudCallbacks;
  public readonly session: FormalSession;

  private mode: InstrumentMode = 1;
  private scope2Source: 0 | 1 | 2 = 0;
  private cursorX = 128;
  private cursorY = 64;
  private inspectAddr = 0x4458;
  private inspectLocked = false;
  private activeTool: "inspect" | "wall_add" | "wall_carve" | "scalpel" = "inspect";
  private hexEditActive = false;
  private hexEditBuffer = "";
  private disasmScrollBase = 0;
  private termInput = "";
  private termComposition = "";
  private readonly termHistory: string[] = [
    "WEBGL2 | CLICK HEADER PILLS [LAM/SOLVE/ASM/YIN/BH/INK/TDSE/CAM/MIC/EXP] OR TYPE help",
  ];
  private readonly commandHistory: string[] = [];
  private commandHistoryIdx = -1;
  private readonly hitRegions: BridgeHitRegion[] = [];
  private readonly pcmHistory = new Float32Array(64);
  private pcmHead = 0;
  private disasmCacheBase = -1;
  private disasmCacheCycle = -1;
  private disasmCacheLines: string[] = [];
  private lastMode1FrameDrawn: InstrumentMode = 1;
  private lastMode1Scale = Number.NaN;

  private readonly blankGlyph: number;
  private readonly blockGlyphs: readonly number[];
  private readonly wallGlyph: number;
  private readonly lanternGlyph: number;
  private readonly crackGlyph: number;

  public constructor(
    vm: Tianyuan16,
    resolveGlyph: (cp: number) => number,
    callbacks: HudCallbacks = {},
  ) {
    this.vm = vm;
    this.resolveGlyph = resolveGlyph;
    this.callbacks = callbacks;
    this.blankGlyph = resolveGlyph(0x20);
    this.wallGlyph = resolveGlyph(0x28ff);
    this.lanternGlyph = resolveGlyph(0x2551);
    this.crackGlyph = resolveGlyph(0x253c);
    this.blockGlyphs = [
      this.blankGlyph,
      resolveGlyph(0x2804),
      resolveGlyph(0x28c4),
      resolveGlyph(0x28e6),
      resolveGlyph(0x28f6),
      this.wallGlyph,
    ];
    this.session = new FormalSession({
      vm,
      onTianYuanSolved: (result) => this.callbacks.onTianYuanSolved?.(result),
      onFdtdSources: (sources) => this.callbacks.onFdtdSources?.(sources),
      onMmioWritten: (addr, val, reg) => this.callbacks.onMmioWritten?.(addr, val, reg),
    });
  }

  public get currentMode(): InstrumentMode {
    return this.mode;
  }

  public setMode(next: InstrumentMode): void {
    if (this.mode === next) return;
    this.mode = next;
    this.hexEditActive = false;
    this.hexEditBuffer = "";
    this.callbacks.onModeChanged?.(next);
  }

  public cycleScope2Source(): void {
    this.scope2Source = ((this.scope2Source + 1) % 3) as 0 | 1 | 2;
  }

  public setCursorCell(x: number, y: number): void {
    const cx = Math.max(0, Math.min(SCREEN_COLS - 1, Math.floor(x)));
    const cy = Math.max(0, Math.min(SCREEN_ROWS - 1, Math.floor(y)));
    this.cursorX = cx;
    this.cursorY = cy;
    if (this.mode === 3 && !this.inspectLocked && cx < DISSECT_X0) {
      this.inspectAddr = ((cy & 0x7f) << 8) | (cx & 0xff);
    }
  }

  public setTerminalInput(text: string, composition = ""): void {
    this.termInput = text;
    this.termComposition = composition;
  }

  public pushTerminalLine(text: string): void {
    this.termHistory.push(text);
    if (this.termHistory.length > 48) {
      this.termHistory.shift();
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

  public submitTerminalCommand(rawText: string): void {
    const trimmed = rawText.trim();
    this.termInput = "";
    this.termComposition = "";
    if (trimmed.length === 0) return;

    this.commandHistory.push(trimmed);
    this.commandHistoryIdx = this.commandHistory.length;
    this.pushTerminalLine(`> ${trimmed}`);

    const lower = trimmed.toLowerCase();
    if (lower === "clear" || lower === "cls") {
      this.termHistory.length = 0;
      return;
    }
    if (lower === "help" || lower === "?") {
      this.pushTerminalLine("MATH : solve x^4-1=0 | let f = \\x.x | fact 5 | set SCALE_LOG10 -5.5 | set ASEMIC_ENTROPY 0.85");
      this.pushTerminalLine("WORLD: scale macro/meso/micro/planck | yin/yang | pause | rewind | cam on/off | mic on/off");
      this.pushTerminalLine("KEYS : [1..4]Mode [Space]Pause [[ / ]]Rewind [Wheel]Scale [Ctrl+S]Save | Esc=ExitMode4");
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
      for (const line of formatExecutionSummary(records)) {
        this.pushTerminalLine(line);
      }
    } catch (err) {
      this.pushTerminalLine(
        err instanceof FormalLangError
          ? err.diagnostic.formatted.split("\n")[0] ?? err.message
          : err instanceof Error
            ? err.message
            : String(err),
      );
    }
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
        }
        this.hexEditActive = false;
        this.hexEditBuffer = "";
        return true;
      }
      const u = key.toUpperCase();
      if (u.length === 1 && "0123456789ABCDEF".includes(u) && this.hexEditBuffer.length < 4) {
        this.hexEditBuffer += u;
        return true;
      }
      return false;
    }
    const u = key.toUpperCase();
    if (u === "H") {
      this.hexEditActive = true;
      this.hexEditBuffer = "";
      return true;
    }
    if (u === "B") {
      this.vm.toggleBreakpoint(this.inspectAddr);
      return true;
    }
    if (u === "G") {
      this.vm.triggerCrackleFault(this.inspectAddr);
      return true;
    }
    if (u === "S") {
      this.vm.saveCheckpoint(0);
      return true;
    }
    if (u === "R") {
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
    if (this.mode === 4) {
      for (const r of this.hitRegions) {
        if (cx >= r.x0 && cx <= r.x1 && cy >= r.y0 && cy <= r.y1) {
          r.action();
          return true;
        }
      }
      return false;
    }
    if (this.mode !== 3) return false;

    for (const r of this.hitRegions) {
      if (cx >= r.x0 && cx <= r.x1 && cy >= r.y0 && cy <= r.y1) {
        r.action();
        return true;
      }
    }
    if (cx < DISSECT_X0) {
      this.inspectAddr = ((cy & 0x7f) << 8) | (cx & 0xff);
      this.inspectLocked = true;
      if ((this.activeTool === "wall_add" || this.activeTool === "wall_carve") && cy >= 48 && cy <= 95) {
        this.vm.patchWord(this.inspectAddr, this.activeTool === "wall_add" ? 0x00dc : 0x0000);
        this.callbacks.onWallsMutated?.();
      }
      return true;
    }
    void paused;
    void onTogglePause;
    return true;
  }

  public snapshot(): HudTelemetrySnapshot {
    return {
      mode: this.mode,
      cursorX: this.cursorX,
      cursorY: this.cursorY,
      inspectAddr: this.inspectAddr,
      termAnimRows: this.mode === 4 ? 8 : 0,
      latestHudGpuMs: 0,
      terminalHistory: [...this.termHistory],
      terminalInput: this.termInput,
      activeTool: this.activeTool,
      scope2Source: this.scope2Source,
      disasmBase: this.disasmScrollBase,
    };
  }

  private putCell(outCells: Uint32Array, x: number, y: number, cp: number, seed = 0): void {
    if (x < 0 || x >= SCREEN_COLS || y < 0 || y >= SCREEN_ROWS) return;
    const base = (y * SCREEN_COLS + x) * 4;
    outCells[base + 0] = this.resolveGlyph(cp);
    outCells[base + 1] = 0;
    outCells[base + 2] = seed;
    outCells[base + 3] = 0;
  }

  private putText(outCells: Uint32Array, x: number, y: number, text: string, maxCols = SCREEN_COLS - x): void {
    if (y < 0 || y >= SCREEN_ROWS) return;
    const limit = Math.min(text.length, maxCols);
    for (let i = 0; i < limit; i += 1) {
      this.putCell(outCells, x + i, y, text.charCodeAt(i), 0);
    }
  }

  private fillRect(outCells: Uint32Array, x0: number, y0: number, x1: number, y1: number): void {
    const cx0 = Math.max(0, x0);
    const cy0 = Math.max(0, y0);
    const cx1 = Math.min(SCREEN_COLS - 1, x1);
    const cy1 = Math.min(SCREEN_ROWS - 1, y1);
    for (let y = cy0; y <= cy1; y += 1) {
      for (let x = cx0; x <= cx1; x += 1) {
        const base = (y * SCREEN_COLS + x) * 4;
        outCells[base + 0] = this.blankGlyph;
        outCells[base + 1] = 0;
        outCells[base + 2] = 0;
        outCells[base + 3] = 0;
      }
    }
  }

  private drawBox(outCells: Uint32Array, x0: number, y0: number, x1: number, y1: number): void {
    this.fillRect(outCells, x0, y0, x1, y1);
    for (let x = x0 + 1; x < x1; x += 1) {
      this.putCell(outCells, x, y0, 0x2550);
      this.putCell(outCells, x, y1, 0x2550);
    }
    for (let y = y0 + 1; y < y1; y += 1) {
      this.putCell(outCells, x0, y, 0x2551);
      this.putCell(outCells, x1, y, 0x2551);
    }
    this.putCell(outCells, x0, y0, 0x2554);
    this.putCell(outCells, x1, y0, 0x2557);
    this.putCell(outCells, x0, y1, 0x255a);
    this.putCell(outCells, x1, y1, 0x255d);
  }

  public renderFrame(
    outCells: Uint32Array,
    frameIndex: number,
    audioPcmMono: Float32Array,
    paused: boolean,
    onTogglePause: (p: boolean) => void,
  ): void {
    const views = this.vm.views();
    const ram = views.ram;
    const faults = views.faults;
    const pc = this.vm.handle.pc & 0x7fff;
    const scaleLog10 = q8_8ToFloat(ram[MMIO.SCALE_LOG10] ?? 0);
    if (
      this.mode === 1 &&
      this.lastMode1FrameDrawn === 1 &&
      (frameIndex & 1) !== 0 &&
      Math.abs(scaleLog10 - this.lastMode1Scale) < 0.01
    ) {
      return;
    }
    this.lastMode1FrameDrawn = this.mode;
    this.lastMode1Scale = scaleLog10;
    const wSlice = q4_12ToFloat(ram[MMIO.SO4_W_SLICE] ?? 0);
    const regime = computeScaleBand(scaleLog10);
    const t = frameIndex * 0.04;

    let rms = 0;
    for (let i = 0; i < audioPcmMono.length; i += 1) {
      const s = audioPcmMono[i] ?? 0;
      rms += s * s;
    }
    rms = Math.sqrt(rms / Math.max(1, audioPcmMono.length));
    this.pcmHistory[this.pcmHead] = Math.min(1, rms * 6);
    this.pcmHead = (this.pcmHead + 1) & 63;

    // 1. Base field: VM memory + courtyard + multi-scale procedural physics projection
    for (let y = 0; y < SCREEN_ROWS; y += 1) {
      const ny = (y - 64) / 64;
      for (let x = 0; x < SCREEN_COLS; x += 1) {
        const addr = (y << 8) | x;
        const w = ram[addr] ?? 0;
        const fault = faults[addr] ?? 0;
        let gid = this.blankGlyph;

        if (fault !== 0 && w === 0) {
          gid = this.crackGlyph;
        } else if (addr < 0x2080 || addr >= 0x7c00) {
          gid = w === 0 ? this.blankGlyph : (w & 0x0f);
        } else if (addr >= 0x3000 && addr < 0x6000 && (w & 0xff) >= 128) {
          gid = ((w >> 11) & 1) !== 0 ? this.lanternGlyph : this.wallGlyph;
        } else if (addr >= 0x6000 && addr < 0x7c00 && w !== 0) {
          gid = this.resolveGlyph(w);
        } else {
          const nx = ((x - 128) / 128) * 1.6;
          const r = Math.sqrt(nx * nx + ny * ny);
          let intensity = 0;
          if (regime.macro > 0) {
            const ang = Math.atan2(ny, nx) + t * 0.3;
            const ring = Math.exp(-Math.abs(r - 0.34) * 18);
            const grid = Math.abs(Math.sin(ang * 14)) > 0.96 || Math.abs(Math.sin(r * 26)) > 0.96 ? 0.45 : 0;
            intensity = Math.min(1, ring + grid);
          } else if (regime.planck > 0) {
            const s1 = Math.sqrt((nx + 0.32) * (nx + 0.32) + ny * ny);
            const s2 = Math.sqrt((nx - 0.32) * (nx - 0.32) + ny * ny);
            const psi = Math.cos(s1 * 28 - t * 2) + Math.cos(s2 * 28 - t * 2);
            intensity = Math.max(0, 0.5 + 0.5 * (psi * 0.5)) * Math.exp(-r * 1.15);
          } else if (regime.micro > 0) {
            const wave = Math.sin(nx * 14 + t) * Math.cos(ny * 12 - t * 0.7);
            const dx = x - this.cursorX;
            const dy = y - this.cursorY;
            const dist = Math.sqrt(dx * dx + dy * dy);
            const ripple = Math.exp(-dist * 0.08) * (0.6 + 0.4 * Math.cos(dist * 0.6 - t * 3));
            intensity = Math.max(0, Math.min(1, 0.25 * (wave + 1) + ripple));
          } else {
            const rot = Math.cos(nx * 6 + wSlice * 3 + t) * Math.sin(ny * 6 - wSlice * 2 - t * 0.8);
            const ring = Math.exp(-Math.abs(r - (0.55 + 0.12 * Math.sin(t))) * 14);
            intensity = Math.max(0, Math.min(1, ring * 0.8 + (rot > 0.72 ? 0.5 : 0)));
          }
          const level = Math.min(5, Math.floor(intensity * 5.99));
          gid = this.blockGlyphs[level] ?? this.blankGlyph;
        }
        const base = addr * 4;
        outCells[base + 0] = gid;
        outCells[base + 1] = 0;
        outCells[base + 2] = addr === pc ? 65535 : fault !== 0 ? 48000 : 0;
        outCells[base + 3] = 0;
      }
    }

    if (this.mode === 1) return;

    if (this.mode === 2) {
      this.drawBox(outCells, 0, 0, SCREEN_COLS - 1, SCREEN_ROWS - 1);
      this.putText(
        outCells,
        2,
        1,
        `[2:SCOPE WEBGL2] PC:0x${pc.toString(16).padStart(4, "0")} CYC:${this.vm.handle.cycles.toString()} 10^${scaleLog10.toFixed(2)}m (${regime.label}) [1/3/4]MODE`,
      );
      this.drawBox(outCells, 206, 3, 253, 20);
      this.putText(outCells, 208, 4, `FDTD PCM RMS:${rms.toFixed(4)} [T]SRC`);
      for (let i = 0; i < 44; i += 1) {
        const idx = (this.pcmHead + i) & 63;
        const h = Math.min(12, Math.floor((this.pcmHistory[idx] ?? 0) * 12));
        for (let r = 0; r <= h; r += 1) {
          this.putCell(outCells, 208 + i, 18 - r, r === h ? 0x28ff : 0x2502);
        }
      }
      return;
    }

    if (this.mode === 3) {
      this.hitRegions.length = 0;
      this.drawBox(outCells, DISSECT_X0, 0, SCREEN_COLS - 1, SCREEN_ROWS - 1);
      this.putText(
        outCells,
        2,
        1,
        "[3:DISSECT WEBGL2] CLICK LEFT WALL/ADDR | RIGHT:REGS/HEX/ASM | H:PATCH B:BRK G:CRACKLE",
        DISSECT_X0 - 4,
      );
      const xIn = DISSECT_X0 + 2;
      const wIn = DISSECT_W - 4;
      const addBtn = (x: number, y: number, label: string, act: () => void): number => {
        const txt = `[${label}]`;
        this.putText(outCells, x, y, txt, txt.length);
        this.hitRegions.push({ x0: x, y0: y, x1: x + txt.length - 1, y1: y, action: act });
        return x + txt.length + 1;
      };
      this.putText(
        outCells,
        xIn,
        1,
        `[3:DISSECT WEBGL2] ${paused ? "PAUSED" : "RUN"} CYC:${this.vm.handle.cycles.toString()}`,
        wIn,
      );
      const word = ram[this.inspectAddr & 0x7fff] ?? 0;
      this.putText(
        outCells,
        xIn,
        3,
        `ADDR:0x${this.inspectAddr.toString(16).padStart(4, "0")} [${regionTag(this.inspectAddr)}] VAL:0x${word.toString(16).padStart(4, "0")}`,
        wIn,
      );
      let bx = xIn;
      bx = addBtn(bx, 5, "INSPECT", () => {
        this.activeTool = "inspect";
      });
      bx = addBtn(bx, 5, "WALL+", () => {
        this.activeTool = "wall_add";
      });
      bx = addBtn(bx, 5, "WALL-", () => {
        this.activeTool = "wall_carve";
      });
      bx = addBtn(bx, 5, "PAUSE", () => onTogglePause(!paused));
      bx = addBtn(bx, 6, "STEP", () => {
        onTogglePause(true);
        this.vm.stepOne();
      });
      bx = addBtn(bx, 6, "SNAP", () => this.vm.saveCheckpoint(0));
      bx = addBtn(bx, 6, "ROLLBK", () => this.vm.rollbackCheckpoint(0));
      addBtn(bx, 6, "EXPORT", () => this.callbacks.onExportPolyglot?.("txt"));

      for (let row = 0; row < 4; row += 1) {
        let line = "";
        for (let col = 0; col < 4; col += 1) {
          const idx = row * 4 + col;
          line += `R${idx.toString().padStart(2, "0")}:${(views.regs[idx] ?? 0).toString(16).padStart(4, "0")} `;
        }
        this.putText(outCells, xIn, 8 + row, line.trimEnd(), wIn);
      }
      const hexBase = Math.max(0, (this.inspectAddr & ~7) - 32) & 0x7fff;
      for (let r = 0; r < 18; r += 1) {
        const ra = (hexBase + r * 8) & 0x7fff;
        let rowStr = `${ra.toString(16).padStart(4, "0")}:`;
        for (let c = 0; c < 8; c += 1) {
          rowStr += ` ${(ram[(ra + c) & 0x7fff] ?? 0).toString(16).padStart(4, "0")}`;
        }
        this.putText(outCells, xIn, 14 + r, rowStr, wIn);
      }
      const cyc = Number(this.vm.handle.cycles);
      if (this.disasmCacheBase !== this.disasmScrollBase || this.disasmCacheCycle !== cyc) {
        this.disasmCacheBase = this.disasmScrollBase;
        this.disasmCacheCycle = cyc;
        this.disasmCacheLines = this.vm
          .disassembleRange(this.disasmScrollBase, 32)
          .split("\n")
          .filter((l) => l.length > 0);
      }
      for (let i = 0; i < this.disasmCacheLines.length && 34 + i < SCREEN_ROWS - 2; i += 1) {
        const line = this.disasmCacheLines[i]!;
        this.putText(outCells, xIn, 34 + i, line, wIn);
      }
      return;
    }

    // Mode 4: Formal Calculus & Tian-Yuan Terminal Drawer
    this.hitRegions.length = 0;
    const y0 = SCREEN_ROWS - 12;
    this.drawBox(outCells, 0, y0, SCREEN_COLS - 1, SCREEN_ROWS - 1);
    this.putText(outCells, 2, y0, ` [4:REPL|10^${scaleLog10.toFixed(1)}m|ESC] `);
    const addPill = (x: number, label: string, act: () => void): number => {
      const txt = `[${label}]`;
      if (x + txt.length >= SCREEN_COLS - 2) return x;
      this.putText(outCells, x, y0, txt, txt.length);
      this.hitRegions.push({ x0: x, y0, x1: x + txt.length - 1, y1: y0, action: act });
      return x + txt.length + 1;
    };
    let px = 27;
    px = addPill(px, "HELP", () => this.submitTerminalCommand("help"));
    px = addPill(px, "LAM", () => this.submitTerminalCommand("demo lambda"));
    px = addPill(px, "SOLVE", () => this.submitTerminalCommand("demo solve"));
    px = addPill(px, "ASM", () => this.submitTerminalCommand("demo asm"));
    px = addPill(px, "YIN", () => this.callbacks.onHostCommand?.("toggle polarity"));
    px = addPill(px, "BH", () => this.submitTerminalCommand("scale macro"));
    px = addPill(px, "MESO", () => this.submitTerminalCommand("scale meso"));
    px = addPill(px, "INK", () => this.submitTerminalCommand("scale micro"));
    px = addPill(px, "TDSE", () => this.submitTerminalCommand("scale planck"));
    px = addPill(px, "CAM", () => this.callbacks.onHostCommand?.("cam toggle"));
    px = addPill(px, "MIC", () => this.callbacks.onHostCommand?.("mic toggle"));
    px = addPill(px, "PAUSE", () => this.callbacks.onHostCommand?.("toggle pause"));
    px = addPill(px, "REW", () => this.callbacks.onHostCommand?.("rewind"));
    addPill(px, "EXP", () => this.submitTerminalCommand("export txt"));

    const startH = Math.max(0, this.termHistory.length - 8);
    for (let i = 0; i < 8; i += 1) {
      const h = this.termHistory[startH + i];
      if (h !== undefined) {
        this.putText(outCells, 2, SCREEN_ROWS - 11 + i, h, SCREEN_COLS - 4);
      }
    }
    this.putText(
      outCells,
      2,
      SCREEN_ROWS - 2,
      `天元> ${this.termInput}${this.termComposition}_`,
      SCREEN_COLS - 4,
    );
  }
}

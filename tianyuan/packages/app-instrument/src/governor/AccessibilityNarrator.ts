import type { InstrumentMode } from "../modes/InstrumentHUD.ts";

export interface BareMetalGeekApi {
  inspect: (address?: number) => Record<string, unknown>;
  patch: (address: number, value: number | string) => { readonly address: number; readonly value: number };
  exec: (source: string) => readonly string[];
  step: (count?: number, granularity?: "cycle" | "frame") => Record<string, unknown>;
  exportPolyglot: (options?: {
    readonly download?: boolean;
    readonly format?: "txt" | "png" | "svg" | "print";
  }) => Promise<Record<string, unknown>>;
}

export interface AccessibilityNarratorOptions {
  readonly liveElement?: HTMLElement | null;
  readonly throttleMs?: number;
}

const MODE_LABELS: Record<InstrumentMode, string> = {
  1: "观澜态 · 全境无遮拦场域观测",
  2: "量测态 · 游标尺与四通道盲文示波器就位",
  3: "剖解态 · 天元一六裸金属汇编与断层手术台",
  4: "推演态 · 无类型 λ 演算与宋元天元术终端",
};

/**
 * Accessibility & Bare-Metal Geek Interface Coordinator:
 * - Forces `aria-hidden="true"` on every visual `<canvas>` element.
 * - Maintains refined poetic Chinese scientific narration inside `aria-live="polite"`.
 * - Prints an austere Song-dynasty / telemetry-instrument ASCII banner in DevTools (F12)
 *   and attaches `window.__TIANYUAN__ = { inspect, patch, exec, step, exportPolyglot }`.
 */
export class AccessibilityNarrator {
  private readonly liveEl: HTMLElement | null;
  private readonly throttleMs: number;
  private lastAnnouncedAt = -Infinity;
  private lastText = "";

  public constructor(options: AccessibilityNarratorOptions = {}) {
    this.liveEl = options.liveElement ?? null;
    this.throttleMs = options.throttleMs ?? 1200;
    if (this.liveEl !== null) {
      this.liveEl.setAttribute("aria-live", "polite");
      this.liveEl.setAttribute("aria-atomic", "true");
    }
  }

  /** Enforce `aria-hidden="true"` across all visual canvases in the document. */
  public enforceCanvasAriaHidden(root: ParentNode | null = typeof document !== "undefined" ? document : null): number {
    if (root === null) return 0;
    const canvases = root.querySelectorAll("canvas");
    for (const c of canvases) {
      c.setAttribute("aria-hidden", "true");
    }
    return canvases.length;
  }

  public say(text: string, nowMs = typeof performance !== "undefined" ? performance.now() : Date.now(), force = false): boolean {
    if (!force && nowMs - this.lastAnnouncedAt < this.throttleMs) {
      return false;
    }
    if (text === this.lastText && !force) return false;
    this.lastAnnouncedAt = nowMs;
    this.lastText = text;
    if (this.liveEl !== null) {
      this.liveEl.textContent = text;
    }
    return true;
  }

  public narrateMode(mode: InstrumentMode, nowMs?: number): boolean {
    return this.say(MODE_LABELS[mode], nowMs, true);
  }

  public narrateGenesis(solarAltDeg: number, solarTermName: string, nowMs?: number): boolean {
    const sky = solarAltDeg >= 0 ? "晴昼生宣" : "玄夜墨漆";
    return this.say(
      `开卷 · ${sky}，太阳高度角 ${solarAltDeg.toFixed(1)}°，节气${solarTermName}，天元一六自 0x0000 射出首脉冲`,
      nowMs,
      true,
    );
  }

  public narrateScaleCrossing(log10Scale: number, nowMs?: number): boolean {
    if (log10Scale <= -4.5) {
      return this.say("普朗克微观域 · 二维分步傅里叶薛定谔波包演化展开", nowMs);
    }
    if (log10Scale <= -1.5) {
      return this.say("介观流变域 · 松烟墨与碎石物质点连续力学耦合", nowMs);
    }
    if (log10Scale >= 4.5) {
      return this.say("相对论视界域 · 史瓦西度规与二十八宿星图弯曲显现", nowMs);
    }
    return this.say(`尺度巡航 · 十之 ${log10Scale.toFixed(1)} 次方米`, nowMs);
  }

  public narrateTimeTravel(paused: boolean, cursorOffset: number, pc: number, nowMs?: number): boolean {
    const pcHex = `0x${(pc & 0x7fff).toString(16).padStart(4, "0")}`;
    if (paused) {
      return this.say(`停时 · 已回溯 ${cursorOffset} 帧，当前程序计数器 ${pcHex}`, nowMs, true);
    }
    return this.say(`复流 · 全局宇宙时钟与天元一六于 ${pcHex} 继续演化`, nowMs, true);
  }

  /** Round 13: a realm bookmark was reached. */
  public announceRealmArrival(title: string, nowMs?: number): boolean {
    return this.say(`已抵达 ${title}`, nowMs, true);
  }

  /** Round 13: the atlas opened or closed. */
  public announceAtlas(open: boolean, nowMs?: number): boolean {
    return this.say(open ? "已展阅《天元雅览图谱》· 按 Esc 合卷" : "图谱已合拢", nowMs, true);
  }

  /** Round 13: a compass gesture completed for the first time. */
  public announceGesture(mark: string, nowMs?: number): boolean {
    return this.say(`已领悟手势 ${mark}`, nowMs, true);
  }

  public printConsoleHeader(backend: "webgpu" | "webgl2", adapter: string, solarTerm: string): void {
    const header = [
      "╔══════════════════════════════════════════════════════════════════════════════╗",
      "║  《天元》 TIANYUAN-16 COMPUTATIONAL MONUMENT :: BARE-METAL SURVEY CONSOLE    ║",
      "╠══════════════════════════════════════════════════════════════════════════════╣",
      `║  BACKEND : ${backend.toUpperCase().padEnd(8)} | ADAPTER : ${adapter.slice(0, 42).padEnd(42)} ║`,
      `║  EPOCH   : ${solarTerm.padEnd(8)} | ABI     : 64KB RAM <-> 256x128 MATRIX (1:1)    ║`,
      "║  API     : window.__TIANYUAN__ = { inspect, patch, exec, step, exportPolyglot } ║",
      "╚══════════════════════════════════════════════════════════════════════════════╝",
    ].join("\n");
    console.info(header);
  }

  public attachGlobalApi(api: BareMetalGeekApi): void {
    (globalThis as unknown as Record<string, unknown>).__TIANYUAN__ = api;
  }

  public get currentAnnouncement(): string {
    return this.lastText;
  }
}

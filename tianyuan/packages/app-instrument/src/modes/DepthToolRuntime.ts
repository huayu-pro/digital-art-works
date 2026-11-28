/**
 * Round 14 depth-tool runtime — the one owner of Modes 2/3/4.
 *
 * Modes 2/3/4 are no longer typeset into the 256×128 world cell buffer. This
 * runtime lays their panels, text, braids, roots and causal threads out in CSS
 * pixels on the shared editorial MSDF batch, so every glyph is a real atlas
 * sample at device resolution. Hit regions are the same rectangles the layout
 * used, so a click can only ever act on what the user sees.
 *
 * Sessions are pure and cached: λ results and Ω are computed once, the
 * Durand–Kerner solve advances a bounded batch per frame, and the causal log is
 * reclassified only when a real event was appended.
 */

import { editorialRgb, type EditorialBatch, type EditorialRgb } from "@tianyuan/gpu-optics";
import { BraidingSession, bracketTokens, assembleBraids, type BraidingSnapshot } from "./BraidingSession.ts";
import {
  DurandKernerSession,
  DEFAULT_DK_COEFFICIENTS,
  formatDkRoot,
  type DurandKernerSnapshot,
} from "./DurandKernerSession.ts";
import { FractalTrajectorySession, type FractalSnapshot } from "./FractalTrajectorySession.ts";
import {
  CausalThreadSession,
  CausalKind,
  type CausalEventInput,
  type CausalEventRecord,
} from "./CausalThreadSession.ts";
import {
  hitTab,
  innerWidth,
  layoutDepthTool,
  type DepthLayout,
  type DepthRect,
  type DepthToolMode,
} from "./VellumLayout.ts";
import { DEPTH_TAB_LABELS } from "./depthCopy.ts";
import { COUNTING_ROD_CODEPOINTS, COUNTING_ROD_VALUES } from "./countingRods.ts";

const INK: EditorialRgb = editorialRgb("#221c16");
const AZURITE: EditorialRgb = editorialRgb("#2a5570");
const CINNABAR: EditorialRgb = editorialRgb("#a63a29");
const GOLD: EditorialRgb = editorialRgb("#8a6a2f");
const PAPER: EditorialRgb = editorialRgb("#efe4cd");
const PAPER_SHADE: EditorialRgb = editorialRgb("#d9c9a8");

/** Instance group for vellum panels, so the compositor can sample the world. */
export const EDITORIAL_GROUP_VELLUM = 2;

interface HitRegion {
  readonly rect: { x: number; y: number; w: number; h: number };
  readonly action: () => void;
  readonly label: string;
}

export interface DepthToolPorts {
  nowMs(): number;
  readEntropy(): number;
  vmCycle(): number;
  simTimeSec(): number;
  submitCommand(command: string): void;
  requestMode(mode: 1 | 2 | 3 | 4): void;
  togglePause(): void;
  paused(): boolean;
}

export interface DepthToolSnapshot {
  readonly mode: DepthToolMode | null;
  readonly mode2: BraidingSnapshot | null;
  readonly mode3: DurandKernerSnapshot | null;
  readonly fractal: FractalSnapshot | null;
  readonly causal: readonly CausalEventRecord[];
  readonly selectedEventId: number | null;
  readonly view: number;
  readonly activeTab: number;
  readonly layoutRect: DepthRect | null;
  readonly tabs: readonly { readonly id: number; readonly label: string; readonly rect: DepthRect }[];
  readonly nodes: readonly { readonly id: number; readonly x: number; readonly y: number }[];
  readonly selectedExplain: string | null;
}

export class DepthToolRuntime {
  private readonly batch: EditorialBatch;
  private readonly ports: DepthToolPorts;
  private mode: DepthToolMode | null = null;
  private layout: DepthLayout | null = null;
  private hitRegions: HitRegion[] = [];
  private activeTab = 0;
  private view = 0;
  private selectedEventId: number | null = null;
  private nodeRects: { id: number; x: number; y: number }[] = [];
  private lastEntropy = 0;
  private dirty = true;

  public readonly braiding = new BraidingSession(() => this.ports.nowMs());
  public readonly roots = new DurandKernerSession(8);
  public readonly fractal = new FractalTrajectorySession(128);
  public readonly causal = new CausalThreadSession();

  public constructor(batch: EditorialBatch, ports: DepthToolPorts) {
    this.batch = batch;
    this.ports = ports;
  }

  public get activeMode(): DepthToolMode | null {
    return this.mode;
  }

  public get needsRedraw(): boolean {
    return this.dirty;
  }

  public enterMode(mode: DepthToolMode, nowMs = this.ports.nowMs()): void {
    if (this.mode === mode) return;
    this.mode = mode;
    this.activeTab = 0;
    this.view = 0;
    this.selectedEventId = null;
    this.hitRegions = [];
    if (mode === 2) this.braiding.enter(nowMs);
    else this.braiding.leave();
    this.dirty = true;
  }

  public leave(): void {
    if (this.mode === null) return;
    this.mode = null;
    this.layout = null;
    this.hitRegions = [];
    this.braiding.leave();
    this.dirty = true;
  }

  /** Records one real instrument event for the causal log. */
  public recordEvent(source: CausalEventInput["source"], pointerSeq = -1): number {
    const entropy = this.ports.readEntropy();
    const id = this.causal.append({
      seq: this.causal.eventCount,
      cycle: this.ports.vmCycle(),
      simTime: this.ports.simTimeSec(),
      source,
      pointerSeq,
      entropyBefore: this.lastEntropy,
      entropyAfter: entropy,
    });
    this.lastEntropy = entropy;
    this.dirty = true;
    return id;
  }

  /** True while Mode 2's 10 s idle budget has not expired. */
  public tick(nowMs = this.ports.nowMs()): void {
    if (this.mode === null) return;
    if (this.mode === 2 && this.braiding.idleExpired(nowMs)) {
      this.braiding.leave();
      this.mode = null;
      this.ports.requestMode(1);
      return;
    }
    if (this.mode === 3) {
      // Spread the solve over frames; stop as soon as it is complete.
      if (!this.roots.snapshot().complete) {
        if (this.roots.step(8)) this.dirty = true;
      }
      if (!this.fractal.complete) {
        if (this.fractal.injectBatch(512) > 0) this.dirty = true;
      }
    }
  }

  /** Appends every instance of the current tool to the shared editorial batch. */
  public layoutFrame(cssW: number, cssH: number, _nowMs = this.ports.nowMs()): void {
    if (this.mode === null) {
      this.dirty = false;
      return;
    }
    const layout = layoutDepthTool(this.mode, cssW, cssH);
    this.layout = layout;
    this.hitRegions = [];
    this.nodeRects = [];
    this.drawSheet(layout);
    this.drawTabs(layout);
    if (this.mode === 2) this.drawMode2(layout);
    else if (this.mode === 3) this.drawMode3(layout);
    else this.drawMode4(layout);
    this.dirty = false;
  }

  // ── drawing helpers ──────────────────────────────────────────────────────

  private drawSheet(layout: DepthLayout): void {
    const s = layout.sheet;
    this.batch.vellum(s.x, s.y, s.w, s.h, 1.5, PAPER, 0.88);
    this.batch.vellum(s.x, s.y, s.w, layout.tabBar.h, 0, PAPER_SHADE, 0.92);
    this.batch.rule(s.x, s.y, s.w, 1, INK, 0.9);
    this.batch.rule(s.x, s.y + s.h - 1, s.w, 1, INK, 0.9);
    this.batch.rule(s.x, s.y, 1, s.h, INK, 0.9);
    this.batch.rule(s.x + s.w - 1, s.y, 1, s.h, INK, 0.9);
    this.batch.rule(layout.tabBar.x, layout.tabBar.y + layout.tabBar.h, s.w, 1, INK, 0.5);
    this.batch.rule(layout.footer.x, layout.footer.y, s.w, 1, INK, 0.5);
    this.batch.rule(layout.canvas.x + layout.canvas.w + 9, layout.canvas.y, 1, layout.canvas.h, INK, 0.25);
  }

  private drawTabs(layout: DepthLayout): void {
    for (const tab of layout.tabs) {
      const active = tab.id === this.activeTab;
      if (active) this.batch.rule(tab.rect.x + 4, tab.rect.y + 4, tab.rect.w - 8, tab.rect.h - 8, INK, 0.12);
      this.batch.textCentered(
        tab.label,
        tab.rect.x + tab.rect.w * 0.5,
        tab.rect.y + tab.rect.h * 0.5 + layout.tabFontPx * 0.36,
        layout.tabFontPx,
        active ? CINNABAR : INK,
        active ? 1 : 0.72,
      );
      if (active) this.batch.rule(tab.rect.x + 6, tab.rect.y + tab.rect.h - 3, tab.rect.w - 12, 2, CINNABAR, 0.9);
      this.hitRegions.push({
        rect: tab.rect,
        label: `tab:${tab.label}`,
        action: () => {
          this.activeTab = tab.id;
          this.view = Math.max(0, tab.id - 1);
          if (this.mode === 2 && tab.id >= 1) this.braiding.setStage((tab.id - 1) as 0 | 1 | 2 | 3);
          this.dirty = true;
        },
      });
    }
  }

  /** Character-wise wrap that also honours explicit newlines. */
  private wrap(text: string, maxPx: number, sizePx: number): string[] {
    const out: string[] = [];
    for (const paragraph of text.split("\n")) {
      let line = "";
      for (const ch of paragraph) {
        const candidate = line + ch;
        if (this.batch.measure(candidate, sizePx) > maxPx && line.length > 0) {
          out.push(line);
          line = ch;
        } else {
          line = candidate;
        }
      }
      out.push(line);
    }
    return out;
  }

  private sectionTitle(rect: DepthRect, text: string, size: number): number {
    const y = rect.y + 14 + size;
    this.batch.text(text, rect.x + 14, y, size, GOLD, 0.95);
    this.batch.rule(rect.x + 14, y + 4, Math.min(innerWidth(rect, 14), this.batch.measure(text, size) + 10), 1, GOLD, 0.45);
    return y + size;
  }

  private button(rect: DepthRect, label: string, size: number, color: EditorialRgb, action: () => void): void {
    const width = this.batch.measure(`[${label}]`, size) + 8;
    this.batch.rule(rect.x, rect.y, width, rect.h, INK, 0.1);
    this.batch.text(`[${label}]`, rect.x + 4, rect.y + rect.h * 0.5 + size * 0.36, size, color, 0.95);
    this.hitRegions.push({
      rect: { x: rect.x, y: rect.y, w: width, h: rect.h },
      label,
      action,
    });
  }

  // ── Mode 2 ───────────────────────────────────────────────────────────────

  private drawMode2(layout: DepthLayout): void {
    const snap = this.braiding.snapshot();
    const canvas = layout.canvas;
    let y = this.sectionTitle(canvas, "编织卷", layout.fontPx);

    // Bracket-mode weave, one token at a time, with the braid strands beneath.
    const tokens = bracketTokens(snap.source);
    const size = Math.max(layout.fontPx, Math.round(layout.fontPx * 1.5));
    let x = canvas.x + 16;
    y += size;
    for (const token of tokens) {
      const w = this.batch.measure(token.text, size);
      if (x + w > canvas.x + canvas.w - 16) {
        x = canvas.x + 16;
        y += Math.round(size * 1.5);
      }
      const isBinder = token.kind === "open";
      this.batch.text(token.text, x, y, size, isBinder ? CINNABAR : INK, 0.95);
      x += w;
    }
    const braidTop = y + size * 0.9;
    const segments = assembleBraids(tokens);
    const braidW = canvas.w - 32;
    for (const seg of segments) {
      const x0 = canvas.x + 16 + seg.from * braidW;
      const x1 = canvas.x + 16 + seg.to * braidW;
      const y0 = braidTop + seg.strand * 14;
      const y1 = braidTop + (1 - seg.strand) * 14;
      const steps = Math.max(1, Math.round(Math.abs(x1 - x0) / 12));
      for (let i = 0; i < steps; i += 1) {
        const t = i / steps;
        this.batch.disc(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, 1.2, 0.6, seg.strand === 0 ? AZURITE : GOLD, 0.55);
      }
    }

    // Reduction trace.
    const traceTop = braidTop + 46;
    this.batch.text("归约迹", canvas.x + 16, traceTop, layout.smallPx, GOLD, 0.95);
    const traceLines = this.wrap(snap.currentTerm, innerWidth(canvas, 16), layout.smallPx).slice(0, 8);
    let ty = traceTop + layout.linePx;
    for (const line of traceLines) {
      this.batch.text(line, canvas.x + 16, ty, layout.smallPx, INK, 0.9);
      ty += layout.linePx;
    }
    if (snap.lastError !== null) {
      this.batch.text(`错误 ${snap.lastError}`, canvas.x + 16, ty + 6, layout.smallPx, CINNABAR, 1);
    }

    // Side evidence column.
    const side = layout.side;
    let sy = this.sectionTitle(side, "蝉翼宣卷", layout.fontPx);
    const omega = snap.omegaSteps === 0
      ? "欧米伽 未测"
      : snap.omegaTripped
        ? `欧米伽 ${snap.omegaSteps} 熔断`
        : "欧米伽 收敛";
    const yz = snap.yz === null
      ? "经典Y/CBV Z 未比"
      : snap.yz.differ
        ? `经典Y ${snap.yz.classicY} / CBV Z ${snap.yz.cbvZ}`
        : "经典Y/CBV Z 相同";
    const zeno = snap.zeno === null
      ? "芝诺 未步"
      : `芝诺 步 ${snap.zeno.steps} → ${snap.zeno.term}`;
    const rows = [
      `形式 ${snap.stageName}`,
      `织数 ${snap.weaveCount}`,
      `终式 ${snap.normalForm ?? "无"}`,
      omega,
      yz,
      zeno,
      `稳态 ${this.ports.paused() ? "暂停" : "继续"}`,
      `十秒归位 ${Math.max(0, 10 - Math.floor(snap.idleMs / 1000))}`,
    ];
    for (const row of rows) {
      for (const line of this.wrap(row, innerWidth(side, 14), layout.smallPx).slice(0, 3)) {
        if (sy > side.y + side.h - 10) break;
        this.batch.text(line, side.x + 14, sy, layout.smallPx, INK, 0.9);
        sy += layout.linePx;
      }
    }

    // Footer controls.
    const f = layout.footer;
    const bh = Math.min(28, f.h - 24);
    const by = f.y + 12;
    let bx = f.x + 14;
    const step = (label: string, color: EditorialRgb, action: () => void): void => {
      const w = this.batch.measure(`[${label}]`, layout.smallPx) + 16;
      if (bx + w > f.x + f.w - 14) return;
      this.button({ x: bx, y: by, w, h: bh }, label, layout.smallPx, color, action);
      bx += w + 8;
    };
    step("编织", AZURITE, () => this.braiding.weave());
    step("单步", AZURITE, () => this.braiding.stepOnce());
    step("欧米伽", CINNABAR, () => this.braiding.runOmega());
    step("经典", GOLD, () => this.braiding.compareYz());
    step("芝诺", CINNABAR, () => this.braiding.zenoStep());
    step("暂停", INK, () => this.ports.togglePause());
    step("返回", INK, () => this.ports.requestMode(1));
    this.batch.text("空格控制 时间 · 点击卷面单步 · Tab 换形式", f.x + 14, f.y + f.h - 10, layout.smallPx, INK, 0.6);

    // Canvas click = one real β-step.
    this.hitRegions.push({
      rect: canvas,
      label: "weave-step",
      action: () => this.braiding.stepOnce(),
    });
  }

  // ── Mode 3 ───────────────────────────────────────────────────────────────

  private drawMode3(layout: DepthLayout): void {
    const snap = this.roots.snapshot();
    const fractal = this.fractal.snapshot();
    const canvas = layout.canvas;
    this.sectionTitle(canvas, this.view === 1 ? "轨迹注墨" : "算筹求根", layout.fontPx);
    const plot = {
      x: canvas.x + 18,
      y: canvas.y + layout.fontPx * 3,
      w: canvas.w - 36,
      h: canvas.h - layout.fontPx * 4,
    };
    // Axes.
    this.batch.rule(plot.x, plot.y + plot.h * 0.5, plot.w, 1, INK, 0.3);
    this.batch.rule(plot.x + plot.w * 0.5, plot.y, 1, plot.h, INK, 0.3);

    if (this.view === 1) {
      // Downsampled ink: at most ~2,000 discs so the batch stays well under cap.
      const size = this.fractal.size;
      const stride = Math.max(1, Math.floor(size / 44));
      const counts = this.fractal.inkCounts;
      for (let gy = 0; gy < size; gy += stride) {
        for (let gx = 0; gx < size; gx += stride) {
          const c = counts[gy * size + gx] ?? 0;
          if (c === 0) continue;
          const px = plot.x + (gx / size) * plot.w;
          const py = plot.y + (gy / size) * plot.h;
          this.batch.disc(px, py, stride * 0.55, 0.5, c > 4 ? INK : AZURITE, Math.min(0.9, 0.25 + c * 0.08));
        }
      }
    } else {
      // Complex-plane root markers, scaled by the Cauchy radius bound.
      let extent = 1;
      for (const r of snap.roots) extent = Math.max(extent, Math.hypot(r.re, r.im));
      for (const r of snap.roots) {
        const px = plot.x + plot.w * (0.5 + (r.re / extent) * 0.46);
        const py = plot.y + plot.h * (0.5 - (r.im / extent) * 0.46);
        this.batch.ring(px, py, 5, 1.5, CINNABAR, 0.95);
        this.batch.disc(px, py, 1.4, 0.5, INK, 0.9);
        this.batch.text(
          `${r.re.toFixed(3)}${r.im < 0 ? "-" : "+"}${Math.abs(r.im).toFixed(3)}i`,
          px + 9,
          py + 3,
          layout.smallPx - 1,
          INK,
          0.75,
        );
      }
    }

    // Round 14: the 18 Unicode counting-rod glyphs, baked as real MSDF tiles.
    const rodSize = Math.max(12, Math.round(layout.fontPx * 1.15));
    const rodBaseline = canvas.y + canvas.h - layout.smallPx * 2.6;
    let rodX = canvas.x + 18;
    for (let i = 0; i < COUNTING_ROD_CODEPOINTS.length; i += 1) {
      const codepoint = COUNTING_ROD_CODEPOINTS[i]!;
      const width = this.batch.text(String.fromCodePoint(codepoint), rodX, rodBaseline, rodSize, INK, 0.92);
      if (i < 9) {
        this.batch.text(String(COUNTING_ROD_VALUES[i] ?? 0), rodX + width * 0.5 - 2, rodBaseline + layout.smallPx, layout.smallPx - 2, GOLD, 0.75);
      }
      rodX += width + 6;
      if (rodX > canvas.x + canvas.w - 20) break;
    }

    // Side: real numbers only.
    const side = layout.side;
    let sy = this.sectionTitle(side, "活字剧场", layout.fontPx);
    const coefficientText = snap.coefficients
      .map((c, i) => `${c.toFixed(3)}${i === 0 ? "" : `x^${i}`}`)
      .join(" ");
    const rows = [
      `多项式 ${coefficientText}`,
      `阶 ${snap.roots.length}`,
      `迭代 ${snap.iterations} / ${snap.complete ? "完" : "进行"}`,
      `残差 ${snap.maxResidual.toExponential(2)}`,
      snap.converged ? "收敛" : snap.complete ? "未收敛" : "求解中",
      ...snap.roots.map((r, i) => `根${i + 1} ${formatDkRoot(r)}`),
      "",
      `轨迹注墨 ${fractal.injectedPixels} 逃逸`,
      `总墨 ${fractal.totalInk} 熵值 ${fractal.entropyBits.toFixed(3)}`,
      fractal.dimension === null
        ? `维数估计 未收敛/样本不足 (${fractal.reason})`
        : `维数估计 ${fractal.dimension.toFixed(4)} 置信 ${fractal.dimensionConfidence.toFixed(3)}`,
      `盒尺度 ${fractal.boxScales.map((b) => `${b.box}:${b.occupied}`).join(" ")}`,
    ];
    for (const row of rows) {
      if (row === "") {
        sy += layout.linePx * 0.5;
        continue;
      }
      for (const line of this.wrap(row, innerWidth(side, 14), layout.smallPx).slice(0, 4)) {
        if (sy > side.y + side.h - 10) break;
        this.batch.text(line, side.x + 14, sy, layout.smallPx, INK, 0.9);
        sy += layout.linePx;
      }
    }

    const f = layout.footer;
    const bh = Math.min(28, f.h - 24);
    let bx = f.x + 14;
    const by = f.y + 12;
    const step = (label: string, color: EditorialRgb, action: () => void): void => {
      const w = this.batch.measure(`[${label}]`, layout.smallPx) + 16;
      if (bx + w > f.x + f.w - 14) return;
      this.button({ x: bx, y: by, w, h: bh }, label, layout.smallPx, color, action);
      bx += w + 8;
    };
    step("求根", AZURITE, () => this.roots.solveAll(32));
    step("注墨", CINNABAR, () => this.fractal.injectBatch(2048));
    step("轨迹", GOLD, () => {
      this.view = this.view === 1 ? 0 : 1;
    });
    step("重置", INK, () => this.fractal.reset());
    step("默认", GOLD, () => this.roots.load(DEFAULT_DK_COEFFICIENTS));
    step("返回", INK, () => this.ports.requestMode(1));
    this.batch.text("点击节点查看 · 数值全部来自实际迭代", f.x + 14, f.y + f.h - 10, layout.smallPx, INK, 0.6);
  }

  // ── Mode 4 ───────────────────────────────────────────────────────────────

  private drawMode4(layout: DepthLayout): void {
    const events = this.causal.classifyAll();
    const canvas = layout.canvas;
    this.sectionTitle(canvas, "因果丝线", layout.fontPx);
    const plot = {
      x: canvas.x + 18,
      y: canvas.y + layout.fontPx * 3,
      w: canvas.w - 36,
      h: canvas.h - layout.fontPx * 4,
    };
    if (events.length === 0) {
      this.batch.text("暂无事件：执行命令或测量后记录", plot.x, plot.y + 24, layout.smallPx, INK, 0.7);
    }
    const shown = events.slice(-64);
    const n = Math.max(1, shown.length - 1);
    let extent = 0.5;
    for (const e of shown) extent = Math.max(extent, Math.abs(e.entropyAfter - e.entropyBefore));
    const positions: { x: number; y: number; record: CausalEventRecord }[] = [];
    shown.forEach((record, index) => {
      const delta = record.entropyAfter - record.entropyBefore;
      const px = plot.x + (index / n) * plot.w;
      const py = plot.y + plot.h * (0.5 - (delta / extent) * 0.42);
      positions.push({ x: px, y: py, record });
    });
    // Parent links first so nodes sit above the threads.
    for (const pos of positions) {
      if (pos.record.classification.parentId < 0) continue;
      const parent = positions.find((p) => p.record.id === pos.record.classification.parentId);
      if (parent === undefined) continue;
      const steps = Math.max(1, Math.round(Math.abs(pos.x - parent.x) / 10));
      for (let i = 0; i < steps; i += 1) {
        const t = i / steps;
        this.batch.disc(
          parent.x + (pos.x - parent.x) * t,
          parent.y + (pos.y - parent.y) * t,
          0.9,
          0.5,
          GOLD,
          0.4,
        );
      }
    }
    for (const pos of positions) {
      const kind = pos.record.classification.kind;
      const color = kind === CausalKind.IntentionalClick ? CINNABAR : kind === CausalKind.ConditionalEntanglement ? GOLD : AZURITE;
      const selected = pos.record.id === this.selectedEventId;
      this.batch.disc(pos.x, pos.y, selected ? 5 : 3.5, 0.8, color, selected ? 1 : 0.85);
      if (selected) this.batch.ring(pos.x, pos.y, 8, 1.2, INK, 0.8);
      this.nodeRects.push({ id: pos.record.id, x: pos.x, y: pos.y });
      this.hitRegions.push({
        rect: { x: pos.x - 8, y: pos.y - 8, w: 16, h: 16 },
        label: `event:${pos.record.id}`,
        action: () => {
          this.selectedEventId = pos.record.id;
          this.dirty = true;
        },
      });
    }

    // Side inspector.
    const side = layout.side;
    let sy = this.sectionTitle(side, "机枢剧场", layout.fontPx);
    const selected = this.selectedEventId === null ? null : this.causal.findById(this.selectedEventId);
    const counts = { click: 0, conditional: 0, autonomous: 0 };
    for (const e of events) {
      if (e.classification.kind === CausalKind.IntentionalClick) counts.click += 1;
      else if (e.classification.kind === CausalKind.ConditionalEntanglement) counts.conditional += 1;
      else counts.autonomous += 1;
    }
    const rows = [
      `日志 共 ${events.length} 条 容量 ${this.causal.readbackBytes} 读回`,
      `直接输入 ${counts.click} 条件纠缠 ${counts.conditional} 自主 ${counts.autonomous}`,
      "",
      selected === null
        ? "点击节点"
        : `事件 ${selected.id} 序号 ${selected.seq} 循环 ${selected.cycle}`,
      selected === null ? "" : `类别 ${
        selected.classification.kind === CausalKind.IntentionalClick
          ? "直接输入"
          : selected.classification.kind === CausalKind.ConditionalEntanglement
            ? "条件纠缠"
            : "自主"
      } 残差 ${selected.classification.mdlResidual.toFixed(3)}`,
      selected === null ? "" : `父事件 ${selected.classification.parentId < 0 ? "无" : selected.classification.parentId}`,
      selected === null ? "" : this.causal.explain(selected),
    ];
    for (const row of rows) {
      if (row === "") {
        sy += layout.linePx * 0.5;
        continue;
      }
      for (const line of this.wrap(row, innerWidth(side, 14), layout.smallPx).slice(0, 4)) {
        if (sy > side.y + side.h - 10) break;
        this.batch.text(line, side.x + 14, sy, layout.smallPx, INK, 0.9);
        sy += layout.linePx;
      }
    }

    const f = layout.footer;
    const bh = Math.min(28, f.h - 24);
    let bx = f.x + 14;
    const by = f.y + 12;
    const step = (label: string, color: EditorialRgb, action: () => void): void => {
      const w = this.batch.measure(`[${label}]`, layout.smallPx) + 16;
      if (bx + w > f.x + f.w - 14) return;
      this.button({ x: bx, y: by, w, h: bh }, label, layout.smallPx, color, action);
      bx += w + 8;
    };
    step("记录", AZURITE, () => this.recordEvent("command"));
    step("命令", GOLD, () => this.ports.submitCommand("help"));
    step("回溯", CINNABAR, () => {
      const list = this.causal.snapshot();
      const last = list[list.length - 1];
      this.selectedEventId = last?.id ?? null;
    });
    step("返回", INK, () => this.ports.requestMode(1));
    this.batch.text("点击节点读取真实日志与分类", f.x + 14, f.y + f.h - 10, layout.smallPx, INK, 0.6);
  }

  // ── input ────────────────────────────────────────────────────────────────

  /** Consumes a click when it lands on a registered panel region. */
  public hitTest(x: number, y: number): boolean {
    if (this.mode === null || this.layout === null) return false;
    const tab = hitTab(this.layout, x, y);
    if (tab !== null) {
      this.activeTab = tab.id;
      this.view = Math.max(0, tab.id - 1);
      if (this.mode === 2 && tab.id >= 1) this.braiding.setStage((tab.id - 1) as 0 | 1 | 2 | 3);
      this.dirty = true;
      return true;
    }
    for (let i = this.hitRegions.length - 1; i >= 0; i -= 1) {
      const r = this.hitRegions[i]!.rect;
      if (x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h) {
        this.hitRegions[i]!.action();
        return true;
      }
    }
    // The panel itself absorbs the click so it never becomes a world gesture.
    return this.layout !== null && x >= this.layout.sheet.x && y >= this.layout.sheet.y && x < this.layout.sheet.x + this.layout.sheet.w && y < this.layout.sheet.y + this.layout.sheet.h;
  }

  /** Returns true when the key was consumed by the tool. */
  public handleKey(key: string, nowMs = this.ports.nowMs()): boolean {
    if (this.mode === null) return false;
    switch (key) {
      case " ":
        if (this.mode === 2 && this.braiding.currentStage === 3) this.braiding.zenoStep(nowMs);
        else this.ports.togglePause();
        return true;
      case "Tab":
        if (this.mode === 2) {
          this.braiding.advanceStage(nowMs);
          this.activeTab = this.braiding.currentStage + 1;
        } else {
          this.view = (this.view + 1) % 4;
        }
        this.dirty = true;
        return true;
      case "Enter":
        if (this.mode === 2) this.braiding.weave(nowMs);
        else if (this.mode === 3) this.roots.solveAll(32);
        else this.recordEvent("command");
        return true;
      case ".":
        if (this.mode === 2) this.braiding.stepOnce(nowMs);
        return true;
      case "o":
      case "O":
        if (this.mode === 2) this.braiding.runOmega(nowMs);
        return true;
      case "z":
      case "Z":
        if (this.mode === 2) this.braiding.compareYz(nowMs);
        return true;
      case "i":
      case "I":
        if (this.mode === 3) this.fractal.injectBatch(2048);
        return true;
      case "Escape":
        this.leave();
        this.ports.requestMode(1);
        return true;
      default:
        return false;
    }
  }

  public snapshot(): DepthToolSnapshot {
    return {
      mode: this.mode,
      mode2: this.mode === 2 ? this.braiding.snapshot() : null,
      mode3: this.mode === 3 ? this.roots.snapshot() : null,
      fractal: this.mode === 3 ? this.fractal.snapshot() : null,
      causal: this.mode === 4 ? this.causal.snapshot() : [],
      selectedEventId: this.selectedEventId,
      view: this.view,
      activeTab: this.activeTab,
      layoutRect: this.layout?.sheet ?? null,
      tabs: this.layout?.tabs ?? [],
      nodes: this.nodeRects,
      selectedExplain:
        this.mode === 4 && this.selectedEventId !== null
          ? (() => {
            const record = this.causal.findById(this.selectedEventId);
            return record === null ? null : this.causal.explain(record);
          })()
          : null,
    };
  }
}

export { DEPTH_TAB_LABELS };

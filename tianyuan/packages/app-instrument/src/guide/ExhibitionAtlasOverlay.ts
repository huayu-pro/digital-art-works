import { EDITORIAL_GROUP_ATLAS } from "@tianyuan/shared-abi";
import type { CosmicSnapshot } from "@tianyuan/sim-wasm";
import type { EditorialBatch, EditorialRgb } from "@tianyuan/gpu-optics";
import { editorialRgb } from "@tianyuan/gpu-optics";
import { ATLAS_COPY, type AtlasEntryCopy } from "./guideCopy.ts";

/**
 * Round 13 full-screen atlas ("寰宇图谱"): four columns of law, gesture,
 * instrument and present-moment readouts, drawn entirely in the editorial
 * batch under `EDITORIAL_GROUP_ATLAS`.
 *
 * The overlay is a layout, not a DOM panel: opening reveals its group over
 * 0.45 s, closing fades it out, and while it is open the input router swallows
 * every world action. The "此刻" column refreshes at 1 Hz from one snapshot.
 */

export const ATLAS_REVEAL_SEC = 0.45;
const MARGIN = 84;
const GAP = 34;
const HEADER_BASELINE = 104;
const COLUMN_TOP = 204;
const NARROW_WIDTH = 980;

/**
 * Round 15: like the guide, the atlas keeps a light sheet and dark ink at
 * every polarity. A sheet and an ink that both invert their luminance have
 * to meet, and there the contrast ratio is 1:1.
 */
const INK_DAY = editorialRgb("#2a2418");
const INK_NIGHT = editorialRgb("#2a2418");
const GOLD_DAY = editorialRgb("#8a6420");
const GOLD_NIGHT = editorialRgb("#8a6420");
const CINNABAR = editorialRgb("#b03a22");
/** The atlas veil is the paper behind the ink, never the ink itself. */
const PAPER_DAY = editorialRgb("#e6dfcd");
const PAPER_NIGHT = editorialRgb("#e6dfcd");

export interface AtlasNowData {
  solarLongitudeDeg: number;
  solarTermName: string;
  huangjiLine: string;
  hexagramLine: string;
  ganzhiLine: string;
  clock: string;
  offset: string;
}

export function createAtlasNow(): AtlasNowData {
  return {
    solarLongitudeDeg: 0,
    solarTermName: "",
    huangjiLine: "",
    hexagramLine: "",
    ganzhiLine: "",
    clock: "",
    offset: "+08:00",
  };
}

/** Beijing wall clock (UTC+8) and its ISO offset, independent of the host zone. */
export function formatBeijingClock(now: Date): { clock: string; offset: string } {
  const shifted = new Date(now.getTime() + 8 * 3600 * 1000);
  const pad = (n: number, width = 2): string => n.toString().padStart(width, "0");
  const clock = `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())} ${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}:${pad(shifted.getUTCSeconds())}`;
  return { clock, offset: "+08:00" };
}

/** Fills the reused present-moment record from one cosmic snapshot. */
export function updateAtlasNow(out: AtlasNowData, snapshot: CosmicSnapshot, now: Date): AtlasNowData {
  const h = snapshot.huangji;
  out.solarLongitudeDeg = snapshot.solarLongitudeDeg;
  out.solarTermName = snapshot.solarTermName;
  out.huangjiLine = `${ATLAS_COPY.ordinal}${h.yuan}${ATLAS_COPY.yuan} ${ATLAS_COPY.ordinal}${h.hui}${ATLAS_COPY.hui} ${ATLAS_COPY.ordinal}${h.yun}${ATLAS_COPY.yun} ${ATLAS_COPY.ordinal}${h.shi}${ATLAS_COPY.shi}`;
  out.hexagramLine = `${ATLAS_COPY.yunHexLabel}${h.yunHex} ${ATLAS_COPY.shiHexLabel}${h.shiHex} ${ATLAS_COPY.nianHexLabel}${h.nianHex}`;
  out.ganzhiLine = `${h.huiBranch} ${snapshot.ganzhi.year}${ATLAS_COPY.ganzhiYear} ${snapshot.ganzhi.month}${ATLAS_COPY.ganzhiMonth} ${snapshot.ganzhi.day}${ATLAS_COPY.ganzhiDay} ${snapshot.ganzhi.shichen}${ATLAS_COPY.ganzhiHour}`;
  const clock = formatBeijingClock(now);
  out.clock = clock.clock;
  out.offset = clock.offset;
  return out;
}

export interface AtlasState {
  open: boolean;
  reveal: number;
  daylight: boolean;
  now: AtlasNowData;
}

export interface AtlasHit {
  readonly close: boolean;
  readonly inside: boolean;
}

export class ExhibitionAtlasOverlay {
  private readonly batch: EditorialBatch;
  private panelX = 0;
  private panelY = 0;
  private panelW = 0;
  private panelH = 0;
  private closeRect = new Float32Array(4);
  private cachedReveal = Number.NaN;
  private cachedDaylight = false;
  private drawnNow: AtlasNowData = createAtlasNow();

  public constructor(batch: EditorialBatch) {
    this.batch = batch;
  }

  /** Draws the atlas; returns false when fully closed (nothing added). */
  public layout(state: AtlasState): boolean {
    if (!state.open && state.reveal <= 0.002) return false;
    const alpha = Math.max(0, Math.min(1, state.reveal));
    const ink = state.daylight ? INK_DAY : INK_NIGHT;
    const gold = state.daylight ? GOLD_DAY : GOLD_NIGHT;
    const paper = state.daylight ? PAPER_DAY : PAPER_NIGHT;
    const batch = this.batch;
    batch.veil(0, 0, viewportWidth, viewportHeight, 60, paper, alpha * 0.975, EDITORIAL_GROUP_ATLAS);
    const panelTop = HEADER_BASELINE + 34;
    const panelBottom = viewportHeight - 58;
    this.panelX = MARGIN;
    this.panelY = panelTop;
    this.panelW = Math.max(200, viewportWidth - MARGIN * 2);
    this.panelH = Math.max(120, panelBottom - panelTop);
    batch.rule(this.panelX, panelTop, this.panelW, 0.8, gold, alpha * 0.42, EDITORIAL_GROUP_ATLAS);

    // Header.
    batch.text(ATLAS_COPY.title, MARGIN, HEADER_BASELINE, 20, gold, alpha * 0.95, 0, EDITORIAL_GROUP_ATLAS);
    const closeLabel = "合卷";
    const closeWidth = batch.measure(closeLabel, 12);
    const closeX = viewportWidth - MARGIN - closeWidth;
    const latinWidth = batch.measure(ATLAS_COPY.latin, 9.5, 0.12);
    batch.text(ATLAS_COPY.latin, closeX - 34 - latinWidth, HEADER_BASELINE - 2, 9.5, ink, alpha * 0.5, 0.12, EDITORIAL_GROUP_ATLAS);
    this.closeRect[0] = closeX - 10;
    this.closeRect[1] = HEADER_BASELINE - 26;
    this.closeRect[2] = closeWidth + 20;
    this.closeRect[3] = 34;
    batch.text(closeLabel, closeX, HEADER_BASELINE - 6, 12, CINNABAR, alpha * 0.9, 0, EDITORIAL_GROUP_ATLAS);

    const narrow = viewportWidth < NARROW_WIDTH;
    const columns = narrow ? 2 : 4;
    const rows = narrow ? 2 : 1;
    const columnGap = narrow ? 44 : GAP;
    const columnWidth = (this.panelW - columnGap * (columns - 1)) / columns;
    const rowHeight = (this.panelH - 24) / rows;
    const heading = ATLAS_COPY.lawsHeading;
    const headings = [ATLAS_COPY.lawsHeading, ATLAS_COPY.gesturesHeading, ATLAS_COPY.instrumentsHeading, ATLAS_COPY.nowHeading];
    for (let i = 0; i < 4; i += 1) {
      const col = i % columns;
      const row = Math.floor(i / columns);
      const x = this.panelX + col * (columnWidth + columnGap);
      const y = COLUMN_TOP + row * rowHeight;
      batch.text(headings[i] ?? heading, x, y, 12.5, gold, alpha * 0.9, 0.04, EDITORIAL_GROUP_ATLAS);
      batch.rule(x, y + 9, 26, 0.8, CINNABAR, alpha * 0.6, EDITORIAL_GROUP_ATLAS);
      const entryTop = y + 34;
      if (i === 0) this.drawEntries(ATLAS_COPY.laws, x, entryTop, columnWidth, ink, gold, alpha);
      else if (i === 1) this.drawEntries(ATLAS_COPY.gestures, x, entryTop, columnWidth, ink, gold, alpha);
      else if (i === 2) this.drawEntries(ATLAS_COPY.instruments, x, entryTop, columnWidth, ink, gold, alpha);
      else this.drawNow(state.now, x, entryTop, ink, gold, alpha);
    }
    this.drawFooter(ink, alpha);
    this.cachedReveal = state.reveal;
    this.cachedDaylight = state.daylight;
    this.drawnNow = state.now;
    return true;
  }

  private drawEntries(entries: readonly AtlasEntryCopy[], x: number, top: number, width: number, ink: EditorialRgb, gold: EditorialRgb, alpha: number): void {
    const batch = this.batch;
    const size = 10;
    const lineHeight = 18;
    let y = top;
    for (const entry of entries) {
      batch.text(entry.key, x, y, size, gold, alpha * 0.97, 0, EDITORIAL_GROUP_ATLAS);
      y += lineHeight;
      y = this.drawWrapped(entry.text, x, y, width, size, ink, alpha * 0.9, lineHeight);
      y += 12;
    }
  }

  private drawNow(now: AtlasNowData, x: number, top: number, ink: EditorialRgb, gold: EditorialRgb, alpha: number): void {
    const batch = this.batch;
    const size = 10;
    const lineHeight = 18;
    let y = top;
    batch.text(`${ATLAS_COPY.solarLongitude} ${now.solarLongitudeDeg.toFixed(2)}${ATLAS_COPY.degree} · ${now.solarTermName}`, x, y, size, ink, alpha * 0.85, 0, EDITORIAL_GROUP_ATLAS);
    y += lineHeight;
    batch.text(now.huangjiLine, x, y, size, ink, alpha * 0.82, 0, EDITORIAL_GROUP_ATLAS);
    y += lineHeight;
    batch.text(now.hexagramLine, x, y, size, ink, alpha * 0.82, 0, EDITORIAL_GROUP_ATLAS);
    y += lineHeight;
    batch.text(now.ganzhiLine, x, y, size, ink, alpha * 0.82, 0, EDITORIAL_GROUP_ATLAS);
    y += lineHeight + 4;
    batch.text(now.clock, x, y, size + 0.5, gold, alpha * 0.9, 0.02, EDITORIAL_GROUP_ATLAS);
    y += lineHeight;
    batch.text(`UTC${now.offset}`, x, y, size, ink, alpha * 0.6, 0, EDITORIAL_GROUP_ATLAS);
  }

  /** Character-wraps a run into the column; returns the next baseline. */
  private drawWrapped(text: string, x: number, baseline: number, width: number, size: number, ink: EditorialRgb, alpha: number, lineHeight: number): number {
    const batch = this.batch;
    let line = "";
    let y = baseline;
    for (let i = 0; i < text.length; i += 1) {
      const char = text[i] ?? "";
      const candidate = line + char;
      // Do not strand a single final character on its own line.
      if (line.length > 0 && batch.measure(candidate, size) > width && text.length - i > 2) {
        batch.text(line, x, y, size, ink, alpha, 0, EDITORIAL_GROUP_ATLAS);
        y += lineHeight;
        line = char;
      } else {
        line = candidate;
      }
    }
    if (line.length > 0) batch.text(line, x, y, size, ink, alpha, 0, EDITORIAL_GROUP_ATLAS);
    return y;
  }

  private drawFooter(ink: EditorialRgb, alpha: number): void {
    const batch = this.batch;
    const width = batch.measure(ATLAS_COPY.footer, 9.5);
    batch.text(ATLAS_COPY.footer, (viewportWidth - width) * 0.5, viewportHeight - 28, 9.5, ink, alpha * 0.5, 0, EDITORIAL_GROUP_ATLAS);
  }

  /** Resolves where a point lands relative to the panel and close control. */
  public hitTest(x: number, y: number): AtlasHit {
    const c = this.closeRect;
    const close = x >= (c[0] ?? 0) && x <= (c[0] ?? 0) + (c[2] ?? 0) && y >= (c[1] ?? 0) && y <= (c[1] ?? 0) + (c[3] ?? 0);
    const inside = x >= this.panelX && x <= this.panelX + this.panelW && y >= this.panelY && y <= this.panelY + this.panelH;
    return { close, inside };
  }

  public get cachedRevealValue(): number {
    return this.cachedReveal;
  }

  public get cachedDaylightValue(): boolean {
    return this.cachedDaylight;
  }

  public get cachedNow(): AtlasNowData {
    return this.drawnNow;
  }
}

let viewportWidth = 1280;
let viewportHeight = 720;

export function setAtlasViewport(width: number, height: number): void {
  viewportWidth = Math.max(1, width);
  viewportHeight = Math.max(1, height);
}

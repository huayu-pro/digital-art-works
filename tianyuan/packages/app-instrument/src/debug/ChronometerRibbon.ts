import type { EditorialBatch, EditorialRgb } from "@tianyuan/gpu-optics";
import type { ChronometerSnapshot } from "../temporal/ChronometerController.ts";
import type { ChronometerEventMark, ChronometerEventKind } from "../temporal/TimelineTelemetryRing.ts";

/**
 * Round 15 — 「流年刻漏」the 600-frame time ribbon.
 *
 * Pure layout and typesetting: every mark, tick and label becomes an
 * instance of the existing editorial batch, so the timeline adds **no DOM
 * nodes** and costs one instanced draw.
 *
 * Geometry (CSS px):
 *   - the ribbon owns the bottom band of the viewport, between the five-realm
 *     compass and the window edge;
 *   - 600 logical frames map across the usable width;
 *   - a major tick every 60 frames (one second), a minor tick every 10.
 */

export const RIBBON_HEIGHT = 56;
export const RIBBON_HEIGHT_NARROW = 48;
export const RIBBON_NARROW_WIDTH = 900;
export const RIBBON_MARGIN_X = 34;
export const RIBBON_BOTTOM_INSET = 2;

/** The four event classes the ribbon marks, with their mark geometry. */
export const RIBBON_EVENT_STYLE: Record<
  ChronometerEventKind,
  { readonly kind: "disc" | "rule" | "ring"; readonly offset: number }
> = Object.freeze({
  entropy: { kind: "disc", offset: 0 },
  pressure: { kind: "rule", offset: -1 },
  crackle: { kind: "disc", offset: -2 },
  collapse: { kind: "ring", offset: -3 },
});

export interface RibbonRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly baseline: number;
  readonly trackX: number;
  readonly trackWidth: number;
}

export interface RibbonPalette {
  readonly ink: EditorialRgb;
  readonly accent: EditorialRgb;
  readonly cinnabar: EditorialRgb;
  readonly muted: EditorialRgb;
}

export interface RibbonLayoutInput {
  readonly cssWidth: number;
  readonly cssHeight: number;
  readonly frames: number;
}

export function layoutRibbon(input: RibbonLayoutInput): RibbonRect {
  const height = input.cssWidth < RIBBON_NARROW_WIDTH ? RIBBON_HEIGHT_NARROW : RIBBON_HEIGHT;
  const width = Math.max(64, input.cssWidth - RIBBON_MARGIN_X * 2);
  const top = input.cssHeight - height - RIBBON_BOTTOM_INSET;
  const trackX = RIBBON_MARGIN_X;
  const trackWidth = width;
  return {
    x: trackX,
    y: top,
    width,
    height,
    baseline: top + height - 16,
    trackX,
    trackWidth,
  };
}

/** Map a frame index to its x coordinate on the track. */
export function ribbonFrameToX(rect: RibbonRect, frame: number, frames: number): number {
  if (frames <= 1) return rect.trackX;
  const t = Math.min(1, Math.max(0, frame / (frames - 1)));
  return rect.trackX + t * rect.trackWidth;
}

/** Map an x coordinate back to a frame index. */
export function ribbonXToFrame(rect: RibbonRect, x: number, frames: number): number {
  if (rect.trackWidth <= 0) return 0;
  const t = Math.min(1, Math.max(0, (x - rect.trackX) / rect.trackWidth));
  return Math.round(t * (frames - 1));
}

/** True when the point is inside the ribbon band. */
export function ribbonHit(rect: RibbonRect, x: number, y: number): boolean {
  return x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height;
}

export interface RibbonDrawInput {
  readonly batch: EditorialBatch;
  readonly rect: RibbonRect;
  readonly snapshot: ChronometerSnapshot;
  readonly events: readonly ChronometerEventMark[];
  readonly palette: RibbonPalette;
  readonly frames: number;
  readonly label: string;
  readonly seekLabel: string;
  readonly branchLabel: string;
  readonly frameLabel: string;
}

/**
 * Draw the ribbon. Nothing here allocates: the labels are precomputed
 * strings and the marks are drawn with the batch's primitive helpers.
 */
export function drawChronometerRibbon(input: RibbonDrawInput): void {
  const { batch, rect, snapshot, palette } = input;
  const frames = Math.max(1, input.frames);

  // The track.
  batch.rule(rect.trackX, rect.baseline, rect.trackWidth, 0.7, palette.ink, 0.34);

  // Minor ticks every 10 frames, major ticks every 60 (one second at 60 FPS).
  const minorStride = 10;
  const majorStride = 60;
  const first = Math.max(0, snapshot.headFrame - frames + 1);
  const last = snapshot.headFrame;
  const span = Math.max(1, last - first);
  for (let f = first; f <= last; f += 1) {
    if (f < 0) continue;
    const relative = f - first;
    if (relative % majorStride !== 0 && relative % minorStride !== 0) continue;
    const x = ribbonFrameToX(rect, relative, span);
    const major = relative % majorStride === 0;
    batch.rule(x, rect.baseline, 0.7, major ? 8 : 4, palette.ink, major ? 0.42 : 0.18);
    if (major) {
      const seconds = ((f - snapshot.headFrame) / 60).toFixed(1);
      batch.text(seconds, x + 3, rect.baseline + 12, 9.5, palette.muted, 0.7);
    }
  }

  // The four real event classes.
  for (const event of input.events) {
    if (event.frameIndex < first || event.frameIndex > last) continue;
    const style = RIBBON_EVENT_STYLE[event.kind];
    const x = ribbonFrameToX(rect, event.frameIndex - first, span);
    const y = rect.baseline - 12 + style.offset * 4;
    if (style.kind === "disc") {
      batch.disc(x, y, 1.8, 1.2, palette.accent, 0.62);
    } else if (style.kind === "rule") {
      batch.rule(x - 0.4, y - 3, 0.8, 6, palette.cinnabar, 0.5);
    } else {
      batch.ring(x, y, 2.4, 0.7, palette.ink, 0.55);
    }
  }

  // The anchor (comparison mirror), the head (live) and the cursor.
  if (snapshot.anchorFrame >= first && snapshot.anchorFrame <= last) {
    const x = ribbonFrameToX(rect, snapshot.anchorFrame - first, span);
    for (let i = 0; i < 4; i += 1) {
      batch.rule(x, rect.baseline - 20 + i * 5, 0.7, 3, palette.muted, 0.55);
    }
  }
  const headX = ribbonFrameToX(rect, Math.max(0, last - first), span);
  batch.rule(headX, rect.baseline - 22, 0.9, 22, palette.accent, 0.62);

  const cursorRelative = Math.min(span, Math.max(0, snapshot.cursorFrame - first));
  const cursorX = ribbonFrameToX(rect, cursorRelative, span);
  batch.rule(cursorX, rect.baseline - 26, 1.1, 26, palette.cinnabar, 0.9);
  batch.triangleLeft(cursorX, rect.baseline - 30, 7, palette.cinnabar, 0.9);

  // The labels.
  batch.text(input.label, rect.x, rect.y + 13, 11.5, palette.ink, 0.86);
  batch.text(input.frameLabel, rect.x + 74, rect.y + 13, 10.5, palette.accent, 0.8);
  batch.text(input.branchLabel, rect.x + 150, rect.y + 13, 10.5, palette.muted, 0.7);
  if (snapshot.seeking || snapshot.seekState === "error") {
    batch.text(input.seekLabel, rect.x + rect.width - 96, rect.y + 13, 10.5, palette.cinnabar, 0.9);
  }
}

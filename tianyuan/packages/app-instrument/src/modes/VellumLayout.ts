/**
 * Round 14 depth-tool layout.
 *
 * The three deep tools (Mode 2 braiding, Mode 3 counting rods, Mode 4 causal
 * threads) are typeset on the high-resolution editorial canvas, not inside the
 * 256×128 world character matrix. This module is pure geometry: it decides
 * where each vellum panel, tab, plot and text column sits in CSS pixels for a
 * given viewport. Nothing here touches the GPU, so the layout is unit-testable
 * and identical on WebGPU and WebGL2.
 */

import { DEPTH_TAB_LABELS } from "./depthCopy.ts";

export interface DepthRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface DepthTab {
  readonly id: number;
  readonly label: string;
  readonly rect: DepthRect;
}

export type DepthToolMode = 2 | 3 | 4;

export interface DepthLayout {
  readonly mode: DepthToolMode;
  /** Full vellum sheet, inset from the viewport by the outer margin. */
  readonly sheet: DepthRect;
  /** Tab strip across the top of the sheet. */
  readonly tabBar: DepthRect;
  readonly tabs: readonly DepthTab[];
  /** Primary scroll or plot area (left column). */
  readonly canvas: DepthRect;
  /** Secondary evidence column (right). */
  readonly side: DepthRect;
  /** Command line and stage controls (bottom). */
  readonly footer: DepthRect;
  readonly fontPx: number;
  readonly smallPx: number;
  readonly linePx: number;
  readonly tabFontPx: number;
}

export const DEPTH_OUTER_MARGIN = 20;
export const DEPTH_TAB_HEIGHT = 34;
export const DEPTH_FOOTER_HEIGHT = 64;
export const DEPTH_GUTTER = 18;

const TAB_LABELS: Readonly<Record<DepthToolMode, readonly string[]>> = DEPTH_TAB_LABELS;

/** Clamp a rect to the viewport and guarantee a usable minimum size. */
function clampRect(x: number, y: number, w: number, h: number, cssW: number, cssH: number): DepthRect {
  const x0 = Math.max(0, Math.min(cssW, x));
  const y0 = Math.max(0, Math.min(cssH, y));
  const x1 = Math.max(x0 + 1, Math.min(cssW, x + w));
  const y1 = Math.max(y0 + 1, Math.min(cssH, y + h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/**
 * Lays out one depth tool. The tab strip always holds `TAB_LABELS[mode]`;
 * the first tab is the tool badge and is not a stage control, so it gets a
 * fixed narrower width.
 */
export function layoutDepthTool(mode: DepthToolMode, cssW: number, cssH: number): DepthLayout {
  const width = Math.max(320, cssW);
  const height = Math.max(240, cssH);
  const margin = Math.min(DEPTH_OUTER_MARGIN, Math.floor(Math.min(width, height) * 0.05));
  const sheet = clampRect(margin, margin, width - margin * 2, height - margin * 2, width, height);

  const tabBar = clampRect(sheet.x, sheet.y, sheet.w, DEPTH_TAB_HEIGHT, width, height);
  const labels = TAB_LABELS[mode];
  const badgeW = Math.min(96, sheet.w * 0.22);
  const stageCount = labels.length - 1;
  const stageW = Math.max(44, (sheet.w - badgeW) / Math.max(1, stageCount));
  const tabs: DepthTab[] = [];
  let cursor = sheet.x;
  labels.forEach((label, index) => {
    const w = index === 0 ? badgeW : stageW;
    const clipped = Math.min(w, sheet.x + sheet.w - cursor);
    if (clipped > 0.5) {
      tabs.push({ id: index, label, rect: { x: cursor, y: tabBar.y, w: clipped, h: tabBar.h } });
    }
    cursor += clipped;
  });

  const contentTop = tabBar.y + tabBar.h + DEPTH_GUTTER;
  const footerH = Math.min(DEPTH_FOOTER_HEIGHT, Math.max(40, sheet.h * 0.16));
  const footer = clampRect(
    sheet.x,
    sheet.y + sheet.h - footerH,
    sheet.w,
    footerH,
    width,
    height,
  );
  const contentH = Math.max(60, footer.y - contentTop - DEPTH_GUTTER);
  const sideW = Math.max(150, Math.min(sheet.w * 0.36, sheet.w - 220));
  const canvasW = Math.max(120, sheet.w - sideW - DEPTH_GUTTER);

  const canvas = clampRect(sheet.x, contentTop, canvasW, contentH, width, height);
  const side = clampRect(sheet.x + canvasW + DEPTH_GUTTER, contentTop, sideW, contentH, width, height);

  const fontPx = Math.max(11, Math.min(18, Math.round(Math.min(width, height) / 48)));
  const smallPx = Math.max(9, fontPx - 3);
  return {
    mode,
    sheet,
    tabBar,
    tabs,
    canvas,
    side,
    footer,
    fontPx,
    smallPx,
    linePx: Math.round(fontPx * 1.55),
    tabFontPx: Math.max(11, Math.min(16, Math.round(fontPx * 0.95))),
  };
}

/**
 * Width of an internal text column after padding, never below one glyph.
 * Shared by the sessions so the layout and the text wrap agree exactly.
 */
export function innerWidth(rect: DepthRect, pad = 14): number {
  return Math.max(1, rect.w - pad * 2);
}

/** Number of text rows that fit inside a panel at `linePx`. */
export function rowCapacity(rect: DepthRect, linePx: number, pad = 14, topReserve = 0): number {
  return Math.max(0, Math.floor((rect.h - pad * 2 - topReserve) / linePx));
}

/** True when the CSS point lies inside the rect (half-open on the far edge). */
export function hitRect(rect: DepthRect, x: number, y: number): boolean {
  return x >= rect.x && y >= rect.y && x < rect.x + rect.w && y < rect.y + rect.h;
}

/** The topmost tab under a point, or null. */
export function hitTab(layout: DepthLayout, x: number, y: number): DepthTab | null {
  for (const tab of layout.tabs) {
    if (hitRect(tab.rect, x, y)) return tab;
  }
  return null;
}

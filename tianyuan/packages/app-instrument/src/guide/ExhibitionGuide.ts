import {
  EXHIBITION_REALM_COUNT,
  EXHIBITION_REALM_LOG10,
  nearestExhibitionRealm,
} from "@tianyuan/shared-abi";
import type { EditorialBatch, EditorialRgb } from "@tianyuan/gpu-optics";
import { editorialRgb } from "@tianyuan/gpu-optics";
import {
  COMPASS_COPY,
  COMPASS_GESTURE_COUNT,
  REALM_COPY,
  SPINE_COPY,
  STATUS_COPY,
} from "./guideCopy.ts";
import { hudPalette, type HudPalette } from "@tianyuan/shared-abi";

/**
 * Round 13 MSDF exhibition guide: the left spine of five realm bookmarks, the
 * bottom status string, the five-gesture compass, the right scale vernier, the
 * arrival note and the one-line whisper.
 *
 * Everything becomes instances in one batch; layout is skipped entirely while
 * the drawn state is unchanged, so a still guide allocates nothing and the
 * change tracker presents no frames. Hit-testing reads preallocated rects and
 * returns a stable packed id, never a temporary object.
 */

export const HIT_NONE = -1;
export const HIT_SPINE = 1;
export const HIT_VERNIER = 2;
const HIT_KIND_SHIFT = 4;

export function packHit(kind: number, realm: number): number {
  return kind | (realm << HIT_KIND_SHIFT);
}

export function hitKind(id: number): number {
  return id & ((1 << HIT_KIND_SHIFT) - 1);
}

export function hitRealm(id: number): number {
  return id >> HIT_KIND_SHIFT;
}

const MAX_HITS = 16;
const SCALE_VERNIER_MIN = -6.4;
const SCALE_VERNIER_MAX = 4.9;

/**
 * Round 15: the guide keeps its *contrast role* across the whole polarity
 * transition — dark ink on a light 蝉翼宣 sheet — because a substrate and an
 * ink that both invert their luminance must meet somewhere, and there the
 * WCAG ratio collapses to 1:1. The polarity is expressed by the sheet's
 * tint, its opacity and the accent hues; the world behind carries the
 * inversion itself.
 */
const CINNABAR = editorialRgb("#b03a22");

const SPINE_X = 34;
const SPINE_TOP = 96;
const BOOKMARK_PITCH = 104;
const NOTE_FADE_MS = 5000;

export interface GuideState {
  realm: number;
  targetRealm: number;
  flying: boolean;
  scaleLog10: number;
  mode: number;
  polarityYin: boolean;
  /** Round 15: the continuous polarity in [0,1]; drives the HUD palette. */
  polarity: number;
  /** Round 15: the 流年刻漏 ribbon owns the bottom band while it is open. */
  suppressBottom: boolean;
  architectureName: string;
  /** `DiscoveryJournal` masks. */
  gestureMask: number;
  actionMask: number;
  /** `performance.now()` when each compass gesture was first lit. */
  gestureLitAt: Float64Array;
  /** Single-line whisper; empty means none. */
  whisper: string;
  /** Arrival note realm, or -1. */
  noteRealm: number;
  noteAtMs: number;
  nowMs: number;
  atlasOpen: boolean;
  guideOpacity: number;
  daylight: boolean;
}

export function createGuideState(): GuideState {
  return {
    realm: 0,
    targetRealm: 0,
    flying: false,
    scaleLog10: 0,
    mode: 1,
    polarityYin: false,
    polarity: 0,
    suppressBottom: false,
    architectureName: "",
    gestureMask: 0,
    actionMask: 0,
    gestureLitAt: new Float64Array(COMPASS_GESTURE_COUNT).fill(-Infinity),
    whisper: "",
    noteRealm: -1,
    noteAtMs: 0,
    nowMs: 0,
    atlasOpen: false,
    guideOpacity: 0,
    daylight: true,
  };
}

function mapScale(log10: number, top: number, bottom: number): number {
  const t = (log10 - SCALE_VERNIER_MIN) / (SCALE_VERNIER_MAX - SCALE_VERNIER_MIN);
  return top + (bottom - top) * Math.max(0, Math.min(1, t));
}

export class ExhibitionGuide {
  private readonly batch: EditorialBatch;
  private readonly hits = new Float32Array(MAX_HITS * 4);
  private readonly ids = new Int32Array(MAX_HITS).fill(HIT_NONE);
  private hitCount = 0;
  // Cached drawn-state values; a frame whose inputs equal these is skipped.
  private cachedRealm = -1;
  private cachedTarget = -1;
  private cachedFlying = false;
  private cachedScale = Number.NaN;
  private cachedMode = -1;
  private cachedPolarity = -1;
  private cachedArchitecture = "\u0000";
  private cachedGestures = -1;
  private cachedActions = -1;
  private cachedWhisper = "\u0000";
  private cachedNoteRealm = -2;
  private cachedNoteAt = Number.NaN;
  private cachedAtlas = false;
  private cachedOpacity = Number.NaN;
  private cachedDaylight = false;
  private cachedSuppressBottom = false;
  private cachedNowBucket = -1;
  private statusLine = "";
  private scaleLine = "";

  public constructor(batch: EditorialBatch) {
    this.batch = batch;
  }

  /** Lays out the guide; returns the instance count (0 when unchanged). */
  public layout(state: GuideState, force = false): number {
    if (!force && !this.isDirty(state)) return this.batch.count;
    this.cacheState(state);
    const batch = this.batch;
    // The caller resets the batch for the whole editorial layer.
    const o = Math.max(0, Math.min(1, state.guideOpacity));
    if (o <= 0.002) {
      this.hitCount = 0;
      return batch.count;
    }
    this.hitCount = 0;
    const palette = hudPalette(state.polarity);
    const ink = palette.ink;
    const gold = palette.accent;
    const dim = state.atlasOpen ? o * 0.28 : o;
    this.drawScrims(state, dim, palette);
    this.drawSpine(state, ink, gold, dim);
    this.drawVernier(state, ink, gold, dim);
    if (!state.suppressBottom) {
      this.drawCompass(state, ink, gold, dim);
      this.drawStatus(state, ink, gold, dim);
    }
    this.drawNote(state, ink, gold, o);
    this.drawWhisper(state, ink, o);
    return batch.count;
  }

  public isDirty(state: GuideState): boolean {
    return (
      state.realm !== this.cachedRealm ||
      state.targetRealm !== this.cachedTarget ||
      state.flying !== this.cachedFlying ||
      Math.abs(state.scaleLog10 - this.cachedScale) > 0.004 ||
      state.mode !== this.cachedMode ||
      Math.abs(state.polarity - this.cachedPolarity) > 0.004 ||
      state.architectureName !== this.cachedArchitecture ||
      state.gestureMask !== this.cachedGestures ||
      state.actionMask !== this.cachedActions ||
      state.whisper !== this.cachedWhisper ||
      state.noteRealm !== this.cachedNoteRealm ||
      state.noteAtMs !== this.cachedNoteAt ||
      state.atlasOpen !== this.cachedAtlas ||
      Math.abs(state.guideOpacity - this.cachedOpacity) > 0.003 ||
      state.daylight !== this.cachedDaylight ||
      state.suppressBottom !== this.cachedSuppressBottom ||
      // The compass bloom and the note fade are the only time-driven draws.
      this.timeBucket(state) !== this.cachedNowBucket
    );
  }

  /** 1/10 s buckets while a time-driven element is visible, else a constant. */
  private timeBucket(state: GuideState): number {
    let live = state.noteRealm >= 0 && state.nowMs - state.noteAtMs < NOTE_FADE_MS + 400;
    for (let g = 0; g < COMPASS_GESTURE_COUNT && !live; g += 1) {
      if (state.nowMs - (state.gestureLitAt[g] ?? -Infinity) < 900) live = true;
    }
    return live ? Math.floor(state.nowMs / 100) : -1;
  }

  private cacheState(state: GuideState): void {
    this.cachedRealm = state.realm;
    this.cachedTarget = state.targetRealm;
    this.cachedFlying = state.flying;
    this.cachedScale = state.scaleLog10;
    this.cachedMode = state.mode;
    this.cachedPolarity = state.polarity;
    this.cachedArchitecture = state.architectureName;
    this.cachedGestures = state.gestureMask;
    this.cachedActions = state.actionMask;
    this.cachedWhisper = state.whisper;
    this.cachedNoteRealm = state.noteRealm;
    this.cachedNoteAt = state.noteAtMs;
    this.cachedAtlas = state.atlasOpen;
    this.cachedOpacity = state.guideOpacity;
    this.cachedDaylight = state.daylight;
    this.cachedSuppressBottom = state.suppressBottom;
    this.cachedNowBucket = this.timeBucket(state);
  }

  private pushHit(id: number, x: number, y: number, w: number, h: number): void {
    if (this.hitCount >= MAX_HITS) return;
    const o = this.hitCount * 4;
    this.hits[o] = x;
    this.hits[o + 1] = y;
    this.hits[o + 2] = w;
    this.hits[o + 3] = h;
    this.ids[this.hitCount] = id;
    this.hitCount += 1;
  }

  /** Returns the packed hit id under a CSS-pixel point, or `HIT_NONE`. */
  public hitTest(x: number, y: number): number {
    for (let i = 0; i < this.hitCount; i += 1) {
      const o = i * 4;
      const hx = this.hits[o] ?? 0;
      const hy = this.hits[o + 1] ?? 0;
      const hw = this.hits[o + 2] ?? 0;
      const hh = this.hits[o + 3] ?? 0;
      if (x >= hx && x <= hx + hw && y >= hy && y <= hy + hh) {
        const id = this.ids[i] ?? HIT_NONE;
        // A tap near a vernier tick resolves to that realm.
        return hitKind(id) === HIT_VERNIER ? packHit(HIT_VERNIER, hitRealm(id)) : id;
      }
    }
    return HIT_NONE;
  }

  /** Soft paper washes keep the ink legible over a bright, busy world. */
  private drawScrims(state: GuideState, alpha: number, palette: HudPalette): void {
    if (state.atlasOpen) return;
    const batch = this.batch;
    const w = batchWidth(batch);
    const h = batchHeight(batch);
    const a = alpha * 0.82 * palette.sheetAlpha;
    batch.veil(0, 40, 152, Math.max(120, h - 190), 50, palette.sheet, a);
    batch.veil(w - 120, 70, 120, Math.max(120, h - 200), 44, palette.sheet, a);
    if (!state.suppressBottom) {
      batch.veil(0, h - 156, w, 156, 56, palette.sheet, a);
    }
  }

  private drawSpine(state: GuideState, ink: EditorialRgb, gold: EditorialRgb, alpha: number): void {
    const batch = this.batch;
    batch.vertical(SPINE_COPY.toggle, SPINE_X, SPINE_TOP, 13.5, ink, alpha * 0.72, 1.12);
    batch.rule(SPINE_X - 8, SPINE_TOP + 34, 16, 0.8, ink, alpha * 0.3);
    for (let realm = 0; realm < REALM_COPY.length; realm += 1) {
      const copy = REALM_COPY[realm];
      if (copy === undefined) continue;
      const top = SPINE_TOP + 70 + realm * BOOKMARK_PITCH;
      const current = realm === state.realm;
      const flying = state.flying && realm === state.targetRealm;
      if (current || flying) {
        batch.rule(SPINE_X - 15, top, 2, 86, flying ? gold : CINNABAR, alpha * 0.9);
      }
      batch.vertical(copy.numeral, SPINE_X, top + 4, 13, ink, alpha * (current ? 0.98 : 0.72), 1.14);
      batch.vertical(copy.name, SPINE_X + 21, top + 2, 17.5, current ? gold : ink, alpha * (current ? 1 : 0.88), 1.08);
      this.pushHit(packHit(HIT_SPINE, realm), SPINE_X - 18, top - 4, 62, 96);
    }
  }

  private drawVernier(state: GuideState, ink: EditorialRgb, gold: EditorialRgb, alpha: number): void {
    const batch = this.batch;
    const h = batchHeight(this.batch);
    const x = batchWidth(this.batch) - 46;
    const top = 118;
    const bottom = Math.max(top + 80, h - 132);
    batch.rule(x, top, 0.8, bottom - top, ink, alpha * 0.22);
    for (let realm = 0; realm < EXHIBITION_REALM_COUNT; realm += 1) {
      const log = EXHIBITION_REALM_LOG10[realm] ?? 0;
      const y = mapScale(log, top, bottom);
      const copy = REALM_COPY[realm];
      const current = realm === state.realm;
      batch.ring(x, y, current ? 3.6 : 2.6, 0.9, current ? gold : ink, alpha * (current ? 0.95 : 0.4));
      if (current) batch.disc(x, y, 1.6, 0.8, gold, alpha * 0.9);
      if (copy !== undefined) {
        batch.text(copy.vernierMark, x - 22, y + 4, 11.5, current ? gold : ink, alpha * (current ? 0.98 : 0.62));
      }
      this.pushHit(packHit(HIT_VERNIER, realm), x - 34, y - 14, 46, 28);
    }
    const py = mapScale(state.scaleLog10, top, bottom);
    batch.disc(x, py, 2.1, 1.1, CINNABAR, alpha * (state.flying ? 0.95 : 0.72));
  }

  private drawCompass(state: GuideState, ink: EditorialRgb, gold: EditorialRgb, alpha: number): void {
    const batch = this.batch;
    const w = batchWidth(this.batch);
    const h = batchHeight(this.batch);
    const spacing = 58;
    const baseX = w * 0.5 - (spacing * (COMPASS_GESTURE_COUNT - 1)) / 2;
    const y = h - 66;
    for (let g = 0; g < COMPASS_GESTURE_COUNT; g += 1) {
      const copy = COMPASS_COPY[g];
      if (copy === undefined) continue;
      const x = baseX + g * spacing;
      const tried = (state.gestureMask & (1 << g)) !== 0;
      const lit = state.gestureLitAt[g] ?? -Infinity;
      const elapsed = state.nowMs - lit;
      const bloom = elapsed >= 0 && elapsed < 900 ? 1 - elapsed / 900 : 0;
      const color = tried ? gold : ink;
      batch.ring(x, y - 14, 10.5, 0.9, color, alpha * (tried ? 0.85 : 0.3));
      if (bloom > 0) batch.disc(x, y - 14, 10.5 + 7 * bloom, 5, gold, alpha * 0.32 * bloom);
      batch.textCentered(copy.mark, x, y + 18, 10.5, color, alpha * (tried ? 0.95 : 0.55));
    }
  }

  private drawStatus(state: GuideState, ink: EditorialRgb, gold: EditorialRgb, alpha: number): void {
    const batch = this.batch;
    const w = batchWidth(this.batch);
    const h = batchHeight(this.batch);
    const baseline = h - 24;
    if (this.statusLine.length === 0) {
      let line = "";
      for (let realm = 0; realm < REALM_COPY.length; realm += 1) {
        const copy = REALM_COPY[realm];
        if (copy === undefined) continue;
        if (line.length > 0) line += ` ${SPINE_COPY.separator} `;
        line += `${copy.numeral} ${copy.name}`;
      }
      this.statusLine = line;
    }
    batch.text(this.statusLine, SPINE_X - 10, baseline, 10.5, ink, alpha * 0.72);
    const modeLabel = STATUS_COPY.modes[Math.max(0, Math.min(3, state.mode - 1))] ?? "";
    const polarity = state.polarityYin ? STATUS_COPY.polarityYin : STATUS_COPY.polarityYang;
    this.scaleLine = `${STATUS_COPY.scaleBase}^${state.scaleLog10.toFixed(2)}  ${modeLabel}  ${polarity}  ${state.architectureName}`;
    const width = batch.measure(this.scaleLine, 10.5);
    const x = Math.max(SPINE_X, w - 62 - width);
    batch.text(this.scaleLine, x, baseline, 10.5, gold, alpha * 0.95);
    batch.rule(SPINE_X - 10, baseline - 16, Math.max(0, w - 100), 0.7, ink, alpha * 0.18);
  }

  private drawNote(state: GuideState, ink: EditorialRgb, gold: EditorialRgb, alpha: number): void {
    if (state.noteRealm < 0) return;
    const copy = REALM_COPY[state.noteRealm];
    if (copy === undefined) return;
    const batch = this.batch;
    const w = batchWidth(this.batch);
    const elapsed = state.nowMs - state.noteAtMs;
    const fade = elapsed >= NOTE_FADE_MS ? 0 : 1 - elapsed / NOTE_FADE_MS;
    const x = w - 366;
    const y = 92;
    if (fade > 0) {
      batch.veil(x - 14, y - 12, 292, 92, 22, ink, alpha * 0.12 * fade);
      batch.rule(x - 14, y - 12, 292, 0.7, gold, alpha * 0.4 * fade);
    }
    const titleAlpha = alpha * (fade > 0 ? 0.55 + 0.4 * fade : 0.5);
    batch.text(copy.title, x, y + 10, 12.5, gold, titleAlpha);
    if (fade > 0) {
      batch.text(copy.noteLines[0], x, y + 34, 10.5, ink, alpha * 0.72 * fade);
      batch.text(copy.noteLines[1], x, y + 52, 10.5, ink, alpha * 0.6 * fade);
    }
  }

  private drawWhisper(state: GuideState, ink: EditorialRgb, alpha: number): void {
    let text = state.whisper;
    if (text.length === 0) {
      const copy = REALM_COPY[state.realm];
      if (copy !== undefined) {
        for (const hint of copy.hints) {
          if ((state.actionMask & (1 << hint.action)) === 0) {
            text = hint.text;
            break;
          }
        }
      }
    }
    if (text.length === 0 || state.atlasOpen) return;
    const batch = this.batch;
    const w = batchWidth(this.batch);
    const h = batchHeight(this.batch);
    batch.textCentered(text, w * 0.5, h - 98, 11.5, ink, alpha * 0.82);
  }

  /** Drops cached layout so the next frame redraws after an external reset. */
  public invalidate(): void {
    this.cachedRealm = -2;
    this.cachedScale = Number.NaN;
    this.cachedWhisper = "\u0000";
    this.statusLine = "";
  }

  /** Realm of the nearest vernier tick to a scale (debug helper). */
  public static nearestRealm(log10: number): number {
    return nearestExhibitionRealm(log10);
  }
}

// The guide is sized from the batch DPR-independent CSS viewport, which the
// runtime writes into the uniforms; these helpers keep the layout function
// pure by deriving it from the batch's last resize through module state.
let viewportWidth = 1280;
let viewportHeight = 720;

export function setGuideViewport(width: number, height: number): void {
  viewportWidth = Math.max(1, width);
  viewportHeight = Math.max(1, height);
}

function batchWidth(_batch: EditorialBatch): number {
  return viewportWidth;
}

function batchHeight(_batch: EditorialBatch): number {
  return viewportHeight;
}

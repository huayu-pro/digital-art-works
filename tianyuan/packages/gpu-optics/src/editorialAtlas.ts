import {
  EDITORIAL_ATLAS_PX_PER_EM,
  EDITORIAL_ATLAS_RANGE_EM,
  EDITORIAL_ATLAS_WIDTH,
  EDITORIAL_INSTANCE_FLOATS,
  EDITORIAL_MAX_INSTANCES,
  EditorialPrimitive,
} from "@tianyuan/shared-abi";

/**
 * Round 13 editorial typesetting: the MSDF font table and the instance batch.
 *
 * Layout happens in CSS pixels on the CPU. Every glyph, hairline, ring and
 * veil becomes one 16-float instance, and the whole batch is drawn with a
 * single instanced draw on the editorial canvas, independent of the world
 * camera. Building a batch allocates nothing: strings are walked by UTF-16
 * code unit (the inventory is BMP-only) and colours are preallocated.
 */

export interface EditorialAtlasManifest {
  readonly version: number;
  readonly generator: string;
  readonly font: string;
  readonly pxPerEm: number;
  readonly rangeEm: number;
  readonly width: number;
  readonly height: number;
  readonly fields: readonly string[];
  readonly glyphs: readonly (readonly number[])[];
  readonly sha256: string;
}

const MANIFEST_FIELDS = ["codepoint", "x", "y", "w", "h", "left", "bottom", "right", "top", "advance"] as const;
/** Per glyph: u0, v0, u1, v1 (normalised), left, bottom, right, top (em). */
const METRIC_STRIDE = 8;
/** Em-box top above the baseline used to stack upright vertical text. */
export const EDITORIAL_EM_ASCENT = 0.88;

export interface EditorialRgb {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

export function editorialRgb(hex: string): EditorialRgb {
  const value = Number.parseInt(hex.replace("#", ""), 16);
  if (!Number.isFinite(value) || hex.replace("#", "").length !== 6) throw new Error(`Invalid editorial colour ${hex}`);
  return Object.freeze({ r: ((value >> 16) & 0xff) / 255, g: ((value >> 8) & 0xff) / 255, b: (value & 0xff) / 255 });
}

export class EditorialFont {
  public readonly atlasWidth: number;
  public readonly atlasHeight: number;
  public readonly rangeEm: number;
  public readonly glyphCount: number;
  private readonly slots = new Map<number, number>();
  private readonly metrics: Float32Array;
  private readonly advances: Float32Array;
  private readonly inked: Uint8Array;
  private readonly reportedMissing = new Set<number>();

  private constructor(manifest: EditorialAtlasManifest) {
    if (manifest.version !== 1) throw new Error(`Unsupported editorial atlas version ${manifest.version}`);
    if (manifest.pxPerEm !== EDITORIAL_ATLAS_PX_PER_EM || manifest.rangeEm !== EDITORIAL_ATLAS_RANGE_EM || manifest.width !== EDITORIAL_ATLAS_WIDTH) {
      throw new Error("Editorial atlas manifest does not match the shared-abi layout");
    }
    if (manifest.fields.length !== MANIFEST_FIELDS.length || manifest.fields.some((field, index) => field !== MANIFEST_FIELDS[index])) {
      throw new Error("Editorial atlas manifest has an unexpected field order");
    }
    this.atlasWidth = manifest.width;
    this.atlasHeight = manifest.height;
    this.rangeEm = manifest.rangeEm;
    this.glyphCount = manifest.glyphs.length;
    this.metrics = new Float32Array(this.glyphCount * METRIC_STRIDE);
    this.advances = new Float32Array(this.glyphCount);
    this.inked = new Uint8Array(this.glyphCount);
    manifest.glyphs.forEach((entry, slot) => {
      const [codepoint = -1, x = 0, y = 0, w = 0, h = 0, left = 0, bottom = 0, right = 0, top = 0, advance = 0] = entry;
      if (codepoint < 0 || codepoint > 0x10ffff) throw new Error(`Editorial glyph outside Unicode: ${codepoint}`);
      this.slots.set(codepoint, slot);
      const base = slot * METRIC_STRIDE;
      this.metrics[base] = x / this.atlasWidth;
      this.metrics[base + 1] = y / this.atlasHeight;
      this.metrics[base + 2] = (x + w) / this.atlasWidth;
      this.metrics[base + 3] = (y + h) / this.atlasHeight;
      this.metrics[base + 4] = left;
      this.metrics[base + 5] = bottom;
      this.metrics[base + 6] = right;
      this.metrics[base + 7] = top;
      this.advances[slot] = advance;
      this.inked[slot] = w > 0 && h > 0 ? 1 : 0;
    });
  }

  public static fromManifest(manifest: EditorialAtlasManifest): EditorialFont {
    return new EditorialFont(manifest);
  }

  public has(codepoint: number): boolean {
    return this.slots.has(codepoint);
  }

  /** Codepoints requested at runtime that the atlas lacks (each reported once). */
  public get missingCodepoints(): readonly number[] {
    return [...this.reportedMissing];
  }

  /** Slot of a codepoint; a miss is reported loudly once and yields -1. */
  public slotOf(codepoint: number): number {
    const slot = this.slots.get(codepoint) ?? -1;
    if (slot < 0 && !this.reportedMissing.has(codepoint)) {
      this.reportedMissing.add(codepoint);
      console.error(`[R13 editorial] glyph U+${codepoint.toString(16).padStart(4, "0")} is missing from editorial-atlas.json; regenerate with \`pnpm --filter @tianyuan/msdf-pipeline editorial\``);
    }
    return slot;
  }

  public advanceEm(slot: number): number {
    return slot < 0 ? 0.5 : this.advances[slot] ?? 0.5;
  }

  public isInked(slot: number): boolean {
    return slot >= 0 && (this.inked[slot] ?? 0) === 1;
  }

  public metric(slot: number, field: number): number {
    return this.metrics[slot * METRIC_STRIDE + field] ?? 0;
  }
}

export class EditorialBatch {
  public readonly data = new Float32Array(EDITORIAL_MAX_INSTANCES * EDITORIAL_INSTANCE_FLOATS);
  public count = 0;
  /** Instances dropped because the batch was full (a layout bug, reported once per frame). */
  public overflow = 0;
  public dpr = 1;
  private readonly font: EditorialFont;

  public constructor(font: EditorialFont) {
    this.font = font;
  }

  public reset(dpr: number): void {
    if (this.overflow > 0) console.error(`[R13 editorial] ${this.overflow} instances exceeded EDITORIAL_MAX_INSTANCES`);
    this.count = 0;
    this.overflow = 0;
    this.dpr = dpr;
  }

  private snap(value: number): number {
    return Math.round(value * this.dpr) / this.dpr;
  }

  private push(
    x: number, y: number, w: number, h: number,
    p0: number, p1: number, p2: number, p3: number,
    color: EditorialRgb, alpha: number,
    kind: number, m1: number, m2: number, group: number,
  ): void {
    if (alpha <= 0.002) return;
    if (this.count >= EDITORIAL_MAX_INSTANCES) { this.overflow += 1; return; }
    const o = this.count * EDITORIAL_INSTANCE_FLOATS;
    const d = this.data;
    d[o] = x; d[o + 1] = y; d[o + 2] = w; d[o + 3] = h;
    d[o + 4] = p0; d[o + 5] = p1; d[o + 6] = p2; d[o + 7] = p3;
    d[o + 8] = color.r; d[o + 9] = color.g; d[o + 10] = color.b; d[o + 11] = Math.min(1, alpha);
    d[o + 12] = kind; d[o + 13] = m1; d[o + 14] = m2; d[o + 15] = group;
    this.count += 1;
  }

  /** Width in CSS px of a horizontal run with `tracking` em added after each glyph. */
  public measure(text: string, sizePx: number, tracking = 0): number {
    let width = 0;
    const chars = [...text];
    for (let i = 0; i < chars.length; i += 1) {
      const codepoint = chars[i]!.codePointAt(0) ?? 0;
      width += (this.font.advanceEm(this.font.slotOf(codepoint)) + (i < chars.length - 1 ? tracking : 0)) * sizePx;
    }
    return width;
  }

  /** One glyph with its pen at (x, baseline); returns the advance in CSS px. */
  public glyph(codepoint: number, x: number, baseline: number, sizePx: number, color: EditorialRgb, alpha: number, group = 0, weightPx = 0): number {
    const font = this.font;
    const slot = font.slotOf(codepoint);
    if (font.isInked(slot)) {
      const left = font.metric(slot, 4), bottom = font.metric(slot, 5), right = font.metric(slot, 6), top = font.metric(slot, 7);
      this.push(
        x + left * sizePx, baseline - top * sizePx, (right - left) * sizePx, (top - bottom) * sizePx,
        font.metric(slot, 0), font.metric(slot, 1), font.metric(slot, 2), font.metric(slot, 3),
        color, alpha, EditorialPrimitive.GLYPH, font.rangeEm * sizePx * this.dpr, weightPx * this.dpr, group,
      );
    }
    return font.advanceEm(slot) * sizePx;
  }

  /** Horizontal run with the pen snapped to device pixels; returns the width. */
  public text(text: string, x: number, baseline: number, sizePx: number, color: EditorialRgb, alpha: number, tracking = 0, group = 0, weightPx = 0): number {
    let pen = this.snap(x);
    const y = this.snap(baseline);
    const chars = [...text];
    for (let i = 0; i < chars.length; i += 1) {
      const codepoint = chars[i]!.codePointAt(0) ?? 0;
      pen += this.glyph(codepoint, pen, y, sizePx, color, alpha, group, weightPx);
      if (i < chars.length - 1) pen += tracking * sizePx;
    }
    return pen - this.snap(x);
  }

  /** Horizontal run centred on `cx`. */
  public textCentered(text: string, cx: number, baseline: number, sizePx: number, color: EditorialRgb, alpha: number, tracking = 0, group = 0, weightPx = 0): number {
    const width = this.measure(text, sizePx, tracking);
    this.text(text, cx - width * 0.5, baseline, sizePx, color, alpha, tracking, group, weightPx);
    return width;
  }

  /**
   * Upright vertical run (CJK book order, top to bottom) centred on `cx`;
   * each character occupies `pitchEm` em. Returns the run height.
   */
  public vertical(text: string, cx: number, top: number, sizePx: number, color: EditorialRgb, alpha: number, pitchEm = 1.08, group = 0, weightPx = 0): number {
    const pitch = pitchEm * sizePx;
    const chars = [...text];
    for (let i = 0; i < chars.length; i += 1) {
      const codepoint = chars[i]!.codePointAt(0) ?? 0;
      const advance = this.font.advanceEm(this.font.slotOf(codepoint)) * sizePx;
      this.glyph(codepoint, this.snap(cx - advance * 0.5), this.snap(top + i * pitch + EDITORIAL_EM_ASCENT * sizePx), sizePx, color, alpha, group, weightPx);
    }
    return chars.length * pitch;
  }

  /** Axis-aligned hairline or bar, snapped to device pixels. */
  public rule(x: number, y: number, w: number, h: number, color: EditorialRgb, alpha: number, group = 0): void {
    const x0 = this.snap(x), y0 = this.snap(y);
    const minimum = 1 / this.dpr;
    this.push(x0, y0, Math.max(minimum, this.snap(x + w) - x0), Math.max(minimum, this.snap(y + h) - y0), 0, 0, 0, 0, color, alpha, EditorialPrimitive.RULE, 0, 0, group);
  }

  /** Hollow circle of `radius` with a stroke of `stroke` CSS px. */
  public ring(cx: number, cy: number, radius: number, stroke: number, color: EditorialRgb, alpha: number, group = 0): void {
    const extent = radius + stroke;
    this.push(cx - extent, cy - extent, extent * 2, extent * 2, radius, stroke, 0, 0, color, alpha, EditorialPrimitive.RING, 0, 0, group);
  }

  /** Filled circle; `feather` CSS px softens the rim (ink bleed, bloom). */
  public disc(cx: number, cy: number, radius: number, feather: number, color: EditorialRgb, alpha: number, group = 0): void {
    const extent = radius + feather;
    this.push(cx - extent, cy - extent, extent * 2, extent * 2, radius, feather, 0, 0, color, alpha, EditorialPrimitive.DISC, 0, 0, group);
  }

  /** Left-pointing ◂ inscribed in a `size` CSS px square. */
  public triangleLeft(cx: number, cy: number, size: number, color: EditorialRgb, alpha: number, group = 0): void {
    this.push(cx - size * 0.5, cy - size * 0.5, size, size, size, 0, 0, 0, color, alpha, EditorialPrimitive.TRIANGLE, 0, 0, group);
  }

  /** Borderless translucent wash whose edges fade over `feather` CSS px. */
  public veil(x: number, y: number, w: number, h: number, feather: number, color: EditorialRgb, alpha: number, group = 0): void {
    this.push(x, y, w, h, feather, 0, 0, 0, color, alpha, EditorialPrimitive.VEIL, 0, 0, group);
  }

  /**
   * Round 14 蝉翼宣 sheet: a warm paper wash whose shader coverage composites
   * 86 % analytic fiber/ink with a 14 % sample of the real world texture
   * underneath. `feather` softens the sheet edge in CSS px.
   */
  public vellum(x: number, y: number, w: number, h: number, feather: number, color: EditorialRgb, alpha: number, group = 2): void {
    this.push(x, y, w, h, feather, 0, 0, 0, color, alpha, EditorialPrimitive.VELLUM, 0, 0, group);
  }
}

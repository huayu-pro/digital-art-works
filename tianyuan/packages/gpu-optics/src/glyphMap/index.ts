import {
  GLYPH_CELL_HEIGHT,
  GLYPH_CELL_PIXELS,
  GLYPH_CELL_WIDTH,
  GLYPH_RD_LUT_MAGIC,
  OPTICS_ABI_VERSION,
  RD_GLYPH_COUNT,
} from "@tianyuan/shared-abi";
import { createGlyph, type RdGlyph } from "../rdReference.ts";

/**
 * Round 12 procedural glyph inventory.
 *
 * 8 stroke families x 20 variants = 160 deterministic 8x16 templates. Logical
 * IDs occupy `0x100..0x19F` (3 family bits + 5 variant bits). Old LUT IDs are
 * untouched: the glyphs are appended after `RD_GLYPH_COUNT` in the LUT, and
 * `r12GlyphLutIndex` performs the logical-to-physical mapping.
 */

export const R12_GLYPH_ID_MIN = 0x100;
export const R12_GLYPH_ID_MAX = 0x19f;
export const R12_GLYPH_COUNT = R12_GLYPH_ID_MAX - R12_GLYPH_ID_MIN + 1; // 160
export const R12_GLYPH_VARIANTS = 20;
export const R12_GLYPH_FAMILIES = 8;
/** First physical LUT index for the appended Round 12 glyphs. */
export const R12_GLYPH_LUT_BASE = RD_GLYPH_COUNT;

export const R12_GLYPH_FAMILY_NAMES = Object.freeze([
  "散点",
  "正捺",
  "反捺",
  "正掠",
  "反掠",
  "短竖",
  "长横",
  "策挑",
] as const);

export type R12GlyphFamily = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface R12GlyphMeta {
  readonly id: number;
  readonly family: R12GlyphFamily;
  readonly variant: number;
  readonly direction: number;
  readonly coverage: Uint8Array;
  readonly rate: number;
  readonly bleed: Uint8Array;
  /** Two zero-copy track points in cell space: [x0,y0,x1,y1]. */
  readonly inkTrack: Float32Array;
}

export interface R12GlyphRecord {
  readonly meta: R12GlyphMeta;
  readonly glyph: RdGlyph;
}

/** Physical LUT index for a logical R12 glyph id (0x100..0x19F). */
export function r12GlyphLutIndex(logicalId: number): number {
  return R12_GLYPH_LUT_BASE + (logicalId - R12_GLYPH_ID_MIN);
}

/** Split a logical id into `(family, variant)`; returns null outside the set. */
export function decodeR12GlyphId(id: number): { family: R12GlyphFamily; variant: number } | null {
  if (id < R12_GLYPH_ID_MIN || id > R12_GLYPH_ID_MAX) return null;
  const offset = id - R12_GLYPH_ID_MIN;
  return { family: (Math.floor(offset / R12_GLYPH_VARIANTS) as R12GlyphFamily), variant: offset % R12_GLYPH_VARIANTS };
}

/**
 * Encode a family/variant as a contiguous logical id in `0x100..0x19F`
 * (family-major, 20 variants per family). Variants `>= 20` and families `>= 8`
 * are rejected, which is how the 3-bit family / 5-bit variant address space
 * saturates its unused variant slots.
 */
export function encodeR12GlyphId(family: number, variant: number): number | null {
  if (family < 0 || family >= R12_GLYPH_FAMILIES) return null;
  if (variant < 0 || variant >= R12_GLYPH_VARIANTS) return null;
  return R12_GLYPH_ID_MIN + family * R12_GLYPH_VARIANTS + variant;
}

function clampCoord(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Splat a soft round brush into the 8x16 coverage buffer. */
function splat(out: Uint8Array, cx: number, cy: number, radius: number, weight: number): void {
  const r = Math.max(0.4, radius);
  const x0 = Math.max(0, Math.floor(cx - r));
  const x1 = Math.min(GLYPH_CELL_WIDTH - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r));
  const y1 = Math.min(GLYPH_CELL_HEIGHT - 1, Math.ceil(cy + r));
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const d = Math.hypot(x - cx, y - cy) / r;
      if (d > 1) continue;
      const value = Math.round(255 * weight * (1 - d) * (1 - d));
      const index = y * GLYPH_CELL_WIDTH + x;
      const next = (out[index] ?? 0) + value;
      out[index] = next > 255 ? 255 : next;
    }
  }
}

/** Rasterise a stroke with a variant-controlled thickness and dry-brush taper. */
function stroke(
  out: Uint8Array,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  thickness: number,
  taper: number,
): void {
  const steps = Math.max(8, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 4));
  for (let s = 0; s <= steps; s += 1) {
    const t = s / steps;
    const x = x0 + (x1 - x0) * t;
    const y = y0 + (y1 - y0) * t;
    const w = thickness * (1 - taper * t);
    splat(out, x, y, Math.max(0.45, w), 0.85 - 0.35 * taper * t);
  }
}

function buildCoverage(family: R12GlyphFamily, variant: number): Uint8Array {
  const out = new Uint8Array(GLYPH_CELL_PIXELS);
  const phase = variant / R12_GLYPH_VARIANTS; // 0..~0.95
  const thick = 0.55 + phase * 0.7;
  switch (family) {
    case 0: {
      // 散点 / 点阵: a jittered 2-row dot lattice.
      const rows = variant < 10 ? 2 : 3;
      const cols = 3 + (variant % 4);
      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          const cx = 1.2 + (c / Math.max(1, cols - 1)) * 5.6 + Math.sin(variant + c) * 0.25;
          const cy = 2.5 + (r / Math.max(1, rows - 1)) * 11 + Math.cos(variant + r) * 0.3;
          splat(out, cx, cy, 0.55 + (variant % 3) * 0.12, 0.9);
        }
      }
      break;
    }
    case 1: {
      // 正捺: upper-left to lower-right, thickening downward.
      stroke(out, 1.5, 2 + phase, 6.5, 14 - phase, thick * 0.9, 0.15);
      break;
    }
    case 2: {
      // 反捺: upper-right to lower-left.
      stroke(out, 6.5, 2 + phase, 1.5, 14 - phase, thick * 0.9, 0.15);
      break;
    }
    case 3: {
      // 正掠: short, sweeping to the right.
      stroke(out, 2, 8 - phase * 2, 7, 3 + phase * 3, thick * 0.75, 0.55);
      break;
    }
    case 4: {
      // 反掠: short, sweeping to the left.
      stroke(out, 6, 8 - phase * 2, 1, 3 + phase * 3, thick * 0.75, 0.55);
      break;
    }
    case 5: {
      // 短竖: vertical, with variant-controlled head/tail.
      stroke(out, 4 + (variant % 2) * 0.5, 2 + phase, 4 + (variant % 2) * 0.5, 12 - phase, thick, 0.1);
      break;
    }
    case 6: {
      // 长横: long horizontal, full width.
      stroke(out, 0.8, 7 + (phase - 0.5) * 2, 7.2, 7 + (phase - 0.5) * 2, thick, 0.12);
      break;
    }
    case 7: {
      // 策挑: rising flick from lower-left to upper-right.
      stroke(out, 1.5, 13 - phase, 6.8, 3 + phase, thick * 0.8, 0.4);
      break;
    }
  }
  return out;
}

/** Deterministic bleed / 洇化 mask over the 8x16 grid. */
function buildBleed(family: R12GlyphFamily, variant: number): Uint8Array {
  const out = new Uint8Array(GLYPH_CELL_PIXELS);
  for (let y = 0; y < GLYPH_CELL_HEIGHT; y += 1) {
    for (let x = 0; x < GLYPH_CELL_WIDTH; x += 1) {
      let h = (Math.imul(x + 1, 0x27d4eb2d) ^ Math.imul(y + 1, 0x165667b1) ^ Math.imul(family * 31 + variant + 1, 0x9e3779b1)) >>> 0;
      h ^= h >>> 15;
      h = Math.imul(h, 0x85ebca6b) >>> 0;
      h ^= h >>> 13;
      const level = h & 0xff;
      // Family-dependent fibre direction biases the bleed along the stroke.
      const along = family === 5 ? y / GLYPH_CELL_HEIGHT : x / GLYPH_CELL_WIDTH;
      out[y * GLYPH_CELL_WIDTH + x] = Math.round(level * (0.35 + 0.65 * along));
    }
  }
  return out;
}

/** Build one glyph deterministically from its family and variant. */
export function buildR12Glyph(family: R12GlyphFamily, variant: number): R12GlyphRecord {
  const id = encodeR12GlyphId(family, variant);
  if (id === null) throw new RangeError(`Invalid R12 glyph (${family}, ${variant})`);
  const coverage = buildCoverage(family, variant);
  const samples = Float32Array.from(coverage, (v) => Math.fround(v / 255));
  const rate = Math.fround(0.02 + variant * 0.0015 + family * 0.001);
  const glyph = createGlyph(id, samples, rate);
  const inkTrack = new Float32Array([1.5, 2 + variant * 0.05, 6.5, 14 - variant * 0.05]);
  return {
    meta: {
      id,
      family,
      variant,
      direction: family,
      coverage,
      rate,
      bleed: buildBleed(family, variant),
      inkTrack,
    },
    glyph,
  };
}

let cachedRecords: readonly R12GlyphRecord[] | null = null;

/** All 160 glyphs in logical-id order (0x100..0x19F), built once. */
export function allR12Glyphs(): readonly R12GlyphRecord[] {
  if (cachedRecords !== null) return cachedRecords;
  const records: R12GlyphRecord[] = [];
  for (let family = 0; family < R12_GLYPH_FAMILIES; family += 1) {
    for (let variant = 0; variant < R12_GLYPH_VARIANTS; variant += 1) {
      records.push(buildR12Glyph(family as R12GlyphFamily, variant));
    }
  }
  cachedRecords = records;
  return records;
}

/** Look up a record by logical id, or `undefined` outside 0x100..0x19F. */
export function r12GlyphById(id: number): R12GlyphRecord | undefined {
  const decoded = decodeR12GlyphId(id);
  if (decoded === null) return undefined;
  return allR12Glyphs()[decoded.family * R12_GLYPH_VARIANTS + decoded.variant];
}

export function clampUnit(v: number): number {
  return clampCoord(v);
}

/** Sentinel atlas layer for procedural Round 12 glyphs (not MSDF-rasterised). */
export const R12_GLYPH_ATLAS_LAYER = 0xff;

export interface R12CoverageAtlas {
  readonly width: number;
  readonly height: number;
  readonly columns: number;
  readonly rows: number;
  /** One byte of coverage per texel, row-major. */
  readonly data: Uint8Array;
}

/**
 * Pack the 160 procedural glyphs into a single 8x16-cell coverage atlas
 * (20 columns x 8 rows by default), the source texture for the Qi glyph overlay.
 */
export function buildR12CoverageAtlas(columns = 20): R12CoverageAtlas {
  const glyphs = allR12Glyphs();
  const rows = Math.ceil(glyphs.length / columns);
  const width = columns * GLYPH_CELL_WIDTH;
  const height = rows * GLYPH_CELL_HEIGHT;
  const data = new Uint8Array(width * height);
  for (let i = 0; i < glyphs.length; i += 1) {
    const cx = (i % columns) * GLYPH_CELL_WIDTH;
    const cy = Math.floor(i / columns) * GLYPH_CELL_HEIGHT;
    const coverage = glyphs[i]!.meta.coverage;
    for (let y = 0; y < GLYPH_CELL_HEIGHT; y += 1) {
      const dst = (cy + y) * width + cx;
      data.set(coverage.subarray(y * GLYPH_CELL_WIDTH, (y + 1) * GLYPH_CELL_WIDTH), dst);
    }
  }
  return { width, height, columns, rows, data };
}

/**
 * Where the appended Round 12 glyphs live inside the MSDF atlas.
 *
 * `layer` defaults to the procedural sentinel (`R12_GLYPH_ATLAS_LAYER`), which
 * means "not rasterised into the MSDF atlas"; the offline pipeline passes the
 * real layer and the first free tile index so the records point at real tiles.
 */
export interface R12GlyphPlacement {
  readonly layer?: number;
  readonly atlasOffset?: number;
}

/**
 * Append the 160 Round 12 glyphs to an existing glyph RD LUT buffer, preserving
 * every legacy record byte-for-byte. New records sit at physical indices
 * `R12_GLYPH_LUT_BASE..+159` (see `r12GlyphLutIndex`), use the same 224-byte
 * record layout as `extractMoments`, and carry the `R12_GLYPH_ATLAS_LAYER`
 * sentinel so the MSDF atlas lookup is never misdirected unless a real
 * placement is supplied.
 */
export function appendR12GlyphsToLut(lut: ArrayBuffer, placement: R12GlyphPlacement = {}): ArrayBuffer {
  const src = new DataView(lut);
  const magic = src.getUint32(0, true);
  const version = src.getUint32(4, true);
  const count = src.getUint32(8, true);
  const headerBytes = src.getUint32(16, true);
  const recordBytes = src.getUint32(12, true);
  const coverageOffset = src.getUint32(20, true);
  if (magic !== GLYPH_RD_LUT_MAGIC || version !== OPTICS_ABI_VERSION) {
    throw new Error("appendR12GlyphsToLut expects a v1 glyph RD LUT");
  }
  if (count !== RD_GLYPH_COUNT) {
    throw new Error(`Refusing to double-append: LUT already has ${count} glyphs`);
  }
  const glyphs = allR12Glyphs();
  const newCount = count + glyphs.length;
  const newCoverageOffset = headerBytes + newCount * recordBytes;
  const out = new ArrayBuffer(newCoverageOffset + newCount * 128);
  const dst = new DataView(out);
  const srcBytes = new Uint8Array(lut);
  // Header and legacy records keep their offsets.
  new Uint8Array(out, 0, headerBytes + count * recordBytes).set(
    srcBytes.subarray(0, headerBytes + count * recordBytes),
  );
  // Legacy coverage must be relocated after the enlarged record table.
  new Uint8Array(out, newCoverageOffset, count * 128).set(
    srcBytes.subarray(coverageOffset, coverageOffset + count * 128),
  );
  dst.setUint32(8, newCount, true);
  dst.setUint32(20, newCoverageOffset, true);

  for (let i = 0; i < glyphs.length; i += 1) {
    const record = glyphs[i]!;
    const physical = R12_GLYPH_LUT_BASE + i;
    const offset = headerBytes + physical * recordBytes;
    const glyph = record.glyph;
    dst.setUint16(offset, physical, true);
    // 0xffffffff keeps the codepoint LUT untouched: Round 12 glyphs are reached
    // through the Qi overlay, never through a VM codepoint.
    dst.setUint32(offset + 4, 0xffffffff, true);
    dst.setUint8(offset + 8, placement.layer ?? R12_GLYPH_ATLAS_LAYER);
    dst.setUint16(offset + 12, (placement.atlasOffset ?? 0) + i, true);
    for (let block = 0; block < 16; block += 1) {
      dst.setUint16(offset + 16 + block * 2, Math.round(Math.min(1, glyph.blockMeans[block] ?? 0) * 65535), true);
      // Per-block variance matches `extractMoments` quantisation.
      const bx = (block % 4) * 2;
      const by = Math.floor(block / 4) * 4;
      let variance = 0;
      for (let y = 0; y < 4; y += 1) {
        for (let x = 0; x < 2; x += 1) {
          const v = glyph.coverage[(by + y) * GLYPH_CELL_WIDTH + bx + x] ?? 0;
          variance += (v - (glyph.blockMeans[block] ?? 0)) ** 2;
        }
      }
      dst.setUint16(offset + 48 + block * 2, Math.round(Math.min(1, variance / 8) * 65535), true);
    }
    dst.setFloat32(offset + 80, glyph.tensor[0], true);
    dst.setFloat32(offset + 84, glyph.tensor[1], true);
    dst.setFloat32(offset + 88, glyph.tensor[2], true);
    for (let j = 0; j < 6; j += 1) dst.setFloat32(offset + 92 + j * 4, glyph.features[j] ?? 0, true);
    dst.setUint16(offset + 116, Math.round(record.meta.rate * 65535), true);
    dst.setFloat32(offset + 120, glyph.mean, true);
    dst.setFloat32(offset + 124, glyph.variance, true);
    new Uint8Array(out, newCoverageOffset + physical * 128, 128).set(record.meta.coverage);
  }
  return out;
}

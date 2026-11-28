import { GLYPH_CELL_HEIGHT, GLYPH_CELL_WIDTH, MSDF_ATLAS_CELL_SIZE, RD_GLYPH_COUNT } from "@tianyuan/shared-abi";
import { allR12Glyphs } from "../../packages/gpu-optics/src/glyphMap/index.ts";

/**
 * Round 12 procedural glyph tiles for the six-layer MSDF atlas.
 *
 * The 160 Round 12 glyphs are deterministic 8x16 coverage templates, not font
 * outlines, so they cannot go through msdfgen. They are converted into real
 * MSDF tiles instead: the coverage is bilinearly upsampled, thresholded at
 * 0.5 and turned into an exact Euclidean signed distance field, then encoded
 * with the same convention msdfgen uses (`value = 0.5 + sd_px / range`).
 *
 * Layer 1 holds the ASCII/box/Braille inventory in atlas tiles `0..367`, so
 * tiles `368..527` are free for the Round 12 family. Old glyph ids never move.
 */

/** Atlas layer that hosts the Round 12 tiles (ASCII/geometry layer). */
export const R12_ATLAS_LAYER = 1;
/** First free atlas tile index inside `R12_ATLAS_LAYER`. */
export const R12_ATLAS_OFFSET = 368;
/** MSDF pixel range, matching the `range` argument of `generateGlyph`. */
const MSDF_RANGE = 8;
/**
 * Brush-width dilation in tile pixels. The 8x16 templates are hairline
 * centre-lines, so the rendered stroke is grown by the ink bleed the templates
 * describe; without it the stroke would be a sub-pixel hairline on screen.
 */
const TILE_DILATION = 1.0;

/** Tile box (in 64x64 atlas pixels) that holds the 8x16 glyph cell. */
const TILE_W = 18;
const TILE_H = 36;
const TILE_X = (MSDF_ATLAS_CELL_SIZE - TILE_W) / 2;
const TILE_Y = (MSDF_ATLAS_CELL_SIZE - TILE_H) / 2;

/** Coverage upsampling factor used before thresholding (mask pixels per cell pixel). */
const MASK_SCALE = 16;
const MASK_W = GLYPH_CELL_WIDTH * MASK_SCALE;
const MASK_H = GLYPH_CELL_HEIGHT * MASK_SCALE;

/** Mask pixels per tile pixel (the mask covers the tile box only). */
const MASK_TO_TILE = TILE_W / MASK_W;

/**
 * Box-filtered coverage sample in cell space.
 *
 * The 8x16 templates are pixel rasters, so pixel `(i, j)` owns the square
 * `[i, i+1) x [j, j+1)`. A bilinear reconstruction would halve the peak of a
 * one-pixel brush mark and drop it below the threshold, so the samples are
 * taken piecewise constant.
 */
function sampleCoverage(coverage: Uint8Array, u: number, v: number): number {
  const cx = Math.max(0, Math.min(GLYPH_CELL_WIDTH - 1, Math.floor(u)));
  const cy = Math.max(0, Math.min(GLYPH_CELL_HEIGHT - 1, Math.floor(v)));
  return (coverage[cy * GLYPH_CELL_WIDTH + cx] ?? 0) / 255;
}

/** 1D squared distance transform (Felzenszwalb & Huttenlocher). */
function edt1d(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array): void {
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;
  for (let q = 1; q < n; q += 1) {
    let s = (f[q] + q * q - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!);
    while (s <= z[k]!) {
      k -= 1;
      s = (f[q] + q * q - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!);
    }
    k += 1;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q += 1) {
    while (z[k + 1]! < q) k += 1;
    const gap = q - v[k]!;
    d[q] = gap * gap + f[v[k]!]!;
  }
}

/** Exact Euclidean distance (in pixels) from every mask pixel to the nearest `target` pixel. */
function distanceTo(target: Uint8Array, width: number, height: number): Float64Array {
  const size = width * height;
  const grid = new Float64Array(size);
  for (let i = 0; i < size; i += 1) grid[i] = target[i] === 1 ? 0 : Infinity;
  const d = new Float64Array(Math.max(width, height));
  const v = new Int32Array(Math.max(width, height) + 1);
  const z = new Float64Array(Math.max(width, height) + 2);
  const column = new Float64Array(height);
  const row = new Float64Array(width);
  for (let x = 0; x < width; x += 1) {
    for (let y = 0; y < height; y += 1) column[y] = grid[y * width + x]!;
    edt1d(column, height, d, v, z);
    for (let y = 0; y < height; y += 1) grid[y * width + x] = d[y]!;
  }
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) row[x] = grid[y * width + x]!;
    edt1d(row, width, d, v, z);
    for (let x = 0; x < width; x += 1) grid[y * width + x] = d[x]!;
  }
  return grid;
}

/**
 * Build the 64x64 MSDF tile for one Round 12 glyph.
 *
 * All three channels carry the same signed distance so `median3` reproduces it
 * exactly; the procedural strokes have no sharp corners to preserve.
 *
 * The 8x16 templates are hairline strokes: a single cell pixel carries the
 * whole ink of a brush mark, so the coverage is normalised by its own peak
 * before thresholding. Without that, every light stroke would fall below the
 * 0.5 iso-value and the tile would be empty.
 */
export function buildR12MsdfTile(coverage: Uint8Array): Uint8Array {
  let peak = 0;
  for (const value of coverage) if (value > peak) peak = value;
  const scale = peak > 0 ? 255 / peak : 0;
  const inside = new Uint8Array(MASK_W * MASK_H);
  const outside = new Uint8Array(MASK_W * MASK_H);
  for (let my = 0; my < MASK_H; my += 1) {
    const v = (my + 0.5) / MASK_SCALE;
    for (let mx = 0; mx < MASK_W; mx += 1) {
      const u = (mx + 0.5) / MASK_SCALE;
      const alpha = sampleCoverage(coverage, u, v) * scale;
      const index = my * MASK_W + mx;
      if (alpha >= 0.5) inside[index] = 1;
      else outside[index] = 1;
    }
  }
  const toInside = distanceTo(inside, MASK_W, MASK_H);
  const toOutside = distanceTo(outside, MASK_W, MASK_H);
  const tile = new Uint8Array(MSDF_ATLAS_CELL_SIZE * MSDF_ATLAS_CELL_SIZE * 4);
  for (let row = 0; row < MSDF_ATLAS_CELL_SIZE; row += 1) {
    for (let col = 0; col < MSDF_ATLAS_CELL_SIZE; col += 1) {
      // Tile pixel -> mask pixel inside the glyph box (box may fall outside the mask).
      const mx = ((col + 0.5 - TILE_X) / TILE_W) * MASK_W - 0.5;
      const my = ((row + 0.5 - TILE_Y) / TILE_H) * MASK_H - 0.5;
      let sd = -8;
      if (mx >= 0 && my >= 0 && mx < MASK_W - 1 && my < MASK_H - 1) {
        const x0 = Math.floor(mx);
        const y0 = Math.floor(my);
        const fx = mx - x0;
        const fy = my - y0;
        const sample = (grid: Float64Array): number => {
          const a = grid[y0 * MASK_W + x0]!;
          const b = grid[y0 * MASK_W + x0 + 1]!;
          const c = grid[(y0 + 1) * MASK_W + x0]!;
          const e = grid[(y0 + 1) * MASK_W + x0 + 1]!;
          return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + e * fx) * fy;
        };
        const dOut = Math.sqrt(sample(toInside));
        const dIn = Math.sqrt(sample(toOutside));
        sd = (inside[y0 * MASK_W + x0] === 1 ? dIn - 0.5 : -(dOut - 0.5)) * MASK_TO_TILE;
      }
      const value = Math.max(0, Math.min(1, 0.5 + (sd + TILE_DILATION) / MSDF_RANGE));
      const byte = Math.round(value * 255);
      const offset = (row * MSDF_ATLAS_CELL_SIZE + col) * 4;
      tile[offset] = byte;
      tile[offset + 1] = byte;
      tile[offset + 2] = byte;
      tile[offset + 3] = 255;
    }
  }
  return tile;
}

export interface R12AtlasTile {
  /** Logical Round 12 id (0x100..0x19F). */
  readonly logicalId: number;
  /** Physical LUT / atlas-record glyph id (RD_GLYPH_COUNT + index). */
  readonly glyphId: number;
  readonly layer: number;
  readonly atlasIndex: number;
  /** 64x64 RGBA MSDF tile. */
  readonly tile: Uint8Array;
}

/** Build every Round 12 atlas tile in logical-id order. */
export function buildR12AtlasTiles(): readonly R12AtlasTile[] {
  return allR12Glyphs().map((record, index) => ({
    logicalId: record.meta.id,
    glyphId: RD_GLYPH_COUNT + index,
    layer: R12_ATLAS_LAYER,
    atlasIndex: R12_ATLAS_OFFSET + index,
    tile: buildR12MsdfTile(record.meta.coverage),
  }));
}

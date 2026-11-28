import { GLYPH_CELL_HEIGHT, GLYPH_CELL_WIDTH, GLYPH_RD_RECORD_BYTES, RD_BUCKET_STRIDE, RD_GLYPH_COUNT, SCREEN_COLS, SCREEN_ROWS } from "@tianyuan/shared-abi";
import { createGlyph, type RdGlyph } from "./rdReference.ts";

export interface OpticsAssetData {
  readonly atlas: readonly Uint8Array[];
  readonly atlasWidth: number;
  readonly atlasHeight: number;
  readonly lut: ArrayBuffer;
  readonly buckets: Uint32Array;
}

export interface QuantizedGpuCell { glyphId: number; angle: number; confidence: number; seed: number; cost: number }

export function decodeQuantizedCell(data: Uint32Array, index: number): QuantizedGpuCell {
  const offset = index * 4;
  const packed = data[offset + 1] ?? 0;
  return { glyphId: data[offset] ?? 0, angle: ((packed & 0xffff) / 65535 - 0.5) * Math.PI, confidence: (packed >>> 16) / 255, seed: data[offset + 2] ?? 0, cost: new Float32Array(new Uint32Array([data[offset + 3] ?? 0]).buffer)[0] ?? 0 };
}

export function referenceGlyphs(lut: ArrayBuffer): RdGlyph[] {
  const view = new DataView(lut);
  const count = view.getUint32(8, true);
  const coverageOffset = view.getUint32(20, true);
  const glyphs: RdGlyph[] = [];
  for (let id = 0; id < count; id++) {
    const record = 64 + id * GLYPH_RD_RECORD_BYTES;
    const coverage = new Float32Array(GLYPH_CELL_WIDTH * GLYPH_CELL_HEIGHT);
    for (let i = 0; i < coverage.length; i++) coverage[i] = view.getUint8(coverageOffset + id * 128 + i) / 255;
    glyphs.push({
      ...createGlyph(id, coverage, view.getUint16(record + 116, true) / 65535),
      features: new Float32Array(6).map((_, i) => view.getFloat32(record + 92 + i * 4, true)),
      // Quantized block means must match the device bit for bit; recomputing them would drift.
      blockMeans: new Float32Array(16).map((_, i) => view.getUint16(record + 16 + i * 2, true) / 65535),
    });
  }
  return glyphs;
}

export function makeUniform(width: number, height: number, polarity: number, wear: number, lambdaEdge: number, lambdaRate: number, buffer = new ArrayBuffer(64)): ArrayBuffer {
  const view = new DataView(buffer);
  view.setUint32(0, width, true); view.setUint32(4, height, true);
  view.setFloat32(16, polarity, true); view.setFloat32(20, wear, true);
  view.setFloat32(24, lambdaEdge, true); view.setFloat32(28, lambdaRate, true);
  view.setUint32(32, 1024, true); view.setUint32(36, 2560, true);
  view.setFloat32(40, 1024, true); view.setFloat32(44, 1_000_000, true);
  view.setFloat32(48, width / SCREEN_COLS, true); view.setFloat32(52, height / SCREEN_ROWS, true);
  view.setFloat32(56, 16, true); view.setFloat32(60, 40, true);
  return buffer;
}

export function emptyOpticalInput(): Uint8Array {
  return new Uint8Array(256 * 128 * 4);
}

export function validateAssetData(data: OpticsAssetData): void {
  if (data.atlas.length !== 6 || data.lut.byteLength < RD_GLYPH_COUNT * GLYPH_RD_RECORD_BYTES) throw new Error("Incomplete six-era optical assets");
  if (data.buckets.length !== 128 * RD_BUCKET_STRIDE) throw new Error("Invalid hierarchical candidate index");
}

export const SHELL_POOL_ENTRY_STRIDE = 128;

/**
 * Precomputes the exact deduplicated candidate pool from the first non-empty (mean, angle)
 * neighborhood shell for each of the 128 bucket keys, matching `pruneCandidates` bit-for-bit.
 */
export function buildBucketShellPool(buckets: Uint32Array): Uint32Array<ArrayBuffer> {
  const pool = new Uint32Array(new ArrayBuffer(128 * SHELL_POOL_ENTRY_STRIDE * 4));
  for (let mean = 0; mean < 16; mean++) {
    for (let angle = 0; angle < 8; angle++) {
      const ids: number[] = [];
      for (let radius = 0; radius < 16 && ids.length === 0; radius++) {
        for (let direction = 0; direction < 8; direction++) {
          const delta = Math.min((direction - angle + 8) % 8, (angle - direction + 8) % 8);
          if (delta > radius) continue;
          for (let offset = -radius; offset <= radius; offset++) {
            const em = mean + offset;
            if (em < 0 || em >= 16) continue;
            const bucket = em * 8 + direction;
            const available = Math.min(64, buckets[bucket * RD_BUCKET_STRIDE] ?? 0);
            for (let c = 0; c < available; c++) {
              const id = buckets[bucket * RD_BUCKET_STRIDE + 1 + c] ?? 0;
              if (!ids.includes(id)) ids.push(id);
            }
          }
        }
      }
      const base = (mean * 8 + angle) * SHELL_POOL_ENTRY_STRIDE;
      const count = Math.min(SHELL_POOL_ENTRY_STRIDE - 1, ids.length);
      pool[base] = count;
      for (let i = 0; i < count; i++) {
        pool[base + 1 + i] = ids[i] ?? 0;
      }
    }
  }
  return pool;
}

/**
 * Pre-unpacks each glyph into a compact 128-byte (8 x vec4) aligned GPU coarse record:
 *  [0..3]: 16 blockMeans | [4..6]: 6 features + tensor(3) + rate | [7]: tensor(3) + rate
 */
export function buildFastGlyphTable(lut: ArrayBuffer): Float32Array<ArrayBuffer> {
  const view = new DataView(lut);
  const count = view.getUint32(8, true);
  const buf = new ArrayBuffer(count * 8 * 16);
  const f32 = new Float32Array(buf);
  for (let id = 0; id < count; id++) {
    const rec = 64 + id * GLYPH_RD_RECORD_BYTES;
    const baseF = id * 32;
    for (let i = 0; i < 16; i++) {
      f32[baseF + i] = Math.fround(view.getUint16(rec + 16 + i * 2, true) / 65535);
    }
    for (let i = 0; i < 6; i++) {
      f32[baseF + 16 + i] = view.getFloat32(rec + 92 + i * 4, true);
    }
    const tx = view.getFloat32(rec + 80, true);
    const ty = view.getFloat32(rec + 84, true);
    const tz = view.getFloat32(rec + 88, true);
    const rate = Math.fround(view.getUint16(rec + 116, true) / 65535);
    f32[baseF + 22] = tx;
    f32[baseF + 23] = ty;
    f32[baseF + 24] = tz;
    f32[baseF + 25] = rate;
    f32[baseF + 28] = tx;
    f32[baseF + 29] = ty;
    f32[baseF + 30] = tz;
    f32[baseF + 31] = rate;
  }
  return f32;
}

import { GLYPH_CELL_HEIGHT, GLYPH_CELL_PIXELS, GLYPH_CELL_WIDTH, GLYPH_RD_LUT_HEADER_BYTES, GLYPH_RD_LUT_MAGIC, GLYPH_RD_RECORD_BYTES, OPTICS_ABI_VERSION, RD_BUCKET_STRIDE, type GlyphLutRecord } from "@tianyuan/shared-abi";

export interface RdGlyph {
  readonly id: number; readonly coverage: Float32Array; readonly mean: number; readonly variance: number;
  readonly tensor: readonly [number, number, number]; readonly angle: number;
  readonly features: Float32Array; readonly rate: number;
  /** Sixteen 2x4 block means, identical in layout and quantization to the LUT record at offset 16. */
  readonly blockMeans: Float32Array;
}

/** 4x4 grid of 2x4-pixel blocks, the same partition used by GLYPH_RD_RECORD_LAYOUT.means. */
export function blockMeans(samples: ArrayLike<number>): Float32Array {
  const means = new Float32Array(16);
  for (let block = 0; block < 16; block++) {
    const bx = (block % 4) * 2, by = Math.floor(block / 4) * 4;
    let sum = 0;
    for (let y = 0; y < 4; y++) for (let x = 0; x < 2; x++) sum += samples[(by + y) * 8 + bx + x] ?? 0;
    means[block] = Math.fround(sum * 0.125);
  }
  return means;
}

export interface SourceCell {
  readonly samples: Float32Array;
  readonly mean: number;
  readonly variance: number;
  readonly tensor: readonly [number, number, number];
  readonly angle: number;
  readonly features: Float32Array;
}

export const SOBEL_X = [-1, 0, 1, -2, 0, 2, -1, 0, 1] as const;
export const SOBEL_Y = [-1, -2, -1, 0, 0, 0, 1, 2, 1] as const;

/**
 * Accumulates in single precision, matching the WGSL/GLSL contract exactly. Bucket boundaries sit on
 * exact binary fractions such as 5/16, so a double-precision reference would disagree with the device
 * on knife-edge cells even though both are "correct".
 */
export function meanVariance(values: ArrayLike<number>, offset = 0, count = GLYPH_CELL_PIXELS): [number, number] {
  let sum = 0, square = 0;
  for (let i = 0; i < count; i++) {
    const v = Math.fround(values[offset + i] ?? 0);
    sum = Math.fround(sum + v); square = Math.fround(square + Math.fround(v * v));
  }
  const mean = Math.fround(sum / count);
  return [mean, Math.max(0, Math.fround(square / count - Math.fround(mean * mean)))];
}

export function structureTensor(samples: ArrayLike<number>, width = GLYPH_CELL_WIDTH, height = GLYPH_CELL_HEIGHT): [number, number, number] {
  let xx = 0, xy = 0, yy = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let gx = 0, gy = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const sx = Math.max(0, Math.min(width - 1, x + dx));
      const sy = Math.max(0, Math.min(height - 1, y + dy));
      const value = samples[sy * width + sx] ?? 0;
      const index = (dy + 1) * 3 + dx + 1;
      gx += value * (SOBEL_X[index] ?? 0); gy += value * (SOBEL_Y[index] ?? 0);
    }
    xx += gx * gx; xy += gx * gy; yy += gy * gy;
  }
  const norm = Math.max(16, xx + yy);
  return [xx / norm, xy / norm, yy / norm];
}

export function principalAngle([xx, xy, yy]: readonly [number, number, number]): number {
  return 0.5 * Math.atan2(2 * xy, xx - yy);
}

export function sampleFeatures(samples: Float32Array): Float32Array {
  const features = new Float32Array(6);
  const positions = [[2, 2], [6, 2], [1, 8], [7, 8], [2, 14], [6, 14]];
  for (let i = 0; i < 6; i++) {
    const p = positions[i];
    if (p === undefined) continue;
    const x = p[0] ?? 0, y = p[1] ?? 0;
    features[i] = ((samples[(y - 1) * 8 + x - 1] ?? 0) + (samples[(y - 1) * 8 + x] ?? 0) + (samples[y * 8 + x - 1] ?? 0) + (samples[y * 8 + x] ?? 0)) / 4;
  }
  return features;
}

export function createGlyph(id: number, coverage: ArrayLike<number>, rate = 0): RdGlyph {
  const samples = Float32Array.from(coverage);
  if (samples.length !== GLYPH_CELL_PIXELS) throw new Error(`Glyph ${id} must have exactly 8x16 samples`);
  const [mean, variance] = meanVariance(samples);
  const tensor = structureTensor(samples);
  return { id, coverage: samples, mean, variance, tensor, angle: principalAngle(tensor), features: sampleFeatures(samples), rate, blockMeans: blockMeans(samples) };
}

export function createSourceCell(samples: ArrayLike<number>): SourceCell {
  const values = Float32Array.from(samples);
  if (values.length !== GLYPH_CELL_PIXELS) throw new Error("RD cell requires 128 logical samples");
  const [mean, variance] = meanVariance(values);
  const tensor = structureTensor(values);
  return { samples: values, mean, variance, tensor, angle: principalAngle(tensor), features: sampleFeatures(values) };
}

/** Population statistics for complete 2x2 windows; constants match standard luminance SSIM. */
export function localSsim(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let score = 0;
  for (let y = 0; y < GLYPH_CELL_HEIGHT; y += 2) for (let x = 0; x < GLYPH_CELL_WIDTH; x += 2) {
    let ma = 0, mb = 0;
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
      ma = Math.fround(ma + Math.fround(a[(y + dy) * 8 + x + dx] ?? 0));
      mb = Math.fround(mb + Math.fround(b[(y + dy) * 8 + x + dx] ?? 0));
    }
    ma = Math.fround(ma * 0.25); mb = Math.fround(mb * 0.25);
    let va = 0, vb = 0, covariance = 0;
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
      const av = Math.fround(Math.fround(a[(y + dy) * 8 + x + dx] ?? 0) - ma);
      const bv = Math.fround(Math.fround(b[(y + dy) * 8 + x + dx] ?? 0) - mb);
      va = Math.fround(va + Math.fround(av * av)); vb = Math.fround(vb + Math.fround(bv * bv));
      covariance = Math.fround(covariance + Math.fround(av * bv));
    }
    va = Math.fround(va * 0.25); vb = Math.fround(vb * 0.25); covariance = Math.fround(covariance * 0.25);
    const numerator = Math.fround(Math.fround(Math.fround(2 * ma * mb) + 0.0001) * Math.fround(Math.fround(2 * covariance) + 0.0009));
    const denominator = Math.fround(Math.fround(Math.fround(ma * ma) + Math.fround(mb * mb) + 0.0001) * Math.fround(va + vb + 0.0009));
    score = Math.fround(score + Math.fround(numerator / denominator));
  }
  return Math.fround(score / 32);
}

export function distortion(source: SourceCell, glyph: RdGlyph, lambdaEdge = 0.125, lambdaRate = 0.003): number {
  const dx = source.tensor[0] - glyph.tensor[0], dxy = source.tensor[1] - glyph.tensor[1], dy = source.tensor[2] - glyph.tensor[2];
  const edge = dx * dx + 2 * dxy * dxy + dy * dy;
  return 1 - localSsim(source.samples, glyph.coverage) + lambdaEdge * edge + lambdaRate * glyph.rate;
}

export function angleBucket(angle: number): number {
  return ((Math.round(angle / Math.PI * 8) % 8) + 8) % 8;
}

export interface QuantizedResult { readonly glyph: RdGlyph; readonly distortion: number; readonly angle: number; readonly confidence: number; readonly candidates: number }

export function quantizeCell(source: SourceCell, glyphs: readonly RdGlyph[], lambdaEdge = 0.125, lambdaRate = 0.003, candidates?: readonly number[]): QuantizedResult {
  const pool = candidates ?? glyphs.map((glyph) => glyph.id);
  let best: RdGlyph | undefined, bestCost = Infinity, secondCost = Infinity;
  for (const id of pool) {
    const glyph = glyphs[id];
    if (glyph === undefined) continue;
    const cost = distortion(source, glyph, lambdaEdge, lambdaRate);
    if (cost < bestCost - 1e-10 || (Math.abs(cost - bestCost) <= 1e-10 && glyph.id < (best?.id ?? Infinity))) {
      secondCost = bestCost; bestCost = cost; best = glyph;
    } else if (cost < secondCost) secondCost = cost;
  }
  if (best === undefined) throw new Error("Empty RD candidate set");
  return { glyph: best, distortion: bestCost, angle: source.angle, confidence: Math.max(0, Math.min(1, (secondCost - bestCost) / Math.max(0.01, bestCost))), candidates: pool.length };
}

export function pruneCandidates(
  source: SourceCell,
  glyphs: readonly RdGlyph[],
  bucketIndex: readonly (readonly number[])[],
  lambdaEdge = 0.125,
  lambdaRate = 0.003,
): number[] {
  const mean = Math.max(0, Math.min(15, Math.floor(source.mean * 16)));
  const angle = angleBucket(source.angle);
  const pool: number[] = [];
  for (let radius = 0; radius < 16 && pool.length === 0; radius++) {
    for (let direction = 0; direction < 8; direction++) {
      const delta = Math.min((direction - angle + 8) % 8, (angle - direction + 8) % 8);
      if (delta > radius) continue;
      for (let offset = -radius; offset <= radius; offset++) {
        const meanBucket = mean + offset;
        if (meanBucket < 0 || meanBucket >= 16) continue;
        const candidates = bucketIndex[meanBucket * 8 + direction];
        if (candidates !== undefined) for (const id of candidates) if (!pool.includes(id)) pool.push(id);
      }
    }
  }
  if (pool.length === 0) throw new Error("Empty hierarchical candidate neighborhood");
  // Coarse score uses exactly the LUT's quantized 4x4 block means, never a per-candidate SSIM pass.
  const blocks = blockMeans(source.samples);
  return pool.map((id) => {
    const glyph = glyphs[id];
    if (glyph === undefined) return { id, score: Infinity };
    let score = 0;
    for (let i = 0; i < 6; i++) score += ((source.features[i] ?? 0) - (glyph.features[i] ?? 0)) ** 2;
    for (let block = 0; block < 16; block++) score += ((blocks[block] ?? 0) - (glyph.blockMeans[block] ?? 0)) ** 2;
    const dx = source.tensor[0] - glyph.tensor[0], dxy = source.tensor[1] - glyph.tensor[1], dy = source.tensor[2] - glyph.tensor[2];
    score += lambdaEdge * (dx * dx + 2 * dxy * dxy + dy * dy) + lambdaRate * glyph.rate;
    return { id, score };
  }).sort((a, b) => a.score - b.score || a.id - b.id).slice(0, 16).map(({ id }) => id);
}

export function decodeBucketIndex(data: Uint32Array): number[][] {
  if (data.length !== 128 * RD_BUCKET_STRIDE) throw new Error("Invalid hierarchical candidate index");
  return Array.from({ length: 128 }, (_, i) => Array.from(data.slice(i * RD_BUCKET_STRIDE + 1, i * RD_BUCKET_STRIDE + 1 + (data[i * RD_BUCKET_STRIDE] ?? 0))));
}

export function decodeGlyphLut(buffer: ArrayBuffer): { readonly version: number; readonly records: GlyphLutRecord[]; readonly coverage: Uint8Array } {
  const view = new DataView(buffer);
  if (view.getUint32(0, true) !== GLYPH_RD_LUT_MAGIC) throw new Error("Invalid glyph RD LUT magic");
  const version = view.getUint32(4, true);
  if (version !== OPTICS_ABI_VERSION) throw new Error(`Unsupported glyph LUT version ${version}`);
  const count = view.getUint32(8, true);
  const records: GlyphLutRecord[] = [];
  for (let i = 0; i < count; i++) {
    const offset = GLYPH_RD_LUT_HEADER_BYTES + i * GLYPH_RD_RECORD_BYTES;
    records.push({
      glyphId: view.getUint16(offset, true), codepoint: view.getUint32(offset + 4, true),
      layer: view.getUint8(offset + 8), atlasIndex: view.getUint16(offset + 12, true),
      means: new Uint16Array(16).map((_, j) => view.getUint16(offset + 16 + j * 2, true)),
      variances: new Uint16Array(16).map((_, j) => view.getUint16(offset + 48 + j * 2, true)),
      tensor: [view.getFloat32(offset + 80, true), view.getFloat32(offset + 84, true), view.getFloat32(offset + 88, true)],
      features: new Float32Array(6).map((_, j) => view.getFloat32(offset + 92 + j * 4, true)),
      rateQ: view.getUint16(offset + 116, true), reserved: view.getUint32(offset + 128, true),
      mean: view.getFloat32(offset + 120, true), variance: view.getFloat32(offset + 124, true),
    });
  }
  return { version, records, coverage: new Uint8Array(buffer, GLYPH_RD_LUT_HEADER_BYTES + count * GLYPH_RD_RECORD_BYTES) };
}

export function sourceSamplesFromTexture(texture: Uint8Array, width: number, height: number, cellX: number, cellY: number, columns = 256, rows = 128): Float32Array {
  const samples = new Float32Array(GLYPH_CELL_PIXELS);
  for (let y = 0; y < GLYPH_CELL_HEIGHT; y++) for (let x = 0; x < GLYPH_CELL_WIDTH; x++) {
    const physicalWidth = Math.max(1, Math.floor(width / columns));
    const physicalHeight = Math.max(1, Math.floor(height / rows));
    const sx = Math.min(width - 1, cellX * physicalWidth + Math.floor(x * (physicalWidth - 1) / (GLYPH_CELL_WIDTH - 1)));
    const sy = Math.min(height - 1, cellY * physicalHeight + Math.floor(y * (physicalHeight - 1) / (GLYPH_CELL_HEIGHT - 1)));
    const offset = (sy * width + sx) * 4;
    // Same operation order and precision as `dot(rgb, vec3(0.2126, 0.7152, 0.0722))` on rgba8unorm texels.
    const red = Math.fround((texture[offset] ?? 0) / 255);
    const green = Math.fround((texture[offset + 1] ?? 0) / 255);
    const blue = Math.fround((texture[offset + 2] ?? 0) / 255);
    samples[y * 8 + x] = Math.fround(Math.fround(Math.fround(0.2126 * red) + Math.fround(0.7152 * green)) + Math.fround(0.0722 * blue));
  }
  return samples;
}

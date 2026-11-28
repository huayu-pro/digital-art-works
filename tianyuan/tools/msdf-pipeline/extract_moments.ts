import { GLYPH_RD_LUT_HEADER_BYTES, GLYPH_RD_LUT_MAGIC, GLYPH_RD_RECORD_BYTES, OPTICS_ABI_VERSION, RD_BUCKET_GLYPH_CAPACITY, type GlyphLutRecord } from "@tianyuan/shared-abi";
import { angleBucket, createGlyph, sampleFeatures, type RdGlyph } from "../../packages/gpu-optics/src/rdReference.ts";

export interface MomentResult { readonly buffer: ArrayBuffer; readonly glyphs: readonly RdGlyph[]; readonly bucketIndex: readonly (readonly number[])[] }

export function shannonRates(codepoints: readonly number[], corpus: string): Float32Array {
  const counts = new Float64Array(codepoints.length); counts.fill(1);
  for (const char of corpus) {
    const index = codepoints.indexOf(char.codePointAt(0) ?? 0);
    if (index >= 0) counts[index] = (counts[index] ?? 0) + 1;
  }
  const total = counts.reduce((sum, count) => sum + count, 0);
  return Float32Array.from(counts, (count) => Math.min(1, -Math.log2(count / total) / 16));
}

export function extractMoments(records: readonly { codepoint: number }[], coverage: Uint8Array, corpus: string): MomentResult {
  const buffer = new ArrayBuffer(GLYPH_RD_LUT_HEADER_BYTES + records.length * GLYPH_RD_RECORD_BYTES + records.length * 128);
  const view = new DataView(buffer);
  view.setUint32(0, GLYPH_RD_LUT_MAGIC, true); view.setUint32(4, OPTICS_ABI_VERSION, true);
  view.setUint32(8, records.length, true); view.setUint32(12, GLYPH_RD_RECORD_BYTES, true);
  view.setUint32(16, GLYPH_RD_LUT_HEADER_BYTES, true); view.setUint32(20, GLYPH_RD_LUT_HEADER_BYTES + records.length * GLYPH_RD_RECORD_BYTES, true);
  view.setUint32(24, 8, true); view.setUint32(28, 16, true);
  const rates = shannonRates(records.map((record) => record.codepoint), corpus);
  const glyphs: RdGlyph[] = [];
  const buckets = Array.from({ length: 16 * 8 }, () => new Map<number, number>());  for (let id = 0; id < records.length; id++) {
    const source = coverage.subarray(id * 128, (id + 1) * 128);
    const samples = Float32Array.from(source, (value) => value / 255);
    const rate = rates[id] ?? 0;
    const glyph = createGlyph(id, samples, rate); glyphs.push(glyph);
    const offset = GLYPH_RD_LUT_HEADER_BYTES + id * GLYPH_RD_RECORD_BYTES;
    view.setUint16(offset, id, true); view.setUint32(offset + 4, records[id]?.codepoint ?? 0, true);
    view.setUint8(offset + 8, id < 16 ? 0 : id < 384 ? 1 : 2 + Math.floor((id - 384) / 512));
    view.setUint16(offset + 12, id < 16 ? id : id < 384 ? id - 16 : (id - 384) % 512, true);
    for (let block = 0; block < 16; block++) {
      let mean = 0, variance = 0;
      const bx = (block % 4) * 2, by = Math.floor(block / 4) * 4;
      for (let y = 0; y < 4; y++) for (let x = 0; x < 2; x++) mean += samples[(by + y) * 8 + bx + x] ?? 0;
      mean /= 8;
      for (let y = 0; y < 4; y++) for (let x = 0; x < 2; x++) variance += ((samples[(by + y) * 8 + bx + x] ?? 0) - mean) ** 2;
      variance /= 8;
      view.setUint16(offset + 16 + block * 2, Math.round(Math.min(1, mean) * 65535), true);
      view.setUint16(offset + 48 + block * 2, Math.round(Math.min(1, variance) * 65535), true);
    }
    view.setFloat32(offset + 80, glyph.tensor[0], true); view.setFloat32(offset + 84, glyph.tensor[1], true); view.setFloat32(offset + 88, glyph.tensor[2], true);
    const features = sampleFeatures(samples);
    for (let j = 0; j < 6; j++) view.setFloat32(offset + 92 + j * 4, features[j] ?? 0, true);
    view.setUint16(offset + 116, Math.round(rate * 65535), true); view.setFloat32(offset + 120, glyph.mean, true); view.setFloat32(offset + 124, glyph.variance, true);
    const key = Math.floor(glyph.mean * 16) * 8 + angleBucket(glyph.angle);
    if (id >= 384) continue;
    const bucket = buckets[Math.min(127, Math.max(0, key))];
    if (bucket !== undefined) bucket.set(id, glyph.mean * glyph.mean + glyph.variance);
  }
  const bucketIndex = buckets.map((bucket) => [...bucket.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, RD_BUCKET_GLYPH_CAPACITY).map(([id]) => id));
  new Uint8Array(buffer, GLYPH_RD_LUT_HEADER_BYTES + records.length * GLYPH_RD_RECORD_BYTES).set(coverage);
  return { buffer, glyphs, bucketIndex };
}

export function decodeGlyphLut(buffer: ArrayBuffer): { records: GlyphLutRecord[]; coverage: Uint8Array } {
  const view = new DataView(buffer), count = view.getUint32(8, true);
  const records = Array.from({ length: count }, (_, id) => {
    const offset = GLYPH_RD_LUT_HEADER_BYTES + id * GLYPH_RD_RECORD_BYTES;
    return { glyphId: view.getUint16(offset, true), codepoint: view.getUint32(offset + 4, true), layer: view.getUint32(offset + 8, true), atlasIndex: view.getUint16(offset + 12, true), means: new Uint16Array(16).map((_, j) => view.getUint16(offset + 16 + 2 * j, true)), variances: new Uint16Array(16).map((_, j) => view.getUint16(offset + 48 + 2 * j, true)), tensor: [view.getFloat32(offset + 80, true), view.getFloat32(offset + 84, true), view.getFloat32(offset + 88, true)] as const, features: new Float32Array(6).map((_, j) => view.getFloat32(offset + 92 + j * 4, true)), rateQ: view.getUint16(offset + 116, true), reserved: view.getUint32(offset + 128, true), mean: view.getFloat32(offset + 120, true), variance: view.getFloat32(offset + 124, true) };
  });
  return { records, coverage: new Uint8Array(buffer, view.getUint32(20, true)) };
}

import { describe, expect, it } from "vitest";
import { createGlyph, createSourceCell, distortion, localSsim, quantizeCell, sourceSamplesFromTexture, decodeBucketIndex } from "../src/rdReference";

describe("Shannon rate-distortion ASCII quantization", () => {
  it("uses full-cell SSIM rather than luminance ranking", () => {
    const a = new Float32Array(128), b = new Float32Array(128);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 8; x++) {
      a[y * 8 + x] = (x + y) % 2;
      b[y * 8 + x] = (x + y + 1) % 2;
    }
    const source = createSourceCell(a);
    const direct = createGlyph(0, a), opposite = createGlyph(1, b);
    expect(localSsim(a, a)).toBeCloseTo(1, 8);
    expect(localSsim(a, b)).toBeLessThan(0.1);
    expect(distortion(source, direct)).toBeLessThan(distortion(source, opposite));
    expect(quantizeCell(source, [direct, opposite]).glyph.id).toBe(0);
  });

  it("penalizes structure tensor error and information rate", () => {
    const field = Float32Array.from({ length: 128 }, (_, i) => i % 8 < 4 ? 1 : 0);
    const source = createSourceCell(field);
    expect(distortion(source, createGlyph(0, field, 1))).toBeGreaterThan(distortion(source, createGlyph(0, field, 0)));
  });

  it("samples the complete physical footprint at 4K without dropping column fifteen", () => {
    const source = new Uint8Array(3840 * 2160 * 4);
    source[14 * 4] = 255;
    const samples = sourceSamplesFromTexture(source, 3840, 2160, 0, 0);
    expect(samples[7]).toBeCloseTo(0.2126);
    const columns = [0, 2, 4, 6, 8, 10, 12, 14];
    for (const x of columns) source[x * 4] = 255;
    const sampled = sourceSamplesFromTexture(source, 3840, 2160, 0, 0);
    for (let x = 0; x < 8; x++) expect(sampled[x]).toBeCloseTo(0.2126);
    expect(sourceSamplesFromTexture(source, 3840, 2160, 255, 127).length).toBe(128);
  });

  it("rejects a stale bucket stride", () => {
    expect(() => decodeBucketIndex(new Uint32Array(128 * 17))).toThrow("Invalid hierarchical candidate index");
  });
});

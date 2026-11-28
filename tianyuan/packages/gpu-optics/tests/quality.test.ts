import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { referenceGlyphs } from "../src/assets";
import { sourceSamplesFromTexture, decodeBucketIndex } from "../src/rdReference";
import { qualityComparison, sceneNormalLuminance } from "../src/quality";

describe("quantitative RD ASCII reconstruction", () => {
  it("improves full-cell SSIM at least 35% over the best 1D luminance ASCII", () => {
    const bytes = readFileSync(new URL("../assets/glyph_rd_lut.bin", import.meta.url));
    const glyphs = referenceGlyphs(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    const bucketsBytes = readFileSync(new URL("../assets/glyph_rd_buckets.bin", import.meta.url));
    const buckets = decodeBucketIndex(new Uint32Array(bucketsBytes.buffer, bucketsBytes.byteOffset, bucketsBytes.byteLength / 4));
    for (const variant of [0, 1]) {
      const width = 512, height = 256, image = sceneNormalLuminance(width, height, variant);
      const sources = [];
      for (let y = 0; y < 32; y++) for (let x = 0; x < 128; x++) sources.push({ samples: sourceSamplesFromTexture(image, width, height, x, y, 128, 32) });
      const result = qualityComparison(sources, glyphs, buckets);
      console.log(`RD quality scene ${variant}: RD=${result.rd}, luminance=${result.baseline}, improvement=${result.improvement}`);
      expect(result.improvement).toBeGreaterThanOrEqual(0.35);
    }
  });
});

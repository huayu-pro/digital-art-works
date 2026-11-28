import { describe, expect, it } from "vitest";
import {
  GLYPH_RD_RECORD_LAYOUT,
  JFA_UNIFORM_BYTES,
  OPTICS_FIELD_HEIGHT,
  OPTICS_FIELD_WIDTH,
  OPTICS_UNIFORM_BYTES,
  QUANTIZED_CELL_BYTES,
  QUANTIZED_CELL_LAYOUT,
  RC_BASE_ANGULAR_DIRS,
  RC_BASE_PROBE_SPACING,
  RC_CASCADE_COUNT,
  RC_MAX_ALBEDO,
  RC_UNIFORM_BYTES,
  RD_BUCKET_STRIDE,
  RD_GLYPH_COUNT,
  SCENE_CELL_OPTICS_BYTES,
  SPECTRAL_TONEMAP_UNIFORM_BYTES,
  SpatialMaterial,
  VM_FUSION_UNIFORM_BYTES,
  decodePolarityWord,
  hashFractureSeed,
  packSpatialWallWord,
} from "../src/optics";

describe("GPU optical binary ABI", () => {
  it("defines 16-byte cells with exact field offsets", () => {
    expect(QUANTIZED_CELL_BYTES).toBe(16);
    expect(RD_GLYPH_COUNT).toBe(2432);
    expect(QUANTIZED_CELL_LAYOUT.glyphId.byteOffset).toBe(0);
    expect(QUANTIZED_CELL_LAYOUT.angle.byteOffset).toBe(4);
    expect(QUANTIZED_CELL_LAYOUT.fractureSeed.byteOffset).toBe(8);
    expect(QUANTIZED_CELL_LAYOUT.cost.byteOffset).toBe(12);
    expect(QUANTIZED_CELL_LAYOUT.cost.type).toBe("f32");
    expect(OPTICS_UNIFORM_BYTES % 16).toBe(0);
    expect(QUANTIZED_CELL_LAYOUT.glyphId.bytes).toBe(4);
    expect(RD_BUCKET_STRIDE).toBe(65);
    expect(GLYPH_RD_RECORD_LAYOUT.layer).toBe(8);
    expect(GLYPH_RD_RECORD_LAYOUT.features).toBe(92);
  });

  it("defines 16-byte-aligned St3 Radiance Cascades and VM fusion contracts", () => {
    expect(OPTICS_FIELD_WIDTH).toBe(512);
    expect(OPTICS_FIELD_HEIGHT).toBe(256);
    expect(RC_CASCADE_COUNT).toBe(4);
    expect(RC_BASE_PROBE_SPACING).toBe(2);
    expect(RC_BASE_ANGULAR_DIRS).toBe(4);
    expect(RC_MAX_ALBEDO).toBeLessThan(0.85);
    for (const bytes of [
      SCENE_CELL_OPTICS_BYTES,
      JFA_UNIFORM_BYTES,
      RC_UNIFORM_BYTES,
      VM_FUSION_UNIFORM_BYTES,
      SPECTRAL_TONEMAP_UNIFORM_BYTES,
    ]) {
      expect(bytes % 16).toBe(0);
    }
    const packed = packSpatialWallWord(220, SpatialMaterial.CINNABAR_HGS, true, 14);
    expect(packed & 0xff).toBe(220);
    expect((packed >>> 8) & 0x07).toBe(SpatialMaterial.CINNABAR_HGS);
    expect((packed >>> 11) & 1).toBe(1);
    expect((packed >>> 12) & 0x0f).toBe(14);
  });

  it("normalizes unsigned polarity and produces deterministic cell seeds", () => {
    expect(decodePolarityWord(0)).toBe(0);
    expect(decodePolarityWord(0xffff)).toBe(1);
    expect(hashFractureSeed(17, 400)).toBe(hashFractureSeed(17, 400));
    expect(hashFractureSeed(17, 400)).not.toBe(hashFractureSeed(18, 400));
  });
});

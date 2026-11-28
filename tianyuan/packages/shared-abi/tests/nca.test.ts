import { describe, expect, it } from "vitest";
import {
  DYNAMIC_ASEMIC_ATLAS_LAYER,
  DYNAMIC_ASEMIC_ATLAS_OFFSET,
  DYNAMIC_ASEMIC_GLYPH_OFFSET,
  DYNAMIC_ASEMIC_SLOT_COUNT,
  MMIO,
  MSDF_ATLAS_GLYPH_CAPACITY,
  NCA_CHANNELS,
  NCA_COMPOSE_UNIFORM_BYTES,
  NCA_COMPOSE_UNIFORM_LAYOUT,
  NCA_DAMAGE_UNIFORM_BYTES,
  NCA_DAMAGE_UNIFORM_LAYOUT,
  NCA_GRID_CELLS,
  NCA_GRID_HEIGHT,
  NCA_GRID_WIDTH,
  NCA_HIDDEN_CHANNELS,
  NCA_HIDDEN_DIM,
  NCA_PARAM_COUNT,
  NCA_PERCEPTION_CHANNELS,
  NCA_STATE_BYTES,
  NCA_UNIFORM_BYTES,
  NCA_UNIFORM_LAYOUT,
  NCA_VISIBLE_CHANNELS,
  NCA_WEIGHTS_HEADER_BYTES,
  NCA_WEIGHTS_PAYLOAD_BYTES,
  NCA_WEIGHTS_TOTAL_BYTES,
  RD_GLYPH_COUNT,
  decodeAsemicEntropyWord,
  encodeAsemicEntropyWord,
} from "../src/index.ts";

describe("NCA & Asemic shared ABI contract", () => {
  it("locks exact Mordvintsev 16-ch architecture and 6,256 parameter count", () => {
    expect(NCA_GRID_WIDTH).toBe(160);
    expect(NCA_GRID_HEIGHT).toBe(90);
    expect(NCA_GRID_CELLS).toBe(14_400);
    expect(NCA_VISIBLE_CHANNELS + NCA_HIDDEN_CHANNELS).toBe(NCA_CHANNELS);
    expect(NCA_PERCEPTION_CHANNELS).toBe(NCA_CHANNELS * 3);
    expect(NCA_HIDDEN_DIM).toBe(96);
    const expectedParams =
      NCA_PERCEPTION_CHANNELS * NCA_HIDDEN_DIM +
      NCA_HIDDEN_DIM +
      NCA_HIDDEN_DIM * NCA_CHANNELS +
      NCA_CHANNELS;
    expect(expectedParams).toBe(6_256);
    expect(NCA_PARAM_COUNT).toBe(6_256);
    expect(NCA_WEIGHTS_HEADER_BYTES).toBe(64);
    expect(NCA_WEIGHTS_PAYLOAD_BYTES).toBe(25_024);
    expect(NCA_WEIGHTS_TOTAL_BYTES).toBe(25_088);
    expect(NCA_STATE_BYTES).toBe(14_400 * 64);
  });

  it("enforces 16-byte aligned uniform sizes and offsets", () => {
    expect(NCA_UNIFORM_BYTES % 16).toBe(0);
    expect(NCA_DAMAGE_UNIFORM_BYTES % 16).toBe(0);
    expect(NCA_COMPOSE_UNIFORM_BYTES % 16).toBe(0);
    expect(NCA_UNIFORM_LAYOUT.pad).toBe(48);
    expect(NCA_DAMAGE_UNIFORM_LAYOUT.pad5).toBe(60);
    expect(NCA_COMPOSE_UNIFORM_LAYOUT.pad).toBe(28);
  });

  it("maps 128 dynamic asemic MSDF slots inside unused Layer-2 Song capacity", () => {
    expect(DYNAMIC_ASEMIC_GLYPH_OFFSET).toBe(RD_GLYPH_COUNT);
    expect(DYNAMIC_ASEMIC_ATLAS_LAYER).toBe(2);
    expect(DYNAMIC_ASEMIC_ATLAS_OFFSET).toBe(512);
    expect(DYNAMIC_ASEMIC_ATLAS_OFFSET + DYNAMIC_ASEMIC_SLOT_COUNT).toBe(MSDF_ATLAS_GLYPH_CAPACITY);
  });

  it("round-trips MMIO ASEMIC_ENTROPY (0x200A)", () => {
    expect(MMIO.ASEMIC_ENTROPY).toBe(0x200a);
    expect(encodeAsemicEntropyWord(0)).toBe(0);
    expect(encodeAsemicEntropyWord(1)).toBe(0xffff);
    expect(decodeAsemicEntropyWord(0x0000)).toBe(0);
    expect(decodeAsemicEntropyWord(0xffff)).toBe(1);
    expect(decodeAsemicEntropyWord(encodeAsemicEntropyWord(0.5))).toBeCloseTo(0.5, 4);
  });
});

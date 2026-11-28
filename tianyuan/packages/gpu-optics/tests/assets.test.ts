import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BOX_DRAWING_CODEPOINTS, RD_GLYPH_COUNT } from "@tianyuan/shared-abi";
import { R12_GLYPH_COUNT } from "../src/glyphMap";
import { referenceGlyphs } from "../src/assets";

const path = new URL("../assets/", import.meta.url);
const TOTAL_GLYPH_COUNT = RD_GLYPH_COUNT + R12_GLYPH_COUNT;

describe("generated authentic optical assets", () => {
  it.skipIf(!existsSync(path))("contains all real six-era glyphs and LUT coverage", () => {
    const manifest = JSON.parse(readFileSync(new URL("manifest.json", path), "utf8")) as { glyphs: { glyphId: number; layer: number; codepoint: number; sha256: string }[] };
    expect(manifest.glyphs).toHaveLength(TOTAL_GLYPH_COUNT);
    // Layer 1 carries the ASCII/geometry inventory plus the Round 12 tiles.
    for (let layer = 0; layer < 6; layer++) expect(manifest.glyphs.filter((glyph) => glyph.layer === layer)).toHaveLength(layer === 0 ? 16 : layer === 1 ? 368 + R12_GLYPH_COUNT : 512);
    for (const codepoint of BOX_DRAWING_CODEPOINTS) expect(manifest.glyphs.some((glyph) => glyph.layer === 1 && glyph.codepoint === codepoint)).toBe(true);
    const lut = readFileSync(new URL("glyph_rd_lut.bin", path));
    const glyphs = referenceGlyphs(lut.buffer.slice(lut.byteOffset, lut.byteOffset + lut.byteLength));
    expect(glyphs).toHaveLength(TOTAL_GLYPH_COUNT);
    const blank = manifest.glyphs.find((glyph) => glyph.layer === 1 && glyph.codepoint === 0x2800);
    expect(blank).toBeDefined();
    expect(blank && glyphs[blank.glyphId]?.mean).toBe(0);
  });
});

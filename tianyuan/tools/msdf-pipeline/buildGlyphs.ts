import { MSDF_ATLAS_CELL_SIZE, MSDF_ATLAS_RANGE_EM } from "@tianyuan/shared-abi";
import { boxDrawingOutline, brailleOutline } from "./geometry.ts";
import { fontGlyphOutline, outlineFont } from "./outlines.ts";
import { parseSvgOutline } from "./svgOutline.ts";
import type { GlyphOutline } from "./types.ts";

export function geometricOutlines(): Map<number, GlyphOutline> {
  const result = new Map<number, GlyphOutline>();
  for (let cp = 0x2800; cp <= 0x28ff; cp++) result.set(cp, brailleOutline(cp));
  for (const cp of [0x2554,0x2550,0x2557,0x2551,0x255a,0x255d,0x250c,0x2500,0x2510,0x2502,0x2514,0x2518,0x251c,0x2524,0x252c,0x2534,0x253c]) result.set(cp, boxDrawingOutline(cp));
  return result;
}

export function syntheticFontFromSvg(glyphs: readonly { codepoint: number; svg: string }[]): Uint8Array {
  const outlines = new Map(glyphs.map((glyph) => [glyph.codepoint, parseSvgOutline(glyph.svg)]));
  return outlineFont(outlines, "Tianyuan Authentic Vector Outlines");
}

export const GENERATOR = Object.freeze({ name: "msdfgen", upstream: "1.13", binding: "@playcanvas/msdfgen-wasm@0.1.1", cell: MSDF_ATLAS_CELL_SIZE, rangeEm: MSDF_ATLAS_RANGE_EM });
export { fontGlyphOutline };

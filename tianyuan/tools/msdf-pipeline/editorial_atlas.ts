import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { PNG } from "pngjs";
import {
  EDITORIAL_ATLAS_GUTTER,
  EDITORIAL_ATLAS_PX_PER_EM,
  EDITORIAL_ATLAS_RANGE_EM,
  EDITORIAL_ATLAS_TILE_SIZE,
  EDITORIAL_ATLAS_WIDTH,
} from "@tianyuan/shared-abi";
import { editorialCharset } from "./editorial_charset.ts";
import { fontGlyphs, loadFont, loadMsdfEngine, vendoredFont } from "./outlines.ts";
import { localFile } from "./sources.ts";
import type { GeneratedGlyph } from "./types.ts";

/**
 * Round 13 editorial MSDF atlas.
 *
 * Each glyph of the editorial charset is rendered by msdfgen from Noto Serif
 * SC, cropped to its ink bounds plus the distance range, then shelf-packed.
 * The manifest stores per-glyph plane bounds in em relative to the pen
 * origin on the baseline, so the runtime can lay text out at any size.
 */

/** msdfgen-wasm also reports the em-space ink bounds of the glyph. */
interface BoundedGlyph extends GeneratedGlyph {
  readonly boundsL: number;
  readonly boundsB: number;
  readonly boundsR: number;
  readonly boundsT: number;
}

interface CroppedGlyph {
  readonly codepoint: number;
  readonly width: number;
  readonly height: number;
  readonly pixels: Uint8Array;
  readonly left: number;
  readonly bottom: number;
  readonly right: number;
  readonly top: number;
  readonly advance: number;
}

export const EDITORIAL_MANIFEST_FIELDS = ["codepoint", "x", "y", "w", "h", "left", "bottom", "right", "top", "advance"] as const;

export interface EditorialAtlasManifest {
  readonly version: 1;
  readonly generator: string;
  readonly font: string;
  readonly pxPerEm: number;
  readonly rangeEm: number;
  readonly width: number;
  readonly height: number;
  readonly fields: readonly string[];
  readonly glyphs: readonly (readonly number[])[];
  readonly sha256: string;
}

const round6 = (value: number): number => Math.round(value * 1e6) / 1e6;

function cropGlyph(codepoint: number, glyph: BoundedGlyph): CroppedGlyph {
  const size = EDITORIAL_ATLAS_TILE_SIZE;
  const scale = EDITORIAL_ATLAS_PX_PER_EM;
  const range = EDITORIAL_ATLAS_RANGE_EM;
  const inked = glyph.boundsR > glyph.boundsL && glyph.boundsT > glyph.boundsB;
  if (!inked) {
    return { codepoint, width: 0, height: 0, pixels: new Uint8Array(0), left: 0, bottom: 0, right: 0, top: 0, advance: round6(glyph.advance) };
  }
  const clampPx = (value: number): number => Math.max(0, Math.min(size, value));
  const x0 = clampPx(Math.floor((glyph.boundsL - range + glyph.translateX) * scale));
  const x1 = clampPx(Math.ceil((glyph.boundsR + range + glyph.translateX) * scale));
  // msdfgen tiles are stored top row first, so em-space y grows downwards in rows.
  const r0 = clampPx(Math.floor(size - (glyph.boundsT + range + glyph.translateY) * scale));
  const r1 = clampPx(Math.ceil(size - (glyph.boundsB - range + glyph.translateY) * scale));
  const width = x1 - x0;
  const height = r1 - r0;
  const pixels = new Uint8Array(width * height * 4);
  for (let row = 0; row < height; row += 1) {
    const from = ((r0 + row) * size + x0) * 4;
    pixels.set(glyph.rgba.subarray(from, from + width * 4), row * width * 4);
  }
  return {
    codepoint, width, height, pixels,
    left: round6(x0 / scale - glyph.translateX),
    right: round6(x1 / scale - glyph.translateX),
    top: round6((size - r0) / scale - glyph.translateY),
    bottom: round6((size - r1) / scale - glyph.translateY),
    advance: round6(glyph.advance),
  };
}

export async function buildEditorialAtlas(): Promise<{ readonly png: Buffer; readonly manifest: EditorialAtlasManifest }> {
  const engine = await loadMsdfEngine();
  const bytes = vendoredFont("NotoSerifSC-Regular.ttf");
  const parsed = loadFont(bytes);
  const msdf = fontGlyphs(engine, bytes);
  // Round 14: the counting-rod block is absent from Noto Serif SC and is baked
  // from the vendored Noto Sans Symbols 2 (OFL). A missing outline in *both*
  // faces still fails the build — no substitution glyphs are allowed.
  const supplementalBytes = vendoredFont("NotoSansSymbols2-Regular.ttf");
  const supplementalParsed = loadFont(supplementalBytes);
  const supplementalMsdf = fontGlyphs(engine, supplementalBytes);
  const cropped: CroppedGlyph[] = [];
  try {
    for (const codepoint of editorialCharset()) {
      const char = String.fromCodePoint(codepoint);
      const primary = parsed.charToGlyphIndex(char) !== 0;
      const supplemental = supplementalParsed.charToGlyphIndex(char) !== 0;
      if (!primary && !supplemental) {
        throw new Error(`No vendored face has an outline for editorial U+${codepoint.toString(16)}`);
      }
      const source = primary ? msdf : supplementalMsdf;
      const glyph = source.generateGlyph(codepoint, EDITORIAL_ATLAS_TILE_SIZE, EDITORIAL_ATLAS_RANGE_EM * EDITORIAL_ATLAS_PX_PER_EM) as BoundedGlyph | null;
      if (glyph === null) throw new Error(`msdfgen rejected editorial U+${codepoint.toString(16)}`);
      cropped.push(cropGlyph(codepoint, glyph));
    }
  } finally {
    msdf.delete();
    supplementalMsdf.delete();
  }
  // Shelf packing, tallest first; the codepoint breaks ties so output is stable.
  const order = [...cropped].sort((a, b) => b.height - a.height || a.codepoint - b.codepoint);
  const placement = new Map<number, { x: number; y: number }>();
  let cursorX = EDITORIAL_ATLAS_GUTTER;
  let shelfY = EDITORIAL_ATLAS_GUTTER;
  let shelfHeight = 0;
  for (const glyph of order) {
    if (glyph.width === 0) { placement.set(glyph.codepoint, { x: 0, y: 0 }); continue; }
    if (cursorX + glyph.width + EDITORIAL_ATLAS_GUTTER > EDITORIAL_ATLAS_WIDTH) {
      shelfY += shelfHeight + EDITORIAL_ATLAS_GUTTER;
      cursorX = EDITORIAL_ATLAS_GUTTER;
      shelfHeight = 0;
    }
    placement.set(glyph.codepoint, { x: cursorX, y: shelfY });
    cursorX += glyph.width + EDITORIAL_ATLAS_GUTTER;
    shelfHeight = Math.max(shelfHeight, glyph.height);
  }
  const height = Math.ceil((shelfY + shelfHeight + EDITORIAL_ATLAS_GUTTER) / 4) * 4;
  const pixels = new Uint8Array(EDITORIAL_ATLAS_WIDTH * height * 4);
  // The gutter stays at distance 0 (far outside) with opaque alpha, so the
  // browser decode path never premultiplies the distance channels.
  for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255;
  for (const glyph of cropped) {
    const at = placement.get(glyph.codepoint);
    if (at === undefined || glyph.width === 0) continue;
    for (let row = 0; row < glyph.height; row += 1) {
      pixels.set(glyph.pixels.subarray(row * glyph.width * 4, (row + 1) * glyph.width * 4), ((at.y + row) * EDITORIAL_ATLAS_WIDTH + at.x) * 4);
    }
  }
  const image = new PNG({ width: EDITORIAL_ATLAS_WIDTH, height });
  image.data = Buffer.from(pixels);
  const png = PNG.sync.write(image);
  const glyphs = cropped.map((glyph) => {
    const at = placement.get(glyph.codepoint) ?? { x: 0, y: 0 };
    return [glyph.codepoint, at.x, at.y, glyph.width, glyph.height, glyph.left, glyph.bottom, glyph.right, glyph.top, glyph.advance];
  });
  const manifest: EditorialAtlasManifest = {
    version: 1,
    generator: "msdfgen 1.13 via @playcanvas/msdfgen-wasm 0.1.1",
    font: "Noto Serif SC 2.003 wght=400 (OFL) + Noto Sans Symbols 2 2.005 (OFL)",
    pxPerEm: EDITORIAL_ATLAS_PX_PER_EM,
    rangeEm: EDITORIAL_ATLAS_RANGE_EM,
    width: EDITORIAL_ATLAS_WIDTH,
    height,
    fields: EDITORIAL_MANIFEST_FIELDS,
    glyphs,
    sha256: createHash("sha256").update(png).digest("hex"),
  };
  return { png, manifest };
}

export async function writeEditorialAtlas(): Promise<void> {
  const directory = localFile("../../packages/gpu-optics/assets");
  mkdirSync(directory, { recursive: true });
  const { png, manifest } = await buildEditorialAtlas();
  writeFileSync(`${directory}/editorial-atlas.png`, png);
  writeFileSync(`${directory}/editorial-atlas.json`, `${JSON.stringify(manifest)}\n`);
  console.log(`Generated ${manifest.glyphs.length} editorial MSDF glyphs in a ${manifest.width}x${manifest.height} atlas.`);
}

export function checkEditorialAtlas(): void {
  const directory = localFile("../../packages/gpu-optics/assets");
  const manifest = JSON.parse(readFileSync(`${directory}/editorial-atlas.json`, "utf8")) as EditorialAtlasManifest;
  const png = readFileSync(`${directory}/editorial-atlas.png`);
  if (createHash("sha256").update(png).digest("hex") !== manifest.sha256) throw new Error("Editorial atlas hash mismatch");
  if (manifest.pxPerEm !== EDITORIAL_ATLAS_PX_PER_EM || manifest.rangeEm !== EDITORIAL_ATLAS_RANGE_EM || manifest.width !== EDITORIAL_ATLAS_WIDTH) {
    throw new Error("Editorial atlas layout differs from shared-abi");
  }
  const present = new Set(manifest.glyphs.map((entry) => entry[0]));
  const missing = editorialCharset().filter((codepoint) => !present.has(codepoint));
  if (missing.length > 0) {
    throw new Error(`Editorial atlas is stale; regenerate with --editorial. Missing ${missing.map((cp) => String.fromCodePoint(cp)).join("")}`);
  }
  const image = PNG.sync.read(png);
  for (const entry of manifest.glyphs) {
    const [codepoint = 0, x = 0, y = 0, w = 0, h = 0] = entry;
    if (w === 0) continue;
    let ink = 0;
    for (let row = 0; row < h; row += 1) {
      for (let col = 0; col < w; col += 1) {
        const offset = ((y + row) * image.width + x + col) * 4;
        const r = image.data[offset] ?? 0, g = image.data[offset + 1] ?? 0, b = image.data[offset + 2] ?? 0;
        if (Math.max(Math.min(r, g), Math.min(Math.max(r, g), b)) > 127) ink += 1;
      }
    }
    if (ink === 0) throw new Error(`Editorial glyph U+${codepoint.toString(16)} has an empty tile`);
  }
  console.log(`Editorial atlas verified: ${manifest.glyphs.length} glyphs cover the guide copy.`);
}

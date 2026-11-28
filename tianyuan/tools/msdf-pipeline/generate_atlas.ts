import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { BOX_DRAWING_CODEPOINTS, CORE_HANZI_COUNT, GLYPH_CELL_PIXELS, MSDF_ATLAS_CELL_SIZE, MSDF_ATLAS_COLUMNS, MSDF_ATLAS_HEIGHT, MSDF_ATLAS_LAYER_COUNT, MSDF_ATLAS_WIDTH, NUMERIC_GLYPHS, RD_GLYPH_COUNT, RD_HANZI_GLYPH_OFFSET } from "@tianyuan/shared-abi";
import { fontGlyphOutline, fontGlyphs, loadFont, loadMsdfEngine, outlineFont, vendoredFont } from "./outlines.ts";
import { boxDrawingOutline, brailleOutline } from "./geometry.ts";
import { createCharacterSelection, fetchVerifiedSvg, localFile, parseSourceIndex, SOURCE_REVISION, type SelectedCharacter } from "./sources.ts";
import { GLYPH_CORPUS } from "./corpus.ts";
import { buildR12AtlasTiles } from "./r12_glyphs.ts";
import { parseSvgOutline } from "./svgOutline.ts";
import { rasterizeOutline } from "./rasterize.ts";
import type { GlyphOutline, MsdfEngine, MsdfFont } from "./types.ts";

export interface AtlasGlyphRecord {
  readonly glyphId: number; readonly layer: number; readonly codepoint: number; readonly char: string;
  readonly atlasIndex: number; readonly x: number; readonly y: number; readonly advance: number;
  readonly source: string; readonly sha256: string;
}
export interface AtlasResult {
  readonly width: number; readonly height: number; readonly layers: number;
  readonly layerPixels: readonly Uint8Array[]; readonly records: readonly AtlasGlyphRecord[];
  /** Round 12 procedural glyph records, appended after the legacy inventory. */
  readonly r12Records: readonly AtlasGlyphRecord[];
  readonly coverage: Uint8Array; readonly selection: readonly SelectedCharacter[];
}
interface SourceFont { readonly parsed: ReturnType<typeof loadFont>; readonly msdf: MsdfFont; readonly lookup: ReadonlyMap<number, number> }

function sourceSelection(): SelectedCharacter[] {
  const indexes = ["seal", "bronze", "oracle"].map((layer) => parseSourceIndex(readFileSync(localFile(`vendor/indexes/${layer}.csv`), "utf8"))) as ["seal", "bronze", "oracle"];
  return createCharacterSelection(indexes, GLYPH_CORPUS, CORE_HANZI_COUNT);
}

function sourceFont(engine: MsdfEngine, outlines: ReadonlyMap<number, GlyphOutline>, name: string): SourceFont {
  const lookup = new Map<number, number>();
  const mapped = new Map<number, GlyphOutline>();
  for (const [index, codepoint] of [...outlines.keys()].sort((a, b) => a - b).entries()) {
    const internal = 0x10100 + index;
    lookup.set(codepoint, internal); mapped.set(internal, outlines.get(codepoint) as GlyphOutline);
  }
  const bytes = outlineFont(mapped, name);
  return { parsed: loadFont(bytes), msdf: fontGlyphs(engine, bytes), lookup };
}

export async function generateAtlas(): Promise<AtlasResult> {
  const engine = await loadMsdfEngine();
  const characters = sourceSelection();
  const geometry = new Map<number, GlyphOutline>();
  for (let codepoint = 0x2800; codepoint <= 0x28ff; codepoint++) geometry.set(codepoint, brailleOutline(codepoint));
  for (const codepoint of BOX_DRAWING_CODEPOINTS) geometry.set(codepoint, boxDrawingOutline(codepoint));
  const geometryFont = sourceFont(engine, geometry, "Tianyuan Exact Braille And Tablature");
  const ancient: SourceFont[] = [];
  const sources = new Map<number, { source: string; sha256: string }>();
  for (let layer = 3; layer <= 5; layer++) {
    const name = layer === 3 ? "seal" : layer === 4 ? "bronze" : "oracle";
    const outlines = new Map<number, GlyphOutline>();
    for (let index = 0; index < CORE_HANZI_COUNT; index++) {
      const character = characters[index];
      if (character === undefined) throw new Error("Incomplete four-era authentic glyph inventory");
      const id = RD_HANZI_GLYPH_OFFSET + (layer - 2) * CORE_HANZI_COUNT + index;
      const source = character[name];
      const svg = await fetchVerifiedSvg(localFile("vendor/vectors"), name, source);
      outlines.set(id, parseSvgOutline(svg));
      sources.set(id, { source: `zhouyongh/hanzi-glyphs-svg@${SOURCE_REVISION}/glyphs/${name}/${source.file}`, sha256: source.sha256 });
    }
    ancient.push(sourceFont(engine, outlines, `Tianyuan Authentic ${name}`));
  }
  const latinBytes = vendoredFont("RobotoMono-Regular.ttf"), songBytes = vendoredFont("NotoSerifSC-Regular.ttf");
  const latin = loadFont(latinBytes), song = loadFont(songBytes);
  const latinMsdf = fontGlyphs(engine, latinBytes), songMsdf = fontGlyphs(engine, songBytes);
  const layerPixels = Array.from({ length: MSDF_ATLAS_LAYER_COUNT }, () => new Uint8Array(MSDF_ATLAS_WIDTH * MSDF_ATLAS_HEIGHT * 4));
  const coverage = new Uint8Array(RD_GLYPH_COUNT * GLYPH_CELL_PIXELS);
  const records: AtlasGlyphRecord[] = [];
  for (let layer = 0; layer < 6; layer++) {
    const count = layer === 0 ? 16 : layer === 1 ? 368 : 512;
    for (let index = 0; index < count; index++) {
      const id = layer === 0 ? index : layer === 1 ? 16 + index : RD_HANZI_GLYPH_OFFSET + (layer - 2) * CORE_HANZI_COUNT + index;
      const codepoint = layer === 0 ? NUMERIC_GLYPHS[index]?.codePointAt(0) ?? 0 : layer === 1 ? index < 95 ? index + 32 : index < 112 ? BOX_DRAWING_CODEPOINTS[index - 95] ?? 0 : 0x2800 + index - 112 : characters[index]?.codepoint ?? 0;
      const original = layer === 0 || (layer === 1 && index < 95);
      const font = original ? { parsed: latin, msdf: latinMsdf, lookup: new Map([[codepoint, codepoint]]) } : layer === 1 ? geometryFont : layer === 2 ? { parsed: song, msdf: songMsdf, lookup: new Map([[codepoint, codepoint]]) } : ancient[layer - 3];
      if (font === undefined) throw new Error(`Missing real source font at layer ${layer}`);
      const lookup = font.lookup.get(layer >= 3 ? id : codepoint);
      if (lookup === undefined) throw new Error(`Missing stable glyph map: layer ${layer}, U+${codepoint.toString(16)}`);
      const msdfGlyph = font.msdf.generateGlyph(lookup, MSDF_ATLAS_CELL_SIZE, 8);
      if (msdfGlyph === null) throw new Error(`msdfgen rejected authentic glyph: layer ${layer}, U+${codepoint.toString(16)}, internal ${lookup.toString(16)}`);
      const outline = fontGlyphOutline(font.parsed, lookup);
      if (outline.commands.length === 0 && codepoint !== 32 && codepoint !== 0x2800) throw new Error(`Empty glyph at U+${codepoint.toString(16)}`);
      const raster = rasterizeOutline(outline, 8, 16);
      if (id * GLYPH_CELL_PIXELS + raster.length > coverage.length || raster.length !== GLYPH_CELL_PIXELS) throw new Error(`Coverage layout error: layer ${layer}, glyph ${id}, raster ${raster.length}, capacity ${coverage.length}`);
      coverage.set(raster, id * GLYPH_CELL_PIXELS);
      const atlasX = index % 16, atlasY = Math.floor(index / 16), target = layerPixels[layer];
      if (target === undefined) throw new Error("Missing atlas page");
      for (let row = 0; row < MSDF_ATLAS_CELL_SIZE; row++) for (let col = 0; col < MSDF_ATLAS_CELL_SIZE; col++) {
        target.set(msdfGlyph.rgba.subarray((row * 64 + col) * 4, (row * 64 + col) * 4 + 4), ((atlasY * 64 + row) * MSDF_ATLAS_WIDTH + atlasX * 64 + col) * 4);
      }
      const source = sources.get(id);
      records.push({ glyphId: id, layer, codepoint, char: String.fromCodePoint(codepoint), atlasIndex: index, x: atlasX, y: atlasY, advance: outline.advance, source: source?.source ?? (layer === 2 ? "Noto Serif SC 2.003 wght=400" : original ? "Roboto Mono (OFL)" : "Tianyuan analytic tablature / 2x4 Braille"), sha256: source?.sha256 ?? createHash("sha256").update(msdfGlyph.rgba).digest("hex") });
    }
  }
  latinMsdf.delete(); songMsdf.delete(); geometryFont.msdf.delete(); for (const font of ancient) font.msdf.delete();
  if (records.length !== RD_GLYPH_COUNT) throw new Error(`Expected ${RD_GLYPH_COUNT} glyphs, generated ${records.length}`);
  // Round 12: the 160 procedural stroke glyphs become real MSDF tiles in the
  // free tail of layer 1. Legacy glyph ids and tiles never move.
  const r12Records: AtlasGlyphRecord[] = [];
  for (const entry of buildR12AtlasTiles()) {
    const target = layerPixels[entry.layer];
    if (target === undefined) throw new Error("Missing atlas page for the Round 12 glyphs");
    const atlasX = entry.atlasIndex % MSDF_ATLAS_COLUMNS;
    const atlasY = Math.floor(entry.atlasIndex / MSDF_ATLAS_COLUMNS);
    for (let row = 0; row < MSDF_ATLAS_CELL_SIZE; row++) for (let col = 0; col < MSDF_ATLAS_CELL_SIZE; col++) {
      const from = (row * MSDF_ATLAS_CELL_SIZE + col) * 4;
      target.set(entry.tile.subarray(from, from + 4), ((atlasY * MSDF_ATLAS_CELL_SIZE + row) * MSDF_ATLAS_WIDTH + atlasX * MSDF_ATLAS_CELL_SIZE + col) * 4);
    }
    r12Records.push({
      glyphId: entry.glyphId, layer: entry.layer, codepoint: 0xffffffff, char: "",
      atlasIndex: entry.atlasIndex, x: atlasX, y: atlasY, advance: 0.5,
      source: `Tianyuan Round 12 procedural stroke family (logical 0x${entry.logicalId.toString(16)})`,
      sha256: createHash("sha256").update(entry.tile).digest("hex"),
    });
  }
  return { width: MSDF_ATLAS_WIDTH, height: MSDF_ATLAS_HEIGHT, layers: MSDF_ATLAS_LAYER_COUNT, layerPixels, records, r12Records, coverage, selection: characters };
}

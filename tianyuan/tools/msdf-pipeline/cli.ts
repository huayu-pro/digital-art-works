import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { PNG } from "pngjs";
import { MSDF_ATLAS_RANGE_EM, MSDF_ATLAS_CELL_SIZE, MSDF_ATLAS_COLUMNS, RD_BUCKET_STRIDE, GLYPH_RD_LUT_HEADER_BYTES, GLYPH_RD_RECORD_BYTES, RD_GLYPH_COUNT } from "@tianyuan/shared-abi";
import { generateAtlas } from "./generate_atlas.ts";
import { extractMoments } from "./extract_moments.ts";
import { ASCII_CORPUS, GLYPH_CORPUS } from "./corpus.ts";
import { localFile, SOURCE_REVISION } from "./sources.ts";
import { R12_ATLAS_LAYER, R12_ATLAS_OFFSET } from "./r12_glyphs.ts";
import { checkEditorialAtlas, writeEditorialAtlas } from "./editorial_atlas.ts";
import { appendR12GlyphsToLut, R12_GLYPH_COUNT } from "../../packages/gpu-optics/src/glyphMap/index.ts";

/** Physical glyph count of the shipped LUT: the legacy inventory plus Round 12. */
const TOTAL_GLYPH_COUNT = RD_GLYPH_COUNT + R12_GLYPH_COUNT;

export async function buildAllAssets(): Promise<void> {
  const atlas = await generateAtlas();
  const directory = localFile("../../packages/gpu-optics/assets");
  mkdirSync(directory, { recursive: true });
  const hashes: Record<string, string> = {};
  for (let layer = 0; layer < atlas.layers; layer++) {
    const pixels = atlas.layerPixels[layer];
    if (pixels === undefined) throw new Error("Missing generated layer");
    const png = new PNG({ width: atlas.width, height: atlas.height }); png.data = Buffer.from(pixels);
    const bytes = PNG.sync.write(png);
    writeFileSync(`${directory}/atlas-layer-${layer}.png`, bytes);
    hashes[`atlas-layer-${layer}.png`] = createHash("sha256").update(bytes).digest("hex");
  }
  const legacy = extractMoments(atlas.records, atlas.coverage, `${ASCII_CORPUS}${GLYPH_CORPUS}`);
  // Round 12 records are appended after the legacy inventory, so every legacy
  // glyph id keeps its exact bytes and its exact atlas tile.
  const lut = appendR12GlyphsToLut(legacy.buffer, { layer: R12_ATLAS_LAYER, atlasOffset: R12_ATLAS_OFFSET });
  writeFileSync(`${directory}/glyph_rd_lut.bin`, Buffer.from(lut));
  hashes["glyph_rd_lut.bin"] = createHash("sha256").update(new Uint8Array(lut)).digest("hex");
  const buckets = new Uint32Array(128 * RD_BUCKET_STRIDE);
  legacy.bucketIndex.forEach((ids, bucket) => { buckets[bucket * RD_BUCKET_STRIDE] = ids.length; ids.forEach((id, index) => { buckets[bucket * RD_BUCKET_STRIDE + index + 1] = id; }); });
  writeFileSync(`${directory}/glyph_rd_buckets.bin`, buckets);
  hashes["glyph_rd_buckets.bin"] = createHash("sha256").update(buckets).digest("hex");
  const manifest = { version: 1, generator: "msdfgen 1.13", sourceRevision: SOURCE_REVISION, width: atlas.width, height: atlas.height, layers: atlas.layers, cellSize: MSDF_ATLAS_CELL_SIZE, rangeEm: MSDF_ATLAS_RANGE_EM, candidateLimit: 16, glyphs: [...atlas.records, ...atlas.r12Records], hashes };
  writeFileSync(`${directory}/manifest.json`, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`Generated ${atlas.records.length + atlas.r12Records.length} real MSDF glyphs and ${lut.byteLength} LUT bytes.`);
  await writeEditorialAtlas();
}

export function checkAssets(): void {
  const directory = localFile("../../packages/gpu-optics/assets");
  const manifest = JSON.parse(readFileSync(`${directory}/manifest.json`, "utf8")) as { glyphs: unknown[]; hashes: Record<string, string> };
  if (manifest.glyphs.length !== TOTAL_GLYPH_COUNT) throw new Error("Atlas inventory mismatch");
  const lut = readFileSync(`${directory}/glyph_rd_lut.bin`);
  const view = new DataView(lut.buffer, lut.byteOffset, lut.byteLength);
  if (view.getUint32(8, true) !== TOTAL_GLYPH_COUNT || view.getUint32(12, true) !== GLYPH_RD_RECORD_BYTES || view.getUint32(16, true) !== GLYPH_RD_LUT_HEADER_BYTES) throw new Error("Invalid glyph LUT layout");
  if (lut.byteLength !== GLYPH_RD_LUT_HEADER_BYTES + TOTAL_GLYPH_COUNT * (GLYPH_RD_RECORD_BYTES + 128)) throw new Error("Invalid glyph LUT extent");
  const buckets = readFileSync(`${directory}/glyph_rd_buckets.bin`);
  if (buckets.byteLength !== 128 * RD_BUCKET_STRIDE * 4) throw new Error("Invalid bucket layout");
  for (const [name, hash] of Object.entries(manifest.hashes)) if (createHash("sha256").update(readFileSync(`${directory}/${name}`)).digest("hex") !== hash) throw new Error(`Asset hash mismatch: ${name}`);
  // The Round 12 tiles must carry ink: an empty tile would render a blank glyph.
  const layer = PNG.sync.read(readFileSync(`${directory}/atlas-layer-${R12_ATLAS_LAYER}.png`));
  for (let index = 0; index < R12_GLYPH_COUNT; index += 1) {
    const atlasIndex = R12_ATLAS_OFFSET + index;
    const ax = (atlasIndex % MSDF_ATLAS_COLUMNS) * MSDF_ATLAS_CELL_SIZE;
    const ay = Math.floor(atlasIndex / MSDF_ATLAS_COLUMNS) * MSDF_ATLAS_CELL_SIZE;
    let ink = 0;
    for (let row = 0; row < MSDF_ATLAS_CELL_SIZE; row += 1) {
      for (let col = 0; col < MSDF_ATLAS_CELL_SIZE; col += 1) {
        const offset = ((ay + row) * layer.width + (ax + col)) * 4;
        if ((layer.data[offset] ?? 0) > 127) ink += 1;
      }
    }
    if (ink === 0) throw new Error(`Round 12 atlas tile ${atlasIndex} is empty`);
  }
  console.log("MSDF inventory, provenance manifest and binary asset hashes verified.");
  checkEditorialAtlas();
}

if (process.argv[1] !== undefined && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  // `--editorial` rebuilds only the Round 13 guide atlas; the legacy layers stay untouched.
  if (process.argv.includes("--check")) checkAssets();
  else if (process.argv.includes("--editorial")) await writeEditorialAtlas();
  else await buildAllAssets();
}

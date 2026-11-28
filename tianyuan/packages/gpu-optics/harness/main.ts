import { createOpticsRenderer } from "../src/index.ts";
import { referenceGlyphs, sourceSamplesFromTexture, createSourceCell, quantizeCell, pruneCandidates, distortion, decodeBucketIndex, type OpticsAssetData } from "../src/index.ts";

async function fetchBytes(path: string): Promise<Uint8Array> {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

async function run(): Promise<void> {
  const atlas = [];
  for (let layer = 0; layer < 6; layer++) {
    const image = new Image();
    image.src = new URL(`../assets/atlas-layer-${layer}.png`, import.meta.url).href;
    await image.decode();
    const canvas = document.createElement("canvas"); canvas.width = image.width; canvas.height = image.height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (context === null) throw new Error("2D PNG decoding unavailable");
    context.drawImage(image, 0, 0);
    atlas.push(new Uint8Array(context.getImageData(0, 0, image.width, image.height).data.buffer));
  }
  const lutBuffer = (await fetchBytes(new URL("../assets/glyph_rd_lut.bin", import.meta.url).href)).buffer as ArrayBuffer;
  const bucketBytes = await fetchBytes(new URL("../assets/glyph_rd_buckets.bin", import.meta.url).href);
  const assets: OpticsAssetData = { atlas, atlasWidth: 1024, atlasHeight: 2560, lut: lutBuffer, buckets: new Uint32Array(bucketBytes.buffer, bucketBytes.byteOffset, bucketBytes.byteLength / 4) };
  const width = 1024, height = 512, source = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const offset = (y * width + x) * 4;
    const value = Math.round((Math.sin(x * 0.07 + Math.cos(y * 0.037)) * 0.35 + Math.cos(y * 0.11) * 0.2 + 0.5) * 255);
    source[offset] = value; source[offset + 1] = value; source[offset + 2] = value; source[offset + 3] = 255;
  }
  const canvas = document.getElementById("optics");
  if (!(canvas instanceof HTMLCanvasElement)) throw new Error("Missing optics test canvas");
  const parameters = new URLSearchParams(location.search);
  const backend = parameters.get("backend") === "webgl2" ? "webgl2" as const : "webgpu" as const;
  const probeAdapter = backend === "webgpu" ? await navigator.gpu.requestAdapter() : null;
  const probeDevice = probeAdapter === null ? undefined : await probeAdapter.requestDevice({ requiredFeatures: ["timestamp-query", "shader-f16"] });
  let gpuError = "";
  probeDevice?.addEventListener("uncapturederror", (event) => { gpuError = event.error.message; console.error(gpuError); });
  const renderer = await createOpticsRenderer(assets, width, height, probeDevice === undefined ? { canvas, backend } : { canvas, backend, webgpu: probeDevice });
  const frame = { source, width, height, polarity: 0, wear: 0.35 };
  await renderer.render(frame);
  const cells = new Uint32Array(await renderer.readCells());
  const duty = new Uint8Array(await renderer.readDutyMask());
  const glyphs = referenceGlyphs(assets.lut);
  const buckets = decodeBucketIndex(assets.buckets);
  const expected = new Uint32Array(cells.length);
  for (let cy = 0; cy < 128; cy++) for (let cx = 0; cx < 256; cx++) {
    const index = cy * 256 + cx;
    const cell = createSourceCell(sourceSamplesFromTexture(source, width, height, cx, cy));
    const chosen = quantizeCell(cell, glyphs, 0.125, 0.003, pruneCandidates(cell, glyphs, buckets));
    expected[index * 4] = chosen.glyph.id;
  }
  let mismatch = 0;
  const differences: unknown[] = [];
  for (let i = 0; i < cells.length / 4; i++) if (cells[i * 4] !== expected[i * 4]) {
    mismatch++;
    if (differences.length < 3) {
      const cell = createSourceCell(sourceSamplesFromTexture(source, width, height, i % 256, Math.floor(i / 256)));
      const pool = pruneCandidates(cell, glyphs, buckets);
      differences.push({ index: i, actual: [...cells.slice(i * 4, i * 4 + 4)], mean: cell.mean, angle: cell.angle, tensor: cell.tensor, candidates: pool.map((id) => ({ id, cost: distortion(cell, glyphs[id]!) })) });
    }
  }
  const dutyValues = new Set(duty);
  const halfW = Math.ceil(width / 2);
  const halfH = Math.ceil(height / 2);
  let qTopLeft = 0;
  let qBottomRight = 0;
  for (let y = 0; y < halfH; y++) {
    for (let x = 0; x < halfW; x++) {
      const val = duty[y * halfW + x] ?? 0;
      if (x < halfW / 2 && y < halfH / 2) qTopLeft += val;
      if (x >= halfW / 2 && y >= halfH / 2) qBottomRight += val;
    }
  }
  document.getElementById("status")!.textContent = JSON.stringify({
    gpuError,
    backend: renderer.device.capabilities,
    mismatch,
    differences,
    cells: cells.slice(0, 24),
    expected: expected.slice(0, 24),
    buckets: assets.buckets.slice(0, 24),
    lut: new Uint32Array(assets.lut).slice(0, 24),
    duty: [...dutyValues],
    dutySum: duty.reduce((a, b) => a + b, 0),
    qTopLeft,
    qBottomRight,
    vram: renderer.device.ledger.bytes,
  });
  renderer.dispose();
}

run().catch((error: unknown) => { document.getElementById("status")!.textContent = error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error); });

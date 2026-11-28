import { createOpticsRenderer, type OpticsAssetData, type OpticsRenderer } from "../src/index.ts";

const WIDTH = 3840;
const HEIGHT = 2160;
const WARMUP = 8;
const SAMPLES = 24;

interface Sample { readonly quantizeMs: number; readonly wearMs: number; readonly totalMs: number }

async function fetchBytes(path: string): Promise<Uint8Array> {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

function statistics(values: readonly number[]): { median: number; p95: number; min: number } {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (fraction: number): number => sorted[Math.min(sorted.length - 1, Math.floor(fraction * sorted.length))] ?? 0;
  return { median: at(0.5), p95: at(0.95), min: sorted[0] ?? 0 };
}

async function run(): Promise<void> {
  const atlas: Uint8Array[] = [];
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
  const parameters = new URLSearchParams(location.search);
  const backend = parameters.get("backend") === "webgl2" ? "webgl2" as const : "webgpu" as const;
  const canvas = document.getElementById("optics");
  if (!(canvas instanceof HTMLCanvasElement)) throw new Error("Missing benchmark canvas");
  const probeAdapter = backend === "webgpu" ? await navigator.gpu.requestAdapter() : null;
  const probeDevice = probeAdapter === null ? undefined : await probeAdapter.requestDevice({ requiredFeatures: ["timestamp-query"] });
  const renderer: OpticsRenderer = await createOpticsRenderer(assets, WIDTH, HEIGHT, probeDevice === undefined ? { canvas, backend } : { canvas, backend, webgpu: probeDevice });
  if (renderer.device.capabilities.software) throw new Error("Benchmark refuses software rasterizers");

  const source = new Uint8Array(WIDTH * HEIGHT * 4);
  for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) {
    const offset = (y * WIDTH + x) * 4;
    const value = Math.round((Math.sin(x * 0.0183 + Math.cos(y * 0.0097)) * 0.35 + Math.cos(y * 0.031) * 0.2 + 0.5) * 255);
    source[offset] = value; source[offset + 1] = value; source[offset + 2] = value; source[offset + 3] = 255;
  }
  const frame = { source, width: WIDTH, height: HEIGHT, polarity: 0, wear: 0.35 };
  const samples: Sample[] = [];
  for (let iteration = 0; iteration < WARMUP + SAMPLES; iteration++) {
    await renderer.render(frame);
    const timing = await renderer.timings();
    if (timing === null) throw new Error("Real GPU timing is unavailable; the 4K budget stays unverified");
    if (iteration >= WARMUP) samples.push({ quantizeMs: timing.quantizeMs, wearMs: timing.wearMs, totalMs: timing.quantizeMs + timing.wearMs });
  }
  const total = statistics(samples.map((sample) => sample.totalMs));
  document.getElementById("status")!.textContent = JSON.stringify({
    backend: renderer.device.capabilities, width: WIDTH, height: HEIGHT, warmup: WARMUP, samples: SAMPLES,
    quantize: statistics(samples.map((sample) => sample.quantizeMs)),
    wear: statistics(samples.map((sample) => sample.wearMs)),
    total, budgetMs: 3.5, pass: total.median < 3.5,
  });
  renderer.dispose();
}

run().catch((error: unknown) => { document.getElementById("status")!.textContent = error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error); });

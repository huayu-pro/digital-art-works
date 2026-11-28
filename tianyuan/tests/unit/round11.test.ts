import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { MMIO, isReadOnlyMmio, q8_8ToFloat } from "@tianyuan/shared-abi";
import { instantiateTianyuan } from "@tianyuan/vm-tianyuan16";
import {
  ARCHITECTURAL_PRESETS,
  DEPTH_STRATA_LAYER_COUNT,
  DEPTH_STRATA_LAYER_VEC4_OFFSET,
  DEPTH_STRATA_UNIFORM_BYTES,
  DepthStrataController,
  STRATA_DEFAULT_WIND_MM,
  STRATA_LAYERS,
  STRATA_PARALLAX_RATIO,
  agxFilmic,
  buildPresetSpatialField,
  circleOfConfusion,
  computeStrataProjection,
  crackMask,
  decodeStrataMmio,
  encodeDepthStrataUniform,
  gamutCompressRec2020,
  isValidPresetSpatialField,
  parallaxOffset,
  premultipliedOver,
  presetSignature,
  sampleNoiseAtlas,
  validateDepthStrataParams,
  validateNoiseAtlas,
  validateXuanPaper,
  windMillimetersToSceneUnits,
} from "@tianyuan/gpu-optics";

const VM_WASM = readFileSync(
  fileURLToPath(new URL("../../packages/vm-tianyuan16/pkg/vm_tianyuan16_bg.wasm", import.meta.url)),
);

const VIEWPORT = { width: 1000, height: 700 } as const;

function frameInput(scrollX: number) {
  return {
    viewport: VIEWPORT,
    scroll: { x: scrollX, y: 0 },
    focusDepth: 420,
    aperture: 0.6,
    maxCoc: 18,
    windMm: 0.1,
    preset: 0,
  } as const;
}

function checksum(values: ArrayLike<number>): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < values.length; i += 1) {
    h = Math.imul(h ^ (values[i]! * 1000 | 0), 16777619) >>> 0;
  }
  return h;
}

describe("Round 11 five-strata core", () => {
  let controller: DepthStrataController;

  beforeAll(() => {
    controller = new DepthStrataController();
  });

  it("computes strictly increasing parallax with a far/near ratio of 400", () => {
    const proj = computeStrataProjection(frameInput(0.002));
    expect(proj.layers).toHaveLength(5);
    const offsets = proj.layers.map((l) => l.offsetX);
    for (let i = 1; i < offsets.length; i++) {
      expect(offsets[i]!).toBeGreaterThan(offsets[i - 1]!);
      expect(Number.isFinite(offsets[i]!)).toBe(true);
    }
    const far = offsets[0]!;
    const near = offsets[4]!;
    expect(far).toBeGreaterThan(0);
    expect(near).toBeGreaterThan(0);
    expect(far).toBeLessThan(near / 10);
    expect(proj.layers[4]!.parallax / proj.layers[0]!.parallax).toBe(400);
    // direction follows the scroll sign
    expect(parallaxOffset(8, { x: -0.5, y: 0 }, VIEWPORT).x).toBeLessThan(0);
    expect(windMillimetersToSceneUnits(STRATA_DEFAULT_WIND_MM)).toBeCloseTo(0.05, 6);
  });

  it("rejects out-of-order depths and validates canonical params", () => {
    const ok = validateDepthStrataParams({
      layers: STRATA_LAYERS,
      focusDepth: 420,
      aperture: 0.6,
      maxCoc: 18,
      windMm: 0.1,
      preset: 0,
    });
    expect(ok).toEqual([]);
    const bad = validateDepthStrataParams({
      layers: [...STRATA_LAYERS].reverse(),
      focusDepth: 420,
      aperture: 0.6,
      maxCoc: 18,
      windMm: 0.1,
      preset: 4,
    });
    expect(bad.length).toBeGreaterThan(0);
    expect(bad.some((p) => p.includes("depth"))).toBe(true);
  });

  it("composites premultiplied alpha over correctly", () => {
    const opaqueRed = [1, 0, 0, 1] as const;
    const green = [0, 1, 0, 1] as const;
    expect(premultipliedOver(opaqueRed, green)).toEqual([1, 0, 0, 1]);
    expect(premultipliedOver([0, 0, 0, 0], green)).toEqual([0, 1, 0, 1]);
    const half = premultipliedOver([0.5, 0, 0, 0.5], green);
    expect(half[0]).toBeCloseTo(0.5, 6);
    expect(half[1]).toBeCloseTo(0.5, 6);
    expect(half[3]).toBeCloseTo(1, 6);
  });

  it("produces signed, bounded circle of confusion that is zero at focus", () => {
    expect(circleOfConfusion(420, 420, 0.6, 18)).toBe(0);
    expect(circleOfConfusion(8, 420, 0.6, 18)).toBeLessThan(0);
    expect(circleOfConfusion(12000, 420, 0.6, 18)).toBeGreaterThan(0);
    const near1 = Math.abs(circleOfConfusion(210, 420, 0.6, 18));
    const near2 = Math.abs(circleOfConfusion(50, 420, 0.6, 18));
    expect(near2).toBeGreaterThan(near1);
    expect(Math.abs(circleOfConfusion(1, 420, 0.6, 18))).toBeLessThanOrEqual(18);
  });

  it("bakes finite, varied, periodic 64^3 noise that is deterministic per seed", () => {
    const atlas = controller.noiseAtlas;
    const validation = validateNoiseAtlas(atlas);
    expect(validation.finite).toBe(true);
    expect(validation.fbmVaries).toBe(true);
    expect(validation.worleyVaries).toBe(true);
    expect(validation.periodic).toBe(true);
    // Cross-boundary continuity inside a single tile.
    const a = sampleNoiseAtlas(atlas.fbm, atlas.width, 0, 0.999, 0.5);
    const b = sampleNoiseAtlas(atlas.fbm, atlas.width, 0, 0.001, 0.5);
    expect(Math.abs(a - b)).toBeLessThan(0.2);
    // Determinism: a second bake of the same seed is bit-identical.
    const again = new DepthStrataController();
    expect(checksum(again.noiseAtlas.fbm)).toBe(checksum(atlas.fbm));
    expect(checksum(again.noiseAtlas.worley)).toBe(checksum(atlas.worley));
    again.dispose();
  });

  it("bakes paper whose cloud and directional fibres differ and couples cracks to MPM stress", () => {
    const paper = controller.xuanPaper;
    const validation = validateXuanPaper(paper);
    expect(validation.finite).toBe(true);
    expect(validation.heightVaries).toBe(true);
    expect(validation.cloudVsDirectionalDistinct).toBe(true);
    const base = crackMask(paper, 0.31, 0.47, 0.8, 0.2, 0.3);
    const moreStress = crackMask(paper, 0.31, 0.47, 0.8, 0.9, 0.9);
    const otherAngle = crackMask(paper, 0.31, 0.47, 2.1, 0.2, 0.3);
    expect(base).not.toBeCloseTo(moreStress, 4);
    expect(base).not.toBeCloseTo(otherAngle, 4);
    expect(crackMask(paper, 0.31, 0.47, 0.8, 0.2, 0.3)).toBe(base);
  });

  it("keeps the AgX reference finite, monotonic and gamut-safe", () => {
    let prev = -1;
    for (let i = 0; i <= 40; i++) {
      const v = agxFilmic(i / 40);
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(prev);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
      prev = v;
    }
    expect(agxFilmic(16)).toBeGreaterThan(0.9);
    expect(agxFilmic(16)).toBeLessThan(1);
    const compressed = gamutCompressRec2020([-0.3, 0.2, 0.7]);
    expect(Math.min(...compressed)).toBeGreaterThanOrEqual(0);
  });

  it("decodes the new MMIO registers without touching legacy semantics", () => {
    expect([MMIO.STRATA_SCROLL_X, MMIO.STRATA_SCROLL_Y, MMIO.STRATA_WIND_MM, MMIO.STRATA_PRESET]).toEqual([
      0x2018, 0x2019, 0x201a, 0x201b,
    ]);
    const ram = new Uint16Array(0x8000);
    ram[MMIO.STRATA_SCROLL_X] = 0x0040; // +0.25
    ram[MMIO.STRATA_SCROLL_Y] = 0xffc0; // -0.25
    ram[MMIO.STRATA_WIND_MM] = 26; // ~0.1016 mm
    ram[MMIO.STRATA_PRESET] = 2;
    const decoded = decodeStrataMmio(ram);
    expect(decoded.scrollX).toBeCloseTo(0.25, 6);
    expect(decoded.scrollY).toBeCloseTo(-0.25, 6);
    expect(decoded.windMm).toBeCloseTo(0.1015625, 6);
    expect(decoded.preset).toBe(2);
    // Legacy read-only windows unchanged; strata regs are not read-only.
    expect(q8_8ToFloat(0x0100)).toBe(1);
    expect(isReadOnlyMmio(MMIO.STRATA_SCROLL_X)).toBe(false);
    expect(isReadOnlyMmio(MMIO.HEAD_DY)).toBe(true);
  });

  it("declares four deterministic, distinct, in-field architecture presets", () => {
    expect(ARCHITECTURAL_PRESETS).toHaveLength(4);
    const hashes = new Set<number>();
    for (let preset = 0; preset < 4; preset++) {
      expect(isValidPresetSpatialField(preset)).toBe(true);
      const sig = presetSignature(preset);
      expect(sig.nonEmptyWords).toBeGreaterThan(20);
      hashes.add(sig.hash);
      const again = buildPresetSpatialField(preset);
      expect(checksum(again)).toBe(checksum(buildPresetSpatialField(preset)));
    }
    expect(hashes.size).toBe(4);
  });

  it("packs the depth uniform with a stable 16-byte-aligned ABI", () => {
    expect(DEPTH_STRATA_UNIFORM_BYTES).toBe(16 + 16 + DEPTH_STRATA_LAYER_COUNT * 16 + 32);
    expect(DEPTH_STRATA_UNIFORM_BYTES % 16).toBe(0);
    expect(DEPTH_STRATA_LAYER_VEC4_OFFSET).toBe(32);
    const buf = encodeDepthStrataUniform(frameInput(0.1));
    expect(buf.byteLength).toBe(DEPTH_STRATA_UNIFORM_BYTES);
    const view = new DataView(buf);
    expect(view.getFloat32(0, true)).toBe(VIEWPORT.width);
    expect(view.getUint32(28, true)).toBe(DEPTH_STRATA_LAYER_COUNT);
    expect(view.getFloat32(32, true)).toBe(STRATA_LAYERS[0]!.depth);
    expect(view.getFloat32(36, true)).toBeCloseTo(STRATA_LAYERS[0]!.parallax, 6);
    // Coc block sits after the five layer vec4s.
    const cocBase = DEPTH_STRATA_LAYER_VEC4_OFFSET + DEPTH_STRATA_LAYER_COUNT * 16;
    expect(view.getFloat32(8, true)).toBe(420);
    expect(view.getFloat32(cocBase + 2 * 4, true)).toBe(0); // S2 sits at focus depth
  });

  it("reuses preallocated staging and disposes idempotently", () => {
    const first = controller.writeUniform(frameInput(0.1));
    const second = controller.writeUniform(frameInput(0.2));
    expect(first).toBe(second); // same preallocated buffer, zero hot-loop allocation
    controller.dispose();
    expect(() => controller.dispose()).not.toThrow();
  });
});

describe("VM-generated architecture presets", () => {
  async function buildField(preset: number): Promise<{ hash: number; nonEmpty: number }> {
    const vm = await instantiateTianyuan(VM_WASM);
    vm.patchWord(MMIO.STRATA_PRESET, preset);
    vm.stepCycles(65_536);
    const field = vm.views().ram.slice(0x3000, 0x6000);
    let nonEmpty = 0;
    let h = 2166136261 >>> 0;
    for (const w of field) {
      if (w !== 0) nonEmpty += 1;
      h = Math.imul(h ^ w, 16777619) >>> 0;
    }
    vm.handle.free();
    return { hash: h, nonEmpty };
  }

  it("builds four distinct non-empty fields by real VM instructions", async () => {
    const results = [] as { hash: number; nonEmpty: number }[];
    for (let preset = 0; preset < 4; preset += 1) {
      results.push(await buildField(preset));
    }
    expect(new Set(results.map((r) => r.hash)).size).toBe(4);
    for (const r of results) expect(r.nonEmpty).toBeGreaterThan(20);
    // Determinism across two boots of the same preset.
    const again = await buildField(2);
    expect(again.hash).toBe(results[2]!.hash);
    expect(STRATA_PARALLAX_RATIO).toBe(400);
  });
});

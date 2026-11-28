import { describe, expect, it } from "vitest";
import {
  ADDRESS_SPACE_WORDS,
  MMIO,
  SCALE_LOG10_MAX,
  SCALE_LOG10_MIN,
  SCALE_UNIFORM_BYTES,
  encodeQ4_12Signed,
  encodeQ8_8Signed,
  q8_8ToFloat,
} from "@tianyuan/shared-abi";
import {
  ScaleRenormalizer,
  computeScaleWeights,
  dominantScaleRegime,
} from "../src/ScaleRenormalizer.ts";

describe("ScaleRenormalizer (12-decade continuous renormalization [-6.0, +6.0])", () => {
  it("preserves exact C2 partition of unity with zero black-screen drops across [-6, +6]", () => {
    let prevMacro = -1;
    for (let i = 0; i <= 240; i++) {
      const s = SCALE_LOG10_MIN + (i / 240) * (SCALE_LOG10_MAX - SCALE_LOG10_MIN);
      const w = computeScaleWeights(s);
      const sum = w.macro + w.meso + w.micro + w.planck;
      const peak = Math.max(w.macro, w.meso, w.micro, w.planck);

      expect(w.macro).toBeGreaterThanOrEqual(0);
      expect(w.meso).toBeGreaterThanOrEqual(0);
      expect(w.micro).toBeGreaterThanOrEqual(0);
      expect(w.planck).toBeGreaterThanOrEqual(0);
      expect(sum).toBeCloseTo(1.0, 12);
      // Zero black-frame invariant: at least one regime always holds >= 0.5 weight.
      expect(peak).toBeGreaterThanOrEqual(0.5 - 1e-12);
      // Macro weight increases monotonically with log10Scale.
      expect(w.macro).toBeGreaterThanOrEqual(prevMacro - 1e-12);
      prevMacro = w.macro;
    }

    // Verify exact regime dominance in each target band
    expect(dominantScaleRegime(computeScaleWeights(4.0))).toBe("macro");
    expect(dominantScaleRegime(computeScaleWeights(0.0))).toBe("meso");
    expect(dominantScaleRegime(computeScaleWeights(-3.0))).toBe("micro");
    expect(dominantScaleRegime(computeScaleWeights(-5.0))).toBe("planck");

    // Verify exact 0.5 / 0.5 crossover at regime boundaries
    const atPlus2 = computeScaleWeights(2.0);
    expect(atPlus2.macro).toBeCloseTo(0.5, 12);
    expect(atPlus2.meso).toBeCloseTo(0.5, 12);
    const atMinus2 = computeScaleWeights(-2.0);
    expect(atMinus2.meso).toBeCloseTo(0.5, 12);
    expect(atMinus2.micro).toBeCloseTo(0.5, 12);
    const atMinus4 = computeScaleWeights(-4.0);
    expect(atMinus4.micro).toBeCloseTo(0.5, 12);
    expect(atMinus4.planck).toBeCloseTo(0.5, 12);
  });

  it("reads live MMIO 0x2001..0x2008, integrates SO(4) angles, and packs 64B GPU uniform", () => {
    const ram = new Uint16Array(ADDRESS_SPACE_WORDS);
    ram[MMIO.SO4_OMEGA_XY] = encodeQ4_12Signed(0.5);
    ram[MMIO.SO4_OMEGA_XZ] = encodeQ4_12Signed(-0.25);
    ram[MMIO.SO4_OMEGA_XW] = encodeQ4_12Signed(1.0);
    ram[MMIO.SO4_OMEGA_YZ] = encodeQ4_12Signed(0.75);
    ram[MMIO.SO4_OMEGA_YW] = encodeQ4_12Signed(-0.5);
    ram[MMIO.SO4_OMEGA_ZW] = encodeQ4_12Signed(0.125);
    ram[MMIO.SO4_W_SLICE] = encodeQ4_12Signed(0.375);
    ram[MMIO.SCALE_LOG10] = encodeQ8_8Signed(3.5);

    const renormalizer = new ScaleRenormalizer({ initialLog10Scale: 0.0, smoothingRate: 20.0 });
    renormalizer.syncScaleFromMmio(ram, true);
    expect(renormalizer.currentLog10Scale).toBeCloseTo(3.5, 4);
    expect(renormalizer.isMacroActive).toBe(true);
    expect(renormalizer.isMesoActive).toBe(false);

    const state = renormalizer.update(0.1, ram, true);
    expect(state.so4Omegas[2]).toBeCloseTo(1.0, 3);
    expect(state.so4Angles[2]).toBeCloseTo(0.1, 3);
    expect(state.so4WSlice).toBeCloseTo(0.375, 3);

    const packed = renormalizer.packScaleUniform(0.25);
    expect(packed.byteLength).toBe(SCALE_UNIFORM_BYTES);
    const view = new DataView(packed);
    expect(view.getFloat32(0, true)).toBeCloseTo(1.0, 5); // macro weight at +3.5
    expect(view.getFloat32(16, true)).toBeCloseTo(3.5, 4); // log10Scale
    expect(view.getFloat32(28, true)).toBeCloseTo(0.25, 5); // polarity
    expect(view.getFloat32(60, true)).toBeCloseTo(0.375, 3); // wSlice

    renormalizer.jumpToLog10Scale(-4.75);
    renormalizer.writeScaleToMmio(ram);
    expect(q8_8ToFloat(ram[MMIO.SCALE_LOG10] ?? 0)).toBeCloseTo(-4.75, 3);
  });

  it("maintains invertible monotonic logarithmic depth across all 12 orders of magnitude", () => {
    const r = new ScaleRenormalizer();
    let prev = -1;
    for (let p = -6; p <= 6; p += 0.25) {
      const z = Math.pow(10, p);
      const d = r.encodeLogDepth(z);
      expect(d).toBeGreaterThan(prev);
      const rev = r.encodeReverseLogDepth(z);
      expect(d + rev).toBeCloseTo(1.0, 12);
      const back = r.decodeLogDepth(d);
      expect(Math.abs(back - z) / z).toBeLessThan(1e-6);
      prev = d;
    }
  });
});

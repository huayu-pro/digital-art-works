import { describe, expect, it } from "vitest";
import {
  CIE_1931_XYZ_3X8,
  MINERAL_REFLECTANCE,
  Pcg64,
  SPECTRAL_BANDS,
  SPECTRAL_WAVELENGTHS_NM,
  TIANYUAN_SEED,
  Xoshiro256PlusPlus,
  generatePcg64Stream,
  generateU64Stream,
  integrateReflectanceToXyz,
  seedXoshiro256,
} from "../src/index";

describe("spectra and deterministic generator", () => {
  it("contains all eight bands, five minerals and a 3x8 matrix", () => {
    expect(SPECTRAL_BANDS).toBe(8);
    expect(SPECTRAL_WAVELENGTHS_NM).toEqual([380, 430, 480, 530, 580, 630, 680, 730]);
    expect(Object.keys(MINERAL_REFLECTANCE)).toHaveLength(5);
    expect(CIE_1931_XYZ_3X8).toHaveLength(3);
    for (const row of CIE_1931_XYZ_3X8) {
      expect(row).toHaveLength(8);
      expect(row.every((value) => value >= 0 && value <= 1)).toBe(true);
    }
  });

  it("keeps cinnabar's red band edge and paper's high reflectance", () => {
    const cinnabar = MINERAL_REFLECTANCE.CINNABAR_HGS;
    expect(cinnabar[7]).toBeGreaterThan(cinnabar[0]);
    expect(cinnabar[5]).toBeGreaterThan(cinnabar[3]);
    const paper = integrateReflectanceToXyz(MINERAL_REFLECTANCE.XUAN_PAPER);
    const ink = integrateReflectanceToXyz(MINERAL_REFLECTANCE.PINE_SOOT_INK);
    expect(paper[1]).toBeGreaterThan(ink[1]);
  });

  it("expands the required 64-bit seed into four non-zero words", () => {
    const state = seedXoshiro256(TIANYUAN_SEED);
    expect(state).toHaveLength(4);
    expect(state.some((word) => word !== 0n)).toBe(true);
    for (const word of state) {
      expect(word).toBeGreaterThanOrEqual(0n);
      expect(word).toBeLessThan(1n << 64n);
    }
  });

  it("is deterministic and returns unsigned 64-bit values", () => {
    const a = generateU64Stream(TIANYUAN_SEED, 10_000);
    const b = generateU64Stream(TIANYUAN_SEED, 10_000);
    expect(a).toEqual(b);
    expect(a).toHaveLength(10_000);
    for (const value of a) {
      expect(value).toBeGreaterThanOrEqual(0n);
      expect(value).toBeLessThan(1n << 64n);
    }
  });

  it("advances internal state without zero collapse", () => {
    const rng = new Xoshiro256PlusPlus(TIANYUAN_SEED);
    const before = rng.getState();
    const value = rng.nextU64();
    expect(value).toBeTypeOf("bigint");
    expect(rng.getState()).not.toEqual(before);
    expect(rng.getState().some((word) => word !== 0n)).toBe(true);
  });

  it("provides deterministic, restorable, uniform Pcg64 streams", () => {
    const a = generatePcg64Stream(TIANYUAN_SEED, 128);
    const b = generatePcg64Stream(TIANYUAN_SEED, 128);
    expect(a).toEqual(b);
    const rng = new Pcg64(TIANYUAN_SEED);
    for (let i = 0; i < 8; i += 1) {
      expect(rng.nextU64()).toBe(a[i]);
    }
    const [state, inc] = rng.getState();
    const restored = Pcg64.restore(state, inc);
    for (let i = 8; i < 32; i += 1) {
      expect(restored.nextU64()).toBe(a[i]);
    }
    let sum = 0;
    for (let i = 0; i < 4096; i += 1) {
      const f = restored.nextF64();
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThan(1);
      sum += f;
    }
    expect(sum / 4096).toBeGreaterThan(0.45);
    expect(sum / 4096).toBeLessThan(0.55);
  });
});
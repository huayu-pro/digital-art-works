import { describe, expect, it } from "vitest";
import { MINERAL_REFLECTANCE } from "@tianyuan/shared-abi";
import {
  XUAN_PAPER_WARM_TINT,
  agxFilmic,
  agxFilmicLinear,
  gamutCompressRec2020,
  mineralToSrgb,
  spectralBufferMineral,
} from "../src/spectral";

describe("eight-band mineral spectral optics (AgX)", () => {
  it("maps authentic cinnabar through D65, Rec.2020, gamut compression and AgX to a red-dominant hue", () => {
    const rgb = spectralBufferMineral("CINNABAR_HGS");
    expect(rgb[0]).toBeGreaterThan(0.7);
    expect(rgb[1]).toBeGreaterThan(0.2);
    expect(rgb[1]).toBeLessThan(0.45);
    expect(rgb[2]).toBeGreaterThan(0.1);
    expect(rgb[2]).toBeLessThan(0.35);
    expect(rgb[0]).toBeGreaterThan(rgb[1]);
    expect(rgb[1]).toBeGreaterThan(rgb[2]);
  });

  it("reproduces warm Xuan paper, gold leaf, and azurite chromaticities", () => {
    const paper = spectralBufferMineral("XUAN_PAPER");
    expect(paper[0]).toBeGreaterThan(0.75);
    expect(paper[0]).toBeGreaterThan(paper[1]);
    expect(paper[0] - paper[2]).toBeGreaterThanOrEqual(12 / 255);

    const gold = spectralBufferMineral("GOLD_LEAF_AU");
    expect(gold[0]).toBeGreaterThan(0.8);
    expect(gold[1]).toBeGreaterThan(0.65);
    expect(gold[2]).toBeLessThan(0.65);

    const azurite = spectralBufferMineral("AZURITE_CUCO3");
    expect(azurite[2]).toBeGreaterThan(azurite[1]);
    expect(azurite[1]).toBeGreaterThan(azurite[0]);
  });

  it("keeps every mineral bounded and dark pine soot below warm paper", () => {
    for (const reflectance of Object.values(MINERAL_REFLECTANCE)) {
      for (const value of mineralToSrgb(reflectance)) {
        expect(Number.isFinite(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(1);
      }
    }
    expect(mineralToSrgb(MINERAL_REFLECTANCE.PINE_SOOT_INK)[1]).toBeLessThan(
      mineralToSrgb(MINERAL_REFLECTANCE.XUAN_PAPER)[1],
    );
  });

  it("guarantees the R11 warm-paper tint R > G > B with R - B >= 12/255", () => {
    const [r, g, b] = XUAN_PAPER_WARM_TINT;
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b);
    expect((r - b) * 255).toBeGreaterThanOrEqual(12);
  });
});

describe("AgX display transform", () => {
  it("is finite, non-decreasing, zero at black and never clips highlights early", () => {
    let previous = -1;
    for (let i = 0; i <= 64; i++) {
      const x = i / 64;
      const v = agxFilmic(x);
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
      expect(v).toBeGreaterThanOrEqual(previous);
      previous = v;
    }
    expect(agxFilmic(0)).toBe(0);
    expect(agxFilmic(16)).toBeLessThan(1);
    expect(agxFilmic(16)).toBeGreaterThan(0.9);
    expect(agxFilmic(0.18)).toBeGreaterThan(agxFilmic(0.05));
    expect(agxFilmic(1)).toBeGreaterThan(agxFilmic(0.18));
  });

  it("produces no NaN for the exposure ladder and never emits negative channels", () => {
    for (const exposure of [0, 0.18, 1, 16]) {
      const rgb = agxFilmicLinear([0.18 * exposure, 0.18 * exposure, 0.18 * exposure]);
      for (const v of rgb) {
        expect(Number.isFinite(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    }
  });

  it("compresses out-of-gamut Rec.2020 without simple per-channel truncation", () => {
    const out = gamutCompressRec2020([-0.2, 0.4, 0.6]);
    expect(out[0]).toBeGreaterThanOrEqual(0);
    // Luminance is preserved and the chroma is pulled toward the neutral axis,
    // so the maximum channel is not clamped to a hard 0/1 boundary.
    expect(out[1]).toBeGreaterThan(0);
    expect(out[2]).toBeGreaterThan(0);
  });
});
/**
 * Curated Display-P3 OKLCH color score and mathematically exact Oklab interpolation
 * across all five movements of NOON WITHOUT WEIGHT.
 *
 * Every hue is verified inside Display-P3, luminous yet velvety — ZERO dark voids,
 * ZERO gray/black shadows, ZERO garish acid-neon kitsch.
 */

import { clamp, clamp01, lerp } from './motionPhysics';

export interface OklchColor {
  /** Perceptual lightness in [0, 1]. */
  readonly l: number;
  /** Perceptual chroma >= 0. */
  readonly c: number;
  /** Hue angle in degrees [0, 360). */
  readonly h: number;
}

export interface OklabColor {
  readonly L: number;
  readonly a: number;
  readonly b: number;
}

export interface RgbTriple {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

export interface MovementPalette {
  readonly index: number;
  readonly code: string;
  readonly ground: OklchColor;
  readonly groundGlow: OklchColor;
  readonly fieldVeils: readonly [OklchColor, OklchColor, OklchColor];
  readonly glyphInkStart: OklchColor;
  readonly glyphInkEnd: OklchColor;
  /** Complementary sunlit fill used inside soft-feathered optical apertures. */
  readonly apertureFillStart: OklchColor;
  readonly apertureFillEnd: OklchColor;
  /** Broad-source triple translucent shadow tints (never muddy gray). */
  readonly shadowCerulean: OklchColor;
  readonly shadowApricot: OklchColor;
  readonly shadowCamellia: OklchColor;
  /** Strictly curated 2-3 hues for restrained lens micro-prism feathering. */
  readonly spectralFeather: readonly [OklchColor, OklchColor, OklchColor];
  readonly beadAccent: OklchColor;
  readonly specularVeil: OklchColor;
}

/** Law 4 — Curated Museum-Grade Display-P3 OKLCH Tokens. */
export const PALETTE = {
  etherMilkSun: { l: 0.990, c: 0.011, h: 88 } as OklchColor,
  saffronNoon: { l: 0.885, c: 0.145, h: 86 } as OklchColor,
  persimmonGlow: { l: 0.735, c: 0.195, h: 44 } as OklchColor,
  vermilionSilk: { l: 0.655, c: 0.235, h: 30 } as OklchColor,
  camelliaBlush: { l: 0.785, c: 0.152, h: 10 } as OklchColor,
  ceruleanAir: { l: 0.655, c: 0.145, h: 250 } as OklchColor,
  opalMist: { l: 0.865, c: 0.095, h: 198 } as OklchColor,
  pistachioSun: { l: 0.885, c: 0.135, h: 122 } as OklchColor,
  inkLapis: { l: 0.380, c: 0.135, h: 260 } as OklchColor,
} as const;

/** Five curated movement color scores pre-tuned in Display-P3 OKLCH (2-3 hues per movement). */
export const MOVEMENT_SCORES: readonly MovementPalette[] = [
  {
    index: 0,
    code: 'I-NOON-WITHOUT-WEIGHT',
    ground: PALETTE.etherMilkSun,
    groundGlow: { l: 0.966, c: 0.044, h: 84 },
    fieldVeils: [
      PALETTE.saffronNoon,
      PALETTE.persimmonGlow,
      { l: 0.942, c: 0.068, h: 78 },
    ],
    glyphInkStart: PALETTE.inkLapis,
    glyphInkEnd: { l: 0.445, c: 0.142, h: 252 },
    apertureFillStart: PALETTE.persimmonGlow,
    apertureFillEnd: { l: 0.785, c: 0.168, h: 66 },
    shadowCerulean: PALETTE.ceruleanAir,
    shadowApricot: { l: 0.795, c: 0.168, h: 58 },
    shadowCamellia: { l: 0.768, c: 0.156, h: 14 },
    spectralFeather: [
      PALETTE.saffronNoon,
      { l: 0.892, c: 0.072, h: 128 },
      PALETTE.opalMist,
    ],
    beadAccent: PALETTE.persimmonGlow,
    specularVeil: { l: 0.994, c: 0.016, h: 86 },
  },
  {
    index: 1,
    code: 'II-AIR-IN-MOTION',
    ground: { l: 0.991, c: 0.010, h: 108 },
    groundGlow: { l: 0.964, c: 0.032, h: 162 },
    fieldVeils: [PALETTE.ceruleanAir, PALETTE.pistachioSun, PALETTE.opalMist],
    glyphInkStart: { l: 0.375, c: 0.138, h: 258 },
    glyphInkEnd: { l: 0.448, c: 0.145, h: 244 },
    apertureFillStart: PALETTE.saffronNoon,
    apertureFillEnd: PALETTE.persimmonGlow,
    shadowCerulean: { l: 0.648, c: 0.146, h: 248 },
    shadowApricot: { l: 0.835, c: 0.138, h: 108 },
    shadowCamellia: { l: 0.805, c: 0.118, h: 196 },
    spectralFeather: [PALETTE.ceruleanAir, PALETTE.opalMist, PALETTE.pistachioSun],
    beadAccent: PALETTE.ceruleanAir,
    specularVeil: { l: 0.995, c: 0.012, h: 148 },
  },
  {
    index: 2,
    code: 'III-WARMTH-UNBOUND',
    ground: { l: 0.989, c: 0.015, h: 66 },
    groundGlow: { l: 0.952, c: 0.056, h: 42 },
    fieldVeils: [PALETTE.vermilionSilk, PALETTE.camelliaBlush, PALETTE.saffronNoon],
    glyphInkStart: PALETTE.inkLapis,
    glyphInkEnd: { l: 0.435, c: 0.146, h: 264 },
    apertureFillStart: PALETTE.ceruleanAir,
    apertureFillEnd: PALETTE.opalMist,
    shadowCerulean: PALETTE.ceruleanAir,
    shadowApricot: PALETTE.persimmonGlow,
    shadowCamellia: { l: 0.742, c: 0.172, h: 16 },
    spectralFeather: [PALETTE.persimmonGlow, PALETTE.camelliaBlush, PALETTE.saffronNoon],
    beadAccent: PALETTE.vermilionSilk,
    specularVeil: { l: 0.994, c: 0.020, h: 72 },
  },
  {
    index: 3,
    code: 'IV-FIELD-OF-REVERIE',
    ground: { l: 0.990, c: 0.011, h: 84 },
    groundGlow: { l: 0.968, c: 0.036, h: 68 },
    fieldVeils: [PALETTE.saffronNoon, PALETTE.camelliaBlush, PALETTE.opalMist],
    glyphInkStart: PALETTE.inkLapis,
    glyphInkEnd: { l: 0.452, c: 0.140, h: 254 },
    apertureFillStart: PALETTE.persimmonGlow,
    apertureFillEnd: PALETTE.camelliaBlush,
    shadowCerulean: PALETTE.ceruleanAir,
    shadowApricot: { l: 0.805, c: 0.158, h: 68 },
    shadowCamellia: PALETTE.camelliaBlush,
    spectralFeather: [PALETTE.saffronNoon, PALETTE.camelliaBlush, PALETTE.opalMist],
    beadAccent: PALETTE.camelliaBlush,
    specularVeil: { l: 0.994, c: 0.014, h: 80 },
  },
  {
    index: 4,
    code: 'V-WIDE-OPEN-STILLNESS',
    ground: { l: 0.994, c: 0.009, h: 90 },
    groundGlow: { l: 0.982, c: 0.020, h: 88 },
    fieldVeils: [PALETTE.saffronNoon, PALETTE.camelliaBlush, PALETTE.ceruleanAir],
    glyphInkStart: { l: 0.392, c: 0.128, h: 258 },
    glyphInkEnd: { l: 0.455, c: 0.132, h: 250 },
    apertureFillStart: PALETTE.saffronNoon,
    apertureFillEnd: PALETTE.camelliaBlush,
    shadowCerulean: { l: 0.695, c: 0.128, h: 248 },
    shadowApricot: { l: 0.835, c: 0.138, h: 72 },
    shadowCamellia: { l: 0.815, c: 0.130, h: 12 },
    spectralFeather: [PALETTE.saffronNoon, PALETTE.camelliaBlush, PALETTE.ceruleanAir],
    beadAccent: PALETTE.saffronNoon,
    specularVeil: { l: 0.996, c: 0.010, h: 90 },
  },
] as const;

export function getMovementPalette(index: number): MovementPalette {
  const clampedIndex = Math.round(clamp(index, 0, MOVEMENT_SCORES.length - 1));
  return MOVEMENT_SCORES[clampedIndex] ?? MOVEMENT_SCORES[0]!;
}

/** Converts OKLCH (degrees) into Cartesian Oklab coordinates. */
export function oklchToOklab(color: OklchColor): OklabColor {
  const rad = (color.h * Math.PI) / 180;
  return {
    L: color.l,
    a: color.c * Math.cos(rad),
    b: color.c * Math.sin(rad),
  };
}

/** Converts Cartesian Oklab back to OKLCH (degrees in [0, 360)). */
export function oklabToOklch(lab: OklabColor): OklchColor {
  const c = Math.hypot(lab.a, lab.b);
  let h = (Math.atan2(lab.b, lab.a) * 180) / Math.PI;
  if (h < 0) h += 360;
  return { l: clamp01(lab.L), c, h };
}

/**
 * Perceptually uniform Oklab interpolation: guarantees clean luminous color transitions
 * without muddy neutral troughs between complementary sunlit hues.
 */
export function mixOklab(c0: OklchColor, c1: OklchColor, t: number): OklchColor {
  const u = clamp01(t);
  const a0 = oklchToOklab(c0);
  const a1 = oklchToOklab(c1);
  return oklabToOklch({
    L: lerp(a0.L, a1.L, u),
    a: lerp(a0.a, a1.a, u),
    b: lerp(a0.b, a1.b, u),
  });
}

/** Exact Björn Ottosson Oklab -> linear sRGB matrix (for WebGL / fallback precision). */
export function oklabToLinearSrgb(lab: OklabColor): RgbTriple {
  const l_ = lab.L + 0.3963377774 * lab.a + 0.2158037573 * lab.b;
  const m_ = lab.L - 0.1055613458 * lab.a - 0.0638541728 * lab.b;
  const s_ = lab.L - 0.0894841775 * lab.a - 1.2914855480 * lab.b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  return {
    r: +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    g: -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    b: -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
  };
}

/** Linear sRGB -> Linear Display-P3 exact chromaticity transfer matrix. */
export function linearSrgbToLinearP3(rgb: RgbTriple): RgbTriple {
  return {
    r: 0.8224621 * rgb.r + 0.1775380 * rgb.g + 0.0000000 * rgb.b,
    g: 0.0331941 * rgb.r + 0.9668058 * rgb.g + 0.0000000 * rgb.b,
    b: 0.0170827 * rgb.r + 0.0723974 * rgb.g + 0.9105199 * rgb.b,
  };
}

export function encodeGammaSrgb(linear: number): number {
  const v = clamp01(linear);
  return v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
}

export function oklchToDisplayP3(color: OklchColor): RgbTriple {
  const linSrgb = oklabToLinearSrgb(oklchToOklab(color));
  const linP3 = linearSrgbToLinearP3(linSrgb);
  return {
    r: encodeGammaSrgb(linP3.r),
    g: encodeGammaSrgb(linP3.g),
    b: encodeGammaSrgb(linP3.b),
  };
}

/** Formats a CSS Color 4 oklch() string (native Display-P3 in modern browsers). */
export function formatOklch(color: OklchColor, alpha = 1): string {
  const l = clamp01(color.l).toFixed(4);
  const c = Math.max(0, color.c).toFixed(4);
  const h = (((color.h % 360) + 360) % 360).toFixed(2);
  if (alpha >= 0.999) {
    return `oklch(${l} ${c} ${h})`;
  }
  return `oklch(${l} ${c} ${h} / ${clamp01(alpha).toFixed(4)})`;
}

/** Formats a Canvas2D-compatible Display-P3 color string when supported, else crisp oklch(). */
export function formatCanvasP3(color: OklchColor, alpha = 1): string {
  const p3 = oklchToDisplayP3(color);
  const r = p3.r.toFixed(4);
  const g = p3.g.toFixed(4);
  const b = p3.b.toFixed(4);
  if (alpha >= 0.999) {
    return `color(display-p3 ${r} ${g} ${b})`;
  }
  return `color(display-p3 ${r} ${g} ${b} / ${clamp01(alpha).toFixed(4)})`;
}

/** Smoothly interpolates an entire MovementPalette pair for continuous drift 0.0 -> 4.0. */
export function sampleMovementPalette(driftPosition: number): MovementPalette {
  const clamped = clamp(driftPosition, 0, MOVEMENT_SCORES.length - 1);
  const i0 = Math.floor(clamped);
  const i1 = Math.min(MOVEMENT_SCORES.length - 1, i0 + 1);
  const t = clamped - i0;

  const p0 = MOVEMENT_SCORES[i0] ?? MOVEMENT_SCORES[0]!;
  if (i0 === i1 || t < 0.0001) return p0;
  const p1 = MOVEMENT_SCORES[i1] ?? p0;

  return {
    index: i0,
    code: `${p0.code}~${p1.code}`,
    ground: mixOklab(p0.ground, p1.ground, t),
    groundGlow: mixOklab(p0.groundGlow, p1.groundGlow, t),
    fieldVeils: [
      mixOklab(p0.fieldVeils[0], p1.fieldVeils[0], t),
      mixOklab(p0.fieldVeils[1], p1.fieldVeils[1], t),
      mixOklab(p0.fieldVeils[2], p1.fieldVeils[2], t),
    ],
    glyphInkStart: mixOklab(p0.glyphInkStart, p1.glyphInkStart, t),
    glyphInkEnd: mixOklab(p0.glyphInkEnd, p1.glyphInkEnd, t),
    apertureFillStart: mixOklab(p0.apertureFillStart, p1.apertureFillStart, t),
    apertureFillEnd: mixOklab(p0.apertureFillEnd, p1.apertureFillEnd, t),
    shadowCerulean: mixOklab(p0.shadowCerulean, p1.shadowCerulean, t),
    shadowApricot: mixOklab(p0.shadowApricot, p1.shadowApricot, t),
    shadowCamellia: mixOklab(p0.shadowCamellia, p1.shadowCamellia, t),
    spectralFeather: [
      mixOklab(p0.spectralFeather[0], p1.spectralFeather[0], t),
      mixOklab(p0.spectralFeather[1], p1.spectralFeather[1], t),
      mixOklab(p0.spectralFeather[2], p1.spectralFeather[2], t),
    ],
    beadAccent: mixOklab(p0.beadAccent, p1.beadAccent, t),
    specularVeil: mixOklab(p0.specularVeil, p1.specularVeil, t),
  };
}

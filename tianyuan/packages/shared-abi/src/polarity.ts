/**
 * Round 15 — polarity (阴阳) colour mathematics shared by CPU, WGSL and GLSL.
 *
 * Two facts drive this module:
 *
 *  1. The polarity inversion flips which of the paper/ink pair is the light
 *     pole. A *continuous* inversion therefore has to pass through a state
 *     where the two poles meet. If both the HUD substrate and the HUD ink
 *     inverted their luminance at the same time, their WCAG contrast would
 *     collapse to 1:1 somewhere on the path — mathematically unavoidable
 *     (intermediate value theorem). The HUD therefore keeps its contrast
 *     *role* (dark ink on a light sheet) across the whole transition and
 *     expresses the polarity through the substrate tint, the substrate
 *     opacity and the accent hues. The world, which carries the artistic
 *     weight, inverts fully and continuously.
 *
 *  2. The world palette interpolates in OKLab, so paper↔lacquer and
 *     ink↔拓白 never pass through a desaturated grey mush: chroma is
 *     preserved along the path.
 *
 * Everything here is pure, allocation-free on the hot path and mirrored
 * byte-for-byte by `packages/gpu-optics/src/shaders/polarity_wave.wgsl`.
 */

/** Duration of one polarity inversion, in milliseconds. */
export const POLARITY_TRANSITION_MS = 750;

/** The inversion front travels at this fraction of the viewport per second. */
export const POLARITY_WAVE_SPEED = 1.35;

/** Width of the capillary bleed at the wave front, in normalised units. */
export const POLARITY_WAVE_FEATHER = 0.085;

export const POLARITY_YANG = 0;
export const POLARITY_YIN = 1;

export interface Rgb {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

export interface Oklab {
  readonly L: number;
  readonly a: number;
  readonly b: number;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Hermite smoothstep `t²(3-2t)` on the clamped unit interval. */
export function hermiteSmoothstep(t: number): number {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
}

/** sRGB electro-optical transfer function, component-wise. */
export function srgbToLinear(c: number): number {
  const x = clamp01(c);
  return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
}

/** Inverse sRGB transfer function, component-wise. */
export function linearToSrgb(c: number): number {
  const x = c <= 0 ? 0 : c > 1 ? 1 : c;
  return x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
}

export function srgbToLinearRgb(rgb: Rgb): Rgb {
  return { r: srgbToLinear(rgb.r), g: srgbToLinear(rgb.g), b: srgbToLinear(rgb.b) };
}

export function linearToSrgbRgb(rgb: Rgb): Rgb {
  return { r: linearToSrgb(rgb.r), g: linearToSrgb(rgb.g), b: linearToSrgb(rgb.b) };
}

/** Linear sRGB → OKLab (Björn Ottosson's transform). */
export function linearToOklab(rgb: Rgb): Oklab {
  const l = 0.4122214708 * rgb.r + 0.5363325363 * rgb.g + 0.0514459929 * rgb.b;
  const m = 0.2119034982 * rgb.r + 0.6806995451 * rgb.g + 0.1073969566 * rgb.b;
  const s = 0.0883024619 * rgb.r + 0.2817188376 * rgb.g + 0.6299787005 * rgb.b;
  const l_ = Math.cbrt(l);
  const m_ = Math.cbrt(m);
  const s_ = Math.cbrt(s);
  return {
    L: 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_,
    a: 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_,
    b: 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_,
  };
}

/** OKLab → linear sRGB. */
export function oklabToLinear(lab: Oklab): Rgb {
  const l_ = lab.L + 0.3963377774 * lab.a + 0.2158037573 * lab.b;
  const m_ = lab.L - 0.1055613458 * lab.a - 0.0638541728 * lab.b;
  const s_ = lab.L - 0.0894841775 * lab.a - 1.291485548 * lab.b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  return {
    r: 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    g: -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    b: -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  };
}

/** OKLab interpolation; `t` is clamped to [0,1]. */
export function mixOklab(a: Oklab, b: Oklab, t: number): Oklab {
  const x = clamp01(t);
  return {
    L: a.L + (b.L - a.L) * x,
    a: a.a + (b.a - a.a) * x,
    b: a.b + (b.b - a.b) * x,
  };
}

export function oklabToSrgb(lab: Oklab): Rgb {
  return linearToSrgbRgb(oklabToLinear(lab));
}

export function srgbToOklab(rgb: Rgb): Oklab {
  return linearToOklab(srgbToLinearRgb(rgb));
}

/** WCAG 2.1 relative luminance of a *linear* sRGB triplet. */
export function relativeLuminanceLinear(rgb: Rgb): number {
  return 0.2126 * rgb.r + 0.7152 * rgb.g + 0.0722 * rgb.b;
}

/** WCAG 2.1 relative luminance of an *sRGB-encoded* triplet. */
export function relativeLuminance(rgb: Rgb): number {
  return relativeLuminanceLinear(srgbToLinearRgb(rgb));
}

/** WCAG contrast ratio from two relative luminances. */
export function contrastRatioFromLuminance(l1: number, l2: number): number {
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

/** WCAG contrast ratio between two sRGB-encoded triplets. */
export function contrastRatio(a: Rgb, b: Rgb): number {
  return contrastRatioFromLuminance(relativeLuminance(a), relativeLuminance(b));
}

// ---------------------------------------------------------------------------
// The two material poles
// ---------------------------------------------------------------------------

/**
 * Yang (阳刻): warm unbleached mulberry paper carrying pine-soot ink.
 * Yin (阴拓): deep black lacquer carrying the bone-white of a stone rubbing.
 *
 * The values are the *authored* poles; the runtime always interpolates them
 * in OKLab so chroma survives the transition.
 */
export const YANG_MATERIALS = Object.freeze({
  /** The ground the ink sits on. */
  paper: Object.freeze({ r: 0.902, g: 0.874, b: 0.804 } as Rgb),
  /** The ink itself. */
  ink: Object.freeze({ r: 0.09, g: 0.075, b: 0.051 } as Rgb),
  /** Burnished gold leaf, used for rules and seals. */
  gold: Object.freeze({ r: 0.541, g: 0.392, b: 0.125 } as Rgb),
  /** Cinnabar, used for the seal and the split divider. */
  cinnabar: Object.freeze({ r: 0.69, g: 0.227, b: 0.133 } as Rgb),
  /** The void behind the paper (sky / deep field). */
  void: Object.freeze({ r: 0.78, g: 0.80, b: 0.84 } as Rgb),
});

export const YIN_MATERIALS = Object.freeze({
  paper: Object.freeze({ r: 0.043, g: 0.039, b: 0.035 } as Rgb),
  ink: Object.freeze({ r: 0.855, g: 0.824, b: 0.745 } as Rgb),
  gold: Object.freeze({ r: 0.839, g: 0.690, b: 0.361 } as Rgb),
  cinnabar: Object.freeze({ r: 0.812, g: 0.318, b: 0.196 } as Rgb),
  void: Object.freeze({ r: 0.02, g: 0.024, b: 0.045 } as Rgb),
});

export interface PolarityMaterials {
  readonly paper: Rgb;
  readonly ink: Rgb;
  readonly gold: Rgb;
  readonly cinnabar: Rgb;
  readonly void: Rgb;
}

const YANG_LAB = {
  paper: srgbToOklab(YANG_MATERIALS.paper),
  ink: srgbToOklab(YANG_MATERIALS.ink),
  gold: srgbToOklab(YANG_MATERIALS.gold),
  cinnabar: srgbToOklab(YANG_MATERIALS.cinnabar),
  void: srgbToOklab(YANG_MATERIALS.void),
};

const YIN_LAB = {
  paper: srgbToOklab(YIN_MATERIALS.paper),
  ink: srgbToOklab(YIN_MATERIALS.ink),
  gold: srgbToOklab(YIN_MATERIALS.gold),
  cinnabar: srgbToOklab(YIN_MATERIALS.cinnabar),
  void: srgbToOklab(YIN_MATERIALS.void),
};

/** Fully interpolated world materials at polarity `p` in [0,1]. */
export function polarityMaterials(p: number): PolarityMaterials {
  const x = clamp01(p);
  return {
    paper: oklabToSrgb(mixOklab(YANG_LAB.paper, YIN_LAB.paper, x)),
    ink: oklabToSrgb(mixOklab(YANG_LAB.ink, YIN_LAB.ink, x)),
    gold: oklabToSrgb(mixOklab(YANG_LAB.gold, YIN_LAB.gold, x)),
    cinnabar: oklabToSrgb(mixOklab(YANG_LAB.cinnabar, YIN_LAB.cinnabar, x)),
    void: oklabToSrgb(mixOklab(YANG_LAB.void, YIN_LAB.void, x)),
  };
}

// ---------------------------------------------------------------------------
// HUD readability: the contrast role never flips
// ---------------------------------------------------------------------------

/** Minimum WCAG ratio the HUD body text must keep at every polarity. */
export const HUD_BODY_CONTRAST_TARGET = 11.5;
/** Minimum WCAG ratio for HUD small print, ticks and log lines. */
export const HUD_SMALL_CONTRAST_TARGET = 8.5;

export interface HudPalette {
  /** The 蝉翼宣 substrate the ink is printed on. */
  readonly sheet: Rgb;
  /** The ink. Always the dark pole, at every polarity. */
  readonly ink: Rgb;
  /** Decorative rule / seal colour; ≥4.5:1 against the sheet. */
  readonly accent: Rgb;
  /** Alpha the substrate should be composited with. */
  readonly sheetAlpha: number;
  /** Alpha of the ink. */
  readonly inkAlpha: number;
}

const HUD_SHEET_YANG = srgbToOklab({ r: 0.937, g: 0.910, b: 0.839 });
const HUD_SHEET_YIN = srgbToOklab({ r: 0.851, g: 0.827, b: 0.753 });
const HUD_INK_YANG = srgbToOklab({ r: 0.090, g: 0.075, b: 0.051 });
const HUD_INK_YIN = srgbToOklab({ r: 0.070, g: 0.059, b: 0.039 });
const HUD_ACCENT_YANG = srgbToOklab({ r: 0.541, g: 0.392, b: 0.125 });
const HUD_ACCENT_YIN = srgbToOklab({ r: 0.463, g: 0.322, b: 0.086 });

/**
 * The HUD palette at polarity `p`.
 *
 * The sheet cools and gains opacity toward the 拓片 (rubbing) end; the ink
 * stays the dark pole so the contrast never dips; the accent darkens
 * slightly to keep its own ratio against the sheet.
 */
export function hudPalette(p: number): HudPalette {
  const x = clamp01(p);
  const sheet = oklabToSrgb(mixOklab(HUD_SHEET_YANG, HUD_SHEET_YIN, x));
  const ink = oklabToSrgb(mixOklab(HUD_INK_YANG, HUD_INK_YIN, x));
  const accent = oklabToSrgb(mixOklab(HUD_ACCENT_YANG, HUD_ACCENT_YIN, x));
  return {
    sheet,
    ink,
    accent,
    sheetAlpha: 0.55 + 0.31 * x,
    inkAlpha: 1,
  };
}

/** Contrast of the HUD ink against the HUD sheet at polarity `p`. */
export function hudContrast(p: number): number {
  const hud = hudPalette(p);
  return contrastRatio(hud.ink, hud.sheet);
}

/**
 * The luminance-gap corrector referenced by the Round 15 plan.
 *
 * Given a substrate and a desired ink pole, push the ink away from the
 * substrate until the requested ratio is met. The ink keeps its side of the
 * substrate, so the result is continuous as long as the caller keeps the
 * polarity role stable — which the HUD palette above does by construction.
 */
export function enforceContrast(
  substrate: Rgb,
  ink: Rgb,
  target: number,
  towardDark: boolean,
): Rgb {
  const substrateL = relativeLuminance(substrate);
  let inkL = relativeLuminance(ink);
  if (contrastRatioFromLuminance(substrateL, inkL) >= target) return ink;
  const direction = towardDark ? -1 : 1;
  for (let i = 0; i < 24; i += 1) {
    inkL = clamp(inkL + direction * 0.01, 0, 1);
    if (contrastRatioFromLuminance(substrateL, inkL) >= target) break;
  }
  // Rebuild the ink by scaling its linear channels toward the target luminance.
  const linear = srgbToLinearRgb(ink);
  const current = relativeLuminanceLinear(linear);
  if (current <= 1e-6) return { r: 0, g: 0, b: 0 };
  const scale = Math.max(0, inkL) / current;
  return linearToSrgbRgb({
    r: linear.r * scale,
    g: linear.g * scale,
    b: linear.b * scale,
  });
}

// ---------------------------------------------------------------------------
// The inversion front
// ---------------------------------------------------------------------------

/**
 * The wave front that sweeps the world during an inversion.
 *
 * `distance` is the normalised distance from the wave origin (0 at the
 * origin, 1 at the far corner). `progress` is [0,1] over the 750 ms
 * transition. Returns the *local* polarity at that point: 0 behind the
 * front, 1 ahead of it, with a capillary bleed at the boundary.
 */
export function polarityWaveFront(distance: number, progress: number): number {
  const front = clamp01(progress) * (1 + POLARITY_WAVE_FEATHER * 2);
  const edge = front - POLARITY_WAVE_FEATHER;
  return hermiteSmoothstep((distance - edge) / POLARITY_WAVE_FEATHER);
}

/** The signed wave-front distance for a pixel, in normalised viewport units. */
export function polarityWaveDistance(
  px: number,
  py: number,
  originX: number,
  originY: number,
  aspect: number,
): number {
  const dx = (px - originX) * aspect;
  const dy = py - originY;
  const maxRadius = Math.sqrt(aspect * aspect + 1) * 0.5;
  return Math.sqrt(dx * dx + dy * dy) / Math.max(1e-6, maxRadius);
}

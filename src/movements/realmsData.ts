/**
 * Five Continuous Physical Light Realms (`drift in [0.0, 4.0]`) — Curated Poster Layouts,
 * Display-P3 OKLCH Palettes, and 7 Continuously Interpolated Physical Universe Constants
 * for NOON WITHOUT WEIGHT (《白炽正午》).
 *
 * Strictly enforces:
 *   - 100% 《流曦体 / LUMAIA 3.0》 typography (zero native visible text)
 *   - Expansive luminous breathing space (>= 60%-74% open air across desktop & mobile)
 *   - Independent gallery poster anchors for Desktop (1440x900) & Mobile (390x844)
 *   - Zero literal religious terminology, zero kitsch, zero sharpness
 */

import type { OklchColor } from '../core/colorScore';
import { clamp, lerp, smootherstep, smoothstep } from '../core/motionPhysics';

export type TextAlignMode = 'left' | 'center' | 'right';
export type FilamentTone = 'cerulean' | 'pistachio' | 'opal';
export type WordEmitterTone =
  | 'saffron'
  | 'cerulean'
  | 'persimmon'
  | 'opal'
  | 'camellia'
  | 'vermilion'
  | 'pistachio';

/** Seven physical universe constants continuously interpolated over drift in [0.0, 4.0]. */
export interface RealmPhysicsConstants {
  /** Eulerian velocity & dye dissipation rate. */
  readonly fluidDamping: number;
  /** Vorticity confinement curl energy strength. */
  readonly curlStrength: number;
  /** 2D optical wave Courant propagation speed (strictly <= 0.415). */
  readonly waveSpeed: number;
  /** Radiance Cascades global illumination radiance multiplier. */
  readonly giRadianceBoost: number;
  /** 6-wavelength CIE Cauchy lens dispersion multiplier around 0.038. */
  readonly lensDispersion: number;
  /** Non-Euclidean crescent-arch topological portal presence [0, 1]. */
  readonly portalOpacity: number;
  /** Oblique rotation angle offset (radians) for the Eliasson 3-sun zenith rig. */
  readonly sunRigAngleOffset: number;
}

export interface HeroGlyphAnchor {
  readonly id: string;
  readonly text: string;
  /** Horizontal anchor in viewport width fraction [0..1]. */
  readonly xVw: number;
  /** Optical vertical center in viewport height fraction [0..1]. */
  readonly centerYVh: number;
  readonly align: TextAlignMode;
  /** Target em size expressed as viewport height fraction. */
  readonly sizeVh: number;
  readonly minPx: number;
  readonly maxPx: number;
  readonly letterSpacingEm: number;
  /** Base resting opacity multiplier (e.g. 0.34 for Realm 3 background vault `穹`). */
  readonly baseOpacity?: number;
  readonly showBeads?: boolean;
}

export interface TextBlockAnchor {
  readonly id: string;
  readonly lines: readonly string[];
  readonly xVw: number;
  /** Baseline Y of the first line in viewport height fraction [0..1]. */
  readonly yVh: number;
  readonly align: TextAlignMode;
  readonly sizeMinDimFactor: number;
  readonly minPx: number;
  readonly maxPx: number;
  readonly letterSpacingEm: number;
  readonly lineHeightEm: number;
}

export interface FilamentAnchor {
  readonly id: string;
  readonly startX: number;
  readonly startY: number;
  readonly endX: number;
  readonly endY: number;
  readonly tone: FilamentTone;
  readonly phase: number;
}

export interface FloatingWordAnchor {
  readonly id: string;
  readonly word: string;
  readonly desktopX: number;
  readonly desktopY: number;
  readonly mobileX: number;
  readonly mobileY: number;
  readonly tone: WordEmitterTone;
  readonly oklch: OklchColor;
  readonly driftPhase: number;
}

export interface RealmViewportLayout {
  readonly heroGlyphs: readonly HeroGlyphAnchor[];
  readonly title: TextBlockAnchor | null;
  readonly explicitVerse: TextBlockAnchor;
  readonly latentVerse: TextBlockAnchor | null;
}

export interface RealmSpec {
  readonly index: number;
  readonly roman: 'I' | 'II' | 'III' | 'IV' | 'V';
  readonly srTitleZh: string;
  readonly srTitleEn: string;
  readonly targetOpenSpacePct: number;
  readonly physics: RealmPhysicsConstants;
  /** Curated 2-3 Oklab delta swatches for fluid sweeps & Frankenthaler Light Well in this realm. */
  readonly splatDeltas: readonly [
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
  ];
  /** Curated 3 Oklab ambient GI ether pools for Radiance Cascades in this realm. */
  readonly giPoolLabs: readonly [
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
  ];
  readonly desktop: RealmViewportLayout;
  readonly mobile: RealmViewportLayout;
}

export const REALM_COUNT = 5;

/**
 * Silky raised visibility envelope for realm `index` at continuous `drift` in [0.0, 4.0].
 * Peaks cleanly at 1.0 on integer alignment and dissolves gently before neighboring realms meet.
 */
export function computeRealmWeight(drift: number, index: number): number {
  const dist = Math.abs(clamp(drift, 0, REALM_COUNT - 1) - index);
  return 1 - smootherstep(0.14, 0.62, dist);
}

/**
 * Realm 1 (`drift = 1.0`) — Three slender translucent self-emitting silk wind filaments
 * spanning golden oblique angles across open sunlit air between `游` and `浮`.
 */
export const REALM1_FILAMENTS_DESKTOP: readonly FilamentAnchor[] = [
  { id: 'fil-0', startX: 0.09, startY: 0.39, endX: 0.89, endY: 0.23, tone: 'cerulean', phase: 0.3 },
  { id: 'fil-1', startX: 0.11, startY: 0.52, endX: 0.91, endY: 0.36, tone: 'pistachio', phase: 1.9 },
  { id: 'fil-2', startX: 0.14, startY: 0.64, endX: 0.87, endY: 0.48, tone: 'opal', phase: 3.4 },
] as const;

export const REALM1_FILAMENTS_MOBILE: readonly FilamentAnchor[] = [
  { id: 'fil-m0', startX: 0.06, startY: 0.36, endX: 0.94, endY: 0.27, tone: 'cerulean', phase: 0.3 },
  { id: 'fil-m1', startX: 0.06, startY: 0.49, endX: 0.94, endY: 0.40, tone: 'pistachio', phase: 1.9 },
  { id: 'fil-m2', startX: 0.06, startY: 0.61, endX: 0.94, endY: 0.52, tone: 'opal', phase: 3.4 },
] as const;

/**
 * Realm 3 (`drift = 3.0`) — Seven floating LUMAIA 3.0 word-light bodies arranged along a
 * generous golden spiral so every resting pair sits comfortably beyond the GI overlap threshold.
 */
export const REALM3_WORDS: readonly FloatingWordAnchor[] = [
  {
    id: 'w-light',
    word: 'LIGHT',
    desktopX: 0.22,
    desktopY: 0.31,
    mobileX: 0.24,
    mobileY: 0.26,
    tone: 'saffron',
    oklch: { l: 0.54, c: 0.168, h: 68 },
    driftPhase: 0.2,
  },
  {
    id: 'w-open',
    word: 'OPEN',
    desktopX: 0.76,
    desktopY: 0.28,
    mobileX: 0.75,
    mobileY: 0.27,
    tone: 'cerulean',
    oklch: { l: 0.49, c: 0.165, h: 250 },
    driftPhase: 1.1,
  },
  {
    id: 'w-warmth',
    word: 'WARMTH',
    desktopX: 0.35,
    desktopY: 0.50,
    mobileX: 0.26,
    mobileY: 0.43,
    tone: 'persimmon',
    oklch: { l: 0.53, c: 0.198, h: 40 },
    driftPhase: 2.2,
  },
  {
    id: 'w-clarity',
    word: 'CLARITY',
    desktopX: 0.65,
    desktopY: 0.48,
    mobileX: 0.74,
    mobileY: 0.45,
    tone: 'opal',
    oklch: { l: 0.50, c: 0.138, h: 206 },
    driftPhase: 3.1,
  },
  {
    id: 'w-drift',
    word: 'DRIFT',
    desktopX: 0.19,
    desktopY: 0.68,
    mobileX: 0.22,
    mobileY: 0.61,
    tone: 'pistachio',
    oklch: { l: 0.52, c: 0.155, h: 138 },
    driftPhase: 4.0,
  },
  {
    id: 'w-wild',
    word: 'WILD',
    desktopX: 0.52,
    desktopY: 0.67,
    mobileX: 0.76,
    mobileY: 0.62,
    tone: 'vermilion',
    oklch: { l: 0.52, c: 0.220, h: 28 },
    driftPhase: 5.0,
  },
  {
    id: 'w-stillness',
    word: 'STILLNESS',
    desktopX: 0.81,
    desktopY: 0.69,
    mobileX: 0.50,
    mobileY: 0.73,
    tone: 'camellia',
    oklch: { l: 0.52, c: 0.172, h: 10 },
    driftPhase: 5.9,
  },
] as const;

export const REALMS: readonly RealmSpec[] = [
  // =========================================================================
  // Realm 0 (drift = 0.0) · 《白炽初境 / NOON WITHOUT WEIGHT》
  // =========================================================================
  {
    index: 0,
    roman: 'I',
    srTitleZh: '白炽初境',
    srTitleEn: 'NOON WITHOUT WEIGHT',
    targetOpenSpacePct: 62,
    physics: {
      fluidDamping: 0.84,
      curlStrength: 4.6,
      waveSpeed: 0.36,
      giRadianceBoost: 1.0,
      lensDispersion: 1.0,
      portalOpacity: 1.0,
      sunRigAngleOffset: 0.0,
    },
    splatDeltas: [
      [-0.025, 0.024, 0.145], // Saffron noon
      [-0.045, 0.105, 0.132], // Persimmon glow
      [-0.055, -0.045, -0.115], // Cerulean-opal counterpoint
    ],
    giPoolLabs: [
      [0.955, 0.028, 0.112],
      [0.935, 0.075, 0.088],
      [0.948, -0.036, -0.055],
    ],
    desktop: {
      heroGlyphs: [
        {
          id: 'r0-cjk',
          text: '炽 明',
          xVw: 0.12,
          centerYVh: 0.31,
          align: 'left',
          sizeVh: 0.26,
          minPx: 126,
          maxPx: 244,
          letterSpacingEm: 0.075,
        },
      ],
      title: {
        id: 'r0-title',
        lines: ['NOON WITHOUT WEIGHT'],
        xVw: 0.12,
        yVh: 0.62,
        align: 'left',
        sizeMinDimFactor: 0.038,
        minPx: 24,
        maxPx: 36,
        letterSpacingEm: 0.135,
        lineHeightEm: 1.35,
      },
      explicitVerse: {
        id: 'r0-explicit',
        lines: ['WHERE LIGHT FORGETS THE WEIGHT OF THINGS.'],
        xVw: 0.12,
        yVh: 0.69,
        align: 'left',
        sizeMinDimFactor: 0.0176,
        minPx: 13.5,
        maxPx: 17,
        letterSpacingEm: 0.102,
        lineHeightEm: 1.65,
      },
      latentVerse: {
        id: 'r0-latent',
        lines: ['STEP INTO THE HOUR THAT KEEPS NO SHADOW.'],
        xVw: 0.54,
        yVh: 0.82,
        align: 'left',
        sizeMinDimFactor: 0.0168,
        minPx: 13,
        maxPx: 16.5,
        letterSpacingEm: 0.095,
        lineHeightEm: 1.65,
      },
    },
    mobile: {
      heroGlyphs: [
        {
          id: 'r0-cjk',
          text: '炽 明',
          xVw: 0.10,
          centerYVh: 0.22,
          align: 'left',
          sizeVh: 0.16,
          minPx: 88,
          maxPx: 128,
          letterSpacingEm: 0.06,
        },
      ],
      title: {
        id: 'r0-title',
        lines: ['NOON WITHOUT WEIGHT'],
        xVw: 0.10,
        yVh: 0.50,
        align: 'left',
        sizeMinDimFactor: 0.047,
        minPx: 16,
        maxPx: 22,
        letterSpacingEm: 0.095,
        lineHeightEm: 1.35,
      },
      explicitVerse: {
        id: 'r0-explicit',
        lines: ['WHERE LIGHT FORGETS', 'THE WEIGHT OF THINGS.'],
        xVw: 0.10,
        yVh: 0.57,
        align: 'left',
        sizeMinDimFactor: 0.0295,
        minPx: 11,
        maxPx: 13.5,
        letterSpacingEm: 0.082,
        lineHeightEm: 1.72,
      },
      latentVerse: {
        id: 'r0-latent',
        lines: ['STEP INTO THE HOUR', 'THAT KEEPS NO SHADOW.'],
        xVw: 0.10,
        yVh: 0.76,
        align: 'left',
        sizeMinDimFactor: 0.0285,
        minPx: 10.8,
        maxPx: 13,
        letterSpacingEm: 0.082,
        lineHeightEm: 1.72,
      },
    },
  },

  // =========================================================================
  // Realm 1 (drift = 1.0) · 《风弦莫尔 / CURRENTS OF OPEN AIR》
  // =========================================================================
  {
    index: 1,
    roman: 'II',
    srTitleZh: '风弦莫尔',
    srTitleEn: 'CURRENTS OF OPEN AIR',
    targetOpenSpacePct: 60,
    physics: {
      fluidDamping: 0.58,
      curlStrength: 5.8,
      waveSpeed: 0.41,
      giRadianceBoost: 1.06,
      lensDispersion: 0.86,
      portalOpacity: 0.0,
      sunRigAngleOffset: 0.42,
    },
    splatDeltas: [
      [-0.062, -0.042, -0.132], // Cerulean air
      [-0.024, -0.075, 0.088], // Pistachio sun
      [-0.032, -0.062, -0.048], // Opal mist
    ],
    giPoolLabs: [
      [0.945, -0.034, -0.078],
      [0.956, -0.045, 0.058],
      [0.955, -0.036, -0.028],
    ],
    desktop: {
      heroGlyphs: [
        {
          id: 'r1-cjk-you',
          text: '游',
          xVw: 0.15,
          centerYVh: 0.22,
          align: 'center',
          sizeVh: 0.21,
          minPx: 112,
          maxPx: 196,
          letterSpacingEm: 0.04,
        },
        {
          id: 'r1-cjk-fu',
          text: '浮',
          xVw: 0.74,
          centerYVh: 0.68,
          align: 'center',
          sizeVh: 0.21,
          minPx: 112,
          maxPx: 196,
          letterSpacingEm: 0.04,
        },
      ],
      title: {
        id: 'r1-title',
        lines: ['CURRENTS OF OPEN AIR'],
        xVw: 0.15,
        yVh: 0.76,
        align: 'left',
        sizeMinDimFactor: 0.036,
        minPx: 22,
        maxPx: 34,
        letterSpacingEm: 0.135,
        lineHeightEm: 1.35,
      },
      explicitVerse: {
        id: 'r1-explicit',
        lines: ['EVERY STILLNESS CARRIES AN UNHEARD MELODY.'],
        xVw: 0.15,
        yVh: 0.825,
        align: 'left',
        sizeMinDimFactor: 0.0172,
        minPx: 13,
        maxPx: 16.8,
        letterSpacingEm: 0.10,
        lineHeightEm: 1.65,
      },
      latentVerse: {
        id: 'r1-latent',
        lines: ['CROSS THE LIGHT AND FEEL THE AIR ANSWER.'],
        xVw: 0.50,
        yVh: 0.19,
        align: 'left',
        sizeMinDimFactor: 0.0168,
        minPx: 13,
        maxPx: 16.4,
        letterSpacingEm: 0.098,
        lineHeightEm: 1.65,
      },
    },
    mobile: {
      heroGlyphs: [
        {
          id: 'r1-cjk-you',
          text: '游',
          xVw: 0.18,
          centerYVh: 0.19,
          align: 'center',
          sizeVh: 0.135,
          minPx: 76,
          maxPx: 112,
          letterSpacingEm: 0.04,
        },
        {
          id: 'r1-cjk-fu',
          text: '浮',
          xVw: 0.78,
          centerYVh: 0.67,
          align: 'center',
          sizeVh: 0.135,
          minPx: 76,
          maxPx: 112,
          letterSpacingEm: 0.04,
        },
      ],
      title: {
        id: 'r1-title',
        lines: ['CURRENTS OF OPEN AIR'],
        xVw: 0.10,
        yVh: 0.77,
        align: 'left',
        sizeMinDimFactor: 0.045,
        minPx: 15.5,
        maxPx: 21,
        letterSpacingEm: 0.09,
        lineHeightEm: 1.35,
      },
      explicitVerse: {
        id: 'r1-explicit',
        lines: ['EVERY STILLNESS CARRIES', 'AN UNHEARD MELODY.'],
        xVw: 0.10,
        yVh: 0.825,
        align: 'left',
        sizeMinDimFactor: 0.0285,
        minPx: 10.8,
        maxPx: 13.2,
        letterSpacingEm: 0.08,
        lineHeightEm: 1.72,
      },
      latentVerse: {
        id: 'r1-latent',
        lines: ['CROSS THE LIGHT AND', 'FEEL THE AIR ANSWER.'],
        xVw: 0.50,
        yVh: 0.25,
        align: 'center',
        sizeMinDimFactor: 0.0275,
        minPx: 10.5,
        maxPx: 12.8,
        letterSpacingEm: 0.08,
        lineHeightEm: 1.72,
      },
    },
  },

  // =========================================================================
  // Realm 2 (drift = 2.0) · 《双光交蚀 / WARMTH UNBOUND》
  // =========================================================================
  {
    index: 2,
    roman: 'III',
    srTitleZh: '双光交蚀',
    srTitleEn: 'WARMTH UNBOUND',
    targetOpenSpacePct: 60,
    physics: {
      fluidDamping: 0.70,
      curlStrength: 6.2,
      waveSpeed: 0.38,
      giRadianceBoost: 1.15,
      lensDispersion: 1.24,
      portalOpacity: 0.0,
      sunRigAngleOffset: -0.28,
    },
    splatDeltas: [
      [-0.055, 0.148, 0.092], // Vermilion silk
      [-0.042, 0.118, 0.026], // Camellia blush
      [-0.022, 0.025, 0.145], // Saffron noon
    ],
    giPoolLabs: [
      [0.946, 0.082, 0.068],
      [0.952, 0.072, 0.024],
      [0.962, 0.024, 0.105],
    ],
    desktop: {
      heroGlyphs: [
        {
          id: 'r2-cjk',
          text: '炽 野',
          xVw: 0.50,
          centerYVh: 0.19,
          align: 'center',
          sizeVh: 0.21,
          minPx: 112,
          maxPx: 196,
          letterSpacingEm: 0.085,
        },
      ],
      title: {
        id: 'r2-title',
        lines: ['WARMTH UNBOUND'],
        xVw: 0.50,
        yVh: 0.80,
        align: 'center',
        sizeMinDimFactor: 0.037,
        minPx: 23,
        maxPx: 35,
        letterSpacingEm: 0.155,
        lineHeightEm: 1.35,
      },
      explicitVerse: {
        id: 'r2-explicit',
        lines: ['BE WARMER THAN EVERY WALL YOU OUTGREW.'],
        xVw: 0.50,
        yVh: 0.865,
        align: 'center',
        sizeMinDimFactor: 0.0174,
        minPx: 13.5,
        maxPx: 16.8,
        letterSpacingEm: 0.102,
        lineHeightEm: 1.65,
      },
      latentVerse: {
        id: 'r2-latent',
        lines: ['DRAW TWO LIGHTS TOGETHER', 'UNTIL TIME SLOWS.'],
        xVw: 0.50,
        yVh: 0.515,
        align: 'center',
        sizeMinDimFactor: 0.016,
        minPx: 12.5,
        maxPx: 15.5,
        letterSpacingEm: 0.095,
        lineHeightEm: 1.72,
      },
    },
    mobile: {
      heroGlyphs: [
        {
          id: 'r2-cjk',
          text: '炽 野',
          xVw: 0.50,
          centerYVh: 0.17,
          align: 'center',
          sizeVh: 0.135,
          minPx: 78,
          maxPx: 114,
          letterSpacingEm: 0.07,
        },
      ],
      title: {
        id: 'r2-title',
        lines: ['WARMTH UNBOUND'],
        xVw: 0.50,
        yVh: 0.77,
        align: 'center',
        sizeMinDimFactor: 0.050,
        minPx: 17,
        maxPx: 23,
        letterSpacingEm: 0.115,
        lineHeightEm: 1.35,
      },
      explicitVerse: {
        id: 'r2-explicit',
        lines: ['BE WARMER THAN EVERY', 'WALL YOU OUTGREW.'],
        xVw: 0.50,
        yVh: 0.825,
        align: 'center',
        sizeMinDimFactor: 0.029,
        minPx: 11,
        maxPx: 13.5,
        letterSpacingEm: 0.082,
        lineHeightEm: 1.72,
      },
      latentVerse: {
        id: 'r2-latent',
        lines: ['DRAW TWO LIGHTS TOGETHER', 'UNTIL TIME SLOWS.'],
        xVw: 0.50,
        yVh: 0.505,
        align: 'center',
        sizeMinDimFactor: 0.027,
        minPx: 10.4,
        maxPx: 12.6,
        letterSpacingEm: 0.08,
        lineHeightEm: 1.72,
      },
    },
  },

  // =========================================================================
  // Realm 3 (drift = 3.0) · 《言即光源 / WORDS AS LIGHT》
  // =========================================================================
  {
    index: 3,
    roman: 'IV',
    srTitleZh: '言即光源',
    srTitleEn: 'WORDS AS LIGHT',
    targetOpenSpacePct: 60,
    physics: {
      fluidDamping: 0.76,
      curlStrength: 4.2,
      waveSpeed: 0.34,
      giRadianceBoost: 1.14,
      lensDispersion: 0.90,
      portalOpacity: 0.0,
      sunRigAngleOffset: 0.22,
    },
    splatDeltas: [
      [-0.024, 0.022, 0.135], // Saffron noon
      [-0.042, 0.112, 0.028], // Camellia blush
      [-0.032, -0.055, -0.046], // Opal mist
    ],
    giPoolLabs: [
      [0.958, 0.024, 0.102],
      [0.948, 0.076, 0.026],
      [0.954, -0.036, -0.032],
    ],
    desktop: {
      heroGlyphs: [
        {
          id: 'r3-cjk',
          text: '穹',
          xVw: 0.50,
          centerYVh: 0.16,
          align: 'center',
          sizeVh: 0.22,
          minPx: 112,
          maxPx: 204,
          letterSpacingEm: 0.04,
          baseOpacity: 0.32,
          showBeads: false,
        },
      ],
      title: {
        id: 'r3-title',
        lines: ['WORDS AS LIGHT'],
        xVw: 0.12,
        yVh: 0.84,
        align: 'left',
        sizeMinDimFactor: 0.032,
        minPx: 20,
        maxPx: 30,
        letterSpacingEm: 0.145,
        lineHeightEm: 1.35,
      },
      explicitVerse: {
        id: 'r3-explicit',
        lines: ['LET TWO WORDS SHARE THEIR LIGHT.'],
        xVw: 0.12,
        yVh: 0.895,
        align: 'left',
        sizeMinDimFactor: 0.0168,
        minPx: 13,
        maxPx: 16.4,
        letterSpacingEm: 0.10,
        lineHeightEm: 1.65,
      },
      latentVerse: null,
    },
    mobile: {
      heroGlyphs: [
        {
          id: 'r3-cjk',
          text: '穹',
          xVw: 0.50,
          centerYVh: 0.13,
          align: 'center',
          sizeVh: 0.145,
          minPx: 82,
          maxPx: 120,
          letterSpacingEm: 0.04,
          baseOpacity: 0.32,
          showBeads: false,
        },
      ],
      title: {
        id: 'r3-title',
        lines: ['WORDS AS LIGHT'],
        xVw: 0.50,
        yVh: 0.815,
        align: 'center',
        sizeMinDimFactor: 0.046,
        minPx: 16,
        maxPx: 21,
        letterSpacingEm: 0.115,
        lineHeightEm: 1.35,
      },
      explicitVerse: {
        id: 'r3-explicit',
        lines: ['LET TWO WORDS SHARE THEIR LIGHT.'],
        xVw: 0.50,
        yVh: 0.865,
        align: 'center',
        sizeMinDimFactor: 0.028,
        minPx: 10.6,
        maxPx: 13,
        letterSpacingEm: 0.08,
        lineHeightEm: 1.72,
      },
      latentVerse: null,
    },
  },

  // =========================================================================
  // Realm 4 (drift = 4.0) · 《静观余晖 / WIDE-OPEN STILLNESS》
  // =========================================================================
  {
    index: 4,
    roman: 'V',
    srTitleZh: '静观余晖',
    srTitleEn: 'WIDE-OPEN STILLNESS',
    targetOpenSpacePct: 74,
    physics: {
      fluidDamping: 1.28,
      curlStrength: 2.0,
      waveSpeed: 0.28,
      giRadianceBoost: 1.04,
      lensDispersion: 0.78,
      portalOpacity: 0.0,
      sunRigAngleOffset: 0.65,
    },
    splatDeltas: [
      [-0.018, 0.018, 0.105], // Gentle honey-saffron
      [-0.026, 0.072, 0.018], // Whisper camellia
      [-0.022, -0.036, -0.042], // Quiet opal-cerulean
    ],
    giPoolLabs: [
      [0.972, 0.014, 0.056],
      [0.968, 0.038, 0.018],
      [0.974, -0.016, -0.024],
    ],
    desktop: {
      heroGlyphs: [],
      title: null,
      explicitVerse: {
        id: 'r4-explicit',
        lines: ['KEEP THIS QUIET BRIGHTNESS BEHIND YOUR EYES.'],
        xVw: 0.50,
        yVh: 0.565,
        align: 'center',
        sizeMinDimFactor: 0.0176,
        minPx: 13.5,
        maxPx: 17,
        letterSpacingEm: 0.11,
        lineHeightEm: 1.75,
      },
      latentVerse: {
        id: 'r4-latent',
        lines: ['STAY STILL. LET YOUR EYES PAINT THE AFTERGLOW.'],
        xVw: 0.50,
        yVh: 0.72,
        align: 'center',
        sizeMinDimFactor: 0.0162,
        minPx: 12.5,
        maxPx: 15.8,
        letterSpacingEm: 0.098,
        lineHeightEm: 1.65,
      },
    },
    mobile: {
      heroGlyphs: [],
      title: null,
      explicitVerse: {
        id: 'r4-explicit',
        lines: ['KEEP THIS QUIET BRIGHTNESS', 'BEHIND YOUR EYES.'],
        xVw: 0.50,
        yVh: 0.555,
        align: 'center',
        sizeMinDimFactor: 0.0285,
        minPx: 10.6,
        maxPx: 13,
        letterSpacingEm: 0.085,
        lineHeightEm: 1.82,
      },
      latentVerse: {
        id: 'r4-latent',
        lines: ['STAY STILL. LET YOUR EYES', 'PAINT THE AFTERGLOW.'],
        xVw: 0.50,
        yVh: 0.70,
        align: 'center',
        sizeMinDimFactor: 0.027,
        minPx: 10.2,
        maxPx: 12.5,
        letterSpacingEm: 0.08,
        lineHeightEm: 1.75,
      },
    },
  },
] as const;

/** Smoothly interpolates all 7 physical universe constants at continuous `drift` in [0.0, 4.0]. */
export function sampleRealmPhysics(drift: number): RealmPhysicsConstants {
  const clamped = clamp(drift, 0, REALM_COUNT - 1);
  const i0 = Math.floor(clamped);
  const i1 = Math.min(REALM_COUNT - 1, i0 + 1);
  const rawT = clamped - i0;
  const t = smoothstep(0, 1, rawT);

  const a = REALMS[i0]!.physics;
  if (i0 === i1 || rawT < 1e-4) return a;
  const b = REALMS[i1]!.physics;

  return {
    fluidDamping: lerp(a.fluidDamping, b.fluidDamping, t),
    curlStrength: lerp(a.curlStrength, b.curlStrength, t),
    waveSpeed: clamp(lerp(a.waveSpeed, b.waveSpeed, t), 0.2, 0.415),
    giRadianceBoost: lerp(a.giRadianceBoost, b.giRadianceBoost, t),
    lensDispersion: lerp(a.lensDispersion, b.lensDispersion, t),
    portalOpacity: lerp(a.portalOpacity, b.portalOpacity, t),
    sunRigAngleOffset: lerp(a.sunRigAngleOffset, b.sunRigAngleOffset, t),
  };
}

/** Smoothly interpolates the 3 curated Oklab splat deltas for fluid sweeps & Light Well. */
export function sampleRealmSplatPalette(
  drift: number,
): readonly [
  readonly [number, number, number],
  readonly [number, number, number],
  readonly [number, number, number],
] {
  const clamped = clamp(drift, 0, REALM_COUNT - 1);
  const i0 = Math.floor(clamped);
  const i1 = Math.min(REALM_COUNT - 1, i0 + 1);
  const t = smoothstep(0, 1, clamped - i0);

  const s0 = REALMS[i0]!.splatDeltas;
  if (i0 === i1 || t < 1e-4) return s0;
  const s1 = REALMS[i1]!.splatDeltas;

  const mix3 = (
    a: readonly [number, number, number],
    b: readonly [number, number, number],
  ): readonly [number, number, number] => [
    lerp(a[0], b[0], t),
    lerp(a[1], b[1], t),
    lerp(a[2], b[2], t),
  ];

  return [mix3(s0[0], s1[0]), mix3(s0[1], s1[1]), mix3(s0[2], s1[2])];
}

/** Smoothly interpolates the 3 Radiance Cascades volumetric ambient pool Oklab colors. */
export function sampleRealmGiPools(drift: number): Float32Array {
  const clamped = clamp(drift, 0, REALM_COUNT - 1);
  const i0 = Math.floor(clamped);
  const i1 = Math.min(REALM_COUNT - 1, i0 + 1);
  const t = smoothstep(0, 1, clamped - i0);

  const p0 = REALMS[i0]!.giPoolLabs;
  const p1 = REALMS[i1]!.giPoolLabs;
  const out = new Float32Array(9);

  for (let k = 0; k < 3; k++) {
    const a = p0[k]!;
    const b = p1[k]!;
    out[k * 3] = lerp(a[0], b[0], t);
    out[k * 3 + 1] = lerp(a[1], b[1], t);
    out[k * 3 + 2] = lerp(a[2], b[2], t);
  }
  return out;
}

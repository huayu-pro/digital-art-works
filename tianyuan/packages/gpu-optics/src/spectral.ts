import {
  CIE_1931_XYZ_3X8,
  D65_ILLUMINANT_8,
  MINERAL_REFLECTANCE,
  REC2020_TO_SRGB_3X3,
  SPECTRAL_BANDS,
  XYZ_TO_REC2020_3X3,
} from "@tianyuan/shared-abi";

export type Vector3 = readonly [number, number, number];
export type Spectrum8 = readonly number[];
export { D65_ILLUMINANT_8, REC2020_TO_SRGB_3X3, XYZ_TO_REC2020_3X3 };

export const SPECTRAL_REFERENCE_EXPOSURE = 0.65;

/**
 * Display-domain warm Xuan tint used by the S1 strata layer. Guarantees the
 * R11 阳刻宣纸 condition: R > G > B and (R - B) * 255 >= 12.
 */
export const XUAN_PAPER_WARM_TINT: Vector3 = Object.freeze([0.83, 0.78, 0.68]);
export const D65_LUMINANCE = D65_ILLUMINANT_8.reduce(
  (sum, value, i) => sum + value * (CIE_1931_XYZ_3X8[1]?.[i] ?? 0),
  0,
);

const D65_WHITE_RAW: Vector3 = [
  D65_ILLUMINANT_8.reduce((sum, value, i) => sum + value * (CIE_1931_XYZ_3X8[0]?.[i] ?? 0), 0) / D65_LUMINANCE,
  1,
  D65_ILLUMINANT_8.reduce((sum, value, i) => sum + value * (CIE_1931_XYZ_3X8[2]?.[i] ?? 0), 0) / D65_LUMINANCE,
];

/** Exact 8-band discretization white-balance scale to CIE D65 (0.95047, 1.0, 1.08883). */
export const D65_WHITE_BALANCE = Object.freeze([
  0.95047 / D65_WHITE_RAW[0],
  1.0,
  1.08883 / D65_WHITE_RAW[2],
] as const);

function mat3(matrix: readonly number[], value: Vector3): Vector3 {
  return [0, 1, 2].map(
    (row) =>
      (matrix[row * 3] ?? 0) * value[0] +
      (matrix[row * 3 + 1] ?? 0) * value[1] +
      (matrix[row * 3 + 2] ?? 0) * value[2],
  ) as unknown as Vector3;
}

/** Integrate reflectance under D65 illuminant into raw CIE XYZ. */
export function spectralToXyz(reflectance: Spectrum8): Vector3 {
  return CIE_1931_XYZ_3X8.map((row) =>
    row.reduce<number>((sum, weight, i) => sum + weight * (reflectance[i] ?? 0) * (D65_ILLUMINANT_8[i] ?? 0), 0),
  ) as unknown as Vector3;
}

/** Integrate linear 8-band spectral radiance directly into D65-balanced CIE XYZ. */
export function radianceToXyz(radiance: Spectrum8): Vector3 {
  return CIE_1931_XYZ_3X8.map((row, channel) => {
    const raw = row.reduce<number>((sum, weight, i) => sum + weight * (radiance[i] ?? 0), 0);
    return (raw / D65_LUMINANCE) * (D65_WHITE_BALANCE[channel] ?? 1);
  }) as unknown as Vector3;
}

export function acesFilmic(value: number): number {
  const x = Math.max(0, value);
  return Math.min(1, Math.max(0, (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14)));
}

// ---------------------------------------------------------------------------
// AgX (Troy Sobotka) — Round 11 primary display transform.
// Keeps the spectral workspace intact: 8-band -> CIE 1931 -> Rec.2020, then
// Rec.2020 -> Rec.709 -> AgX inset/log/contrast/outset -> sRGB.
// ---------------------------------------------------------------------------

/** AgX inset matrix (Rec.709 linear -> AgX working space), row-normalised so neutrals stay neutral. */
export const AGX_INSET_MATRIX: readonly number[] = Object.freeze([
  0.842479062253094, 0.0784335999999992, 0.0792237451477643,
  0.0423282422610123, 0.878468636469772, 0.0791661274605434,
  0.0423756549057051, 0.0784336, 0.879142973793104,
]);

/** AgX outset matrix (AgX working space -> Rec.709 linear), row-normalised. */
export const AGX_OUTSET_MATRIX: readonly number[] = Object.freeze([
  1.19687900512017, -0.0528968517574562, -0.0529716355144438,
  -0.0980208811401368, 1.15190312990417, -0.0980434501171241,
  -0.0990297440797205, -0.0980377206830521, 1.19758576511639,
]);

export const AGX_MIN_EV = -12.47393;
export const AGX_MAX_EV = 4.026069;
/** AgX "look": toe lift removal + contrast power, keeps ink deep and highlights unclipped. */
export const AGX_SHADOW_LIFT = 0.1;
export const AGX_LOOK_GAMMA = 1.5;

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

/**
 * Luminance-preserving gamut compression for out-of-gamut Rec.2020 (negative
 * components). Desaturates toward luminance instead of per-channel clamping, so
 * highlights are not truncated and no negative value survives.
 */
export function gamutCompressRec2020(rgb: Vector3): Vector3 {
  const luma = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  const minC = Math.min(rgb[0], rgb[1], rgb[2]);
  if (minC < 0) {
    const t = clamp01(luma / Math.max(1e-6, luma - minC));
    return [
      luma + (rgb[0] - luma) * t,
      luma + (rgb[1] - luma) * t,
      luma + (rgb[2] - luma) * t,
    ];
  }
  return rgb;
}

/** AgX default 6th-order contrast approximation on the log-normalised signal. */
export function agxContrast(x: number): number {
  const v = clamp01(x);
  const v2 = v * v;
  const v4 = v2 * v2;
  return 15.5 * v4 * v2 - 40.14 * v4 * v + 31.96 * v4 - 6.868 * v2 * v + 0.4298 * v2 + 0.1191 * v - 0.00232;
}

/** AgX inset -> log2 normalised -> contrast -> outset -> look. Returns display-linear Rec.709. */
export function agxFilmicLinear(rec709Linear: Vector3): Vector3 {
  const inset = mat3(AGX_INSET_MATRIX, [
    Math.max(0, rec709Linear[0]),
    Math.max(0, rec709Linear[1]),
    Math.max(0, rec709Linear[2]),
  ]);
  const mapped = inset.map((c) => {
    const logv = Math.log2(Math.max(c, 1e-10));
    return agxContrast((logv - AGX_MIN_EV) / (AGX_MAX_EV - AGX_MIN_EV));
  }) as unknown as Vector3;
  const outset = mat3(AGX_OUTSET_MATRIX, mapped);
  const look = outset.map((c) => {
    const lifted = clamp01((c - AGX_SHADOW_LIFT) / (1 - AGX_SHADOW_LIFT));
    return lifted === 0 ? 0 : Math.pow(lifted, AGX_LOOK_GAMMA);
  }) as unknown as Vector3;
  return [clamp01(look[0]), clamp01(look[1]), clamp01(look[2])];
}

/** Scalar AgX response for a single Rec.709 linear channel (for tests/monotonicity). */
export function agxFilmic(value: number): number {
  return agxFilmicLinear([Math.max(0, value), Math.max(0, value), Math.max(0, value)])[1];
}

export function linearToSrgb(value: number): number {
  const x = Math.max(0, Math.min(1, value));
  return x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;
}

/** Negative Rec.2020 components are outside the additive display gamut. */
export function gamutToDisplayLinear(rec2020: Vector3): Vector3 {
  return [Math.max(0, rec2020[0]), Math.max(0, rec2020[1]), Math.max(0, rec2020[2])];
}

/**
 * Full display path: radiance -> XYZ -> Rec.2020 -> gamut compression ->
 * Rec.709 -> AgX -> sRGB. Single sRGB encode, no double gamma.
 */
export function radianceToSrgb(radiance: Spectrum8, exposure = SPECTRAL_REFERENCE_EXPOSURE): Vector3 {
  const xyz = radianceToXyz(radiance);
  const rec2020Raw = mat3(XYZ_TO_REC2020_3X3, xyz);
  const exposed: Vector3 = [
    rec2020Raw[0] * exposure,
    rec2020Raw[1] * exposure,
    rec2020Raw[2] * exposure,
  ];
  const compressed = gamutCompressRec2020(exposed);
  const rec709Linear = mat3(REC2020_TO_SRGB_3X3, compressed);
  const agx = agxFilmicLinear(rec709Linear);
  return [linearToSrgb(agx[0]), linearToSrgb(agx[1]), linearToSrgb(agx[2])];
}

export function mineralToSrgb(reflectance: Spectrum8, exposure = SPECTRAL_REFERENCE_EXPOSURE): Vector3 {
  const radiance = reflectance.map((r, i) => r * (D65_ILLUMINANT_8[i] ?? 0));
  return radianceToSrgb(radiance, exposure);
}

export function spectralBufferMineral(name: keyof typeof MINERAL_REFLECTANCE): Vector3 {
  if (SPECTRAL_BANDS !== 8) throw new Error("The spectral ABI requires exactly eight bands");
  return mineralToSrgb(MINERAL_REFLECTANCE[name]);
}

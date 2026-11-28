export const SPECTRAL_BANDS = 8;
export const SPECTRAL_WAVELENGTHS_NM = Object.freeze([380, 430, 480, 530, 580, 630, 680, 730] as const);

export const MINERAL_REFLECTANCE = Object.freeze({
  XUAN_PAPER: Object.freeze([0.76, 0.81, 0.85, 0.88, 0.9, 0.91, 0.91, 0.9] as const),
  PINE_SOOT_INK: Object.freeze([
    0.025, 0.024, 0.024, 0.025, 0.027, 0.029, 0.031, 0.033,
  ] as const),
  CINNABAR_HGS: Object.freeze([0.04, 0.04, 0.05, 0.07, 0.16, 0.68, 0.82, 0.84] as const),
  AZURITE_CUCO3: Object.freeze([
    0.18, 0.44, 0.56, 0.28, 0.11, 0.07, 0.06, 0.06,
  ] as const),
  GOLD_LEAF_AU: Object.freeze([0.28, 0.31, 0.39, 0.68, 0.86, 0.93, 0.95, 0.96] as const),
});

export type MineralName = keyof typeof MINERAL_REFLECTANCE;

/**
 * CIE 1931 2-degree standard-observer colour matching functions integrated over
 * 50 nm bins centered at SPECTRAL_WAVELENGTHS_NM and normalized so sum(Y) = 1.
 */
export const CIE_1931_XYZ_3X8 = Object.freeze([
  Object.freeze([
    0.001423, 0.108585, 0.057183, 0.090576, 0.408035, 0.303456, 0.028315, 0.00026,
  ] as const),
  Object.freeze([
    0.000216, 0.006716, 0.077874, 0.375669, 0.393147, 0.133426, 0.012655, 0.000297,
  ] as const),
  Object.freeze([
    0.008936, 0.538355, 0.421671, 0.029675, 0.00053, 0.000001, 0.0, 0.0,
  ] as const),
]);

/** CIE D65 50 nm bin-averaged relative spectral power distribution. */
export const D65_ILLUMINANT_8 = Object.freeze([
  0.4998, 0.8668, 1.1592, 1.0769, 0.9579, 0.8329, 0.7828, 0.6994,
] as const);

/** Linear CIE XYZ -> Linear Rec.2020 matrix (D65). */
export const XYZ_TO_REC2020_3X3 = Object.freeze([
  1.71665119, -0.35567078, -0.25336628,
  -0.66668435, 1.61648124, 0.01576855,
  0.01763986, -0.04277061, 0.94210312,
] as const);

/** Linear Rec.2020 -> Linear sRGB/Rec.709 matrix (D65). */
export const REC2020_TO_SRGB_3X3 = Object.freeze([
  1.660491, -0.5876411, -0.0728499,
  -0.1245505, 1.1328999, -0.0083494,
  -0.0181508, -0.1005789, 1.1187297,
] as const);

export function integrateReflectanceToXyz(
  reflectance: readonly number[],
): readonly [number, number, number] {
  let x = 0;
  let y = 0;
  let z = 0;
  for (let band = 0; band < SPECTRAL_BANDS; band += 1) {
    const r = reflectance[band] ?? 0;
    x += r * (CIE_1931_XYZ_3X8[0]?.[band] ?? 0);
    y += r * (CIE_1931_XYZ_3X8[1]?.[band] ?? 0);
    z += r * (CIE_1931_XYZ_3X8[2]?.[band] ?? 0);
  }
  return [x, y, z];
}
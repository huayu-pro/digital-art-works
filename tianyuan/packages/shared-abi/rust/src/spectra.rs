pub const SPECTRAL_BANDS: usize = 8;
pub const SPECTRAL_WAVELENGTHS_NM: [u32; SPECTRAL_BANDS] =
    [380, 430, 480, 530, 580, 630, 680, 730];

pub const XUAN_PAPER: [f32; SPECTRAL_BANDS] =
    [0.76, 0.81, 0.85, 0.88, 0.90, 0.91, 0.91, 0.90];
pub const PINE_SOOT_INK: [f32; SPECTRAL_BANDS] =
    [0.025, 0.024, 0.024, 0.025, 0.027, 0.029, 0.031, 0.033];
pub const CINNABAR_HGS: [f32; SPECTRAL_BANDS] =
    [0.04, 0.04, 0.05, 0.07, 0.16, 0.68, 0.82, 0.84];
pub const AZURITE_CUCO3: [f32; SPECTRAL_BANDS] =
    [0.18, 0.44, 0.56, 0.28, 0.11, 0.07, 0.06, 0.06];
pub const GOLD_LEAF_AU: [f32; SPECTRAL_BANDS] =
    [0.28, 0.31, 0.39, 0.68, 0.86, 0.93, 0.95, 0.96];

/// CIE 1931 2-degree colour matching functions integrated over 50 nm bins
/// centered at `SPECTRAL_WAVELENGTHS_NM` and normalized so `sum(Y) = 1`.
pub const CIE_1931_XYZ_3X8: [[f32; SPECTRAL_BANDS]; 3] = [
    [0.001423, 0.108585, 0.057183, 0.090576, 0.408035, 0.303456, 0.028315, 0.00026],
    [0.000216, 0.006716, 0.077874, 0.375669, 0.393147, 0.133426, 0.012655, 0.000297],
    [0.008936, 0.538355, 0.421671, 0.029675, 0.00053, 0.000001, 0.0, 0.0],
];

pub const D65_ILLUMINANT_8: [f32; SPECTRAL_BANDS] =
    [0.4998, 0.8668, 1.1592, 1.0769, 0.9579, 0.8329, 0.7828, 0.6994];

pub fn integrate_reflectance_to_xyz(reflectance: &[f32; SPECTRAL_BANDS]) -> [f32; 3] {
    let mut xyz = [0.0_f32; 3];
    for channel in 0..3 {
        let mut sum = 0.0_f32;
        for band in 0..SPECTRAL_BANDS {
            sum += reflectance[band] * CIE_1931_XYZ_3X8[channel][band];
        }
        xyz[channel] = sum;
    }
    xyz
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mineral_curves_are_physical() {
        for curve in [
            XUAN_PAPER,
            PINE_SOOT_INK,
            CINNABAR_HGS,
            AZURITE_CUCO3,
            GOLD_LEAF_AU,
        ] {
            assert!(curve.iter().all(|v| (0.0..=1.0).contains(v)));
        }
    }

    #[test]
    fn cinnabar_has_band_edge() {
        let xyz = integrate_reflectance_to_xyz(&CINNABAR_HGS);
        let paper = integrate_reflectance_to_xyz(&XUAN_PAPER);
        assert!(xyz[0] > 0.0 && xyz[1] > 0.0 && xyz[2] > 0.0);
        assert!(xyz[1] < paper[1]);
    }
}
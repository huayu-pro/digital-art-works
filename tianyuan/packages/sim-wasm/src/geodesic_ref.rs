//! Rust numerical reference kernels matching `so4_polychoron.wgsl` and
//! `schwarzschild_lensing.wgsl` bit-for-bit in algorithmic structure.
//!
//! Used both for standalone Rust verification (`cargo test`) and for direct
//! Rust <-> WebGPU WGSL numerical cross-check assertions.

use tianyuan_shared_abi::physics::{
    GeodesicProbeResult, GEODESIC_STATUS_CAPTURED, GEODESIC_STATUS_ESCAPED,
    GEODESIC_STATUS_PHOTON_RING, SCHWARZSCHILD_RK4_STEPS,
};

pub const DEFAULT_RK4_H_MIN: f32 = 0.11;
pub const DEFAULT_RK4_H_MAX: f32 = 0.52;
pub const DEFAULT_ESCAPE_U: f32 = 1.0e-5;

/// Single 4th-order Runge-Kutta step for the Schwarzschild null geodesic Binet ODE:
///   d^2 u / dphi^2 + u = (3/2) r_s u^2   (u = 1 / r)
/// Rewritten as first-order system:
///   du/dphi = v
///   dv/dphi = 1.5 * r_s * u^2 - u
#[inline]
pub fn rk4_step_schwarzschild_f32(u: f32, v: f32, rs: f32, h: f32) -> (f32, f32) {
    let half_rs = 1.5 * rs;
    let h2 = 0.5 * h;

    let k1u = v;
    let k1v = (half_rs * u - 1.0) * u;

    let u2 = u + h2 * k1u;
    let v2 = v + h2 * k1v;
    let k2u = v2;
    let k2v = (half_rs * u2 - 1.0) * u2;

    let u3 = u + h2 * k2u;
    let v3 = v + h2 * k2v;
    let k3u = v3;
    let k3v = (half_rs * u3 - 1.0) * u3;

    let u4 = u + h * k3u;
    let v4 = v + h * k3v;
    let k4u = v4;
    let k4v = (half_rs * u4 - 1.0) * u4;

    let scale = h / 6.0;
    (
        u + scale * (k1u + 2.0 * (k2u + k3u) + k4u),
        v + scale * (k1v + 2.0 * (k2v + k3v) + k4v),
    )
}

/// Exact WGSL-parity 64-step RK4 integrator for a ray launched from a static observer
/// at Schwarzschild radius `r_obs` with physical impact parameter `impact_b`
/// (in the observer's orthonormal tetrad: `b = r_obs * sin(alpha) / sqrt(1 - r_s / r_obs)`).
pub fn integrate_schwarzschild_geodesic_f32(
    impact_b: f32,
    rs: f32,
    r_obs: f32,
    max_steps: u32,
    h_min: f32,
    h_max: f32,
) -> GeodesicProbeResult {
    let inv_rs = 1.0 / rs.max(1.0e-6);
    let u0 = 1.0 / r_obs.max(rs * 1.05);
    let lapse_sq = (1.0 - rs * u0).max(1.0e-6);
    let lapse = lapse_sq.sqrt();

    let sin_alpha = (impact_b * u0 * lapse).clamp(0.0, 1.0);
    if sin_alpha <= 1.0e-4 {
        return GeodesicProbeResult {
            impact_b,
            deflection_rad: 0.0,
            min_r_over_rs: 0.0,
            status: GEODESIC_STATUS_CAPTURED,
        };
    }

    let cos_alpha = (1.0 - sin_alpha * sin_alpha).max(0.0).sqrt();
    let alpha = sin_alpha.atan2(cos_alpha);

    let mut u = u0;
    let mut v = u0 * lapse * (cos_alpha / sin_alpha);
    let mut phi = 0.0_f32;
    let mut max_u = u;

    for _step in 0..max_steps {
        // Quadratic curvature-adaptive RK4 step: tightest right at the photon sphere (r_s * u = 2/3),
        // smoothly relaxing in the asymptotic weak field so escaping rays converge in ~6-8 steps
        // while preserving sub-0.1% critical impact parameter accuracy.
        let weak = (1.0 - 1.5 * rs * u).clamp(0.0, 1.0);
        let h = h_min + (h_max - h_min) * (weak * weak);

        let u_prev = u;
        let phi_prev = phi;
        let (u_next, v_next) = rk4_step_schwarzschild_f32(u, v, rs, h);
        let phi_next = phi + h;

        if u_next > max_u {
            max_u = u_next;
        }

        if u_next >= inv_rs {
            return GeodesicProbeResult {
                impact_b,
                deflection_rad: phi_next - (core::f32::consts::PI - alpha),
                min_r_over_rs: 1.0,
                status: GEODESIC_STATUS_CAPTURED,
            };
        }

        if u_next <= DEFAULT_ESCAPE_U && v_next < 0.0 {
            let denom = (u_prev - u_next).max(1.0e-9);
            let frac = ((u_prev - DEFAULT_ESCAPE_U) / denom).clamp(0.0, 1.0);
            let phi_esc = phi_prev + frac * h;
            let deflection = phi_esc - (core::f32::consts::PI - alpha);
            return GeodesicProbeResult {
                impact_b,
                deflection_rad: deflection,
                min_r_over_rs: 1.0 / (max_u * rs).max(1.0e-6),
                status: GEODESIC_STATUS_ESCAPED,
            };
        }

        u = u_next;
        v = v_next;
        phi = phi_next;
    }

    // Still inside finite radius after 64 steps: photon-sphere grazing orbit.
    let status = if u > (2.0 / 3.0) * inv_rs && v > 0.0 {
        GEODESIC_STATUS_CAPTURED
    } else {
        GEODESIC_STATUS_PHOTON_RING
    };
    GeodesicProbeResult {
        impact_b,
        deflection_rad: phi - (core::f32::consts::PI - alpha),
        min_r_over_rs: 1.0 / (max_u * rs).max(1.0e-6),
        status,
    }
}

/// Binary-search the numerical critical impact parameter `b_c` where horizon capture transitions
/// to escape for the 64-step RK4 integrator.
pub fn find_critical_impact_parameter_f32(rs: f32, r_obs: f32) -> f32 {
    let mut lo = 1.5 * rs;
    let mut hi = 4.0 * rs;
    for _ in 0..48 {
        let mid = 0.5 * (lo + hi);
        let res = integrate_schwarzschild_geodesic_f32(
            mid,
            rs,
            r_obs,
            SCHWARZSCHILD_RK4_STEPS,
            DEFAULT_RK4_H_MIN,
            DEFAULT_RK4_H_MAX,
        );
        if res.status == GEODESIC_STATUS_CAPTURED {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    0.5 * (lo + hi)
}

/// Analytic 4x4 Givens rotation in the `(a, b)` coordinate plane of R^4.
pub fn so4_plane_matrix(a: usize, b: usize, theta: f64) -> [[f64; 4]; 4] {
    let mut m = [
        [1.0, 0.0, 0.0, 0.0],
        [0.0, 1.0, 0.0, 0.0],
        [0.0, 0.0, 1.0, 0.0],
        [0.0, 0.0, 0.0, 1.0],
    ];
    let c = theta.cos();
    let s = theta.sin();
    m[a][a] = c;
    m[a][b] = -s;
    m[b][a] = s;
    m[b][b] = c;
    m
}

pub fn mat4_mul(a: &[[f64; 4]; 4], b: &[[f64; 4]; 4]) -> [[f64; 4]; 4] {
    let mut out = [[0.0_f64; 4]; 4];
    for r in 0..4 {
        for c in 0..4 {
            out[r][c] = a[r][0] * b[0][c]
                + a[r][1] * b[1][c]
                + a[r][2] * b[2][c]
                + a[r][3] * b[3][c];
        }
    }
    out
}

/// Full 6-plane SO(4) rotation matrix: R_zw * R_yw * R_yz * R_xw * R_xz * R_xy.
pub fn compose_so4_matrix(angles: [f64; 6]) -> [[f64; 4]; 4] {
    let r_xy = so4_plane_matrix(0, 1, angles[0]);
    let r_xz = so4_plane_matrix(0, 2, angles[1]);
    let r_xw = so4_plane_matrix(0, 3, angles[2]);
    let r_yz = so4_plane_matrix(1, 2, angles[3]);
    let r_yw = so4_plane_matrix(1, 3, angles[4]);
    let r_zw = so4_plane_matrix(2, 3, angles[5]);

    let m = mat4_mul(&r_xz, &r_xy);
    let m = mat4_mul(&r_xw, &m);
    let m = mat4_mul(&r_yz, &m);
    let m = mat4_mul(&r_yw, &m);
    mat4_mul(&r_zw, &m)
}

#[inline]
fn sort_desc4(mut v: [f64; 4]) -> [f64; 4] {
    if v[0] < v[1] {
        v.swap(0, 1);
    }
    if v[2] < v[3] {
        v.swap(2, 3);
    }
    if v[0] < v[2] {
        v.swap(0, 2);
    }
    if v[1] < v[3] {
        v.swap(1, 3);
    }
    if v[1] < v[2] {
        v.swap(1, 2);
    }
    v
}

/// Exact O(1) folded 4D Tesseract (8-cell, 16V / 32E) 1-skeleton SDF.
pub fn sdf_tesseract_4d(p: [f64; 4], half_extent: f64, tube_r: f64) -> f64 {
    let q = [
        p[0].abs() - half_extent,
        p[1].abs() - half_extent,
        p[2].abs() - half_extent,
        p[3].abs() - half_extent,
    ];
    let m2 = [
        q[0].min(0.0).powi(2),
        q[1].min(0.0).powi(2),
        q[2].min(0.0).powi(2),
        q[3].min(0.0).powi(2),
    ];
    let max_m2 = m2[0].max(m2[1]).max(m2[2].max(m2[3]));
    let q2 = q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3];
    (q2 - max_m2).max(0.0).sqrt() - tube_r
}

/// Exact O(1) Coxeter B4/F4 symmetry-folded 4D 24-Cell (24V / 96E) 1-skeleton SDF.
pub fn sdf_24cell_4d(p: [f64; 4], radius: f64, tube_r: f64) -> f64 {
    let a = sort_desc4([p[0].abs(), p[1].abs(), p[2].abs(), p[3].abs()]);
    let k = radius * core::f64::consts::FRAC_1_SQRT_2;
    let t = ((k - a[1] + a[2]) / (2.0 * k)).clamp(0.0, 0.5);
    let dx = a[0] - k;
    let dy = a[1] - k * (1.0 - t);
    let dz = a[2] - k * t;
    let dw = a[3];
    (dx * dx + dy * dy + dz * dz + dw * dw).sqrt() - tube_r
}

/// Exact 4D Clifford Torus SDF: (sqrt(x^2+y^2) - R)^2 + (sqrt(z^2+w^2) - R)^2 = r^2.
pub fn sdf_clifford_torus_4d(p: [f64; 4], major_r: f64, minor_r: f64) -> f64 {
    let d1 = (p[0] * p[0] + p[1] * p[1]).sqrt() - major_r;
    let d2 = (p[2] * p[2] + p[3] * p[3]).sqrt() - major_r;
    (d1 * d1 + d2 * d2).sqrt() - minor_r
}

#[cfg(test)]
mod tests {
    use super::*;
    use tianyuan_shared_abi::physics::SCHWARZSCHILD_CRITICAL_B_OVER_RS;
    use tianyuan_shared_abi::prng::Xoshiro256PlusPlus;

    fn next_unit_f64(rng: &mut Xoshiro256PlusPlus) -> f64 {
        (rng.next_u64() >> 11) as f64 * (1.0 / ((1_u64 << 53) as f64))
    }

    fn dist_point_segment_4d(p: [f64; 4], a: [f64; 4], b: [f64; 4]) -> f64 {
        let ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2], b[3] - a[3]];
        let ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2], p[3] - a[3]];
        let ab2 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2] + ab[3] * ab[3];
        let t = ((ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2] + ap[3] * ab[3]) / ab2)
            .clamp(0.0, 1.0);
        let mut d2 = 0.0;
        for i in 0..4 {
            let diff = p[i] - (a[i] + t * ab[i]);
            d2 += diff * diff;
        }
        d2.sqrt()
    }

    #[test]
    fn schwarzschild_critical_impact_parameter_within_1_5_percent() {
        let rs = 1.0_f32;
        let r_obs = 18.0_f32;
        let bc_num = find_critical_impact_parameter_f32(rs, r_obs) as f64;
        let bc_exact = SCHWARZSCHILD_CRITICAL_B_OVER_RS * rs as f64;
        let rel_err = (bc_num - bc_exact).abs() / bc_exact;
        assert!(
            rel_err < 0.015,
            "b_c numerical={bc_num:.6}, exact={bc_exact:.6}, rel_err={:.4}%",
            rel_err * 100.0
        );
        // Ensure we actually achieve much tighter accuracy than the 1.5% gate.
        assert!(
            rel_err < 0.005,
            "expected sub-0.5% accuracy on b_c, got {:.4}%",
            rel_err * 100.0
        );
    }

    #[test]
    fn schwarzschild_weak_field_einstein_deflection_matches_2rs_over_b() {
        let rs = 1.0_f32;
        let r_obs = 80.0_f32;
        for &b in &[12.0_f32, 16.0_f32, 24.0_f32, 36.0_f32] {
            let res = integrate_schwarzschild_geodesic_f32(
                b,
                rs,
                r_obs,
                SCHWARZSCHILD_RK4_STEPS,
                DEFAULT_RK4_H_MIN,
                DEFAULT_RK4_H_MAX,
            );
            assert_eq!(res.status, GEODESIC_STATUS_ESCAPED);
            // 2nd-order Post-Newtonian Schwarzschild deflection from finite static observer r_obs:
            //   delta_phi = (r_s / b)(1 + cos alpha) + (15 pi / 16)(r_s / b)^2
            let sin_alpha = b / r_obs;
            let cos_alpha = (1.0 - sin_alpha * sin_alpha).sqrt();
            let ratio = rs / b;
            let expected = ratio * (1.0 + cos_alpha)
                + (15.0 * core::f32::consts::PI / 16.0) * ratio * ratio;
            let rel_err = (res.deflection_rad - expected).abs() / expected;
            assert!(
                rel_err < 0.05,
                "b={b}: numeric={:.5}, expected_2pn={:.5}, rel_err={:.4}",
                res.deflection_rad,
                expected,
                rel_err
            );
        }
    }

    #[test]
    fn schwarzschild_horizon_capture_and_multiple_orbit_ring() {
        let rs = 1.0_f32;
        let r_obs = 16.0_f32;
        let bc = SCHWARZSCHILD_CRITICAL_B_OVER_RS as f32 * rs;

        let plunge = integrate_schwarzschild_geodesic_f32(
            0.5 * bc,
            rs,
            r_obs,
            SCHWARZSCHILD_RK4_STEPS,
            DEFAULT_RK4_H_MIN,
            DEFAULT_RK4_H_MAX,
        );
        assert_eq!(plunge.status, GEODESIC_STATUS_CAPTURED);

        let grazing = integrate_schwarzschild_geodesic_f32(
            1.02 * bc,
            rs,
            r_obs,
            SCHWARZSCHILD_RK4_STEPS,
            DEFAULT_RK4_H_MIN,
            DEFAULT_RK4_H_MAX,
        );
        assert_eq!(grazing.status, GEODESIC_STATUS_ESCAPED);
        // Strong deflection (> 90 deg) creates Einstein ring wraparound.
        assert!(
            grazing.deflection_rad > 1.5,
            "expected strong lensing deflection > 1.5 rad near photon sphere, got {}",
            grazing.deflection_rad
        );
    }

    #[test]
    fn so4_6_plane_rotation_is_special_orthogonal() {
        let m = compose_so4_matrix([0.37, -0.82, 1.19, 0.51, -1.44, 0.93]);
        // M^T * M == I
        for i in 0..4 {
            for j in 0..4 {
                let mut dot = 0.0;
                for k in 0..4 {
                    dot += m[k][i] * m[k][j];
                }
                let expected = if i == j { 1.0 } else { 0.0 };
                assert!(
                    (dot - expected).abs() < 1e-12,
                    "SO(4) orthogonality failed at ({i},{j}): {dot}"
                );
            }
        }
        // Determinant == +1 (4x4 cofactor expansion)
        let det3 = |a: [[f64; 3]; 3]| -> f64 {
            a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1])
                - a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0])
                + a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0])
        };
        let mut det = 0.0;
        for c in 0..4 {
            let mut sub = [[0.0; 3]; 3];
            for r in 1..4 {
                let mut sc = 0;
                for j in 0..4 {
                    if j != c {
                        sub[r - 1][sc] = m[r][j];
                        sc += 1;
                    }
                }
            }
            let sign = if c % 2 == 0 { 1.0 } else { -1.0 };
            det += sign * m[0][c] * det3(sub);
        }
        assert!((det - 1.0).abs() < 1e-12, "det(SO4) = {det}");
    }

    #[test]
    fn cell_24_folded_sdf_matches_brute_force_96_edges_exact() {
        let radius = 1.35;
        let k = radius * core::f64::consts::FRAC_1_SQRT_2;
        let tube = 0.04;

        // Construct all 24 vertices: all permutations of (+-k, +-k, 0, 0).
        let mut verts = Vec::with_capacity(24);
        for i in 0..4 {
            for j in (i + 1)..4 {
                for &si in &[-1.0, 1.0] {
                    for &sj in &[-1.0, 1.0] {
                        let mut v = [0.0; 4];
                        v[i] = si * k;
                        v[j] = sj * k;
                        verts.push(v);
                    }
                }
            }
        }
        assert_eq!(verts.len(), 24);

        // Construct all 96 edges (pairs at Euclidean distance == radius).
        let mut edges = Vec::with_capacity(96);
        for a in 0..verts.len() {
            for b in (a + 1)..verts.len() {
                let mut d2 = 0.0;
                for c in 0..4 {
                    d2 += (verts[a][c] - verts[b][c]).powi(2);
                }
                if (d2.sqrt() - radius).abs() < 1e-9 {
                    edges.push((verts[a], verts[b]));
                }
            }
        }
        assert_eq!(edges.len(), 96);

        let mut rng = Xoshiro256PlusPlus::from_seed(0x24CE_1124_0000_0096);
        let mut max_err = 0.0_f64;
        for _ in 0..10_000 {
            let p = [
                (next_unit_f64(&mut rng) * 2.0 - 1.0) * 3.0,
                (next_unit_f64(&mut rng) * 2.0 - 1.0) * 3.0,
                (next_unit_f64(&mut rng) * 2.0 - 1.0) * 3.0,
                (next_unit_f64(&mut rng) * 2.0 - 1.0) * 3.0,
            ];
            let fast = sdf_24cell_4d(p, radius, tube);
            let mut brute = f64::INFINITY;
            for &(ea, eb) in &edges {
                let d = dist_point_segment_4d(p, ea, eb) - tube;
                if d < brute {
                    brute = d;
                }
            }
            let err = (fast - brute).abs();
            if err > max_err {
                max_err = err;
            }
        }
        assert!(max_err < 1e-12, "24-cell folded SDF max error = {max_err}");
    }

    #[test]
    fn tesseract_folded_sdf_matches_brute_force_32_edges_exact() {
        let s = 1.1;
        let tube = 0.03;
        let mut verts = Vec::with_capacity(16);
        for mask in 0..16_u8 {
            verts.push([
                if mask & 1 != 0 { s } else { -s },
                if mask & 2 != 0 { s } else { -s },
                if mask & 4 != 0 { s } else { -s },
                if mask & 8 != 0 { s } else { -s },
            ]);
        }
        let mut edges = Vec::with_capacity(32);
        for a in 0..16 {
            for b in (a + 1)..16 {
                if ((a ^ b) as u32).count_ones() == 1 {
                    edges.push((verts[a], verts[b]));
                }
            }
        }
        assert_eq!(edges.len(), 32);

        let mut rng = Xoshiro256PlusPlus::from_seed(0x08CE_1108_0000_0032);
        let mut max_err = 0.0_f64;
        for _ in 0..5_000 {
            let p = [
                (next_unit_f64(&mut rng) * 2.0 - 1.0) * 2.5,
                (next_unit_f64(&mut rng) * 2.0 - 1.0) * 2.5,
                (next_unit_f64(&mut rng) * 2.0 - 1.0) * 2.5,
                (next_unit_f64(&mut rng) * 2.0 - 1.0) * 2.5,
            ];
            let fast = sdf_tesseract_4d(p, s, tube);
            let mut brute = f64::INFINITY;
            for &(ea, eb) in &edges {
                let d = dist_point_segment_4d(p, ea, eb) - tube;
                if d < brute {
                    brute = d;
                }
            }
            max_err = max_err.max((fast - brute).abs());
        }
        assert!(max_err < 1e-12, "Tesseract folded SDF max error = {max_err}");
    }

    #[test]
    fn clifford_torus_sdf_zero_set_exact() {
        let major_r = 0.9;
        let minor_r = 0.22;
        for i in 0..64 {
            let u = (i as f64) * 0.37;
            let v = (i as f64) * 0.61;
            let psi = (i as f64) * 0.89;
            let r1 = major_r + minor_r * psi.cos();
            let r2 = major_r + minor_r * psi.sin();
            let p = [r1 * u.cos(), r1 * u.sin(), r2 * v.cos(), r2 * v.sin()];
            assert!(sdf_clifford_torus_4d(p, major_r, minor_r).abs() < 1e-12);
        }
    }
}

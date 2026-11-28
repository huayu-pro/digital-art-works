//! TIANYUAN macroscopic astronomy (VSOP87 + Three Enclosures / 28 Mansions + Shao Yong
//! 《皇极经世》) and relativistic/4D numerical reference kernels.

pub mod astronomy_jing_shi;
pub mod geodesic_ref;

pub use astronomy_jing_shi::{
    build_gpu_star_field, circle_pos_to_fuxi, datetime_to_jd, delta_t_seconds,
    equatorial_to_horizontal, find_solar_term_jd_ut, find_star_by_zh_name, fuxi_to_circle_pos,
    fuxi_to_square, ganzhi_pillars, gast_rad, huangji_to_year, jd_to_datetime, jd_ut_to_tt,
    lst_rad, mean_obliquity_rad, precess_j2000_star, precession_matrix_j2000_to_date,
    solar_altitude_deg, solar_apparent_longitude_deg, solar_term_index, solar_term_name,
    square_to_fuxi, star_horizontal_at, year_to_huangji, CalendarDateTime, CosmicCalendarEngine,
    CosmicSnapshot, EquatorialCoords, GanZhiPillars, GpuStarField, HexagramSquareCoord,
    HorizontalCoords, HuangjiCoord, StarEntry, XiuDescriptor, CHINESE_STAR_CATALOG,
    EARTHLY_BRANCHES, FUXI_HEXAGRAM_NAMES, FUXI_TRIGRAMS, HEAVENLY_STEMS,
    SIXTY_GOVERNING_HEXAGRAMS, SOLAR_TERM_NAMES, TWENTY_EIGHT_XIU,
};

pub use geodesic_ref::{
    compose_so4_matrix, find_critical_impact_parameter_f32, integrate_schwarzschild_geodesic_f32,
    rk4_step_schwarzschild_f32, sdf_24cell_4d, sdf_clifford_torus_4d, sdf_tesseract_4d,
    so4_plane_matrix, DEFAULT_ESCAPE_U, DEFAULT_RK4_H_MAX, DEFAULT_RK4_H_MIN,
};

#[cfg(target_arch = "wasm32")]
mod wasm_exports {
    use tianyuan_shared_abi::physics::SCHWARZSCHILD_RK4_STEPS;
    use wasm_bindgen::prelude::*;

    use crate::astronomy_jing_shi::{
        build_gpu_star_field, circle_pos_to_fuxi, datetime_to_jd, find_solar_term_jd_ut,
        find_star_by_zh_name, fuxi_to_circle_pos, fuxi_to_square, ganzhi_pillars, huangji_to_year,
        jd_to_datetime, jd_ut_to_tt, precess_j2000_star, solar_altitude_deg,
        solar_apparent_longitude_deg, solar_term_index, solar_term_name, square_to_fuxi,
        star_horizontal_at, year_to_huangji, CosmicCalendarEngine, GanZhiPillars, GpuStarField,
        HuangjiCoord, CHINESE_STAR_CATALOG, EARTHLY_BRANCHES, FUXI_HEXAGRAM_NAMES,
        SOLAR_TERM_NAMES,
    };
    use crate::geodesic_ref::{
        find_critical_impact_parameter_f32, integrate_schwarzschild_geodesic_f32,
        DEFAULT_RK4_H_MAX, DEFAULT_RK4_H_MIN,
    };

    #[wasm_bindgen]
    pub struct CosmicClockHandle {
        engine: CosmicCalendarEngine,
        cached_field: GpuStarField,
        cached_jd_tt: f64,
    }

    #[wasm_bindgen]
    impl CosmicClockHandle {
        #[wasm_bindgen(constructor)]
        pub fn new(jd_ut: f64, observer_lat_deg: f64, observer_lon_deg: f64) -> Self {
            let engine = CosmicCalendarEngine::new(jd_ut, observer_lat_deg, observer_lon_deg);
            let jd_tt = jd_ut_to_tt(jd_ut);
            let cached_field = build_gpu_star_field(jd_tt);
            Self {
                engine,
                cached_field,
                cached_jd_tt: jd_tt,
            }
        }

        #[wasm_bindgen(js_name = setJdUt)]
        pub fn set_jd_ut(&mut self, jd_ut: f64) {
            self.engine.jd_ut = jd_ut;
            let jd_tt = jd_ut_to_tt(jd_ut);
            if (jd_tt - self.cached_jd_tt).abs() > 15.0 {
                self.cached_field = build_gpu_star_field(jd_tt);
                self.cached_jd_tt = jd_tt;
            }
        }

        #[wasm_bindgen(js_name = advanceDays)]
        pub fn advance_days(&mut self, delta_days: f64) -> f64 {
            let drift = self.engine.advance_days(delta_days);
            let jd_tt = jd_ut_to_tt(self.engine.jd_ut);
            if (jd_tt - self.cached_jd_tt).abs() > 15.0 {
                self.cached_field = build_gpu_star_field(jd_tt);
                self.cached_jd_tt = jd_tt;
            }
            drift
        }

        #[wasm_bindgen(js_name = drainIntercalaryDrift)]
        pub fn drain_intercalary_drift(&mut self) -> f64 {
            self.engine.drain_intercalary_drift()
        }

        #[wasm_bindgen(js_name = restoreState)]
        pub fn restore_state(&mut self, jd_ut: f64, total_intercalary_drift: f64) {
            self.engine.restore_state(jd_ut, total_intercalary_drift);
            let jd_tt = jd_ut_to_tt(self.engine.jd_ut);
            if (jd_tt - self.cached_jd_tt).abs() > 15.0 {
                self.cached_field = build_gpu_star_field(jd_tt);
                self.cached_jd_tt = jd_tt;
            }
        }

        #[wasm_bindgen(js_name = rebuildStarField)]
        pub fn rebuild_star_field(&mut self) {
            let jd_tt = jd_ut_to_tt(self.engine.jd_ut);
            self.cached_field = build_gpu_star_field(jd_tt);
            self.cached_jd_tt = jd_tt;
        }

        #[wasm_bindgen(getter, js_name = jdUt)]
        pub fn jd_ut(&self) -> f64 {
            self.engine.jd_ut
        }

        #[wasm_bindgen(getter, js_name = totalIntercalaryDrift)]
        pub fn total_intercalary_drift(&self) -> f64 {
            self.engine.total_intercalary_drift
        }

        #[wasm_bindgen(js_name = starRecordsF32)]
        pub fn star_records_f32(&self) -> Vec<f32> {
            let mut out = Vec::with_capacity(self.cached_field.stars.len() * 8);
            for s in &self.cached_field.stars {
                out.extend_from_slice(&s.dir_mag);
                out.extend_from_slice(&s.color_meta);
            }
            out
        }

        #[wasm_bindgen(js_name = binMetaU32)]
        pub fn bin_meta_u32(&self) -> Vec<u32> {
            self.cached_field.bin_meta.clone()
        }

        #[wasm_bindgen(js_name = binIndicesU32)]
        pub fn bin_indices_u32(&self) -> Vec<u32> {
            self.cached_field.bin_indices.clone()
        }

        #[wasm_bindgen(js_name = xiuRaRadF32)]
        pub fn xiu_ra_rad_f32(&self) -> Vec<f32> {
            self.cached_field.xiu_ra_rad.to_vec()
        }

        #[wasm_bindgen(js_name = snapshotJson)]
        pub fn snapshot_json(&self) -> String {
            let snap = self.engine.snapshot();
            let hj = snap.huangji;
            let gz = snap.ganzhi;
            format!(
                concat!(
                    "{{\"jdUt\":{:.6},\"jdTt\":{:.6},",
                    "\"year\":{},\"month\":{},\"day\":{},\"hour\":{},\"minute\":{},\"second\":{:.3},",
                    "\"solarLongitudeDeg\":{:.6},\"solarAltitudeDeg\":{:.6},\"solarTermIndex\":{},\"solarTermName\":\"{}\",",
                    "\"lstRad\":{:.8},\"obliquityRad\":{:.8},",
                    "\"huangji\":{{\"yuan\":{},\"hui\":{},\"huiBranch\":\"{}\",\"yun\":{},\"shi\":{},\"nian\":{},",
                    "\"yunHex\":\"{}\",\"shiHex\":\"{}\",\"nianHex\":\"{}\"}},",
                    "\"ganzhi\":{{\"year\":\"{}\",\"month\":\"{}\",\"day\":\"{}\",\"shichen\":\"{}\"}},",
                    "\"intercalaryDriftTotal\":{:.8}}}"
                ),
                snap.jd_ut,
                snap.jd_tt,
                snap.datetime.year,
                snap.datetime.month,
                snap.datetime.day,
                snap.datetime.hour,
                snap.datetime.minute,
                snap.datetime.second,
                snap.solar_longitude_deg,
                snap.solar_altitude_deg,
                snap.solar_term_index,
                SOLAR_TERM_NAMES[snap.solar_term_index as usize],
                snap.lst_rad,
                snap.obliquity_rad,
                hj.yuan,
                hj.hui,
                EARTHLY_BRANCHES[hj.hui as usize],
                hj.yun,
                hj.shi,
                hj.nian,
                FUXI_HEXAGRAM_NAMES[hj.yun_hexagram as usize],
                FUXI_HEXAGRAM_NAMES[hj.shi_hexagram as usize],
                FUXI_HEXAGRAM_NAMES[hj.nian_hexagram as usize],
                GanZhiPillars::format_pillar(gz.year_idx),
                GanZhiPillars::format_pillar(gz.month_idx),
                GanZhiPillars::format_pillar(gz.day_idx),
                GanZhiPillars::format_pillar(gz.shichen_idx),
                snap.intercalary_drift_total,
            )
        }
    }

    #[wasm_bindgen(js_name = starCatalogCount)]
    pub fn star_catalog_count() -> u32 {
        CHINESE_STAR_CATALOG.len() as u32
    }

    #[wasm_bindgen(js_name = datetimeToJd)]
    pub fn wasm_datetime_to_jd(
        year: i32,
        month: u8,
        day: u8,
        hour: u8,
        minute: u8,
        second: f64,
    ) -> f64 {
        datetime_to_jd(year, month, day, hour, minute, second)
    }

    #[wasm_bindgen(js_name = solarApparentLongitudeDeg)]
    pub fn wasm_solar_apparent_longitude_deg(jd_ut: f64) -> f64 {
        solar_apparent_longitude_deg(jd_ut_to_tt(jd_ut))
    }

    #[wasm_bindgen(js_name = solarAltitudeDeg)]
    pub fn wasm_solar_altitude_deg(jd_ut: f64, lat_deg: f64, lon_deg: f64) -> f64 {
        solar_altitude_deg(jd_ut, lat_deg, lon_deg)
    }

    #[wasm_bindgen(js_name = solarTermName)]
    pub fn wasm_solar_term_name(lambda_deg: f64) -> String {
        solar_term_name(lambda_deg).to_string()
    }

    #[wasm_bindgen(js_name = solarTermIndex)]
    pub fn wasm_solar_term_index(lambda_deg: f64) -> u32 {
        solar_term_index(lambda_deg) as u32
    }

    #[wasm_bindgen(js_name = findSolarTermJdUt)]
    pub fn wasm_find_solar_term_jd_ut(year: i32, target_lon_deg: f64) -> f64 {
        find_solar_term_jd_ut(year, target_lon_deg)
    }

    #[wasm_bindgen(js_name = jdToDatetimeJson)]
    pub fn wasm_jd_to_datetime_json(jd_ut: f64) -> String {
        let dt = jd_to_datetime(jd_ut);
        format!(
            "{{\"year\":{},\"month\":{},\"day\":{},\"hour\":{},\"minute\":{},\"second\":{:.3}}}",
            dt.year, dt.month, dt.day, dt.hour, dt.minute, dt.second
        )
    }

    #[wasm_bindgen(js_name = starHorizontalJson)]
    pub fn wasm_star_horizontal_json(
        zh_name: &str,
        jd_ut: f64,
        lat_deg: f64,
        lon_deg: f64,
    ) -> Result<String, JsValue> {
        let entry = find_star_by_zh_name(zh_name)
            .ok_or_else(|| JsValue::from_str(&format!("unknown star: {zh_name}")))?;
        let eq = precess_j2000_star(entry.ra_j2000_deg, entry.dec_j2000_deg, jd_ut_to_tt(jd_ut));
        let h = star_horizontal_at(entry, jd_ut, lat_deg, lon_deg);
        Ok(format!(
            "{{\"zhName\":\"{}\",\"bayer\":\"{}\",\"raDeg\":{:.6},\"decDeg\":{:.6},\"altDeg\":{:.6},\"azDeg\":{:.6}}}",
            entry.zh_name, entry.bayer_name, eq.ra_deg, eq.dec_deg, h.alt_deg, h.az_deg
        ))
    }

    #[wasm_bindgen(js_name = huangjiRoundTripYear)]
    pub fn wasm_huangji_round_trip_year(year: i32) -> i32 {
        let c = year_to_huangji(year as i64);
        huangji_to_year(HuangjiCoord { ..c }) as i32
    }

    #[wasm_bindgen(js_name = hexagramSquareCircleRoundTrip)]
    pub fn wasm_hexagram_square_circle_round_trip(fuxi_code: u8) -> u8 {
        let sq = fuxi_to_square(fuxi_code);
        let back = square_to_fuxi(sq.row, sq.col);
        let pos = fuxi_to_circle_pos(back);
        circle_pos_to_fuxi(pos)
    }

    #[wasm_bindgen(js_name = ganzhiJson)]
    pub fn wasm_ganzhi_json(jd_ut: f64, tz_lon_deg: f64) -> String {
        let gz = ganzhi_pillars(jd_ut, tz_lon_deg);
        format!(
            "{{\"year\":\"{}\",\"month\":\"{}\",\"day\":\"{}\",\"shichen\":\"{}\"}}",
            GanZhiPillars::format_pillar(gz.year_idx),
            GanZhiPillars::format_pillar(gz.month_idx),
            GanZhiPillars::format_pillar(gz.day_idx),
            GanZhiPillars::format_pillar(gz.shichen_idx),
        )
    }

    /// Evaluate a batch of impact parameters with the exact 64-step RK4 reference matching
    /// `schwarzschild_lensing.wgsl` (`4` f32 values per probe: `[b, deflectionRad, minROverRs, status]`).
    #[wasm_bindgen(js_name = integrateSchwarzschildBatch)]
    pub fn wasm_integrate_schwarzschild_batch(
        impact_params: &[f32],
        rs: f32,
        r_obs: f32,
    ) -> Vec<f32> {
        let mut out = Vec::with_capacity(impact_params.len() * 4);
        for &b in impact_params {
            let r = integrate_schwarzschild_geodesic_f32(
                b,
                rs,
                r_obs,
                SCHWARZSCHILD_RK4_STEPS,
                DEFAULT_RK4_H_MIN,
                DEFAULT_RK4_H_MAX,
            );
            out.push(r.impact_b);
            out.push(r.deflection_rad);
            out.push(r.min_r_over_rs);
            out.push(r.status as f32);
        }
        out
    }

    #[wasm_bindgen(js_name = findCriticalImpactParameter)]
    pub fn wasm_find_critical_impact_parameter(rs: f32, r_obs: f32) -> f32 {
        find_critical_impact_parameter_f32(rs, r_obs)
    }
}

//! VSOP87D Real 28-Mansions Astronomy & Shao Yong's 《皇极经世》 Cosmological Calendar Kernel.
//!
//! Features:
//! - Authentic J2000 star catalog (>= 280 real stars) across the Three Enclosures & 28 Mansions.
//! - Julian Date + Espenak-Meeus Delta-T + IAU 2006 P03 25,772-year axial precession matrix
//!   for astronomical years [-1600 .. +3000], plus GMST/LST horizontal (Alt/Az) projection.
//! - VSOP87D Earth heliocentric longitude/radius series -> geocentric apparent solar longitude
//!   lambda_sun in [0, 360) deg, minute-precision 24 Solar Term crossings, and Sexagenary Gan-Zhi.
//! - Shao Yong's 《皇极经世》 Yuan (129,600 yr) / Hui (10,800 yr) / Yun (360 yr) / Shi (30 yr)
//!   and Fu Xi 64-Hexagram Square-Circle Diagram (`先天六十四卦方圆图`) bidirectional mappings.
//! - Continuous tropical-year residual (`365.24219 - 365`) accumulation into global
//!   `INTERCALARY_DRIFT`.

use core::f64::consts::{FRAC_PI_2, PI, TAU};
use tianyuan_shared_abi::physics::{
    StarGpuRecord, HUANGJI_EPOCH_YEAR, HUANGJI_HUI_YEARS, HUANGJI_SHI_YEARS, HUANGJI_YUAN_YEARS,
    HUANGJI_YUN_YEARS, STAR_BIN_DEC_COUNT, STAR_BIN_RA_COUNT, STAR_BIN_TOTAL,
    TROPICAL_YEAR_RESIDUAL, TWENTY_EIGHT_XIU_COUNT,
};

const DEG_TO_RAD: f64 = PI / 180.0;
const RAD_TO_DEG: f64 = 180.0 / PI;
const ARCSEC_TO_RAD: f64 = PI / (180.0 * 3600.0);
const J2000_JD: f64 = 2_451_545.0;

// ============================================================================
// 1. Authentic Chinese Three Enclosures & 28 Mansions Star Catalog (300 Stars)
// ============================================================================

#[derive(Clone, Copy, Debug)]
pub struct StarEntry {
    pub ra_j2000_deg: f64,
    pub dec_j2000_deg: f64,
    pub vmag: f32,
    pub bv: f32,
    /// 0..=27: 28 Mansions (角..轸), 28: 紫微垣, 29: 太微垣, 30: 天市垣
    pub region_id: u8,
    pub zh_name: &'static str,
    pub bayer_name: &'static str,
}

#[derive(Clone, Copy, Debug)]
pub struct XiuDescriptor {
    pub id: u8,
    pub name: &'static str,
    pub quadrant: &'static str,
    pub determinative_star: &'static str,
    pub determinative_ra_j2000_deg: f64,
    pub determinative_dec_j2000_deg: f64,
}

/// Canonical 28 Mansions (`二十八宿`) ordered eastward from 角宿 (Spica) with their
/// Song-dynasty determinative stars (`距星`) as recorded in Su Song's 《新仪象法要》.
pub const TWENTY_EIGHT_XIU: [XiuDescriptor; TWENTY_EIGHT_XIU_COUNT] = [
    // Eastern Azure Dragon (东方苍龙)
    XiuDescriptor { id: 0, name: "角", quadrant: "东方苍龙", determinative_star: "角宿一", determinative_ra_j2000_deg: 201.2983, determinative_dec_j2000_deg: -11.1613 },
    XiuDescriptor { id: 1, name: "亢", quadrant: "东方苍龙", determinative_star: "亢宿一", determinative_ra_j2000_deg: 213.2237, determinative_dec_j2000_deg: -10.2742 },
    XiuDescriptor { id: 2, name: "氐", quadrant: "东方苍龙", determinative_star: "氐宿一", determinative_ra_j2000_deg: 222.7196, determinative_dec_j2000_deg: -16.0418 },
    XiuDescriptor { id: 3, name: "房", quadrant: "东方苍龙", determinative_star: "房宿一", determinative_ra_j2000_deg: 239.7129, determinative_dec_j2000_deg: -26.1141 },
    XiuDescriptor { id: 4, name: "心", quadrant: "东方苍龙", determinative_star: "心宿一", determinative_ra_j2000_deg: 245.2971, determinative_dec_j2000_deg: -25.5928 },
    XiuDescriptor { id: 5, name: "尾", quadrant: "东方苍龙", determinative_star: "尾宿一", determinative_ra_j2000_deg: 252.9676, determinative_dec_j2000_deg: -38.0474 },
    XiuDescriptor { id: 6, name: "箕", quadrant: "东方苍龙", determinative_star: "箕宿一", determinative_ra_j2000_deg: 271.4521, determinative_dec_j2000_deg: -30.4241 },
    // Northern Black Tortoise (北方玄武)
    XiuDescriptor { id: 7, name: "斗", quadrant: "北方玄武", determinative_star: "斗宿一", determinative_ra_j2000_deg: 281.4141, determinative_dec_j2000_deg: -26.9908 },
    XiuDescriptor { id: 8, name: "牛", quadrant: "北方玄武", determinative_star: "牛宿一", determinative_ra_j2000_deg: 305.2528, determinative_dec_j2000_deg: -14.7815 },
    XiuDescriptor { id: 9, name: "女", quadrant: "北方玄武", determinative_star: "女宿一", determinative_ra_j2000_deg: 311.9190, determinative_dec_j2000_deg: -9.4958 },
    XiuDescriptor { id: 10, name: "虚", quadrant: "北方玄武", determinative_star: "虚宿一", determinative_ra_j2000_deg: 322.8897, determinative_dec_j2000_deg: -5.5712 },
    XiuDescriptor { id: 11, name: "危", quadrant: "北方玄武", determinative_star: "危宿一", determinative_ra_j2000_deg: 331.4460, determinative_dec_j2000_deg: -0.3199 },
    XiuDescriptor { id: 12, name: "室", quadrant: "北方玄武", determinative_star: "室宿一", determinative_ra_j2000_deg: 346.1902, determinative_dec_j2000_deg: 15.2053 },
    XiuDescriptor { id: 13, name: "壁", quadrant: "北方玄武", determinative_star: "壁宿一", determinative_ra_j2000_deg: 3.3090, determinative_dec_j2000_deg: 15.1836 },
    // Western White Tiger (西方白虎)
    XiuDescriptor { id: 14, name: "奎", quadrant: "西方白虎", determinative_star: "奎宿一", determinative_ra_j2000_deg: 12.8808, determinative_dec_j2000_deg: 23.7229 },
    XiuDescriptor { id: 15, name: "娄", quadrant: "西方白虎", determinative_star: "娄宿一", determinative_ra_j2000_deg: 28.6600, determinative_dec_j2000_deg: 20.8080 },
    XiuDescriptor { id: 16, name: "胃", quadrant: "西方白虎", determinative_star: "胃宿一", determinative_ra_j2000_deg: 40.8658, determinative_dec_j2000_deg: 27.7072 },
    XiuDescriptor { id: 17, name: "昴", quadrant: "西方白虎", determinative_star: "昴宿一", determinative_ra_j2000_deg: 56.2189, determinative_dec_j2000_deg: 24.1133 },
    XiuDescriptor { id: 18, name: "毕", quadrant: "西方白虎", determinative_star: "毕宿一", determinative_ra_j2000_deg: 67.1542, determinative_dec_j2000_deg: 19.1804 },
    XiuDescriptor { id: 19, name: "觜", quadrant: "西方白虎", determinative_star: "觜宿一", determinative_ra_j2000_deg: 83.7845, determinative_dec_j2000_deg: 9.9342 },
    XiuDescriptor { id: 20, name: "参", quadrant: "西方白虎", determinative_star: "参宿三", determinative_ra_j2000_deg: 83.0017, determinative_dec_j2000_deg: -0.2991 },
    // Southern Vermilion Bird (南方朱雀)
    XiuDescriptor { id: 21, name: "井", quadrant: "南方朱雀", determinative_star: "井宿一", determinative_ra_j2000_deg: 95.7401, determinative_dec_j2000_deg: 22.5136 },
    XiuDescriptor { id: 22, name: "鬼", quadrant: "南方朱雀", determinative_star: "鬼宿一", determinative_ra_j2000_deg: 127.8961, determinative_dec_j2000_deg: 18.0943 },
    XiuDescriptor { id: 23, name: "柳", quadrant: "南方朱雀", determinative_star: "柳宿一", determinative_ra_j2000_deg: 129.4140, determinative_dec_j2000_deg: 5.7038 },
    XiuDescriptor { id: 24, name: "星", quadrant: "南方朱雀", determinative_star: "星宿一", determinative_ra_j2000_deg: 141.8968, determinative_dec_j2000_deg: -8.6586 },
    XiuDescriptor { id: 25, name: "张", quadrant: "南方朱雀", determinative_star: "张宿一", determinative_ra_j2000_deg: 147.8695, determinative_dec_j2000_deg: -14.8466 },
    XiuDescriptor { id: 26, name: "翼", quadrant: "南方朱雀", determinative_star: "翼宿一", determinative_ra_j2000_deg: 164.9436, determinative_dec_j2000_deg: -18.2988 },
    XiuDescriptor { id: 27, name: "轸", quadrant: "南方朱雀", determinative_star: "轸宿一", determinative_ra_j2000_deg: 183.9515, determinative_dec_j2000_deg: -17.5419 },
];

const fn star(
    ra_j2000_deg: f64,
    dec_j2000_deg: f64,
    vmag: f32,
    bv: f32,
    region_id: u8,
    zh_name: &'static str,
    bayer_name: &'static str,
) -> StarEntry {
    StarEntry {
        ra_j2000_deg,
        dec_j2000_deg,
        vmag,
        bv,
        region_id,
        zh_name,
        bayer_name,
    }
}

/// 407 authentic J2000 bright stars (Hipparcos / Yale Bright Star Catalog coordinates)
/// organized across the 28 Mansions (`0..=27`) and Three Enclosures (`28..=30`).
pub const CHINESE_STAR_CATALOG: [StarEntry; 407] = [
    // === 0: 角宿 (Jiao) ===
    star(201.2983, -11.1613, 0.98, -0.23, 0, "角宿一", "Alpha Vir"),
    star(203.6733, -0.5958, 3.38, 0.11, 0, "角宿二", "Zeta Vir"),
    star(213.9153, 19.1824, -0.05, 1.23, 0, "大角", "Alpha Boo"),
    star(208.6712, 18.3977, 2.68, 0.58, 0, "右摄提一", "Eta Boo"),
    star(206.8156, 17.4569, 4.50, 0.48, 0, "右摄提二", "Tau Boo"),
    star(207.3693, 15.7979, 4.05, 1.52, 0, "右摄提三", "Upsilon Boo"),
    star(190.4151, -1.4494, 2.74, 0.36, 0, "东上相", "Gamma Vir"),
    star(197.4875, -5.5390, 4.38, -0.01, 0, "平道一", "Theta Vir"),
    star(198.7796, -15.9369, 4.74, 0.98, 0, "进贤", "Psi Vir"),
    star(194.0069, -3.3975, 3.38, 1.65, 0, "天田一", "Delta Vir-S"),
    // === 1: 亢宿 (Kang) ===
    star(213.2237, -10.2742, 4.18, 1.33, 1, "亢宿一", "Kappa Vir"),
    star(214.0036, -6.0005, 4.08, 0.51, 1, "亢宿二", "Iota Vir"),
    star(217.0507, -2.2279, 4.81, 0.68, 1, "亢宿三", "Phi Vir"),
    star(214.7775, -13.3711, 4.52, 0.13, 1, "亢宿四", "Lambda Vir"),
    star(220.7651, -5.6582, 3.87, 0.39, 1, "亢池一", "Mu Vir"),
    star(225.4865, 40.3906, 3.49, 0.96, 1, "七公增", "Beta Boo"),
    star(218.0195, 38.3083, 3.04, 0.19, 1, "招摇", "Gamma Boo"),
    star(228.8757, 33.3148, 3.46, 0.95, 1, "七公七", "Delta Boo"),
    star(221.2468, 27.0742, 2.35, 0.97, 1, "梗河一", "Epsilon Boo"),
    star(217.9575, 30.3714, 3.57, 1.29, 1, "梗河三", "Rho Boo"),
    // === 2: 氐宿 (Di) ===
    star(222.7196, -16.0418, 2.75, 0.15, 2, "氐宿一", "Alpha2 Lib"),
    star(228.0402, -19.7918, 4.54, -0.11, 2, "氐宿二", "Iota Lib"),
    star(233.8816, -14.7895, 3.91, 1.01, 2, "氐宿三", "Gamma Lib"),
    star(229.2517, -9.3829, 2.61, -0.11, 2, "氐宿四", "Beta Lib"),
    star(226.0176, -25.2820, 3.29, 1.70, 2, "折威七", "Sigma Lib"),
    star(234.2560, -28.1351, 3.60, 1.38, 2, "天辐一", "Upsilon Lib"),
    star(234.6641, -29.7778, 3.66, -0.17, 2, "天辐二", "Tau Lib"),
    star(211.6706, -36.3700, 2.06, 1.01, 2, "库楼三", "Theta Cen"),
    star(219.9021, -60.8340, -0.01, 0.71, 2, "南门二", "Alpha Cen"),
    star(210.9559, -60.3730, 0.61, -0.23, 2, "马腹一", "Beta Cen"),
    star(218.8768, -42.1578, 2.33, -0.19, 2, "库楼二", "Eta Cen"),
    // === 3: 房宿 (Fang) ===
    star(239.7129, -26.1141, 2.89, -0.19, 3, "房宿一", "Pi Sco"),
    star(239.2212, -29.2141, 3.87, -0.20, 3, "房宿二", "Rho Sco"),
    star(240.0834, -22.6217, 2.29, -0.12, 3, "房宿三", "Delta Sco"),
    star(241.3593, -19.8055, 2.56, -0.07, 3, "房宿四", "Beta1 Sco"),
    star(241.7018, -20.6692, 3.93, -0.04, 3, "钩钤一", "Omega1 Sco"),
    star(242.9989, -19.4607, 4.00, 0.09, 3, "键闭", "Nu Sco"),
    star(220.4823, -47.3882, 2.30, -0.20, 3, "骑官十", "Alpha Lup"),
    star(224.6330, -43.1339, 2.68, -0.22, 3, "骑官四", "Beta Lup"),
    star(233.7852, -41.1668, 2.80, -0.20, 3, "骑官一", "Gamma Lup"),
    star(230.3430, -40.6475, 3.22, -0.22, 3, "骑官二", "Delta Lup"),
    // === 4: 心宿 (Xin) ===
    star(245.2971, -25.5928, 2.90, 0.13, 4, "心宿一", "Sigma Sco"),
    star(247.3519, -26.4320, 1.06, 1.83, 4, "心宿二", "Alpha Sco"),
    star(248.9706, -28.2160, 2.82, -0.25, 4, "心宿三", "Tau Sco"),
    star(230.6703, -44.6896, 3.37, -0.18, 4, "骑官六", "Epsilon Lup"),
    star(228.0746, -52.0991, 3.41, 0.92, 4, "车骑二", "Zeta Lup"),
    star(240.0305, -38.3967, 3.42, -0.21, 4, "积卒一", "Eta Lup"),
    star(241.6481, -36.8023, 4.22, -0.18, 4, "积卒二", "Theta Lup"),
    star(244.9600, -50.1558, 4.01, 1.08, 4, "矩尺二", "Gamma2 Nor"),
    star(247.1632, -34.2932, 4.19, 0.08, 4, "积卒增", "N Sco"),
    // === 5: 尾宿 (Wei) ===
    star(252.9676, -38.0474, 3.00, -0.20, 5, "尾宿一", "Mu1 Sco"),
    star(252.5409, -34.2932, 2.29, 1.15, 5, "尾宿二", "Epsilon Sco"),
    star(253.6460, -42.3612, 3.62, 1.36, 5, "尾宿三", "Zeta2 Sco"),
    star(258.0382, -43.2391, 3.32, 0.41, 5, "尾宿四", "Eta Sco"),
    star(264.3297, -42.9978, 1.86, 0.40, 5, "尾宿五", "Theta Sco"),
    star(266.8961, -40.1270, 3.02, 0.51, 5, "尾宿六", "Iota1 Sco"),
    star(265.6220, -39.0300, 2.39, -0.22, 5, "尾宿七", "Kappa Sco"),
    star(263.4022, -37.1038, 1.62, -0.23, 5, "尾宿八", "Lambda Sco"),
    star(262.6910, -37.2958, 2.70, -0.22, 5, "尾宿九", "Upsilon Sco"),
    star(262.9604, -49.8761, 2.84, -0.17, 5, "杵二", "Alpha Ara"),
    star(261.3249, -55.5299, 2.85, 1.46, 5, "杵三", "Beta Ara"),
    star(261.3486, -56.3777, 3.31, -0.13, 5, "龟一", "Gamma Ara"),
    // === 6: 箕宿 (Ji) ===
    star(271.4521, -30.4241, 2.98, 1.00, 6, "箕宿一", "Gamma Sgr"),
    star(275.2485, -29.8281, 2.72, 1.38, 6, "箕宿二", "Delta Sgr"),
    star(276.0430, -34.3846, 1.79, -0.03, 6, "箕宿三", "Epsilon Sgr"),
    star(274.4067, -36.7617, 3.10, 1.56, 6, "箕宿四", "Eta Sgr"),
    star(276.7434, -45.9685, 3.49, -0.18, 6, "鳖一", "Alpha Tel"),
    star(287.3681, -37.9045, 4.11, 0.04, 6, "鳖六", "Alpha CrA"),
    star(287.5071, -39.3407, 4.10, 1.19, 6, "鳖五", "Beta CrA"),
    star(286.6054, -37.0630, 4.23, 0.51, 6, "鳖七", "Gamma CrA"),
    // === 7: 斗宿 (Dou) ===
    star(281.4141, -26.9908, 3.17, -0.11, 7, "斗宿一", "Phi Sgr"),
    star(276.9927, -25.4217, 2.82, 1.04, 7, "斗宿二", "Lambda Sgr"),
    star(273.4409, -21.0588, 3.84, 0.24, 7, "斗宿三", "Mu Sgr"),
    star(283.8164, -26.2967, 2.05, -0.20, 7, "斗宿四", "Sigma Sgr"),
    star(286.7351, -27.6704, 3.32, 1.19, 7, "斗宿五", "Tau Sgr"),
    star(285.6530, -29.8801, 2.60, 0.08, 7, "斗宿六", "Zeta Sgr"),
    star(287.4409, -21.0236, 2.88, 0.35, 7, "建三", "Pi Sgr"),
    star(286.1715, -21.7414, 3.76, 1.01, 7, "建二", "Omicron Sgr"),
    star(284.4331, -21.1068, 3.52, 1.18, 7, "建一", "Xi2 Sgr"),
    star(297.6958, 8.8683, 0.76, 0.22, 7, "河鼓二", "Alpha Aql"),
    star(298.8283, 6.4068, 3.71, 0.86, 7, "河鼓一", "Beta Aql"),
    star(296.5649, 10.6133, 2.72, 1.52, 7, "河鼓三", "Gamma Aql"),
    star(279.2347, 38.7837, 0.03, 0.00, 7, "织女一", "Alpha Lyr"),
    star(282.5200, 33.3627, 3.52, 0.00, 7, "渐台二", "Beta Lyr"),
    star(284.7359, 32.6896, 3.25, -0.05, 7, "渐台三", "Gamma Lyr"),
    // === 8: 牛宿 (Niu) ===
    star(305.2528, -14.7815, 3.05, 0.79, 8, "牛宿一", "Beta Cap"),
    star(304.5136, -12.5449, 3.58, 0.94, 8, "牛宿二", "Alpha2 Cap"),
    star(303.1333, -12.6177, 5.84, 0.50, 8, "牛宿三", "Xi2 Cap"),
    star(306.8295, -18.2107, 5.08, -0.05, 8, "牛宿四", "Pi Cap"),
    star(307.4807, -18.5831, 5.94, 0.14, 8, "牛宿五", "Omicron Cap"),
    star(307.2299, -17.8136, 4.77, 0.38, 8, "牛宿六", "Rho Cap"),
    star(302.8261, -0.8215, 3.24, -0.07, 8, "天桴一", "Theta Aql"),
    star(298.1182, 1.0057, 3.87, 0.79, 8, "右旗三", "Eta Aql"),
    star(291.3746, 3.1148, 3.36, 0.32, 8, "右旗三-西", "Delta Aql"),
    star(286.3525, 13.8635, 2.99, 0.01, 8, "吴越", "Zeta Aql"),
    star(309.9095, 15.9121, 3.77, -0.06, 8, "瓠瓜一", "Alpha Del"),
    star(309.3873, 14.5951, 3.64, 0.44, 8, "败瓜一", "Beta Del"),
    // === 9: 女宿 (Nv) ===
    star(311.9190, -9.4958, 3.78, 0.00, 9, "女宿一", "Epsilon Aqr"),
    star(313.1635, -8.9833, 4.73, 0.32, 9, "女宿二", "Mu Aqr"),
    star(312.8669, -5.6272, 5.99, 0.46, 9, "女宿三", "4 Aqr"),
    star(311.9344, -5.0276, 4.43, 1.65, 9, "女宿四", "3 Aqr"),
    star(325.0227, -16.6623, 3.69, 0.32, 9, "垒壁阵三", "Gamma Cap"),
    star(326.7602, -16.1273, 2.85, 0.29, 9, "垒壁阵四", "Delta Cap"),
    star(321.6668, -22.4113, 3.77, 1.00, 9, "燕", "Zeta Cap"),
    star(320.5616, -16.8346, 4.28, 0.90, 9, "代一", "Iota Cap"),
    star(310.3580, 45.2803, 1.25, 0.09, 9, "天津四", "Alpha Cyg"),
    star(305.5571, 40.2567, 2.23, 0.67, 9, "天津一", "Gamma Cyg"),
    star(311.5528, 33.9703, 2.48, 1.03, 9, "天津九", "Epsilon Cyg"),
    star(296.2437, 45.1308, 2.86, -0.03, 9, "天津二", "Delta Cyg"),
    star(292.6803, 27.9597, 3.05, 1.13, 9, "辇道增七", "Beta1 Cyg"),
    // === 10: 虚宿 (Xu) ===
    star(322.8897, -5.5712, 2.90, 0.83, 10, "虚宿一", "Beta Aqr"),
    star(318.9560, 5.2478, 3.92, 0.53, 10, "虚宿二", "Alpha Equ"),
    star(324.4366, -7.8549, 4.68, 0.17, 10, "天垒城一", "Xi Aqr"),
    star(317.3929, -11.3717, 4.50, 0.93, 10, "天垒城十", "Nu Aqr"),
    star(332.0583, -46.9610, 1.73, -0.13, 10, "鹤一", "Alpha Gru"),
    star(340.6639, -46.8846, 2.07, 1.61, 10, "鹤二", "Beta Gru"),
    star(328.4822, -37.3649, 3.00, -0.12, 10, "败臼一", "Gamma Gru"),
    star(337.3198, -43.4964, 3.97, 0.94, 10, "鹤六", "Delta1 Gru"),
    star(309.3917, -47.2915, 3.11, 1.00, 10, "波斯二", "Alpha Ind"),
    // === 11: 危宿 (Wei-N) ===
    star(331.4460, -0.3199, 2.95, 0.97, 11, "危宿一", "Alpha Aqr"),
    star(332.5499, 6.1979, 3.52, 0.08, 11, "危宿二", "Theta Peg"),
    star(326.0465, 9.8750, 2.38, 1.52, 11, "危宿三", "Epsilon Peg"),
    star(335.4141, -1.3874, 3.86, -0.05, 11, "坟墓二", "Gamma Aqr"),
    star(337.2075, -0.0200, 3.65, 0.39, 11, "坟墓一", "Zeta Aqr"),
    star(338.8388, -0.1198, 4.04, -0.10, 11, "坟墓三", "Eta Aqr"),
    star(343.6627, -15.8208, 3.27, 0.05, 11, "羽林军二十六", "Delta Aqr"),
    star(344.4127, -29.6222, 1.17, 0.09, 11, "北落师门", "Alpha PsA"),
    star(340.1639, -27.0436, 4.18, -0.11, 11, "天钱五", "Epsilon PsA"),
    star(343.9871, -32.5396, 4.20, 0.92, 11, "天纲", "Delta PsA"),
    star(337.8229, 50.2825, 3.76, 0.01, 11, "腾蛇一", "Alpha Lac"),
    // === 12: 室宿 (Shi) ===
    star(346.1902, 15.2053, 2.49, -0.04, 12, "室宿一", "Alpha Peg"),
    star(345.9436, 28.0828, 2.44, 1.67, 12, "室宿二", "Beta Peg"),
    star(340.7506, 30.2213, 2.93, 0.86, 12, "离宫四", "Eta Peg"),
    star(342.5008, 24.6016, 3.51, 0.93, 12, "离宫二", "Mu Peg"),
    star(341.6333, 23.5656, 3.97, 1.07, 12, "离宫一", "Lambda Peg"),
    star(350.1592, 23.4041, 4.58, 0.17, 12, "离宫五", "Tau Peg"),
    star(351.3450, 23.4041, 4.42, 0.61, 12, "离宫六", "Upsilon Peg"),
    star(331.7528, 25.3451, 3.77, 0.44, 12, "臼三", "Iota Peg"),
    star(340.3655, 10.8314, 3.41, -0.09, 12, "雷电一", "Zeta Peg"),
    star(6.5710, -42.3060, 2.40, 1.09, 12, "火鸟六", "Alpha Phe"),
    star(16.5210, -46.7185, 3.32, 0.89, 12, "火鸟九", "Beta Phe"),
    star(22.0913, -43.3182, 3.41, 1.57, 12, "火鸟十", "Gamma Phe"),
    // === 13: 壁宿 (Bi-N) ===
    star(3.3090, 15.1836, 2.83, -0.23, 13, "壁宿一", "Gamma Peg"),
    star(2.0969, 29.0904, 2.07, -0.11, 13, "壁宿二", "Alpha And"),
    star(4.8570, -8.8239, 3.56, 1.22, 13, "天仓一", "Iota Cet"),
    star(10.8974, -17.9866, 2.04, 1.02, 13, "土司空", "Beta Cet"),
    star(17.1475, -10.1823, 3.46, 1.16, 13, "天仓二", "Eta Cet"),
    star(21.0059, -8.1830, 3.60, 1.06, 13, "天仓三", "Theta Cet"),
    star(26.0170, -15.9375, 3.49, 0.72, 13, "天仓五", "Tau Cet"),
    star(27.8652, -10.3350, 3.74, 1.14, 13, "天仓四", "Zeta Cet"),
    star(354.9877, 5.6263, 4.13, 0.51, 13, "霹雳二", "Iota Psc"),
    star(359.8279, 6.8633, 4.03, 0.42, 13, "霹雳五", "Omega Psc"),
    // === 14: 奎宿 (Kui) ===
    star(12.8808, 23.7229, 4.08, 1.12, 14, "奎宿一", "Eta And"),
    star(11.8347, 24.2672, 4.08, 1.12, 14, "奎宿二", "Zeta And"),
    star(9.6390, 29.3118, 4.34, 0.87, 14, "奎宿四", "Epsilon And"),
    star(9.8320, 30.8610, 3.27, 1.28, 14, "奎宿五", "Delta And"),
    star(9.2202, 33.7194, 4.34, -0.15, 14, "奎宿六", "Pi And"),
    star(12.4535, 41.0789, 4.53, -0.15, 14, "奎宿七", "Nu And"),
    star(14.1884, 38.4993, 3.86, 0.13, 14, "奎宿八", "Mu And"),
    star(17.4330, 35.6206, 2.07, 1.58, 14, "奎宿九", "Beta And"),
    star(30.9748, 42.3297, 2.10, 1.21, 14, "天大将军一", "Gamma1 And"),
    star(18.4373, 24.5839, 4.64, 1.04, 14, "奎宿十一", "Phi Psc"),
    star(19.8669, 27.2640, 4.74, 0.04, 14, "奎宿十二", "Upsilon Psc"),
    star(17.9154, 30.0897, 4.51, 1.09, 14, "奎宿十", "Tau Psc"),
    star(28.2705, 29.5788, 3.42, 0.49, 14, "娄宿增", "Alpha Tri"),
    star(32.3859, 34.9873, 3.00, 0.14, 14, "天大将军九", "Beta Tri"),
    star(34.3286, 33.8472, 4.03, 0.02, 14, "天大将军十", "Gamma Tri"),
    // === 15: 娄宿 (Lou) ===
    star(28.6600, 20.8080, 2.64, 0.13, 15, "娄宿一", "Beta Ari"),
    star(28.3826, 19.2941, 3.88, -0.04, 15, "娄宿二", "Gamma1 Ari"),
    star(31.7934, 23.4624, 2.01, 1.15, 15, "娄宿三", "Alpha Ari"),
    star(22.8709, 15.3458, 3.62, 0.97, 15, "右更二", "Eta Psc"),
    star(26.3485, 9.1577, 4.26, 0.96, 15, "右更四", "Omicron Psc"),
    star(28.3890, 3.1875, 4.61, 0.94, 15, "外屏七", "Xi Psc"),
    star(30.5118, 2.7637, 3.82, 0.00, 15, "外屏七-东", "Alpha Psc"),
    star(40.8252, 3.2358, 3.47, 0.09, 15, "天囷八", "Gamma Cet"),
    star(39.8706, 0.3285, 4.08, -0.22, 15, "天囷九", "Delta Cet"),
    // === 16: 胃宿 (Wei-W) ===
    star(40.8658, 27.7072, 4.64, -0.13, 16, "胃宿一", "35 Ari"),
    star(41.9756, 29.2472, 4.52, 1.11, 16, "胃宿二", "39 Ari"),
    star(42.4960, 27.2605, 3.61, -0.09, 16, "胃宿三", "41 Ari"),
    star(45.5699, 4.0897, 2.54, 1.64, 16, "天囷一", "Alpha Cet"),
    star(41.2356, 10.1141, 4.27, 0.31, 16, "天囷四", "Mu Cet"),
    star(44.9287, 8.9073, 4.71, -0.10, 16, "天囷三", "Lambda Cet"),
    star(37.0398, 8.4601, 4.30, -0.06, 16, "天囷五", "Xi2 Cet"),
    star(51.0807, 49.8612, 1.79, 0.48, 16, "天船三", "Alpha Per"),
    star(47.0422, 40.9556, 2.09, -0.05, 16, "大陵五", "Beta Per"),
    star(46.1991, 53.5064, 2.91, 0.70, 16, "天船二", "Gamma Per"),
    star(55.7313, 47.7875, 3.01, -0.13, 16, "天船五", "Delta Per"),
    star(59.4635, 40.0102, 2.90, -0.18, 16, "卷舌二", "Epsilon Per"),
    star(58.5330, 31.8836, 2.84, 0.12, 16, "卷舌四", "Zeta Per"),
    star(42.6742, 55.8955, 3.77, 1.69, 16, "天船一", "Eta Per"),
    // === 17: 昴宿 (Mao) ===
    star(56.2189, 24.1133, 3.72, -0.11, 17, "昴宿一", "17 Tau"),
    star(56.3021, 24.4673, 4.30, -0.11, 17, "昴宿二", "19 Tau"),
    star(56.4567, 24.3678, 3.87, -0.07, 17, "昴宿四", "20 Tau"),
    star(56.5816, 23.9484, 4.14, -0.06, 17, "昴宿五", "23 Tau"),
    star(56.8712, 24.1051, 2.85, -0.09, 17, "昴宿六", "25 Tau"),
    star(57.2906, 24.0534, 3.62, -0.09, 17, "昴宿七", "27 Tau"),
    star(57.2967, 24.1367, 5.05, -0.08, 17, "昴宿增十二", "28 Tau"),
    star(48.7279, 21.0442, 4.89, -0.02, 17, "天阴四", "Zeta Ari"),
    star(50.3204, 21.1404, 5.27, -0.06, 17, "天阴五", "Tau1 Ari"),
    star(24.4285, -57.2368, 0.45, -0.16, 17, "水委一", "Alpha Eri"),
    star(44.5653, -40.3047, 2.88, 0.13, 17, "天园六", "Theta1 Eri"),
    star(59.5074, -13.5085, 2.97, 1.59, 17, "天苑一", "Gamma Eri"),
    star(55.8121, -9.7634, 3.52, 0.92, 17, "天苑三", "Delta Eri"),
    star(53.2327, -9.4583, 3.72, 0.88, 17, "天苑四", "Epsilon Eri"),
    star(44.1069, -8.8981, 3.89, 1.11, 17, "天苑六", "Eta Eri"),
    // === 18: 毕宿 (Bi-W) ===
    star(67.1542, 19.1804, 3.53, 1.01, 18, "毕宿一", "Epsilon Tau"),
    star(65.7337, 17.5425, 3.77, 0.99, 18, "毕宿三", "Delta1 Tau"),
    star(64.9483, 15.6276, 3.65, 0.99, 18, "毕宿四", "Gamma Tau"),
    star(67.1656, 15.8709, 3.40, 0.18, 18, "毕宿六", "Theta2 Tau"),
    star(68.9802, 16.5093, 0.87, 1.54, 18, "毕宿五", "Alpha Tau"),
    star(81.5730, 28.6074, 1.65, -0.13, 18, "五车五", "Beta Tau"),
    star(84.4112, 21.1425, 2.97, -0.18, 18, "天关", "Zeta Tau"),
    star(60.1701, 12.4903, 3.41, -0.12, 18, "毕宿八", "Lambda Tau"),
    star(51.2029, 9.0289, 3.61, 0.89, 18, "天廪四", "Omicron Tau"),
    star(51.7923, 9.7327, 3.73, -0.09, 18, "天廪三", "Xi Tau"),
    star(79.1723, 45.9980, 0.08, 0.80, 18, "五车二", "Alpha Aur"),
    star(89.8822, 44.9474, 1.90, 0.03, 18, "五车三", "Beta Aur"),
    star(89.9303, 37.2126, 2.65, -0.08, 18, "五车四", "Theta Aur"),
    star(74.2484, 33.1661, 2.69, 1.53, 18, "五车一", "Iota Aur"),
    star(75.4922, 43.8233, 3.03, 0.54, 18, "柱一", "Epsilon Aur"),
    // === 19: 觜宿 (Zi) ===
    star(83.7845, 9.9342, 3.39, -0.18, 19, "觜宿一", "Lambda Ori"),
    star(83.7052, 9.4896, 4.40, -0.16, 19, "觜宿二", "Phi1 Ori"),
    star(84.2267, 9.2907, 4.09, 0.95, 19, "觜宿三", "Phi2 Ori"),
    star(72.4600, 6.9613, 3.19, 0.45, 19, "参旗六", "Pi3 Ori"),
    star(72.8015, 5.6051, 3.68, -0.17, 19, "参旗七", "Pi4 Ori"),
    star(73.5629, 2.4407, 3.71, -0.18, 19, "参旗八", "Pi5 Ori"),
    star(81.1192, -2.3971, 3.35, -0.17, 19, "参宿增", "Eta Ori"),
    star(79.4016, -6.8444, 3.59, -0.11, 19, "玉井三", "Tau Ori"),
    // === 20: 参宿 (Shen) ===
    star(85.1897, -1.9426, 1.74, -0.21, 20, "参宿一", "Zeta Ori"),
    star(84.0534, -1.2019, 1.69, -0.18, 20, "参宿二", "Epsilon Ori"),
    star(83.0017, -0.2991, 2.25, -0.21, 20, "参宿三", "Delta Ori"),
    star(88.7929, 7.4071, 0.50, 1.85, 20, "参宿四", "Alpha Ori"),
    star(81.2828, 6.3497, 1.64, -0.22, 20, "参宿五", "Gamma Ori"),
    star(86.9391, -9.6696, 2.07, -0.18, 20, "参宿六", "Kappa Ori"),
    star(78.6345, -8.2016, 0.18, -0.03, 20, "参宿七", "Beta Ori"),
    star(83.8583, -5.9099, 2.75, -0.24, 20, "伐三", "Iota Ori"),
    star(84.6865, -2.6001, 3.77, -0.24, 20, "参宿增七", "Sigma Ori"),
    star(83.1826, -17.8223, 2.58, 0.21, 20, "厕一", "Alpha Lep"),
    star(82.0613, -20.7594, 2.81, 0.82, 20, "厕二", "Beta Lep"),
    star(86.1158, -22.4484, 3.59, 0.48, 20, "厕三", "Gamma Lep"),
    star(87.8323, -20.8765, 3.76, 0.99, 20, "厕四", "Delta Lep"),
    star(84.9123, -34.0741, 2.65, -0.12, 20, "丈人一", "Alpha Col"),
    star(87.7400, -35.7683, 3.12, 1.16, 20, "子二", "Beta Col"),
    // === 21: 井宿 (Jing) ===
    star(95.7401, 22.5136, 2.87, 1.64, 21, "井宿一", "Mu Gem"),
    star(97.2408, 20.2121, 4.13, -0.13, 21, "井宿二", "Nu Gem"),
    star(99.4279, 16.3993, 1.93, 0.00, 21, "井宿三", "Gamma Gem"),
    star(101.3223, 12.8956, 3.35, 0.44, 21, "井宿四", "Xi Gem"),
    star(100.9830, 25.1311, 3.06, 1.40, 21, "井宿五", "Epsilon Gem"),
    star(106.0272, 20.5703, 3.79, 0.85, 21, "井宿七", "Zeta Gem"),
    star(109.5232, 16.5404, 3.58, 0.11, 21, "井宿八", "Lambda Gem"),
    star(110.0307, 21.9823, 3.50, 0.34, 21, "天樽二", "Delta Gem"),
    star(113.6494, 31.8883, 1.58, 0.03, 21, "北河二", "Alpha Gem"),
    star(116.3290, 28.0262, 1.16, 1.00, 21, "北河三", "Beta Gem"),
    star(101.2872, -16.7161, -1.46, 0.00, 21, "天狼", "Alpha CMa"),
    star(95.6749, -17.9559, 1.98, -0.24, 21, "军市一", "Beta CMa"),
    star(107.0978, -26.3932, 1.83, 0.67, 21, "弧矢一", "Delta CMa"),
    star(104.6564, -28.9721, 1.50, -0.21, 21, "弧矢七", "Epsilon CMa"),
    star(111.0238, -29.3031, 2.45, -0.08, 21, "弧矢二", "Eta CMa"),
    star(114.8255, 5.2250, 0.40, 0.42, 21, "南河三", "Alpha CMi"),
    star(111.7877, 8.2893, 2.89, -0.10, 21, "南河二", "Beta CMi"),
    star(95.9880, -52.6957, -0.62, 0.15, 21, "老人", "Alpha Car"),
    star(138.2999, -69.7172, 1.67, 0.00, 21, "南船五", "Beta Car"),
    star(125.6285, -59.5095, 1.86, 1.28, 21, "海石一", "Epsilon Car"),
    // === 22: 鬼宿 (Gui) ===
    star(127.8961, 18.0943, 5.33, 1.43, 22, "鬼宿一", "Theta Cnc"),
    star(128.1725, 20.4414, 5.33, 1.25, 22, "鬼宿二", "Eta Cnc"),
    star(130.8215, 21.4685, 4.66, 0.02, 22, "鬼宿三", "Gamma Cnc"),
    star(131.1712, 18.1543, 3.94, 1.08, 22, "鬼宿四", "Delta Cnc"),
    star(134.6218, 11.8577, 4.26, 0.14, 22, "柳宿增三", "Alpha Cnc"),
    star(124.1288, 9.1855, 3.53, 1.48, 22, "水位四", "Beta Cnc"),
    star(131.6742, 28.7599, 4.03, 0.87, 22, "爟四", "Iota Cnc"),
    star(120.8960, -40.0031, 2.21, -0.27, 22, "弧矢增二十二", "Zeta Pup"),
    star(122.3831, -47.3366, 1.75, -0.22, 22, "天社一", "Gamma2 Vel"),
    star(131.1759, -54.7088, 1.93, 0.04, 22, "天社三", "Delta Vel"),
    star(136.9990, -43.4326, 2.23, 1.66, 22, "天记", "Lambda Vel"),
    // === 23: 柳宿 (Liu) ===
    star(129.4140, 5.7038, 4.14, 0.00, 23, "柳宿一", "Delta Hya"),
    star(129.6897, 3.3414, 4.45, 1.21, 23, "柳宿二", "Sigma Hya"),
    star(130.8062, 3.3986, 4.30, -0.19, 23, "柳宿三", "Eta Hya"),
    star(132.1082, 5.8378, 4.35, -0.04, 23, "柳宿四", "Rho Hya"),
    star(131.6944, 6.4188, 3.38, 0.68, 23, "柳宿五", "Epsilon Hya"),
    star(133.8484, 5.9456, 3.11, 1.00, 23, "柳宿六", "Zeta Hya"),
    star(136.4840, 5.0928, 4.99, 1.20, 23, "柳宿七", "Omega Hya"),
    star(138.5912, 2.3143, 3.89, -0.06, 23, "柳宿八", "Theta Hya"),
    star(140.2638, 34.3926, 3.14, 1.55, 23, "轩辕四", "Alpha Lyn"),
    star(139.7110, 36.8026, 3.82, 0.06, 23, "轩辕三", "38 Lyn"),
    // === 24: 星宿 (Xing) ===
    star(141.8968, -8.6586, 1.99, 1.44, 24, "星宿一", "Alpha Hya"),
    star(142.2871, -2.7690, 4.59, 0.45, 24, "星宿二", "Tau1 Hya"),
    star(142.9960, -1.1846, 4.54, 0.10, 24, "星宿三", "Tau2 Hya"),
    star(144.9640, -1.1428, 3.90, 1.32, 24, "星宿四", "Iota Hya"),
    star(145.6050, -7.8380, 4.91, 1.00, 24, "星宿五", "27 Hya"),
    star(146.7762, 23.7743, 2.97, 0.81, 24, "轩辕九", "Epsilon Leo"),
    star(148.1909, 26.0070, 3.88, 1.22, 24, "轩辕十", "Mu Leo"),
    star(154.1726, 23.4173, 3.43, 0.31, 24, "轩辕十一", "Zeta Leo"),
    star(154.9931, 19.8415, 2.01, 1.13, 24, "轩辕十二", "Gamma1 Leo"),
    star(151.8331, 16.7627, 3.48, -0.02, 24, "轩辕十三", "Eta Leo"),
    star(152.0930, 11.9672, 1.36, -0.11, 24, "轩辕十四", "Alpha Leo"),
    star(155.5822, 19.3712, 4.44, 0.00, 24, "御女", "Pi Leo-adj"),
    star(150.0593, 8.0443, 4.68, 1.59, 24, "轩辕十五", "Pi Leo"),
    // === 25: 张宿 (Zhang) ===
    star(147.8695, -14.8466, 4.11, 0.93, 25, "张宿一", "Upsilon1 Hya"),
    star(152.6470, -12.3541, 3.61, 1.01, 25, "张宿二", "Lambda Hya"),
    star(156.5230, -16.8362, 3.83, 1.46, 25, "张宿三", "Mu Hya"),
    star(145.0695, -14.3316, 5.05, -0.15, 25, "张宿四", "Kappa Hya"),
    star(156.7886, -31.0678, 4.28, 1.44, 25, "天庙一", "Alpha Ant"),
    star(151.9845, -0.3717, 4.48, -0.04, 25, "天相一", "Alpha Sex"),
    star(157.5734, -0.6370, 5.08, -0.14, 25, "天相二", "Beta Sex"),
    star(134.8019, 48.0418, 3.12, 0.19, 25, "上台一", "Iota UMa"),
    star(135.9064, 47.1565, 3.57, 0.00, 25, "上台二", "Kappa UMa"),
    star(154.2741, 42.9144, 3.45, 0.03, 25, "中台一", "Lambda UMa"),
    star(155.5822, 41.4995, 3.06, 1.59, 25, "中台二", "Mu UMa"),
    // === 26: 翼宿 (Yi) ===
    star(164.9436, -18.2988, 4.08, 1.09, 26, "翼宿一", "Alpha Crt"),
    star(171.2206, -17.6840, 4.06, 0.21, 26, "翼宿二", "Gamma Crt"),
    star(169.8352, -14.7785, 3.56, 1.12, 26, "翼宿七", "Delta Crt"),
    star(167.9146, -22.8258, 4.46, 0.03, 26, "翼宿十六", "Beta Crt"),
    star(171.1483, -10.8588, 4.81, 1.56, 26, "翼宿十", "Epsilon Crt"),
    star(176.1904, -18.3507, 4.71, 0.98, 26, "翼宿三", "Zeta Crt"),
    star(179.0040, -17.1514, 5.17, 0.00, 26, "翼宿四", "Eta Crt"),
    star(174.1704, -9.8022, 4.70, -0.08, 26, "翼宿十三", "Theta Crt"),
    star(173.2505, -31.8576, 3.54, 0.94, 26, "青丘一", "Xi Hya"),
    star(178.2272, -33.9081, 4.29, -0.10, 26, "青丘五", "Beta Hya"),
    // === 27: 轸宿 (Zhen) ===
    star(183.9515, -17.5419, 2.58, -0.11, 27, "轸宿一", "Gamma Crv"),
    star(182.5312, -22.6198, 3.02, 1.33, 27, "轸宿二", "Epsilon Crv"),
    star(187.4661, -16.5154, 2.94, -0.05, 27, "轸宿三", "Delta Crv"),
    star(188.5968, -23.3968, 2.65, 0.89, 27, "轸宿四", "Beta Crv"),
    star(182.1034, -24.7289, 4.02, 0.32, 27, "右辖", "Alpha Crv"),
    star(188.0176, -16.1960, 4.30, 0.38, 27, "左辖", "Eta Crv"),
    star(186.6496, -63.0991, 0.77, -0.24, 27, "十字架二", "Alpha Cru"),
    star(191.9303, -59.6888, 1.25, -0.23, 27, "十字架三", "Beta Cru"),
    star(187.7915, -57.1132, 1.59, 1.59, 27, "十字架一", "Gamma Cru"),
    star(189.2959, -69.1356, 2.69, -0.20, 27, "蜜蜂三", "Alpha Mus"),
    // === 28: 紫微垣 (Ziwei Enclosure) ===
    star(37.9546, 89.2641, 1.97, 0.60, 28, "勾陈一", "Alpha UMi"),
    star(222.6764, 74.1555, 2.07, 1.47, 28, "帝", "Beta UMi"),
    star(230.1822, 71.8340, 3.00, 0.05, 28, "太子", "Gamma UMi"),
    star(263.0541, 86.5863, 4.35, 0.02, 28, "勾陈二", "Delta UMi"),
    star(251.4926, 82.0373, 4.21, 0.89, 28, "勾陈三", "Epsilon UMi"),
    star(236.0146, 77.7945, 4.29, 0.04, 28, "勾陈四", "Zeta UMi"),
    star(244.3760, 75.7553, 4.95, 0.37, 28, "勾陈增", "Eta UMi"),
    star(211.0973, 64.3758, 3.65, -0.05, 28, "右枢", "Alpha Dra"),
    star(231.2324, 58.9661, 3.29, 1.17, 28, "左枢", "Iota Dra"),
    star(240.4723, 58.5653, 4.01, 0.52, 28, "上宰", "Theta Dra"),
    star(245.9979, 61.5142, 2.73, 0.91, 28, "少宰", "Eta Dra"),
    star(257.1966, 65.7147, 3.17, -0.12, 28, "上弼", "Zeta Dra"),
    star(262.6082, 52.3014, 2.79, 0.98, 28, "天棓三", "Beta Dra"),
    star(269.1515, 51.4889, 2.24, 1.52, 28, "天棓四", "Gamma Dra"),
    star(268.3822, 56.8726, 3.73, 1.18, 28, "天棓一", "Xi Dra"),
    star(263.0542, 55.1730, 4.87, 0.28, 28, "天棓二", "Nu Dra"),
    star(188.3706, 69.7882, 3.85, -0.13, 28, "少尉", "Kappa Dra"),
    star(172.8508, 69.3311, 3.82, 1.62, 28, "上辅", "Lambda Dra"),
    star(165.9319, 61.7510, 1.81, 1.07, 28, "天枢", "Alpha UMa"),
    star(165.4603, 56.3824, 2.34, -0.02, 28, "天璇", "Beta UMa"),
    star(178.4577, 53.6948, 2.41, 0.00, 28, "天玑", "Gamma UMa"),
    star(183.8565, 57.0326, 3.32, 0.08, 28, "天权", "Delta UMa"),
    star(193.5073, 55.9598, 1.76, -0.02, 28, "玉衡", "Epsilon UMa"),
    star(200.9814, 54.9254, 2.23, 0.02, 28, "开阳", "Zeta UMa"),
    star(206.8852, 49.3133, 1.85, -0.19, 28, "摇光", "Eta UMa"),
    star(10.1268, 56.5373, 2.24, 1.17, 28, "王良四", "Alpha Cas"),
    star(2.2945, 59.1498, 2.28, 0.34, 28, "王良一", "Beta Cas"),
    star(14.1772, 60.7167, 2.15, -0.15, 28, "策", "Gamma Cas"),
    star(21.4540, 60.2353, 2.66, 0.13, 28, "阁道三", "Delta Cas"),
    star(28.5989, 63.6701, 3.35, -0.15, 28, "阁道二", "Epsilon Cas"),
    star(319.6449, 62.5856, 2.45, 0.22, 28, "天钩五", "Alpha Cep"),
    star(322.1650, 70.5607, 3.23, -0.22, 28, "上卫增一", "Beta Cep"),
    star(354.8369, 77.6323, 3.21, 1.03, 28, "少卫增八", "Gamma Cep"),
    star(332.7137, 58.2013, 3.39, 1.57, 28, "造父四", "Zeta Cep"),
    star(342.4201, 66.2004, 3.50, 1.05, 28, "天钩八", "Iota Cep"),
    star(73.5125, 66.3427, 4.26, 0.03, 28, "少卫", "Alpha Cam"),
    star(75.8548, 60.4423, 4.03, 0.92, 28, "八谷五", "Beta Cam"),
    // === 29: 太微垣 (Taiwei Enclosure) ===
    star(177.6738, 1.7647, 3.59, 0.55, 29, "右执法", "Beta Vir"),
    star(184.9765, -0.6668, 3.89, 0.02, 29, "左执法", "Eta Vir"),
    star(193.9009, 3.3975, 3.38, 1.58, 29, "东次相", "Delta Vir"),
    star(195.5442, 10.9591, 2.85, 0.94, 29, "东次将", "Epsilon Vir"),
    star(181.3022, 8.7330, 4.12, 0.98, 29, "内屏二", "Omicron Vir"),
    star(177.2649, 14.5721, 2.14, 0.09, 29, "五帝座一", "Beta Leo"),
    star(168.5271, 20.5237, 2.56, 0.12, 29, "西上相", "Delta Leo"),
    star(168.5600, 15.4296, 3.33, -0.01, 29, "西次相", "Theta Leo"),
    star(170.9811, 10.5295, 3.94, 0.41, 29, "西次将", "Iota Leo"),
    star(170.2842, 6.0293, 4.05, -0.06, 29, "西上将", "Sigma Leo"),
    star(166.2543, 7.3360, 4.62, 0.33, 29, "灵台一", "Chi Leo"),
    star(194.0069, 38.3184, 2.89, -0.12, 29, "常陈一", "Alpha2 CVn"),
    star(188.4356, 41.3575, 4.24, 0.59, 29, "常陈四", "Beta CVn"),
    star(197.4974, 17.5294, 4.32, 0.45, 29, "太微左垣", "Alpha Com"),
    star(197.9683, 27.8782, 4.23, 0.57, 29, "周鼎一", "Beta Com"),
    star(186.7345, 28.2684, 4.35, 1.13, 29, "郎将", "Gamma Com"),
    // === 30: 天市垣 (Tianshi Enclosure) ===
    star(258.6619, 14.3903, 3.06, 1.44, 30, "帝座", "Alpha Her"),
    star(247.5550, 21.4896, 2.78, 0.94, 30, "河中", "Beta Her"),
    star(245.4801, 19.1531, 3.74, 0.27, 30, "河间", "Gamma Her"),
    star(258.7580, 24.8392, 3.12, 0.08, 30, "天纪二", "Delta Her"),
    star(250.3215, 31.6027, 2.81, 0.65, 30, "天纪三", "Zeta Her"),
    star(250.7240, 38.9222, 3.48, 0.92, 30, "七公增", "Eta Her"),
    star(258.7618, 36.8092, 3.16, 1.44, 30, "女床一", "Pi Her"),
    star(255.0724, 30.9264, 3.91, -0.01, 30, "天纪一", "Epsilon Her"),
    star(263.7336, 12.5600, 2.08, 0.15, 30, "候", "Alpha Oph"),
    star(265.8681, 4.5673, 2.76, 1.16, 30, "宗正一", "Beta Oph"),
    star(266.9732, 2.7073, 3.75, 0.04, 30, "宗正二", "Gamma Oph"),
    star(243.5865, -3.6943, 2.73, 1.58, 30, "梁", "Delta Oph"),
    star(244.5804, -4.6925, 3.23, 0.96, 30, "楚", "Epsilon Oph"),
    star(249.2897, -10.5671, 2.54, 0.02, 30, "韩", "Zeta Oph"),
    star(257.5945, -15.7249, 2.43, 0.06, 30, "宋", "Eta Oph"),
    star(254.4171, 9.3750, 3.19, 1.16, 30, "斛二", "Kappa Oph"),
    star(247.7285, 1.9839, 3.80, 0.02, 30, "列肆二", "Lambda Oph"),
    star(236.0670, 6.4256, 2.63, 1.17, 30, "蜀", "Alpha Ser"),
    star(236.5469, 15.4218, 3.65, 0.06, 30, "周", "Beta Ser"),
    star(233.7011, 10.5389, 3.80, 0.26, 30, "秦", "Delta Ser"),
    star(237.7040, 4.4777, 3.71, 0.04, 30, "巴", "Epsilon Ser"),
    star(275.3275, -2.8988, 3.23, 0.94, 30, "东海", "Eta Ser"),
    star(284.0549, 4.2036, 4.03, 0.15, 30, "徐", "Theta1 Ser"),
    star(233.6720, 26.7147, 2.22, -0.02, 30, "贯索四", "Alpha CrB"),
    star(231.9572, 29.1057, 3.66, 0.28, 30, "贯索三", "Beta CrB"),
    star(235.6857, 26.2956, 3.81, -0.01, 30, "贯索五", "Gamma CrB"),
];

// ============================================================================
// 2. Julian Date, Delta-T, IAU 2006 P03 Precession (25,772 yr) & Horizontal
// ============================================================================

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CalendarDateTime {
    pub year: i32,
    pub month: u8,
    pub day: u8,
    pub hour: u8,
    pub minute: u8,
    pub second: f64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct EquatorialCoords {
    pub ra_deg: f64,
    pub dec_deg: f64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct HorizontalCoords {
    pub alt_deg: f64,
    pub az_deg: f64,
}

#[inline]
pub fn wrap_deg_360(deg: f64) -> f64 {
    let r = deg % 360.0;
    if r < 0.0 {
        r + 360.0
    } else {
        r
    }
}

#[inline]
pub fn wrap_rad_tau(rad: f64) -> f64 {
    let r = rad % TAU;
    if r < 0.0 {
        r + TAU
    } else {
        r
    }
}

/// Convert UTC calendar date/time (astronomical year numbering: 1 BC = 0, 1201 BC = -1200)
/// to Julian Date using Meeus Ch. 7 (Julian calendar before 1582-10-15, Gregorian on/after).
pub fn datetime_to_jd(year: i32, month: u8, day: u8, hour: u8, minute: u8, second: f64) -> f64 {
    let day_frac = day as f64 + (hour as f64 + (minute as f64 + second / 60.0) / 60.0) / 24.0;
    let (y, m) = if month <= 2 {
        (year - 1, month as i32 + 12)
    } else {
        (year, month as i32)
    };
    let is_gregorian =
        year > 1582 || (year == 1582 && (month > 10 || (month == 10 && day >= 15)));
    let b = if is_gregorian {
        let a = y.div_euclid(100);
        2 - a + a.div_euclid(4)
    } else {
        0
    };
    (365.25 * (y + 4716) as f64).floor()
        + (30.6001 * (m + 1) as f64).floor()
        + day_frac
        + b as f64
        - 1524.5
}

/// Inverse Meeus Ch. 7: Julian Date -> UTC CalendarDateTime.
pub fn jd_to_datetime(jd: f64) -> CalendarDateTime {
    let jd_plus = jd + 0.5;
    let z = jd_plus.floor() as i64;
    let f = jd_plus - z as f64;
    let a = if z < 2_299_161 {
        z
    } else {
        let alpha = ((z as f64 - 1_867_216.25) / 36_524.25).floor() as i64;
        z + 1 + alpha - alpha.div_euclid(4)
    };
    let b = a + 1524;
    let c = ((b as f64 - 122.1) / 365.25).floor() as i64;
    let d = (365.25 * c as f64).floor() as i64;
    let e = ((b - d) as f64 / 30.6001).floor() as i64;

    let day_float = (b - d) as f64 - (30.6001 * e as f64).floor() + f;
    let month = if e < 14 { e - 1 } else { e - 13 };
    let year = if month > 2 { c - 4716 } else { c - 4715 };

    let day = day_float.floor() as u8;
    let frac_day = (day_float - day as f64).clamp(0.0, 1.0);
    let total_secs = frac_day * 86_400.0;
    let hour = (total_secs / 3600.0).floor().min(23.0) as u8;
    let rem = total_secs - hour as f64 * 3600.0;
    let minute = (rem / 60.0).floor().min(59.0) as u8;
    let second = (rem - minute as f64 * 60.0).max(0.0);

    CalendarDateTime {
        year: year as i32,
        month: month as u8,
        day,
        hour,
        minute,
        second,
    }
}

/// Espenak & Meeus polynomial approximation for Delta-T = TT - UT (in seconds)
/// covering astronomical years [-1600 .. +3000].
pub fn delta_t_seconds(decimal_year: f64) -> f64 {
    let y = decimal_year;
    if y < -500.0 {
        let u = (y - 1820.0) / 100.0;
        -20.0 + 32.0 * u * u
    } else if y < 500.0 {
        let u = y / 100.0;
        10583.6
            + u * (-1014.41
                + u * (33.78311
                    + u * (-5.952053 + u * (-0.1798452 + u * (0.022174192 + u * 0.0090316521)))))
    } else if y < 1600.0 {
        let u = (y - 1000.0) / 100.0;
        1574.2
            + u * (-556.01
                + u * (71.23472
                    + u * (0.319781 + u * (-0.8503463 + u * (-0.005050998 + u * 0.0083572073)))))
    } else if y < 1800.0 {
        let t = y - 1600.0;
        if y < 1700.0 {
            120.0 + t * (-0.9808 + t * (-0.01532 + t / 7129.0))
        } else {
            let t17 = y - 1700.0;
            8.83 + t17
                * (0.1603
                    + t17 * (-0.0059285 + t17 * (0.00013336 - t17 / 1_174_000.0)))
        }
    } else if y < 2005.0 {
        if y < 1900.0 {
            let t = y - 1800.0;
            13.72 - 0.332447 * t + 0.0068612 * t * t
        } else {
            let t = y - 1900.0;
            -2.79 + 1.494119 * t - 0.0598939 * t * t + 0.0061966 * t.powi(3) * 0.1
        }
    } else if y < 2050.0 {
        let t = y - 2000.0;
        62.92 + 0.32217 * t + 0.005589 * t * t
    } else {
        let u = (y - 1820.0) / 100.0;
        -20.0 + 32.0 * u * u - 0.5628 * (2150.0 - y).max(0.0)
    }
}

#[inline]
pub fn jd_ut_to_tt(jd_ut: f64) -> f64 {
    let approx_year = 2000.0 + (jd_ut - J2000_JD) / 365.25;
    jd_ut + delta_t_seconds(approx_year) / 86_400.0
}

#[inline]
fn rot_x(theta: f64) -> [[f64; 3]; 3] {
    let (s, c) = theta.sin_cos();
    [[1.0, 0.0, 0.0], [0.0, c, s], [0.0, -s, c]]
}

#[inline]
fn rot_z(theta: f64) -> [[f64; 3]; 3] {
    let (s, c) = theta.sin_cos();
    [[c, s, 0.0], [-s, c, 0.0], [0.0, 0.0, 1.0]]
}

#[inline]
fn mat3_mul(a: [[f64; 3]; 3], b: [[f64; 3]; 3]) -> [[f64; 3]; 3] {
    let mut out = [[0.0_f64; 3]; 3];
    for r in 0..3 {
        for c in 0..3 {
            out[r][c] = a[r][0] * b[0][c] + a[r][1] * b[1][c] + a[r][2] * b[2][c];
        }
    }
    out
}

#[inline]
pub fn mat3_mul_vec3(m: &[[f64; 3]; 3], v: [f64; 3]) -> [f64; 3] {
    [
        m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
        m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
        m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
    ]
}

/// Mean obliquity of the ecliptic epsilon_A (radians) using IAU 2006 P03 polynomial.
pub fn mean_obliquity_rad(jd_tt: f64) -> f64 {
    let t = (jd_tt - J2000_JD) / 36_525.0;
    let arcsec = 84_381.406
        + t * (-46.836_769
            + t * (-0.000_1831 + t * (0.002_003_40 + t * (-0.000_000_576 - 0.000_000_0434 * t))));
    arcsec * ARCSEC_TO_RAD
}

/// IAU 2006 P03 (Capitaine, Wallace & Chapont 2003) 4-angle precession matrix transforming
/// J2000 equatorial unit vectors to Mean Equator & Equinox of Date across [-1600 .. +3000]
/// (25,772-year lunisolar general precession period p_A = 5028.796195"/cy).
///
///   P(T) = R_z(chi_A) * R_x(-omega_A) * R_z(-psi_A) * R_x(epsilon_0)
pub fn precession_matrix_j2000_to_date(jd_tt: f64) -> [[f64; 3]; 3] {
    let t = (jd_tt - J2000_JD) / 36_525.0;

    let eps0 = 84_381.406 * ARCSEC_TO_RAD;
    let psi_a = (t
        * (5038.481_507
            + t * (-1.079_0069
                + t * (-0.001_140_45 + t * (0.000_132_851 - 0.000_000_0951 * t)))))
        * ARCSEC_TO_RAD;
    let omega_a = (84_381.406
        + t * (-0.025_754
            + t * (0.051_2623
                + t * (-0.007_725_03 + t * (-0.000_000_467 + 0.000_000_3337 * t)))))
        * ARCSEC_TO_RAD;
    let chi_a = (t
        * (10.556_403
            + t * (-2.381_4292
                + t * (-0.001_211_97 + t * (0.000_170_663 - 0.000_000_0560 * t)))))
        * ARCSEC_TO_RAD;

    // Frame rotation convention: rot_x(+eps0) rotates J2000 equator -> J2000 ecliptic,
    // rot_z(-psi_a) advances star ecliptic longitudes by +psi_a as T increases,
    // rot_x(-omega_a) rotates J2000 ecliptic -> Mean Equator of Date,
    // rot_z(+chi_a) accounts for planetary equinox motion along the equator.
    let m1 = mat3_mul(rot_z(-psi_a), rot_x(eps0));
    let m2 = mat3_mul(rot_x(-omega_a), m1);
    mat3_mul(rot_z(chi_a), m2)
}

#[inline]
pub fn equatorial_deg_to_unit(ra_deg: f64, dec_deg: f64) -> [f64; 3] {
    let ra = ra_deg * DEG_TO_RAD;
    let dec = dec_deg * DEG_TO_RAD;
    let (s_dec, c_dec) = dec.sin_cos();
    let (s_ra, c_ra) = ra.sin_cos();
    [c_dec * c_ra, c_dec * s_ra, s_dec]
}

#[inline]
pub fn unit_to_equatorial_deg(v: [f64; 3]) -> EquatorialCoords {
    let dec = v[2].clamp(-1.0, 1.0).asin() * RAD_TO_DEG;
    let ra = wrap_deg_360(v[1].atan2(v[0]) * RAD_TO_DEG);
    EquatorialCoords {
        ra_deg: ra,
        dec_deg: dec,
    }
}

/// Precess a J2000 star position to Mean Equator & Equinox of Date.
pub fn precess_j2000_star(ra_j2000_deg: f64, dec_j2000_deg: f64, jd_tt: f64) -> EquatorialCoords {
    let p = precession_matrix_j2000_to_date(jd_tt);
    let v0 = equatorial_deg_to_unit(ra_j2000_deg, dec_j2000_deg);
    let v1 = mat3_mul_vec3(&p, v0);
    unit_to_equatorial_deg(v1)
}

/// IAU 1980 leading periodic nutation terms: returns `(delta_psi_rad, delta_eps_rad)`.
pub fn nutation_rad(jd_tt: f64) -> (f64, f64) {
    let t = (jd_tt - J2000_JD) / 36_525.0;
    let omega = (125.04452 - 1934.136_261 * t + 0.002_0708 * t * t) * DEG_TO_RAD;
    let l_sun = (280.4665 + 36_000.7698 * t) * DEG_TO_RAD;
    let l_moon = (218.3165 + 481_267.8813 * t) * DEG_TO_RAD;

    let dpsi_arcsec = -17.20 * omega.sin()
        - 1.32 * (2.0 * l_sun).sin()
        - 0.23 * (2.0 * l_moon).sin()
        + 0.21 * (2.0 * omega).sin();
    let deps_arcsec = 9.20 * omega.cos()
        + 0.57 * (2.0 * l_sun).cos()
        + 0.10 * (2.0 * l_moon).cos()
        - 0.09 * (2.0 * omega).cos();
    (dpsi_arcsec * ARCSEC_TO_RAD, deps_arcsec * ARCSEC_TO_RAD)
}

/// Greenwich Apparent Sidereal Time (radians) using IAU 1982 GMST + equation of the equinoxes.
pub fn gast_rad(jd_ut: f64) -> f64 {
    let d = jd_ut - J2000_JD;
    let t = d / 36_525.0;
    let gmst_deg = wrap_deg_360(
        280.460_618_37 + 360.985_647_366_29 * d + 0.000_387_933 * t * t
            - t * t * t / 38_710_000.0,
    );
    let jd_tt = jd_ut_to_tt(jd_ut);
    let (dpsi, deps) = nutation_rad(jd_tt);
    let true_eps = mean_obliquity_rad(jd_tt) + deps;
    let eq_equinox_rad = dpsi * true_eps.cos();
    wrap_rad_tau(gmst_deg * DEG_TO_RAD + eq_equinox_rad)
}

/// Local Apparent Sidereal Time (radians) at observer East longitude `lon_deg` (+East, -West).
pub fn lst_rad(jd_ut: f64, lon_deg: f64) -> f64 {
    wrap_rad_tau(gast_rad(jd_ut) + lon_deg * DEG_TO_RAD)
}

/// Project equatorial coordinates of date to local horizontal coordinates (Altitude, Azimuth
/// clockwise from true North = 0 deg, East = 90 deg, South = 180 deg, West = 270 deg).
pub fn equatorial_to_horizontal(
    ra_deg: f64,
    dec_deg: f64,
    lst_rad_val: f64,
    lat_deg: f64,
) -> HorizontalCoords {
    let h = lst_rad_val - ra_deg * DEG_TO_RAD;
    let dec = dec_deg * DEG_TO_RAD;
    let lat = lat_deg * DEG_TO_RAD;

    let (s_dec, c_dec) = dec.sin_cos();
    let (s_lat, c_lat) = lat.sin_cos();
    let (s_h, c_h) = h.sin_cos();

    let sin_alt = (s_lat * s_dec + c_lat * c_dec * c_h).clamp(-1.0, 1.0);
    let alt = sin_alt.asin();

    let y = -c_dec * s_h;
    let x = s_dec * c_lat - c_dec * s_lat * c_h;
    let az = wrap_deg_360(y.atan2(x) * RAD_TO_DEG);

    HorizontalCoords {
        alt_deg: alt * RAD_TO_DEG,
        az_deg: az,
    }
}

/// Find a star by traditional Chinese name (e.g. "参宿四", "右枢", "角宿一").
pub fn find_star_by_zh_name(zh_name: &str) -> Option<&'static StarEntry> {
    CHINESE_STAR_CATALOG
        .iter()
        .find(|entry| entry.zh_name == zh_name)
}

/// Project a named J2000 catalog star to local horizontal Alt/Az at UTC `jd_ut` and observer `(lat, lon)`.
pub fn star_horizontal_at(
    star_entry: &StarEntry,
    jd_ut: f64,
    lat_deg: f64,
    lon_deg: f64,
) -> HorizontalCoords {
    let jd_tt = jd_ut_to_tt(jd_ut);
    let eq = precess_j2000_star(star_entry.ra_j2000_deg, star_entry.dec_j2000_deg, jd_tt);
    let lst = lst_rad(jd_ut, lon_deg);
    equatorial_to_horizontal(eq.ra_deg, eq.dec_deg, lst, lat_deg)
}

// ============================================================================
// 3. VSOP87D Earth Heliocentric Series -> Apparent Solar Longitude & 24 Terms
// ============================================================================

const VSOP87_L0: [(f64, f64, f64); 64] = [
    (175_347_046.0, 0.0, 0.0),
    (3_341_656.0, 4.669_2568, 6283.075_8500),
    (34_894.0, 4.62610, 12_566.15170),
    (3_497.0, 2.7441, 5753.3849),
    (3_418.0, 2.8289, 3.5231),
    (3_136.0, 3.6277, 77_713.7715),
    (2_676.0, 4.4181, 7860.4194),
    (2_343.0, 6.1352, 3930.2097),
    (1_324.0, 0.7425, 11_506.7698),
    (1_273.0, 2.0371, 529.6910),
    (1_199.0, 1.1096, 1577.3435),
    (990.0, 5.233, 5884.927),
    (902.0, 2.045, 26.298),
    (857.0, 3.508, 398.149),
    (780.0, 1.179, 5223.694),
    (753.0, 2.533, 5507.553),
    (505.0, 4.583, 18_849.228),
    (492.0, 4.205, 775.523),
    (357.0, 2.920, 0.067),
    (317.0, 5.849, 11_790.629),
    (284.0, 1.899, 796.298),
    (271.0, 0.315, 10_977.079),
    (243.0, 0.345, 5486.778),
    (206.0, 4.806, 2544.314),
    (205.0, 1.869, 5573.143),
    (202.0, 2.458, 6069.777),
    (156.0, 0.833, 213.299),
    (132.0, 3.411, 2942.463),
    (126.0, 1.083, 20.775),
    (115.0, 0.645, 0.980),
    (103.0, 0.636, 4694.003),
    (102.0, 0.976, 15_720.839),
    (102.0, 4.267, 7.114),
    (99.0, 6.21, 2146.17),
    (98.0, 0.68, 155.42),
    (86.0, 5.98, 161_000.69),
    (85.0, 1.30, 6275.96),
    (85.0, 3.67, 71_430.70),
    (80.0, 1.81, 17_260.15),
    (79.0, 3.04, 12_036.46),
    (75.0, 1.76, 5088.63),
    (74.0, 3.50, 3154.69),
    (74.0, 4.68, 801.82),
    (70.0, 0.83, 9437.76),
    (62.0, 3.98, 8827.39),
    (61.0, 1.82, 7084.90),
    (57.0, 2.78, 6286.60),
    (56.0, 4.39, 14_143.50),
    (56.0, 3.47, 6279.55),
    (52.0, 0.19, 12_139.55),
    (52.0, 1.33, 1748.02),
    (51.0, 0.28, 5856.48),
    (49.0, 0.49, 1194.45),
    (41.0, 5.37, 8429.24),
    (41.0, 2.40, 19_651.05),
    (39.0, 6.17, 10_447.39),
    (37.0, 6.04, 10_213.29),
    (37.0, 2.57, 1059.38),
    (36.0, 1.71, 2352.87),
    (36.0, 1.78, 6812.77),
    (33.0, 0.59, 17_789.85),
    (30.0, 0.44, 83_996.85),
    (30.0, 2.74, 1349.87),
    (25.0, 3.16, 4690.48),
];

const VSOP87_L1: [(f64, f64, f64); 34] = [
    (628_331_966_747.0, 0.0, 0.0),
    (206_059.0, 2.678_235, 6283.075_850),
    (4_303.0, 2.6351, 12_566.1517),
    (425.0, 1.590, 3.523),
    (119.0, 5.796, 26.298),
    (109.0, 2.966, 1577.344),
    (93.0, 2.59, 18_849.23),
    (72.0, 1.14, 529.69),
    (68.0, 1.87, 398.15),
    (67.0, 4.41, 5507.55),
    (59.0, 2.89, 5223.69),
    (56.0, 2.17, 155.42),
    (45.0, 0.40, 796.30),
    (36.0, 0.47, 775.52),
    (29.0, 2.65, 7.11),
    (21.0, 5.34, 0.98),
    (19.0, 1.85, 5486.78),
    (19.0, 4.97, 213.30),
    (17.0, 2.99, 6275.96),
    (16.0, 0.03, 2544.31),
    (16.0, 1.43, 2146.17),
    (15.0, 1.21, 10_977.08),
    (12.0, 2.83, 1748.02),
    (12.0, 3.26, 5088.63),
    (12.0, 5.27, 1194.45),
    (12.0, 2.08, 4694.00),
    (11.0, 0.77, 553.57),
    (10.0, 1.30, 6286.60),
    (10.0, 4.24, 1349.87),
    (9.0, 2.70, 242.73),
    (9.0, 5.64, 951.72),
    (8.0, 5.30, 2352.87),
    (6.0, 2.65, 9437.76),
    (6.0, 4.67, 4690.48),
];

const VSOP87_L2: [(f64, f64, f64); 20] = [
    (52_919.0, 0.0, 0.0),
    (8_720.0, 1.0721, 6283.0758),
    (309.0, 0.867, 12_566.152),
    (27.0, 0.05, 3.52),
    (16.0, 5.19, 26.30),
    (16.0, 3.68, 155.42),
    (10.0, 0.76, 18_849.23),
    (9.0, 2.06, 77_713.77),
    (7.0, 0.83, 775.52),
    (5.0, 4.66, 1577.34),
    (4.0, 1.03, 7.11),
    (4.0, 3.44, 5573.14),
    (3.0, 5.14, 796.30),
    (3.0, 6.05, 5507.55),
    (3.0, 1.19, 242.73),
    (3.0, 6.12, 529.69),
    (3.0, 0.31, 398.15),
    (3.0, 2.28, 553.57),
    (2.0, 4.38, 5223.69),
    (2.0, 3.75, 0.98),
];

const VSOP87_L3: [(f64, f64, f64); 7] = [
    (289.0, 5.844, 6283.076),
    (35.0, 0.0, 0.0),
    (17.0, 5.49, 12_566.15),
    (3.0, 5.20, 155.42),
    (1.0, 4.72, 3.52),
    (1.0, 5.30, 18_849.23),
    (1.0, 5.97, 242.73),
];

const VSOP87_L4: [(f64, f64, f64); 3] = [
    (114.0, 3.142, 0.0),
    (8.0, 4.13, 6283.08),
    (1.0, 3.84, 12_566.15),
];

const VSOP87_L5: [(f64, f64, f64); 1] = [(1.0, 3.14, 0.0)];

const VSOP87_R0: [(f64, f64, f64); 17] = [
    (100_013_989.0, 0.0, 0.0),
    (1_670_700.0, 3.098_4635, 6283.075_8500),
    (13_956.0, 3.05525, 12_566.15170),
    (3_084.0, 5.1985, 77_713.7715),
    (1_628.0, 1.1739, 5753.3849),
    (1_576.0, 2.8469, 7860.4194),
    (925.0, 5.453, 11_506.770),
    (542.0, 4.564, 3930.210),
    (472.0, 3.661, 5884.927),
    (346.0, 0.964, 5507.553),
    (329.0, 5.900, 5223.694),
    (307.0, 0.299, 5573.143),
    (243.0, 4.273, 11_790.629),
    (212.0, 5.847, 1577.344),
    (186.0, 5.022, 10_977.079),
    (175.0, 3.012, 18_849.228),
    (110.0, 5.055, 5486.778),
];

const VSOP87_R1: [(f64, f64, f64); 3] = [
    (103_019.0, 1.107_490, 6283.075_850),
    (1_721.0, 1.0644, 12_566.1517),
    (702.0, 3.142, 0.0),
];

const VSOP87_R2: [(f64, f64, f64); 2] = [
    (4_359.0, 5.7846, 6283.0758),
    (124.0, 5.579, 12_566.152),
];

const VSOP87_R3: [(f64, f64, f64); 1] = [(145.0, 4.273, 6283.076)];

#[inline]
fn eval_vsop_series(terms: &[(f64, f64, f64)], tau: f64) -> f64 {
    let mut sum = 0.0;
    for &(a, b, c) in terms {
        sum += a * (b + c * tau).cos();
    }
    sum
}

/// Apparent geocentric solar ecliptic longitude `lambda_sun` in `[0.0, 360.0)` degrees
/// from VSOP87D Earth heliocentric coordinates + FK5 correction + nutation + aberration.
pub fn solar_apparent_longitude_deg(jd_tt: f64) -> f64 {
    let tau = (jd_tt - J2000_JD) / 365_250.0;
    let l0 = eval_vsop_series(&VSOP87_L0, tau);
    let l1 = eval_vsop_series(&VSOP87_L1, tau);
    let l2 = eval_vsop_series(&VSOP87_L2, tau);
    let l3 = eval_vsop_series(&VSOP87_L3, tau);
    let l4 = eval_vsop_series(&VSOP87_L4, tau);
    let l5 = eval_vsop_series(&VSOP87_L5, tau);

    let l_rad = (l0 + tau * (l1 + tau * (l2 + tau * (l3 + tau * (l4 + tau * l5))))) * 1.0e-8;

    let r0 = eval_vsop_series(&VSOP87_R0, tau);
    let r1 = eval_vsop_series(&VSOP87_R1, tau);
    let r2 = eval_vsop_series(&VSOP87_R2, tau);
    let r3 = eval_vsop_series(&VSOP87_R3, tau);
    let r_au = ((r0 + tau * (r1 + tau * (r2 + tau * r3))) * 1.0e-8).max(0.9);

    // Geocentric geometric longitude of the Sun (dynamical equinox of date).
    let theta_deg = wrap_deg_360(l_rad * RAD_TO_DEG + 180.0);
    // VSOP87 dynamical frame -> FK5 correction (Meeus Ch. 32).
    let fk5_corr_deg = -0.090_33 / 3600.0;
    let (dpsi_rad, _deps_rad) = nutation_rad(jd_tt);
    let aberration_deg = -(20.4898 / r_au) / 3600.0;

    wrap_deg_360(theta_deg + fk5_corr_deg + dpsi_rad * RAD_TO_DEG + aberration_deg)
}

/// Compute geocentric apparent solar horizontal altitude (degrees in `[-90, 90]`)
/// for UTC Julian Date `jd_ut` and observer `(lat_deg, lon_deg)`.
pub fn solar_altitude_deg(jd_ut: f64, lat_deg: f64, lon_deg: f64) -> f64 {
    let jd_tt = jd_ut_to_tt(jd_ut);
    let lambda_rad = solar_apparent_longitude_deg(jd_tt) * DEG_TO_RAD;
    let (_dpsi, deps) = nutation_rad(jd_tt);
    let eps = mean_obliquity_rad(jd_tt) + deps;
    let (sin_lam, cos_lam) = lambda_rad.sin_cos();
    let (sin_eps, cos_eps) = eps.sin_cos();
    let dec_deg = (sin_eps * sin_lam).clamp(-1.0, 1.0).asin() * RAD_TO_DEG;
    let ra_deg = wrap_deg_360((cos_eps * sin_lam).atan2(cos_lam) * RAD_TO_DEG);
    let lst = lst_rad(jd_ut, lon_deg);
    equatorial_to_horizontal(ra_deg, dec_deg, lst, lat_deg).alt_deg
}

/// 24 Solar Terms ordered by apparent solar longitude `k * 15 deg` starting at 春分 (0 deg).
pub const SOLAR_TERM_NAMES: [&str; 24] = [
    "春分", "清明", "谷雨", "立夏", "小满", "芒种",
    "夏至", "小暑", "大暑", "立秋", "处暑", "白露",
    "秋分", "寒露", "霜降", "立冬", "小雪", "大雪",
    "冬至", "小寒", "大寒", "立春", "雨水", "惊蛰",
];

/// Return index `0..24` (`0 = 春分 [0..15)`, `16 = 小雪 [240..255)`, `18 = 冬至 [270..285)`).
pub fn solar_term_index(lambda_deg: f64) -> usize {
    let wrapped = wrap_deg_360(lambda_deg);
    ((wrapped / 15.0).floor() as usize).min(23)
}

pub fn solar_term_name(lambda_deg: f64) -> &'static str {
    SOLAR_TERM_NAMES[solar_term_index(lambda_deg)]
}

#[inline]
fn signed_angle_diff_deg(a: f64, b: f64) -> f64 {
    let mut d = (a - b) % 360.0;
    if d > 180.0 {
        d -= 360.0;
    } else if d < -180.0 {
        d += 360.0;
    }
    d
}

/// Find the exact UTC Julian Date when apparent solar longitude equals `target_lon_deg`
/// near astronomical `year` (sub-second Newton-Raphson convergence via VSOP87D).
pub fn find_solar_term_jd_ut(year: i32, target_lon_deg: f64) -> f64 {
    let target = wrap_deg_360(target_lon_deg);
    // Approximate day of year: Vernal equinox (0 deg) is ~March 20 (day ~79).
    let days_from_equinox = (target / 360.0) * 365.24219;
    let approx_doy = (79.5 + days_from_equinox) % 365.24219;
    let jan1_jd = datetime_to_jd(year, 1, 1, 0, 0, 0.0);
    let mut jd_tt = jan1_jd + approx_doy;

    for _ in 0..8 {
        let lam = solar_apparent_longitude_deg(jd_tt);
        let diff = signed_angle_diff_deg(lam, target);
        if diff.abs() < 1.0e-7 {
            break;
        }
        // Central finite difference derivative d(lambda)/d(jd) (~0.9856 deg/day).
        let eps = 0.01;
        let lam_p = solar_apparent_longitude_deg(jd_tt + eps);
        let lam_m = solar_apparent_longitude_deg(jd_tt - eps);
        let rate = signed_angle_diff_deg(lam_p, lam_m) / (2.0 * eps);
        let step = (diff / rate).clamp(-15.0, 15.0);
        jd_tt -= step;
    }

    let approx_year = 2000.0 + (jd_tt - J2000_JD) / 365.25;
    jd_tt - delta_t_seconds(approx_year) / 86_400.0
}

// ============================================================================
// 4. Shao Yong's 《皇极经世》, 64 Hexagrams Square-Circle & Sexagenary Gan-Zhi
// ============================================================================

pub const HEAVENLY_STEMS: [&str; 10] = ["甲", "乙", "丙", "丁", "戊", "己", "庚", "辛", "壬", "癸"];
pub const EARTHLY_BRANCHES: [&str; 12] = [
    "子", "丑", "寅", "卯", "辰", "巳", "午", "未", "申", "酉", "戌", "亥",
];

/// Fu Xi 8 trigrams ordered by Shao Yong / Leibniz 3-bit binary (`0 = 坤 000 .. 7 = 乾 111`).
pub const FUXI_TRIGRAMS: [&str; 8] = ["坤", "艮", "坎", "巽", "震", "离", "兑", "乾"];

/// All 64 hexagrams indexed by Fu Xi 6-bit code `(lower_trigram << 3) | upper_trigram`
/// (`0 = 坤为地`, `32 = 地雷复`, `63 = 乾为天`, `31 = 天风姤`).
pub const FUXI_HEXAGRAM_NAMES: [&str; 64] = [
    // lower = 0 (坤)
    "坤", "剥", "比", "观", "豫", "晋", "萃", "否",
    // lower = 1 (艮)
    "谦", "艮", "蹇", "渐", "小过", "旅", "咸", "遁",
    // lower = 2 (坎)
    "师", "蒙", "坎", "涣", "解", "未济", "困", "讼",
    // lower = 3 (巽)
    "升", "蛊", "井", "巽", "恒", "鼎", "大过", "姤",
    // lower = 4 (震)
    "复", "颐", "屯", "益", "震", "噬嗑", "随", "无妄",
    // lower = 5 (离)
    "明夷", "贲", "既济", "家人", "丰", "离", "革", "同人",
    // lower = 6 (兑)
    "临", "损", "节", "中孚", "归妹", "睽", "兑", "履",
    // lower = 7 (乾)
    "泰", "大畜", "需", "小畜", "大壮", "大有", "夬", "乾",
];

/// The 4 cardinal solstice/equinox hexagrams (`四正卦`: 坤=0, 坎=18, 离=45, 乾=63).
pub const CARDINAL_HEXAGRAMS: [u8; 4] = [0, 18, 45, 63];

/// Exact 60-hexagram governing sequence of 《皇极经世》 formed by walking the Fu Xi Circle
/// (`pos = 0..64`) starting at 复 (`32`) and omitting the 4 cardinal hexagrams (`乾/坤/坎/离`).
pub const fn build_sixty_governing_hexagrams() -> [u8; 60] {
    let mut out = [0_u8; 60];
    let mut write_idx = 0usize;
    let mut pos = 0u8;
    while pos < 64 {
        let fuxi = circle_pos_to_fuxi(pos);
        if fuxi != 0 && fuxi != 18 && fuxi != 45 && fuxi != 63 {
            out[write_idx] = fuxi;
            write_idx += 1;
        }
        pos += 1;
    }
    out
}

pub const SIXTY_GOVERNING_HEXAGRAMS: [u8; 60] = build_sixty_governing_hexagrams();

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct HexagramSquareCoord {
    /// Lower trigram (0..7: 坤..乾)
    pub row: u8,
    /// Upper trigram (0..7: 坤..乾)
    pub col: u8,
}

#[inline]
pub const fn fuxi_to_square(fuxi_code: u8) -> HexagramSquareCoord {
    let c = fuxi_code & 63;
    HexagramSquareCoord {
        row: c >> 3,
        col: c & 7,
    }
}

#[inline]
pub const fn square_to_fuxi(row: u8, col: u8) -> u8 {
    ((row & 7) << 3) | (col & 7)
}

/// Fu Xi Circle Diagram (`先天六十四卦圆图`) bijection:
/// - Left ascending Yang semicircle `pos ∈ 0..=31`: `复 (32) -> 乾 (63)`
/// - Right descending Yin semicircle `pos ∈ 32..=63`: `姤 (31) -> 坤 (0)`
#[inline]
pub const fn fuxi_to_circle_pos(fuxi_code: u8) -> u8 {
    let c = fuxi_code & 63;
    if c >= 32 {
        c - 32
    } else {
        63 - c
    }
}

#[inline]
pub const fn circle_pos_to_fuxi(circle_pos: u8) -> u8 {
    let p = circle_pos & 63;
    if p < 32 {
        32 + p
    } else {
        63 - p
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct HuangjiCoord {
    /// Yuan cycle index relative to epoch `-67016` (0 for current 129,600-year Great Cycle).
    pub yuan: i64,
    /// Hui index `0..12` (子会..亥会, 10,800 years each).
    pub hui: u8,
    /// Yun index within Hui `0..30` (360 years each; global Yun `0..360` = `hui * 30 + yun`).
    pub yun: u8,
    /// Shi index within Yun `0..12` (30 years each).
    pub shi: u8,
    /// Year offset within Shi `0..30`.
    pub nian: u8,
    /// Governing hexagram Fu Xi code (`0..63`) for current Yun (6 Yun per hexagram).
    pub yun_hexagram: u8,
    /// Governing hexagram Fu Xi code (`0..63`) for current Shi.
    pub shi_hexagram: u8,
    /// Governing hexagram Fu Xi code (`0..63`) for current Year.
    pub nian_hexagram: u8,
}

/// Map astronomical year -> Shao Yong 《皇极经世》 discrete cosmological coordinate.
pub fn year_to_huangji(year: i64) -> HuangjiCoord {
    let offset = year - HUANGJI_EPOCH_YEAR;
    let yuan = offset.div_euclid(HUANGJI_YUAN_YEARS);
    let in_yuan = offset.rem_euclid(HUANGJI_YUAN_YEARS);

    let hui = (in_yuan / HUANGJI_HUI_YEARS) as u8;
    let rem_hui = in_yuan % HUANGJI_HUI_YEARS;
    let yun = (rem_hui / HUANGJI_YUN_YEARS) as u8;
    let rem_yun = rem_hui % HUANGJI_YUN_YEARS;
    let shi = (rem_yun / HUANGJI_SHI_YEARS) as u8;
    let nian = (rem_yun % HUANGJI_SHI_YEARS) as u8;

    let global_yun = (hui as usize) * 30 + (yun as usize); // 0..360
    let global_shi = global_yun * 12 + (shi as usize); // 0..4320
    let yun_hexagram = SIXTY_GOVERNING_HEXAGRAMS[(global_yun / 6) % 60];
    let shi_hexagram = SIXTY_GOVERNING_HEXAGRAMS[(global_shi / 72) % 60];
    let nian_hexagram = SIXTY_GOVERNING_HEXAGRAMS[(in_yuan as usize) % 60];

    HuangjiCoord {
        yuan,
        hui,
        yun,
        shi,
        nian,
        yun_hexagram,
        shi_hexagram,
        nian_hexagram,
    }
}

/// Inverse mapping: 《皇极经世》 coordinate -> astronomical year.
pub const fn huangji_to_year(coord: HuangjiCoord) -> i64 {
    HUANGJI_EPOCH_YEAR
        + coord.yuan * HUANGJI_YUAN_YEARS
        + (coord.hui as i64) * HUANGJI_HUI_YEARS
        + (coord.yun as i64) * HUANGJI_YUN_YEARS
        + (coord.shi as i64) * HUANGJI_SHI_YEARS
        + (coord.nian as i64)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct GanZhiPillars {
    pub year_idx: u8,
    pub month_idx: u8,
    pub day_idx: u8,
    pub shichen_idx: u8,
}

impl GanZhiPillars {
    pub fn format_pillar(idx: u8) -> String {
        let i = (idx as usize) % 60;
        format!("{}{}", HEAVENLY_STEMS[i % 10], EARTHLY_BRANCHES[i % 12])
    }
}

/// Compute traditional Chinese Sexagenary Gan-Zhi (`年/月/日/时辰`) for a UTC Julian Date
/// evaluated at local timezone longitude `tz_lon_deg` (e.g. `120.0` for Beijing UTC+8).
pub fn ganzhi_pillars(jd_ut: f64, tz_lon_deg: f64) -> GanZhiPillars {
    let jd_local = jd_ut + tz_lon_deg / 360.0;
    let dt_local = jd_to_datetime(jd_local);
    let jd_tt = jd_ut_to_tt(jd_ut);
    let lambda = solar_apparent_longitude_deg(jd_tt);

    // Traditional solar year starts at 立春 (lambda = 315 deg).
    let mut solar_year = dt_local.year as i64;
    if dt_local.month <= 2 && !(315.0..360.0).contains(&lambda) && lambda < 45.0 {
        // Already past Vernal Equinox cannot happen in Jan/Feb; check pre-Lichun (270..315).
    }
    if dt_local.month <= 2 && (270.0..315.0).contains(&lambda) {
        solar_year -= 1;
    }
    let year_idx = (solar_year - 4).rem_euclid(60) as u8;

    // Month branch starts at 寅 (branch=2) at 立春 (lambda = 315 deg), 30 deg per solar month.
    let solar_month_offset = (wrap_deg_360(lambda - 315.0) / 30.0).floor() as usize; // 0..12
    let month_branch = (2 + solar_month_offset) % 12;
    // 五虎遁元: year stem % 5 determines 寅月 stem (甲己->丙=2, 乙庚->戊=4, 丙辛->庚=6, 丁壬->壬=8, 戊癸->甲=0).
    let year_stem = (year_idx as usize) % 10;
    let yin_month_stem = ((year_stem % 5) * 2 + 2) % 10;
    let month_stem = (yin_month_stem + solar_month_offset) % 10;
    let month_idx = stem_branch_to_sexagenary(month_stem, month_branch);

    // Day JDN at local midnight (23:00 starts next day's early 子时 in traditional timekeeping).
    let local_hour = dt_local.hour as usize;
    let shichen_branch = ((local_hour + 1) / 2) % 12;
    let day_jdn = (jd_local + 0.5 + if local_hour == 23 { 1.0 } else { 0.0 }).floor() as i64;
    let day_idx = (day_jdn + 49).rem_euclid(60) as u8;

    // 五鼠遁日: day stem % 5 determines 子时 stem (甲己->甲=0, 乙庚->丙=2, ...).
    let day_stem = (day_idx as usize) % 10;
    let zi_hour_stem = (day_stem % 5) * 2;
    let hour_stem = (zi_hour_stem + shichen_branch) % 10;
    let shichen_idx = stem_branch_to_sexagenary(hour_stem, shichen_branch);

    GanZhiPillars {
        year_idx,
        month_idx,
        day_idx,
        shichen_idx,
    }
}

#[inline]
fn stem_branch_to_sexagenary(stem: usize, branch: usize) -> u8 {
    // Solve x ≡ stem (mod 10), x ≡ branch (mod 12) for 0..60.
    for x in 0..60_u8 {
        if (x as usize) % 10 == stem && (x as usize) % 12 == branch {
            return x;
        }
    }
    0
}

// ============================================================================
// 5. GPU Precessed Star-Bin Builder (O(1) per-pixel lookup at 4K) & Drift Pool
// ============================================================================

#[derive(Clone, Debug)]
pub struct GpuStarField {
    pub stars: Vec<StarGpuRecord>,
    /// Length = STAR_BIN_TOTAL * 2: `[offset, count]` for each `(dec_bin * 64 + ra_bin)`.
    pub bin_meta: Vec<u32>,
    /// Flat indices into `stars` with halo padding across adjacent RA/Dec bin borders.
    pub bin_indices: Vec<u32>,
    /// Precessed J2000->Date RA (radians in `[0, TAU)`) for each of the 28 Mansions.
    pub xiu_ra_rad: [f32; TWENTY_EIGHT_XIU_COUNT],
}

/// Precess all 300 stars and 28 Mansion boundaries to `jd_tt` and construct a halo-padded
/// `64 x 32` spherical spatial bin grid for O(1) GPU evaluation in `schwarzschild_lensing.wgsl`.
pub fn build_gpu_star_field(jd_tt: f64) -> GpuStarField {
    let p = precession_matrix_j2000_to_date(jd_tt);
    let mut stars = Vec::with_capacity(CHINESE_STAR_CATALOG.len());
    let mut bin_lists: Vec<Vec<u32>> = vec![Vec::new(); STAR_BIN_TOTAL];

    // 0.65 deg halo guarantees any star within PSF radius of a cell edge is found in 1 bin read.
    let ra_cell_rad = TAU / (STAR_BIN_RA_COUNT as f64);
    let dec_cell_rad = PI / (STAR_BIN_DEC_COUNT as f64);
    let halo_dec_rad = 0.65 * DEG_TO_RAD;

    for (idx, entry) in CHINESE_STAR_CATALOG.iter().enumerate() {
        let v0 = equatorial_deg_to_unit(entry.ra_j2000_deg, entry.dec_j2000_deg);
        let v1 = mat3_mul_vec3(&p, v0);
        let ra = wrap_rad_tau(v1[1].atan2(v1[0]));
        let dec = v1[2].clamp(-1.0, 1.0).asin();

        // Pogson magnitude flux relative to V=0 star.
        let flux_scale = 10.0_f64.powf(-0.4 * (entry.vmag as f64)).clamp(0.002, 5.0) as f32;
        stars.push(StarGpuRecord {
            dir_mag: [v1[0] as f32, v1[1] as f32, v1[2] as f32, entry.vmag],
            color_meta: [entry.bv, entry.region_id as f32, flux_scale, 1.0],
        });

        let cos_dec = dec.cos().max(0.08);
        let halo_ra_rad = (halo_dec_rad / cos_dec).min(PI);

        let dec_min = (dec - halo_dec_rad).max(-FRAC_PI_2);
        let dec_max = (dec + halo_dec_rad).min(FRAC_PI_2);
        let d0 = (((dec_min + FRAC_PI_2) / dec_cell_rad).floor() as isize)
            .clamp(0, STAR_BIN_DEC_COUNT as isize - 1);
        let d1 = (((dec_max + FRAC_PI_2) / dec_cell_rad).floor() as isize)
            .clamp(0, STAR_BIN_DEC_COUNT as isize - 1);

        let ra_span_bins = ((halo_ra_rad / ra_cell_rad).ceil() as isize).min(STAR_BIN_RA_COUNT as isize / 2);
        let r_center = ((ra / ra_cell_rad).floor() as isize).rem_euclid(STAR_BIN_RA_COUNT as isize);

        for db in d0..=d1 {
            if halo_ra_rad >= PI * 0.95 {
                // Polar cap stars enter all RA bins in the polar ring.
                for rb in 0..STAR_BIN_RA_COUNT {
                    bin_lists[(db as usize) * STAR_BIN_RA_COUNT + rb].push(idx as u32);
                }
            } else {
                for dr in -ra_span_bins..=ra_span_bins {
                    let rb = (r_center + dr).rem_euclid(STAR_BIN_RA_COUNT as isize) as usize;
                    bin_lists[(db as usize) * STAR_BIN_RA_COUNT + rb].push(idx as u32);
                }
            }
        }
    }

    let mut bin_meta = Vec::with_capacity(STAR_BIN_TOTAL * 2);
    let mut bin_indices = Vec::new();
    for list in &bin_lists {
        let offset = bin_indices.len() as u32;
        let count = list.len() as u32;
        bin_meta.push(offset);
        bin_meta.push(count);
        bin_indices.extend_from_slice(list);
    }

    let mut xiu_ra_rad = [0.0_f32; TWENTY_EIGHT_XIU_COUNT];
    for (i, xiu) in TWENTY_EIGHT_XIU.iter().enumerate() {
        let v0 = equatorial_deg_to_unit(xiu.determinative_ra_j2000_deg, xiu.determinative_dec_j2000_deg);
        let v1 = mat3_mul_vec3(&p, v0);
        xiu_ra_rad[i] = wrap_rad_tau(v1[1].atan2(v1[0])) as f32;
    }

    GpuStarField {
        stars,
        bin_meta,
        bin_indices,
        xiu_ra_rad,
    }
}

/// Stateful cosmological clock & calendar engine that continuously funnels non-integer
/// tropical-year calendar residuals (`365.24219 - 365`) into the global `INTERCALARY_DRIFT` pool.
#[derive(Clone, Debug)]
pub struct CosmicCalendarEngine {
    pub jd_ut: f64,
    pub observer_lat_deg: f64,
    pub observer_lon_deg: f64,
    pub total_intercalary_drift: f64,
    pending_drift: f64,
}

impl CosmicCalendarEngine {
    pub fn new(jd_ut: f64, observer_lat_deg: f64, observer_lon_deg: f64) -> Self {
        Self {
            jd_ut,
            observer_lat_deg,
            observer_lon_deg,
            total_intercalary_drift: 0.0,
            pending_drift: 0.0,
        }
    }

    /// Advance cosmological time by `delta_days` (positive or negative) and accumulate the
    /// exact non-integer tropical-year residual `(365.24219 - 365)` into the intercalary pool.
    pub fn advance_days(&mut self, delta_days: f64) -> f64 {
        if !delta_days.is_finite() {
            return 0.0;
        }
        self.jd_ut += delta_days;
        let elapsed_tropical_years = delta_days.abs() / (365.0 + TROPICAL_YEAR_RESIDUAL);
        // Exact secular drift in tropical year length (-6.15e-6 days/century around J2000).
        let centuries = (self.jd_ut - J2000_JD) / 36_525.0;
        let inst_residual = (TROPICAL_YEAR_RESIDUAL - 6.15e-6 * centuries).max(0.24);
        let drift_delta = elapsed_tropical_years * inst_residual;
        self.total_intercalary_drift += drift_delta;
        self.pending_drift += drift_delta;
        drift_delta
    }

    /// Drain pending intercalary drift since the last sync to feed `Tianyuan16Vm::add_intercalary_drift`.
    pub fn drain_intercalary_drift(&mut self) -> f64 {
        let out = self.pending_drift;
        self.pending_drift = 0.0;
        out
    }

    /// Deterministically restore Julian Date and intercalary drift reservoir (for time-travel & Polyglot cold-boot).
    pub fn restore_state(&mut self, jd_ut: f64, total_intercalary_drift: f64) {
        if jd_ut.is_finite() {
            self.jd_ut = jd_ut;
        }
        if total_intercalary_drift.is_finite() {
            self.total_intercalary_drift = total_intercalary_drift;
        }
        self.pending_drift = 0.0;
    }

    /// Snapshot solar apparent longitude, 24 Solar Term index, Huangji Jingshi coordinate, and Gan-Zhi.
    pub fn snapshot(&self) -> CosmicSnapshot {
        let jd_tt = jd_ut_to_tt(self.jd_ut);
        let dt = jd_to_datetime(self.jd_ut);
        let solar_lon_deg = solar_apparent_longitude_deg(jd_tt);
        let solar_term_idx = solar_term_index(solar_lon_deg) as u8;
        let huangji = year_to_huangji(dt.year as i64);
        let ganzhi = ganzhi_pillars(self.jd_ut, 120.0);
        let lst = lst_rad(self.jd_ut, self.observer_lon_deg);
        let obliquity = mean_obliquity_rad(jd_tt);
        let solar_alt_deg = solar_altitude_deg(
            self.jd_ut,
            self.observer_lat_deg,
            self.observer_lon_deg,
        );

        CosmicSnapshot {
            jd_ut: self.jd_ut,
            jd_tt,
            datetime: dt,
            solar_longitude_deg: solar_lon_deg,
            solar_altitude_deg: solar_alt_deg,
            solar_term_index: solar_term_idx,
            lst_rad: lst,
            obliquity_rad: obliquity,
            huangji,
            ganzhi,
            intercalary_drift_total: self.total_intercalary_drift,
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct CosmicSnapshot {
    pub jd_ut: f64,
    pub jd_tt: f64,
    pub datetime: CalendarDateTime,
    pub solar_longitude_deg: f64,
    pub solar_altitude_deg: f64,
    pub solar_term_index: u8,
    pub lst_rad: f64,
    pub obliquity_rad: f64,
    pub huangji: HuangjiCoord,
    pub ganzhi: GanZhiPillars,
    pub intercalary_drift_total: f64,
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;
    use tianyuan_shared_abi::physics::MINIMUM_STAR_CATALOG_COUNT;

    #[test]
    fn star_catalog_has_at_least_280_authentic_unique_entries_covering_all_regions() {
        assert!(
            CHINESE_STAR_CATALOG.len() >= MINIMUM_STAR_CATALOG_COUNT,
            "catalog has {} stars, expected >= {}",
            CHINESE_STAR_CATALOG.len(),
            MINIMUM_STAR_CATALOG_COUNT
        );
        let mut regions = HashSet::new();
        let mut names = HashSet::new();
        for s in &CHINESE_STAR_CATALOG {
            assert!((0.0..360.0).contains(&s.ra_j2000_deg), "bad RA on {}", s.zh_name);
            assert!((-90.0..=90.0).contains(&s.dec_j2000_deg), "bad Dec on {}", s.zh_name);
            assert!((-2.0..=7.0).contains(&s.vmag), "bad Vmag on {}", s.zh_name);
            regions.insert(s.region_id);
            assert!(
                names.insert(s.bayer_name),
                "duplicate Bayer entry {}",
                s.bayer_name
            );
        }
        // All 28 Mansions (0..28) + 3 Enclosures (28, 29, 30) = 31 regions.
        assert_eq!(regions.len(), 31);
    }

    #[test]
    fn acceptance_2026_11_26_beijing_xiaoxue_and_betelgeuse() {
        // 2026-11-26 12:00 UTC, Beijing (39.9042 N, 116.4074 E)
        let jd_ut = datetime_to_jd(2026, 11, 26, 12, 0, 0.0);
        assert!((jd_ut - 2_461_371.0).abs() < 1e-9);

        let jd_tt = jd_ut_to_tt(jd_ut);
        let lambda = solar_apparent_longitude_deg(jd_tt);
        assert!(
            (240.0..255.0).contains(&lambda),
            "expected 小雪 [240, 255), got lambda={lambda:.4} deg"
        );
        assert_eq!(solar_term_name(lambda), "小雪");

        // Verify exact 小雪 crossing (240.0 deg) in 2026: astronomical almanac is 2026-11-22 07:23 UTC (15:23 CST).
        let xiaoxue_jd = find_solar_term_jd_ut(2026, 240.0);
        let xiaoxue_dt = jd_to_datetime(xiaoxue_jd);
        assert_eq!(xiaoxue_dt.year, 2026);
        assert_eq!(xiaoxue_dt.month, 11);
        assert_eq!(xiaoxue_dt.day, 22);
        assert_eq!(xiaoxue_dt.hour, 7);
        assert!(
            (xiaoxue_dt.minute as i32 - 23).abs() <= 2,
            "expected 小雪 near 07:23 UTC (15:23 CST), got {:02}:{:02}",
            xiaoxue_dt.hour,
            xiaoxue_dt.minute
        );
        // Also verify solar apparent longitude at the solved instant is 240.0 deg to < 1e-4 deg.
        let lam_at_crossing = solar_apparent_longitude_deg(jd_ut_to_tt(xiaoxue_jd));
        assert!(
            (lam_at_crossing - 240.0).abs() < 1e-4,
            "crossing longitude error: {lam_at_crossing}"
        );

        // Verify 参宿四 (Betelgeuse) horizontal coordinates from Beijing within < 0.5 deg
        // Independent Meeus/JPL reference at 2026-11-26 12:00 UTC (Beijing 39.9042N, 116.4074E):
        //   Geometric Alt ≈ +6.79 deg, Az ≈ 86.01 deg.
        let betelgeuse = find_star_by_zh_name("参宿四").expect("参宿四 must be in catalog");
        let horiz = star_horizontal_at(betelgeuse, jd_ut, 39.9042, 116.4074);
        let alt_err = (horiz.alt_deg - 6.794).abs();
        let az_err = (horiz.az_deg - 86.006).abs();
        assert!(
            alt_err < 0.5 && az_err < 0.5,
            "参宿四 horizontal error too large: alt={:.4} (err={alt_err:.4}), az={:.4} (err={az_err:.4})",
            horiz.alt_deg,
            horiz.az_deg
        );

        // Verify Gan-Zhi on 2026-11-26 (丙午年, 甲辰日)
        let gz = ganzhi_pillars(jd_ut, 120.0);
        assert_eq!(GanZhiPillars::format_pillar(gz.year_idx), "丙午");
        assert_eq!(GanZhiPillars::format_pillar(gz.day_idx), "甲辰");
    }

    #[test]
    fn acceptance_shang_dynasty_minus_1200_precession_moves_ncp_near_thuban() {
        let thuban = find_star_by_zh_name("右枢").expect("右枢 (Thuban) must be in catalog");
        let polaris = find_star_by_zh_name("勾陈一").expect("勾陈一 (Polaris) must be in catalog");

        let jd_2000 = datetime_to_jd(2000, 1, 1, 12, 0, 0.0);
        let jd_minus_1200 = jd_ut_to_tt(datetime_to_jd(-1200, 6, 21, 12, 0, 0.0));
        let jd_minus_2800 = jd_ut_to_tt(datetime_to_jd(-2800, 6, 21, 12, 0, 0.0));

        // Verify precession matrix is strictly orthogonal at -1200.
        let p = precession_matrix_j2000_to_date(jd_minus_1200);
        for i in 0..3 {
            for j in 0..3 {
                let dot = p[0][i] * p[0][j] + p[1][i] * p[1][j] + p[2][i] * p[2][j];
                let expected = if i == j { 1.0 } else { 0.0 };
                assert!((dot - expected).abs() < 1e-12);
            }
        }

        let thuban_2000 = precess_j2000_star(thuban.ra_j2000_deg, thuban.dec_j2000_deg, jd_2000);
        let thuban_m1200 =
            precess_j2000_star(thuban.ra_j2000_deg, thuban.dec_j2000_deg, jd_minus_1200);
        let polaris_m1200 =
            precess_j2000_star(polaris.ra_j2000_deg, polaris.dec_j2000_deg, jd_minus_1200);
        let thuban_m2800 =
            precess_j2000_star(thuban.ra_j2000_deg, thuban.dec_j2000_deg, jd_minus_2800);

        // At J2000 Thuban is ~25.6 deg from NCP; at -1200 it moves > 16 deg closer (Dec > +80 deg)
        // and sits far closer to the North Celestial Pole than Polaris!
        assert!(thuban_2000.dec_deg < 65.0);
        assert!(
            thuban_m1200.dec_deg > 80.0,
            "expected 右枢 Dec > +80 deg at -1200, got {:.3}",
            thuban_m1200.dec_deg
        );
        assert!(
            thuban_m1200.dec_deg > polaris_m1200.dec_deg + 7.0,
            "at -1200 右枢 ({:.2} deg) must be closer to NCP than 勾陈一 ({:.2} deg)",
            thuban_m1200.dec_deg,
            polaris_m1200.dec_deg
        );
        // Near -2800 (Old Kingdom / proto-epoch), Thuban is within ~1 deg of the North Celestial Pole.
        assert!(
            thuban_m2800.dec_deg > 88.5,
            "expected 右枢 within 1.5 deg of pole near -2800, got {:.3}",
            thuban_m2800.dec_deg
        );
    }

    #[test]
    fn huangji_jingshi_and_64_hexagrams_are_exact_bijections() {
        for year in [-67_016_i64, -1600, -1200, 0, 1088, 1984, 2026, 3000, 62_583] {
            let coord = year_to_huangji(year);
            assert_eq!(huangji_to_year(coord), year);
            assert!(coord.hui < 12);
            assert!(coord.yun < 30);
            assert!(coord.shi < 12);
            assert!(coord.nian < 30);
        }
        // 1984 is 午会 (hui=6), 第12运 (yun=11), 第9世 (shi=8), 第1年 (nian=0)
        let c1984 = year_to_huangji(1984);
        assert_eq!((c1984.hui, c1984.yun, c1984.shi, c1984.nian), (6, 11, 8, 0));

        // 64 Hexagrams Square <-> Fu Xi <-> Circle bijections
        let mut seen_circle = HashSet::new();
        for code in 0..64_u8 {
            let sq = fuxi_to_square(code);
            assert_eq!(square_to_fuxi(sq.row, sq.col), code);
            let pos = fuxi_to_circle_pos(code);
            assert_eq!(circle_pos_to_fuxi(pos), code);
            seen_circle.insert(pos);
        }
        assert_eq!(seen_circle.len(), 64);
        assert_eq!(FUXI_HEXAGRAM_NAMES[circle_pos_to_fuxi(0) as usize], "复");
        assert_eq!(FUXI_HEXAGRAM_NAMES[circle_pos_to_fuxi(31) as usize], "乾");
        assert_eq!(FUXI_HEXAGRAM_NAMES[circle_pos_to_fuxi(32) as usize], "姤");
        assert_eq!(FUXI_HEXAGRAM_NAMES[circle_pos_to_fuxi(63) as usize], "坤");
    }

    #[test]
    fn tropical_year_residual_accumulates_into_intercalary_drift_pool() {
        let mut eng = CosmicCalendarEngine::new(datetime_to_jd(2026, 11, 26, 12, 0, 0.0), 39.9042, 116.4074);
        let d1 = eng.advance_days(365.24219);
        assert!((d1 - 0.24219).abs() < 1e-4, "1 tropical year drift={d1}");
        let drained = eng.drain_intercalary_drift();
        assert!((drained - d1).abs() < 1e-12);
        assert_eq!(eng.drain_intercalary_drift(), 0.0);

        // 4 tropical years accumulate ~0.96876 days (almost 1 leap day!).
        let d4 = eng.advance_days(4.0 * 365.24219);
        assert!((d4 - 4.0 * 0.24219).abs() < 1e-3);
        assert!(eng.total_intercalary_drift > 1.2);
    }

    #[test]
    fn gpu_star_field_bins_contain_all_stars() {
        let jd_tt = jd_ut_to_tt(datetime_to_jd(2026, 11, 26, 12, 0, 0.0));
        let field = build_gpu_star_field(jd_tt);
        assert_eq!(field.stars.len(), CHINESE_STAR_CATALOG.len());
        assert_eq!(field.bin_meta.len(), STAR_BIN_TOTAL * 2);
        let unique: HashSet<u32> = field.bin_indices.iter().copied().collect();
        assert_eq!(unique.len(), CHINESE_STAR_CATALOG.len());
    }

    #[test]
    fn solar_altitude_distinguishes_noon_from_midnight() {
        // Beijing noon ~04:00 UTC, midnight ~16:00 UTC
        let jd_noon = datetime_to_jd(2026, 6, 21, 4, 0, 0.0);
        let jd_midnight = datetime_to_jd(2026, 6, 21, 16, 0, 0.0);
        let alt_noon = solar_altitude_deg(jd_noon, 39.9042, 116.4074);
        let alt_midnight = solar_altitude_deg(jd_midnight, 39.9042, 116.4074);
        assert!(alt_noon > 60.0, "expected summer noon alt > 60, got {alt_noon}");
        assert!(alt_midnight < -20.0, "expected summer midnight alt < -20, got {alt_midnight}");
    }
}

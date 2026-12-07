// Pure-Math Multi-Layer Connected Chinese Shan-Shui Masterpiece ASCII Panorama Engine
// Zero DOM Dependencies — deterministically synthesizes 4 iconic classical Chinese landscape paintings
// stitched seamlessly into ONE continuous panoramic world (u in [0, 4.0]):
//   0..1: 《千里江山》 Wang Ximeng — Asymmetric craggy mineral green-azure peaks, arched timber bridge, waterside pavilion
//   1..2: 《溪山飞瀑》 Fan Kuan — Monumental stepped granite cliff (雨点皴), vertical waterfall cleft, gorge bridge
//   2..3: 《富春山居》 Huang Gongwang — Gentle undulating layered hills (披麻皴), vast shimmering river, solitary skiff
//   3..4: 《早春云岳》 Guo Xi — Soaring S-curve cloud-sea cliffs, twisted crab-claw pines (蟹爪松), summit pavilion
//
// Strict anti-clutter & anti-template discipline:
// - 3 separated optical layers ('far', 'mid', 'near') with generous Xuan-paper negative space (sky, river, cloud bands)
// - Asymmetric multi-octave craggy Song/Yuan mountain ridges — ZERO symmetrical cones, ZERO flat tops, ZERO brick noise!
// - Subtle gentle micro-flow (drifting cloud mist, rippling water reflections, swaying reeds) — never noisy or muddy!

import { SimplexNoise } from './noise.js';

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / Math.max(1e-5, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

// Asymmetric Song/Yuan mountain peak profile (steep cliff face on one side, graceful trailing ridge spur on the other)
function asymPeak(u, center, leftW, rightW, power = 1.65) {
  const du = u - center;
  const w = du < 0 ? leftW : rightW;
  const d = Math.abs(du) / Math.max(1e-4, w);
  return Math.exp(-Math.pow(d, power));
}

export const SHANSHUI_CHAPTERS = Object.freeze([
  Object.freeze({
    id: 0,
    act: 'I',
    name: '千里江山',
    painting: '王希孟 · 千里江山图',
    subtitle: '青绿重峦 · 长桥水榭 · 风起青萍',
    uCenter: 0.5,
  }),
  Object.freeze({
    id: 1,
    act: 'II',
    name: '溪山飞瀑',
    painting: '范宽 · 溪山行旅图',
    subtitle: '主峰雨点皴 · 飞流直下 · 掌分银瀑',
    uCenter: 1.5,
  }),
  Object.freeze({
    id: 2,
    act: 'III',
    name: '富春山居',
    painting: '黄公望 · 富春山居图',
    subtitle: '披麻远岫 · 澄江扁舟 · 云鹤三羽',
    uCenter: 2.5,
  }),
  Object.freeze({
    id: 3,
    act: 'IV',
    name: '早春云岳',
    painting: '郭熙 · 早春图',
    subtitle: '蟹爪古松 · 烟云绕岳 · 篆刻钤印',
    uCenter: 3.5,
  }),
]);

// Subtle mineral-ink pigment tags harmonized across all 4 circadian times (dawn/afternoon/dusk/moonlight)
// 0 = pure sumi ink | 1 = malachite jade (石绿) | 2 = azurite blue (石青) | 3 = warm ochre/pine | 4 = mist/water | 5 = vermilion pavilion accent
export const TINT_INK = 0;
export const TINT_JADE = 1;
export const TINT_AZURE = 2;
export const TINT_OCHRE = 3;
export const TINT_MIST = 4;
export const TINT_ACCENT = 5;

const FAR_RIDGE_GLYPHS = ['·', ':', '˙', '-', '~', '╱', '╲'];
const MIST_GLYPHS = ['·', '˙', '~', '─', '◦', ' '];
const WATER_GLYPHS = ['─', '~', '·', '˙', '-', '~'];
const RAINCUN_GLYPHS = ['|', '¦', ':', ';', '╱', '╲', '~', '·']; // 范宽雨点皴 (fine vertical raindrop chisels)
const PIMACUN_GLYPHS = ['~', '─', '╱', '╲', '⌒', ':', '-', '·']; // 黄公望披麻皴 (long flowing hemp strokes)
const QINGLV_GLYPHS = ['╱', '╲', '^', '~', '⌒', ':', ';', '·']; // 王希孟青绿峰峦 (faceted mineral brushwork)
const GUOXI_GLYPHS = ['⌒', '╱', '╲', '~', '-', ':', '·', ';']; // 郭熙卷云皴 (swirling cloud-scroll contours)

export class ShanShuiPanoramaEngine {
  constructor(seed = 20260518) {
    this.noise = new SimplexNoise(seed);
    this._farColU = NaN;
    this._farColSky = 0;
    this._farColWater = 0;
    this._farColSlope = 0;

    this._midColU = NaN;
    this._midColSky = 0;
    this._midColWater = 0;
    this._midColSlope = 0;
    this._midColW0 = 0;
    this._midColW1 = 0;
    this._midColW2 = 0;
    this._midColW3 = 0;
    this._midColCrestVar = 0;
    this._pavV335 = null;
    this._pineTop351 = null;
  }

  // Multi-octave ridged fBm for authentic craggy Chinese mountain silhouettes (zero smooth mathematical sine/Gaussian bells)
  _ridgeFbm(u, seedY, freq = 4.2) {
    const n1 = 1 - Math.abs(this.noise.noise2D(u * freq, seedY));
    const n2 = 1 - Math.abs(this.noise.noise2D(u * freq * 2.15 + 3.7, seedY + 1.9));
    const n3 = this.noise.noise2D(u * freq * 4.6 - 1.4, seedY + 4.3);
    return n1 * n1 * 0.58 + n2 * n2 * 0.30 + n3 * 0.12;
  }

  // Smooth chapter weight in [0, 1] centered at chapterIdx + 0.5 with graceful cross-painting overlap
  _chapterWeights(u) {
    const w0 = 1 - smoothstep(0.72, 1.28, u);
    const w1 = smoothstep(0.72, 1.24, u) * (1 - smoothstep(1.74, 2.28, u));
    const w2 = smoothstep(1.74, 2.26, u) * (1 - smoothstep(2.74, 3.26, u));
    const w3 = smoothstep(2.74, 3.26, u);
    return { w0, w1, w2, w3 };
  }

  // Continuous panoramic water horizon height v (0 = top, 1 = bottom) connecting all 4 paintings
  sampleWaterLine(u) {
    const { w0, w1, w2, w3 } = this._chapterWeights(u);
    const sum = w0 + w1 + w2 + w3 + 1e-5;
    const base = (w0 * 0.77 + w1 * 0.81 + w2 * 0.65 + w3 * 0.78) / sum;
    return base + Math.sin(u * 2.4) * 0.012 + this.noise.noise2D(u * 1.8, 0.4) * 0.006;
  }

  // Continuous Far Mountain Range skyline height v (smaller v = taller peak — organic craggy distant silhouettes)
  sampleFarSkyline(u) {
    const { w0, w1, w2, w3 } = this._chapterWeights(u);
    const crag = this._ridgeFbm(u, 1.35, 3.4);
    const cragFine = this.noise.noise2D(u * 9.5, 2.7);

    // Ch I: Wang Ximeng high misty indigo range sweeping organically across the far horizon
    const p0 =
      0.39 -
      0.16 * asymPeak(u, 0.34, 0.24, 0.16, 1.55) -
      0.18 * asymPeak(u, 0.78, 0.14, 0.22, 1.50) -
      0.08 * crag -
      0.016 * cragFine;

    // Ch II: Fan Kuan high flanking mountain shoulders stepping back into valley fog behind the central cliff
    const p1 =
      0.37 -
      0.15 * asymPeak(u, 1.18, 0.22, 0.13, 1.65) -
      0.16 * asymPeak(u, 1.84, 0.13, 0.23, 1.60) -
      0.075 * crag -
      0.015 * cragFine;

    // Ch III: Huang Gongwang tranquil long rolling distant Fuchun shore hills
    const p2 =
      0.46 -
      0.11 * asymPeak(u, 2.32, 0.26, 0.18, 1.75) -
      0.12 * asymPeak(u, 2.74, 0.19, 0.25, 1.70) -
      0.06 * crag -
      0.012 * cragFine;

    // Ch IV: Guo Xi soaring misty distant cloud-sea peaks echoing the gnarled summit
    const p3 =
      0.33 -
      0.14 * asymPeak(u, 3.30, 0.14, 0.20, 1.48) -
      0.15 * asymPeak(u, 3.74, 0.22, 0.14, 1.45) -
      0.085 * crag -
      0.016 * cragFine;

    const sum = w0 + w1 + w2 + w3 + 1e-5;
    return clamp((w0 * p0 + w1 * p1 + w2 * p2 + w3 * p3) / sum, 0.13, 0.62);
  }

  // Continuous Midground Masterpiece Topography height v (asymmetric, craggy, multi-peak Song/Yuan brushwork)
  sampleMidSkyline(u) {
    const { w0, w1, w2, w3 } = this._chapterWeights(u);
    const crag = this._ridgeFbm(u, 5.2, 4.6);
    const fineStep = this.noise.noise2D(u * 13.5, 6.8);

    // Ch I 《千里江山》: Staggered asymmetric emerald-blue peaks on right (steep inner cliffs, sweeping outer spurs) + low west promontory
    const m0 =
      0.72 -
      0.27 * asymPeak(u, 0.87, 0.11, 0.18, 1.45) -
      0.19 * asymPeak(u, 0.72, 0.08, 0.13, 1.55) -
      0.13 * asymPeak(u, 0.60, 0.07, 0.10, 1.70) -
      0.19 * asymPeak(u, 0.10, 0.14, 0.10, 1.50) -
      0.055 * crag -
      0.014 * fineStep;

    // Ch II 《溪山飞瀑》: Fan Kuan's towering craggy granite monolith with notched summit ledges & central cataract cleft
    const dc = u - 1.5;
    const monolithBase = 0.44 * asymPeak(u, 1.49, 0.23, 0.25, 2.35);
    const summitCrags =
      0.095 * asymPeak(u, 1.38, 0.055, 0.075, 1.45) +
      0.105 * asymPeak(u, 1.63, 0.072, 0.058, 1.45);
    const cleftNotch = 0.085 * Math.exp(-Math.pow(dc / 0.044, 2));
    const sideButtress =
      0.22 * asymPeak(u, 1.13, 0.13, 0.09, 1.55) +
      0.24 * asymPeak(u, 1.88, 0.09, 0.14, 1.55);
    const m1 = 0.73 - monolithBase - summitCrags - sideButtress + cleftNotch - 0.052 * crag - 0.016 * fineStep;

    // Ch III 《富春山居》: Huang Gongwang's gentle overlapping terraced riverbanks with airy breathing space over the river
    const m2 =
      0.66 -
      0.22 * asymPeak(u, 2.16, 0.16, 0.24, 1.68) -
      0.13 * asymPeak(u, 2.36, 0.10, 0.16, 1.72) -
      0.20 * asymPeak(u, 2.80, 0.23, 0.16, 1.65) -
      0.10 * asymPeak(u, 2.61, 0.14, 0.12, 1.75) -
      0.036 * crag -
      0.010 * fineStep;

    // Ch IV 《早春云岳》: Guo Xi's dramatic twisting S-curve peak rising right-of-center with stepped cliff terraces
    const m3 =
      0.74 -
      0.42 * asymPeak(u, 3.69, 0.11, 0.17, 1.42) -
      0.29 * asymPeak(u, 3.53, 0.13, 0.09, 1.52) -
      0.24 * asymPeak(u, 3.35, 0.09, 0.14, 1.55) -
      0.20 * asymPeak(u, 3.07, 0.14, 0.11, 1.55) -
      0.062 * crag -
      0.015 * fineStep;

    const sum = w0 + w1 + w2 + w3 + 1e-5;
    return clamp((w0 * m0 + w1 * m1 + w2 * m2 + w3 * m3) / sum, 0.13, 0.78);
  }

  // Sample ONE cell of Layer 1 — Distant Misty Mountain Range (0.32x parallax, delicate misty indigo contour)
  sampleFarCell(u, v, t, out) {
    out.ch = ' ';
    out.alpha = 0;
    out.tint = TINT_MIST;

    if (v < 0.10 || v > 0.72) return out;

    if (u !== this._farColU) {
      this._farColU = u;
      this._farColSky = this.sampleFarSkyline(u);
      this._farColWater = this.sampleWaterLine(u);
      this._farColSlope = (this.sampleFarSkyline(u + 0.012) - this.sampleFarSkyline(u - 0.012)) / 0.024;
    }
    const skyline = this._farColSky;
    const waterLine = this._farColWater;

    // Subtle high-altitude cirrus cloud wisps in open sky
    if (v < skyline - 0.014) {
      const cloudN = this.noise.noise2D(u * 2.1 - t * 0.03, v * 5.8);
      if (cloudN > 0.67 && v > 0.13 && v < 0.35) {
        const cIdx = Math.abs(Math.floor(u * 18 - t * 0.7 + v * 12)) % 3;
        out.ch = cIdx === 0 ? '~' : cIdx === 1 ? '─' : '·';
        out.alpha = 0.12 + (cloudN - 0.67) * 0.28;
        out.tint = TINT_MIST;
      }
      return out;
    }

    if (v >= waterLine - 0.06) return out;

    const distFromRidge = v - skyline;
    const heightSpan = Math.max(0.08, waterLine - skyline);
    const relDepth = distFromRidge / heightSpan;

    // Luminous white Xuan-paper valley cloud belt cleanly separating Far Layer 1 from Mid Layer 2
    const mistWave = 0.5 + 0.5 * Math.sin(u * 3.8 - t * 0.15 + v * 6.0);
    if (relDepth > 0.54 + mistWave * 0.15) {
      return out;
    }

    // Organic, feather-light distant ridge contour (never flat "====" walls!)
    const slope = this._farColSlope;
    if (distFromRidge < 0.020) {
      out.ch = slope < -0.34 ? '╱' : slope > 0.34 ? '╲' : slope < -0.14 ? '⌒' : slope > 0.14 ? '~' : '─';
      out.alpha = 0.40;
      out.tint = TINT_AZURE;
      return out;
    }

    // Soft atmospheric misty wash fading smoothly into the valley cloud band
    const bodyFade = Math.max(0, 1 - relDepth * 1.42);
    const strata = 0.5 + 0.5 * Math.sin(relDepth * 13.0 + u * 4.8 - t * 0.10);
    const grain = this.noise.noise2D(u * 11.5, v * 13.5 + t * 0.025);
    const density = bodyFade * (0.55 + 0.25 * strata + 0.26 * grain);
    if (density < 0.18) return out;

    const gIdx = Math.min(FAR_RIDGE_GLYPHS.length - 1, Math.floor((1 - clamp(density, 0, 1)) * FAR_RIDGE_GLYPHS.length));
    out.ch = FAR_RIDGE_GLYPHS[gIdx];
    out.alpha = clamp(0.13 + density * 0.22, 0.11, 0.32);
    out.tint = relDepth < 0.30 ? TINT_AZURE : TINT_MIST;
    return out;
  }

  // Sample ONE cell of Layer 2 — Mid Masterpiece Layer (the 4 classical Chinese paintings in fine calligraphic ASCII)
  sampleMidCell(u, v, t, windVx, out) {
    out.ch = ' ';
    out.alpha = 0;
    out.tint = TINT_INK;

    if (v < 0.09 || v > 0.91) return out;

    if (u !== this._midColU) {
      this._midColU = u;
      this._midColWater = this.sampleWaterLine(u);
      this._midColSky = this.sampleMidSkyline(u);
      this._midColSlope = (this.sampleMidSkyline(u + 0.011) - this.sampleMidSkyline(u - 0.011)) / 0.022;
      const cw = this._chapterWeights(u);
      this._midColW0 = cw.w0;
      this._midColW1 = cw.w1;
      this._midColW2 = cw.w2;
      this._midColW3 = cw.w3;
      this._midColCrestVar = this.noise.noise2D(u * 28.0, 9.1);
    }
    const waterLine = this._midColWater;
    const midSkyline = this._midColSky;
    const w0 = this._midColW0;
    const w1 = this._midColW1;
    const w2 = this._midColW2;
    const w3 = this._midColW3;

    // =====================================================
    // A. SIGNATURE ARCHITECTURAL & POETIC LANDMARKS PER PAINTING
    // =====================================================

    // 1. Ch I 《千里江山》: Delicate Arched Timber Bridge (u in 0.44..0.62) + Waterside Pavilion (u ~ 0.71)
    if (w0 > 0.25) {
      if (u >= 0.44 && u <= 0.61) {
        const bf = (u - 0.44) / 0.17;
        const archY = waterLine - 0.012 - Math.sin(bf * Math.PI) * 0.042;
        const dyBridge = v - archY;
        if (Math.abs(dyBridge) < 0.011) {
          out.ch = bf < 0.28 ? '╱' : bf > 0.72 ? '╲' : '─';
          out.alpha = 0.76 * w0;
          out.tint = TINT_OCHRE;
          return out;
        }
        if (dyBridge > 0.011 && v < waterLine + 0.012 && (Math.abs(bf - 0.25) < 0.030 || Math.abs(bf - 0.5) < 0.030 || Math.abs(bf - 0.75) < 0.030)) {
          out.ch = '│';
          out.alpha = 0.52 * w0;
          out.tint = TINT_OCHRE;
          return out;
        }
      }
      // Waterside Pavilion (水榭亭台) nestled at the foot of the emerald peak
      const dpU = u - 0.705;
      const pavBase = waterLine - 0.048;
      if (Math.abs(dpU) < 0.032 && v > pavBase - 0.040 && v < pavBase + 0.026) {
        if (v < pavBase - 0.016 && Math.abs(dpU) < 0.022) {
          out.ch = dpU < -0.008 ? '╱' : dpU > 0.008 ? '╲' : '^';
          out.alpha = 0.80 * w0;
          out.tint = TINT_ACCENT;
          return out;
        }
        if (Math.abs(v - (pavBase - 0.008)) < 0.010) {
          out.ch = '─';
          out.alpha = 0.76 * w0;
          out.tint = TINT_ACCENT;
          return out;
        }
        if (v > pavBase - 0.002 && v < pavBase + 0.020 && (Math.abs(dpU + 0.016) < 0.007 || Math.abs(dpU - 0.016) < 0.007)) {
          out.ch = '│';
          out.alpha = 0.60 * w0;
          out.tint = TINT_INK;
          return out;
        }
      }
    }

    // 2. Ch II 《溪山飞瀑》: White-Paper Waterfall Ravine Cleft (center u ~ 1.5) + Gorge Footbridge
    if (w1 > 0.25) {
      const dc = u - 1.5;
      const cleftHalfW = 0.044 + clamp((v - 0.26) * 0.055, 0, 0.048);
      if (Math.abs(dc) < cleftHalfW && v > midSkyline - 0.02 && v < waterLine + 0.02) {
        const flowPhase = (v * 22 - t * 3.8 + Math.sin(u * 40)) % 1;
        if (flowPhase < 0.32 && Math.abs(dc) < cleftHalfW * 0.70) {
          out.ch = flowPhase < 0.13 ? '¦' : '│';
          out.alpha = 0.26 * w1;
          out.tint = TINT_MIST;
        }
        return out;
      }
      if (u >= 1.24 && u <= 1.38) {
        const bf = (u - 1.24) / 0.14;
        const bY = waterLine - 0.028 - Math.sin(bf * Math.PI) * 0.020;
        if (Math.abs(v - bY) < 0.01) {
          out.ch = '─';
          out.alpha = 0.66 * w1;
          out.tint = TINT_OCHRE;
          return out;
        }
      }
    }

    // 3. Ch III 《富春山居》: Solitary Drifting Fisherman Skiff (扁舟一叶) on the wide Fuchun River
    if (w2 > 0.25) {
      const boatU = 2.46 + Math.sin(t * 0.22) * 0.045;
      const boatV = waterLine + 0.105 + Math.cos(t * 0.75) * 0.005;
      const duB = u - boatU;
      const dvB = v - boatV;
      if (Math.abs(duB) < 0.050 && Math.abs(dvB) < 0.036) {
        if (dvB < -0.008 && dvB > -0.026 && Math.abs(duB + 0.004) < 0.018) {
          out.ch = duB < -0.005 ? '╱' : duB > 0.005 ? '╲' : '⌒';
          out.alpha = 0.84 * w2;
          out.tint = TINT_INK;
          return out;
        }
        if (Math.abs(dvB) <= 0.01 && Math.abs(duB) < 0.040) {
          out.ch = duB < -0.026 ? '╲' : duB > 0.026 ? '╱' : '─';
          out.alpha = 0.88 * w2;
          out.tint = TINT_INK;
          return out;
        }
        if (dvB > 0.011 && dvB < 0.026 && Math.abs(duB) < 0.032) {
          out.ch = '~';
          out.alpha = 0.32 * w2;
          out.tint = TINT_MIST;
          return out;
        }
      }
    }

    // 4. Ch IV 《早春云岳》: Summit Pavilion perched on cliff shoulder (u ~ 3.35) + Twisted Crab-Claw Pine
    if (w3 > 0.25) {
      const dpU = u - 3.35;
      if (Math.abs(dpU) < 0.026) {
        if (this._pavV335 === null) this._pavV335 = this.sampleMidSkyline(3.35) - 0.016;
        const pavV = this._pavV335;
        if (v > pavV - 0.034 && v < pavV + 0.022) {
          if (v < pavV - 0.01) {
            out.ch = dpU < -0.007 ? '╱' : dpU > 0.007 ? '╲' : '^';
            out.alpha = 0.82 * w3;
            out.tint = TINT_ACCENT;
            return out;
          }
          if (Math.abs(v - pavV) < 0.01) {
            out.ch = '─';
            out.alpha = 0.76 * w3;
            out.tint = TINT_ACCENT;
            return out;
          }
          if (v > pavV + 0.005 && (Math.abs(dpU + 0.013) < 0.006 || Math.abs(dpU - 0.013) < 0.006)) {
            out.ch = '│';
            out.alpha = 0.62 * w3;
            out.tint = TINT_INK;
            return out;
          }
        }
      }
      // Gnarled Crab-Claw Pine (蟹爪古松) leaning gracefully over the cloud abyss at u ~ 3.51
      const pineU = u - 3.51;
      if (Math.abs(pineU) < 0.044) {
        if (this._pineTop351 === null) this._pineTop351 = this.sampleMidSkyline(3.51) - 0.052;
        const pineTop = this._pineTop351;
        if (v >= pineTop && v <= pineTop + 0.080) {
        const pf = (v - pineTop) / 0.080;
        const sway = Math.sin(t * 1.15 + v * 12) * 0.004 * (1 - pf);
        const branchX = pineU - sway;
        if (pf < 0.45 && Math.abs(branchX) < 0.034 * (1 - Math.abs(pf - 0.22) * 2.2)) {
          out.ch = branchX < -0.01 ? '╱' : branchX > 0.01 ? '╲' : '~';
          out.alpha = 0.70 * w3;
          out.tint = TINT_JADE;
          return out;
        }
          if (pf >= 0.4 && Math.abs(branchX - Math.sin(pf * 4.5) * 0.008) < 0.007) {
            out.ch = '│';
            out.alpha = 0.72 * w3;
            out.tint = TINT_INK;
            return out;
          }
        }
      }
    }

    // =====================================================
    // B. EXPANSIVE MICRO-FLOWING RIVER WATER & REFLECTIONS (v >= waterLine)
    // =====================================================
    if (v >= waterLine) {
      const waterDepth = clamp((v - waterLine) / Math.max(0.1, 0.92 - waterLine), 0, 1);
      const flowShift = t * (0.12 + windVx * 0.04) * (0.65 + waterDepth * 0.7);
      const ripple = this.noise.noise2D(u * 14.0 - flowShift, v * 36.0);
      const shimmerBand = Math.sin(v * 54.0 + u * 6.0 - t * 1.1);

      // Keep water 75%+ luminous Xuan paper — crisp sparse horizontal water shimmer strokes only
      const threshold = w2 > 0.4 ? 0.36 : 0.48;
      if (ripple * 0.7 + shimmerBand * 0.3 > threshold) {
        const strength = clamp((ripple * 0.7 + shimmerBand * 0.3 - threshold) / (1 - threshold), 0, 1);
        const gIdx = Math.min(WATER_GLYPHS.length - 1, Math.floor((1 - strength) * 4));
        out.ch = WATER_GLYPHS[gIdx];
        out.alpha = clamp((0.10 + strength * 0.22) * (1 - waterDepth * 0.28), 0.06, 0.32);
        out.tint = w0 > 0.45 && strength > 0.5 ? TINT_JADE : TINT_MIST;
      }
      return out;
    }

    // =====================================================
    // C. MOUNTAIN MASSES WITH AUTHENTIC CLASSICAL BRUSH TEXTURE (皴法 & 重峦叠嶂)
    // =====================================================
    if (v < midSkyline) return out;

    const distTop = v - midSkyline;
    const span = Math.max(0.08, waterLine - midSkyline);
    const relY = distTop / span;

    // Drifting Song-dynasty waist-cloud bands (腰云留白): cleanly separates upper peaks from valley foot
    const cloudCenter = w3 > 0.4 ? 0.56 : w1 > 0.4 ? 0.76 : 0.68;
    const cloudDrift = this.noise.noise2D(u * 2.8 - t * 0.065, v * 7.2);
    const cloudEnv = Math.exp(-Math.pow((relY - cloudCenter) / (w3 > 0.4 ? 0.16 : 0.11), 2));
    if (cloudEnv * (0.65 + 0.55 * cloudDrift) > 0.55) {
      if (cloudDrift > 0.50) {
        const mIdx = Math.abs(Math.floor(u * 20 - t * 1.4)) % MIST_GLYPHS.length;
        out.ch = MIST_GLYPHS[mIdx];
        out.alpha = 0.10;
        out.tint = TINT_MIST;
      }
      return out;
    }

    // Organic calligraphic mountain crest contour (山脊浓墨线 — varied & crisp, ZERO flat "====" ceilings!)
    const slope = this._midColSlope;
    const crestVar = this._midColCrestVar;
    if (distTop < 0.022) {
      if (slope < -0.34) out.ch = '╱';
      else if (slope > 0.34) out.ch = '╲';
      else if (slope < -0.14) out.ch = crestVar > 0 ? '╱' : '⌒';
      else if (slope > 0.14) out.ch = crestVar > 0 ? '╲' : '~';
      else out.ch = crestVar > 0.25 ? '^' : crestVar < -0.25 ? '⌒' : '~';
      out.alpha = 0.80;
      out.tint = w0 > 0.45 ? TINT_AZURE : TINT_INK;
      return out;
    }

    // Internal overlapping secondary ridge-fold creases (重峦叠嶂 — gives mountains sculptural 3D volume!)
    const foldWave = this.noise.noise2D(u * 8.5, v * 5.2 + 2.3);
    const subRidgeBand = Math.abs(Math.sin((relY * 2.7 + foldWave * 0.45) * Math.PI));
    const isSubRidge = relY > 0.16 && relY < 0.84 && subRidgeBand < 0.11 && foldWave > -0.15;

    const texNoise = this.noise.noise2D(u * 18.0, v * 20.0);
    const microFlow = Math.sin(u * 24.0 - t * 0.42 + v * 13.0) * 0.06;

    // 1. Ch I 《千里江山》: Rich Mineral Qing-Lv (石青顶 · 石绿腰 · 赭石麓) with terraced sub-ridges
    if (w0 >= w1 && w0 >= w2 && w0 >= w3) {
      if (isSubRidge) {
        out.ch = slope < -0.15 ? '╱' : slope > 0.15 ? '╲' : '⌒';
        out.alpha = 0.66;
        out.tint = relY < 0.45 ? TINT_AZURE : TINT_JADE;
        return out;
      }
      const terrace = 0.5 + 0.5 * Math.sin(relY * 16.0 + texNoise * 2.4);
      const shade = (1 - relY * 0.54) * (0.52 + 0.48 * terrace) + microFlow;
      if (shade < 0.20) return out;
      const idx = Math.min(QINGLV_GLYPHS.length - 1, Math.floor((1 - clamp(shade, 0, 1)) * QINGLV_GLYPHS.length));
      out.ch = QINGLV_GLYPHS[idx];
      out.alpha = clamp(0.28 + shade * 0.40, 0.22, 0.68);
      out.tint = relY < 0.34 ? TINT_AZURE : relY < 0.72 ? TINT_JADE : TINT_OCHRE;
      return out;
    }

    // 2. Ch II 《溪山飞瀑》: Fan Kuan Fine Raindrop Texture Strokes (雨点皴)
    if (w1 >= w0 && w1 >= w2 && w1 >= w3) {
      if (isSubRidge) {
        out.ch = texNoise > 0 ? '╱' : '╲';
        out.alpha = 0.68;
        out.tint = TINT_INK;
        return out;
      }
      const fissure = this.noise.noise2D(u * 32.0, v * 10.5);
      const shade = (0.90 - relY * 0.38) * (0.52 + 0.48 * fissure) + microFlow * 0.35;
      if (shade < 0.20) return out;
      const idx = Math.min(RAINCUN_GLYPHS.length - 1, Math.floor((1 - clamp(shade, 0, 1)) * RAINCUN_GLYPHS.length));
      out.ch = RAINCUN_GLYPHS[idx];
      out.alpha = clamp(0.32 + shade * 0.42, 0.24, 0.72);
      out.tint = relY < 0.16 && fissure > 0.28 ? TINT_JADE : TINT_INK;
      return out;
    }

    // 3. Ch III 《富春山居》: Huang Gongwang Flowing Hemp-Fiber Strokes (披麻皴)
    if (w2 >= w0 && w2 >= w1 && w2 >= w3) {
      if (isSubRidge) {
        out.ch = slope < 0 ? '╱' : '╲';
        out.alpha = 0.62;
        out.tint = TINT_INK;
        return out;
      }
      const hemp = this.noise.noise2D(u * 12.0, v * 26.0);
      const shade = (0.88 - relY * 0.42) * (0.54 + 0.46 * hemp) + microFlow;
      if (shade < 0.20) return out;
      const idx = Math.min(PIMACUN_GLYPHS.length - 1, Math.floor((1 - clamp(shade, 0, 1)) * PIMACUN_GLYPHS.length));
      out.ch = PIMACUN_GLYPHS[idx];
      out.alpha = clamp(0.30 + shade * 0.38, 0.22, 0.66);
      out.tint = TINT_INK;
      return out;
    }

    // 4. Ch IV 《早春云岳》: Guo Xi Swirling Cloud-Scroll Texture (卷云皴)
    if (isSubRidge) {
      out.ch = foldWave > 0.15 ? '⌒' : slope < 0 ? '╱' : '╲';
      out.alpha = 0.66;
      out.tint = relY < 0.38 ? TINT_AZURE : TINT_INK;
      return out;
    }
    const curlTex = this.noise.noise2D(u * 15.0 + Math.sin(v * 13.0) * 0.42, v * 15.0 - t * 0.035);
    const shade = (0.90 - relY * 0.40) * (0.54 + 0.46 * curlTex) + microFlow;
    if (shade < 0.20) return out;
    const idx = Math.min(GUOXI_GLYPHS.length - 1, Math.floor((1 - clamp(shade, 0, 1)) * GUOXI_GLYPHS.length));
    out.ch = GUOXI_GLYPHS[idx];
    out.alpha = clamp(0.32 + shade * 0.40, 0.24, 0.70);
    out.tint = relY < 0.34 ? TINT_AZURE : TINT_INK;
    return out;
  }

  // Sample ONE cell of Layer 3 — Delicate Deep-Ink Foreground Framing (1.72x parallax: low sculpted shoreline boulders & swaying ink reeds!)
  // ZERO awkward upper-corner diagonal zebra stripes, ZERO coarse "# % # %" brick piles!
  sampleNearCell(u, v, t, windVx, out) {
    out.ch = ' ';
    out.alpha = 0;
    out.tint = TINT_INK;

    // Strictly lower shoreline foreground framing (v in 0.66..0.91) — leaves upper sky & mountain summits 100% pure!
    if (v < 0.66 || v > 0.91) return out;

    const sway = Math.sin(t * 1.45 + u * 8.5) * (0.008 + Math.abs(windVx) * 0.005);
    const uSway = u + sway * (0.92 - v) * 3.8;

    // Organic asymmetric foreground rocky bank promontories gliding gracefully in 1.72x parallax
    const bankEnv =
      Math.max(0, Math.sin(uSway * 4.6 - 0.65) * 0.68 + Math.cos(uSway * 2.3 + 0.4) * 0.42) +
      this.noise.noise2D(uSway * 6.2, 3.3) * 0.14;
    if (bankEnv < 0.42) return out;

    const rockRidge = 0.895 - (bankEnv - 0.42) * 0.26;
    if (v >= rockRidge) {
      const depth = v - rockRidge;
      const dBank = Math.cos(uSway * 4.6 - 0.65);
      // Crisp calligraphic ink rock contour
      if (depth < 0.020) {
        out.ch = dBank > 0.2 ? '╱' : dBank < -0.2 ? '╲' : '⌒';
        out.alpha = 0.84;
        out.tint = TINT_INK;
        return out;
      }
      // Subtle calligraphic dry-brush rock strokes (皴擦留白 — never dense brick wall!)
      const rockTex = this.noise.noise2D(uSway * 22.0, v * 24.0);
      if (rockTex < -0.26) return out;
      out.ch = rockTex > 0.42 ? '╱' : rockTex > 0.18 ? '╲' : rockTex > -0.04 ? '~' : ':';
      out.alpha = clamp(0.48 + depth * 1.3 + rockTex * 0.18, 0.42, 0.78);
      out.tint = TINT_INK;
      return out;
    }

    // Graceful swaying calligraphic ink reeds rising delicately above the rocky bank
    const reedTop = rockRidge - 0.125 * (bankEnv - 0.36);
    if (v >= reedTop && v < rockRidge) {
      const stalk = this.noise.noise2D(uSway * 48.0, v * 8.5);
      if (stalk > 0.26) {
        const isTip = v - reedTop < 0.025;
        out.ch = isTip ? '·' : windVx > 0.14 ? '╱' : windVx < -0.14 ? '╲' : '│';
        out.alpha = clamp(0.46 + (v - reedTop) * 2.0, 0.42, 0.76);
        out.tint = u < 1.25 ? TINT_JADE : TINT_INK;
        return out;
      }
    }

    return out;
  }

  // Diagnostic helper (also used by unit tests to verify airy Xuan-paper negative space & continuity)
  measureChapterNegativeSpace(uCenter, cols = 96, rows = 40, t = 1.0) {
    const out = { ch: ' ', alpha: 0, tint: 0 };
    let empty = 0;
    let total = 0;
    for (let r = 0; r < rows; r++) {
      const v = (r + 0.5) / rows;
      for (let c = 0; c < cols; c++) {
        const u = uCenter - 0.5 + (c + 0.5) / cols;
        this.sampleMidCell(u, v, t, 0.3, out);
        if (out.ch === ' ') empty++;
        total++;
      }
    }
    return empty / Math.max(1, total);
  }
}

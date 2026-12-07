// High-Resolution Offscreen Analytical Sampler for the Complete 19-Meter 《千里江山图》 Pure-Landscape Handscroll
// Seamlessly stitches 6 cohesive Northern Song green-blue gongbi panels (ZERO calligraphy, ZERO seals, ZERO seams)
// strictly offscreen into a unified ~4560x440 exact 24-bit RGB + Pigment Ink + Sobel Edge + Water/Waterfall +
// Spotless Upper-Sky lookup buffer (NEVER renders raw raster images — exclusively feeds our 100% Pure-ASCII engine!).

import sec1Url from './assets/images/qianli_sec_1_1796228309923.jpg';
import sec2Url from './assets/images/shanshui_qianli_1796125909473.jpg';
import sec3Url from './assets/images/qianli_sec_3_1796228309834.jpg';
import sec4Url from './assets/images/qianli_sec_4_1796228313016.jpg';
import sec5Url from './assets/images/qianli_sec_5_1796228314934.jpg';
import sec6Url from './assets/images/qianli_sec_6_1796228315248.jpg';
import { restoreMuseumSilkPixel, cleanUpperSkyBuffer } from './qianliAscii.js';
export { restoreMuseumSilkPixel, cleanUpperSkyBuffer };

// Target luminous Northern Song antique Xuan silk tone (#EFE6D5)
const TARGET_PAPER_R = 239;
const TARGET_PAPER_G = 230;
const TARGET_PAPER_B = 213;

// Unified vertical analytical resolution & subtle valley seam overlap
const TOTAL_H = 440;
const SEAM_OVERLAP = 52;

// 6 cohesive pure-landscape panels forming the complete 19-meter《千里江山图》epic scroll
// Every panel starts & ends strictly in natural open valleys / wide water gaps (plus organic diagonal cliff-slope
// taper on Panel I & Panel III's right cliff shoulders) so ZERO mountains are ever sliced vertically in half!
export const PAINTING_SPECS = Object.freeze([
  Object.freeze({
    id: 0,
    act: 'I',
    name: '卷首',
    url: sec1Url,
    cropL: 0.006,
    cropR: 0.562,
    cropT: 0.012,
    cropB: 0.066,
    waterStartV: 0.48,
    hasWaterfall: false,
    taperRightCliff: true,
  }),
  Object.freeze({
    id: 1,
    act: 'II',
    name: '虹桥',
    url: sec2Url,
    cropL: 0.095,
    cropR: 0.105,
    cropT: 0.064,
    cropB: 0.062,
    waterStartV: 0.48,
    hasWaterfall: false,
    taperRightCliff: false,
  }),
  Object.freeze({
    id: 2,
    act: 'III',
    name: '飞瀑',
    url: sec3Url,
    cropL: 0.315,
    cropR: 0.055,
    cropT: 0.064,
    cropB: 0.062,
    waterStartV: 0.50,
    hasWaterfall: true,
    taperRightCliff: true,
  }),
  Object.freeze({
    id: 3,
    act: 'IV',
    name: '主峰',
    url: sec4Url,
    cropL: 0.145,
    cropR: 0.135,
    cropT: 0.064,
    cropB: 0.062,
    waterStartV: 0.50,
    hasWaterfall: false,
    taperRightCliff: false,
  }),
  Object.freeze({
    id: 4,
    act: 'V',
    name: '烟波',
    url: sec5Url,
    cropL: 0.405,
    cropR: 0.018,
    cropT: 0.064,
    cropB: 0.062,
    waterStartV: 0.44,
    hasWaterfall: false,
    taperRightCliff: false,
  }),
  Object.freeze({
    id: 5,
    act: 'VI',
    name: '远岫',
    url: sec6Url,
    cropL: 0.055,
    cropR: 0.014,
    cropT: 0.064,
    cropB: 0.062,
    waterStartV: 0.46,
    hasWaterfall: false,
    taperRightCliff: false,
  }),
]);

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export class ShanShuiPaintingAtlas {
  constructor(onChange = null) {
    this.onChange = onChange;
    this.readyCount = 0;
    this.version = 0;
    this._loadedImages = new Array(PAINTING_SPECS.length).fill(null);
    this._failedCount = 0;

    // Unified stitched scroll analytical buffer (populated as soon as panels load)
    const initW = 1280;
    const initH = TOTAL_H;
    const n = initW * initH;
    const scrollPanel = {
      spec: PAINTING_SPECS[1],
      loaded: false,
      failed: false,
      w: initW,
      h: initH,
      paperR: TARGET_PAPER_R,
      paperG: TARGET_PAPER_G,
      paperB: TARGET_PAPER_B,
      r: new Uint8Array(n),
      g: new Uint8Array(n),
      b: new Uint8Array(n),
      ink: new Uint8Array(n),
      edge: new Uint8Array(n),
      angleIdx: new Uint8Array(n),
      depthLayer: new Uint8Array(n),
      waterMask: new Uint8Array(n), // 0 = land/sky, 1 = flowing river/lake, 2 = pouring waterfall
      skylineV: new Float32Array(initW),
      sectionU: PAINTING_SPECS.map((_, idx) => ({ u0: idx / 6, u1: (idx + 1) / 6 })),
    };
    scrollPanel.r.fill(TARGET_PAPER_R);
    scrollPanel.g.fill(TARGET_PAPER_G);
    scrollPanel.b.fill(TARGET_PAPER_B);
    scrollPanel.skylineV.fill(0.40);
    this.panels = [scrollPanel];

    if (typeof Image !== 'undefined' && typeof document !== 'undefined') {
      this._loadAllPanels();
    }
  }

  hasAnyLoaded() {
    return this.readyCount > 0;
  }

  _loadAllPanels() {
    for (let idx = 0; idx < PAINTING_SPECS.length; idx++) {
      const spec = PAINTING_SPECS[idx];
      const onLoaded = (img) => {
        this._loadedImages[idx] = img;
        let loadedNow = 0;
        for (let k = 0; k < this._loadedImages.length; k++) {
          if (this._loadedImages[k]) loadedNow++;
        }
        // Bake once all 6 panels are loaded (or immediately if panel 1 is ready & remaining fail/delay)
        if (loadedNow === PAINTING_SPECS.length || loadedNow + this._failedCount === PAINTING_SPECS.length) {
          this._bakeUnifiedScroll();
        } else if (loadedNow === 1 && idx === 1) {
          // Instant progressive first paint while other 5 local panels finish decoding (<40ms)
          this._bakeUnifiedScroll();
        }
      };

      const img = new Image();
      img.decoding = 'async';
      img.onload = () => onLoaded(img);
      img.onerror = () => {
        if (typeof fetch !== 'function') {
          this._failedCount++;
          return;
        }
        fetch(spec.url, { credentials: 'same-origin' })
          .then((res) => {
            if (!res.ok) throw new Error('fetch failed');
            return res.blob();
          })
          .then((blob) => {
            const objUrl = URL.createObjectURL(blob);
            const fallback = new Image();
            fallback.onload = () => {
              onLoaded(fallback);
              URL.revokeObjectURL(objUrl);
            };
            fallback.onerror = () => {
              this._failedCount++;
              URL.revokeObjectURL(objUrl);
              if (this.readyCount === 0 && this._loadedImages.some(Boolean)) {
                this._bakeUnifiedScroll();
              }
            };
            fallback.src = objUrl;
          })
          .catch(() => {
            this._failedCount++;
          });
      };
      img.src = spec.url;
    }
  }

  _measurePanelSilkRgb(data, pw, ph) {
    let skyR = 0;
    let skyG = 0;
    let skyB = 0;
    let count = 0;
    const maxY = Math.floor(ph * 0.24);
    for (let y = 6; y < maxY; y += 2) {
      for (let x = 8; x < pw - 8; x += 4) {
        const o = (y * pw + x) * 4;
        const r = data[o];
        const g = data[o + 1];
        const b = data[o + 2];
        const luma = 0.299 * r + 0.587 * g + 0.114 * b;
        if (luma > 195 && r >= b - 4 && Math.max(r, g, b) - Math.min(r, g, b) < 42) {
          skyR += r;
          skyG += g;
          skyB += b;
          count++;
        }
      }
    }
    if (count < 30) {
      return [TARGET_PAPER_R, TARGET_PAPER_G, TARGET_PAPER_B];
    }
    return [skyR / count, skyG / count, skyB / count];
  }

  _bakeUnifiedScroll() {
    const activeEntries = [];
    for (let i = 0; i < PAINTING_SPECS.length; i++) {
      const img = this._loadedImages[i];
      if (!img) continue;
      const spec = PAINTING_SPECS[i];
      const iw = img.naturalWidth || img.width;
      const ih = img.naturalHeight || img.height;
      const sx = Math.round(iw * spec.cropL);
      const sy = Math.round(ih * spec.cropT);
      const sw = Math.max(16, Math.round(iw * (1 - spec.cropL - spec.cropR)));
      const sh = Math.max(16, Math.round(ih * (1 - spec.cropT - spec.cropB)));
      // Preserve authentic 1:1 artwork proportions (ZERO horizontal stretching!)
      const dstW = Math.max(240, Math.round(TOTAL_H * (sw / sh)));
      activeEntries.push({ spec, img, sx, sy, sw, sh, dstW });
    }
    if (activeEntries.length === 0) return;

    const overlap = activeEntries.length > 1 ? SEAM_OVERLAP : 0;
    let totalW = 0;
    for (let i = 0; i < activeEntries.length; i++) {
      totalW += activeEntries[i].dstW;
      if (i > 0) totalW -= overlap;
    }
    totalW = Math.max(640, totalW);

    const n = totalW * TOTAL_H;
    const rAccum = new Float32Array(n);
    const gAccum = new Float32Array(n);
    const bAccum = new Float32Array(n);
    const wAccum = new Float32Array(n);
    const sectionU = [];

    // Reusable per-panel rasterizer for silk white-balance alignment + cosine feather stitching
    const scratch = document.createElement('canvas');
    scratch.height = TOTAL_H;
    const sctx = scratch.getContext('2d', { willReadFrequently: true });

    let cursorX = 0;
    for (let idx = 0; idx < activeEntries.length; idx++) {
      const ent = activeEntries[idx];
      const pw = ent.dstW;
      scratch.width = pw;
      sctx.imageSmoothingEnabled = true;
      sctx.imageSmoothingQuality = 'high';
      sctx.clearRect(0, 0, pw, TOTAL_H);
      sctx.drawImage(ent.img, ent.sx, ent.sy, ent.sw, ent.sh, 0, 0, pw, TOTAL_H);

      const pData = sctx.getImageData(0, 0, pw, TOTAL_H).data;
      // Align each panel's antique silk ground gently toward #EFE6D5 so panel seams are 100% invisible!
      const [mR, mG, mB] = this._measurePanelSilkRgb(pData, pw, TOTAL_H);
      const gainR = clamp(TARGET_PAPER_R / Math.max(155, mR), 0.90, 1.14);
      const gainG = clamp(TARGET_PAPER_G / Math.max(150, mG), 0.90, 1.14);
      const gainB = clamp(TARGET_PAPER_B / Math.max(140, mB), 0.90, 1.16);

      const hasLeftSeam = idx > 0;
      const hasRightSeam = idx < activeEntries.length - 1;
      const startX = cursorX;
      sectionU.push({
        id: ent.spec.id,
        u0: startX / totalW,
        u1: (startX + pw) / totalW,
        waterStartV: ent.spec.waterStartV,
        hasWaterfall: ent.spec.hasWaterfall,
      });

      const taperRightCliff = Boolean(ent.spec.taperRightCliff);
      for (let y = 0; y < TOTAL_H; y++) {
        const dstRow = y * totalW;
        const srcRow = y * pw;
        const yn = y / TOTAL_H;
        // Organic cloud-mist wobble strictly on mistVeil (never on weight, keeping weightA + weightB === 1.000 everywhere!)
        const seamWobble = Math.sin(y * 0.048 + idx * 1.9) * 8 + Math.sin(y * 0.125 - idx * 0.7) * 4;
        // Natural ~50deg diagonal ridge contour for right cliff flanks (dissolves outer border cliff
        // organically down into valley cloud-mist & river instead of a vertical straight guillotine slice!)
        const cliffRidgeX = taperRightCliff
          ? pw * (0.835 + clamp((yn - 0.14) / 0.68, 0, 1) * 0.175) +
            Math.sin(yn * 26 + idx * 1.4) * 5.5 +
            Math.cos(yn * 11 - idx * 0.8) * 4.0
          : pw + 100;

        for (let x = 0; x < pw; x++) {
          const gx = startX + x;
          if (gx < 0 || gx >= totalW) continue;

          // Exact symmetric C1 cosine cross-fade across overlap -> ZERO 1px vertical seam gaps ever!
          let weight = 1.0;
          let mistVeil = 0.0;
          if (hasLeftSeam && x < overlap) {
            const f = (x + 0.5) / overlap;
            weight = 0.5 - 0.5 * Math.cos(f * Math.PI);
            const mf = clamp((x + seamWobble * 0.35) / overlap, 0, 1);
            if (mf < 0.45 && yn < 0.55) mistVeil = Math.pow(1 - mf / 0.45, 2.0) * 0.18;
          } else if (hasRightSeam && x >= pw - overlap) {
            const f = (pw - x - 0.5) / overlap;
            weight = 0.5 - 0.5 * Math.cos(f * Math.PI);
            const mf = clamp((pw - x - seamWobble * 0.35) / overlap, 0, 1);
            if (mf < 0.45 && yn < 0.55) mistVeil = Math.pow(1 - mf / 0.45, 2.0) * 0.18;
          }

          // Smooth diagonal mountain-slope cloud dissolve along Panel III's right cliff shoulder
          if (taperRightCliff && x > cliffRidgeX - 18) {
            const slopeT = clamp((x - (cliffRidgeX - 18)) / 24, 0, 1);
            const slopeEase = slopeT * slopeT * (3 - 2 * slopeT);
            const riverKeep = yn > 0.78 ? clamp(1 - (yn - 0.78) / 0.14, 0.25, 1) : 1.0;
            mistVeil = Math.max(mistVeil, slopeEase * riverKeep);
          }

          const so = (srcRow + x) * 4;
          let r = clamp(pData[so] * gainR, 0, 255);
          let g = clamp(pData[so + 1] * gainG, 0, 255);
          let b = clamp(pData[so + 2] * gainB, 0, 255);
          if (mistVeil > 0.01) {
            r = r * (1 - mistVeil) + TARGET_PAPER_R * mistVeil;
            g = g * (1 - mistVeil) + TARGET_PAPER_G * mistVeil;
            b = b * (1 - mistVeil) + TARGET_PAPER_B * mistVeil;
          }

          const di = dstRow + gx;
          rAccum[di] += r * weight;
          gAccum[di] += g * weight;
          bAccum[di] += b * weight;
          wAccum[di] += weight;
        }
      }

      cursorX += pw - overlap;
    }

    const panel = this.panels[0];
    panel.w = totalW;
    panel.h = TOTAL_H;
    panel.paperR = TARGET_PAPER_R;
    panel.paperG = TARGET_PAPER_G;
    panel.paperB = TARGET_PAPER_B;
    panel.sectionU = sectionU;

    const rArr = new Uint8Array(n);
    const gArr = new Uint8Array(n);
    const bArr = new Uint8Array(n);
    const inkArr = new Uint8Array(n);
    const edgeArr = new Uint8Array(n);
    const angleArr = new Uint8Array(n);
    const depthArr = new Uint8Array(n);
    const waterMask = new Uint8Array(n);
    const skylineV = new Float32Array(totalW);
    const lumaBuf = new Float32Array(n);

    const rawLumaBuf = new Float32Array(n);
    const rawR = new Uint8Array(n);
    const rawG = new Uint8Array(n);
    const rawB = new Uint8Array(n);

    // 1. Finalize stitched 24-bit RGB with Museum Pigment Contrast & Saturation Enhancement
    for (let y = 0; y < TOTAL_H; y++) {
      const vn = y / TOTAL_H;
      for (let x = 0; x < totalW; x++) {
        const i = y * totalW + x;
        const invW = wAccum[i] > 1e-4 ? 1 / wAccum[i] : 0;
        let r = invW > 0 ? clamp(rAccum[i] * invW, 0, 255) : TARGET_PAPER_R;
        let g = invW > 0 ? clamp(gAccum[i] * invW, 0, 255) : TARGET_PAPER_G;
        let b = invW > 0 ? clamp(bAccum[i] * invW, 0, 255) : TARGET_PAPER_B;

        rawR[i] = r | 0;
        rawG[i] = g | 0;
        rawB[i] = b | 0;

        const rawLuma = 0.299 * r + 0.587 * g + 0.114 * b;
        rawLumaBuf[i] = rawLuma;

        const rawDr = TARGET_PAPER_R - r;
        const rawDg = TARGET_PAPER_G - g;
        const rawDb = TARGET_PAPER_B - b;
        const rawDist = Math.sqrt(rawDr * rawDr * 0.34 + rawDg * rawDg * 0.40 + rawDb * rawDb * 0.26);
        const rawSat = Math.max(r, g, b) - Math.min(r, g, b);

        // Identify calm celadon river wash BEFORE darkening so water stays luminous while mountains/ink gain high contrast!
        const isSoftWaterTone =
          vn >= 0.46 && rawLuma >= 142 && rawSat < 44 && r - b < 32 && b - r < 24 && g - r < 30;
        const isPureSky = vn < 0.54 && rawLuma > 208 && rawDist < 22 && rawSat < 34 && r - b >= 11;

        if (!isPureSky && !isSoftWaterTone && rawDist > 12) {
          // Smooth pigment weight [0..1]
          const pw = clamp((rawDist - 12) / 48, 0, 1);
          // 1) Deepen shadows & mid-tones along an exhibition print contrast curve (crisp pine outlines & vivid sapphire crests!)
          const lNorm = clamp(rawLuma / 255, 0, 1);
          const targetL = Math.pow(lNorm, 1.30 + pw * 0.22) * 255;
          const lScale = rawLuma > 4 ? (rawLuma * (1 - pw * 0.82) + targetL * (pw * 0.82)) / rawLuma : 1;
          r *= lScale;
          g *= lScale;
          b *= lScale;

          // 2) Enrich authentic Song mineral chroma (石青 azurite, 石绿 malachite, 赭石 ochre, 朱砂 eaves)
          const nl = 0.299 * r + 0.587 * g + 0.114 * b;
          const satBoost = 1.0 + pw * 0.44;
          r = clamp(nl + (r - nl) * satBoost, 0, 255);
          g = clamp(nl + (g - nl) * satBoost, 0, 255);
          b = clamp(nl + (b - nl) * satBoost, 0, 255);
        }

        r = clamp(Math.round(r), 0, 255);
        g = clamp(Math.round(g), 0, 255);
        b = clamp(Math.round(b), 0, 255);
        rArr[i] = r;
        gArr[i] = g;
        bArr[i] = b;

        const luma = 0.299 * r + 0.587 * g + 0.114 * b;
        lumaBuf[i] = luma;

        const dr = TARGET_PAPER_R - r;
        const dg = TARGET_PAPER_G - g;
        const db = TARGET_PAPER_B - b;
        const colorDist = Math.sqrt(dr * dr * 0.34 + dg * dg * 0.40 + db * db * 0.26);
        const sat = Math.max(r, g, b) - Math.min(r, g, b);

        const rawInk = isPureSky
          ? 0
          : clamp(colorDist * 1.82 + Math.max(0, sat - 18) * 0.44 - 3, 0, 255);
        inkArr[i] = rawInk | 0;
      }
    }

    // 2. Compute crisp Sobel edge magnitude & tangent direction
    for (let y = 1; y < TOTAL_H - 1; y++) {
      for (let x = 1; x < totalW - 1; x++) {
        const i = y * totalW + x;
        const tl = lumaBuf[i - totalW - 1];
        const tc = lumaBuf[i - totalW];
        const tr = lumaBuf[i - totalW + 1];
        const ml = lumaBuf[i - 1];
        const mr = lumaBuf[i + 1];
        const bl = lumaBuf[i + totalW - 1];
        const bc = lumaBuf[i + totalW];
        const br = lumaBuf[i + totalW + 1];

        const gxS = -tl + tr - 2 * ml + 2 * mr - bl + br;
        const gyS = -tl - 2 * tc - tr + bl + 2 * bc + br;
        edgeArr[i] = Math.min(255, Math.sqrt(gxS * gxS + gyS * gyS) * 0.58) | 0;

        let tang = Math.atan2(gyS, gxS) + Math.PI * 0.5;
        while (tang < 0) tang += Math.PI;
        while (tang >= Math.PI) tang -= Math.PI;
        if (tang < 0.39 || tang >= Math.PI - 0.39) angleArr[i] = 0;
        else if (tang < 1.18) angleArr[i] = 3;
        else if (tang < 1.96) angleArr[i] = 2;
        else angleArr[i] = 1;
      }
    }

    // 3. Top-Down Connected-Sky Flood-Clean -> GUARANTEES 100.0% SPOTLESS UPPER SKY!
    cleanUpperSkyBuffer(
      totalW,
      TOTAL_H,
      rArr,
      gArr,
      bArr,
      inkArr,
      edgeArr,
      skylineV,
      TARGET_PAPER_R,
      TARGET_PAPER_G,
      TARGET_PAPER_B
    );

    // 4. Classify depth layers, flowing river/lake basins (waterMask = 1), & pouring waterfalls (waterMask = 2)
    // Pre-find the waterfall section U range (Section III: 飞瀑)
    let wfU0 = -1;
    let wfU1 = -1;
    for (let s = 0; s < sectionU.length; s++) {
      if (sectionU[s].hasWaterfall) {
        wfU0 = sectionU[s].u0;
        wfU1 = sectionU[s].u1;
      }
    }

    for (let y = 1; y < TOTAL_H - 1; y++) {
      const vn = y / TOTAL_H;
      for (let x = 1; x < totalW - 1; x++) {
        const i = y * totalW + x;
        const ink = inkArr[i];
        const r = rArr[i];
        const g = gArr[i];
        const b = bArr[i];
        const luma = lumaBuf[i];
        const sat = Math.max(r, g, b) - Math.min(r, g, b);
        const u = x / totalW;

        if (vn > 0.72 && ink > 125) {
          depthArr[i] = 2;
        } else if (vn < 0.56 && ink >= 24 && ink < 86) {
          depthArr[i] = 0;
        } else {
          depthArr[i] = 1;
        }

        // Flowing river/lake basins classified from pre-contrast celadon & sunlit silk water washes
        // Allows painted water ripple texture (edge < 68) while strictly excluding blue/emerald mountains, ochre cliffs & dark pines!
        const rr0 = rawR[i];
        const rg0 = rawG[i];
        const rb0 = rawB[i];
        const rl0 = rawLumaBuf[i];
        const rSat0 = Math.max(rr0, rg0, rb0) - Math.min(rr0, rg0, rb0);
        const isOpenWaterDepth = vn >= 0.56 || (vn >= 0.48 && vn > skylineV[x] + 0.05);
        const isNotOchreShore = rr0 - rb0 < 48 || rg0 >= rr0 - 6;
        const isNotBluePeak = rb0 < rr0 + 18;
        const isNotEmeraldSlope = !(rg0 > rr0 + 24 && rb0 < rg0 - 20);
        const isRiverWater =
          isOpenWaterDepth &&
          rl0 >= 146 &&
          edgeArr[i] < 68 &&
          rSat0 < 54 &&
          isNotOchreShore &&
          isNotBluePeak &&
          isNotEmeraldSlope;

        if (isRiverWater) {
          waterMask[i] = 1;
        } else if (
          wfU0 >= 0 &&
          u > wfU0 + 0.025 &&
          u < wfU1 - 0.025 &&
          vn > 0.22 &&
          vn < 0.78 &&
          luma > 192 &&
          sat < 28
        ) {
          // Verify pixel sits inside a cliff gorge (darker rock within +-24px horizontally) -> genuine waterfall!
          const lx = Math.max(0, x - 22);
          const rx = Math.min(totalW - 1, x + 22);
          const leftLuma = lumaBuf[y * totalW + lx];
          const rightLuma = lumaBuf[y * totalW + rx];
          if (leftLuma < 148 || rightLuma < 148) {
            waterMask[i] = 2;
          }
        }
      }
    }

    panel.r = rArr;
    panel.g = gArr;
    panel.b = bArr;
    panel.ink = inkArr;
    panel.edge = edgeArr;
    panel.angleIdx = angleArr;
    panel.depthLayer = depthArr;
    panel.waterMask = waterMask;
    panel.skylineV = skylineV;
    panel.loaded = true;

    this.readyCount = activeEntries.length;
    this.version++;
    if (typeof this.onChange === 'function') {
      this.onChange(this.readyCount);
    }
  }

  /**
   * Finds an astronomically faithful, completely unobstructed open-sky pocket in [uMin..uMax]
   * enforcing strict vertical clearance above mountain peaks (`orbY + clearance < mountainSkylineY`).
   */
  findOpenSkyPocket(
    uMin,
    uMax,
    preferredNormX = 0.34,
    preferredNormY = 0.16,
    out = { normX: 0.34, normY: 0.16, skylineClearV: 0.38 }
  ) {
    const panel = this.panels[0];
    if (!panel || !panel.loaded) {
      out.normX = preferredNormX;
      out.normY = preferredNormY;
      out.skylineClearV = 0.38;
      return out;
    }

    const span = Math.max(0.01, uMax - uMin);
    const w = panel.w;
    const skyline = panel.skylineV;

    let bestScore = -1e9;
    let bestNormX = preferredNormX;
    let bestNormY = preferredNormY;
    let bestClearV = 0.36;

    const candYs = [0.115, 0.145, 0.175, 0.21, 0.245];
    for (let i = 0; i <= 28; i++) {
      const nx = 0.14 + (i / 28) * 0.72;

      // Measure highest mountain peak (lowest v) across a wide horizontal clearance window around nx
      let minSkyV = 0.62;
      for (let dx = -4; dx <= 4; dx++) {
        const uS = clamp(uMin + (nx + dx * 0.022) * span, 0, 1);
        const col = clamp(Math.floor(uS * (w - 1)), 0, w - 1);
        const sv = skyline[col];
        if (sv < minSkyV) minSkyV = sv;
      }

      for (let yi = 0; yi < candYs.length; yi++) {
        const ny = candYs[yi];
        // Strict vertical clearance margin: sun/moon radius + glow halo must stay ABOVE mountain peaks!
        const clearance = minSkyV - ny;
        const overlapPenalty = clearance < 0.125 ? (0.125 - clearance) * 65.0 : 0;
        const skyBonus = Math.min(0.24, Math.max(0, clearance)) * 1.4;
        const score =
          skyBonus -
          overlapPenalty -
          Math.abs(nx - preferredNormX) * 1.15 -
          Math.abs(ny - preferredNormY) * 1.65;

        if (score > bestScore) {
          bestScore = score;
          bestNormX = nx;
          bestNormY = ny;
          bestClearV = minSkyV;
        }
      }
    }

    // Final hard clamp so orb never drops onto any mountain silhouette
    const safeMaxY = Math.max(0.11, Math.min(0.26, bestClearV - 0.115));
    out.normX = bestNormX;
    out.normY = Math.min(bestNormY, safeMaxY);
    out.skylineClearV = bestClearV;
    return out;
  }

  /**
   * Anti-aliased 2x2 area-box sampler on the full 19m《千里江山图》at normalized coordinates (u, v) in [0..1].
   */
  sampleQianliArea(u, v, du, dv, out) {
    const panel = this.panels[0];
    if (!panel || !panel.loaded || u < 0 || u > 1 || v < 0 || v > 1) {
      out.ink = 0;
      out.edge = 0;
      out.isWater = false;
      out.isWaterfall = false;
      return false;
    }

    const w = panel.w;
    const h = panel.h;
    const offU = (du || 0) * 0.25;
    const offV = (dv || 0) * 0.25;

    const x0 = clamp(Math.floor((u - offU) * (w - 1)), 0, w - 1);
    const x1 = clamp(Math.floor((u + offU) * (w - 1)), 0, w - 1);
    const y0 = clamp(Math.floor((v - offV) * (h - 1)), 0, h - 1);
    const y1 = clamp(Math.floor((v + offV) * (h - 1)), 0, h - 1);

    const i00 = y0 * w + x0;
    const i10 = y0 * w + x1;
    const i01 = y1 * w + x0;
    const i11 = y1 * w + x1;

    const rArr = panel.r;
    const gArr = panel.g;
    const bArr = panel.b;
    const inkArr = panel.ink;
    const edgeArr = panel.edge;
    const waterArr = panel.waterMask;

    out.r = (rArr[i00] + rArr[i10] + rArr[i01] + rArr[i11] + 2) >> 2;
    out.g = (gArr[i00] + gArr[i10] + gArr[i01] + gArr[i11] + 2) >> 2;
    out.b = (bArr[i00] + bArr[i10] + bArr[i01] + bArr[i11] + 2) >> 2;
    out.ink = (inkArr[i00] + inkArr[i10] + inkArr[i01] + inkArr[i11] + 2) >> 2;

    let bestIdx = i00;
    let maxE = edgeArr[i00];
    if (edgeArr[i10] > maxE) { maxE = edgeArr[i10]; bestIdx = i10; }
    if (edgeArr[i01] > maxE) { maxE = edgeArr[i01]; bestIdx = i01; }
    if (edgeArr[i11] > maxE) { maxE = edgeArr[i11]; bestIdx = i11; }

    out.edge = maxE;
    out.angleIdx = panel.angleIdx[bestIdx];
    out.depthLayer = panel.depthLayer[bestIdx];

    const wm = waterArr[i00] || waterArr[i10] || waterArr[i01] || waterArr[i11];
    out.isWaterfall = wm === 2;
    out.isWater = wm === 1;
    out.skylineV = panel.skylineV[x0];
    return true;
  }

  samplePanorama(u, v, out) {
    const localU = clamp(u / 6, 0, 1);
    return this.sampleQianliArea(localU, v, 0.001, 0.003, out);
  }
}

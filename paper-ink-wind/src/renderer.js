// DPR-Aware True-3D Optical Paper, Living Flowing ASCII & Fluid Prism Renderer:
// Plane 0 (#canvas-far): Celestial Sun/Moon Halo + 4-Layer 3D-Parallax Sumi-e Mountains + Far Wind Contours
// Plane 2 (#canvas-main): 3D Architectural Silk-Scroll Depth Planes + Volumetric 3D ASCII Glyphs +
//   Living Flowing 3D Chinese Calligraphy Monuments (风/石/峡/影/裁) + 3D Perched Sparrow & Plum Branch +
//   Controllable Liquid Iridescent Prism Streams + 4-Ink-Bucket Enriched ASCII Wind + Wet/Dry Ink + Cast Shards
// Plane 4 (#canvas-fg): Large Depth-of-Field Foreground Calligraphic Strokes & Near-Camera 3D ASCII Motes

import { CONFIG, DRY_HALO_GLYPHS, THEME_PALETTES, PRISM_PALETTES } from './config.js';
import { getPrismaticBranchBirdAscii, pickFlowingSculptureGlyph } from './asciiGlyphs.js';
import { REALM_3D_ANCHORS, MAX_REALM_INDEX } from './camera3d.js';
import {
  ShanShuiPanoramaEngine,
  TINT_INK,
  TINT_JADE,
  TINT_AZURE,
  TINT_OCHRE,
  TINT_MIST,
  TINT_ACCENT,
} from './shanshuiAscii.js';
import { ShanShuiPaintingAtlas } from './paintingAtlas.js';
import {
  QianliAsciiRasterizer,
  getQianliCameraWindow,
  gradeCircadianColor,
} from './qianliAscii.js';
import {
  sampleNestedDomainWarp,
  computeReliefLighting,
} from './domainWarpField.js';

const WATERMARK_LINES = Object.freeze([
  '      · · ─ ─ · ·      ',
  '    ·             ·    ',
  '  ·   PAPER · WIND  ·  ',
  '  ·   0 . 4  M M    ·  ',
  '    ·             ·    ',
  '      · · ─ ─ · ·      ',
]);

// Rich classical mineral-ink tints harmonized cleanly across all 4 circadian times
const SHANSHUI_TINT_TABLES = Object.freeze({
  dawn: Object.freeze({
    jade: [34, 118, 102],
    azure: [34, 82, 138],
    ochre: [142, 102, 58],
    mist: [82, 114, 138],
  }),
  afternoon: Object.freeze({
    jade: [28, 122, 90],
    azure: [26, 78, 134],
    ochre: [152, 98, 48],
    mist: [86, 106, 126],
  }),
  dusk: Object.freeze({
    jade: [46, 102, 86],
    azure: [52, 74, 112],
    ochre: [176, 94, 46],
    mist: [132, 98, 86],
  }),
  moonlight: Object.freeze({
    jade: [110, 198, 178],
    azure: [118, 172, 226],
    ochre: [204, 172, 126],
    mist: [154, 180, 206],
  }),
});


export class PaperRenderer {
  constructor({ farCanvas, mainCanvas, fgCanvas }) {
    this.farCanvas = farCanvas;
    this.mainCanvas = mainCanvas;
    this.fgCanvas = fgCanvas;

    this.farCtx = farCanvas.getContext('2d', { alpha: true });
    this.mainCtx = mainCanvas.getContext('2d', { alpha: true });
    this.fgCtx = fgCanvas.getContext('2d', { alpha: true });

    this.width = 1440;
    this.height = 900;
    this.dpr = 1;

    this.theme = THEME_PALETTES.afternoon;
    this.backlightAlpha = 0;
    this.lightX = 720;
    this.lightY = 450;

    this.smoothNormX = 0;
    this.smoothNormY = 0;

    this._lastVersoDx = '';
    this._lastVersoDy = '';
    this._lastShadowDx = '';
    this._lastShadowDy = '';
    this._lastSheen = '';
    this._lastTrack = '';

    // Pre-allocated 4-Ink-Bucket index arrays (zero GC)
    this.bucketCapacity = 0;
    this.buckets = [
      new Int32Array(0),
      new Int32Array(0),
      new Int32Array(0),
      new Int32Array(0),
    ];
    this.bucketCounts = new Int32Array(4);

    this.wetIndices = new Int32Array(0);
    this.dryIndices = new Int32Array(0);
    this.dryEdgeIndices = new Int32Array(0);

    // Scratch structs for 3D projection & prism sampling (zero GC)
    this._proj = { sx: 0, sy: 0, scale: 1, depth: 980, fog: 1, visible: true };
    this._proj2 = { sx: 0, sy: 0, scale: 1, depth: 980, fog: 1, visible: true };
    this._prismSample = { energy: 0, phase: 0 };

    // Multi-Layer Connected Chinese Shan-Shui ASCII Masterpiece Engine + Full-Color Painting Atlas
    this.shanshui = new ShanShuiPanoramaEngine();
    this._ssCell = { ch: ' ', alpha: 0, tint: TINT_INK };
    this.paintingAtlas = new ShanShuiPaintingAtlas(() => {
      this._farCacheKey = '';
      this._midCacheKey = '';
    });
    this.qianliRaster = new QianliAsciiRasterizer();
    this._qianliWin = { uMin: 0, uMax: 1, vMin: 0, vMax: 1, centerU: 0.5, centerV: 0.5, spanU: 1, spanV: 1 };
    this._skyPocket = { normX: 0.30, normY: 0.16 };
    this._orbSmoothX = -1;
    this._orbSmoothY = -1;
    // Zero-allocation scratch buffers for Domain-Warped Contour (勾金) & Finite-Difference Relief Light (照壁)
    this._warpCols = 66;
    this._warpRows = 34;
    const wCells = this._warpCols * this._warpRows;
    this._warpH = new Float32Array(wCells);
    this._warpD = new Float32Array(wCells);
    this._warpVein = new Float32Array(wCells);
    this._warpWpX = new Float32Array(wCells);
    this._warpWp2X = new Float32Array(wCells);
    this._warpWp2Y = new Float32Array(wCells);
    this._warpEnergy = new Float32Array(wCells);
    this._warpInk = new Uint8Array(wCells);
    this._warpWater = new Uint8Array(wCells);
    this._warpEval = { density: 0.5, wpX: 0, wpY: 0, wp2X: 0, wp2Y: 0, veinWidth: 0.08, contourVein: 0 };
    this._warpInter = { dx: 0, dy: 0, dh: 0, energy: 0 };
    this._warpLit = { nx: 0, ny: 0, nz: 1, diffuse: 0, specular: 0, ao: 0 };
    this._paintSample = {
      r: 239,
      g: 230,
      b: 213,
      ink: 0,
      edge: 0,
      angleIdx: 0,
      depthLayer: 1,
      isWater: false,
    };
    this._gradedRgb = [0, 0, 0];

    // Pre-allocated 512-bucket (8x8x8 quantized true-color RGB) microscopic pure-ASCII render pool (zero GC!)
    this._rgbBucketX = Array.from({ length: 512 }, () => new Float32Array(64));
    this._rgbBucketY = Array.from({ length: 512 }, () => new Float32Array(64));
    this._rgbBucketCh = Array.from({ length: 512 }, () => new Array(64));
    this._rgbBucketCount = new Int32Array(512);
    this._rgbColorCache = new Array(512).fill('');

    // Pre-allocated 36-bucket (6 tints × 6 crisp alpha tiers) render queues & offscreen caches for silky 60fps
    this._ssColorTable = new Array(36).fill('');
    this._ssBucketX = Array.from({ length: 36 }, () => new Float32Array(256));
    this._ssBucketY = Array.from({ length: 36 }, () => new Float32Array(256));
    this._ssBucketCh = Array.from({ length: 36 }, () => new Array(256));
    this._ssBucketCount = new Int32Array(36);
    this._farCache = null;
    this._farCacheCtx = null;
    this._farCacheKey = '';
    this._farCacheTime = -1;
    this._midCache = null;
    this._midCacheCtx = null;
    this._midCacheKey = '';
    this._midCacheTime = -1;

    // Pre-allocated 12-bucket queue for crisp ASCII Ink-in-Water Prism (zero per-cell fillStyle alloc)
    this._prismBucketX = Array.from({ length: 12 }, () => new Float32Array(256));
    this._prismBucketY = Array.from({ length: 12 }, () => new Float32Array(256));
    this._prismBucketCh = Array.from({ length: 12 }, () => new Array(256));
    this._prismBucketCount = new Int32Array(12);

    // Scratch focal breathing zones (zero GC)
    this._focalZones = [];

    // Pre-allocated screen-space Z-buffer (retained for helper compatibility)
    this._zCols = 0;
    this._zRows = 0;
    this._zDepth = new Float32Array(0);
    this._zShade = new Float32Array(0);
    this._zRim = new Float32Array(0);
    this._zScale = new Float32Array(0);
    this._zPart = new Uint8Array(0);
    this._zChar = [];
    this._scSample = { lx: 0, ly: 0, lz: 0, shade: 0, rim: 0, spec: 0, partId: 0, ch: '@' };

    this.bucketStyles = ['', '', '', ''];
    this.farStyle = '';
    this.fgStyle = '';
    this.wetStyle = '';
    this.wetWashStyle = '';
    this.dryStyle = '';
    this.dryEdgeStyle = '';
    this._rebuildPaletteStyles();
  }

  _ensureFluidSurface(cols, rows) {
    if (this._fluidCanvas && this._fluidCanvas.width === cols && this._fluidCanvas.height === rows) {
      return;
    }
    const c = document.createElement('canvas');
    c.width = cols;
    c.height = rows;
    const fctx = c.getContext('2d', { alpha: true });
    this._fluidCanvas = c;
    this._fluidCtx = fctx;
    this._fluidImg = fctx.createImageData(cols, rows);
  }

  _ensureZBuffer(cols, rows) {
    if (this._zCols === cols && this._zRows === rows) return;
    this._zCols = cols;
    this._zRows = rows;
    const n = cols * rows;
    this._zDepth = new Float32Array(n);
    this._zShade = new Float32Array(n);
    this._zRim = new Float32Array(n);
    this._zScale = new Float32Array(n);
    this._zPart = new Uint8Array(n);
    this._zChar = new Array(n).fill(' ');
  }

  _rebuildPaletteStyles() {
    const [r, g, b] = this.theme.inkRgb;
    const [wr, wg, wb] = this.theme.wetInkRgb;
    const [dr, dg, db] = this.theme.dryInkRgb;
    const alphas = CONFIG.LAYERS.main.bucketAlphas;

    for (let i = 0; i < 4; i++) {
      this.bucketStyles[i] = `rgba(${r},${g},${b},${alphas[i]})`;
    }
    this.farStyle = `rgba(${r},${g},${b},${CONFIG.LAYERS.far.opacity})`;
    this.fgStyle = `rgba(${r},${g},${b},${CONFIG.LAYERS.fg.opacity})`;
    this.wetStyle = `rgba(${wr},${wg},${wb},${CONFIG.LAYERS.main.wetAlpha})`;
    this.wetWashStyle = `rgba(${wr},${wg},${wb},0.045)`;
    this.dryStyle = `rgba(${dr},${dg},${db},${CONFIG.LAYERS.main.dryAlpha})`;
    this.dryEdgeStyle = `rgba(${dr},${dg},${db},${CONFIG.LAYERS.main.dryEdgeAlpha})`;

    // Rebuild 36 quantized Shan-Shui ASCII fillStyle strings (6 tints × 6 distinct depth-contrast tiers)
    const ssAlphas = [0.14, 0.26, 0.40, 0.56, 0.72, 0.88];
    for (let tint = 0; tint < 6; tint++) {
      for (let tier = 0; tier < 6; tier++) {
        this._ssColorTable[tint * 6 + tier] = this._getShanShuiColor(tint, ssAlphas[tier]);
      }
    }

    // Rebuild 512 quantized true-color RGB micro-ASCII fillStyle strings (8×8×8 RGB for faithful Song/Yuan mineral gradients!)
    const glyphA = this.theme.isDark ? 0.96 : 0.94;
    const steps = [8, 42, 76, 110, 144, 178, 212, 244];
    for (let ri = 0; ri < 8; ri++) {
      for (let gi = 0; gi < 8; gi++) {
        for (let bi = 0; bi < 8; bi++) {
          const base = (ri << 6) | (gi << 3) | bi;
          this._rgbColorCache[base] = `rgba(${steps[ri]},${steps[gi]},${steps[bi]},${glyphA})`;
        }
      }
    }

    this._farCacheKey = '';
    this._midCacheKey = '';
  }

  _ensureShanShuiCache(which) {
    if (which === 'far') {
      const pw = Math.floor(this.width * this.dpr);
      const ph = Math.floor(this.height * this.dpr);
      if (!this._farCache) {
        this._farCache = document.createElement('canvas');
        this._farCacheCtx = this._farCache.getContext('2d', { alpha: true });
      }
      if (this._farCache.width !== pw || this._farCache.height !== ph) {
        this._farCache.width = pw;
        this._farCache.height = ph;
        this._farCacheCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        this._farCacheKey = '';
      }
      return this._farCacheCtx;
    }
    // Match QianliAsciiEngine supersampled buffer scale so 1x DPR displays never ping-pong resize _midCache!
    const midScale = this.dpr >= 1.5 ? Math.min(this.dpr, 2) : 1.5;
    const mpw = Math.round(this.width * midScale);
    const mph = Math.round(this.height * midScale);
    if (!this._midCache) {
      this._midCache = document.createElement('canvas');
      this._midCacheCtx = this._midCache.getContext('2d', { alpha: true });
    }
    if (this._midCache.width !== mpw || this._midCache.height !== mph) {
      this._midCache.width = mpw;
      this._midCache.height = mph;
      this._midCacheCtx.setTransform(midScale, 0, 0, midScale, 0, 0);
      this._midCacheKey = '';
    }
    return this._midCacheCtx;
  }

  _pushSSBucket(tint, alpha, x, y, ch) {
    const tier =
      alpha < 0.20 ? 0 : alpha < 0.33 ? 1 : alpha < 0.48 ? 2 : alpha < 0.64 ? 3 : alpha < 0.80 ? 4 : 5;
    const bIdx = (tint >= 0 && tint < 6 ? tint : 0) * 6 + tier;
    let cnt = this._ssBucketCount[bIdx];
    let arrX = this._ssBucketX[bIdx];
    if (cnt >= arrX.length) {
      const nextCap = arrX.length * 2;
      const nx = new Float32Array(nextCap);
      const ny = new Float32Array(nextCap);
      nx.set(arrX);
      ny.set(this._ssBucketY[bIdx]);
      this._ssBucketX[bIdx] = nx;
      this._ssBucketY[bIdx] = ny;
      this._ssBucketCh[bIdx].length = nextCap;
      arrX = nx;
    }
    arrX[cnt] = x;
    this._ssBucketY[bIdx][cnt] = y;
    this._ssBucketCh[bIdx][cnt] = ch;
    this._ssBucketCount[bIdx] = cnt + 1;
  }

  _flushSSBuckets(ctx) {
    for (let b = 0; b < 36; b++) {
      const cnt = this._ssBucketCount[b];
      if (cnt === 0) continue;
      ctx.fillStyle = this._ssColorTable[b];
      const xs = this._ssBucketX[b];
      const ys = this._ssBucketY[b];
      const chs = this._ssBucketCh[b];
      for (let i = 0; i < cnt; i++) {
        ctx.fillText(chs[i], xs[i], ys[i]);
      }
      this._ssBucketCount[b] = 0;
    }
  }

  _gradePaintingRGB(r, g, b, out) {
    const mode = this.theme.id;
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    let nr = r;
    let ng = g;
    let nb = b;
    // Coverage-compensated vivid mineral color grading (8x8x8 true-color fidelity):
    // Compensates for open Xuan paper showing between microscopic characters so Song mineral hues stay unmistakably rich!
    if (mode === 'afternoon') {
      const sat = 1.56;
      nr = (lum + (r - lum) * sat) * 0.84 - 8;
      ng = (lum + (g - lum) * sat) * 0.84 - 8;
      nb = (lum + (b - lum) * sat) * 0.86 - 6;
    } else if (mode === 'dawn') {
      const sat = 1.34;
      nr = (lum + (r - lum) * sat) * 0.78 + 4;
      ng = (lum + (g - lum) * sat) * 0.85 + 6;
      nb = (lum + (b - lum) * sat) * 0.96 + 12;
    } else if (mode === 'dusk') {
      const sat = 1.44;
      nr = (lum + (r - lum) * sat) * 0.96 + 16;
      ng = (lum + (g - lum) * sat) * 0.80 + 2;
      nb = (lum + (b - lum) * sat) * 0.68 - 4;
    } else {
      // Moonlight: illuminate Song mineral pigments into glowing sapphire, jade, amber-gold & silver on dark night silk!
      const sat = 1.48;
      const sr = lum + (r - lum) * sat;
      const sg = lum + (g - lum) * sat;
      const sb = lum + (b - lum) * sat;
      nr = 52 + sr * 0.76;
      ng = 74 + sg * 0.84;
      nb = 98 + sb * 0.92;
    }
    out[0] = nr < 0 ? 0 : nr > 255 ? 255 : nr;
    out[1] = ng < 0 ? 0 : ng > 255 ? 255 : ng;
    out[2] = nb < 0 ? 0 : nb > 255 ? 255 : nb;
  }

  _pushRGBBucket(r, g, b, _isBold, x, y, ch) {
    const ri = r >= 228 ? 7 : (r >> 5);
    const gi = g >= 228 ? 7 : (g >> 5);
    const bi = b >= 228 ? 7 : (b >> 5);
    const bIdx = (ri << 6) | (gi << 3) | bi;
    let cnt = this._rgbBucketCount[bIdx];
    let arrX = this._rgbBucketX[bIdx];
    if (cnt >= arrX.length) {
      const nextCap = arrX.length * 2;
      const nx = new Float32Array(nextCap);
      const ny = new Float32Array(nextCap);
      nx.set(arrX);
      ny.set(this._rgbBucketY[bIdx]);
      this._rgbBucketX[bIdx] = nx;
      this._rgbBucketY[bIdx] = ny;
      this._rgbBucketCh[bIdx].length = nextCap;
      arrX = nx;
    }
    arrX[cnt] = x;
    this._rgbBucketY[bIdx][cnt] = y;
    this._rgbBucketCh[bIdx][cnt] = ch;
    this._rgbBucketCount[bIdx] = cnt + 1;
  }

  _flushRGBBuckets(ctx) {
    for (let b = 0; b < 512; b++) {
      const cnt = this._rgbBucketCount[b];
      if (cnt === 0) continue;
      ctx.fillStyle = this._rgbColorCache[b];
      const xs = this._rgbBucketX[b];
      const ys = this._rgbBucketY[b];
      const chs = this._rgbBucketCh[b];
      for (let i = 0; i < cnt; i++) {
        ctx.fillText(chs[i], xs[i], ys[i]);
      }
      this._rgbBucketCount[b] = 0;
    }
  }

  _getPaperRgba(alpha) {
    const mode = this.theme.id;
    const a = Math.max(0, Math.min(1, alpha)).toFixed(3);
    if (mode === 'moonlight') return `rgba(21,27,34,${a})`;
    if (mode === 'dawn') return `rgba(235,239,242,${a})`;
    if (mode === 'dusk') return `rgba(241,231,216,${a})`;
    return `rgba(245,241,234,${a})`;
  }

  setTheme(mode) {
    const next = THEME_PALETTES[mode];
    if (!next) return;
    this.theme = next;
    this._rebuildPaletteStyles();
  }

  setBacklight(alpha, lightX, lightY) {
    this.backlightAlpha = alpha;
    this.lightX = lightX;
    this.lightY = lightY;
  }

  resize(width, height) {
    this.width = Math.max(320, width);
    this.height = Math.max(320, height);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    const canvases = [this.farCanvas, this.mainCanvas, this.fgCanvas];
    const contexts = [this.farCtx, this.mainCtx, this.fgCtx];

    for (let i = 0; i < canvases.length; i++) {
      const c = canvases[i];
      c.width = Math.floor(this.width * this.dpr);
      c.height = Math.floor(this.height * this.dpr);
      c.style.width = `${this.width}px`;
      c.style.height = `${this.height}px`;
      contexts[i].setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }

    this.farCtx.font = `300 ${CONFIG.LAYERS.far.fontSize}px ${CONFIG.FONT_MONO}`;
    this.farCtx.textBaseline = 'top';
    this.mainCtx.font = `400 ${CONFIG.LAYERS.main.fontSize}px ${CONFIG.FONT_MONO}`;
    this.mainCtx.textBaseline = 'top';
    this.fgCtx.font = `300 ${CONFIG.LAYERS.fg.fontSize}px 'Noto Serif SC', ${CONFIG.FONT_MONO}`;
    this.fgCtx.textBaseline = 'middle';
    this.fgCtx.textAlign = 'center';
  }

  _ensureBucketCapacity(count) {
    if (count <= this.bucketCapacity) return;
    this.bucketCapacity = count;
    for (let i = 0; i < 4; i++) {
      this.buckets[i] = new Int32Array(count);
    }
    this.wetIndices = new Int32Array(count);
    this.dryIndices = new Int32Array(count);
    this.dryEdgeIndices = new Int32Array(count);
  }

  _getPrismStops(engine) {
    const pal = PRISM_PALETTES[engine.prismPalette] || PRISM_PALETTES.opal;
    return pal.stops;
  }

  _getShanShuiColor(tint, alpha) {
    const a = Math.max(0.01, Math.min(0.95, alpha)).toFixed(3);
    if (tint === TINT_ACCENT) {
      const [ar, ag, ab] = this.theme.id === 'dawn'
        ? [52, 108, 152]
        : this.theme.id === 'moonlight'
          ? [226, 134, 110]
          : [188, 58, 42];
      return `rgba(${ar},${ag},${ab},${a})`;
    }
    const tbl = SHANSHUI_TINT_TABLES[this.theme.id] || SHANSHUI_TINT_TABLES.afternoon;
    if (tint === TINT_JADE) {
      const c = tbl.jade;
      return `rgba(${c[0]},${c[1]},${c[2]},${a})`;
    }
    if (tint === TINT_AZURE) {
      const c = tbl.azure;
      return `rgba(${c[0]},${c[1]},${c[2]},${a})`;
    }
    if (tint === TINT_OCHRE) {
      const c = tbl.ochre;
      return `rgba(${c[0]},${c[1]},${c[2]},${a})`;
    }
    if (tint === TINT_MIST) {
      const c = tbl.mist;
      return `rgba(${c[0]},${c[1]},${c[2]},${a})`;
    }
    const [r, g, b] = this.theme.inkRgb;
    return `rgba(${r},${g},${b},${a})`;
  }

  render(engine, reducedMotion = false, camera = null) {
    this.smoothNormX += (engine.pointerNormX - this.smoothNormX) * 0.085;
    this.smoothNormY += (engine.pointerNormY - this.smoothNormY) * 0.085;

    if (engine.frameCount % 4 === 0) {
      const rootStyle = document.documentElement.style;
      const versoDx = `${Math.round(-this.smoothNormX * 6.5)}px`;
      const versoDy = `${Math.round(-this.smoothNormY * 4.5)}px`;
      if (versoDx !== this._lastVersoDx) {
        this._lastVersoDx = versoDx;
        rootStyle.setProperty('--verso-dx', versoDx);
      }
      if (versoDy !== this._lastVersoDy) {
        this._lastVersoDy = versoDy;
        rootStyle.setProperty('--verso-dy', versoDy);
      }

      const shDx = `${Math.round(4.5 - this.smoothNormX * 7.5)}px`;
      const shDy = `${Math.round(7.5 - this.smoothNormY * 5.0)}px`;
      if (shDx !== this._lastShadowDx) {
        this._lastShadowDx = shDx;
        rootStyle.setProperty('--shadow-dx', shDx);
      }
      if (shDy !== this._lastShadowDy) {
        this._lastShadowDy = shDy;
        rootStyle.setProperty('--shadow-dy', shDy);
      }

      const sheenVal = (Math.round(engine.sheenBoost * 10) * 0.1).toFixed(1);
      if (sheenVal !== this._lastSheen) {
        this._lastSheen = sheenVal;
        rootStyle.setProperty('--sheen-boost', sheenVal);
      }
    }
    if (!reducedMotion && engine.frameCount % 16 === 0) {
      const track = `${(Math.round(engine.breathPhase * 4) * 0.003).toFixed(3)}em`;
      if (track !== this._lastTrack) {
        this._lastTrack = track;
        document.documentElement.style.setProperty('--breath-track', track);
      }
    }

    if (
      engine.farDirty ||
      Math.abs(engine.pointerNormX - this.smoothNormX) > 0.008 ||
      engine.frameCount % 4 === 0
    ) {
      this._renderFar(engine, camera);
      engine.farDirty = false;
    }
    this._renderMain(engine, camera);
    this._renderForeground(engine, camera);
  }

  // PLANE 0: Circadian Celestial Disc + 100% Pure-ASCII Distant Atmospheric Haze & Far Ridges (ZERO raster images!)
  _renderFar(engine, camera) {
    const ctx = this.farCtx;
    const w = this.width;
    const h = this.height;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, w, h);

    const isDark = this.theme.isDark;
    const t = engine.simTime;
    const camY = camera ? camera.focusY : (engine.scrollY || 0);
    const yawShift = camera ? camera.yaw * 240 : 0;
    const pitchShift = camera ? camera.pitch * 165 : 0;
    const panoU = camera ? camera.getPanoramaU() : 0.5;
    // Ignore tiny idle breathDolly (<=20px) so settled frames stay 100% cached at 60fps!
    const rawDolly = camera ? camera.dollyOffset : 0;
    const dollyNorm = rawDolly > 22 ? (rawDolly - 22) / 240 : 0;

    const hasAtlas = this.paintingAtlas && this.paintingAtlas.hasAnyLoaded();
    const journeyT = camera ? camera.journeyT : 0;
    const yaw = camera ? camera.yaw : 0;
    const pitch = camera ? camera.pitch : 0;

    // 1. Astronomically & Compositionally Refined Sun / Moon Orb floating cleanly in unobstructed upper sky!
    //    晨(Dawn): Rising East (right) | 午(Noon): High Zenith | 暮(Dusk): Descending West (left) | 月(Moon): High Serene Moon
    const prefNormX =
      this.theme.id === 'dawn' ? 0.78 :
      this.theme.id === 'dusk' ? 0.22 :
      this.theme.id === 'moonlight' ? 0.28 : 0.34;
    const prefNormY =
      this.theme.id === 'dawn' ? 0.185 :
      this.theme.id === 'dusk' ? 0.190 :
      this.theme.id === 'moonlight' ? 0.145 : 0.140;

    const orbR = Math.min(w, h) * 0.068;
    const topSafe = 54;
    const botSafe = h - 54;
    const bandH = Math.max(120, botSafe - topSafe);

    let targetOrbX = w * prefNormX;
    let targetOrbY = Math.max(80, topSafe + prefNormY * bandH);
    if (hasAtlas) {
      getQianliCameraWindow(journeyT, dollyNorm, yaw, pitch, this._qianliWin);
      const panel = this.paintingAtlas.panels[0];
      const uMin = panel && panel.w < 1600 ? 0 : this._qianliWin.uMin;
      const uMax = panel && panel.w < 1600 ? 1 : this._qianliWin.uMax;
      this.paintingAtlas.findOpenSkyPocket(uMin, uMax, prefNormX, prefNormY, this._skyPocket);
      targetOrbX = w * this._skyPocket.normX - this.smoothNormX * 10;
      // Strict mountain-clearance invariant: orb center + 1.35 * orbR NEVER touches or hides behind a peak!
      const skyLinePx = topSafe + (this._skyPocket.skylineClearV || 0.38) * bandH;
      const maxClearY = Math.max(78, Math.min(h * 0.28, skyLinePx - orbR * 1.35));
      const rawOrbY = topSafe + this._skyPocket.normY * bandH - this.smoothNormY * 5;
      targetOrbY = Math.max(76, Math.min(rawOrbY, maxClearY));
    }

    if (this._orbSmoothX < 0) {
      this._orbSmoothX = targetOrbX;
      this._orbSmoothY = targetOrbY;
    } else {
      this._orbSmoothX += (targetOrbX - this._orbSmoothX) * 0.12;
      this._orbSmoothY += (targetOrbY - this._orbSmoothY) * 0.12;
    }

    const orbX = this._orbSmoothX;
    const orbY = this._orbSmoothY;

    ctx.save();
    const haloGrad = ctx.createRadialGradient(orbX, orbY, orbR * 0.15, orbX, orbY, orbR * 2.45);
    if (this.theme.id === 'moonlight') {
      haloGrad.addColorStop(0, 'rgba(236, 242, 232, 0.34)');
      haloGrad.addColorStop(0.38, 'rgba(176, 206, 226, 0.13)');
      haloGrad.addColorStop(1, 'rgba(176, 206, 226, 0)');
    } else if (this.theme.id === 'dusk') {
      haloGrad.addColorStop(0, 'rgba(206, 72, 46, 0.28)');
      haloGrad.addColorStop(0.42, 'rgba(222, 136, 82, 0.11)');
      haloGrad.addColorStop(1, 'rgba(222, 136, 82, 0)');
    } else if (this.theme.id === 'dawn') {
      haloGrad.addColorStop(0, 'rgba(218, 128, 76, 0.20)');
      haloGrad.addColorStop(0.45, 'rgba(182, 210, 218, 0.09)');
      haloGrad.addColorStop(1, 'rgba(182, 210, 218, 0)');
    } else {
      haloGrad.addColorStop(0, 'rgba(196, 62, 42, 0.20)');
      haloGrad.addColorStop(0.40, 'rgba(212, 162, 110, 0.08)');
      haloGrad.addColorStop(1, 'rgba(212, 162, 110, 0)');
    }
    ctx.fillStyle = haloGrad;
    ctx.beginPath();
    ctx.arc(orbX, orbY, orbR * 2.45, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(orbX, orbY, orbR * 0.48, 0, Math.PI * 2);
    ctx.fillStyle = isDark
      ? 'rgba(242, 245, 238, 0.34)'
      : this.theme.id === 'dawn'
        ? 'rgba(216, 108, 66, 0.22)'
        : this.theme.id === 'dusk'
          ? 'rgba(198, 62, 42, 0.28)'
          : 'rgba(194, 58, 40, 0.22)';
    ctx.fill();
    ctx.restore();

    const cacheCtx = this._ensureShanShuiCache('far');
    const gScale = engine.glyphScale;
    const fontSizePx = engine.getMainFontSize();

    if (hasAtlas) {
      // Layer 1 (Far Depth Plate, 0.82x parallax): PURE fine colored ASCII distant misty peaks of《千里江山图》
      const farKey = `qlFar|${this.paintingAtlas.version}|${this.theme.id}|${fontSizePx.toFixed(1)}|${journeyT.toFixed(2)}|${dollyNorm.toFixed(2)}|${yaw.toFixed(2)}|${pitch.toFixed(2)}`;

      if (farKey !== this._farCacheKey) {
        this._farCacheKey = farKey;
        this.qianliRaster.renderFarLayer(cacheCtx, this.paintingAtlas, {
          width: w,
          height: h,
          themeId: this.theme.id,
          glyphScale: gScale,
          fontSizePx,
          journeyT,
          dollyNorm,
          yaw,
          pitch,
        });
      }

      // Smooth zero-rebuild mouse parallax + living silk breathing sway
      const pDx = -this.smoothNormX * 11 + Math.sin(t * 0.36) * 2.2;
      const pDy = -this.smoothNormY * 6 + Math.cos(t * 0.28) * 1.0;
      ctx.drawImage(this._farCache, pDx, pDy, w, h);
      return;
    }

    // Instant procedural fallback only before offscreen painting data finishes decoding
    const uSpan = 1.22 + dollyNorm * 0.42;
    const uOrigin = 0.5 + (panoU - 0.5) * 0.32 - this.smoothNormX * 0.022 + (camera ? camera.yaw * 0.16 : 0);
    const vShift = this.smoothNormY * 0.015 - (camera ? camera.pitch * 0.12 : 0);

    const farKey = `proc|${this.theme.id}|${gScale.toFixed(2)}|${uOrigin.toFixed(3)}|${uSpan.toFixed(2)}|${vShift.toFixed(3)}`;
    if (farKey !== this._farCacheKey || Math.abs(t - this._farCacheTime) >= 0.16) {
      this._farCacheKey = farKey;
      this._farCacheTime = t;
      cacheCtx.clearRect(0, 0, w, h);

      const gridScale = gScale < 1 ? 0.78 + 0.22 * gScale : gScale;
      const stepX = Math.max(10.8, Math.min(20, 11.4 * gridScale));
      const stepY = Math.max(15.2, Math.min(28, 16.0 * gridScale));
      const cols = Math.min(130, Math.ceil(w / stepX));
      const rows = Math.min(48, Math.ceil(h / stepY));
      const cellW = w / cols;
      const cellH = h / rows;

      const fs = Math.max(6.5, Math.min(18, Math.round(9.4 * gScale)));
      cacheCtx.font = `300 ${fs}px ${CONFIG.FONT_MONO}`;
      cacheCtx.textAlign = 'center';
      cacheCtx.textBaseline = 'middle';

      const out = this._ssCell;
      const minRow = Math.ceil(64 / cellH);
      const maxRow = Math.floor((h - 76) / cellH);
      const darkMul = isDark ? 1.24 : 1.02;

      for (let cIdx = 0; cIdx < cols; cIdx++) {
        const nx = (cIdx + 0.5) / cols - 0.5;
        const u = uOrigin + nx * uSpan;
        const px = (cIdx + 0.5) * cellW;
        for (let rIdx = minRow; rIdx < maxRow; rIdx++) {
          const v = (rIdx + 0.5) / rows + vShift;
          if (v < 0.08 || v > 0.78) continue;
          this.shanshui.sampleFarCell(u, v, t, out);
          if (out.alpha <= 0.015 || out.ch === ' ') continue;
          this._pushSSBucket(out.tint, out.alpha * darkMul, px, (rIdx + 0.5) * cellH, out.ch);
        }
      }
      this._flushSSBuckets(cacheCtx);
    }

    ctx.drawImage(this._farCache, 0, 0, w, h);
  }

  // Layer 2 — 100% PURE MICROSCOPIC 380×176 FULL-COLOR (512-COLOR) ASCII MASTERPIECE + Live Micro-Flow Shimmer
  _renderShanShuiMid(ctx, engine, camera) {
    const w = this.width;
    const h = this.height;
    const isDark = this.theme.isDark;
    const t = engine.simTime;
    const panoU = camera ? camera.getPanoramaU() : 0.5;
    const rawDolly = camera ? camera.dollyOffset : 0;
    const dollyNorm = rawDolly > 22 ? (rawDolly - 22) / 240 : 0;
    const windVx = engine.sem.biasVx * engine.sem.speedScale;
    const gScale = engine.glyphScale;

    const hasAtlas = this.paintingAtlas && this.paintingAtlas.hasAnyLoaded();
    const cacheCtx = this._ensureShanShuiCache('mid');

    if (hasAtlas) {
      const journeyT = camera ? camera.journeyT : 0;
      const yaw = camera ? camera.yaw : 0;
      const pitch = camera ? camera.pitch : 0;
      const fontSizePx = engine.getMainFontSize();
      // Smooth LOD strictly during fast chapter glides; snaps immediately to ultra-fine 24-bit HD ASCII upon arrival!
      const flightSpeed = camera ? Math.abs(camera.flightVel) : 0;
      const isFlying = flightSpeed > 0.95;
      const lodTag = isFlying ? 'L' : 'H';
      const qJourney = isFlying ? (Math.round(journeyT * 60) / 60).toFixed(3) : (Math.round(journeyT * 250) / 250).toFixed(3);

      // Quantized cache key: zero rebuilds during mouse hover/wind play (mouse parallax uses <0.5ms drawImage offset!)
      const midKey = `qlPure24|${this.paintingAtlas.version}|${this.theme.id}|${fontSizePx.toFixed(1)}|${lodTag}|${qJourney}|${dollyNorm.toFixed(2)}|${yaw.toFixed(2)}|${pitch.toFixed(2)}`;
      if (midKey !== this._midCacheKey) {
        this._midCacheKey = midKey;
        this._midCacheTime = t;
        this.qianliRaster.renderMainCanvas(this._midCache, cacheCtx, this.paintingAtlas, {
          width: w,
          height: h,
          dpr: this.dpr,
          themeId: this.theme.id,
          glyphScale: gScale,
          fontSizePx,
          isFlying,
          journeyT,
          dollyNorm,
          yaw,
          pitch,
        });
      }

      // Smooth zero-rebuild mouse parallax + living silk breathing flow (<1ms per frame!)
      const breathX = Math.sin(t * 0.44) * 3.0 + Math.cos(t * 0.19) * 1.4;
      const breathY = Math.cos(t * 0.34) * 1.3;
      const mDx = -this.smoothNormX * 16 + breathX;
      const mDy = -this.smoothNormY * 9 + breathY;
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'medium';
      ctx.drawImage(this._midCache, mDx, mDy, w, h);
      ctx.restore();

      // Living 60fps 3-Layer Pure-ASCII Flow Engine:
      // 1) Coherent flowing river wave-ribbons & sunlit glints  2) Pouring waterfall sheets  3) Drifting valley mist & wind-wave shimmer!
      if (flightSpeed < 1.65) {
        const win = getQianliCameraWindow(journeyT, dollyNorm, yaw, pitch, this._qianliWin);
        const panel = this.paintingAtlas.panels[0];
        if (panel && panel.w < 1600) {
          win.uMin = 0;
          win.uMax = 1;
          win.spanU = 1;
        }
        this._renderPureAsciiMicroFlow(ctx, win, t, windVx, fontSizePx, mDx, mDy, engine.warpField);
        if (engine.warpField) {
          this._renderDomainWarpContourAndRelief(ctx, engine.warpField, win, t, fontSizePx, mDx, mDy);
        }
      }
      return;
    }

    // Procedural fallback only while images are decoding
    const uSpan = 1.04 + dollyNorm * 0.54;
    const uCenter = panoU - this.smoothNormX * 0.042 + (camera ? camera.yaw * 0.36 : 0);
    const vShift = this.smoothNormY * 0.025 - (camera ? camera.pitch * 0.22 : 0);

    const midKey = `proc|${this.theme.id}|${gScale.toFixed(2)}|${uCenter.toFixed(3)}|${uSpan.toFixed(2)}|${vShift.toFixed(3)}`;
    if (midKey !== this._midCacheKey || Math.abs(t - this._midCacheTime) >= 0.12) {
      this._midCacheKey = midKey;
      this._midCacheTime = t;
      cacheCtx.clearRect(0, 0, w, h);

      const gridScale = gScale < 1 ? 0.78 + 0.22 * gScale : gScale;
      const stepX = Math.max(9.2, Math.min(18, 9.8 * gridScale));
      const stepY = Math.max(13.4, Math.min(25, 14.2 * gridScale));
      const cols = Math.min(148, Math.ceil(w / stepX));
      const rows = Math.min(56, Math.ceil(h / stepY));
      const cellW = w / cols;
      const cellH = h / rows;

      const fs = Math.max(7, Math.min(20, Math.round(10.6 * gScale)));
      cacheCtx.font = `500 ${fs}px ${CONFIG.FONT_MONO}`;
      cacheCtx.textAlign = 'center';
      cacheCtx.textBaseline = 'middle';

      const out = this._ssCell;
      const minRow = Math.ceil(62 / cellH);
      const maxRow = Math.floor((h - 74) / cellH);

      const ch0Weight = Math.max(0, 1 - Math.abs(panoU - 0.5) * 1.45);
      const monFocusX = w * 0.25;
      const monFocusY = h * 0.42;
      const monRadSq = 185 * 185;
      const microBoost = gScale < 0.78 ? 1 + (0.78 - gScale) * 0.65 : 1;
      const baseAtten = (isDark ? 1.18 : 1.04) * microBoost;

      for (let cIdx = 0; cIdx < cols; cIdx++) {
        const nx = (cIdx + 0.5) / cols - 0.5;
        const u = uCenter + nx * uSpan;
        const px = (cIdx + 0.5) * cellW;
        for (let rIdx = minRow; rIdx < maxRow; rIdx++) {
          const v = (rIdx + 0.5) / rows + vShift;
          if (v < 0.06 || v > 0.94) continue;
          this.shanshui.sampleMidCell(u, v, t, windVx, out);
          if (out.alpha <= 0.02 || out.ch === ' ') continue;

          const py = (rIdx + 0.5) * cellH;
          let atten = baseAtten;
          if (ch0Weight > 0.15) {
            const dx = px - monFocusX;
            const dy = py - monFocusY;
            const d2 = dx * dx + dy * dy;
            if (d2 < monRadSq) {
              atten *= 0.18 + 0.82 * Math.sqrt(d2 / monRadSq);
            }
            if (py > h - 220 && nx < 0.14) {
              atten *= 0.22;
            }
          }
          if (panoU >= 0.85 && panoU <= 2.95 && py > h - 185 && Math.abs(nx) < 0.42) {
            atten *= 0.16;
          }
          if (panoU > 2.95 && py > h - 295 && Math.abs(nx) < 0.36) {
            atten *= 0.12;
          }

          const alpha = out.alpha * atten;
          if (alpha < 0.025) continue;
          this._pushSSBucket(out.tint, alpha, px, py, out.ch);
        }
      }
      this._flushSSBuckets(cacheCtx);
    }

    ctx.drawImage(this._midCache, 0, 0, w, h);
  }

  // Live 60fps Living Flow Engine (水体流动 + 飞瀑倾泻 + 整幅画卷流风气韵) — 100% Pure ASCII!
  _renderPureAsciiMicroFlow(ctx, win, t, windVx, fontSizePx, offX = 0, offY = 0, warpField = null) {
    const w = this.width;
    const h = this.height;
    const topSafe = 48;
    const botSafe = h - 50;
    const bandH = Math.max(120, botSafe - topSafe);
    const samp = this._paintSample;
    const rgb = this._gradedRgb;
    const isDark = this.theme.isDark;
    const iw = this._warpInter;
    const hasInteractiveWarp = Boolean(
      warpField && (warpField.swirls.length > 0 || warpField.reliefRipples.length > 0)
    );

    // Scale flow glyphs cleanly with the user's 1..30px font size
    const px = Math.max(1, Math.min(30, fontSizePx || 6));
    const fs = Math.max(6.5, Math.min(18, Math.round(5.4 + px * 0.44)));

    ctx.save();
    ctx.font = `700 ${fs}px ${CONFIG.FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const driftDir = windVx >= -0.02 ? 1 : -1;
    // Brisk, unmistakable downstream river current speed modulated by live wind velocity
    const baseSpeed = 0.075 + Math.min(0.095, Math.abs(windVx) * 0.05);

    // --- 1. COHERENT FLOWING RIVER CURRENTS (水体流动感): Long continuous multi-layer Song celadon-teal ASCII wave ribbons & sunlit crests ---
    const waterRows = 28;
    const waterCols = 32;
    const waveRibbons = ['~~=~-~=~~', '≈~~=-~=~', '~--~~=~-', '==~-~≈~', '~=~--~~=', '-~~=~--~', '=~≈~-~='];
    const glintRibbons = ['~~~~', '===~', '~=~=', '==~~'];
    const glintColor =
      this.theme.id === 'moonlight'
        ? 'rgb(232, 248, 255)'
        : this.theme.id === 'dusk'
          ? 'rgb(255, 214, 150)'
          : this.theme.id === 'dawn'
            ? 'rgb(244, 254, 254)'
            : 'rgb(255, 253, 245)';
    const shoreColor =
      this.theme.id === 'moonlight'
        ? 'rgb(208, 236, 248)'
        : this.theme.id === 'dusk'
          ? 'rgb(250, 224, 188)'
          : 'rgb(254, 252, 244)';

    // Pre-computed zero-allocation Song mineral celadon-teal current palette (distant -> mid -> foreground)
    const riverPalette =
      this.theme.id === 'moonlight'
        ? ['rgb(96,166,192)', 'rgb(112,190,214)', 'rgb(132,212,234)']
        : this.theme.id === 'dusk'
          ? ['rgb(84,124,122)', 'rgb(64,108,108)', 'rgb(44,92,94)']
          : this.theme.id === 'dawn'
            ? ['rgb(72,134,138)', 'rgb(48,118,124)', 'rgb(28,102,110)']
            : ['rgb(64,128,122)', 'rgb(38,108,104)', 'rgb(20,88,86)'];

    const tWave3 = Math.floor(t * 3.4);
    const tWave4 = Math.floor(t * 4.5);

    for (let r = 0; r < waterRows; r++) {
      const vWater = 0.45 + (r / (waterRows - 1)) * 0.53; // mid-bay to foreground river [0.45..0.98]
      const depthNorm = (vWater - 0.45) / 0.53;
      const depthMul = 0.65 + depthNorm * 1.48; // foreground river rushes gracefully faster than distant bays!
      const pyBase = topSafe + ((vWater - win.vMin) / Math.max(0.01, win.spanV)) * bandH + offY;
      if (pyBase < topSafe + 10 || pyBase > botSafe - 6) continue;

      const laneSpeed = baseSpeed * depthMul * driftDir;
      const laneFs = Math.max(9, Math.min(22, Math.round((fs + 1.5) * (0.96 + depthNorm * 0.36))));
      ctx.font = `800 ${laneFs}px ${CONFIG.FONT_MONO}`;
      const laneRiverColor = riverPalette[depthNorm < 0.35 ? 0 : depthNorm < 0.72 ? 1 : 2];

      for (let c = 0; c < waterCols; c++) {
        // Continuous downstream advection along wrapped river coordinate
        const waveX = (((c + 0.5) / waterCols + t * laneSpeed + r * 0.173) % 1 + 1) % 1;
        const u = win.uMin + waveX * win.spanU;
        if (!this.paintingAtlas.sampleQianliArea(u, vWater, 0.0025, 0.004, samp)) continue;
        if (!samp.isWater) continue;

        // Interactive pointer swirl & click relief wave physically fold and bend the flowing river ribbons!
        let warpPxX = 0;
        let warpPxY = 0;
        let warpBoost = 0;
        if (hasInteractiveWarp) {
          warpField.sampleInteractiveAt(waveX, pyBase / Math.max(1, h), iw);
          if (iw.energy > 0.02) {
            warpPxX = iw.dx * 115;
            warpPxY = iw.dy * 42 + iw.dh * 14;
            warpBoost = iw.energy;
          }
        }

        // Traveling fluid wave train + secondary swell for unmistakable living water rhythm
        const waveCrest =
          Math.sin(waveX * 18 - t * 5.0 * driftDir + r * 1.75 + warpBoost * 2.2) * 0.65 +
          Math.sin(waveX * 9.0 - t * 2.9 * driftDir - r * 1.15) * 0.35;
        if (waveCrest < -0.52 && warpBoost < 0.14) continue;

        const pxPos = waveX * w + offX + warpPxX;
        const swellY = Math.sin(waveX * 15 - t * 4.0 * driftDir + r * 1.4) * (2.6 + depthNorm * 3.4);
        const pyPos = pyBase + swellY + warpPxY;

        // Shoreline lapping ripples right beneath riverbanks, islands & wooden bridge piers
        const isShoreLap =
          r % 2 === 0 &&
          waveCrest > 0.16 &&
          this.paintingAtlas.sampleQianliArea(u, Math.max(0.02, vWater - 0.018), 0.002, 0.004, samp) &&
          !samp.isWater;

        if (isShoreLap) {
          ctx.globalAlpha = isDark ? 0.88 : 0.92;
          ctx.fillStyle = shoreColor;
          ctx.fillText((c + tWave4) % 2 === 0 ? '~-~-~' : '-~-~-', pxPos, pyPos);
          continue;
        }

        const isGlint = (waveCrest > 0.50 && ((c + r) % 2 === 0)) || warpBoost > 0.42;
        if (isGlint) {
          const glintStr = Math.min(1, Math.max(0, (waveCrest - 0.50) / 0.50) + warpBoost * 0.55);
          ctx.globalAlpha = (isDark ? 0.96 : 0.95) * (0.64 + 0.36 * glintStr);
          ctx.fillStyle = glintColor;
          ctx.fillText(glintRibbons[(c + r + tWave3) & 3], pxPos, pyPos - 1.5);
        } else {
          const crestNorm = Math.max(0, (waveCrest + 0.52) / 1.52);
          ctx.globalAlpha = (isDark ? 0.90 : 0.92) * (0.46 + 0.54 * crestNorm);
          ctx.fillStyle = laneRiverColor;
          ctx.fillText(waveRibbons[(c + r * 3 + tWave3) % waveRibbons.length], pxPos, pyPos);
        }
      }
    }

    // --- 2. CASCADING WATERFALL STREAM (飞瀑流泻 in Section III): Pouring vertical pure-ASCII water sheets ---
    ctx.font = `800 ${Math.max(8, fs + 1)}px ${CONFIG.FONT_MONO}`;
    const wfCols = 56;
    const wfRows = 30;
    const wfGlyphs = ['|!|', ':|:', '|;|', '!:!', '||', ':!'];
    for (let c = 0; c < wfCols; c++) {
      const nx = (c + 0.5) / wfCols;
      const u = win.uMin + nx * win.spanU;
      for (let r = 0; r < wfRows; r++) {
        // Pour briskly downward with gravity
        const fallV = 0.20 + ((((r / wfRows) + t * 0.42 + (c % 5) * 0.13) % 1 + 1) % 1) * 0.62;
        if (!this.paintingAtlas.sampleQianliArea(u, fallV, 0.002, 0.005, samp)) continue;
        if (!samp.isWaterfall) continue;

        const pxPos = nx * w + offX + Math.sin(t * 7.8 + r * 1.7) * 1.5;
        const pyPos = topSafe + ((fallV - win.vMin) / Math.max(0.01, win.spanV)) * bandH + offY;
        if (pyPos < topSafe + 8 || pyPos > botSafe - 8) continue;

        const isPlunge = fallV > 0.66;
        ctx.globalAlpha = isDark ? 0.92 : 0.90;
        ctx.fillStyle = isDark ? 'rgb(228,246,255)' : isPlunge ? 'rgb(254,252,246)' : 'rgb(246,252,248)';
        const ch = isPlunge ? ((r + c + tWave4) % 2 === 0 ? '~*~' : '≈~≈') : wfGlyphs[(r + c + tWave3) % wfGlyphs.length];
        ctx.fillText(ch, pxPos, pyPos);
      }
    }

    // --- 3. LIVING FLOWING ENTIRE SCROLL (整幅画卷流动感): Drifting Valley Cloud-Mist + Wind-Wave Mountain Shimmer ---
    const flowCols = 42;
    const flowRows = 16;
    const mistRibbons = ['~ - ~', '- ~ -', '~ -', '- : -'];
    const windGlyphs = ['/', '~', '-', '^', ',', ':'];

    for (let r = 0; r < flowRows; r++) {
      const vBand = 0.24 + (r / (flowRows - 1)) * 0.44; // mid mountain waist [0.24..0.68]
      const pyPos = topSafe + ((vBand - win.vMin) / Math.max(0.01, win.spanV)) * bandH + offY;
      if (pyPos < topSafe + 16 || pyPos > botSafe - 16) continue;

      for (let c = 0; c < flowCols; c++) {
        const waveX = (((c + 0.5) / flowCols + t * baseSpeed * 0.48 * driftDir + r * 0.21) % 1 + 1) % 1;
        const u = win.uMin + waveX * win.spanU;
        if (!this.paintingAtlas.sampleQianliArea(u, vBand, 0.003, 0.005, samp)) continue;

        // STRICT INVARIANT: NEVER place mist/wind glyphs above the mountain skyline (upper sky stays 100% spotless!)
        if (samp.skylineV !== undefined && vBand < samp.skylineV + 0.055) continue;

        // Traveling diagonal mountain wind-wave sweeping across the entire scroll!
        const gustWave = Math.sin(u * 52 - t * 2.4 * driftDir + vBand * 11.0);
        if (gustWave < 0.64) continue;

        const pxPos = waveX * w + offX;
        const intensity = (gustWave - 0.64) / 0.36;

        if (samp.ink > 16 && samp.ink < 76 && vBand > 0.32 && !samp.isWater) {
          // Drifting luminous valley cloud-mist ribbon tucked between mountain flanks
          ctx.globalAlpha = (isDark ? 0.44 : 0.48) * intensity;
          ctx.fillStyle = isDark ? 'rgb(198,216,232)' : 'rgb(250,246,235)';
          ctx.fillText(mistRibbons[(c + r) & 3], pxPos, pyPos + Math.sin(t * 1.5 + c) * 1.8);
        } else if (samp.ink >= 78 && !samp.isWater) {
          // Crisp wind-shimmering foliage/mineral crest wave in EXACT local 24-bit mineral color!
          gradeCircadianColor(samp.r, samp.g, samp.b, this.theme.id, rgb);
          const lift = isDark ? 34 : 26;
          ctx.globalAlpha = (isDark ? 0.50 : 0.44) * intensity;
          ctx.fillStyle = `rgb(${Math.min(255, rgb[0] + lift)},${Math.min(255, rgb[1] + lift)},${Math.min(255, rgb[2] + lift)})`;
          ctx.fillText(windGlyphs[(c * 3 + r) % windGlyphs.length], pxPos, pyPos);
        }
      }
    }

    ctx.restore();
  }

  // Creative Interactive Engine (参考技术，严守宋代青绿纯ASCII审美!):
  // 1) 「勾金 · 泥金等高脉」: Q-Noise + 3-4-5 Rotated FBM + Two-Level Nested Domain Warping (Wp/Wp2) + fract Iso-Contour Gold Veins
  // 2) 「照壁 · 侧光浮雕」: 2D Heightfield Central-Difference Normals + Pointer Raking Mineral-Crystal Specular + Crevice Ink-AO
  // 3) 「拨云搅波」: Pointer-drag warp eddies & click relief ripples bending valley mist & river eddies purely in ASCII!
  _renderDomainWarpContourAndRelief(ctx, warpField, win, t, fontSizePx, offX = 0, offY = 0) {
    const showFullGold = warpField.goldVeinEnabled;
    const showRelief = warpField.reliefLightEnabled;
    const hasActiveImpulses = warpField.swirls.length > 0 || warpField.reliefRipples.length > 0;
    if (!showFullGold && !showRelief && !hasActiveImpulses) return;

    const w = this.width;
    const h = this.height;
    const topSafe = 48;
    const botSafe = h - 50;
    const bandH = Math.max(120, botSafe - topSafe);
    const cols = this._warpCols;
    const rows = this._warpRows;
    const cellW = w / cols;
    const cellH = bandH / rows;

    const hBuf = this._warpH;
    const dBuf = this._warpD;
    const veinBuf = this._warpVein;
    const wpXBuf = this._warpWpX;
    const wp2XBuf = this._warpWp2X;
    const wp2YBuf = this._warpWp2Y;
    const eBuf = this._warpEnergy;
    const inkBuf = this._warpInk;
    const waterBuf = this._warpWater;

    const samp = this._paintSample;
    const dw = this._warpEval;
    const iw = this._warpInter;
    const lit = this._warpLit;
    const isDark = this.theme.isDark;

    // Pass 1: Evaluate unified Song painting elevation + Two-Level Nested Domain Warping + interactive impulses
    for (let r = 0; r < rows; r++) {
      const nyBand = (r + 0.5) / rows;
      const v = win.vMin + nyBand * win.spanV;
      const py = topSafe + nyBand * bandH;
      const nyScreen = py / Math.max(1, h);

      for (let c = 0; c < cols; c++) {
        const nx = (c + 0.5) / cols;
        const u = win.uMin + nx * win.spanU;
        const idx = r * cols + c;

        if (!this.paintingAtlas.sampleQianliArea(u, v, 0.004, 0.006, samp)) {
          inkBuf[idx] = 0;
          waterBuf[idx] = 0;
          hBuf[idx] = 0;
          continue;
        }

        // STRICT INVARIANT: upper sky stays 100.0% spotless Xuan silk!
        if (!samp.isWater && samp.skylineV !== undefined && v < samp.skylineV - 0.003) {
          inkBuf[idx] = 0;
          waterBuf[idx] = 0;
          hBuf[idx] = 0;
          continue;
        }

        inkBuf[idx] = samp.ink;
        waterBuf[idx] = samp.isWater ? 1 : 0;

        warpField.sampleInteractiveAt(nx, nyScreen, iw);
        eBuf[idx] = iw.energy;

        // Evaluate Q-Noise -> 3-4-5 Rotated FBM -> Two-Level Nested Domain Warp (Wp, Wp2) -> fract Iso-Contour
        const wu = u * 9.2 + iw.dx * 2.5;
        const wv = v * 4.8 + iw.dy * 2.5;
        sampleNestedDomainWarp(wu, wv, t * 0.85, 1.0, 2, dw);

        dBuf[idx] = dw.density;
        veinBuf[idx] = dw.contourVein;
        wpXBuf[idx] = dw.wpX;
        wp2XBuf[idx] = dw.wp2X;
        wp2YBuf[idx] = dw.wp2Y;
        // True 2D Heightfield = Wang Ximeng's painted elevation + nested domain-warp micro-relief + click relief wave!
        hBuf[idx] = (samp.ink / 255) * 0.72 + dw.density * 0.42 + iw.dh * 0.95;
      }
    }

    // Pass 2: Central-Difference Normal Specular + Crevice Ink-AO + Authentic Song 泥金 (Gold-Leaf) Iso-Contour ASCII
    const px = Math.max(1, Math.min(30, fontSizePx || 6));
    const baseFs = Math.max(8, Math.min(18, Math.round(7.2 + px * 0.42)));
    const lxNorm = warpField.lightNormX;
    const lyNorm = warpField.lightNormY;
    const lightPower = warpField.lightActive;

    // Authentic Song mineral-gold (泥金), burnished river gold & mica-crystal palettes — strictly classical Xuan aesthetic, ZERO neon!
    const goldPeak = isDark
      ? 'rgb(242, 214, 138)'
      : this.theme.id === 'dusk'
        ? 'rgb(244, 188, 84)'
        : 'rgb(236, 194, 92)';
    const goldPeakLit = isDark
      ? 'rgb(255, 242, 192)'
      : this.theme.id === 'dusk'
        ? 'rgb(255, 224, 138)'
        : 'rgb(255, 234, 156)';
    const goldWater = isDark
      ? 'rgb(218, 190, 118)'
      : this.theme.id === 'dusk'
        ? 'rgb(192, 124, 34)'
        : 'rgb(168, 118, 30)';
    const specColor = isDark
      ? 'rgb(244, 250, 255)'
      : this.theme.id === 'dusk'
        ? 'rgb(255, 232, 182)'
        : 'rgb(255, 251, 234)';
    const aoInkColor = isDark ? 'rgb(6, 12, 20)' : 'rgb(20, 30, 34)';
    const eddyWaterColor = isDark ? 'rgb(148, 214, 212)' : 'rgb(42, 116, 108)';
    const eddyCrestColor = isDark ? 'rgb(238, 212, 144)' : 'rgb(184, 134, 42)';
    const mistFoldColor = isDark ? 'rgb(196, 220, 234)' : 'rgb(248, 242, 228)';

    const specGlyphs = ['*', '+', '^', ':', '·'];
    const foldGlyphs = ['~≈~', '≈~', '=~=', '/~', '~\\'];
    const tTick = Math.floor(t * 2.6);

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let r = 1; r < rows - 1; r++) {
      const nyBand = (r + 0.5) / rows;
      const py = topSafe + nyBand * bandH + offY;
      const nyScreen = (topSafe + nyBand * bandH) / Math.max(1, h);

      for (let c = 1; c < cols - 1; c++) {
        const idx = r * cols + c;
        const ink = inkBuf[idx];
        const isWater = waterBuf[idx] === 1;
        if (ink < 24 && !isWater) continue;

        const nx = (c + 0.5) / cols;
        const pxPos = nx * w + offX;
        const energy = eBuf[idx];
        const wpX = wpXBuf[idx];
        const wp2X = wp2XBuf[idx];
        const wp2Y = wp2YBuf[idx];
        const vein = veinBuf[idx];

        const distToLight = Math.hypot((nx - lxNorm) * 1.32, nyScreen - lyNorm);
        const lanternCone = Math.max(0, 1 - distToLight / 0.34);
        const lanternEase = lanternCone * lanternCone * (3 - 2 * lanternCone);

        // Central-difference surface normal from combined Song elevation + nested domain-warp heightfield
        const hL = hBuf[idx - 1];
        const hR = hBuf[idx + 1];
        const hU = hBuf[idx - cols];
        const hD = hBuf[idx + cols];
        computeReliefLighting(
          hL,
          hR,
          hD,
          hU,
          (lxNorm - nx) * 2.8,
          (lyNorm - nyScreen) * 2.4,
          0.42,
          10,
          dBuf[idx],
          lit
        );

        // 1. 「勾金 · 泥金等高脉」 (fract Iso-Contour Gold-Leaf Veins tangent-aligned & modulated by Wp.x width!)
        const goldGate = showFullGold
          ? 1.0
          : Math.max(lanternEase * (showRelief ? 0.52 : 0.20), Math.min(1, energy * 1.35));
        if (goldGate > 0.14 && vein > 0.27 && (ink > 42 || isWater)) {
          const isWideRibbon = wpX > 0.015;
          const isDarkPeak = !isWater && ink > 72;
          const gFs = Math.max(7.5, Math.min(18, Math.round(baseFs * (isWideRibbon ? 1.15 : 0.96))));
          ctx.font = `${isWideRibbon ? 800 : 700} ${gFs}px ${CONFIG.FONT_MONO}`;

          // Tangent-aligned Pure-ASCII contour glyph perpendicular to finite-difference gradient (nx, ny)
          const tx = -lit.ny;
          const ty = lit.nx;
          const ax = Math.abs(tx);
          const ay = Math.abs(ty);
          let ch;
          if (ax >= ay * 1.45) {
            ch = isWideRibbon ? ((c + r) % 2 === 0 ? '=~=' : '≈~') : ((c + r) % 2 === 0 ? '~' : '=');
          } else if (ay >= ax * 1.55) {
            ch = isWideRibbon ? ':|:' : '|';
          } else if (tx * ty < 0) {
            ch = isWideRibbon ? '/~' : '/';
          } else {
            ch = isWideRibbon ? '~\\' : '\\';
          }

          const goldAlpha = Math.min(
            0.96,
            (0.45 + vein * 0.65) * goldGate * (0.68 + lit.specular * 0.45 + energy * 0.35)
          );
          ctx.globalAlpha = goldAlpha;
          ctx.fillStyle = isDarkPeak
            ? lit.specular > 0.24 || wpX > 0.1
              ? goldPeakLit
              : goldPeak
            : goldWater;
          ctx.fillText(ch, pxPos + wp2X * 4.5, py + wp2Y * 3.2);
        }

        // 2. 「照壁 · 侧光浮雕」 (Pure-ASCII Finite-Difference Mineral Crystal Specular + Concave Crevice Ink-AO)
        const reliefMask = showRelief
          ? Math.max(lanternEase * lightPower, Math.min(1, energy * 1.4))
          : Math.min(1, energy * 1.2);
        if (reliefMask > 0.08 && !isWater && ink > 48) {
          if (lit.specular > 0.19) {
            const sAlpha = Math.min(0.92, (lit.specular - 0.17) * 1.55 * reliefMask);
            if (sAlpha > 0.06) {
              ctx.font = `700 ${baseFs}px ${CONFIG.FONT_MONO}`;
              ctx.globalAlpha = sAlpha;
              ctx.fillStyle = specColor;
              ctx.fillText(specGlyphs[(c + r * 3 + tTick) % specGlyphs.length], pxPos - lit.nx * 2.0, py - lit.ny * 2.0);
            }
          } else if (lit.ao > 0.52 && lit.diffuse < 0.50) {
            const aoAlpha = Math.min(0.52, (lit.ao - 0.48) * 1.25 * reliefMask);
            if (aoAlpha > 0.05) {
              ctx.font = `700 ${baseFs}px ${CONFIG.FONT_MONO}`;
              ctx.globalAlpha = aoAlpha;
              ctx.fillStyle = aoInkColor;
              ctx.fillText((c + r) % 2 === 0 ? '#' : ':', pxPos + lit.nx * 1.6, py + lit.ny * 1.6);
            }
          }
        }

        // 3. 「拨云搅波 · 点水折光」 (Interactive Nested Domain-Warp Folded River Eddies & Relief Ripple Crests)
        if (energy > 0.10 && (isWater || (ink > 24 && ink < 115))) {
          ctx.font = `700 ${Math.max(8.5, baseFs + 1)}px ${CONFIG.FONT_MONO}`;
          ctx.globalAlpha = Math.min(0.88, 0.22 + energy * 0.72);
          ctx.fillStyle = isWater ? (vein > 0.34 || lit.specular > 0.22 ? eddyCrestColor : eddyWaterColor) : mistFoldColor;
          const dirIdx = Math.abs(Math.round((wp2X + wp2Y) * 8 + c + r + tTick)) % foldGlyphs.length;
          ctx.fillText(foldGlyphs[dirIdx], pxPos + wp2X * 12, py + wp2Y * 8);
        }
      }
    }

    ctx.restore();
  }

  // Layer 3 — Foreground Parallax Framing (subtle lower-flank pure-ASCII foreground rock/pine depth accents)
  _renderShanShuiNear(ctx, engine, camera) {
    const w = this.width;
    const h = this.height;
    const isDark = this.theme.isDark;
    const t = engine.simTime;
    const panoU = camera ? camera.getPanoramaU() : 0.5;
    const windVx = engine.sem.biasVx * engine.sem.speedScale;
    const gScale = engine.glyphScale;

    if (this.paintingAtlas && this.paintingAtlas.hasAnyLoaded()) {
      const journeyT = camera ? camera.journeyT : 0;
      const dollyNorm = camera ? Math.max(0, camera.dollyOffset / 240) : 0;
      const win = getQianliCameraWindow(journeyT, dollyNorm, camera ? camera.yaw : 0, camera ? camera.pitch : 0, this._qianliWin);

      const stepX = Math.max(6.5, Math.min(14, 7.6 * (gScale < 1 ? 0.80 + 0.20 * gScale : gScale)));
      const stepY = Math.max(8.0, Math.min(18, 9.2 * (gScale < 1 ? 0.80 + 0.20 * gScale : gScale)));
      const cols = Math.min(180, Math.ceil(w / stepX));
      const rows = Math.min(84, Math.ceil(h / stepY));
      const cellW = w / cols;
      const cellH = h / rows;

      const minRow = Math.ceil((h * 0.74) / cellH);
      const maxRow = Math.min(rows - 1, Math.floor((h - 68) / cellH));
      if (maxRow <= minRow) return;

      const fs = Math.max(5.5, Math.min(14, Math.round(7.4 * gScale)));
      ctx.save();
      ctx.font = `700 ${fs}px ${CONFIG.FONT_MONO}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.globalAlpha = isDark ? 0.62 : 0.56;

      const samp = this._paintSample;
      const rgb = this._gradedRgb;
      const fgGlyphs = ['/', '\\', '*', '+', '^', '#'];
      const pShiftU = -this.smoothNormX * 0.022;

      for (let rIdx = minRow; rIdx <= maxRow; rIdx++) {
        const v = win.vMin + ((rIdx + 0.5) / rows) * win.spanV;
        const py = (rIdx + 0.5) * cellH;
        for (let cIdx = 0; cIdx < cols; cIdx++) {
          const nx = (cIdx + 0.5) / cols - 0.5;
          // Strictly lower-edge outer flanks outside all chapter UI docks
          if (Math.abs(nx) < 0.42) continue;
          if (py > h - 224 && nx < 0.20) continue;
          const u = win.uMin + ((cIdx + 0.5) / cols) * win.spanU + pShiftU;
          if (!this.paintingAtlas.sampleQianliArea(u, v, 0.004, 0.006, samp)) continue;
          if (samp.depthLayer !== 2 || samp.ink < 142) continue;
          gradeCircadianColor(samp.r, samp.g, samp.b, this.theme.id, rgb);
          const ch = fgGlyphs[(cIdx * 3 + rIdx) % fgGlyphs.length];
          ctx.fillStyle = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
          ctx.fillText(ch, (cIdx + 0.5) * cellW, py);
        }
      }
      ctx.restore();
      return;
    }

    const stepX = Math.max(12.5, Math.min(24, 13.6 * (gScale < 1 ? 0.84 + 0.16 * gScale : gScale)));
    const stepY = Math.max(15.5, Math.min(28, 16.8 * (gScale < 1 ? 0.84 + 0.16 * gScale : gScale)));
    const cols = Math.min(104, Math.ceil(w / stepX));
    const rows = Math.min(48, Math.ceil(h / stepY));
    const cellW = w / cols;
    const cellH = h / rows;

    const minRow = Math.ceil(64 / cellH);
    const maxRow = Math.min(rows - 1, Math.floor((h - 74) / cellH));
    if (maxRow <= minRow) return;

    const fs = Math.max(8, Math.min(26, Math.round(13.8 * gScale)));
    ctx.save();
    ctx.font = `600 ${fs}px ${CONFIG.FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const uCenter = 0.5 + (panoU - 0.5) * 1.72 - this.smoothNormX * 0.088 + (camera ? camera.yaw * 0.62 : 0);
    const uSpan = 0.92;
    const out = this._ssCell;
    const nearMul = isDark ? 1.08 : 0.98;

    for (let rIdx = minRow; rIdx <= maxRow; rIdx++) {
      const v = (rIdx + 0.5) / rows;
      if (v < 0.65) continue;
      const py = (rIdx + 0.5) * cellH;
      for (let cIdx = 0; cIdx < cols; cIdx++) {
        const nx = (cIdx + 0.5) / cols - 0.5;
        if (py > h - 225 && nx < 0.22) continue;
        if (py > h - 205 && Math.abs(nx) < 0.44) continue;
        if (panoU > 2.95 && py > h - 320 && Math.abs(nx) < 0.38) continue;
        const u = uCenter + nx * uSpan;
        this.shanshui.sampleNearCell(u, v, t, windVx, out);
        if (out.alpha <= 0.02 || out.ch === ' ') continue;
        this._pushSSBucket(out.tint, out.alpha * nearMul, (cIdx + 0.5) * cellW, py, out.ch);
      }
    }
    this._flushSSBuckets(ctx);

    ctx.restore();
  }

  // PLANE 2: Connected Shan-Shui ASCII Panorama + Pure ASCII Ink-in-Water Prism + 4 Iconic Masterpiece Chapters
  _renderMain(engine, camera) {
    const ctx = this.mainCtx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, this.width, this.height);

    if (this.backlightAlpha > 0.01) {
      this._renderBacklightTexture(ctx, engine);
    }

    // 0a. Layer 2 — Main Fine Micro-Flowing Connected Chinese Shan-Shui ASCII Panorama
    this._renderShanShuiMid(ctx, engine, camera);

    // 0b. Subtle 3D Spatial Meridian Guides (revealed gracefully only during flight or 3D orbit)
    if (camera) {
      this._render3DSpatialArchitecture(ctx, engine, camera);
    }

    // 0c. Whisper-fine Calligraphic Ink-Filament Wind Ribbons
    this._renderInkRibbons(ctx, engine);

    // 0d. Organic Calligraphy Traces: Ripples, Local Vortices, Charge Ring & Pointer Wake
    this._renderFluidTraces(ctx, engine);

    // Compute clean focal breathing halos around active Chapter hero subjects so ambient wind stays pristine!
    this._focalZones.length = 0;
    if (camera) {
      for (let mi = 0; mi < engine.monuments.length; mi++) {
        const m = engine.monuments[mi];
        if (Math.abs(camera.journeyT - m.realmIdx) > 0.65) continue;
        camera.project(m.cx, m.cy, m.cz, this.width, this.height, this._proj);
        if (this._proj.visible) {
          this._focalZones.push({
            x: this._proj.sx,
            y: this._proj.sy,
            r: 230 * this._proj.scale,
          });
        }
      }
      if (Math.abs(camera.journeyT) < 0.65 && engine.prismCenterScreen.x > 0) {
        this._focalZones.push({
          x: engine.prismCenterScreen.x - 85,
          y: engine.prismCenterScreen.y - 10,
          r: 205,
        });
      }
      if (Math.abs(camera.journeyT - 1) < 0.65) {
        this._focalZones.push({ x: this.width * 0.5, y: this.height * 0.45, r: 285 });
      }
    }

    // 1. Main Enriched 15.5px ASCII Wind Field (4-Ink-Bucket + Wet/Dry Ink) with clean HUD & focal breathing zones
    const cols = engine.cols;
    const count = engine.count;
    if (count > 0) {
      this._ensureBucketCapacity(count);

      const levels = engine.level;
      const chars = engine.chars;
      const cellW = engine.cellW;
      const cellH = engine.cellH;
      const ink = engine.inkPhysics;
      const wetBuf = ink ? ink.wet : null;
      const dryBuf = ink ? ink.dry : null;
      const dryEdgeBuf = ink ? ink.dryEdge : null;
      const vh = this.height;
      const zones = this._focalZones;
      const zLen = zones.length;

      this.bucketCounts[0] = 0;
      this.bucketCounts[1] = 0;
      this.bucketCounts[2] = 0;
      this.bucketCounts[3] = 0;

      let wetCount = 0;
      let dryCount = 0;
      let dryEdgeCount = 0;

      for (let i = 0; i < count; i++) {
        const lv = levels[i];
        const wVal = wetBuf ? wetBuf[i] : 0;
        const dVal = dryBuf ? dryBuf[i] : 0;
        const deVal = dryEdgeBuf ? dryEdgeBuf[i] : 0;

        if (wVal > 0.07) {
          this.wetIndices[wetCount++] = i;
        } else if (deVal > 0.05) {
          this.dryEdgeIndices[dryEdgeCount++] = i;
        } else if (dVal > 0.05) {
          this.dryIndices[dryCount++] = i;
        } else if (lv >= 1 && lv <= 4) {
          const r = (i / cols) | 0;
          const py = r * cellH;
          // Keep top HUD bar & bottom navigation rail crystal clear of ambient ASCII soup!
          if (py < 66 || py > vh - 82) continue;
          let effLv = lv;
          if (zLen > 0) {
            const c = i - r * cols;
            const px = c * cellW;
            for (let zi = 0; zi < zLen; zi++) {
              const zn = zones[zi];
              const dx = px - zn.x;
              const dy = py - zn.y;
              if (dx * dx + dy * dy < zn.r * zn.r) {
                // Step down heavy ambient ink around hero sculptures so ASCII calligraphy pops cleanly!
                effLv = lv >= 3 ? 1 : 0;
                break;
              }
            }
          }
          if (effLv >= 1) {
            const bIdx = effLv - 1;
            this.buckets[bIdx][this.bucketCounts[bIdx]++] = i;
          }
        }
      }

      ctx.font = `400 ${engine.getMainFontSize()}px ${CONFIG.FONT_MONO}`;
      ctx.textBaseline = 'top';
      ctx.textAlign = 'left';

      // Keep ambient monochrome wind ultra-whisper-quiet so the pure microscopic true-color《千里江山图》stays crystal clear!
      const hasAtlasActive = Boolean(this.paintingAtlas && this.paintingAtlas.hasAnyLoaded());
      const windAlphaScale = hasAtlasActive ? 0.16 : 1.0;
      ctx.save();
      ctx.globalAlpha = windAlphaScale;
      const startB = hasAtlasActive ? 1 : 0;
      const stride = hasAtlasActive ? 2 : 1;
      for (let b = startB; b < 4; b++) {
        const bCount = this.bucketCounts[b];
        if (bCount === 0) continue;
        ctx.fillStyle = this.bucketStyles[b];
        const arr = this.buckets[b];
        for (let k = 0; k < bCount; k += stride) {
          const idx = arr[k];
          const r = (idx / cols) | 0;
          const c = idx - r * cols;
          ctx.fillText(chars[idx], c * cellW, r * cellH);
        }
      }
      ctx.restore();

      if (dryCount > 0) {
        ctx.fillStyle = this.dryStyle;
        for (let k = 0; k < dryCount; k++) {
          const idx = this.dryIndices[k];
          const r = (idx / cols) | 0;
          const c = idx - r * cols;
          const d = dryBuf[idx];
          const ch = d > 0.5 ? '◈' : d > 0.24 ? '~' : ':';
          ctx.fillText(ch, c * cellW, r * cellH);
        }
      }

      if (dryEdgeCount > 0) {
        ctx.fillStyle = this.dryEdgeStyle;
        for (let k = 0; k < dryEdgeCount; k++) {
          const idx = this.dryEdgeIndices[k];
          const r = (idx / cols) | 0;
          const c = idx - r * cols;
          const ch = DRY_HALO_GLYPHS[(c + r) % DRY_HALO_GLYPHS.length];
          ctx.fillText(ch, c * cellW, r * cellH);
        }
      }

      if (wetCount > 0) {
        ctx.fillStyle = this.wetWashStyle;
        for (let k = 0; k < wetCount; k++) {
          const idx = this.wetIndices[k];
          const wVal = wetBuf[idx];
          if (wVal < 0.24) continue;
          const r = (idx / cols) | 0;
          const c = idx - r * cols;
          const rad = 3.2 + Math.min(3.4, wVal * 2.6);
          ctx.beginPath();
          ctx.arc(c * cellW + cellW * 0.5, r * cellH + cellH * 0.5, rad, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.fillStyle = this.wetStyle;
        for (let k = 0; k < wetCount; k++) {
          const idx = this.wetIndices[k];
          const r = (idx / cols) | 0;
          const c = idx - r * cols;
          const w = wetBuf[idx];
          const ch = chars[idx] !== ' ' ? chars[idx] : w > 0.6 ? '◈' : '~';
          ctx.fillText(ch, c * cellW, r * cellH);
        }
      }
    }

    // 2. Volumetric 3D Spatial Floating Wind Glyphs (Far & Midground depth layers)
    if (camera) {
      this._render3DWindParticles(ctx, engine, camera, false);
    }

    // 3. Pure Crisp ASCII Ink-in-Water Iridescent Diffusion (ZERO blurry raster blobs!)
    this._renderPrismStreams(ctx, engine);

    // Keep Vista I prism anchor aligned cleanly over the open jade valley
    if (camera && Math.abs(camera.journeyT) < 0.65) {
      engine.prismCenterScreen.x = this.width * 0.62;
      engine.prismCenterScreen.y = this.height * 0.44;
    } else {
      engine.prismCenterScreen.x = -999;
      engine.prismCenterScreen.y = -999;
    }

    // 5. Soaring 3D Red-Crowned Ink Cranes high above Wang Ximeng's peaks (leaving《千里江山图》100% unobstructed!)
    if (camera) {
      this._renderInkDragon3D(ctx, engine, camera);
    }

    // 6. Monumental "投字入风" Clear-First Cast Calligraphy, Dissolving Shards & Gravity Roar Shockwave
    this._renderCastAndShards(ctx, engine);
    this._renderGravityPulse(ctx, engine);

    // 7. Vista IV Custom Carved Vermilion Seals stamped live onto the Xuan Scroll
    this._renderCustomSeals(ctx, engine);
  }

  // Genuine 3D Architectural Silk-Scroll Frames, Depth Meridian Rings & Spatial Constellation Path
  _render3DSpatialArchitecture(ctx, engine, camera) {
    const [r, g, b] = this.theme.inkRgb;
    const accent = this.theme.accent;
    const vw = this.width;
    const vh = this.height;
    const p1 = this._proj;
    const p2 = this._proj2;
    const orbitBoost = Math.min(1, Math.abs(camera.orbitYaw) * 1.4 + Math.abs(camera.orbitPitch) * 1.4 + camera.dioramaMix);

    ctx.save();

    // Keep flat view ultra-pure; reveal architectural 3D meridian guides strictly during active 3D diorama/orbit!
    const visBoost = Math.min(1, orbitBoost);
    if (visBoost < 0.08) {
      ctx.restore();
      return;
    }

    // 1. Flowing 3D Spatial Constellation Path connecting Realm I -> II -> III -> IV through Z-depth
    ctx.strokeStyle = `rgba(${r},${g},${b},${(visBoost * 0.14).toFixed(3)})`;
    ctx.lineWidth = 0.9;
    ctx.setLineDash([4, 9]);
    ctx.beginPath();
    let started = false;
    const steps = 72;
    const samplePt = { x: 0, y: 0, z: 0 };
    for (let i = 0; i <= steps; i++) {
      camera.sampleRealmAnchor((i / steps) * MAX_REALM_INDEX, samplePt);
      camera.project(samplePt.x, samplePt.y + 210, samplePt.z, vw, vh, p1);
      if (!p1.visible) {
        started = false;
        continue;
      }
      if (!started) {
        ctx.moveTo(p1.sx, p1.sy);
        started = true;
      } else {
        ctx.lineTo(p1.sx, p1.sy);
      }
    }
    ctx.stroke();
    ctx.setLineDash([]);

    // 2. Organic Curved Sumi-e Meridian Breath-Rings & Quiet Song-Serif Realm Marks (Zero Boxy Wireframes!)
    for (let ri = 0; ri < REALM_3D_ANCHORS.length; ri++) {
      const a = REALM_3D_ANCHORS[ri];
      camera.project(a.x, a.y, a.z, vw, vh, p1);
      if (p1.depth < 140 || p1.depth > 3600) continue;

      const planeAlpha = p1.fog * visBoost * 0.14;
      if (planeAlpha < 0.014) continue;

      // Delicate outer ink-horizon ring floating in 3D space
      const ringR = 275;
      const ringAlpha = p1.fog * visBoost * 0.11;
      ctx.strokeStyle = `rgba(${r},${g},${b},${ringAlpha.toFixed(3)})`;
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      let rStart = false;
      for (let k = 0; k <= 40; k++) {
        const ang = (k / 40) * Math.PI * 2 + engine.simTime * 0.05;
        const wx = a.x + Math.cos(ang) * ringR;
        const wy = a.y + Math.sin(ang) * ringR * 0.3;
        const wz = a.z + Math.sin(ang) * ringR * 0.85;
        camera.project(wx, wy, wz, vw, vh, p2);
        if (!p2.visible) { rStart = false; continue; }
        if (!rStart) { ctx.moveTo(p2.sx, p2.sy); rStart = true; }
        else ctx.lineTo(p2.sx, p2.sy);
      }
      ctx.stroke();

      // Secondary tilted crescent mist arc
      ctx.strokeStyle = `rgba(${r},${g},${b},${(ringAlpha * 0.55).toFixed(3)})`;
      ctx.beginPath();
      let aStart = false;
      for (let k = 0; k <= 24; k++) {
        const ang = -0.35 + (k / 24) * Math.PI * 1.15 - engine.simTime * 0.04;
        const wx = a.x + Math.cos(ang) * (ringR * 1.24);
        const wy = a.y + 150 + Math.sin(ang) * 42;
        const wz = a.z + Math.sin(ang) * (ringR * 0.62);
        camera.project(wx, wy, wz, vw, vh, p2);
        if (!p2.visible) { aStart = false; continue; }
        if (!aStart) { ctx.moveTo(p2.sx, p2.sy); aStart = true; }
        else ctx.lineTo(p2.sx, p2.sy);
      }
      ctx.stroke();

      // Quiet Song-serif realm mark (zero mechanical Z:-920 coordinates)
      camera.project(a.x, a.y - 230, a.z, vw, vh, p2);
      if (p2.visible) {
        const lblFs = Math.max(9, Math.round(13 * p2.scale));
        ctx.font = `400 ${lblFs}px 'Noto Serif SC', serif`;
        ctx.fillStyle = accent;
        ctx.globalAlpha = Math.min(0.62, planeAlpha * 2.8);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(`${a.act} · ${a.name}`, p2.sx, p2.sy - 6);
        ctx.globalAlpha = 1;
      }
    }

    ctx.restore();
  }

  // True 3D Projected Volumetric ASCII Wind Glyphs (depth-sorted scale + atmospheric fog + prism glint)
  _render3DWindParticles(ctx, engine, camera, foregroundOnly = false) {
    const [r, g, b] = this.theme.inkRgb;
    const accent = this.theme.accent;
    const vw = this.width;
    const vh = this.height;
    const proj = this._proj;
    const prism = this._prismSample;
    const stops = this._getPrismStops(engine);
    const particles = engine.particles3D;

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      camera.project(p.wx, p.wy, p.wz, vw, vh, proj);
      if (!proj.visible) continue;

      const isNear = proj.depth < 660;
      if (foregroundOnly && !isNear) continue;
      if (!foregroundOnly && isNear) continue;

      const size = Math.max(5, Math.min(34, Math.round(p.baseSize * engine.glyphScale * proj.scale)));
      const baseAlpha = proj.fog * (isNear ? 0.18 : 0.21);
      if (baseAlpha < 0.03) continue;
      if (proj.sy < 68 || proj.sy > vh - 86) continue;

      ctx.font = `400 ${size}px ${CONFIG.FONT_MONO}`;

      // Catch flowing ink-in-water prism light if passing through an iridescent tendril!
      engine.samplePrismAt(proj.sx, proj.sy, prism);
      if (prism.energy > 0.14) {
        const c0 = stops[0];
        const c1 = stops[1];
        const split = 1.6 * Math.min(1.5, prism.energy);
        ctx.fillStyle = `rgba(${c0[0]},${c0[1]},${c0[2]},${(baseAlpha * 1.5).toFixed(3)})`;
        ctx.fillText(p.ch, proj.sx - split, proj.sy);
        ctx.fillStyle = `rgba(${c1[0]},${c1[1]},${c1[2]},${(baseAlpha * 1.4).toFixed(3)})`;
        ctx.fillText(p.ch, proj.sx + split, proj.sy);
      }

      if (p.accent) {
        ctx.fillStyle = accent;
        ctx.globalAlpha = baseAlpha * 0.78;
        ctx.fillText(p.ch, proj.sx, proj.sy);
        ctx.globalAlpha = 1;
      } else {
        ctx.fillStyle = `rgba(${r},${g},${b},${baseAlpha.toFixed(3)})`;
        ctx.fillText(p.ch, proj.sx, proj.sy);
      }
    }

    ctx.restore();
  }

  // Pure Crisp ASCII Ink-in-Water Iridescent Diffusion (Real-time velocity-aligned ASCII glyphs — ZERO blurry blobs!)
  _renderPrismStreams(ctx, engine) {
    const fluid = engine.prismFluid;
    const stops = this._getPrismStops(engine);
    const isDark = this.theme.isDark;

    ctx.save();

    if (fluid && fluid.totalEnergy > 0.04) {
      const w = this.width;
      const h = this.height;
      const gScale = engine.glyphScale;
      const gridScale = gScale < 1 ? 0.78 + 0.22 * gScale : gScale;
      const stepX = Math.max(12.5, Math.min(22, 13.8 * gridScale));
      const stepY = Math.max(15.5, Math.min(26, 16.5 * gridScale));
      const gCols = Math.min(104, Math.ceil(w / stepX));
      const gRows = Math.min(58, Math.ceil(h / stepY));
      const cellW = w / gCols;
      const cellH = h / gRows;

      const fCols = fluid.cols;
      const fRows = fluid.rows;
      const dyeBuf = fluid.dye;
      const uBuf = fluid.u;
      const vBuf = fluid.v;
      const phBuf = fluid.phase;
      const c0 = stops[0];
      const c1 = stops[1];
      const c2 = stops[2];
      const fs = Math.max(6, Math.min(22, Math.round(11.8 * gScale)));

      ctx.font = `500 ${fs}px ${CONFIG.FONT_MONO}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const minRow = Math.ceil(64 / cellH);
      const maxRow = Math.floor((h - 76) / cellH);

      // Build 12 pre-computed palette color buckets (6 marbled hues × 2 alpha levels) to batch fillText cleanly
      const mid01 = [(c0[0] + c1[0]) >> 1, (c0[1] + c1[1]) >> 1, (c0[2] + c1[2]) >> 1];
      const mid12 = [(c1[0] + c2[0]) >> 1, (c1[1] + c2[1]) >> 1, (c1[2] + c2[2]) >> 1];
      const mid20 = [(c2[0] + c0[0]) >> 1, (c2[1] + c0[1]) >> 1, (c2[2] + c0[2]) >> 1];
      const palette6 = [c0, mid01, c1, mid12, c2, mid20];
      const softA = isDark ? '0.46' : '0.40';
      const strongA = isDark ? '0.88' : '0.82';

      const pushPrism = (bIdx, x, y, ch) => {
        let cnt = this._prismBucketCount[bIdx];
        let arrX = this._prismBucketX[bIdx];
        if (cnt >= arrX.length) {
          const cap = arrX.length * 2;
          const nx = new Float32Array(cap);
          const ny = new Float32Array(cap);
          nx.set(arrX);
          ny.set(this._prismBucketY[bIdx]);
          this._prismBucketX[bIdx] = nx;
          this._prismBucketY[bIdx] = ny;
          this._prismBucketCh[bIdx].length = cap;
          arrX = nx;
        }
        arrX[cnt] = x;
        this._prismBucketY[bIdx][cnt] = y;
        this._prismBucketCh[bIdx][cnt] = ch;
        this._prismBucketCount[bIdx] = cnt + 1;
      };

      for (let gr = minRow; gr < maxRow; gr++) {
        const ny = (gr + 0.5) / gRows;
        const fr = Math.min(fRows - 2, Math.max(1, Math.floor(ny * (fRows - 1))));
        const py = (gr + 0.5) * cellH;
        for (let gc = 0; gc < gCols; gc++) {
          const nx = (gc + 0.5) / gCols;
          const cxNorm = nx - 0.5;
          // Keep chapter bottom docks & Seal Atelier free of bright rainbow prism overlap!
          if (engine.activeRealmIdx === 0 && py > h - 220 && cxNorm < 0.14) continue;
          if ((engine.activeRealmIdx === 1 || engine.activeRealmIdx === 2) && py > h - 180 && Math.abs(cxNorm) < 0.42) continue;
          if (engine.activeRealmIdx === 3 && py > h - 300 && Math.abs(cxNorm) < 0.38) continue;

          const fc = Math.min(fCols - 2, Math.max(1, Math.floor(nx * (fCols - 1))));
          const idx = fr * fCols + fc;
          const d = dyeBuf[idx];
          if (d < 0.065) continue;

          const vx = uBuf[idx];
          const vy = vBuf[idx];
          const spd = Math.hypot(vx, vy);
          const ph = phBuf[idx];

          const gradX = dyeBuf[idx + 1] - dyeBuf[idx - 1];
          const gradY = dyeBuf[idx + fCols] - dyeBuf[idx - fCols];
          const edgeRing = Math.min(1, Math.hypot(gradX, gradY) * 3.8);
          const marble = 0.5 + 0.5 * Math.sin(ph * 1.45 + d * 4.4);
          const tCol = (marble + edgeRing * 0.28) % 1;
          const hueIdx = Math.min(5, Math.floor(tCol * 6));
          const isStrong = d > 0.28 || edgeRing > 0.38 ? 1 : 0;

          let ch;
          if (d > 0.68) {
            ch = edgeRing > 0.42 ? '✦' : '◈';
          } else if (d > 0.36) {
            if (spd > 1.8) {
              const ang = Math.atan2(vy, vx);
              const absA = Math.abs(ang);
              if (absA < 0.38 || absA > 2.76) ch = '─';
              else if (absA > 1.18 && absA < 1.96) ch = '│';
              else ch = (ang > 0 && ang < Math.PI * 0.5) || (ang < -Math.PI * 0.5) ? '╲' : '╱';
            } else {
              ch = edgeRing > 0.35 ? '%' : '#';
            }
          } else if (d > 0.17) {
            ch = spd > 1.4 ? '~' : '⌒';
          } else {
            ch = edgeRing > 0.25 ? '◦' : ((gc + gr) & 1) === 0 ? '·' : '°';
          }

          const px = (gc + 0.5) * cellW;
          if (edgeRing > 0.46 && d > 0.26) {
            pushPrism(0, px - 1.2, py, ch);
            pushPrism(4, px + 1.2, py, ch);
          }
          pushPrism(hueIdx * 2 + isStrong, px, py, ch);
        }
      }

      for (let b = 0; b < 12; b++) {
        const cnt = this._prismBucketCount[b];
        if (cnt === 0) continue;
        const col = palette6[b >> 1];
        ctx.fillStyle = `rgba(${col[0]},${col[1]},${col[2]},${(b & 1) ? strongA : softA})`;
        const xs = this._prismBucketX[b];
        const ys = this._prismBucketY[b];
        const chs = this._prismBucketCh[b];
        for (let i = 0; i < cnt; i++) {
          ctx.fillText(chs[i], xs[i], ys[i]);
        }
        this._prismBucketCount[b] = 0;
      }
    }

    // Subtle pearlescent stylus cursor indicator when user activates 驭光 mode
    if (engine.brushMode === 'prism') {
      const px = engine.pointerX;
      const py = engine.pointerY;
      const c0 = stops[0];
      const c1 = stops[1];
      const c2 = stops[2];
      const grad = ctx.createLinearGradient(px - 18, py - 18, px + 18, py + 18);
      grad.addColorStop(0, `rgba(${c0[0]},${c0[1]},${c0[2]},0.85)`);
      grad.addColorStop(0.5, `rgba(${c1[0]},${c1[1]},${c1[2]},0.82)`);
      grad.addColorStop(1, `rgba(${c2[0]},${c2[1]},${c2[2]},0.85)`);
      ctx.strokeStyle = grad;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(px, py, 16 + Math.sin(engine.simTime * 4) * 2.2, 0, Math.PI * 2);
      ctx.stroke();
    } else if (engine.stampMode && engine.activeRealmIdx === MAX_REALM_INDEX) {
      // Tactile vermilion stamp reticle when placing carved seal in Chapter IV
      const px = engine.pointerX;
      const py = engine.pointerY;
      ctx.strokeStyle = this.theme.accent;
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 4]);
      ctx.strokeRect(px - 22, py - 22, 44, 44);
      ctx.setLineDash([]);
    }

    ctx.restore();
  }

  // 3D Projected High-Detail Perched ASCII Sparrow & Enlarged Plum Branch + Crisp Prism Dispersion
  _renderPrismaticBranchBird3D(ctx, engine, camera) {
    const realmDist0 = camera ? Math.abs(camera.journeyT - 0) : 0;
    const realmFade = camera
      ? Math.max(camera.dioramaMix * 0.55, Math.max(0, 1 - realmDist0 * 1.15))
      : 1;
    if (realmFade < 0.04) {
      engine.prismCenterScreen.x = -999;
      engine.prismCenterScreen.y = -999;
      return;
    }

    const art = getPrismaticBranchBirdAscii();
    const anchor = REALM_3D_ANCHORS[0];
    const baseWx = anchor.x + 305;
    const baseWy = anchor.y - 38;
    const baseWz = anchor.z + 18;
    const cellW = 13.0;
    const cellH = 22.8;
    const halfW = (art.cols * cellW) * 0.5;
    const halfH = (art.rows * cellH) * 0.5;

    const vw = this.width;
    const vh = this.height;
    const proj = this._proj;

    const prismWx = baseWx - halfW + art.prismCenterNorm.u * (art.cols * cellW);
    const prismWy = baseWy - halfH + art.prismCenterNorm.v * (art.rows * cellH);
    const prismWz = baseWz + 32;
    if (camera) {
      camera.project(prismWx, prismWy, prismWz, vw, vh, proj);
      if (proj.visible && realmFade > 0.35) {
        engine.prismCenterScreen.x = proj.sx;
        engine.prismCenterScreen.y = proj.sy;
      } else {
        engine.prismCenterScreen.x = -999;
        engine.prismCenterScreen.y = -999;
      }
    }

    if (camera) {
      camera.project(baseWx, baseWy, baseWz, vw, vh, proj);
      if (proj.depth < 140 || proj.fog < 0.08) return;
      if (proj.sx < -520 || proj.sx > vw + 520 || proj.sy < -420 || proj.sy > vh + 420) return;
    }

    const [r, g, b] = this.theme.inkRgb;
    const isDark = this.theme.isDark;
    const t = engine.simTime;
    const stops = this._getPrismStops(engine);
    const prismSample = this._prismSample;

    ctx.save();

    const birdWx = baseWx - halfW + art.birdCenterNorm.u * (art.cols * cellW);
    const birdWy = baseWy - halfH + art.birdCenterNorm.v * (art.rows * cellH);
    if (camera) {
      camera.project(birdWx, birdWy, baseWz + 46, vw, vh, proj);
      if (proj.visible) {
        const bwR = 68 * proj.scale;
        const birdWash = ctx.createRadialGradient(proj.sx, proj.sy, 4, proj.sx, proj.sy, bwR);
        birdWash.addColorStop(0, `rgba(${r},${g},${b},${((isDark ? 0.24 : 0.16) * proj.fog * realmFade).toFixed(3)})`);
        birdWash.addColorStop(0.62, `rgba(${r},${g},${b},${((isDark ? 0.1 : 0.06) * proj.fog * realmFade).toFixed(3)})`);
        birdWash.addColorStop(1, `rgba(${r},${g},${b},0)`);
        ctx.fillStyle = birdWash;
        ctx.beginPath();
        ctx.ellipse(proj.sx, proj.sy + 4, bwR * 0.85, bwR * 0.72, -0.18, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const phase = t * 1.35 + this.smoothNormX * 1.4;
    const c0 = stops[0];
    const c1 = stops[1];
    const c2 = stops[2];

    for (let i = 0; i < art.cells.length; i++) {
      const cell = art.cells[i];
      const off = engine.branchOffsets[i];
      const twigFactor = cell.isBird ? 0.22 : 0.82;
      const swayX = Math.sin(t * 1.3 + cell.row * 0.24 + cell.col * 0.08) * 2.2 * twigFactor;
      const swayY = Math.cos(t * 1.1 + cell.col * 0.16) * 1.4 * twigFactor;

      const wx = baseWx - halfW + (cell.col + 0.5) * cellW + swayX + (off ? off.ox : 0);
      const wy = baseWy - halfH + (cell.row + 0.5) * cellH + swayY + (off ? off.oy : 0);
      const wz = baseWz + cell.zDepth;

      let sx = wx;
      let sy = wy;
      let scale = 1;
      let fog = 1;
      if (camera) {
        camera.project(wx, wy, wz, vw, vh, proj);
        if (!proj.visible || proj.fog < 0.05) continue;
        sx = proj.sx;
        sy = proj.sy;
        scale = proj.scale;
        fog = proj.fog * realmFade;
      }

      const fontSize = Math.max(5.5, Math.min(32, Math.round(15.2 * engine.glyphScale * scale)));
      ctx.font = `500 ${fontSize}px ${CONFIG.FONT_MONO}`;

      engine.samplePrismAt(sx, sy, prismSample);
      const totalPrism = Math.min(1.4, cell.prismWeight * (0.95 + engine.prismPulse * 0.45) + prismSample.energy * 0.95);

      if (totalPrism > 0.1) {
        const split = (1.7 + Math.sin(phase + cell.row * 0.5) * 0.55) * totalPrism * scale;
        const pAlpha = Math.min(0.92, (0.45 + totalPrism * 0.45) * fog);
        ctx.fillStyle = `rgba(${c0[0]},${c0[1]},${c0[2]},${(pAlpha * 0.78).toFixed(3)})`;
        ctx.fillText(cell.ch, sx - split, sy - split * 0.35);
        ctx.fillStyle = `rgba(${c1[0]},${c1[1]},${c1[2]},${(pAlpha * 0.74).toFixed(3)})`;
        ctx.fillText(cell.ch, sx + split, sy + split * 0.35);
        ctx.fillStyle = `rgba(${c2[0]},${c2[1]},${c2[2]},${(pAlpha * 0.52).toFixed(3)})`;
        ctx.fillText(cell.ch, sx, sy - split * 0.55);
      }

      const inkAlpha = (cell.isBird
        ? Math.min(0.94, 0.56 + cell.tone * 0.38)
        : Math.min(0.86, 0.28 + cell.tone * 0.52)) * fog;
      ctx.fillStyle = `rgba(${r},${g},${b},${inkAlpha.toFixed(3)})`;
      ctx.fillText(cell.ch, sx, sy);
    }

    ctx.restore();
  }

  // Living, Flowing 3D ASCII Chinese Calligraphy Monuments (风 / 石 / 峡 / 影 / 裁)
  // Includes volumetric 3D ink-shadow plane behind each monument so 3D rotation reveals tangible sculptural thickness!
  _renderLivingMonuments3D(ctx, engine, camera) {
    const [r, g, b] = this.theme.inkRgb;
    const isDark = this.theme.isDark;
    const vw = this.width;
    const vh = this.height;
    const proj = this._proj;
    const projBack = this._proj2;
    const prism = this._prismSample;
    const stops = this._getPrismStops(engine);
    const c0 = stops[0];
    const c1 = stops[1];
    const c2 = stops[2];
    const t = engine.simTime;

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const ordered = engine.monuments
      .map((m) => {
        const cp = { sx: 0, sy: 0, scale: 1, depth: 9999, fog: 0, visible: false };
        camera.project(m.cx, m.cy, m.cz, vw, vh, cp);
        // Active realm renders crisp (1.0); distant realms fade cleanly in normal view, emerge as misty 3D vistas in diorama/orbit view
        const realmDelta = Math.abs(camera.journeyT - m.realmIdx);
        const orbitReveal = Math.min(0.68, camera.dioramaMix * 0.58 + Math.abs(camera.orbitYaw) * 0.7);
        const realmWeight = Math.max(orbitReveal * Math.max(0, 1 - realmDelta * 0.42), Math.max(0, 1 - realmDelta * 1.12));
        return { m, cp, realmWeight };
      })
      .filter((item) => item.cp.depth > 110 && item.cp.fog > 0.06 && item.realmWeight > 0.05)
      .sort((a, bItem) => bItem.cp.depth - a.cp.depth);

    for (let oi = 0; oi < ordered.length; oi++) {
      const { m, cp, realmWeight } = ordered[oi];
      if (cp.sx < -420 || cp.sx > vw + 420 || cp.sy < -380 || cp.sy > vh + 380) continue;

      const haloR = 175 * cp.scale;
      const wash = ctx.createRadialGradient(cp.sx, cp.sy, haloR * 0.08, cp.sx, cp.sy, haloR);
      wash.addColorStop(0, `rgba(${r},${g},${b},${((isDark ? 0.14 : 0.085) * cp.fog * realmWeight).toFixed(3)})`);
      wash.addColorStop(1, `rgba(${r},${g},${b},0)`);
      ctx.fillStyle = wash;
      ctx.beginPath();
      ctx.arc(cp.sx, cp.sy, haloR, 0, Math.PI * 2);
      ctx.fill();

      const glyphs = m.glyphs;
      const clarity = engine.getClarityFactor();
      const waveBase = t * (0.45 + (1 - clarity) * 3.8);

      for (let i = 0; i < glyphs.length; i++) {
        const gl = glyphs[i];
        const wx = m.cx + gl.lx + gl.ox;
        const wy = m.cy + gl.ly + gl.oy;
        const wz = m.cz + gl.lz + gl.oz;

        camera.project(wx, wy, wz, vw, vh, proj);
        if (!proj.visible || proj.fog < 0.05) continue;

        const fontSize = Math.max(5.5, Math.min(36, Math.round(m.fontSize * engine.glyphScale * proj.scale)));
        ctx.font = `${gl.density > 0.62 ? 600 : 400} ${fontSize}px ${CONFIG.FONT_MONO}`;

        // During the 3.5s clarity hold, keep original crisp strokes crystal-clear before softly breathing into wind glyphs!
        const waveStep = clarity > 0.88 ? 0 : Math.floor(waveBase - gl.normX * 7.5 + gl.normY * 4.5);
        const displayChar = clarity > 0.88
          ? gl.ch
          : pickFlowingSculptureGlyph(gl.ch, gl.density, gl.isEdge, waveStep, gl.seedHash);

        const disp = Math.hypot(gl.ox, gl.oy);
        const clarityLift = 0.72 + clarity * 0.28;
        const alpha =
          Math.min(0.98, (0.44 + gl.density * 0.54) * clarityLift * proj.fog * (disp > 110 ? Math.max(0.35, 1 - (disp - 110) / 220) : 1)) *
          realmWeight;

        // True 3D Rear Ink-Echo Layer (subtle during clarity hold, emerges smoothly during 3D orbit)
        if (gl.density > 0.55) {
          camera.project(wx, wy + 4, wz - 64, vw, vh, projBack);
          if (projBack.visible) {
            ctx.fillStyle = `rgba(${r},${g},${b},${(alpha * (0.10 + (1 - clarity) * 0.12)).toFixed(3)})`;
            ctx.fillText(displayChar, projBack.sx, projBack.sy);
          }
        }

        // Sample live liquid prism streams flowing across this living Chinese character!
        engine.samplePrismAt(proj.sx, proj.sy, prism);
        const dispPrism = disp > 22 ? Math.min(0.6, (disp - 22) / 85) : 0;
        const totalPrism = Math.min(1.4, prism.energy * 1.2 + dispPrism * 0.45);

        if (totalPrism > 0.1) {
          const split = (1.6 + totalPrism * 1.9) * proj.scale;
          const pa = Math.min(0.92, alpha * totalPrism * 0.95);
          ctx.fillStyle = `rgba(${c0[0]},${c0[1]},${c0[2]},${pa.toFixed(3)})`;
          ctx.fillText(displayChar, proj.sx - split, proj.sy - split * 0.25);
          ctx.fillStyle = `rgba(${c1[0]},${c1[1]},${c1[2]},${(pa * 0.9).toFixed(3)})`;
          ctx.fillText(displayChar, proj.sx + split, proj.sy + split * 0.25);
          ctx.fillStyle = `rgba(${c2[0]},${c2[1]},${c2[2]},${(pa * 0.68).toFixed(3)})`;
          ctx.fillText(displayChar, proj.sx, proj.sy - split * 0.45);
        }

        ctx.fillStyle = `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
        ctx.fillText(displayChar, proj.sx, proj.sy);
      }
    }

    ctx.restore();
  }

  // Realm III (idx 2): User-Placed Living 3D ASCII Rock Cairns (岩 / 峰 / 礁 / 峦 / 崖)
  _renderCustomStones3D(ctx, engine, camera) {
    if (!engine.customStones || engine.customStones.length === 0) return;
    const realmDist = Math.abs(camera.journeyT - 2);
    const realmFade = Math.max(camera.dioramaMix * 0.45, Math.max(0, 1 - realmDist * 1.15));
    if (realmFade < 0.05) return;

    const [r, g, b] = this.theme.inkRgb;
    const stops = this._getPrismStops(engine);
    const c0 = stops[0];
    const c1 = stops[1];
    const vw = this.width;
    const vh = this.height;
    const proj = this._proj;
    const prism = this._prismSample;
    const t = engine.simTime;

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let si = 0; si < engine.customStones.length; si++) {
      const st = engine.customStones[si];
      camera.project(st.wx, st.wy, st.wz, vw, vh, proj);
      if (!proj.visible || proj.fog < 0.06) continue;

      const halo = ctx.createRadialGradient(proj.sx, proj.sy, 8, proj.sx, proj.sy, 84 * proj.scale);
      halo.addColorStop(0, `rgba(${r},${g},${b},${(0.08 * realmFade * proj.fog).toFixed(3)})`);
      halo.addColorStop(1, `rgba(${r},${g},${b},0)`);
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(proj.sx, proj.sy, 84 * proj.scale, 0, Math.PI * 2);
      ctx.fill();

      for (let i = 0; i < st.glyphs.length; i++) {
        const gl = st.glyphs[i];
        const swayX = Math.sin(t * 1.8 + gl.seedHash * 0.1) * (gl.isEdge ? 4.2 : 1.4);
        const swayY = Math.cos(t * 1.5 + gl.seedHash * 0.13) * (gl.isEdge ? 3.0 : 1.0);
        camera.project(st.wx + gl.lx + swayX, st.wy + gl.ly + swayY, st.wz + gl.lz, vw, vh, proj);
        if (!proj.visible) continue;

        const fs = Math.max(5.5, Math.min(28, Math.round(st.fontSize * engine.glyphScale * proj.scale)));
        ctx.font = `${gl.density > 0.65 ? 600 : 400} ${fs}px ${CONFIG.FONT_MONO}`;
        const ch = pickFlowingSculptureGlyph(gl.ch, gl.density, gl.isEdge, Math.floor(t * 3.8 - gl.normX * 5), gl.seedHash);
        const alpha = Math.min(0.92, (0.38 + gl.density * 0.54) * proj.fog * realmFade);

        engine.samplePrismAt(proj.sx, proj.sy, prism);
        if (prism.energy > 0.12) {
          const sp = 1.6 * Math.min(1.5, prism.energy);
          ctx.fillStyle = `rgba(${c0[0]},${c0[1]},${c0[2]},${(alpha * 0.85).toFixed(3)})`;
          ctx.fillText(ch, proj.sx - sp, proj.sy);
          ctx.fillStyle = `rgba(${c1[0]},${c1[1]},${c1[2]},${(alpha * 0.8).toFixed(3)})`;
          ctx.fillText(ch, proj.sx + sp, proj.sy);
        }
        ctx.fillStyle = `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
        ctx.fillText(ch, proj.sx, proj.sy);
      }
    }
    ctx.restore();
  }

  // Realm II (idx 1): Monumental Shan-Shui 3D Terraced ASCII Cliff Gorge + Roaring Volumetric Cascade + Rainbow Spray Arc
  _renderWaterfall3D(ctx, engine, camera) {
    const realmDist = Math.abs(camera.journeyT - 1);
    const realmFade = Math.max(camera.dioramaMix * 0.52, Math.max(0, 1 - realmDist * 1.15));
    if (realmFade < 0.04) return;

    const anchor = REALM_3D_ANCHORS[1];
    const [r, g, b] = this.theme.inkRgb;
    const isDark = this.theme.isDark;
    const accent = this.theme.accent;
    const stops = this._getPrismStops(engine);
    const c0 = stops[0];
    const c1 = stops[1];
    const c2 = stops[2];
    const vw = this.width;
    const vh = this.height;
    const proj = this._proj;
    const p2 = this._proj2;
    const prism = this._prismSample;
    const gScale = engine.glyphScale;
    const t = engine.simTime;
    const modeMul = engine.waterfallMode === 'gentle' ? 0.62 : engine.waterfallMode === 'torrent' ? 1.55 : 1.0;

    ctx.save();

    const hasAtlas = this.paintingAtlas && this.paintingAtlas.hasAnyLoaded();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // 1. Only draw procedural side cliffs when painting atlas hasn't loaded; otherwise Fan Kuan's real painted granite monolith frames the cascade!
    if (!hasAtlas) {
      const cliffGlyphs = ['|', '¦', ':', ';', '╱', '╲', '~', '·'];
      for (let side = -1; side <= 1; side += 2) {
        for (let row = 0; row < 18; row++) {
          const rf = row / 17;
          const ly = -310 + rf * 550;
          const ledgeStep = Math.sin(rf * 7.2 + side) * 24 + rf * 40;
          const innerEdge = side * (248 + ledgeStep * 0.6);
          for (let col = 0; col < 5; col++) {
            const cf = col / 4;
            const lx = innerEdge + side * (col * 36 + Math.sin(row * 1.3 + col) * 9);
            const lz = 88 - cf * 145 + Math.cos(rf * 5.0 + col) * 24;
            camera.project(anchor.x + lx, anchor.y + ly, anchor.z + lz, vw, vh, proj);
            if (!proj.visible || proj.sy < 64 || proj.sy > vh - 102) continue;

            const cliffShade = Math.max(0.12, (1 - cf * 0.78) * (0.48 + 0.52 * (1 - rf * 0.35)));
            const alpha = cliffShade * proj.fog * realmFade * 0.64;
            if (alpha < 0.04) continue;

            const gIdx = Math.min(cliffGlyphs.length - 1, Math.floor((1 - cliffShade) * cliffGlyphs.length));
            const ch = col === 0 ? (side < 0 ? '╲' : '╱') : cliffGlyphs[gIdx];
            const fs = Math.max(5.5, Math.min(28, Math.round((15.5 - cf * 2.5) * gScale * proj.scale)));
            ctx.font = `${col < 2 ? 600 : 400} ${fs}px ${CONFIG.FONT_MONO}`;
            ctx.fillStyle = `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
            ctx.fillText(ch, proj.sx, proj.sy);
          }
        }
      }
    }

    // 2. Luminous Interactive 3D Silver-Silk Waterfall Curtains aligned seamlessly over Fan Kuan's central granite gorge cleft!
    const curtainGlyphs = ['║', '┃', '│', '┆', '¦', ':', '║', '│'];
    const ptrLocalX = (engine.pointerX - vw * 0.5) * 0.95;
    const ptrLocalY = (engine.pointerY - vh * 0.5) * 0.95;
    const interactive = engine.activeRealmIdx === 1;
    const streamCount = hasAtlas ? 16 : 32;
    const halfWidth = hasAtlas ? 42 : 232;
    const centerShiftX = hasAtlas ? 44 : 0; // Aligns cleanly over Fan Kuan's pure-ASCII waterfall cleft!
    const waterR = hasAtlas ? (isDark ? 204 : 44) : r;
    const waterG = hasAtlas ? (isDark ? 232 : 98) : g;
    const waterB = hasAtlas ? (isDark ? 248 : 138) : b;

    for (let sIdx = 0; sIdx < streamCount; sIdx++) {
      const u = (sIdx / (streamCount - 1)) * 2 - 1;
      const baseLx = centerShiftX + u * halfWidth;
      const baseLz = Math.cos(u * Math.PI * 0.5) * (hasAtlas ? 44 : 105) + ((sIdx % 3) - 1) * 12;
      const streamSpeed = (2.7 + (sIdx % 5) * 0.42) * modeMul;
      const densityMask = 0.58 + 0.42 * Math.cos(u * Math.PI * 0.46);

      for (let step = 0; step < 20; step++) {
        const pf = (step / 20 + ((t * streamSpeed * 0.16 + sIdx * 0.17) % 1)) % 1;
        const ly = (hasAtlas ? -188 : -302) + pf * (hasAtlas ? 380 : 535);
        let lx = baseLx + Math.sin(pf * 8 + sIdx + t * 2.5) * (2.5 + pf * 5);

        if (interactive) {
          const dx = lx - ptrLocalX;
          const dy = ly - ptrLocalY;
          const dist = Math.hypot(dx, dy);
          if (dist < 130) {
            const push = Math.pow(1 - dist / 130, 1.4) * 96;
            lx += (dx >= 0 ? 1 : -1) * push;
          }
        }

        const lz = baseLz + Math.pow(pf, 1.5) * 42;
        camera.project(anchor.x + lx, anchor.y + ly, anchor.z + lz, vw, vh, proj);
        if (!proj.visible || proj.sy < 66 || proj.sy > vh - 102) continue;

        const ch = pf > 0.87 ? '✧' : pf < 0.08 ? '~' : curtainGlyphs[(step + sIdx) % curtainGlyphs.length];
        const alpha = densityMask * (0.34 + Math.sin(pf * Math.PI) * 0.56) * proj.fog * realmFade;
        if (alpha < 0.04) continue;

        const fs = Math.max(5.5, Math.min(26, Math.round((13.5 + pf * 3.0) * gScale * proj.scale)));
        ctx.font = `${pf > 0.45 ? 500 : 400} ${fs}px ${CONFIG.FONT_MONO}`;

        // Continuous silver water-silk line connecting rushing sheet
        if (step % 2 === 0 && pf > 0.08 && pf < 0.88) {
          ctx.strokeStyle = `rgba(${waterR},${waterG},${waterB},${(alpha * 0.36).toFixed(3)})`;
          ctx.lineWidth = 1.0 * proj.scale;
          ctx.beginPath();
          ctx.moveTo(proj.sx, proj.sy - 16 * proj.scale);
          ctx.lineTo(proj.sx, proj.sy + 12 * proj.scale);
          ctx.stroke();
        }

        // Luminous iridescent spray catch near plunge base
        if (pf > 0.64 || Math.abs(u) < 0.35) {
          const sp = 1.3 * proj.scale;
          const pa = alpha * (pf > 0.64 ? 0.62 : 0.28);
          ctx.fillStyle = `rgba(${c0[0]},${c0[1]},${c0[2]},${pa.toFixed(3)})`;
          ctx.fillText(ch, proj.sx - sp, proj.sy);
          ctx.fillStyle = `rgba(${c1[0]},${c1[1]},${c1[2]},${(pa * 0.88).toFixed(3)})`;
          ctx.fillText(ch, proj.sx + sp, proj.sy);
        }

        ctx.fillStyle = `rgba(${waterR},${waterG},${waterB},${alpha.toFixed(3)})`;
        ctx.fillText(ch, proj.sx, proj.sy);
      }
    }

    // 3. Shimmering 3D Prismatic Rainbow Refraction Arc suspended in the plunge mist!
    for (let band = 0; band < 3; band++) {
      const col = stops[band % stops.length];
      const arcR = 235 + band * 12;
      ctx.strokeStyle = `rgba(${col[0]},${col[1]},${col[2]},${((isDark ? 0.32 : 0.26) * realmFade).toFixed(3)})`;
      ctx.lineWidth = 4.2 - band * 0.7;
      ctx.beginPath();
      let started = false;
      for (let k = 0; k <= 32; k++) {
        const ang = Math.PI * (0.14 + (k / 32) * 0.72);
        const wx = anchor.x + Math.cos(ang) * arcR;
        const wy = anchor.y + 185 - Math.sin(ang) * (arcR * 0.62);
        const wz = anchor.z + 135;
        camera.project(wx, wy, wz, vw, vh, proj);
        if (!proj.visible) { started = false; continue; }
        if (!started) { ctx.moveTo(proj.sx, proj.sy); started = true; }
        else ctx.lineTo(proj.sx, proj.sy);
      }
      ctx.stroke();
    }

    // 4. Expanding 3D Basin Foam Rings at the waterfall pool (ly = 212)
    for (let ri = 0; ri < engine.waterfallRings.length; ri++) {
      const ring = engine.waterfallRings[ri];
      const rad = 36 + ring.phase * 225;
      const fade = Math.sin(ring.phase * Math.PI) * realmFade * 0.3;
      if (fade < 0.015) continue;
      ctx.strokeStyle = ri % 3 === 0
        ? `rgba(${c0[0]},${c0[1]},${c0[2]},${(fade * 1.45).toFixed(3)})`
        : `rgba(${r},${g},${b},${fade.toFixed(3)})`;
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      let rStart = false;
      for (let s = 0; s <= 28; s++) {
        const a = (s / 28) * Math.PI * 2;
        const wx = anchor.x + ring.ox + Math.cos(a) * rad;
        const wy = anchor.y + 206;
        const wz = anchor.z + ring.oz + Math.sin(a) * rad * 0.56;
        camera.project(wx, wy, wz, vw, vh, p2);
        if (!p2.visible) { rStart = false; continue; }
        if (!rStart) { ctx.moveTo(p2.sx, p2.sy); rStart = true; }
        else ctx.lineTo(p2.sx, p2.sy);
      }
      ctx.stroke();
    }

    // 5. Billowing Sumi-e Mist Glow at the plunge pool
    camera.project(anchor.x, anchor.y + 190, anchor.z + 45, vw, vh, proj);
    if (proj.visible) {
      const mistR = 290 * proj.scale;
      const grad = ctx.createRadialGradient(proj.sx, proj.sy, 14, proj.sx, proj.sy, mistR);
      grad.addColorStop(0, `rgba(${r},${g},${b},${(0.11 * realmFade * proj.fog).toFixed(3)})`);
      grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(proj.sx, proj.sy, mistR * 1.35, mistR * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 6. Depth-projected 240 Interactive Physics Cascade Droplets & Rebounding Mist Spray
    const parts = engine.waterfallParticles;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      camera.project(anchor.x + p.lx, anchor.y + p.ly, anchor.z + p.lz, vw, vh, proj);
      if (!proj.visible || proj.fog < 0.06) continue;
      if (proj.sy < 64 || proj.sy > vh - 112) continue;

      const fs = Math.max(5.5, Math.min(34, Math.round(p.size * gScale * proj.scale)));
      ctx.font = `${p.isMist ? 400 : 500} ${fs}px ${CONFIG.FONT_MONO}`;
      const ch = p.isMist ? p.mistCh : p.ch;
      const alpha = (p.isMist ? p.life * 0.78 : 0.54 + Math.min(0.4, p.vy / 460)) * proj.fog * realmFade;
      if (alpha < 0.03) continue;

      if (!p.isMist && p.vy > 200) {
        const streakLen = Math.min(36, p.vy * 0.08 * proj.scale);
        ctx.strokeStyle = `rgba(${r},${g},${b},${(alpha * 0.28).toFixed(3)})`;
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.moveTo(proj.sx, proj.sy - streakLen);
        ctx.lineTo(proj.sx, proj.sy + 3);
        ctx.stroke();
      }

      engine.samplePrismAt(proj.sx, proj.sy, prism);
      const pBoost = Math.max(p.isMist ? 0.62 : p.prism * 0.52, prism.energy);
      if (pBoost > 0.22) {
        const sp = (1.6 + pBoost * 1.5) * proj.scale;
        const pa = Math.min(0.9, alpha * pBoost * 1.2);
        ctx.fillStyle = `rgba(${c0[0]},${c0[1]},${c0[2]},${pa.toFixed(3)})`;
        ctx.fillText(ch, proj.sx - sp, proj.sy);
        ctx.fillStyle = `rgba(${c1[0]},${c1[1]},${c1[2]},${(pa * 0.92).toFixed(3)})`;
        ctx.fillText(ch, proj.sx + sp, proj.sy);
        if (p.isMist) {
          ctx.fillStyle = `rgba(${c2[0]},${c2[1]},${c2[2]},${(pa * 0.68).toFixed(3)})`;
          ctx.fillText(ch, proj.sx, proj.sy - sp * 0.5);
        }
      }

      if (i % 23 === 0 && p.isMist) {
        ctx.fillStyle = accent;
        ctx.globalAlpha = alpha * 0.82;
        ctx.fillText(ch, proj.sx, proj.sy);
        ctx.globalAlpha = 1;
      } else {
        ctx.fillStyle = `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
        ctx.fillText(ch, proj.sx, proj.sy);
      }
    }

    ctx.restore();
  }

  // Global Living 3D Articulated Sumi-e & ASCII Ink-Crane Trio + Feibai Calligraphy Silk Ribbon ("墨鹤凌风")
  _renderInkDragon3D(ctx, engine, camera) {
    const flock = engine.dragon3D;
    if (!flock) return;

    const [r, g, b] = this.theme.inkRgb;
    const isDark = this.theme.isDark;
    const accent = this.theme.accent;
    const stops = this._getPrismStops(engine);
    const c0 = stops[0];
    const c1 = stops[1];
    const c2 = stops[2];
    const vw = this.width;
    const vh = this.height;
    const proj = this._proj;
    const proj2 = this._proj2;
    const gScale = engine.glyphScale;
    const fx = camera.focusX;
    const fy = camera.focusY;
    const fz = camera.focusZ;
    const t = engine.simTime;

    ctx.save();

    // 1. Crisp Expanding 3D Calligraphic Shockwave Rings ("惊鸿破空")
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const shockGlyphs = ['鹤', '风', '云', '墨', '岚', '✦', '·', '羽'];
    for (let wi = 0; wi < flock.roarWaves.length; wi++) {
      const w = flock.roarWaves[wi];
      if (!w.active || w.life <= 0.02) continue;
      const alpha = w.life * w.life;

      // Hairline calligraphic ink circle in 3D space
      ctx.beginPath();
      let ringStarted = false;
      for (let s = 0; s <= 36; s++) {
        const ang = (s / 36) * Math.PI * 2;
        camera.project(
          fx + w.x + Math.cos(ang) * w.radius,
          fy + w.y + Math.sin(ang) * w.radius * 0.62,
          fz + w.z + Math.sin(ang * 2) * 42,
          vw,
          vh,
          proj
        );
        if (!proj.visible || proj.sy < 68 || proj.sy > vh - 96) {
          ringStarted = false;
          continue;
        }
        if (!ringStarted) {
          ctx.moveTo(proj.sx, proj.sy);
          ringStarted = true;
        } else {
          ctx.lineTo(proj.sx, proj.sy);
        }
      }
      ctx.strokeStyle = `rgba(${r},${g},${b},${(alpha * 0.24).toFixed(3)})`;
      ctx.lineWidth = 1.05;
      ctx.stroke();

      // Sparse poetic runes riding the ring crest
      const count = 16;
      for (let k = 0; k < count; k++) {
        const ang = (k / count) * Math.PI * 2 + t * 0.9;
        camera.project(
          fx + w.x + Math.cos(ang) * w.radius,
          fy + w.y + Math.sin(ang) * w.radius * 0.62,
          fz + w.z + Math.sin(ang * 2) * 42,
          vw,
          vh,
          proj
        );
        if (!proj.visible || proj.sy < 68 || proj.sy > vh - 96) continue;

        const fs = Math.max(6, Math.min(28, Math.round((15 + (1 - w.life) * 5) * gScale * proj.scale)));
        ctx.font = `400 ${fs}px 'Noto Serif SC', ${CONFIG.FONT_MONO}`;
        const glyph = shockGlyphs[k % shockGlyphs.length];
        if (k % 5 === 0) {
          ctx.fillStyle = accent;
          ctx.globalAlpha = alpha * 0.84;
          ctx.fillText(glyph, proj.sx, proj.sy);
          ctx.globalAlpha = 1;
        } else {
          ctx.fillStyle = `rgba(${r},${g},${b},${(alpha * 0.72).toFixed(3)})`;
          ctx.fillText(glyph, proj.sx, proj.sy);
        }
      }
    }

    if (!flock.enabled) {
      ctx.restore();
      return;
    }

    // 2. Continuous Single-Path Sumi-e Feibai (飞白) Calligraphy Silk Ribbon trailing behind Lead Crane
    const pts = [];
    for (let i = 0; i < flock.segmentCount; i++) {
      const cp = { sx: 0, sy: 0, scale: 1, depth: 9999, fog: 0, visible: false };
      camera.project(fx + flock.segX[i], fy + flock.segY[i], fz + flock.segZ[i], vw, vh, cp);
      if (cp.visible && cp.fog > 0.06 && cp.sy >= 60 && cp.sy <= vh - 86) {
        pts.push({ i, sx: cp.sx, sy: cp.sy, scale: cp.scale, fog: cp.fog });
      }
    }

    if (pts.length >= 6) {
      // Precompute smooth unit normals & 3D ribbon twist along the spline
      const nxs = new Float32Array(pts.length);
      const nys = new Float32Array(pts.length);
      const widths = new Float32Array(pts.length);

      for (let k = 0; k < pts.length; k++) {
        const pPrev = pts[Math.max(0, k - 1)];
        const pNext = pts[Math.min(pts.length - 1, k + 1)];
        const dx = pNext.sx - pPrev.sx;
        const dy = pNext.sy - pPrev.sy;
        const len = Math.hypot(dx, dy) + 1e-4;
        nxs[k] = -dy / len;
        nys[k] = dx / len;

        const f = k / (pts.length - 1);
        const envelope = Math.sin(Math.pow(f, 0.62) * Math.PI);
        const twist = 0.28 + 0.72 * Math.abs(Math.sin(f * Math.PI * 1.85 - t * 1.25));
        widths[k] = (3.5 + envelope * 13.5) * twist * pts[k].scale;
      }

      const first = pts[0];
      const last = pts[pts.length - 1];

      // Draw 5 continuous smooth Bezier Feibai dry-brush hairlines (ZERO overlapping segment dots!)
      const strands = [
        { off: -0.95, lw: 0.75, alpha: isDark ? 0.36 : 0.22, prism: false },
        { off: -0.35, lw: 1.55, alpha: isDark ? 0.56 : 0.38, prism: false },
        { off: 0.15, lw: 0.9, alpha: isDark ? 0.34 : 0.2, prism: false },
        { off: 0.72, lw: 0.6, alpha: isDark ? 0.24 : 0.14, prism: false },
        { off: -1.12, lw: 1.1, alpha: isDark ? 0.62 : 0.44, prism: true },
      ];

      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      for (let si = 0; si < strands.length; si++) {
        const st = strands[si];
        const grad = ctx.createLinearGradient(first.sx, first.sy, last.sx, last.sy);
        if (st.prism) {
          grad.addColorStop(0.0, `rgba(${c0[0]},${c0[1]},${c0[2]},0)`);
          grad.addColorStop(0.14, `rgba(${c0[0]},${c0[1]},${c0[2]},${st.alpha.toFixed(3)})`);
          grad.addColorStop(0.52, `rgba(${c1[0]},${c1[1]},${c1[2]},${(st.alpha * 0.85).toFixed(3)})`);
          grad.addColorStop(0.84, `rgba(${c2[0]},${c2[1]},${c2[2]},${(st.alpha * 0.42).toFixed(3)})`);
          grad.addColorStop(1.0, `rgba(${c2[0]},${c2[1]},${c2[2]},0)`);
        } else {
          grad.addColorStop(0.0, `rgba(${r},${g},${b},0)`);
          grad.addColorStop(0.1, `rgba(${r},${g},${b},${st.alpha.toFixed(3)})`);
          grad.addColorStop(0.68, `rgba(${r},${g},${b},${(st.alpha * 0.62).toFixed(3)})`);
          grad.addColorStop(1.0, `rgba(${r},${g},${b},0)`);
        }

        ctx.strokeStyle = grad;
        ctx.lineWidth = st.lw * Math.max(0.7, Math.min(1.25, first.scale));
        ctx.beginPath();
        let started = false;
        for (let k = 1; k < pts.length; k++) {
          const px = pts[k].sx + nxs[k] * widths[k] * st.off;
          const py = pts[k].sy + nys[k] * widths[k] * st.off;
          if (!started) {
            ctx.moveTo(px, py);
            started = true;
          } else {
            const prevX = pts[k - 1].sx + nxs[k - 1] * widths[k - 1] * st.off;
            const prevY = pts[k - 1].sy + nys[k - 1] * widths[k - 1] * st.off;
            ctx.quadraticCurveTo(prevX, prevY, (prevX + px) * 0.5, (prevY + py) * 0.5);
          }
        }
        ctx.stroke();
      }

      // Pure silk-ribbon wind wake without stray calligraphy letters in the open sky
    }

    // 3. Painter-Sorted Articulated 3D Flapping Sumi-e & ASCII Ink Cranes ("云鹤三羽")
    const cranes = flock.cranes || [];
    const skyLiftY =
      Math.abs(camera.journeyT) < 0.75
        ? -72
        : Math.abs(camera.journeyT - 3) < 0.75
          ? -112
          : 0;
    const projectedCranes = [];
    for (let ci = 0; ci < cranes.length; ci++) {
      const cr = cranes[ci];
      const cp = { sx: 0, sy: 0, scale: 1, depth: 9999, fog: 0, visible: false };
      camera.project(fx + cr.x, fy + cr.y + skyLiftY, fz + cr.z, vw, vh, cp);
      if (!cp.visible || cp.fog < 0.08 || cp.sy < 68 || cp.sy > vh - 96) continue;

      // Project a short velocity look-ahead point to get true 2D screen flight direction!
      const vLen = Math.hypot(cr.vx, cr.vy, cr.vz) + 1e-4;
      camera.project(
        fx + cr.x + (cr.vx / vLen) * 32,
        fy + cr.y + skyLiftY + (cr.vy / vLen) * 32,
        fz + cr.z + (cr.vz / vLen) * 32,
        vw,
        vh,
        proj2
      );
      const svx = proj2.visible ? proj2.sx - cp.sx : cr.vx;
      const svy = proj2.visible ? proj2.sy - cp.sy : cr.vy;
      projectedCranes.push({ cr, cp, svx, svy });
    }

    projectedCranes.sort((a, bItem) => bItem.cp.depth - a.cp.depth);

    for (let ci = 0; ci < projectedCranes.length; ci++) {
      const { cr, cp, svx, svy } = projectedCranes[ci];
      const s = cr.scale * cp.scale * (0.8 + gScale * 0.18);
      const alpha = Math.min(0.95, cp.fog * (isDark ? 0.94 : 0.88));

      // Smooth 3D foreshortened turn facing (graceful banking curve turn instead of instant horizontal snap!)
      const targetFacing = svx >= 0 ? 1 : -1;
      if (typeof cr.smoothFacing !== 'number') cr.smoothFacing = targetFacing;
      cr.smoothFacing += (targetFacing - cr.smoothFacing) * 0.12;
      const facingScaleX =
        Math.abs(cr.smoothFacing) < 0.24
          ? (cr.smoothFacing >= 0 ? 0.24 : -0.24)
          : cr.smoothFacing;

      const pitch = Math.max(-0.38, Math.min(0.38, Math.atan2(svy, Math.abs(svx) + 22)));
      const bankRoll = (cr.bank || 0) * 0.28;

      // Articulated 2-joint crane wingbeat kinematics (shoulder leads, outer primary feathers whip smoothly!)
      const glideAtten = 1 - (cr.glideMix || 0) * 0.62;
      const flap1 = Math.sin(cr.wingPhase) * glideAtten;
      const flap2 = Math.sin(cr.wingPhase - 0.68) * glideAtten;

      ctx.save();
      ctx.translate(cp.sx, cp.sy);
      ctx.scale(facingScaleX * s, s);
      ctx.rotate(pitch + bankRoll);

      // --- A. Far Wing (background wing, graceful depth-softened Sumi-e ink silhouette) ---
      const farLift = -14 - flap1 * 24;
      const farTipX = -6 - flap2 * 8;
      const farTipY = -28 - flap2 * 34;
      ctx.fillStyle = `rgba(${r},${g},${b},${(alpha * 0.44).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(4, -2);
      ctx.quadraticCurveTo(8, farLift * 0.72, farTipX + 8, farTipY);
      ctx.quadraticCurveTo(-4, farLift * 0.55 - 4, -14, -1);
      ctx.closePath();
      ctx.fill();

      // --- B. Trailing Crane Legs & Wispy Tail Plumes (crisp minimalist ink hairlines) ---
      ctx.strokeStyle = `rgba(${r},${g},${b},${(alpha * 0.68).toFixed(3)})`;
      ctx.lineWidth = 1.15;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-14, 1.5);
      ctx.quadraticCurveTo(-28, 3.5, -42, 2.2 + flap1 * 1.8);
      ctx.moveTo(-13, 3.2);
      ctx.quadraticCurveTo(-26, 6.0, -37, 5.2 + flap1 * 1.4);
      ctx.stroke();

      // Dark tail plume bustle (signature black crane tail-coverts!)
      ctx.fillStyle = `rgba(${r},${g},${b},${(alpha * 0.84).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(-10, -2.5);
      ctx.quadraticCurveTo(-20, -4.5, -24, 0.5);
      ctx.quadraticCurveTo(-18, 4.2, -10, 2.8);
      ctx.closePath();
      ctx.fill();

      // --- C. Graceful Tapered Crane Torso, Slender Arched Neck & Pointed Beak ---
      ctx.fillStyle = `rgba(${r},${g},${b},${(alpha * 0.9).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(15, -1.6);
      ctx.quadraticCurveTo(4, -5.8, -13, -1.8);
      ctx.quadraticCurveTo(-15, 2.8, -4, 4.2);
      ctx.quadraticCurveTo(8, 4.2, 15, 0.8);
      ctx.closePath();
      ctx.fill();

      // Slender outstretched S-curved crane neck
      ctx.strokeStyle = `rgba(${r},${g},${b},${(alpha * 0.92).toFixed(3)})`;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(12, -0.5);
      ctx.bezierCurveTo(22, -2.5, 29, -5.5, 36, -4.2);
      ctx.stroke();

      // Sculpted small crane head + needle-sharp beak
      ctx.fillStyle = `rgba(${r},${g},${b},${(alpha * 0.95).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(36.5, -4.2, 2.7, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = `rgba(${r},${g},${b},${(alpha * 0.92).toFixed(3)})`;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(38.5, -4.2);
      ctx.lineTo(48.5, -3.2);
      ctx.stroke();

      // Iconic Red-Crowned Crane Vermilion Accent ("丹顶一点朱")
      ctx.fillStyle = accent;
      ctx.globalAlpha = Math.min(1, alpha * 0.96);
      ctx.beginPath();
      ctx.arc(36.2, -5.9, 1.85, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;

      // --- D. Near Sweeping Articulated Wing (Sumi-e Wash + Splayed Primary Feathers + Crisp ASCII Rim) ---
      const wristX = 2 + Math.abs(flap1) * 3;
      const wristY = -9 - flap1 * 21;
      const tipX = -15 - flap2 * 6;
      const tipY = -20 - flap2 * 39;

      // Primary wing body wash (deep ink at shoulder & primary tips, translucent Xuan-white feathers in middle!)
      const wingGrad = ctx.createLinearGradient(6, 0, tipX, tipY);
      wingGrad.addColorStop(0.0, `rgba(${r},${g},${b},${(alpha * 0.9).toFixed(3)})`);
      wingGrad.addColorStop(0.45, `rgba(${r},${g},${b},${(alpha * 0.52).toFixed(3)})`);
      wingGrad.addColorStop(1.0, `rgba(${r},${g},${b},${(alpha * 0.94).toFixed(3)})`);
      ctx.fillStyle = wingGrad;
      ctx.beginPath();
      ctx.moveTo(9, -1);
      ctx.quadraticCurveTo(wristX + 5, wristY - 2, tipX, tipY);
      ctx.quadraticCurveTo(wristX - 10, wristY + 7, -14, 1.8);
      ctx.closePath();
      ctx.fill();

      // Four crisp splayed primary pinion feathers fanning gracefully at the wingtip
      ctx.strokeStyle = `rgba(${r},${g},${b},${(alpha * 0.88).toFixed(3)})`;
      ctx.lineWidth = 1.15;
      for (let fIdx = 0; fIdx < 4; fIdx++) {
        const ff = fIdx / 3;
        const bx = wristX * (1 - ff * 0.35) + tipX * (ff * 0.35) - 2;
        const by = wristY * (1 - ff * 0.35) + tipY * (ff * 0.35) + 2;
        const fxTip = tipX - fIdx * 4.2;
        const fyTip = tipY + fIdx * (flap2 > 0 ? 4.8 : -2.6) + 2;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.quadraticCurveTo((bx + fxTip) * 0.5 - 2, (by + fyTip) * 0.5, fxTip, fyTip);
        ctx.stroke();
      }

      // Whisper-thin iridescent prism glint tracing ONLY the upper sunlit leading edge of the near wing!
      const edgeGrad = ctx.createLinearGradient(9, -1, tipX, tipY);
      edgeGrad.addColorStop(0, `rgba(${c0[0]},${c0[1]},${c0[2]},${(alpha * 0.65).toFixed(3)})`);
      edgeGrad.addColorStop(0.6, `rgba(${c1[0]},${c1[1]},${c1[2]},${(alpha * 0.58).toFixed(3)})`);
      edgeGrad.addColorStop(1, `rgba(${c2[0]},${c2[1]},${c2[2]},0)`);
      ctx.strokeStyle = edgeGrad;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(9, -1.6);
      ctx.quadraticCurveTo(wristX + 5, wristY - 2.6, tipX, tipY - 0.6);
      ctx.stroke();

      // Restrained, razor-sharp ASCII feather shading glyphs along the wing & torso (matching sparrow reference!)
      if (s > 0.58) {
        const facing = facingScaleX >= 0 ? 1 : -1;
        ctx.save();
        // Keep ASCII glyphs upright even when crane flies left
        ctx.scale(facing, 1);
        const asciiFs = Math.max(5.5, Math.min(13, Math.round(9.5 * (0.55 + gScale * 0.45))));
        ctx.font = `400 ${asciiFs}px ${CONFIG.FONT_MONO}`;
        ctx.fillStyle = `rgba(${r},${g},${b},${(alpha * 0.72).toFixed(3)})`;
        ctx.fillText('#', facing * 1, -1);
        ctx.fillText('+', facing * (wristX - 1), wristY + 2);
        ctx.fillText('~', facing * ((wristX + tipX) * 0.55), (wristY + tipY) * 0.55 + 2);
        ctx.fillText('·', facing * (tipX - 3), tipY + 1);
        ctx.restore();
      }

      ctx.restore();
    }

    ctx.restore();
  }

  // Global Gravity Pulse Ring VFX ("聚墨破空")
  _renderGravityPulse(ctx, engine) {
    const gp = engine.gravityPulse;
    if (!gp || !gp.active) return;
    const p = gp.age / gp.duration;
    const fade = Math.sin(Math.min(1, p) * Math.PI);
    if (fade < 0.03) return;

    const stops = this._getPrismStops(engine);
    const c0 = stops[0];
    const c1 = stops[1];
    const rad = 28 + Math.pow(p, 0.72) * 440;

    ctx.save();
    ctx.strokeStyle = `rgba(${c0[0]},${c0[1]},${c0[2]},${(fade * 0.55).toFixed(3)})`;
    ctx.lineWidth = 2.2 * (1 - p * 0.6);
    ctx.beginPath();
    ctx.arc(gp.x, gp.y, rad, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = `rgba(${c1[0]},${c1[1]},${c1[2]},${(fade * 0.42).toFixed(3)})`;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([8, 12]);
    ctx.beginPath();
    ctx.arc(gp.x, gp.y, rad * 0.76, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  // Realm VI (idx 5): 3D Perspective Classical Poetry Corridor & Fluttering 3D ASCII Petals
  _renderPoetryTunnel3D(ctx, engine, camera) {
    const realmDist = Math.abs(camera.journeyT - 5);
    const realmFade = Math.max(camera.dioramaMix * 0.52, Math.max(0, 1 - realmDist * 1.15));
    if (realmFade < 0.04) return;

    const anchor = REALM_3D_ANCHORS[5];
    const [r, g, b] = this.theme.inkRgb;
    const accent = this.theme.accent;
    const stops = this._getPrismStops(engine);
    const c0 = stops[0];
    const c1 = stops[1];
    const vw = this.width;
    const vh = this.height;
    const proj = this._proj;
    const gScale = engine.glyphScale;
    const t = engine.simTime;
    const ptrX = engine.pointerX;
    const ptrY = engine.pointerY;

    ctx.save();

    // 1. Subtle 3D Perspective Corridor Meridian Rings (vanishing-point depth architecture)
    for (let ring = 0; ring < 4; ring++) {
      const zOff = -360 + ((ring * 240 + t * 55) % 860);
      const radX = 430;
      const radY = 230;
      ctx.strokeStyle = `rgba(${r},${g},${b},${(0.08 * realmFade).toFixed(3)})`;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      let started = false;
      for (let s = 0; s <= 32; s++) {
        const a = (s / 32) * Math.PI * 2;
        camera.project(anchor.x + Math.cos(a) * radX, anchor.y - 25 + Math.sin(a) * radY, anchor.z + zOff, vw, vh, proj);
        if (!proj.visible) { started = false; continue; }
        if (!started) { ctx.moveTo(proj.sx, proj.sy); started = true; }
        else ctx.lineTo(proj.sx, proj.sy);
      }
      ctx.stroke();
    }

    // 2. Depth-sorted Vertical Classical Poetry Strips flying through 3D Z-lanes
    const orderedStreams = engine.poetryStreams
      .map((ps) => {
        const cp = { sx: 0, sy: 0, scale: 1, depth: 9999, fog: 0, visible: false };
        camera.project(anchor.x + ps.lx, anchor.y + ps.ly, anchor.z + ps.lz, vw, vh, cp);
        return { ps, cp };
      })
      .filter((item) => item.cp.visible && item.cp.fog > 0.06)
      .sort((a, bItem) => bItem.cp.depth - a.cp.depth);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let si = 0; si < orderedStreams.length; si++) {
      const { ps, cp } = orderedStreams[si];
      const baseFs = Math.max(7.5, Math.min(36, Math.round(21 * gScale * cp.scale)));
      const charStep = baseFs * 1.24;
      const baseAlpha = Math.min(0.92, cp.fog * realmFade * (0.48 + Math.min(0.45, cp.scale * 0.45)));
      if (baseAlpha < 0.04) continue;

      // Hairline vertical scroll guide behind each floating poem strip (strictly cleared above bottom dock!)
      const safeBottom = vh - 168;
      const topY = cp.sy - (ps.chars.length * charStep) * 0.5;
      const botY = cp.sy + (ps.chars.length * charStep) * 0.48;
      if (topY < safeBottom - 16) {
        ctx.strokeStyle = `rgba(${r},${g},${b},${(baseAlpha * 0.16).toFixed(3)})`;
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.moveTo(cp.sx + baseFs * 0.62, Math.max(72, topY));
        ctx.lineTo(cp.sx + baseFs * 0.62, Math.min(safeBottom, botY));
        ctx.stroke();
      }

      ctx.font = `400 ${baseFs}px 'Noto Serif SC', ${CONFIG.FONT_MONO}`;
      for (let ci = 0; ci < ps.chars.length; ci++) {
        const gx = cp.sx + Math.sin(t * 1.4 + ps.phase + ci * 0.5) * 3.2 * cp.scale;
        const gy = topY + ci * charStep;
        if (gy < 72 || gy > safeBottom) continue;

        const dPtr = Math.hypot(gx - ptrX, gy - ptrY);
        const prox = dPtr < 155 ? 1 - dPtr / 155 : 0;
        const charAlpha = Math.min(0.96, baseAlpha * (0.78 + prox * 0.35));

        if (prox > 0.12 || engine.poetryGatherMix > 0.45) {
          const sp = (1.6 + prox * 2.2) * cp.scale;
          const pa = charAlpha * Math.max(prox * 0.85, engine.poetryGatherMix * 0.45);
          ctx.fillStyle = `rgba(${c0[0]},${c0[1]},${c0[2]},${pa.toFixed(3)})`;
          ctx.fillText(ps.chars[ci], gx - sp, gy);
          ctx.fillStyle = `rgba(${c1[0]},${c1[1]},${c1[2]},${(pa * 0.9).toFixed(3)})`;
          ctx.fillText(ps.chars[ci], gx + sp, gy);
        }

        if (ps.accent && ci === 0) {
          ctx.fillStyle = accent;
          ctx.globalAlpha = charAlpha;
          ctx.fillText(ps.chars[ci], gx, gy);
          ctx.globalAlpha = 1;
        } else {
          ctx.fillStyle = `rgba(${r},${g},${b},${charAlpha.toFixed(3)})`;
          ctx.fillText(ps.chars[ci], gx, gy);
        }
      }
    }

    // 3. Fluttering 3D ASCII Petals (✿ ❀ ✾ ✧) swirling across the poetry corridor
    const petals = engine.petals3D;
    for (let i = 0; i < petals.length; i++) {
      const pt = petals[i];
      camera.project(anchor.x + pt.lx, anchor.y + pt.ly, anchor.z + pt.lz, vw, vh, proj);
      if (!proj.visible || proj.fog < 0.06) continue;
      if (proj.sy < 70 || proj.sy > vh - 165) continue;

      const fs = Math.max(5.5, Math.min(34, Math.round(pt.size * gScale * proj.scale)));
      const alpha = Math.min(0.88, proj.fog * realmFade * (pt.accent ? 0.72 : 0.56));
      if (alpha < 0.04) continue;

      ctx.save();
      ctx.translate(proj.sx, proj.sy);
      ctx.rotate(pt.rot);
      ctx.font = `400 ${fs}px ${CONFIG.FONT_MONO}`;
      if (pt.accent) {
        ctx.fillStyle = accent;
        ctx.globalAlpha = alpha;
        ctx.fillText(pt.ch, 0, 0);
      } else if (i % 4 === 0) {
        ctx.fillStyle = `rgba(${c1[0]},${c1[1]},${c1[2]},${(alpha * 0.9).toFixed(3)})`;
        ctx.fillText(pt.ch, 0, 0);
      } else {
        ctx.fillStyle = `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
        ctx.fillText(pt.ch, 0, 0);
      }
      ctx.restore();
    }

    ctx.restore();
  }

  // Realm IV: Authentic Carved Vermilion Seals stamped live onto the Xuan Scroll (朱文 / 白文 · 方印 / 椭圆 / 葫芦)
  _renderCustomSeals(ctx, engine) {
    const seals = engine.userSeals;
    if (!seals || seals.length === 0) return;

    const accent = this.theme.accent;
    const paper = this.theme.paperBg;

    ctx.save();
    for (let i = 0; i < seals.length; i++) {
      const s = seals[i];
      const cx = s.nx * this.width;
      const cy = s.ny * this.height;
      const press = Math.min(1, s.age * 7.5);
      const scale = 1.14 - 0.14 * press;
      const chars = Array.from(s.text || '风墨').slice(0, 4);

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(s.angle);
      ctx.scale(scale, scale);
      ctx.globalAlpha = 0.88 * press;

      const isBai = s.style === 'bai'; // 白文 (solid vermilion block with ivory text)
      const w = s.shape === 'oval' ? 44 : 48;
      const h = s.shape === 'gourd' ? 58 : s.shape === 'oval' ? 56 : 48;

      const traceShape = () => {
        ctx.beginPath();
        if (s.shape === 'oval') {
          ctx.ellipse(0, 0, w * 0.5, h * 0.5, 0, 0, Math.PI * 2);
        } else if (s.shape === 'gourd') {
          ctx.arc(0, -13, 14, 0, Math.PI * 2);
          ctx.arc(0, 12, 19, 0, Math.PI * 2);
        } else {
          ctx.rect(-w * 0.5, -h * 0.5, w, h);
        }
      };

      traceShape();
      if (isBai) {
        ctx.fillStyle = accent;
        ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(200, 62, 43, 0.04)';
        ctx.fill();
        ctx.strokeStyle = accent;
        ctx.lineWidth = 2.1;
        ctx.stroke();
      }

      // Traditional carved seal character layout (1..4 chars in classical right-to-left vertical order)
      ctx.fillStyle = isBai ? paper : accent;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (chars.length === 1) {
        ctx.font = `600 24px 'Ma Shan Zheng', 'Noto Serif SC', serif`;
        ctx.fillText(chars[0], 0, 1);
      } else if (chars.length === 2) {
        ctx.font = `600 17px 'Ma Shan Zheng', 'Noto Serif SC', serif`;
        ctx.fillText(chars[0], 0, -10);
        ctx.fillText(chars[1], 0, 11);
      } else {
        ctx.font = `600 14.5px 'Ma Shan Zheng', 'Noto Serif SC', serif`;
        const coords = [
          [9.5, -10],
          [9.5, 10],
          [-9.5, -10],
          [-9.5, 10],
        ];
        for (let ci = 0; ci < chars.length; ci++) {
          ctx.fillText(chars[ci], coords[ci][0], coords[ci][1]);
        }
      }

      // Deterministic stone-carved paper-grain wear flecks
      ctx.fillStyle = paper;
      for (let k = 0; k < 7; k++) {
        const fx = (((s.seed * (k + 3) * 19) % 38) - 19);
        const fy = (((s.seed * (k + 5) * 31) % 38) - 19);
        ctx.fillRect(fx, fy, 1.6, 1.4);
      }

      ctx.restore();
    }
    ctx.restore();
  }

  _renderInkRibbons(ctx, engine) {
    const ribbons = engine.ribbons;
    if (!ribbons || ribbons.length === 0) return;
    const [r, g, b] = this.theme.inkRgb;
    const accent = this.theme.accent;
    const vh = this.height;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (let i = 0; i < ribbons.length; i++) {
      const rb = ribbons[i];
      if (rb.count < 3) continue;
      if (rb.ty[0] < 70 || rb.ty[0] > vh - 90) continue;
      const lifeRatio = rb.age / rb.maxAge;
      const fade = Math.sin(Math.min(1, lifeRatio) * Math.PI);
      if (fade < 0.04) continue;

      const speedBoost = Math.min(1.35, 0.45 + rb.speed * 0.55);
      const alpha = fade * (rb.accent ? 0.16 : 0.11) * speedBoost;
      ctx.strokeStyle = rb.accent ? accent : `rgba(${r},${g},${b},${Math.min(0.18, alpha).toFixed(3)})`;
      ctx.globalAlpha = rb.accent ? Math.min(0.2, alpha) : 1;
      ctx.lineWidth = rb.weight * 0.72;

      ctx.beginPath();
      ctx.moveTo(rb.tx[0], rb.ty[0]);
      for (let k = 1; k < rb.count; k++) {
        const prevX = rb.tx[k - 1];
        const prevY = rb.ty[k - 1];
        const curX = rb.tx[k];
        const curY = rb.ty[k];
        if (Math.abs(curX - prevX) > 90 || Math.abs(curY - prevY) > 90) break;
        const midX = (prevX + curX) * 0.5;
        const midY = (prevY + curY) * 0.5;
        ctx.quadraticCurveTo(prevX, prevY, midX, midY);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  _renderImprintAccent(ctx, engine) {
    const imprints = engine.imprints;
    const obstacles = engine.obstacles;
    if (!imprints || !obstacles || !obstacles.imprintZone) return;
    const weight = imprints.getWeight();
    if (weight < 0.04) return;

    const z = obstacles.imprintZone;
    const left = z.left - (engine.scrollX || 0);
    const right = z.right - (engine.scrollX || 0);
    const top = z.top - engine.scrollY;
    const bottom = z.bottom - engine.scrollY;
    if (right < -40 || left > this.width + 40 || bottom < -40 || top > this.height + 40) return;

    const lp = engine.lanternPos || { u: 0.54, v: 0.42 };
    const lanternX = left + z.width * lp.u;
    const lanternY = top + z.height * lp.v;
    const shiftX = (lp.u - 0.5) * -32;
    const shiftY = (lp.v - 0.5) * -22;

    const cx = left + z.width * 0.52 + shiftX;
    const cy = top + z.height * 0.48 + shiftY;
    const rad = Math.min(z.width, z.height) * 0.42;
    const id = imprints.activeId || 'ridge';
    const [r, g, b] = this.theme.inkRgb;
    const isDark = this.theme.isDark;

    ctx.save();

    // 1. Warm Translucent Paper-Lantern Glow (responds in real-time to dragging the lantern orb!)
    const lanternGrad = ctx.createRadialGradient(lanternX, lanternY, 8, lanternX, lanternY, rad * 1.45);
    lanternGrad.addColorStop(0, isDark ? `rgba(248, 214, 152, ${(0.24 * weight).toFixed(3)})` : `rgba(246, 188, 108, ${(0.24 * weight).toFixed(3)})`);
    lanternGrad.addColorStop(0.55, isDark ? `rgba(232, 168, 108, ${(0.09 * weight).toFixed(3)})` : `rgba(232, 148, 86, ${(0.08 * weight).toFixed(3)})`);
    lanternGrad.addColorStop(1, 'rgba(246, 188, 108, 0)');
    ctx.fillStyle = lanternGrad;
    ctx.fillRect(left, top, z.width, z.height);

    // 2. Motif Architectural Accent (all 6 shadow scenes!)
    if (id === 'moon') {
      ctx.strokeStyle = this.theme.accent;
      ctx.globalAlpha = 0.34 * weight;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(cx, cy - rad * 0.06, rad * 0.54, -Math.PI * 0.32, Math.PI * 0.72);
      ctx.stroke();
    } else if (id === 'ridge') {
      ctx.fillStyle = this.theme.accent;
      ctx.globalAlpha = 0.22 * weight;
      ctx.beginPath();
      ctx.arc(cx + rad * 0.38, cy - rad * 0.34, Math.max(18, rad * 0.14), 0, Math.PI * 2);
      ctx.fill();
    } else if (id === 'wave') {
      ctx.strokeStyle = this.theme.accent;
      ctx.globalAlpha = 0.26 * weight;
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.arc(cx - rad * 0.05, cy + rad * 0.06, rad * 0.48, Math.PI * 0.85, Math.PI * 1.85);
      ctx.stroke();
    } else if (id === 'pine') {
      ctx.fillStyle = this.theme.accent;
      ctx.globalAlpha = 0.24 * weight;
      ctx.beginPath();
      ctx.arc(cx - rad * 0.34, cy - rad * 0.32, Math.max(15, rad * 0.12), 0, Math.PI * 2);
      ctx.fill();
    } else if (id === 'crane') {
      ctx.fillStyle = this.theme.accent;
      ctx.globalAlpha = 0.28 * weight;
      ctx.beginPath();
      ctx.arc(cx + rad * 0.44, cy - rad * 0.24, 12, 0, Math.PI * 2);
      ctx.fill();
    } else if (id === 'bamboo') {
      ctx.strokeStyle = this.theme.accent;
      ctx.globalAlpha = 0.24 * weight;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(cx - rad * 0.28, cy - rad * 0.28, rad * 0.22, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 3. Backlit Swaying Classical Shadow Poetry projected through the 0.4mm Xuan paper screen!
    const verse = engine.activeVerse || '';
    if (verse.length > 0) {
      const chars = Array.from(verse);
      const colBreak = Math.ceil(chars.length / 2);
      ctx.font = `400 19px 'Noto Serif SC', serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < chars.length; i++) {
        const col = i < colBreak ? 0 : 1;
        const row = i < colBreak ? i : i - colBreak;
        const sway = Math.sin(engine.simTime * 1.6 + row * 0.45) * 2.4;
        const gx = right - 54 - col * 34 + shiftX * 0.45 + sway;
        const gy = top + 58 + row * 28 + shiftY * 0.35;
        if (gy > bottom - 44) continue;
        const dLantern = Math.hypot(gx - lanternX, gy - lanternY);
        const lit = Math.max(0.18, 1 - dLantern / (rad * 1.9));
        ctx.fillStyle = `rgba(${r},${g},${b},${(0.46 * weight * lit).toFixed(3)})`;
        ctx.fillText(chars[i], gx, gy);
      }
    }

    ctx.restore();
  }

  _renderCastAndShards(ctx, engine) {
    const [r, g, b] = this.theme.inkRgb;
    const accent = this.theme.accent;
    const stops = this._getPrismStops(engine);
    const c0 = stops[0];
    const c1 = stops[1];
    const prism = this._prismSample;

    const drawGhost = (ghost) => {
      if (!ghost || !ghost.active || ghost.age < 0 || !ghost.cells || ghost.cells.length === 0) return;
      const p = ghost.age / ghost.duration;
      // Clear-First Rhythm: hold razor-sharp legibility for first 48% of lifetime before softly dissolving into wind!
      const alpha = p < 0.12
        ? (p / 0.12) * 0.96
        : p < 0.52
          ? 0.96
          : Math.max(0, (1 - (p - 0.52) / 0.48) * 0.96);
      if (alpha <= 0.01) return;

      ctx.save();
      const wash = ctx.createRadialGradient(ghost.x, ghost.y, 14, ghost.x, ghost.y, 175);
      wash.addColorStop(0, `rgba(${r},${g},${b},${(alpha * 0.08).toFixed(3)})`);
      wash.addColorStop(1, `rgba(${r},${g},${b},0)`);
      ctx.fillStyle = wash;
      ctx.beginPath();
      ctx.arc(ghost.x, ghost.y, 175, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = `500 ${Math.max(5.5, Math.round(16.2 * engine.glyphScale))}px ${CONFIG.FONT_MONO}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const cells = ghost.cells;
      const waveBase = engine.simTime * 4.4;
      const clearPhase = p < 0.46;
      for (let i = 0; i < cells.length; i++) {
        const cell = cells[i];
        const peel = clearPhase ? 0 : Math.max(0, (p - 0.46) / 0.54 - (1 - cell.normX) * 0.38);
        const cellAlpha = alpha * Math.max(0, 1 - peel * 1.32) * (0.56 + cell.density * 0.44);
        if (cellAlpha <= 0.02) continue;
        const dx = peel * 42 + (clearPhase ? 0 : Math.sin(engine.simTime * 3.2 + cell.seedHash) * 2.0);
        const dy = -peel * 16;
        const ch = clearPhase
          ? cell.ch
          : pickFlowingSculptureGlyph(cell.ch, cell.density, cell.isEdge, Math.floor(waveBase - cell.normX * 6), cell.seedHash);

        engine.samplePrismAt(cell.x + dx, cell.y + dy, prism);
        if ((cell.normX > 0.64 && peel > 0.06) || prism.energy > 0.14) {
          ctx.fillStyle = `rgba(${c0[0]},${c0[1]},${c0[2]},${(cellAlpha * 0.72).toFixed(3)})`;
          ctx.fillText(ch, cell.x + dx - 1.6, cell.y + dy);
          ctx.fillStyle = `rgba(${c1[0]},${c1[1]},${c1[2]},${(cellAlpha * 0.68).toFixed(3)})`;
          ctx.fillText(ch, cell.x + dx + 1.6, cell.y + dy);
        }
        ctx.fillStyle = `rgba(${r},${g},${b},${cellAlpha.toFixed(3)})`;
        ctx.fillText(ch, cell.x + dx, cell.y + dy);
      }
      ctx.restore();
    };

    // 1. Monumental hovering flowing ASCII-sculpted Chinese character or multi-char poetic phrase!
    if (engine.castGhosts && engine.castGhosts.length > 0) {
      for (let gi = 0; gi < engine.castGhosts.length; gi++) {
        drawGhost(engine.castGhosts[gi]);
      }
    } else {
      drawGhost(engine.castGhost);
    }

    // 2. Active shattering ASCII character shards riding the live curl-noise wind
    const shards = engine.shards;
    if (!shards) return;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < shards.length; i++) {
      const s = shards[i];
      if (!s.active) continue;
      const life = s.hold > 0 ? 1 : Math.max(0, 1 - s.age / s.maxAge);
      if (life <= 0.02) continue;

      const alpha = life * life * (s.accent ? 0.82 : 0.76);
      if (s.isDot) {
        ctx.fillStyle = s.accent ? accent : `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
        ctx.globalAlpha = s.accent ? alpha : 1;
        ctx.beginPath();
        ctx.arc(s.x, s.y, Math.max(1.4, s.size * 0.16 * life), 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.rotate(s.rot);
        ctx.font = `500 ${Math.max(5.5, Math.round(s.size * engine.glyphScale))}px ${CONFIG.FONT_MONO}`;
        if (s.prismTint > 0.2) {
          ctx.fillStyle = `rgba(${c0[0]},${c0[1]},${c0[2]},${(alpha * 0.72).toFixed(3)})`;
          ctx.fillText(s.glyph, -1.6, 0);
          ctx.fillStyle = `rgba(${c1[0]},${c1[1]},${c1[2]},${(alpha * 0.68).toFixed(3)})`;
          ctx.fillText(s.glyph, 1.6, 0);
        }
        ctx.fillStyle = s.accent ? accent : `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
        ctx.globalAlpha = s.accent ? alpha : 1;
        ctx.fillText(s.glyph, 0, 0);
        ctx.restore();
      }
    }
    ctx.restore();
  }

  _renderFluidTraces(ctx, engine) {
    const [r, g, b] = this.theme.inkRgb;
    const [wr, wg, wb] = this.theme.wetInkRgb;
    const accent = this.theme.accent;

    const brush = engine.brushNodes;
    if (brush && brush.length > 0) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let i = 0; i < brush.length; i++) {
        const bn = brush[i];
        if (!bn.active) continue;
        const life = Math.max(0, 1 - bn.age / bn.maxAge);
        if (life <= 0.02) continue;
        const alpha = life * life * (0.76 - bn.dry * 0.25);
        ctx.strokeStyle = `rgba(${wr},${wg},${wb},${alpha.toFixed(3)})`;
        ctx.lineWidth = bn.width * (0.45 + 0.55 * life);
        ctx.beginPath();
        ctx.moveTo(bn.px, bn.py);
        ctx.lineTo(bn.x, bn.y);
        ctx.stroke();

        if (bn.dry > 0.25) {
          ctx.strokeStyle = `rgba(${r},${g},${b},${(alpha * 0.45).toFixed(3)})`;
          ctx.lineWidth = 0.85;
          ctx.beginPath();
          ctx.moveTo(bn.px + 2.4, bn.py - 2.2);
          ctx.lineTo(bn.x + 2.4, bn.y - 2.2);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    const cr = engine.chargeRing;
    if (cr && cr.active && cr.charge > 0.04) {
      ctx.save();
      const rad = 11 + cr.charge * 26;
      ctx.strokeStyle = accent;
      ctx.globalAlpha = 0.25 + cr.charge * 0.45;
      ctx.lineWidth = 1.2 + cr.charge * 1.4;
      ctx.beginPath();
      ctx.arc(cr.x, cr.y, rad, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = `rgba(${r},${g},${b},${(0.06 + cr.charge * 0.12).toFixed(3)})`;
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(cr.x, cr.y, rad * 0.62, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Render interactive ripples as delicate calligraphic ASCII ink-wind arcs (zero mechanical wireframe circles!)
    const rippleGlyphs = ['·', '◦', '⌒', '~', '·', '˙'];
    for (let i = 0; i < engine.ripples.length; i++) {
      const rp = engine.ripples[i];
      if (!rp.active || rp.life <= 0.03 || rp.radius < 10) continue;
      const alpha = rp.life * rp.life * 0.36;
      const dotCount = Math.min(28, Math.max(10, Math.floor(rp.radius * 0.14)));
      ctx.save();
      ctx.font = `400 ${Math.max(8, Math.round(11 * engine.glyphScale))}px ${CONFIG.FONT_MONO}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = rp.accent ? accent : `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
      ctx.globalAlpha = rp.accent ? Math.min(0.42, alpha * 1.15) : 1;
      for (let k = 0; k < dotCount; k++) {
        const ang = (k / dotCount) * Math.PI * 2 + rp.radius * 0.012;
        const gx = rp.x + Math.cos(ang) * rp.radius;
        const gy = rp.y + Math.sin(ang) * rp.radius;
        ctx.fillText(rippleGlyphs[k % rippleGlyphs.length], gx, gy);
      }
      ctx.restore();
    }

    for (let i = 0; i < engine.vortices.length; i++) {
      const vt = engine.vortices[i];
      if (!vt.active) continue;
      const env = Math.sin(Math.min(1, vt.age / vt.duration) * Math.PI);
      if (env < 0.04) continue;
      const baseAngle = engine.simTime * 2.9 * vt.spin;
      ctx.save();
      for (let arm = 0; arm < 3; arm++) {
        const a0 = baseAngle + arm * ((Math.PI * 2) / 3);
        ctx.strokeStyle = arm === 0 ? accent : `rgba(${r},${g},${b},${(env * 0.28).toFixed(3)})`;
        ctx.globalAlpha = arm === 0 ? env * 0.34 : 1;
        ctx.lineWidth = arm === 0 ? 1.15 : 0.85;
        ctx.beginPath();
        ctx.arc(vt.x, vt.y, 26 + arm * 18, a0, a0 + 2.1);
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 0; i < engine.wake.length; i++) {
      const wk = engine.wake[i];
      if (wk.life <= 0.04) continue;
      const len = Math.min(44, Math.hypot(wk.vx, wk.vy) * 16);
      if (len < 3) continue;
      const angle = Math.atan2(wk.vy, wk.vx);
      const dx = Math.cos(angle) * len;
      const dy = Math.sin(angle) * len;
      ctx.strokeStyle = `rgba(${r},${g},${b},${(wk.life * 0.24).toFixed(3)})`;
      ctx.lineWidth = 1.0 * wk.life + 0.4;
      ctx.beginPath();
      ctx.moveTo(wk.x - dx, wk.y - dy);
      ctx.lineTo(wk.x, wk.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  _renderBacklightTexture(ctx, engine) {
    const alpha = this.backlightAlpha;
    const [r, g, b] = this.theme.inkRgb;
    const cols = engine.cols;
    const rows = engine.rows;
    const cellW = engine.cellW;
    const cellH = engine.cellH;
    const lx = this.lightX;
    const ly = this.lightY;
    const spotRadius = Math.max(this.width, this.height) * 0.42;

    ctx.font = `400 ${engine.getMainFontSize()}px ${CONFIG.FONT_MONO}`;
    ctx.fillStyle = `rgba(${r},${g},${b},${(0.068 * alpha).toFixed(4)})`;
    const laidPattern = ['─', '┄', '─'];
    for (let row = 0; row < rows; row += 2) {
      const py = row * cellH;
      const dy = py - ly;
      if (Math.abs(dy) > spotRadius) continue;
      for (let col = 0; col < cols; col += 2) {
        const px = col * cellW;
        const dist = Math.hypot(px - lx, dy);
        if (dist > spotRadius) continue;
        ctx.fillText(laidPattern[(col >> 1) % 3], px, py);
      }
    }

    const wmX = this.width * 0.64;
    const wmY = this.height * 0.48;
    const wmDist = Math.hypot(wmX - lx, wmY - ly);
    const wmProx = Math.max(0.28, 1 - wmDist / (spotRadius * 1.35));
    const wmAlpha = 0.17 * alpha * wmProx;
    if (wmAlpha > 0.008) {
      ctx.fillStyle = `rgba(${r},${g},${b},${wmAlpha.toFixed(4)})`;
      const startX = wmX - (WATERMARK_LINES[0].length * cellW) * 0.5;
      const startY = wmY - (WATERMARK_LINES.length * cellH) * 0.5;
      for (let li = 0; li < WATERMARK_LINES.length; li++) {
        ctx.fillText(WATERMARK_LINES[li], startX, startY + li * cellH);
      }
    }
  }

  // PLANE 4: Sparse Foreground Shan-Shui Reeds/Rocks + Close-Up 3D Foreground ASCII Glyphs
  _renderForeground(engine, camera) {
    const ctx = this.fgCtx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, this.width, this.height);

    // 0. Layer 3 — Sparse Foreground Framing Reeds & Rocks (strictly bottom edges, 1.62x parallax)
    this._renderShanShuiNear(ctx, engine, camera);

    // 1. Near-camera 3D foreground ASCII glyphs (depth < 660) sweeping boldly across the lens!
    if (camera) {
      this._render3DWindParticles(ctx, engine, camera, true);
    }

    // Keep foreground sky pure (no stray floating Chinese dust letters over the painting)
  }
}

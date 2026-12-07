// Zero-Reflow Cached Scroll Geometry for .reef Soft Rounded-Rect SDF & .venturi-gutter Channel Acceleration
// Supports both horizontal handscroll (scrollX) and vertical scroll (scrollY) seamlessly

import { CONFIG } from './config.js';

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export class ObstacleField {
  constructor() {
    this.reefs = [];
    this.gutters = [];
    this.imprintZone = null;
    this.viewportW = typeof window !== 'undefined' ? window.innerWidth : 1440;
    this.viewportH = typeof window !== 'undefined' ? window.innerHeight : 900;
    this._currentScrollX = 0;
    this._resizeTimer = null;
    this._ro = null;
  }

  // Accepts plain boxes directly for deterministic unit testing
  setManualGeometry({ reefs = [], gutters = [], imprintZone = null, viewportH = 900, viewportW = 1440 }) {
    this.reefs = reefs;
    this.gutters = gutters;
    this.imprintZone = imprintZone;
    this.viewportH = viewportH;
    this.viewportW = viewportW;
  }

  observe(getCamera = () => ({ x: 0, y: 0 })) {
    if (typeof document === 'undefined') return;
    this._getCamera = getCamera;
    const cam = this._readCamera();
    this.measure(cam.x, cam.y);

    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => this._scheduleMeasure());
      this._ro.observe(document.body);
      document.querySelectorAll('.reef, .venturi-gutter, [data-imprint-zone]').forEach((el) => {
        this._ro.observe(el);
      });
    }

    this._onResize = () => this._scheduleMeasure();
    window.addEventListener('resize', this._onResize, { passive: true });
  }

  _readCamera() {
    if (!this._getCamera) return { x: 0, y: 0 };
    const val = this._getCamera();
    if (typeof val === 'number') return { x: val, y: 0 };
    return { x: (val && val.x) || 0, y: (val && val.y) || 0 };
  }

  destroy() {
    if (this._ro) {
      this._ro.disconnect();
      this._ro = null;
    }
    if (this._onResize && typeof window !== 'undefined') {
      window.removeEventListener('resize', this._onResize);
    }
    if (this._resizeTimer) {
      clearTimeout(this._resizeTimer);
      this._resizeTimer = null;
    }
  }

  _scheduleMeasure() {
    if (this._resizeTimer) clearTimeout(this._resizeTimer);
    this._resizeTimer = setTimeout(() => {
      this._resizeTimer = null;
      const cam = this._readCamera();
      this.measure(cam.x, cam.y);
    }, 120);
  }

  // Called ONLY on init / fonts.ready / ResizeObserver / stone drag — never inside RAF
  measure(scrollX = 0, scrollY = null) {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    const sy = scrollY === null ? (window.scrollY || 0) : scrollY;
    this.viewportW = window.innerWidth;
    this.viewportH = window.innerHeight;
    this._currentScrollX = scrollX;

    const nextReefs = [];
    const reefEls = document.querySelectorAll('.reef');
    for (let i = 0; i < reefEls.length; i++) {
      const rect = reefEls[i].getBoundingClientRect();
      if (rect.width < 4 || rect.height < 4) continue;
      const left = rect.left + scrollX;
      const top = rect.top + sy;
      const right = left + rect.width;
      const bottom = top + rect.height;
      nextReefs.push({
        left,
        top,
        right,
        bottom,
        cx: left + rect.width * 0.5,
        cy: top + rect.height * 0.5,
        halfW: rect.width * 0.5,
        halfH: rect.height * 0.5,
      });
    }
    this.reefs = nextReefs;

    const nextGutters = [];
    const gutterEls = document.querySelectorAll('.venturi-gutter');
    for (let i = 0; i < gutterEls.length; i++) {
      const rect = gutterEls[i].getBoundingClientRect();
      if (rect.width < 12 || rect.height < 120) continue;
      const left = rect.left + scrollX;
      const top = rect.top + sy;
      const right = left + rect.width;
      const bottom = top + rect.height;
      nextGutters.push({
        left,
        top,
        right,
        bottom,
        cx: left + rect.width * 0.5,
        cy: top + rect.height * 0.5,
        halfW: rect.width * 0.5,
        halfH: rect.height * 0.5,
        width: rect.width,
        height: rect.height,
      });
    }
    this.gutters = nextGutters;

    const imprintEl = document.querySelector('[data-imprint-zone]');
    if (imprintEl) {
      const rect = imprintEl.getBoundingClientRect();
      this.imprintZone = {
        left: rect.left + scrollX,
        top: rect.top + sy,
        right: rect.left + scrollX + rect.width,
        bottom: rect.top + sy + rect.height,
        width: rect.width,
        height: rect.height,
      };
    } else {
      this.imprintZone = null;
    }
  }

  // Zero-allocation evaluation of .reef rounded-rect SDF, deflection, mask, and rain top-edge hit
  evalReefField(px, py, scrollY, outResult, scrollX = 0) {
    let minMask = 1.0;
    let pushX = 0.0;
    let pushY = 0.0;
    let topEdgeHit = 0.0;

    const pad = CONFIG.REEF_PAD;
    const r = CONFIG.REEF_RADIUS;
    const infl = CONFIG.REEF_INFLUENCE;
    const viewTop = -120;
    const viewBottom = this.viewportH + 120;
    const viewLeft = -160;
    const viewRight = this.viewportW + 160;
    const reefs = this.reefs;

    for (let i = 0; i < reefs.length; i++) {
      const box = reefs[i];
      const left = box.left - scrollX;
      const right = box.right - scrollX;
      if (right < viewLeft || left > viewRight) continue;

      const top = box.top - scrollY;
      const bottom = box.bottom - scrollY;
      if (bottom < viewTop || top > viewBottom) continue;

      const cx = box.cx - scrollX;
      const cy = box.cy - scrollY;
      const hw = Math.max(4, box.halfW + pad - r);
      const hh = Math.max(4, box.halfH + pad - r);

      const dx = px - cx;
      const dy = py - cy;
      const qx = Math.abs(dx) - hw;
      const qy = Math.abs(dy) - hh;

      const outX = qx > 0 ? qx : 0;
      const outY = qy > 0 ? qy : 0;
      const outLen = Math.hypot(outX, outY);
      const inDist = Math.min(Math.max(qx, qy), 0);
      const dist = outLen + inDist - r;

      if (px >= left - 6 && px <= right + 6) {
        const aboveTop = top - py;
        if (aboveTop >= -2 && aboveTop <= 12) {
          const hit = 1 - Math.abs(aboveTop - 4) / 8;
          if (hit > topEdgeHit) topEdgeHit = Math.max(0, hit);
        }
      }

      if (dist < infl) {
        const mask = smoothstep(4, 32, dist);
        if (mask < minMask) minMask = mask;

        let nx = 0;
        let ny = 0;
        if (outLen > 0.0001) {
          nx = (dx >= 0 ? outX : -outX) / outLen;
          ny = (dy >= 0 ? outY : -outY) / outLen;
        } else if (qx > qy) {
          nx = dx >= 0 ? 1 : -1;
        } else {
          ny = dy >= 0 ? 1 : -1;
        }

        const weight = 1 - smoothstep(-8, infl, dist);
        const tx = -ny;
        const ty = nx;
        const tangSign = dx >= 0 ? 1 : -1;

        pushX += (nx * 0.72 + tx * 0.58 * tangSign) * weight;
        pushY += (ny * 0.72 + ty * 0.58 * tangSign) * weight;
      }
    }

    outResult.mask = minMask;
    outResult.pushX = pushX;
    outResult.pushY = pushY;
    outResult.topEdgeHit = topEdgeHit;
    return outResult;
  }

  // Zero-allocation evaluation of .venturi-gutter entrance funnel, channel acceleration & exit vortices
  evalVenturiGutter(px, py, scrollY, outBoost, scrollX = 0) {
    outBoost.vxMult = 1.0;
    outBoost.vyMult = 1.0;
    outBoost.addVx = 0.0;
    outBoost.addVy = 0.0;
    outBoost.densityLift = 0.0;
    outBoost.inChannel = 0.0;

    const entryPad = CONFIG.VENTURI_ENTRY_PAD;
    const exitPad = CONFIG.VENTURI_EXIT_PAD;
    const viewTop = -120;
    const viewBottom = this.viewportH + 120;
    const viewLeft = -180;
    const viewRight = this.viewportW + 180;
    const gutters = this.gutters;

    for (let i = 0; i < gutters.length; i++) {
      const g = gutters[i];
      const cx = g.cx - scrollX;
      if (cx + g.halfW + 140 < viewLeft || cx - g.halfW - 140 > viewRight) continue;

      const top = g.top - scrollY;
      const bottom = g.bottom - scrollY;
      if (bottom + exitPad < viewTop || top - entryPad > viewBottom) continue;

      const dx = px - cx;
      const absDx = Math.abs(dx);
      const halfW = g.halfW;
      // Narrower canyon = stronger Venturi compression boost!
      const squeezeGain = Math.max(0.85, Math.min(1.85, 110 / Math.max(46, g.width)));

      // 1. Inside the narrow vertical Venturi channel
      if (py >= top && py <= bottom && absDx <= halfW + 18) {
        const horizProfile = 1 - smoothstep(halfW * 0.35, halfW + 16, absDx);
        const vertProfile = smoothstep(top - 6, top + 28, py) * (1 - smoothstep(bottom - 28, bottom + 6, py));
        const strength = horizProfile * (0.35 + 0.65 * vertProfile);

        outBoost.vxMult = 1 - strength * (1 - CONFIG.VENTURI_VX_DAMP);
        outBoost.vyMult = 1 + strength * (CONFIG.VENTURI_MAX_VY_GAIN * squeezeGain - 1);
        outBoost.addVx += -dx * 0.016 * strength;
        outBoost.addVy += 1.45 * squeezeGain * strength;
        outBoost.densityLift += 0.36 * squeezeGain * strength;
        outBoost.inChannel = Math.max(outBoost.inChannel, strength);
      }

      // 2. Entrance Funnel
      if (py >= top - entryPad && py < top && absDx <= halfW + 78) {
        const vProg = 1 - (top - py) / entryPad;
        const hProfile = 1 - smoothstep(halfW * 0.5, halfW + 76, absDx);
        const funnel = vProg * hProfile;
        outBoost.addVx += -Math.sign(dx) * Math.min(1.0, absDx / 42) * 0.72 * funnel;
        outBoost.addVy += 0.62 * funnel;
        outBoost.densityLift += 0.1 * funnel;
      }

      // 3. Exit Counter-Rotating Vortices
      if (py > bottom && py <= bottom + exitPad && absDx <= halfW + 115) {
        const dy = py - bottom;
        const vFade = 1 - smoothstep(10, exitPad, dy);
        const coreOffset = halfW + 34;
        const coreY = bottom + 30;

        for (let side = -1; side <= 1; side += 2) {
          const vdx = px - (cx + side * coreOffset);
          const vdy = py - coreY;
          const distSq = vdx * vdx + vdy * vdy;
          const sigmaSq = 2400;
          const falloff = Math.exp(-distSq / sigmaSq) * vFade;
          if (falloff > 0.01) {
            const spin = -side;
            const rLen = Math.sqrt(distSq + 16);
            outBoost.addVx += (-vdy / rLen) * spin * 1.25 * squeezeGain * falloff;
            outBoost.addVy += (vdx / rLen) * spin * 1.25 * squeezeGain * falloff;
            outBoost.densityLift += 0.16 * falloff;
          }
        }
      }
    }

    return outBoost;
  }

  // Returns normalized (u, v) in [0, 1] inside Act III .imprint-stage or false if outside
  getImprintUV(px, py, scrollY, outUV, scrollX = 0) {
    const z = this.imprintZone;
    if (!z || z.width < 20 || z.height < 20) return false;
    const left = z.left - scrollX;
    const right = z.right - scrollX;
    const top = z.top - scrollY;
    const bottom = z.bottom - scrollY;
    if (px < left || px > right || py < top || py > bottom) return false;

    outUV[0] = (px - left) / z.width;
    outUV[1] = (py - top) / z.height;
    return true;
  }
}

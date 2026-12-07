// Wet / Dry Dual-State Xuan Paper Ink Physics:
// Semi-Lagrangian Blow-Ink Advection, Anisotropic Fiber Diffusion, Capillary Coffee-Ring Drying & Dry-State Lock

import { CONFIG } from './config.js';

export class InkPhysics {
  constructor(cols = 0, rows = 0) {
    this.cols = 0;
    this.rows = 0;
    this.wet = new Float32Array(0);
    this.wetNext = new Float32Array(0);
    this.wetAge = new Float32Array(0);
    this.wetAgeNext = new Float32Array(0);
    this.dry = new Float32Array(0);
    this.dryEdge = new Float32Array(0);
    this.activity = 0;

    if (cols > 0 && rows > 0) {
      this.resize(cols, rows);
    }
  }

  resize(cols, rows) {
    if (cols === this.cols && rows === this.rows) return;
    const n = cols * rows;
    this.cols = cols;
    this.rows = rows;
    this.wet = new Float32Array(n);
    this.wetNext = new Float32Array(n);
    this.wetAge = new Float32Array(n);
    this.wetAgeNext = new Float32Array(n);
    this.dry = new Float32Array(n);
    this.dryEdge = new Float32Array(n);
    this.activity = 0;
  }

  // Deposit circular aspect-corrected wet ink puddle
  dropInk(col, row, radiusCells = 1.8, strength = 1.0, cellAspect = 0.45) {
    const cols = this.cols;
    const rows = this.rows;
    if (cols === 0 || rows === 0) return;

    const rX = Math.max(1.0, radiusCells / Math.max(0.25, cellAspect));
    const rY = Math.max(0.8, radiusCells);
    const minC = Math.max(0, Math.floor(col - rX - 1));
    const maxC = Math.min(cols - 1, Math.ceil(col + rX + 1));
    const minR = Math.max(0, Math.floor(row - rY - 1));
    const maxR = Math.min(rows - 1, Math.ceil(row + rY + 1));

    for (let r = minR; r <= maxR; r++) {
      const ny = (r - row) / rY;
      const rowOff = r * cols;
      for (let c = minC; c <= maxC; c++) {
        const nx = (c - col) / rX;
        const d2 = nx * nx + ny * ny;
        if (d2 >= 1.0) continue;

        const falloff = (1 - d2) * (1 - d2);
        const idx = rowOff + c;
        const added = falloff * strength;
        this.wet[idx] = Math.min(1.5, this.wet[idx] + added);
        // Fresh ink resets local drying age gently
        this.wetAge[idx] = this.wetAge[idx] * (1 - Math.min(0.85, falloff * 0.9));
      }
    }
  }

  // Fully wipe wet and dry ink layers with zero allocations
  reset() {
    this.wet.fill(0);
    this.wetNext.fill(0);
    this.wetAge.fill(0);
    this.wetAgeNext.fill(0);
    this.dry.fill(0);
    this.dryEdge.fill(0);
    this.activity = 0;
  }

  // Sweep away ink gently (used by semantic 'void' trigger)
  clearInk(cxCol = -1, cyRow = -1, radiusCells = 999, cellAspect = 0.45) {
    const cols = this.cols;
    const rows = this.rows;
    if (cols === 0 || rows === 0) return;

    const fullClear = cxCol < 0 || radiusCells > 200;
    for (let r = 0; r < rows; r++) {
      const rowOff = r * cols;
      for (let c = 0; c < cols; c++) {
        const idx = rowOff + c;
        if (fullClear) {
          this.wet[idx] *= 0.72;
          this.dry[idx] *= 0.88;
          this.dryEdge[idx] *= 0.86;
        } else {
          const dx = (c - cxCol) * cellAspect;
          const dy = r - cyRow;
          const d = Math.hypot(dx, dy);
          if (d < radiusCells) {
            const w = 1 - d / radiusCells;
            this.wet[idx] *= 1 - 0.35 * w;
            this.dry[idx] *= 1 - 0.16 * w;
            this.dryEdge[idx] *= 1 - 0.18 * w;
          }
        }
      }
    }
  }

  step(dt, vxBuf, vyBuf, userVxBuf, userVyBuf, cellAspect = 0.45) {
    const cols = this.cols;
    const rows = this.rows;
    if (cols === 0 || rows === 0 || dt <= 0) return;

    const wet = this.wet;
    const wetNext = this.wetNext;
    const wetAge = this.wetAge;
    const wetAgeNext = this.wetAgeNext;
    const dry = this.dry;
    const dryEdge = this.dryEdge;

    const dryDecay = Math.exp(-dt / CONFIG.DRY_FADE_SEC);
    const invAspect = 1 / Math.max(0.25, cellAspect);
    const maxC = cols - 1;
    const maxR = rows - 1;

    let activeSum = 0;

    // Pass 1: Semi-Lagrangian Advection + Anisotropic Bamboo-Laid Fiber Diffusion
    for (let r = 0; r < rows; r++) {
      const rowOff = r * cols;
      const rUp = r > 0 ? r - 1 : 0;
      const rDn = r < maxR ? r + 1 : maxR;

      for (let c = 0; c < cols; c++) {
        const idx = rowOff + c;
        const u = vxBuf[idx] + userVxBuf[idx] * 2.2;
        const v = vyBuf[idx] + userVyBuf[idx] * 2.2;

        // Backtrace along combined velocity field (grid-step scaled)
        const srcC = c - u * dt * 2.8 * invAspect;
        const srcR = r - v * dt * 2.8;

        const c0 = srcC < 0 ? 0 : srcC > maxC ? maxC : Math.floor(srcC);
        const r0 = srcR < 0 ? 0 : srcR > maxR ? maxR : Math.floor(srcR);
        const c1 = c0 < maxC ? c0 + 1 : maxC;
        const r1 = r0 < maxR ? r0 + 1 : maxR;

        const fc = Math.max(0, Math.min(1, srcC - c0));
        const fr = Math.max(0, Math.min(1, srcR - r0));

        const i00 = r0 * cols + c0;
        const i10 = r0 * cols + c1;
        const i01 = r1 * cols + c0;
        const i11 = r1 * cols + c1;

        const wTop = wet[i00] * (1 - fc) + wet[i10] * fc;
        const wBot = wet[i01] * (1 - fc) + wet[i11] * fc;
        let advWet = wTop * (1 - fr) + wBot * fr;

        const aTop = wetAge[i00] * (1 - fc) + wetAge[i10] * fc;
        const aBot = wetAge[i01] * (1 - fc) + wetAge[i11] * fc;
        let advAge = aTop * (1 - fr) + aBot * fr;

        // Anisotropic horizontal capillary diffusion (1.12x wider along horizontal laid paper fibers)
        const cL = c > 0 ? c - 1 : 0;
        const cR = c < maxC ? c + 1 : maxC;
        const lapH = (wet[rowOff + cL] + wet[rowOff + cR] - 2 * wet[idx]) * 1.12;
        const lapV = wet[rUp * cols + c] + wet[rDn * cols + c] - 2 * wet[idx];
        const diffRate = Math.min(0.095, dt * 0.62);

        advWet += (lapH + lapV) * diffRate;
        if (advWet < 0.002) {
          wetNext[idx] = 0;
          wetAgeNext[idx] = 0;
        } else {
          wetNext[idx] = Math.min(1.5, advWet);
          wetAgeNext[idx] = advAge + dt;
        }
      }
    }

    // Pass 2: Capillary Drying into Permanent Dry Layer + Coffee-Ring Edge Halo
    for (let r = 0; r < rows; r++) {
      const rowOff = r * cols;
      const rUp = r > 0 ? r - 1 : 0;
      const rDn = r < maxR ? r + 1 : maxR;

      for (let c = 0; c < cols; c++) {
        const idx = rowOff + c;
        let w = wetNext[idx];
        let age = wetAgeNext[idx];

        // Dry ink is completely locked against wind and only gently weathers over ~58s
        let d = dry[idx] * dryDecay;
        let de = dryEdge[idx] * dryDecay;

        if (w > 0.004) {
          // Gentle absorption 0..1.6s, accelerated drying 1.6..3.2s, full lock at 3.2s
          let dryRate = 0.08 * dt;
          if (age >= CONFIG.WET_TO_DRY_SEC) {
            dryRate = 1.0;
          } else if (age > CONFIG.WET_ACCEL_SEC) {
            const p = (age - CONFIG.WET_ACCEL_SEC) / (CONFIG.WET_TO_DRY_SEC - CONFIG.WET_ACCEL_SEC);
            dryRate = Math.min(1.0, (0.38 + 2.4 * p * p) * dt);
          }

          const absorbed = w * dryRate;
          w -= absorbed;

          // First-order spatial gradient peaks sharply at the wet puddle perimeter -> coffee-ring halo
          const cL = c > 0 ? c - 1 : 0;
          const cR = c < maxC ? c + 1 : maxC;
          const gx = (wetNext[rowOff + cR] - wetNext[rowOff + cL]) * 0.5;
          const gy = (wetNext[rDn * cols + c] - wetNext[rUp * cols + c]) * 0.5;
          const grad = Math.hypot(gx, gy);

          d = Math.min(1.0, d + absorbed * 0.78);
          de = Math.min(1.0, de + absorbed * (0.35 + grad * 2.8) * Math.min(1.0, grad * 4.2));

          if (w < 0.004) {
            w = 0;
            age = 0;
          }
        }

        wet[idx] = w;
        wetAge[idx] = age;
        dry[idx] = d < 0.002 ? 0 : d;
        dryEdge[idx] = de < 0.002 ? 0 : de;

        activeSum += w + d + de * 0.5;
      }
    }

    this.activity = Math.min(1, activeSum / Math.max(1, cols * rows * 0.04));
  }

  getActivity() {
    return this.activity;
  }
}

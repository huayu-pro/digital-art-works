// Pure-Math 2D Semi-Lagrangian "Ink-Drop-in-Water" Iridescent Fluid Diffusion Engine
// Zero DOM dependencies — produces organic Suminagashi / watercolor capillary tendrils,
// marbled swirling filaments, and spectral mineral iridescence (zero geometric ovals!).

import { SimplexNoise } from './noise.js';

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export class PrismFluidField {
  constructor(cols = 180, rows = 112, seed = 20260499) {
    this.cols = cols;
    this.rows = rows;
    this.count = cols * rows;
    this.noise = new SimplexNoise(seed);

    // Fluid state buffers (pre-allocated TypedArrays, zero GC)
    this.dye = new Float32Array(this.count);
    this.dyeNext = new Float32Array(this.count);
    this.phase = new Float32Array(this.count);
    this.phaseNext = new Float32Array(this.count);
    this.u = new Float32Array(this.count);
    this.v = new Float32Array(this.count);
    this.uNext = new Float32Array(this.count);
    this.vNext = new Float32Array(this.count);
    this.curl = new Float32Array(this.count);

    this.time = 0;
    this.totalEnergy = 0;
  }

  clear() {
    this.dye.fill(0);
    this.dyeNext.fill(0);
    this.phase.fill(0);
    this.phaseNext.fill(0);
    this.u.fill(0);
    this.v.fill(0);
    this.uNext.fill(0);
    this.vNext.fill(0);
    this.totalEnergy = 0;
  }

  // Drop an organic ink-in-water pigment bloom (multi-lobed capillary silhouette, NEVER a plain circle/oval!)
  dropInk(nx, ny, radiusNorm = 0.045, amount = 0.95, phaseVal = 0, dvx = 0, dvy = 0) {
    const cx = nx * (this.cols - 1);
    const cy = ny * (this.rows - 1);
    const rx = Math.max(2.5, radiusNorm * this.cols);
    const ry = Math.max(2.2, radiusNorm * this.rows * (this.cols / this.rows) * 0.62);
    const rMax = Math.max(rx, ry) * 1.48;

    const minC = Math.max(1, Math.floor(cx - rMax));
    const maxC = Math.min(this.cols - 2, Math.ceil(cx + rMax));
    const minR = Math.max(1, Math.floor(cy - rMax));
    const maxR = Math.min(this.rows - 2, Math.ceil(cy + rMax));

    const tSeed = this.time * 0.85 + phaseVal * 1.3;

    for (let r = minR; r <= maxR; r++) {
      const rowOff = r * this.cols;
      const dy = (r - cy) / ry;
      for (let c = minC; c <= maxC; c++) {
        const dx = (c - cx) / rx;
        const dist = Math.hypot(dx, dy);
        if (dist > 1.45) continue;

        // Organic harmonic + simplex noise boundary modulation so the drop fingers like real ink in water
        const ang = Math.atan2(dy, dx);
        const lobeNoise =
          0.22 * Math.sin(ang * 3 + tSeed * 1.7) +
          0.14 * Math.cos(ang * 5 - tSeed * 1.1) +
          0.24 * this.noise.noise2D(c * 0.14 + tSeed * 0.4, r * 0.14 - tSeed * 0.3);
        const effDist = dist / Math.max(0.45, 1.0 + lobeNoise);
        if (effDist >= 1.0) continue;

        // Soft watercolor center + delicate capillary ring concentration near 0.65..0.85
        const baseFalloff = Math.pow(1.0 - effDist * effDist, 1.35);
        const ringBoost = 1.0 + 0.32 * Math.exp(-Math.pow((effDist - 0.72) / 0.18, 2));
        const add = amount * baseFalloff * ringBoost;

        const idx = rowOff + c;
        const prev = this.dye[idx];
        const next = Math.min(1.55, prev + add);
        this.dye[idx] = next;

        // Weighted phase blend with organic angular chromatic swirl
        const localPhase = phaseVal + effDist * 1.45 + lobeNoise * 1.8;
        if (next > 0.001) {
          this.phase[idx] = (this.phase[idx] * prev + localPhase * add) / (prev + add + 1e-4);
        }

        // Radial capillary water-push + subtle tangential swirl + pointer momentum
        const invD = 1.0 / (dist + 0.25);
        const pushOut = 5.5 * baseFalloff * (1.0 + lobeNoise * 0.7);
        const swirl = 3.2 * baseFalloff;
        this.u[idx] = clamp(
          this.u[idx] + (dx * invD * pushOut - dy * invD * swirl + dvx * 0.18 * baseFalloff),
          -28,
          28
        );
        this.v[idx] = clamp(
          this.v[idx] + (dy * invD * pushOut + dx * invD * swirl + dvy * 0.18 * baseFalloff),
          -28,
          28
        );
      }
    }
  }

  // Continuous fluid ink-in-water stroke along pointer movement (creates feathery marbled ribbons & cross-tendrils)
  dragStroke(nx0, ny0, nx1, ny1, radiusNorm = 0.032, amount = 0.65, phaseVal = 0) {
    const dx = nx1 - nx0;
    const dy = ny1 - ny0;
    const dist = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.min(10, Math.ceil(dist / 0.012)));
    const dvx = dx * 260;
    const dvy = dy * 260;

    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const sx = nx0 + dx * t;
      const sy = ny0 + dy * t;
      const rVar = radiusNorm * (0.85 + 0.35 * Math.sin(this.time * 4.5 + s * 1.1));
      this.dropInk(sx, sy, rVar, amount / Math.sqrt(steps), phaseVal + t * 0.75, dvx, dvy);
    }
  }

  // Pure fluid stirring (like pulling a fine needle through Suminagashi water!)
  swirlAt(nx, ny, dvx, dvy, radiusNorm = 0.085) {
    const cx = nx * (this.cols - 1);
    const cy = ny * (this.rows - 1);
    const rad = Math.max(4, radiusNorm * this.cols);
    const minC = Math.max(1, Math.floor(cx - rad));
    const maxC = Math.min(this.cols - 2, Math.ceil(cx + rad));
    const minR = Math.max(1, Math.floor(cy - rad));
    const maxR = Math.min(this.rows - 2, Math.ceil(cy + rad));

    for (let r = minR; r <= maxR; r++) {
      const rowOff = r * this.cols;
      const dy = r - cy;
      for (let c = minC; c <= maxC; c++) {
        const dx = c - cx;
        const d = Math.hypot(dx, dy);
        if (d >= rad) continue;
        const w = Math.pow(1 - d / rad, 1.4);
        const idx = rowOff + c;
        // Pull water along cursor + gentle lateral vortex curl
        this.u[idx] = clamp(this.u[idx] + (dvx * 0.24 - dy * 0.14) * w, -28, 28);
        this.v[idx] = clamp(this.v[idx] + (dvy * 0.24 + dx * 0.14) * w, -28, 28);
        if (this.dye[idx] > 0.02) {
          this.phase[idx] += 0.09 * w;
        }
      }
    }
  }

  // Step semi-Lagrangian fluid advection + curl marbling + capillary diffusion
  step(dt, windBiasX = 0.32, windBiasY = -0.1, curlGain = 1.0) {
    const safeDt = Math.min(0.05, Math.max(0.004, dt));
    this.time += safeDt;

    const cols = this.cols;
    const rows = this.rows;
    const u = this.u;
    const v = this.v;
    const uNext = this.uNext;
    const vNext = this.vNext;
    const dye = this.dye;
    const dyeNext = this.dyeNext;
    const phase = this.phase;
    const phaseNext = this.phaseNext;
    const curlBuf = this.curl;
    const t = this.time;

    // 1. Compute curl (vorticity) & inject subtle curl-noise fluid marbling + capillary fingering
    const velDamp = Math.exp(-safeDt * 1.45);
    for (let r = 1; r < rows - 1; r++) {
      const rowOff = r * cols;
      for (let c = 1; c < cols - 1; c++) {
        const idx = rowOff + c;
        const d = dye[idx];

        // Vorticity = dv/dx - du/dy
        curlBuf[idx] = (v[idx + 1] - v[idx - 1]) * 0.5 - (u[idx + cols] - u[idx - cols]) * 0.5;

        // Multi-scale curl-noise marbling force where ink exists (organic water currents!)
        const nScale = 0.068;
        const eps = 0.04;
        const nx = c * nScale + t * 0.16;
        const ny = r * nScale - t * 0.11;
        const nTop = this.noise.noise2D(nx, ny - eps);
        const nBot = this.noise.noise2D(nx, ny + eps);
        const nLeft = this.noise.noise2D(nx - eps, ny);
        const nRight = this.noise.noise2D(nx + eps, ny);
        const curlFx = ((nBot - nTop) / (2 * eps)) * 1.75 * curlGain;
        const curlFy = (-(nRight - nLeft) / (2 * eps)) * 1.75 * curlGain;

        // Capillary outward fingering: pushes dense ink gently outward along noisy paper fibers
        let capFx = 0;
        let capFy = 0;
        if (d > 0.015) {
          const gradX = (dye[idx + 1] - dye[idx - 1]) * 0.5;
          const gradY = (dye[idx + cols] - dye[idx - cols]) * 0.5;
          const fiber = 0.65 + 0.55 * this.noise.noise2D(c * 0.22, r * 0.22);
          capFx = -gradX * 4.2 * fiber;
          capFy = -gradY * 4.2 * fiber;
        }

        uNext[idx] = clamp((u[idx] + (windBiasX * 2.2 + curlFx + capFx) * safeDt) * velDamp, -26, 26);
        vNext[idx] = clamp((v[idx] + (windBiasY * 2.2 + curlFy + capFy) * safeDt) * velDamp, -26, 26);
      }
    }

    // 2. Vorticity confinement (keeps feathery marbled tendrils sharp instead of blurring into circles!)
    for (let r = 2; r < rows - 2; r++) {
      const rowOff = r * cols;
      for (let c = 2; c < cols - 2; c++) {
        const idx = rowOff + c;
        if (dye[idx] < 0.01) continue;
        const gx = Math.abs(curlBuf[idx + 1]) - Math.abs(curlBuf[idx - 1]);
        const gy = Math.abs(curlBuf[idx + cols]) - Math.abs(curlBuf[idx - cols]);
        const len = Math.hypot(gx, gy) + 1e-4;
        const w = curlBuf[idx];
        uNext[idx] = clamp(uNext[idx] + (gy / len) * w * 1.78 * safeDt, -28, 28);
        vNext[idx] = clamp(vNext[idx] - (gx / len) * w * 1.78 * safeDt, -28, 28);
      }
    }

    // Copy updated velocity
    u.set(uNext);
    v.set(vNext);

    // 3. Semi-Lagrangian bilinear advection + organic water diffusion + slow fade
    const fade = Math.exp(-safeDt * 0.165); // graceful ~8–10s bloom & dissolve
    const diffMix = clamp(safeDt * 1.35, 0.01, 0.12);
    let energySum = 0;

    for (let r = 1; r < rows - 1; r++) {
      const rowOff = r * cols;
      for (let c = 1; c < cols - 1; c++) {
        const idx = rowOff + c;
        const srcX = clamp(c - u[idx] * safeDt * 2.8, 0.5, cols - 1.501);
        const srcY = clamp(r - v[idx] * safeDt * 2.8, 0.5, rows - 1.501);

        const x0 = srcX | 0;
        const y0 = srcY | 0;
        const fx = srcX - x0;
        const fy = srcY - y0;
        const i00 = y0 * cols + x0;
        const i10 = i00 + 1;
        const i01 = i00 + cols;
        const i11 = i01 + 1;

        const w00 = (1 - fx) * (1 - fy);
        const w10 = fx * (1 - fy);
        const w01 = (1 - fx) * fy;
        const w11 = fx * fy;

        const advDye = dye[i00] * w00 + dye[i10] * w10 + dye[i01] * w01 + dye[i11] * w11;
        const advPhase = phase[i00] * w00 + phase[i10] * w10 + phase[i01] * w01 + phase[i11] * w11;

        // Light anisotropic Laplacian diffusion (simulates water soaking through Xuan paper fibers)
        const lap = (dye[idx - 1] + dye[idx + 1] + dye[idx - cols] + dye[idx + cols]) * 0.25;
        let nextD = (advDye * (1 - diffMix) + lap * diffMix) * fade;
        if (nextD < 0.0025) nextD = 0;

        dyeNext[idx] = nextD;
        phaseNext[idx] = advPhase + safeDt * 0.42;
        energySum += nextD;
      }
    }

    // Clear 1px border softly
    for (let c = 0; c < cols; c++) {
      dyeNext[c] = 0;
      dyeNext[(rows - 1) * cols + c] = 0;
    }
    for (let r = 0; r < rows; r++) {
      dyeNext[r * cols] = 0;
      dyeNext[r * cols + cols - 1] = 0;
    }

    // Swap double buffers
    this.dye = dyeNext;
    this.dyeNext = dye;
    this.phase = phaseNext;
    this.phaseNext = phase;
    this.totalEnergy = energySum;
  }

  // Fast bilinear sample of iridescent fluid energy & spectral phase at normalized (nx, ny in 0..1)
  sample(nx, ny, out) {
    if (nx <= 0 || nx >= 1 || ny <= 0 || ny >= 1) {
      out.energy = 0;
      out.phase = this.time;
      return out;
    }
    const fxPos = nx * (this.cols - 1);
    const fyPos = ny * (this.rows - 1);
    const x0 = Math.min(this.cols - 2, fxPos | 0);
    const y0 = Math.min(this.rows - 2, fyPos | 0);
    const fx = fxPos - x0;
    const fy = fyPos - y0;
    const i00 = y0 * this.cols + x0;
    const w00 = (1 - fx) * (1 - fy);
    const w10 = fx * (1 - fy);
    const w01 = (1 - fx) * fy;
    const w11 = fx * fy;

    const e =
      this.dye[i00] * w00 +
      this.dye[i00 + 1] * w10 +
      this.dye[i00 + this.cols] * w01 +
      this.dye[i00 + this.cols + 1] * w11;
    const p =
      this.phase[i00] * w00 +
      this.phase[i00 + 1] * w10 +
      this.phase[i00 + this.cols] * w01 +
      this.phase[i00 + this.cols + 1] * w11;

    out.energy = Math.min(1.5, e * 1.75);
    out.phase = p;
    return out;
  }

  // Render the fluid field into an RGBA Uint8ClampedArray with luminous marbled iridescent mineral dispersion
  renderToRGBA(rgba, paletteStops, isDark = false) {
    const cols = this.cols;
    const rows = this.rows;
    const dye = this.dye;
    const phase = this.phase;
    const stopCount = paletteStops.length;

    for (let r = 0; r < rows; r++) {
      const rowOff = r * cols;
      for (let c = 0; c < cols; c++) {
        const idx = rowOff + c;
        const p4 = idx << 2;
        const d = dye[idx];
        if (d < 0.008) {
          rgba[p4 + 3] = 0;
          continue;
        }

        // Compute local ink-water edge gradient for authentic Suminagashi / lacquer capillary veins!
        let rim = 0;
        if (r > 0 && r < rows - 1 && c > 0 && c < cols - 1) {
          const gx = dye[idx + 1] - dye[idx - 1];
          const gy = dye[idx + cols] - dye[idx - cols];
          rim = Math.min(1.0, Math.hypot(gx, gy) * 5.2);
        }

        // Thin-film marbled interference contour ribbons (Japanese Suminagashi / iridescent lacquer veins!)
        const veinWave = 0.5 + 0.5 * Math.sin(d * 13.5 + phase[idx] * 2.4 + rim * 3.8);
        const vein = Math.pow(veinWave, 1.85);
        const fineRidge = Math.pow(0.5 + 0.5 * Math.cos(d * 24.0 - phase[idx] * 3.1), 4.0);

        // Multi-stop spectral cycling driven by fluid phase + marbled vein contours
        const wave = Math.abs(phase[idx] * 1.05 + d * 3.1 + rim * 1.45);
        const sPos = wave % stopCount;
        const i0 = Math.floor(sPos);
        const i1 = (i0 + 1) % stopCount;
        const frac = sPos - i0;
        const c0 = paletteStops[i0];
        const c1 = paletteStops[i1];

        let cr = c0[0] + (c1[0] - c0[0]) * frac;
        let cg = c0[1] + (c1[1] - c0[1]) * frac;
        let cb = c0[2] + (c1[2] - c0[2]) * frac;

        // Luminous opal-gold sheen along marbled ridge lines + subtle deep-ink capillary edge definition
        const goldSheen = fineRidge * (isDark ? 0.42 : 0.28);
        cr = Math.min(255, cr * (1 - goldSheen) + 255 * goldSheen);
        cg = Math.min(255, cg * (1 - goldSheen) + 244 * goldSheen);
        cb = Math.min(255, cb * (1 - goldSheen) + 218 * goldSheen);

        // Crisp paper-breathing marbled opacity: intense silky veins + open paper valleys (zero muddy smog!)
        const shaped = Math.pow(Math.min(1, d * 1.3), 0.72);
        const veinMask = 0.24 + 0.76 * vein;
        const rimGlow = rim * 0.48 + fineRidge * 0.14;
        const maxAlpha = isDark ? 0.82 : 0.62;
        const alpha = Math.min(
          maxAlpha,
          shaped * veinMask * (isDark ? 0.64 : 0.42) + rimGlow * shaped * (isDark ? 0.36 : 0.28)
        );

        rgba[p4] = cr | 0;
        rgba[p4 + 1] = cg | 0;
        rgba[p4 + 2] = cb | 0;
        rgba[p4 + 3] = Math.min(255, Math.round(alpha * 255));
      }
    }
  }
}

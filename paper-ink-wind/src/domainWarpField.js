// Pure-Math Real-Time Domain Warping, Iso-Contour Vein & Finite-Difference Relief Field
// Translates Q-Noise (Quintic Value Noise), 3-4-5 Rotated FBM, Two-Level Nested Domain Warping (Wp / Wp2),
// fract(density + Wp2.y) Iso-Contour Extraction, and Central-Difference Relief Specular/AO
// natively into Northern Song Pure-ASCII《千里江山图》interactive physics (ZERO raster/neon shader aesthetic!).

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function fract(x) {
  return x - Math.floor(x);
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / Math.max(1e-6, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Quintic smoothing polynomial: 6t^5 - 15t^4 + 10t^3
 * Guarantees both 1st and 2nd derivatives equal 0 at t=0 and t=1,
 * eliminating grid-axis crease artifacts when computing finite-difference normals.
 */
export function quintic(t) {
  const x = clamp(t, 0, 1);
  return x * x * x * (x * (x * 6 - 15) + 10);
}

/**
 * Deterministic 2D integer-lattice hash -> [0, 1)
 */
export function hash21(ix, iy) {
  let n = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

/**
 * Q-Noise: Quintic-smoothed 2D Value Noise in [0, 1]
 */
export function qNoise2D(x, y) {
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  const fx = quintic(x - cx);
  const fy = quintic(y - cy);

  const a = hash21(cx, cy);
  const b = hash21(cx + 1, cy);
  const c = hash21(cx, cy + 1);
  const d = hash21(cx + 1, cy + 1);

  const ab = a + (b - a) * fx;
  const cd = c + (d - c) * fx;
  return ab + (cd - ab) * fy;
}

// 3-4-5 Pythagorean exact orthogonal rotation matrix (cos ≈ 0.8, sin ≈ 0.6 -> ~36.87 deg)
// Breaks grid-axis alignment across FBM octaves with zero trigonometric overhead.
const ROT_C = 0.8;
const ROT_S = 0.6;

/**
 * Rotated Fractal Brownian Motion using the 3-4-5 orthogonal rotation matrix per octave.
 * Returns normalized continuous height in [0, 1].
 */
export function rotatedFbm2D(x, y, octaves = 4) {
  let px = x;
  let py = y;
  let amp = 0.5;
  let sum = 0;
  let norm = 0;
  const count = Math.max(1, Math.min(6, octaves | 0));

  for (let i = 0; i < count; i++) {
    sum += amp * qNoise2D(px, py);
    norm += amp;
    // Rotate by ~36.87 deg via 3-4-5 matrix and scale frequency > 2x to suppress cross-banding
    const nx = (ROT_C * px - ROT_S * py) * 2.04 + 13.7;
    const ny = (ROT_S * px + ROT_C * py) * 2.04 + 7.3;
    px = nx;
    py = ny;
    amp *= 0.5;
  }
  return norm > 0 ? sum / norm : 0.5;
}

/**
 * Two-Level Nested Domain Warping (Wp -> Wp2 -> density) + fract(density + Wp2.y) Iso-Contour Vein extraction.
 * - Intermediate vector field Wp = (wpX, wpY) modulates contour vein width organically
 * - Second-level vector field Wp2 = (wp2X, wp2Y) creates folded silk/cloud stratification & contour phase
 * - High-frequency grain breaks mechanical contour regularity into hand-brushed Song gold-leaf filaments
 */
export function sampleNestedDomainWarp(u, v, time = 0, warpGain = 1.0, octaves = 3, out = {}) {
  const driftX = time * 0.14;
  const driftY = time * 0.06;

  // Level 1 Domain Warp Wp (decoupled coordinate offsets prevent 45-deg diagonal locking!)
  const wpX = rotatedFbm2D(u + driftX, v - driftY, octaves) - 0.5;
  const wpY = rotatedFbm2D(u + 5.2 - driftY * 0.7, v + 1.3 + driftX * 0.6, octaves) - 0.5;

  const w1 = 3.2 * warpGain;
  // Level 2 Nested Domain Warp Wp2 (eddies nested inside eddies)
  const wp2X =
    rotatedFbm2D(u + w1 * wpX + 1.7 + driftX * 0.85, v + w1 * wpY + 9.2 - driftY * 0.5, octaves) - 0.5;
  const wp2Y =
    rotatedFbm2D(u + w1 * wpX + 8.3 - driftX * 0.55, v + w1 * wpY + 2.8 + driftY * 0.75, octaves) - 0.5;

  const w2 = 3.4 * warpGain;
  const density = rotatedFbm2D(u + w2 * wp2X, v + w2 * wp2Y, octaves);

  // fract(density * freq + Wp2.y) iso-contour extraction (organic variable-width gold/mist veins)
  const contourPhase = fract(density * 3.1 + wp2Y * 1.45);
  // Modulate contour width by Wp.x (broad silk ribbons where Wp.x swells, gossamer filaments where narrow)
  const veinWidth = clamp(0.055 + (wpX + 0.5) * 0.115, 0.035, 0.185);
  const rawContour = 1.0 - smoothstep(0.0, veinWidth, Math.abs(contourPhase - 0.5));
  // High-frequency mineral brush-grain breakup (prevents sterile printed contour lines)
  const grain = qNoise2D(u * 14.5 + wp2X * 4.0, v * 14.5 + wp2Y * 4.0);
  const contourVein = clamp(rawContour * (0.58 + 0.56 * grain), 0, 1);

  out.density = density;
  out.wpX = wpX;
  out.wpY = wpY;
  out.wp2X = wp2X;
  out.wp2Y = wp2Y;
  out.veinWidth = veinWidth;
  out.contourVein = contourVein;
  return out;
}

/**
 * 2D Heightfield Central-Difference Surface Normal, Directional Raking Specular & Concave Ambient Occlusion.
 * Translates mountain elevation + warped relief density into physical silk-embossed mineral crystal shimmer!
 */
export function computeReliefLighting(
  hL,
  hR,
  hD,
  hU,
  lightX,
  lightY,
  lightZ = 0.55,
  shininess = 14,
  density = 0.5,
  out = {}
) {
  const nxRaw = (hL - hR) * 2.4;
  const nyRaw = (hD - hU) * 2.4;
  const nzRaw = 1.0;
  const invLen = 1 / Math.hypot(nxRaw, nyRaw, nzRaw);
  const nx = nxRaw * invLen;
  const ny = nyRaw * invLen;
  const nz = nzRaw * invLen;

  const invL = 1 / Math.max(1e-5, Math.hypot(lightX, lightY, lightZ));
  const lx = lightX * invL;
  const ly = lightY * invL;
  const lz = lightZ * invL;

  const ndotl = Math.max(0, nx * lx + ny * ly + nz * lz);
  // Half-vector specular for raking mineral-crystal glints (view = [0, 0, 1])
  const hxRaw = lx;
  const hyRaw = ly;
  const hzRaw = lz + 1.0;
  const invH = 1 / Math.hypot(hxRaw, hyRaw, hzRaw);
  const ndoth = Math.max(0, nx * hxRaw * invH + ny * hyRaw * invH + nz * hzRaw * invH);
  const specular = Math.pow(ndoth, shininess);

  // Concave troughs (low density + inward slope curvature) accumulate subtle pine-soot ambient occlusion
  const slopeMag = Math.hypot(nxRaw, nyRaw);
  const ao = clamp((1.0 - density) * 0.65 + clamp(slopeMag * 0.25, 0, 0.35), 0, 1);

  out.nx = nx;
  out.ny = ny;
  out.nz = nz;
  out.diffuse = ndotl;
  out.specular = specular;
  out.ao = ao;
  return out;
}

/**
 * Interactive Domain-Warp & Relief Controller attached to WindEngine:
 * - Tracks smooth interactive raking-light position (follows pointer smoothly)
 * - Accumulates pointer-drag domain-warp swirls ("拨云见峰 / 搅波成纹")
 * - Propagates click-triggered radial heightfield relief waves ("点石折光")
 */
export class InteractiveWarpField {
  constructor() {
    this.goldVeinEnabled = false; // Full-scroll 「勾金」 (泥金等高脉) toggle
    this.reliefLightEnabled = true; // Interactive 「照壁」 (侧光浮雕 + 指针烛照) toggle

    this.lightNormX = 0.5;
    this.lightNormY = 0.45;
    this.lightActive = 0; // smoothly rises when pointer moves across the scroll

    // Active pointer-drag domain-warp eddies (max 10, zero-GC pool style)
    this.swirls = [];
    // Active click-triggered radial heightfield relief ripples (max 8)
    this.reliefRipples = [];
  }

  toggleGoldVein(force = null) {
    this.goldVeinEnabled = typeof force === 'boolean' ? force : !this.goldVeinEnabled;
    return this.goldVeinEnabled;
  }

  toggleReliefLight(force = null) {
    this.reliefLightEnabled = typeof force === 'boolean' ? force : !this.reliefLightEnabled;
    return this.reliefLightEnabled;
  }

  setPointerLight(normX, normY, active = true) {
    this.lightNormX = clamp(normX, 0, 1);
    this.lightNormY = clamp(normY, 0, 1);
    if (active) {
      this.lightActive = Math.min(1, this.lightActive + 0.32);
    }
  }

  /**
   * Inject a directional domain-warp fold impulse when sweeping/dragging across mist or river water.
   */
  injectWarpSwirl(normX, normY, vxNorm, vyNorm, strength = 0.85, spin = 0) {
    const s = clamp(strength, 0.1, 1.8);
    if (this.swirls.length >= 10) {
      this.swirls.shift();
    }
    this.swirls.push({
      x: clamp(normX, 0, 1),
      y: clamp(normY, 0, 1),
      vx: clamp(vxNorm, -1.6, 1.6),
      vy: clamp(vyNorm, -1.6, 1.6),
      spin: clamp(spin, -1.8, 1.8),
      radius: 0.11 + s * 0.055,
      strength: s,
      age: 0,
      life: 2.8 + s * 1.4,
    });
  }

  /**
   * Spawn a radial heightfield relief wave on click/tap ("点水折光 / 浮雕惊澜").
   */
  spawnReliefRipple(normX, normY, strength = 1.0) {
    const s = clamp(strength, 0.2, 1.8);
    if (this.reliefRipples.length >= 8) {
      this.reliefRipples.shift();
    }
    this.reliefRipples.push({
      x: clamp(normX, 0, 1),
      y: clamp(normY, 0, 1),
      radius: 0.012,
      maxRadius: 0.34 + s * 0.12,
      strength: s,
      age: 0,
      life: 2.4 + s * 0.7,
    });
  }

  clearInteractive() {
    this.swirls.length = 0;
    this.reliefRipples.length = 0;
  }

  step(dt) {
    const safeDt = Math.min(0.05, Math.max(0, dt));
    // Gentle resting glow decay when cursor rests still
    this.lightActive = Math.max(0.28, this.lightActive - safeDt * 0.16);

    for (let i = this.swirls.length - 1; i >= 0; i--) {
      const sw = this.swirls[i];
      sw.age += safeDt;
      // Gently drift eddy along its injected momentum while expanding softly
      sw.x += sw.vx * safeDt * 0.09;
      sw.y += sw.vy * safeDt * 0.07;
      sw.radius += safeDt * 0.022;
      if (sw.age >= sw.life) {
        this.swirls.splice(i, 1);
      }
    }

    for (let i = this.reliefRipples.length - 1; i >= 0; i--) {
      const rp = this.reliefRipples[i];
      rp.age += safeDt;
      rp.radius += safeDt * 0.22;
      if (rp.age >= rp.life || rp.radius >= rp.maxRadius) {
        this.reliefRipples.splice(i, 1);
      }
    }
  }

  /**
   * Evaluate interactive coordinate warp displacement (dx, dy) + height perturbation (dh) at normalized screen (nx, ny).
   * Zero-allocation via caller-supplied `out` object.
   */
  sampleInteractiveAt(nx, ny, out) {
    let dx = 0;
    let dy = 0;
    let dh = 0;
    let energy = 0;

    for (let i = 0; i < this.swirls.length; i++) {
      const sw = this.swirls[i];
      const rx = nx - sw.x;
      const ry = (ny - sw.y) * 0.68;
      const r2 = rx * rx + ry * ry;
      const rad2 = sw.radius * sw.radius;
      if (r2 >= rad2) continue;

      const falloff = 1 - r2 / rad2;
      const env = falloff * falloff * (1 - sw.age / sw.life) * sw.strength;
      // Directional stretch + optional vortex curl folding
      dx += (sw.vx * 0.42 - ry * sw.spin * 1.4) * env;
      dy += (sw.vy * 0.42 + rx * sw.spin * 1.4) * env;
      energy += env;
    }

    for (let i = 0; i < this.reliefRipples.length; i++) {
      const rp = this.reliefRipples[i];
      const rx = nx - rp.x;
      const ry = (ny - rp.y) * 0.66;
      const dist = Math.hypot(rx, ry);
      const band = Math.abs(dist - rp.radius);
      if (band > 0.075) continue;

      const fade = (1 - rp.age / rp.life) * rp.strength;
      const ring = Math.cos((band / 0.075) * Math.PI * 0.5);
      const wave = Math.sin((dist - rp.radius) * 68) * ring * ring * fade;
      dh += wave * 0.48;
      if (dist > 1e-4) {
        const push = wave * 0.065;
        dx += (rx / dist) * push;
        dy += (ry / dist) * push;
      }
      energy += Math.abs(wave) * 0.9;
    }

    out.dx = dx;
    out.dy = dy;
    out.dh = dh;
    out.energy = clamp(energy, 0, 1.8);
    return out;
  }
}

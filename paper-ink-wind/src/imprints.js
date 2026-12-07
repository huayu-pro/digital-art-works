// Act III: Procedural Offscreen Silhouette Heightmap Imprints (Zero External Images)
// Four minimal Eastern-modern poetic forms: 01 Ridge, 02 Moon, 03 Wave, 04 Pine

const GRID_W = 64;
const GRID_H = 48;

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(a, b, x) {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

// Distance from point (px, py) to line segment (ax, ay)-(bx, by)
function distToSegment(px, py, ax, ay, bx, by) {
  const abx = bx - ax;
  const aby = by - ay;
  const apx = px - ax;
  const apy = py - ay;
  const abLenSq = abx * abx + aby * aby + 1e-6;
  const t = clamp01((apx * abx + apy * aby) / abLenSq);
  return Math.hypot(px - (ax + abx * t), py - (ay + aby * t));
}

function buildRidgeMap() {
  const data = new Float32Array(GRID_W * GRID_H);
  for (let y = 0; y < GRID_H; y++) {
    const v = y / (GRID_H - 1);
    for (let x = 0; x < GRID_W; x++) {
      const u = x / (GRID_W - 1);
      // Horizontal envelope so mountain fades softly into paper edges
      const edgeFade = smoothstep(0.04, 0.22, u) * (1 - smoothstep(0.78, 0.96, u));

      // Three layered low-frequency mountain ridges with mist valleys between them
      const r1 = 0.48 - 0.22 * Math.exp(-Math.pow((u - 0.34) / 0.21, 2)) - 0.1 * Math.sin(u * 9.2);
      const r2 = 0.62 - 0.19 * Math.exp(-Math.pow((u - 0.66) / 0.24, 2)) - 0.06 * Math.cos(u * 11.4);
      const r3 = 0.78 - 0.12 * Math.exp(-Math.pow((u - 0.48) / 0.32, 2)) - 0.03 * Math.sin(u * 14.0);

      let h = 0;
      if (v >= r1) {
        const ridgeLine = Math.exp(-Math.pow((v - r1) / 0.055, 2));
        const body = Math.exp(-(v - r1) * 6.5) * 0.62;
        h = Math.max(h, (ridgeLine * 0.92 + body * 0.52) * 0.92);
      }
      if (v >= r2) {
        const ridgeLine = Math.exp(-Math.pow((v - r2) / 0.048, 2));
        const body = Math.exp(-(v - r2) * 7.2) * 0.56;
        h = Math.max(h, (ridgeLine * 0.98 + body * 0.48) * 0.98);
      }
      if (v >= r3) {
        const ridgeLine = Math.exp(-Math.pow((v - r3) / 0.04, 2));
        const body = Math.exp(-(v - r3) * 8.5) * 0.42;
        h = Math.max(h, ridgeLine * 0.82 + body * 0.35);
      }

      data[y * GRID_W + x] = clamp01(h * edgeFade);
    }
  }
  return data;
}

function buildMoonMap() {
  const data = new Float32Array(GRID_W * GRID_H);
  const cx = 0.52;
  const cy = 0.46;
  const aspect = GRID_W / GRID_H;

  for (let y = 0; y < GRID_H; y++) {
    const v = y / (GRID_H - 1);
    for (let x = 0; x < GRID_W; x++) {
      const u = x / (GRID_W - 1);
      const dx = (u - cx) * aspect;
      const dy = v - cy;
      const dOuter = Math.hypot(dx, dy);

      // Offset shadow disc carves a slender eyebrow crescent
      const dInner = Math.hypot(dx - 0.135, dy + 0.065);
      const outerDisc = 1 - smoothstep(0.27, 0.31, dOuter);
      const innerCut = smoothstep(0.245, 0.285, dInner);
      const crescent = outerDisc * innerCut;

      // Delicate gossamer halo ring
      const halo = Math.exp(-Math.pow((dOuter - 0.39) / 0.042, 2)) * 0.28;
      // Whispering star dust arc
      const dust = Math.exp(-Math.pow((dOuter - 0.46) / 0.025, 2)) * (0.5 + 0.5 * Math.sin(u * 38 + v * 29)) * 0.18;

      data[y * GRID_W + x] = clamp01(crescent * 1.0 + halo + dust);
    }
  }
  return data;
}

function buildWaveMap() {
  const data = new Float32Array(GRID_W * GRID_H);
  for (let y = 0; y < GRID_H; y++) {
    const v = y / (GRID_H - 1);
    for (let x = 0; x < GRID_W; x++) {
      const u = x / (GRID_W - 1);
      const edgeFade = smoothstep(0.04, 0.18, u) * (1 - smoothstep(0.82, 0.96, u));

      // Three sweeping folded tide crests with steepening right fold
      const w1 = 0.34 + 0.11 * Math.sin(u * 7.4 - 0.4) - 0.08 * Math.exp(-Math.pow((u - 0.62) / 0.15, 2));
      const w2 = 0.54 + 0.12 * Math.sin(u * 6.8 + 0.7) - 0.09 * Math.exp(-Math.pow((u - 0.42) / 0.17, 2));
      const w3 = 0.74 + 0.09 * Math.sin(u * 7.6 + 1.8) - 0.07 * Math.exp(-Math.pow((u - 0.7) / 0.18, 2));

      const c1 = Math.exp(-Math.pow((v - w1) / 0.042, 2)) * 0.88;
      const c2 = Math.exp(-Math.pow((v - w2) / 0.048, 2)) * 1.0;
      const c3 = Math.exp(-Math.pow((v - w3) / 0.042, 2)) * 0.82;

      // Subtle curling spray under crests
      const foam =
        Math.exp(-Math.pow((v - (w2 - 0.05)) / 0.03, 2)) *
        Math.exp(-Math.pow((u - 0.42) / 0.11, 2)) *
        0.52;

      data[y * GRID_W + x] = clamp01(Math.max(c1, c2, c3, foam) * edgeFade);
    }
  }
  return data;
}

function buildPineMap() {
  const data = new Float32Array(GRID_W * GRID_H);
  const aspect = GRID_W / GRID_H;

  // Tufted pine needle cloud ellipses [cx, cy, rx, ry]
  const tufts = [
    [0.56, 0.31, 0.19, 0.068],
    [0.72, 0.42, 0.17, 0.062],
    [0.37, 0.44, 0.15, 0.056],
    [0.64, 0.56, 0.16, 0.058],
  ];

  for (let y = 0; y < GRID_H; y++) {
    const v = y / (GRID_H - 1);
    for (let x = 0; x < GRID_W; x++) {
      const u = x / (GRID_W - 1);

      // Diagonal cliff trunk & gnarled primary boughs
      const dTrunk = distToSegment(u * aspect, v, 0.12 * aspect, 0.84, 0.44 * aspect, 0.44);
      const dBough1 = distToSegment(u * aspect, v, 0.36 * aspect, 0.54, 0.74 * aspect, 0.42);
      const dBough2 = distToSegment(u * aspect, v, 0.44 * aspect, 0.44, 0.58 * aspect, 0.32);
      const dBough3 = distToSegment(u * aspect, v, 0.30 * aspect, 0.62, 0.65 * aspect, 0.57);

      const trunk = Math.exp(-Math.pow(dTrunk / 0.032, 2)) * 0.96;
      const b1 = Math.exp(-Math.pow(dBough1 / 0.022, 2)) * 0.9;
      const b2 = Math.exp(-Math.pow(dBough2 / 0.02, 2)) * 0.85;
      const b3 = Math.exp(-Math.pow(dBough3 / 0.019, 2)) * 0.82;

      let canopy = 0;
      for (let i = 0; i < tufts.length; i++) {
        const [tx, ty, rx, ry] = tufts[i];
        const nd = Math.hypot((u - tx) / rx, (v - ty) / ry);
        const fluff = Math.exp(-nd * nd * 1.45) * (0.72 + 0.28 * Math.cos(u * 42 + v * 28));
        if (fluff > canopy) canopy = fluff;
      }

      data[y * GRID_W + x] = clamp01(Math.max(trunk, b1, b2, b3, canopy * 0.92));
    }
  }
  return data;
}

function buildCraneMap() {
  const data = new Float32Array(GRID_W * GRID_H);
  const aspect = GRID_W / GRID_H;
  for (let y = 0; y < GRID_H; y++) {
    const v = y / (GRID_H - 1);
    for (let x = 0; x < GRID_W; x++) {
      const u = x / (GRID_W - 1);
      const ux = u * aspect;
      // Graceful soaring crane body + neck + beak + swept wings + trailing legs
      const body = Math.exp(-Math.pow((u - 0.5) / 0.13, 2) - Math.pow((v - 0.52) / 0.055, 2)) * 0.96;
      const neck = Math.exp(-Math.pow(distToSegment(ux, v, 0.56 * aspect, 0.5, 0.74 * aspect, 0.37) / 0.024, 2)) * 0.95;
      const wingUp = Math.exp(-Math.pow(distToSegment(ux, v, 0.48 * aspect, 0.49, 0.26 * aspect, 0.22) / 0.048, 2)) * 0.94;
      const wingTip = Math.exp(-Math.pow(distToSegment(ux, v, 0.26 * aspect, 0.22, 0.15 * aspect, 0.30) / 0.032, 2)) * 0.85;
      const wingBack = Math.exp(-Math.pow(distToSegment(ux, v, 0.52 * aspect, 0.52, 0.72 * aspect, 0.65) / 0.04, 2)) * 0.84;
      const legs = Math.exp(-Math.pow(distToSegment(ux, v, 0.42 * aspect, 0.55, 0.22 * aspect, 0.68) / 0.014, 2)) * 0.72;
      const cloud = Math.exp(-Math.pow((v - 0.78) / 0.05, 2)) * (0.32 + 0.22 * Math.sin(u * 10.5));
      data[y * GRID_W + x] = clamp01(Math.max(body, neck, wingUp, wingTip, wingBack, legs, cloud));
    }
  }
  return data;
}

function buildBambooMap() {
  const data = new Float32Array(GRID_W * GRID_H);
  const aspect = GRID_W / GRID_H;
  const leaves = [
    [0.34, 0.28, 0.18, 0.34],
    [0.36, 0.32, 0.54, 0.22],
    [0.54, 0.42, 0.76, 0.35],
    [0.52, 0.46, 0.72, 0.54],
    [0.72, 0.30, 0.88, 0.24],
    [0.70, 0.56, 0.86, 0.64],
  ];
  for (let y = 0; y < GRID_H; y++) {
    const v = y / (GRID_H - 1);
    for (let x = 0; x < GRID_W; x++) {
      const u = x / (GRID_W - 1);
      const ux = u * aspect;
      // Three slender swaying bamboo culms with subtle node notches
      const nodePulse = 0.85 + 0.15 * Math.cos(v * 28.0);
      const s1 = Math.exp(-Math.pow(distToSegment(ux, v, 0.31 * aspect, 0.94, 0.37 * aspect, 0.10) / 0.017, 2)) * 0.95 * nodePulse;
      const s2 = Math.exp(-Math.pow(distToSegment(ux, v, 0.50 * aspect, 0.95, 0.56 * aspect, 0.14) / 0.02, 2)) * 0.98 * nodePulse;
      const s3 = Math.exp(-Math.pow(distToSegment(ux, v, 0.70 * aspect, 0.94, 0.66 * aspect, 0.18) / 0.015, 2)) * 0.86 * nodePulse;

      let leafMax = 0;
      for (let i = 0; i < leaves.length; i++) {
        const [x0, y0, x1, y1] = leaves[i];
        const d = distToSegment(ux, v, x0 * aspect, y0, x1 * aspect, y1);
        const l = Math.exp(-Math.pow(d / 0.022, 2)) * 0.92;
        if (l > leafMax) leafMax = l;
      }
      data[y * GRID_W + x] = clamp01(Math.max(s1, s2, s3, leafMax));
    }
  }
  return data;
}

export class ImprintLibrary {
  constructor() {
    this.width = GRID_W;
    this.height = GRID_H;
    this.maps = {
      ridge: buildRidgeMap(),
      moon: buildMoonMap(),
      wave: buildWaveMap(),
      pine: buildPineMap(),
      crane: buildCraneMap(),
      bamboo: buildBambooMap(),
    };
    this.activeId = null;
    this.currentId = null;
    this.weight = 0;
  }

  setActive(id) {
    if (id && this.maps[id]) {
      this.activeId = id;
      this.currentId = id;
    } else {
      this.activeId = null;
    }
  }

  // Smooth 0.6s gather in, 0.5s disperse out
  step(dt) {
    if (this.activeId) {
      this.weight = Math.min(1, this.weight + dt / 0.6);
    } else {
      this.weight = Math.max(0, this.weight - dt / 0.5);
      if (this.weight <= 0.001) {
        this.weight = 0;
        this.currentId = null;
      }
    }
  }

  getWeight() {
    return this.weight;
  }

  // Bilinear sample of a specific imprint heightmap at (u, v) in [0, 1]
  sampleById(id, u, v) {
    const map = this.maps[id];
    if (!map || u < 0 || u > 1 || v < 0 || v > 1) return 0;

    const gx = u * (GRID_W - 1);
    const gy = v * (GRID_H - 1);
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const x1 = x0 < GRID_W - 1 ? x0 + 1 : x0;
    const y1 = y0 < GRID_H - 1 ? y0 + 1 : y0;
    const fx = gx - x0;
    const fy = gy - y0;

    const top = map[y0 * GRID_W + x0] * (1 - fx) + map[y0 * GRID_W + x1] * fx;
    const bot = map[y1 * GRID_W + x0] * (1 - fx) + map[y1 * GRID_W + x1] * fx;
    return top * (1 - fy) + bot * fy;
  }

  // Sample active weighted imprint with wind-drifted edge dispersion
  sampleActive(u, v, timeSec = 0) {
    if (!this.currentId || this.weight <= 0.001) return 0;

    // Gentle leeward whisper drift on silhouette edges
    const driftU = u - Math.sin(timeSec * 0.9 + v * 6.0) * 0.012;
    const driftV = v + Math.cos(timeSec * 0.7 + u * 5.0) * 0.008;
    const raw = this.sampleById(this.currentId, clamp01(driftU), clamp01(driftV));
    // Ease-out weight curve for graceful condensation
    const eased = 1 - Math.pow(1 - this.weight, 2.2);
    return raw * eased;
  }
}

export function createImprintLibrary() {
  return new ImprintLibrary();
}

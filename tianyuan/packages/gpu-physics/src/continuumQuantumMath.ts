import {
  MPM_BOUNDARY_MARGIN,
  MPM_CFL_MAX,
  MPM_FIXED_SCALE,
  MPM_GRID_SIZE,
  MPM_PARTICLE_BYTES,
  MPM_PARTICLE_COUNT,
  MpmMaterial,
  Pcg64,
  SpatialMaterial,
  TDSE_GRID_SIZE,
  TDSE_HBAR_MAX,
  TDSE_HBAR_MIN,
  TDSE_MASS_DEFAULT,
  TDSE_MAX_PHASE_RAD,
  TIANYUAN_SEED,
  packSpatialWallWord,
  q8_8ToFloat,
  screenToAddress,
} from "@tianyuan/shared-abi";

export interface MpmMaterialConfig {
  readonly taitBulkB: number;
  readonly taitGamma: number;
  readonly restDensity: number;
  readonly crossEta0: number;
  readonly crossEtaInf: number;
  readonly crossLambda: number;
  readonly crossM: number;
  readonly inkElasticMu: number;
  readonly youngsE: number;
  readonly poissonNu: number;
  readonly vonMisesYield: number;
  readonly tensileFracture: number;
  readonly softeningRate: number;
  readonly residualStiffness: number;
}

export const DEFAULT_MPM_MATERIAL_CONFIG: MpmMaterialConfig = Object.freeze({
  taitBulkB: 55.0,
  taitGamma: 7.0,
  restDensity: 1.0,
  crossEta0: 2.8,
  crossEtaInf: 0.08,
  crossLambda: 0.45,
  crossM: 0.85,
  inkElasticMu: 6.0,
  youngsE: 360.0,
  poissonNu: 0.24,
  vonMisesYield: 18.0,
  tensileFracture: 9.5,
  softeningRate: 0.35,
  residualStiffness: 0.03,
});

export function lameParameters(youngsE: number, poissonNu: number): { readonly mu: number; readonly lambda: number } {
  const nu = Math.max(0.0, Math.min(0.49, poissonNu));
  const mu = youngsE / (2.0 * (1.0 + nu));
  const lambda = (youngsE * nu) / ((1.0 + nu) * (1.0 - 2.0 * nu));
  return { mu, lambda };
}

/**
 * Formal CFL stability guard for MLS-MPM in grid units (dx = 1.0).
 * Bounds dt by both acoustic elastic/Tait wave speed c_s and peak observed particle velocity.
 */
export function guardMpmDt(
  requestedDt: number,
  maxObservedSpeed: number,
  config: MpmMaterialConfig = DEFAULT_MPM_MATERIAL_CONFIG,
): number {
  const dtReq = Number.isFinite(requestedDt) && requestedDt > 0 ? requestedDt : 0.01;
  const { mu, lambda } = lameParameters(config.youngsE, config.poissonNu);
  const cInk = Math.sqrt(Math.max(1.0, (config.taitBulkB * config.taitGamma) / Math.max(0.1, config.restDensity)));
  const cStone = Math.sqrt(Math.max(1.0, (lambda + 2.0 * mu) / 1.5));
  const maxWaveSpeed = Math.max(cInk, cStone, Number.isFinite(maxObservedSpeed) ? Math.abs(maxObservedSpeed) : 0.0);
  const cflDt = MPM_CFL_MAX / Math.max(1.0, maxWaveSpeed);
  return Math.max(1e-4, Math.min(dtReq, cflDt, 0.02));
}

/**
 * Decode effective hbar from TIANYUAN-16 MMIO 0x2009 (Q8.8), clamped strictly to [TDSE_HBAR_MIN, TDSE_HBAR_MAX].
 */
export function decodeTdseHbarMmio(mmioWord: number): number {
  const decoded = q8_8ToFloat(mmioWord);
  if (!Number.isFinite(decoded) || decoded <= 0) {
    return 0.25;
  }
  return Math.max(TDSE_HBAR_MIN, Math.min(TDSE_HBAR_MAX, decoded));
}

/**
 * Phase-CFL stability guard for 2D Split-Step Fourier TDSE.
 * Prevents Nyquist kinetic/potential phase aliasing (|phi| <= TDSE_MAX_PHASE_RAD per step).
 */
export function guardTdseDt(
  requestedDt: number,
  hbarEff: number,
  mass = TDSE_MASS_DEFAULT,
  vMax = 4.0,
): number {
  const dtReq = Number.isFinite(requestedDt) && requestedDt > 0 ? requestedDt : 0.075;
  const hbar = Math.max(TDSE_HBAR_MIN, Math.min(TDSE_HBAR_MAX, Number.isFinite(hbarEff) ? hbarEff : 0.25));
  const m = Math.max(1e-3, mass);
  const k2Max = 2.0 * Math.PI * Math.PI;
  const kinRate = (hbar * k2Max) / (2.0 * m);
  const potRate = Math.max(0.0, vMax) / (2.0 * hbar);
  const maxRate = Math.max(kinRate, potRate, 1e-3);
  const safeDt = TDSE_MAX_PHASE_RAD / maxRate;
  return Math.max(1e-4, Math.min(dtReq, safeDt, 0.25));
}

/**
 * Precompute exact f64-precision 256-point Stockham FFT twiddle table W_256^k = exp(-i 2pi k / 256),
 * rounded once to f32 for unbiased unitary GPU butterflies.
 */
export function buildFftTwiddleTable256(): Float32Array<ArrayBuffer> {
  const table = new Float32Array(new ArrayBuffer(TDSE_GRID_SIZE * 2 * 4));
  const twoPiOverN = (2.0 * Math.PI) / TDSE_GRID_SIZE;
  for (let k = 0; k < TDSE_GRID_SIZE; k += 1) {
    const angle = twoPiOverN * k;
    table[k * 2 + 0] = Math.cos(angle);
    table[k * 2 + 1] = -Math.sin(angle);
  }
  return table;
}

/**
 * Precompute Dekker/Knuth double-float (hi + lo, 48-bit mantissa) 256-point Stockham FFT
 * twiddle table: vec4<f32>(cos_hi, cos_lo, -sin_hi, -sin_lo) for strict < 1e-6 unitarity over 5,000+ steps.
 */
export function buildFftTwiddleTableDf256(): Float32Array<ArrayBuffer> {
  const table = new Float32Array(new ArrayBuffer(TDSE_GRID_SIZE * 4 * 4));
  const twoPiOverN = (2.0 * Math.PI) / TDSE_GRID_SIZE;
  for (let k = 0; k < TDSE_GRID_SIZE; k += 1) {
    const angle = twoPiOverN * k;
    const c = Math.cos(angle);
    const s = -Math.sin(angle);
    const cHi = Math.fround(c);
    const cLo = Math.fround(c - cHi);
    const sHi = Math.fround(s);
    const sLo = Math.fround(s - sHi);
    table[k * 4 + 0] = cHi;
    table[k * 4 + 1] = cLo;
    table[k * 4 + 2] = sHi;
    table[k * 4 + 3] = sLo;
  }
  return table;
}

export interface Svd2x2Result {
  readonly u: readonly [number, number, number, number];
  readonly sigma: readonly [number, number];
  readonly v: readonly [number, number, number, number];
  readonly r: readonly [number, number, number, number];
}

/**
 * Exact analytical 2x2 SVD matching `mls_mpm.wgsl::svd2x2` (column-major: [m00, m10, m01, m11]).
 */
export function svd2x2Ref(f00: number, f10: number, f01: number, f11: number): Svd2x2Result {
  const rx = f00 + f11;
  const ry = f10 - f01;
  const rLen = Math.hypot(rx, ry);
  let cr = 1.0;
  let sr = 0.0;
  if (rLen > 1e-12) {
    cr = rx / rLen;
    sr = ry / rLen;
  }

  const s00 = cr * f00 + sr * f10;
  const s01 = cr * f01 + sr * f11;
  const s11 = -sr * f01 + cr * f11;

  const diff = s00 - s11;
  const twoS01 = 2.0 * s01;
  const theta = Math.abs(diff) + Math.abs(twoS01) > 1e-12 ? 0.5 * Math.atan2(twoS01, diff) : 0.0;
  const cv = Math.cos(theta);
  const sv = Math.sin(theta);

  let sig1 = cv * cv * s00 + 2.0 * cv * sv * s01 + sv * sv * s11;
  let sig2 = sv * sv * s00 - 2.0 * cv * sv * s01 + cv * cv * s11;

  // U = R * V
  let u00 = cr * cv - sr * sv;
  let u10 = sr * cv + cr * sv;
  let u01 = -cr * sv - sr * cv;
  let u11 = -sr * sv + cr * cv;

  let v00 = cv;
  let v10 = sv;
  let v01 = -sv;
  let v11 = cv;

  if (sig1 < sig2) {
    // Post-multiply U and V by Q = [[0, -1], [1, 0]] (col0=(0,1), col1=(-1,0)) to keep det = +1.
    const nu00 = u01;
    const nu10 = u11;
    const nu01 = -u00;
    const nu11 = -u10;
    u00 = nu00;
    u10 = nu10;
    u01 = nu01;
    u11 = nu11;

    const nv00 = v01;
    const nv10 = v11;
    const nv01 = -v00;
    const nv11 = -v10;
    v00 = nv00;
    v10 = nv10;
    v01 = nv01;
    v11 = nv11;

    const tmp = sig1;
    sig1 = sig2;
    sig2 = tmp;
  }

  return {
    u: [u00, u10, u01, u11],
    sigma: [sig1, sig2],
    v: [v00, v10, v01, v11],
    r: [cr, sr, -sr, cr],
  };
}

/** Exact CPU reference of 256-point Stockham Radix-2 FFT matching `fft_stockham_2d.wgsl`. */
export function stockhamFft256Ref(
  inputReIm: Float32Array,
  inverse: boolean,
  scale = 0.0625,
  twiddle: Float32Array = buildFftTwiddleTable256(),
): Float32Array {
  const n = 256;
  const half = 128;
  let a = new Float32Array(inputReIm);
  let b = new Float32Array(n * 2);

  for (let s = 0; s < 8; s += 1) {
    const m = 1 << s;
    const shift = 7 - s;
    for (let tid = 0; tid < half; tid += 1) {
      const j = tid & (m - 1);
      const k = tid >> s;
      const in0 = tid * 2;
      const in1 = (tid + half) * 2;
      const out0 = ((k << (s + 1)) | j) * 2;
      const out1 = out0 + m * 2;
      const twIdx = (j << shift) * 2;
      const wr = twiddle[twIdx] ?? 1.0;
      const wi = inverse ? -(twiddle[twIdx + 1] ?? 0.0) : (twiddle[twIdx + 1] ?? 0.0);

      const ar = a[in0] ?? 0;
      const ai = a[in0 + 1] ?? 0;
      const br0 = a[in1] ?? 0;
      const bi0 = a[in1 + 1] ?? 0;
      const br = br0 * wr - bi0 * wi;
      const bi = br0 * wi + bi0 * wr;

      b[out0] = ar + br;
      b[out0 + 1] = ai + bi;
      b[out1] = ar - br;
      b[out1 + 1] = ai - bi;
    }
    const tmp = a;
    a = b;
    b = tmp;
  }

  for (let i = 0; i < n * 2; i += 1) {
    a[i] = (a[i] ?? 0) * scale;
  }
  return a;
}

/**
 * Exact residual-corrected fixed-point P2G stencil mass distribution (matches `mls_mpm.wgsl::mpm_p2g`).
 * Returns the 9 `i32` fixed-point masses whose sum identically equals `round(mass * 65536)`.
 */
export function fixedPointStencilMass(fx: number, fy: number, mass: number): Int32Array {
  const wx = [0.5 * (1.5 - fx) * (1.5 - fx), 0.75 - (fx - 1.0) * (fx - 1.0), 0.5 * (fx - 0.5) * (fx - 0.5)];
  const wy = [0.5 * (1.5 - fy) * (1.5 - fy), 0.75 - (fy - 1.0) * (fy - 1.0), 0.5 * (fy - 0.5) * (fy - 0.5)];
  const totalFp = Math.round(mass * MPM_FIXED_SCALE);
  const out = new Int32Array(9);
  let outerSum = 0;
  for (let oy = 0; oy < 3; oy += 1) {
    for (let ox = 0; ox < 3; ox += 1) {
      const slot = oy * 3 + ox;
      if (slot !== 4) {
        const mfp = Math.round((wx[ox] ?? 0) * (wy[oy] ?? 0) * mass * MPM_FIXED_SCALE);
        out[slot] = mfp;
        outerSum += mfp;
      }
    }
  }
  out[4] = totalFp - outerSum;
  return out;
}

export interface DualMaterialInitResult {
  readonly buffer: ArrayBuffer;
  readonly particleCount: number;
  readonly inkCount: number;
  readonly stoneCount: number;
  readonly totalMass: number;
}

export interface DualMaterialInitOptions {
  readonly seed?: bigint;
  readonly shearSpeed?: number;
  readonly dropSpeed?: number;
}

/**
 * Deterministic PCG64 generator for 131,072 coexisting MLS-MPM particles:
 *   - 65,536 Material 0 (Viscoelastic non-Newtonian pine-soot ink: high-speed shear jet + falling plume)
 *   - 65,536 Material 1 (Brittle stone carving / Ge-ware porcelain slab in shear impact & drop collision zone)
 * Uses a bijective coprime slot permutation `(i * 7919) & 131071` so adjacent workgroup lanes
 * scatter to disjoint L3 grid cache lines, eliminating Intel Xe subgroup atomic serialization.
 */
export function buildDualMaterialParticles(options: DualMaterialInitOptions = {}): DualMaterialInitResult {
  const count = MPM_PARTICLE_COUNT;
  const inkCount = count >> 1;
  const stoneCount = count - inkCount;
  const shearSpeed = options.shearSpeed ?? 22.0;
  const dropSpeed = options.dropSpeed ?? 14.0;

  const buffer = new ArrayBuffer(count * MPM_PARTICLE_BYTES);
  const f32 = new Float32Array(buffer);
  const u32 = new Uint32Array(buffer);
  const rng = new Pcg64(options.seed ?? TIANYUAN_SEED);

  const minC = MPM_BOUNDARY_MARGIN + 2.0;
  const maxC = MPM_GRID_SIZE - MPM_BOUNDARY_MARGIN - 2.0;
  const halfMask = inkCount - 1;
  const coprimeStride = 7919;

  let totalMass = 0;

  for (let i = 0; i < count; i += 1) {
    // Workgroup-level (64-particle) material interleaving + coprime spatial stride:
    // Even workgroups (0,2,4...) hold 100% Material 0 (Ink); odd workgroups (1,3,5...) hold 100% Material 1 (Stone).
    // Achieves BOTH 0% intra-subgroup SIMD divergence AND simultaneous full-grid L3 atomic de-contention.
    const localIdx = i < inkCount ? i : i - inkCount;
    const permuted = (localIdx * coprimeStride) & halfMask;
    const wgHalf = permuted >> 6;
    const lane = permuted & 63;
    const globalWg = wgHalf * 2 + (i < inkCount ? 0 : 1);
    const slot = (globalWg << 6) | lane;
    const base = slot * 16;

    let x: number;
    let y: number;
    let vx: number;
    let vy: number;
    let mass: number;
    let matId: number;

    if (i < inkCount) {
      matId = MpmMaterial.PINE_SOOT_INK;
      mass = 0.5;
      if (i < inkCount >> 1) {
        // High-speed horizontal brush shear jet striking the brittle stone block
        x = 12.0 + rng.nextF64() * 32.0;
        y = 34.0 + rng.nextF64() * 48.0;
        const shearGrad = (y - 58.0) / 24.0;
        vx = shearSpeed * (0.85 + 0.35 * shearGrad);
        vy = -dropSpeed * 0.45;
      } else {
        // Upper falling pine-soot ink plume colliding with opposing shear
        x = 46.0 + rng.nextF64() * 64.0;
        y = 66.0 + rng.nextF64() * 42.0;
        vx = -shearSpeed * 0.48;
        vy = -dropSpeed;
      }
    } else {
      matId = MpmMaterial.BRITTLE_STONE;
      mass = 0.75;
      const sIdx = i - stoneCount;
      if (sIdx < stoneCount >> 1) {
        // Central Ge-ware porcelain stele subjected to direct shear impact + drop collision
        x = 46.0 + rng.nextF64() * 44.0;
        y = 18.0 + rng.nextF64() * 40.0;
        vx = -shearSpeed * 0.18;
        vy = -dropSpeed * 0.75;
      } else {
        // Secondary carved stone block dropping onto the impact zone
        x = 74.0 + rng.nextF64() * 36.0;
        y = 38.0 + rng.nextF64() * 34.0;
        vx = -shearSpeed * 0.35;
        vy = -dropSpeed * 0.9;
      }
    }

    x = Math.max(minC, Math.min(maxC, x));
    y = Math.max(minC, Math.min(maxC, y));
    totalMass += mass;

    // pos_vel
    f32[base + 0] = x;
    f32[base + 1] = y;
    f32[base + 2] = vx;
    f32[base + 3] = vy;
    // c_mat = 0
    f32[base + 4] = 0.0;
    f32[base + 5] = 0.0;
    f32[base + 6] = 0.0;
    f32[base + 7] = 0.0;
    // f_mat = I (col0=(1,0), col1=(0,1))
    f32[base + 8] = 1.0;
    f32[base + 9] = 0.0;
    f32[base + 10] = 0.0;
    f32[base + 11] = 1.0;
    // mass, vol0, damage, matId
    f32[base + 12] = mass;
    f32[base + 13] = 0.5;
    f32[base + 14] = 0.0;
    u32[base + 15] = matId;
  }

  return { buffer, particleCount: count, inkCount, stoneCount, totalMass };
}

export interface WavepacketConfig {
  readonly x0?: number;
  readonly y0?: number;
  readonly kx0?: number;
  readonly ky0?: number;
  readonly sigmaX?: number;
  readonly sigmaY?: number;
  readonly cellArea?: number;
}

/**
 * Construct an exact L2-normalized 256x256 complex Gaussian wavepacket
 * psi(x, y) = A * exp(-((x-x0)^2/(2 sx^2) + (y-y0)^2/(2 sy^2))) * exp(i (kx0 x + ky0 y))
 * with sum(|psi|^2 * dA) === 1.0 to f64 precision before f32 packing.
 */
export function buildGaussianWavepacket256(config: WavepacketConfig = {}): Float32Array<ArrayBuffer> {
  const n = TDSE_GRID_SIZE;
  const x0 = config.x0 ?? 64.0;
  const y0 = config.y0 ?? 144.0;
  const kx0 = config.kx0 ?? 0.68;
  const ky0 = config.ky0 ?? 0.0;
  const sx = config.sigmaX ?? 11.0;
  const sy = config.sigmaY ?? 15.0;
  const dA = config.cellArea ?? 1.0;

  const inv2Sx2 = 0.5 / (sx * sx);
  const inv2Sy2 = 0.5 / (sy * sy);
  const re64 = new Float64Array(n * n);
  const im64 = new Float64Array(n * n);

  let normSum = 0.0;
  for (let y = 0; y < n; y += 1) {
    let dy = y - y0;
    if (dy > 128.0) dy -= 256.0;
    if (dy < -128.0) dy += 256.0;
    for (let x = 0; x < n; x += 1) {
      let dx = x - x0;
      if (dx > 128.0) dx -= 256.0;
      if (dx < -128.0) dx += 256.0;
      const env = Math.exp(-(dx * dx * inv2Sx2 + dy * dy * inv2Sy2));
      const phase = kx0 * dx + ky0 * dy;
      const r = env * Math.cos(phase);
      const im = env * Math.sin(phase);
      const idx = y * n + x;
      re64[idx] = r;
      im64[idx] = im;
      normSum += (r * r + im * im) * dA;
    }
  }

  const invNorm = normSum > 0 ? 1.0 / Math.sqrt(normSum) : 1.0;
  const out = new Float32Array(new ArrayBuffer(n * n * 2 * 4));
  for (let i = 0; i < n * n; i += 1) {
    out[i * 2 + 0] = (re64[i] ?? 0) * invNorm;
    out[i * 2 + 1] = (im64[i] ?? 0) * invNorm;
  }
  return out;
}

export interface DoubleSlitBarrierConfig {
  readonly wallXStart?: number;
  readonly wallThickness?: number;
  readonly slit1VmYStart?: number;
  readonly slit2VmYStart?: number;
  readonly slitVmRows?: number;
  readonly wallDensity?: number;
}

/**
 * The curated 测微 (quantum) realm barrier: one wall at VM x=114 with two
 * six-cell slits, both matching `writeDoubleSlitAsciiBarrier` defaults.
 */
export const DEFAULT_DOUBLE_SLIT: Required<DoubleSlitBarrierConfig> = Object.freeze({
  wallXStart: 114,
  wallThickness: 4,
  slit1VmYStart: 64,
  slit2VmYStart: 77,
  slitVmRows: 3,
  wallDensity: 255,
});

/** The curated 窥维 (SO(4)) realm hyperplane offset when a flight arrives. */
export const DEFAULT_SO4_W_SLICE = 0;

/**
 * Write an authentic double-slit architectural ASCII wall directly into TIANYUAN-16
 * spatial RAM (`0x3000..0x5FFF`, vm_y = 48..95 -> TDSE y = 96..191).
 */
export function writeDoubleSlitAsciiBarrier(
  ram: Uint16Array,
  config: DoubleSlitBarrierConfig = {},
): void {
  // Clear spatial coupling segment 0x3000..0x5FFF first
  ram.fill(0, 0x3000, 0x6000);

  const xStart = config.wallXStart ?? 114;
  const thickness = config.wallThickness ?? 4;
  const slitRows = config.slitVmRows ?? 3; // 3 VM rows = 6 TDSE cells
  const slit1Start = config.slit1VmYStart ?? 64; // TDSE y = 128..133 (center 130.5)
  const slit2Start = config.slit2VmYStart ?? 77; // TDSE y = 154..159 (center 156.5), d = 26 cells
  const density = config.wallDensity ?? 255;
  const wallWord = packSpatialWallWord(density, SpatialMaterial.PINE_SOOT_INK, false, 0);

  for (let vmY = 48; vmY < 96; vmY += 1) {
    const inSlit1 = vmY >= slit1Start && vmY < slit1Start + slitRows;
    const inSlit2 = vmY >= slit2Start && vmY < slit2Start + slitRows;
    if (inSlit1 || inSlit2) {
      continue;
    }
    for (let dx = 0; dx < thickness; dx += 1) {
      const vmX = xStart + dx;
      if (vmX >= 0 && vmX < 256) {
        ram[screenToAddress(vmX, vmY)] = wallWord;
      }
    }
  }
}

export interface InterferenceFringeAnalysis {
  readonly peakPositions: readonly number[];
  readonly peakIntensities: readonly number[];
  readonly minBetweenPeaks: number;
  readonly maxPeakIntensity: number;
  readonly visibility: number;
  readonly totalScreenFlux: number;
}

/**
 * Analyze far-field 1D vertical intensity profile I(y) behind a double-slit barrier
 * to detect multi-order constructive interference maxima and fringe visibility V = (Imax - Imin)/(Imax + Imin).
 */
export function analyzeInterferenceFringes(
  profile: Float32Array,
  yMin = 72,
  yMax = 216,
): InterferenceFringeAnalysis {
  let maxVal = 0;
  let totalFlux = 0;
  for (let y = yMin; y <= yMax; y += 1) {
    const v = profile[y] ?? 0;
    totalFlux += v;
    if (v > maxVal) maxVal = v;
  }

  const peakThreshold = maxVal * 0.12;
  const rawPeaks: { y: number; val: number }[] = [];
  for (let y = Math.max(2, yMin + 1); y <= Math.min(profile.length - 3, yMax - 1); y += 1) {
    const v = profile[y] ?? 0;
    const prev = profile[y - 1] ?? 0;
    const next = profile[y + 1] ?? 0;
    if (v >= peakThreshold && v >= prev && v > next) {
      // Suppress noisy adjacent peaks closer than 6 cells
      const last = rawPeaks[rawPeaks.length - 1];
      if (last !== undefined && y - last.y < 6) {
        if (v > last.val) {
          last.y = y;
          last.val = v;
        }
      } else {
        rawPeaks.push({ y, val: v });
      }
    }
  }

  let minBetween = maxVal;
  if (rawPeaks.length >= 2) {
    const firstY = rawPeaks[0]!.y;
    const lastY = rawPeaks[rawPeaks.length - 1]!.y;
    for (let y = firstY; y <= lastY; y += 1) {
      const v = profile[y] ?? 0;
      if (v < minBetween) minBetween = v;
    }
  }
  const visibility = maxVal + minBetween > 1e-20 ? (maxVal - minBetween) / (maxVal + minBetween) : 0;

  return {
    peakPositions: rawPeaks.map((p) => p.y),
    peakIntensities: rawPeaks.map((p) => p.val),
    minBetweenPeaks: minBetween,
    maxPeakIntensity: maxVal,
    visibility,
    totalScreenFlux: totalFlux,
  };
}

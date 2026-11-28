/**
 * Round 12 extends the continuous zoom range from the legacy 12 decades
 * (`[-6, +6]`) to 18 discrete stops (`1e-9 .. 1.2e8`). The legacy `-6` and
 * `+6` targets remain valid and unchanged inside the wider clamp.
 */
export const SCALE_LOG10_MIN = -9.0;
export const SCALE_LOG10_MAX = Math.log10(1.2e8);

/**
 * 18 target scale stops: seventeen plain decades `1e-9 .. 1e7` plus the
 * `1.2e8` endpoint (≈ 8.0792).
 */
export const SCALE_LOG10_STOPS = Object.freeze([
  -9, -8, -7, -6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7, Math.log10(1.2e8),
] as const);
export const SCALE_LOG10_STOP_COUNT = SCALE_LOG10_STOPS.length;

/** Nearest stop index for a continuous log10 scale. */
export function nearestScaleStopIndex(log10Scale: number): number {
  if (!Number.isFinite(log10Scale)) return 9; // 1e0
  let best = 0;
  let bestDelta = Infinity;
  for (let i = 0; i < SCALE_LOG10_STOPS.length; i += 1) {
    const delta = Math.abs((SCALE_LOG10_STOPS[i] ?? 0) - log10Scale);
    if (delta < bestDelta) {
      bestDelta = delta;
      best = i;
    }
  }
  return best;
}

export const SCALE_Z_NEAR = 1.0e-6;
export const SCALE_Z_FAR = 1.0e6;
export const SCALE_LOG_DEPTH_C = 1.0e6;
export const SCALE_LOG_DEPTH_INV_DENOM = 1.0 / Math.log2(SCALE_LOG_DEPTH_C * SCALE_Z_FAR + 1.0);

export const SCALE_BOUNDARY_MACRO = 2.0;
export const SCALE_BOUNDARY_MESO = -2.0;
export const SCALE_BOUNDARY_MICRO = -4.0;
export const SCALE_FEATHER_HALF_WIDTH = 0.5;

/**
 * Round 13 exhibition realms, in spine order: 壹·观澜 (meso stele, S = 0),
 * 贰·潜墨 (micro MPM ink), 叁·测微 (Planck double slit), 肆·窥维 (SO(4)
 * 24-cell) and 伍·巡天 (macro Schwarzschild lensing). Each value is the
 * curated `SCALE_LOG10` the realm flight converges to.
 */
export const EXHIBITION_REALM_LOG10 = Object.freeze([0.0, -3.45, -5.65, 1.75, 4.45] as const);
export const EXHIBITION_REALM_COUNT = EXHIBITION_REALM_LOG10.length;

/** Realm whose curated target is nearest to a continuous log10 scale. */
export function nearestExhibitionRealm(log10Scale: number): number {
  if (!Number.isFinite(log10Scale)) return 0;
  let best = 0;
  let bestDelta = Infinity;
  for (let i = 0; i < EXHIBITION_REALM_COUNT; i += 1) {
    const delta = Math.abs((EXHIBITION_REALM_LOG10[i] ?? 0) - log10Scale);
    if (delta < bestDelta) {
      bestDelta = delta;
      best = i;
    }
  }
  return best;
}

export const So4Shape = Object.freeze({
  TESSERACT: 0,
  CELL_24: 1,
  CLIFFORD_TORUS: 2,
  COMPOSITE: 3,
} as const);
export type So4Shape = (typeof So4Shape)[keyof typeof So4Shape];

export const SO4_UNIFORM_BYTES = 128;
export const SCHWARZSCHILD_UNIFORM_BYTES = 144;
export const STAR_GPU_RECORD_BYTES = 32;
export const GEODESIC_PROBE_RESULT_BYTES = 16;
export const SCALE_UNIFORM_BYTES = 64;

export const SCHWARZSCHILD_RK4_STEPS = 64;
export const SCHWARZSCHILD_CRITICAL_B_OVER_RS = (3.0 * Math.sqrt(3.0)) / 2.0;

export const STAR_BIN_RA_COUNT = 64;
export const STAR_BIN_DEC_COUNT = 32;
export const STAR_BIN_TOTAL = STAR_BIN_RA_COUNT * STAR_BIN_DEC_COUNT;
export const TWENTY_EIGHT_XIU_COUNT = 28;
export const MINIMUM_STAR_CATALOG_COUNT = 280;

export const TROPICAL_YEAR_DAYS = 365.24219;
export const TROPICAL_YEAR_RESIDUAL = TROPICAL_YEAR_DAYS - 365.0;
export const PRECESSION_PERIOD_YEARS = 25_772.0;

export const HUANGJI_YUAN_YEARS = 129_600;
export const HUANGJI_HUI_YEARS = 10_800;
export const HUANGJI_YUN_YEARS = 360;
export const HUANGJI_SHI_YEARS = 30;
export const HUANGJI_EPOCH_YEAR = -67_016;

export const SO4_UNIFORM_LAYOUT = Object.freeze({
  viewport: 0,
  shapeId: 8,
  flags: 12,
  baseAnglesLo: 16,
  baseAnglesHi: 32,
  geomParams: 48,
  cameraPos: 64,
  cameraTarget: 80,
  logDepthParams: 96,
  materialParams: 112,
});

export const SCHWARZSCHILD_UNIFORM_LAYOUT = Object.freeze({
  viewport: 0,
  starCount: 8,
  maxSteps: 12,
  metricParams: 16,
  cameraForward: 32,
  cameraRight: 48,
  cameraUp: 64,
  bhDirAndDist: 80,
  skyParams: 96,
  gridAndLogDepth: 112,
  rk4Params: 128,
});

export const STAR_GPU_RECORD_LAYOUT = Object.freeze({
  dirMag: 0,
  colorMeta: 16,
});

export const GEODESIC_PROBE_RESULT_LAYOUT = Object.freeze({
  impactB: 0,
  deflectionRad: 4,
  minROverRs: 8,
  status: 12,
});

export const SCALE_UNIFORM_LAYOUT = Object.freeze({
  weights: 0,
  scaleParams: 16,
  depthParams: 32,
  couplingParams: 48,
});

export const GeodesicStatus = Object.freeze({
  ESCAPED: 0,
  CAPTURED: 1,
  PHOTON_RING: 2,
} as const);
export type GeodesicStatus = (typeof GeodesicStatus)[keyof typeof GeodesicStatus];

export function encodeLogDepth(z: number, logC = SCALE_LOG_DEPTH_C, zFar = SCALE_Z_FAR): number {
  const clamped = Math.max(0.0, Math.min(zFar, z));
  return Math.log2(logC * clamped + 1.0) / Math.log2(logC * zFar + 1.0);
}

export function decodeLogDepth(d: number, logC = SCALE_LOG_DEPTH_C, zFar = SCALE_Z_FAR): number {
  const clamped = Math.max(0.0, Math.min(1.0, d));
  return (Math.pow(logC * zFar + 1.0, clamped) - 1.0) / logC;
}

export function encodeQ8_8Signed(value: number): number {
  const clamped = Math.max(-128.0, Math.min(127.99609375, value));
  return Math.round(clamped * 256.0) & 0xffff;
}

export function encodeQ4_12Signed(value: number): number {
  const clamped = Math.max(-8.0, Math.min(7.999755859375, value));
  return Math.round(clamped * 4096.0) & 0xffff;
}

// --- Round 06: Micro Continuum (MLS-MPM) & Planck Quantum (2D FFT TDSE) Binary ABI ---

export const MPM_PARTICLE_COUNT = 131_072;
export const MPM_GRID_SIZE = 128;
export const MPM_GRID_CELLS = MPM_GRID_SIZE * MPM_GRID_SIZE;
export const MPM_FIXED_SCALE = 65_536.0;
export const MPM_MASS_STATS_SCALE = 4096.0;
export const MPM_CFL_MAX = 0.45;
export const MPM_BOUNDARY_MARGIN = 3.0;

export const MpmMaterial = Object.freeze({
  PINE_SOOT_INK: 0,
  BRITTLE_STONE: 1,
} as const);
export type MpmMaterial = (typeof MpmMaterial)[keyof typeof MpmMaterial];

export const MPM_PARTICLE_BYTES = 64;
export const MPM_GRID_ATOMIC_BYTES = 32;
export const MPM_GRID_CELL_BYTES = 32;
export const MPM_UNIFORM_BYTES = 128;
export const MPM_STATS_BYTES = 32;

export const TDSE_GRID_SIZE = 256;
export const TDSE_GRID_CELLS = TDSE_GRID_SIZE * TDSE_GRID_SIZE;
export const TDSE_FFT_STAGES = 8;
export const TDSE_FFT_AXIS_SCALE = 0.0625; // exact 1/16 = 2^-4 per 1D axis => 1/256 per 2D FFT
export const TDSE_MASS_DEFAULT = 0.5;
export const TDSE_HBAR_MIN = 0.03125;
export const TDSE_HBAR_MAX = 4.0;
export const TDSE_MAX_PHASE_RAD = 1.65;

export const TDSE_UNIFORM_BYTES = 128;
export const FFT_UNIFORM_BYTES = 32;
export const TDSE_COLLAPSE_STATE_BYTES = 32;

export const MPM_PARTICLE_LAYOUT = Object.freeze({
  posVel: 0,
  cMat: 16,
  fMat: 32,
  mass: 48,
  vol0: 52,
  damage: 56,
  matId: 60,
});

export const MPM_GRID_ATOMIC_LAYOUT = Object.freeze({
  massFp: 0,
  pxFp: 4,
  pyFp: 8,
  stressDxFp: 12,
  stressDyFp: 16,
  mat1MassFp: 20,
  damageMassFp: 24,
  inkShearFp: 28,
});

export const MPM_GRID_CELL_LAYOUT = Object.freeze({
  velMass: 0,
  stressMat: 16,
});

export const MPM_UNIFORM_LAYOUT = Object.freeze({
  gridParticle: 0,
  timeGravity: 16,
  inkParams: 32,
  inkCross: 48,
  stoneParams: 64,
  fractureParams: 80,
  impulseParams: 96,
  boundsScale: 112,
});

export const MPM_STATS_LAYOUT = Object.freeze({
  nanCount: 0,
  oobCount: 4,
  maxSpeedFp: 8,
  activeCount: 12,
  fracturedCount: 16,
  particleMassFp: 20,
  gridMassFp: 24,
  inkShearMaxFp: 28,
});

export const TDSE_UNIFORM_LAYOUT = Object.freeze({
  gridMeta: 0,
  physParams: 16,
  barrierParams: 32,
  collapseTarget: 48,
  bornRandom: 64,
  opticsSize: 80,
  rdParams: 96,
  reserved: 112,
});

export const FFT_UNIFORM_LAYOUT = Object.freeze({
  gridSize: 0,
  flags: 4,
  dirSign: 8,
  invScale: 12,
  pad: 16,
});

export const TDSE_COLLAPSE_STATE_LAYOUT = Object.freeze({
  x0: 0,
  y0: 4,
  regionProb: 8,
  totalNorm: 12,
  invSqrtNorm: 16,
  nanCount: 20,
  collapseSeq: 24,
  reserved: 28,
});

import { describe, expect, it } from "vitest";
import {
  FFT_UNIFORM_BYTES,
  FFT_UNIFORM_LAYOUT,
  GEODESIC_PROBE_RESULT_BYTES,
  GEODESIC_PROBE_RESULT_LAYOUT,
  HUANGJI_EPOCH_YEAR,
  HUANGJI_HUI_YEARS,
  HUANGJI_SHI_YEARS,
  HUANGJI_YUAN_YEARS,
  HUANGJI_YUN_YEARS,
  MPM_FIXED_SCALE,
  MPM_GRID_ATOMIC_BYTES,
  MPM_GRID_ATOMIC_LAYOUT,
  MPM_GRID_CELLS,
  MPM_GRID_CELL_BYTES,
  MPM_GRID_CELL_LAYOUT,
  MPM_GRID_SIZE,
  MPM_PARTICLE_BYTES,
  MPM_PARTICLE_COUNT,
  MPM_PARTICLE_LAYOUT,
  MPM_STATS_BYTES,
  MPM_STATS_LAYOUT,
  MPM_UNIFORM_BYTES,
  MPM_UNIFORM_LAYOUT,
  SCALE_UNIFORM_BYTES,
  SCALE_UNIFORM_LAYOUT,
  SCALE_Z_FAR,
  SCALE_Z_NEAR,
  SCHWARZSCHILD_CRITICAL_B_OVER_RS,
  SCHWARZSCHILD_RK4_STEPS,
  SCHWARZSCHILD_UNIFORM_BYTES,
  SCHWARZSCHILD_UNIFORM_LAYOUT,
  SO4_UNIFORM_BYTES,
  SO4_UNIFORM_LAYOUT,
  STAR_BIN_DEC_COUNT,
  STAR_BIN_RA_COUNT,
  STAR_BIN_TOTAL,
  STAR_GPU_RECORD_BYTES,
  STAR_GPU_RECORD_LAYOUT,
  TDSE_COLLAPSE_STATE_BYTES,
  TDSE_COLLAPSE_STATE_LAYOUT,
  TDSE_FFT_AXIS_SCALE,
  TDSE_FFT_STAGES,
  TDSE_GRID_CELLS,
  TDSE_GRID_SIZE,
  TDSE_UNIFORM_BYTES,
  TDSE_UNIFORM_LAYOUT,
  TROPICAL_YEAR_DAYS,
  TROPICAL_YEAR_RESIDUAL,
  decodeLogDepth,
  encodeLogDepth,
  encodeQ4_12Signed,
  encodeQ8_8Signed,
  q4_12ToFloat,
  q8_8ToFloat,
} from "../src/index.ts";

describe("Macro & 4D GPU physics binary ABI", () => {
  it("enforces 16-byte alignment and exact byte offsets across all structs", () => {
    for (const bytes of [
      SO4_UNIFORM_BYTES,
      SCHWARZSCHILD_UNIFORM_BYTES,
      STAR_GPU_RECORD_BYTES,
      GEODESIC_PROBE_RESULT_BYTES,
      SCALE_UNIFORM_BYTES,
    ]) {
      expect(bytes % 16).toBe(0);
    }

    expect(SO4_UNIFORM_BYTES).toBe(128);
    expect(SO4_UNIFORM_LAYOUT.viewport).toBe(0);
    expect(SO4_UNIFORM_LAYOUT.shapeId).toBe(8);
    expect(SO4_UNIFORM_LAYOUT.flags).toBe(12);
    expect(SO4_UNIFORM_LAYOUT.baseAnglesLo).toBe(16);
    expect(SO4_UNIFORM_LAYOUT.baseAnglesHi).toBe(32);
    expect(SO4_UNIFORM_LAYOUT.geomParams).toBe(48);
    expect(SO4_UNIFORM_LAYOUT.cameraPos).toBe(64);
    expect(SO4_UNIFORM_LAYOUT.cameraTarget).toBe(80);
    expect(SO4_UNIFORM_LAYOUT.logDepthParams).toBe(96);
    expect(SO4_UNIFORM_LAYOUT.materialParams).toBe(112);

    expect(SCHWARZSCHILD_UNIFORM_BYTES).toBe(144);
    expect(SCHWARZSCHILD_UNIFORM_LAYOUT.viewport).toBe(0);
    expect(SCHWARZSCHILD_UNIFORM_LAYOUT.starCount).toBe(8);
    expect(SCHWARZSCHILD_UNIFORM_LAYOUT.maxSteps).toBe(12);
    expect(SCHWARZSCHILD_UNIFORM_LAYOUT.metricParams).toBe(16);
    expect(SCHWARZSCHILD_UNIFORM_LAYOUT.bhDirAndDist).toBe(80);
    expect(SCHWARZSCHILD_UNIFORM_LAYOUT.rk4Params).toBe(128);

    expect(STAR_GPU_RECORD_BYTES).toBe(32);
    expect(STAR_GPU_RECORD_LAYOUT.dirMag).toBe(0);
    expect(STAR_GPU_RECORD_LAYOUT.colorMeta).toBe(16);

    expect(GEODESIC_PROBE_RESULT_BYTES).toBe(16);
    expect(GEODESIC_PROBE_RESULT_LAYOUT.impactB).toBe(0);
    expect(GEODESIC_PROBE_RESULT_LAYOUT.deflectionRad).toBe(4);
    expect(GEODESIC_PROBE_RESULT_LAYOUT.minROverRs).toBe(8);
    expect(GEODESIC_PROBE_RESULT_LAYOUT.status).toBe(12);

    expect(SCALE_UNIFORM_BYTES).toBe(64);
    expect(SCALE_UNIFORM_LAYOUT.weights).toBe(0);
    expect(SCALE_UNIFORM_LAYOUT.scaleParams).toBe(16);
    expect(SCALE_UNIFORM_LAYOUT.depthParams).toBe(32);
    expect(SCALE_UNIFORM_LAYOUT.couplingParams).toBe(48);
  });

  it("matches exact relativistic, astronomical, and Huangji Jingshi constants", () => {
    expect(SCHWARZSCHILD_RK4_STEPS).toBe(64);
    expect(SCHWARZSCHILD_CRITICAL_B_OVER_RS).toBeCloseTo(2.598076211353316, 12);
    expect(STAR_BIN_TOTAL).toBe(STAR_BIN_RA_COUNT * STAR_BIN_DEC_COUNT);
    expect(TROPICAL_YEAR_RESIDUAL).toBeCloseTo(TROPICAL_YEAR_DAYS - 365, 10);
    expect(HUANGJI_YUAN_YEARS).toBe(12 * HUANGJI_HUI_YEARS);
    expect(HUANGJI_HUI_YEARS).toBe(30 * HUANGJI_YUN_YEARS);
    expect(HUANGJI_YUN_YEARS).toBe(12 * HUANGJI_SHI_YEARS);
    expect(((HUANGJI_EPOCH_YEAR - 4) % 60 + 60) % 60).toBe(0);
  });

  it("round-trips logarithmic depth over 12 orders of magnitude and fixed-point MMIO codecs", () => {
    let prev = -1;
    for (let exp = -6; exp <= 6; exp += 0.5) {
      const z = Math.pow(10, exp);
      const encoded = encodeLogDepth(z);
      expect(encoded).toBeGreaterThan(prev);
      expect(encoded).toBeGreaterThan(0);
      expect(encoded).toBeLessThanOrEqual(1);
      const decoded = decodeLogDepth(encoded);
      expect(Math.abs(decoded - z) / z).toBeLessThan(1e-6);
      prev = encoded;
    }
    expect(encodeLogDepth(SCALE_Z_NEAR)).toBeGreaterThan(0);
    expect(encodeLogDepth(SCALE_Z_FAR)).toBeCloseTo(1.0, 12);

    expect(q8_8ToFloat(encodeQ8_8Signed(-6.0))).toBeCloseTo(-6.0, 5);
    expect(q8_8ToFloat(encodeQ8_8Signed(3.25))).toBeCloseTo(3.25, 5);
    expect(q4_12ToFloat(encodeQ4_12Signed(-1.5))).toBeCloseTo(-1.5, 4);
    expect(q4_12ToFloat(encodeQ4_12Signed(2.75))).toBeCloseTo(2.75, 4);
  });

  it("enforces 16-byte alignment and exact byte offsets for Round 06 MLS-MPM & TDSE ABI", () => {
    for (const bytes of [
      MPM_PARTICLE_BYTES,
      MPM_GRID_ATOMIC_BYTES,
      MPM_GRID_CELL_BYTES,
      MPM_UNIFORM_BYTES,
      MPM_STATS_BYTES,
      TDSE_UNIFORM_BYTES,
      FFT_UNIFORM_BYTES,
      TDSE_COLLAPSE_STATE_BYTES,
    ]) {
      expect(bytes % 16).toBe(0);
    }

    expect(MPM_PARTICLE_COUNT).toBe(131_072);
    expect(MPM_GRID_SIZE).toBe(128);
    expect(MPM_GRID_CELLS).toBe(16_384);
    expect(MPM_FIXED_SCALE).toBe(65_536.0);

    expect(MPM_PARTICLE_BYTES).toBe(64);
    expect(MPM_PARTICLE_LAYOUT.posVel).toBe(0);
    expect(MPM_PARTICLE_LAYOUT.cMat).toBe(16);
    expect(MPM_PARTICLE_LAYOUT.fMat).toBe(32);
    expect(MPM_PARTICLE_LAYOUT.mass).toBe(48);
    expect(MPM_PARTICLE_LAYOUT.vol0).toBe(52);
    expect(MPM_PARTICLE_LAYOUT.damage).toBe(56);
    expect(MPM_PARTICLE_LAYOUT.matId).toBe(60);

    expect(MPM_GRID_ATOMIC_BYTES).toBe(32);
    expect(MPM_GRID_ATOMIC_LAYOUT.massFp).toBe(0);
    expect(MPM_GRID_ATOMIC_LAYOUT.inkShearFp).toBe(28);
    expect(MPM_GRID_CELL_BYTES).toBe(32);
    expect(MPM_GRID_CELL_LAYOUT.velMass).toBe(0);
    expect(MPM_GRID_CELL_LAYOUT.stressMat).toBe(16);
    expect(MPM_UNIFORM_BYTES).toBe(128);
    expect(MPM_UNIFORM_LAYOUT.boundsScale).toBe(112);
    expect(MPM_STATS_BYTES).toBe(32);
    expect(MPM_STATS_LAYOUT.gridMassFp).toBe(24);

    expect(TDSE_GRID_SIZE).toBe(256);
    expect(TDSE_GRID_CELLS).toBe(65_536);
    expect(TDSE_FFT_STAGES).toBe(8);
    expect(TDSE_FFT_AXIS_SCALE * TDSE_FFT_AXIS_SCALE).toBe(1 / 256);
    expect(TDSE_UNIFORM_BYTES).toBe(128);
    expect(TDSE_UNIFORM_LAYOUT.reserved).toBe(112);
    expect(FFT_UNIFORM_BYTES).toBe(32);
    expect(FFT_UNIFORM_LAYOUT.invScale).toBe(12);
    expect(TDSE_COLLAPSE_STATE_BYTES).toBe(32);
    expect(TDSE_COLLAPSE_STATE_LAYOUT.nanCount).toBe(20);
  });
});

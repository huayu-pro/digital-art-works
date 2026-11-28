import { describe, expect, it } from "vitest";
import {
  ADDRESS_SPACE_WORDS,
  MPM_FIXED_SCALE,
  MPM_PARTICLE_COUNT,
  Pcg64,
  TDSE_GRID_SIZE,
  TDSE_HBAR_MAX,
  TDSE_HBAR_MIN,
  TIANYUAN_SEED,
  screenToAddress,
} from "@tianyuan/shared-abi";
import {
  analyzeInterferenceFringes,
  buildDualMaterialParticles,
  buildFftTwiddleTable256,
  buildGaussianWavepacket256,
  decodeTdseHbarMmio,
  fixedPointStencilMass,
  guardMpmDt,
  guardTdseDt,
  stockhamFft256Ref,
  svd2x2Ref,
  writeDoubleSlitAsciiBarrier,
} from "../src/continuumQuantumMath.ts";

function mul2x2(
  a: readonly [number, number, number, number],
  b: readonly [number, number, number, number],
): readonly [number, number, number, number] {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
  ];
}

function transpose2x2(
  m: readonly [number, number, number, number],
): readonly [number, number, number, number] {
  return [m[0], m[2], m[1], m[3]];
}

function det2x2(m: readonly [number, number, number, number]): number {
  return m[0] * m[3] - m[2] * m[1];
}

describe("Round 06 Continuum (MLS-MPM) & Quantum (2D Stockham FFT TDSE) math kernels", () => {
  it("computes exact analytical 2x2 SVD across rotations, shears, stretches, reflections, and singular matrices", () => {
    const cases: readonly (readonly [number, number, number, number])[] = [
      [1, 0, 0, 1],
      [-1, 0, 0, -1],
      [0, 1, -1, 0],
      [2.3, 0.7, -1.4, 0.9],
      [1.8, -2.1, 0.5, 1.3],
      [0.4, 0.9, 0.9, 0.4],
      [1.0, 0.0, 0.0, -1.0],
      [0.0, 0.0, 0.0, 0.0],
      [1e-6, 2.5, -1.7, 0.3],
    ];

    const rng = new Pcg64(TIANYUAN_SEED);
    const allCases = [...cases];
    for (let i = 0; i < 64; i += 1) {
      allCases.push([
        (rng.nextF64() - 0.5) * 4.0,
        (rng.nextF64() - 0.5) * 4.0,
        (rng.nextF64() - 0.5) * 4.0,
        (rng.nextF64() - 0.5) * 4.0,
      ]);
    }

    for (const f of allCases) {
      const svd = svd2x2Ref(f[0], f[1], f[2], f[3]);
      // U and V are exact proper rotations in SO(2)
      expect(det2x2(svd.u)).toBeCloseTo(1.0, 10);
      expect(det2x2(svd.v)).toBeCloseTo(1.0, 10);
      expect(det2x2(svd.r)).toBeCloseTo(1.0, 10);
      expect(svd.sigma[0]).toBeGreaterThanOrEqual(svd.sigma[1] - 1e-12);

      // Reconstruction U * diag(sigma) * V^T === F
      const us: readonly [number, number, number, number] = [
        svd.u[0] * svd.sigma[0],
        svd.u[1] * svd.sigma[0],
        svd.u[2] * svd.sigma[1],
        svd.u[3] * svd.sigma[1],
      ];
      const recon = mul2x2(us, transpose2x2(svd.v));
      const frobErr = Math.hypot(
        recon[0] - f[0],
        recon[1] - f[1],
        recon[2] - f[2],
        recon[3] - f[3],
      );
      expect(frobErr).toBeLessThan(1e-10);
      expect(svd.sigma[0] * svd.sigma[1]).toBeCloseTo(det2x2(f), 10);
    }
  });

  it("matches exact 256-point DFT and preserves Parseval L2 norm in Stockham Radix-2 FFT", () => {
    const n = TDSE_GRID_SIZE;
    const rng = new Pcg64(TIANYUAN_SEED ^ 0x99n);
    const input = new Float32Array(n * 2);
    let inEnergy = 0;
    for (let i = 0; i < n; i += 1) {
      const re = (rng.nextF64() - 0.5) * 2.0;
      const im = (rng.nextF64() - 0.5) * 2.0;
      input[i * 2] = re;
      input[i * 2 + 1] = im;
      inEnergy += re * re + im * im;
    }

    const twiddle = buildFftTwiddleTable256();
    const fwd = stockhamFft256Ref(input, false, 1 / 16, twiddle);

    // Spot-check against direct naive O(N^2) DFT on 16 frequencies
    let fwdEnergy = 0;
    for (let k = 0; k < n; k += 1) {
      const fr = fwd[k * 2] ?? 0;
      const fi = fwd[k * 2 + 1] ?? 0;
      fwdEnergy += fr * fr + fi * fi;
      if (k % 16 === 0) {
        let dr = 0;
        let di = 0;
        for (let j = 0; j < n; j += 1) {
          const angle = (-2.0 * Math.PI * k * j) / n;
          const c = Math.cos(angle);
          const s = Math.sin(angle);
          const xr = input[j * 2] ?? 0;
          const xi = input[j * 2 + 1] ?? 0;
          dr += xr * c - xi * s;
          di += xr * s + xi * c;
        }
        expect(Math.hypot(fr - dr / 16, fi - di / 16)).toBeLessThan(2e-5);
      }
    }
    expect(Math.abs(fwdEnergy - inEnergy) / inEnergy).toBeLessThan(1e-5);

    // Exact round-trip inverse FFT
    const inv = stockhamFft256Ref(fwd, true, 1 / 16, twiddle);
    let maxRoundtripErr = 0;
    for (let i = 0; i < n * 2; i += 1) {
      maxRoundtripErr = Math.max(maxRoundtripErr, Math.abs((inv[i] ?? 0) - (input[i] ?? 0)));
    }
    expect(maxRoundtripErr).toBeLessThan(2e-6);
  });

  it("conserves fixed-point P2G stencil mass identically at FIXED_SCALE = 65536", () => {
    const rng = new Pcg64(TIANYUAN_SEED ^ 0x1234n);
    for (let i = 0; i < 1000; i += 1) {
      const fx = 0.5 + rng.nextF64();
      const fy = 0.5 + rng.nextF64();
      const mass = i % 2 === 0 ? 0.5 : 0.75;
      const stencil = fixedPointStencilMass(fx, fy, mass);
      let sum = 0;
      for (let k = 0; k < 9; k += 1) {
        sum += stencil[k] ?? 0;
        expect(stencil[k]).toBeGreaterThanOrEqual(0);
      }
      expect(sum).toBe(Math.round(mass * MPM_FIXED_SCALE));
    }
  });

  it("enforces MLS-MPM CFL guard and TDSE phase-CFL / MMIO 0x2009 decoding bounds", () => {
    const dtNormal = guardMpmDt(0.01, 10.0);
    const dtFast = guardMpmDt(0.05, 120.0);
    expect(dtNormal).toBeGreaterThan(0);
    expect(dtFast).toBeLessThanOrEqual(0.45 / 120.0 + 1e-9);

    expect(decodeTdseHbarMmio(64)).toBeCloseTo(0.25, 6);
    expect(decodeTdseHbarMmio(0)).toBeCloseTo(0.25, 6);
    expect(decodeTdseHbarMmio(1)).toBeGreaterThanOrEqual(TDSE_HBAR_MIN);
    expect(decodeTdseHbarMmio(0x7fff)).toBeLessThanOrEqual(TDSE_HBAR_MAX);

    const tdseSafe = guardTdseDt(1.0, 2.0, 0.5, 10.0);
    expect((2.0 * 2.0 * Math.PI * Math.PI * tdseSafe) / 1.0).toBeLessThanOrEqual(1.66);
    expect((10.0 * tdseSafe) / 4.0).toBeLessThanOrEqual(1.66);
  });

  it("initializes 131,072 dual-material particles, normalized wavepacket, and double-slit ASCII walls", () => {
    const init = buildDualMaterialParticles();
    expect(init.particleCount).toBe(MPM_PARTICLE_COUNT);
    expect(init.inkCount).toBe(65_536);
    expect(init.stoneCount).toBe(65_536);
    expect(init.totalMass).toBeCloseTo(65_536 * 0.5 + 65_536 * 0.75, 6);

    const psi = buildGaussianWavepacket256();
    let norm = 0;
    for (let i = 0; i < psi.length; i += 2) {
      const r = psi[i] ?? 0;
      const im = psi[i + 1] ?? 0;
      norm += r * r + im * im;
    }
    expect(Math.abs(norm - 1.0)).toBeLessThan(1e-6);

    const ram = new Uint16Array(ADDRESS_SPACE_WORDS);
    writeDoubleSlitAsciiBarrier(ram);
    // Solid wall present at x=115, vm_y=50; open slits at vm_y=65 and vm_y=78
    expect((ram[screenToAddress(115, 50)] ?? 0) & 0xff).toBe(255);
    expect((ram[screenToAddress(115, 65)] ?? 0) & 0xff).toBe(0);
    expect((ram[screenToAddress(115, 78)] ?? 0) & 0xff).toBe(0);

    // Interference fringe detector sanity check on synthetic cos^2 interference envelope
    const synth = new Float32Array(256);
    for (let y = 0; y < 256; y += 1) {
      const dy = y - 144;
      const env = Math.exp(-(dy * dy) / (2 * 38 * 38));
      const c = Math.cos((Math.PI * dy) / 24);
      synth[y] = env * c * c;
    }
    const analysis = analyzeInterferenceFringes(synth);
    expect(analysis.peakPositions.length).toBeGreaterThanOrEqual(3);
    expect(analysis.visibility).toBeGreaterThan(0.8);
  });
});

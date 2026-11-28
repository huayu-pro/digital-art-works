import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { FdtdWasmExports } from "../../audio-fdtd/src/fdtdWorklet.ts";
import {
  KooimaHeadTracker,
  MicFdtdInjector,
  MicFeedbackSuppressor,
  Vec3OneEuroFilter,
  computeKooimaProjection,
  type Vec3,
} from "../src/index.ts";

const wasmPath = fileURLToPath(new URL("../../audio-fdtd/pkg/audio_fdtd.wasm", import.meta.url));
const wasmBytes = readFileSync(wasmPath);

function transformPoint(m: Float32Array, p: Vec3): Vec3 {
  const x = m[0]! * p.x + m[4]! * p.y + m[8]! * p.z + m[12]!;
  const y = m[1]! * p.x + m[5]! * p.y + m[9]! * p.z + m[13]!;
  const z = m[2]! * p.x + m[6]! * p.y + m[10]! * p.z + m[14]!;
  const w = m[3]! * p.x + m[7]! * p.y + m[11]! * p.z + m[15]!;
  return { x: x / w, y: y / w, z: z / w };
}

describe("perception: Kooima Off-Axis Projection, One-Euro Filter & Anti-Howling Mic-FDTD", () => {
  it("never auto-requests camera or microphone and degrades silently without user gesture or hardware", async () => {
    const tracker = new KooimaHeadTracker();
    const mic = new MicFdtdInjector();
    expect(tracker.currentStatus).toBe("idle");
    expect(mic.currentStatus).toBe("idle");

    expect(await tracker.enable({ userGesture: false })).toBe("degraded");
    expect(await mic.enable({ userGesture: false })).toBe("degraded");
    // In Node (no navigator.mediaDevices), even with userGesture: true it degrades silently
    expect(await tracker.enable({ userGesture: true })).toBe("degraded");
    expect(await mic.enable({ userGesture: true })).toBe("degraded");
  });

  it("One-Euro Filter (minCutoff=1.0, beta=0.05) damps static jitter while tracking fast motion", () => {
    const filter = new Vec3OneEuroFilter({ minCutoff: 1.0, beta: 0.05 });
    const pos = new Float32Array(3);
    const vel = new Float32Array(3);

    // Static jitter around 0.1
    let maxDev = 0;
    for (let i = 0; i < 60; i += 1) {
      const jitter = (i % 2 === 0 ? 1 : -1) * 0.015;
      filter.filterInto(0.1 + jitter, -0.05 + jitter, 0.6, i / 30, pos, vel);
      if (i > 15) {
        maxDev = Math.max(maxDev, Math.abs(pos[0]! - 0.1));
      }
    }
    expect(maxDev).toBeLessThan(0.004);

    // Rapid step to 0.35 -> beta=0.05 raises cutoff and tracks cleanly
    for (let i = 60; i < 90; i += 1) {
      filter.filterInto(0.35, -0.05, 0.6, i / 30, pos, vel);
    }
    expect(pos[0]!).toBeGreaterThan(0.32);
  });

  it("Robert Kooima generalized off-axis perspective maps screen corners to exact NDC for arbitrary eye poses", () => {
    const screen = {
      pa: { x: -0.32, y: -0.18, z: 0 },
      pb: { x: 0.32, y: -0.18, z: 0 },
      pc: { x: -0.32, y: 0.18, z: 0 },
    };
    const eyes: Vec3[] = [
      { x: 0, y: 0, z: 0.6 },
      { x: 0.22, y: 0.11, z: 0.48 },
      { x: -0.25, y: -0.09, z: 0.72 },
    ];

    for (const eye of eyes) {
      const res = computeKooimaProjection(screen, eye, 0.05, 50.0, true);
      const ndcA = transformPoint(res.matrix, screen.pa);
      const ndcB = transformPoint(res.matrix, screen.pb);
      const ndcC = transformPoint(res.matrix, screen.pc);
      expect(ndcA.x).toBeCloseTo(-1, 4);
      expect(ndcA.y).toBeCloseTo(-1, 4);
      expect(ndcB.x).toBeCloseTo(1, 4);
      expect(ndcB.y).toBeCloseTo(-1, 4);
      expect(ndcC.x).toBeCloseTo(-1, 4);
      expect(ndcC.y).toBeCloseTo(1, 4);
    }
  });

  it("MicFeedbackSuppressor suppresses howling via adaptive notch, cuts sub-120Hz rumble, and hard-bounds output", () => {
    const sr = 48_000;
    const sup = new MicFeedbackSuppressor({ sampleRate: sr, highPassHz: 120, maxOutputAmplitude: 0.35 });
    const inBuf = new Float32Array(256);
    const outBuf = new Float32Array(256);

    // 1. Sub-120Hz (35Hz) rumble attenuation
    let lowEnergy = 0;
    for (let blk = 0; blk < 12; blk += 1) {
      for (let i = 0; i < 256; i += 1) {
        const t = (blk * 256 + i) / sr;
        inBuf[i] = 0.2 * Math.sin(2 * Math.PI * 35 * t);
      }
      const rms = sup.processBlock(inBuf, outBuf);
      if (blk >= 8) lowEnergy += rms;
    }
    expect(lowEnergy / 4).toBeLessThan(0.03);

    // 2. Narrowband 1500Hz howling detection -> auto-notch suppresses energy > 15 dB
    const supHowl = new MicFeedbackSuppressor({ sampleRate: sr, maxOutputAmplitude: 0.35 });
    let preRms = 0;
    let postRms = 0;
    for (let blk = 0; blk < 30; blk += 1) {
      for (let i = 0; i < 256; i += 1) {
        const t = (blk * 256 + i) / sr;
        inBuf[i] = 0.22 * Math.sin(2 * Math.PI * 1500 * t);
      }
      const rms = supHowl.processBlock(inBuf, outBuf);
      if (blk === 2) preRms = rms;
      if (blk >= 25) postRms = rms;
    }
    expect(supHowl.activeNotchFrequencies.length).toBeGreaterThanOrEqual(1);
    const attenDb = 20 * Math.log10(Math.max(1e-6, postRms) / Math.max(1e-6, preRms));
    expect(attenDb).toBeLessThan(-15);

    // 3. Extreme overload clamping
    inBuf.fill(100.0);
    supHowl.processBlock(inBuf, outBuf);
    for (let i = 0; i < 256; i += 1) {
      expect(Math.abs(outBuf[i]!)).toBeLessThanOrEqual(0.3501);
    }
  });

  it("MicFdtdInjector injects conditioned PCM into real WASM 2D FDTD and excites corridor wave energy", async () => {
    const mod = await WebAssembly.compile(wasmBytes);
    const inst = await WebAssembly.instantiate(mod, {});
    const wasm = inst.exports as unknown as FdtdWasmExports;
    wasm.fdtd_init(48_000);

    const mic = new MicFdtdInjector({ sourceX: 80, sourceY: 40 });
    const pcm = new Float32Array(256);
    for (let i = 0; i < 256; i += 1) {
      pcm[i] = 0.25 * Math.sin((2 * Math.PI * 440 * i) / 48_000);
    }

    for (let b = 0; b < 8; b += 1) {
      mic.pushSyntheticPcm(pcm, (s, x, y) => wasm.fdtd_push_external_pcm(s, x, y));
      for (let step = 0; step < 64; step += 1) {
        wasm.fdtd_step_once();
      }
    }
    const pNearby = Math.abs(wasm.fdtd_sample_bilinear(84, 40));
    expect(pNearby).toBeGreaterThan(1e-4);
    expect(mic.rmsU16).toBeGreaterThan(0);
    mic.disable();
  });
});

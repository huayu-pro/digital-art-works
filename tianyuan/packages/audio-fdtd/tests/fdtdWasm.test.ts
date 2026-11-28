import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  AcousticInstrument,
  FDTD_AUDIO_BLOCK_FRAMES,
  FDTD_CFL_MAX,
  FDTD_GRID_CELLS,
  FDTD_PREVIEW_CELLS,
  MMIO,
  packAcousticControl,
  packAcousticPosition,
  packSpatialWallWord,
  SpatialMaterial,
} from "@tianyuan/shared-abi";
import { AcousticEngine, FdtdWorkletKernel } from "../src/index.ts";

const wasmPath = fileURLToPath(new URL("../pkg/audio_fdtd.wasm", import.meta.url));
const wasmBytes = readFileSync(wasmPath);

async function createKernelPair(sampleRate = 48_000): Promise<{
  engine: AcousticEngine;
  kernel: FdtdWorkletKernel;
  wasmModule: WebAssembly.Module;
}> {
  const wasmModule = await WebAssembly.compile(wasmBytes);
  const engine = AcousticEngine.createHeadless();
  const kernel = await FdtdWorkletKernel.instantiate(
    wasmModule,
    engine.ringBuffer,
    engine.telemetryBuffer,
    sampleRate,
    engine.pcmBuffer,
  );
  return { engine, kernel, wasmModule };
}

describe("audio-fdtd pure WASM SIMD128 binary & worklet kernel", () => {
  it("compiles with zero host imports and emits SIMD128 (0xfd) instructions", async () => {
    const mod = await WebAssembly.compile(wasmBytes);
    expect(WebAssembly.Module.imports(mod)).toEqual([]);
    // Verify WASM binary contains SIMD prefix 0xfd inside code section.
    let simdOpcodes = 0;
    for (let i = 0; i < wasmBytes.length; i += 1) {
      if (wasmBytes[i] === 0xfd) simdOpcodes += 1;
    }
    expect(simdOpcodes).toBeGreaterThan(20);
  });

  it("produces Guanzi Sanfen Sunyi frequencies with exact 1.500000 fifth", async () => {
    const { engine, kernel } = await createKernelPair();
    const freqs = kernel.readLu12Frequencies();
    expect(freqs).toHaveLength(60);
    expect(freqs[0]).toBeCloseTo(261.6256, 6);
    for (let oct = 0; oct < 5; oct += 1) {
      const huangzhong = freqs[oct * 12]!;
      const linzhong = freqs[oct * 12 + 7]!;
      expect(Math.abs(linzhong / huangzhong - 1.5)).toBeLessThan(1e-6);
    }
    expect(engine.getLu12Frequency(7, 0) / engine.getLu12Frequency(0, 0)).toBeCloseTo(
      1.5,
      6,
    );
  });

  it("bridges TIANYUAN-16 MMIO + walls through SPSC ring, renders bounded stereo PCM, and publishes 60Hz seqlock field", async () => {
    const { engine, kernel } = await createKernelPair(48_000);
    const ram = new Uint16Array(32_768);
    ram[MMIO.FDTD_WAVE_C] = 0xffff; // extreme overspeed -> clamped strictly to 0.6929
    ram[MMIO.FDTD_DAMPING] = 12;

    // Courtyard north & south walls in 0x3000..0x5FFF
    const wallWord = packSpatialWallWord(220, SpatialMaterial.PINE_SOOT_INK, false, 0);
    for (let x = 64; x <= 191; x += 1) {
      ram[0x3000 + (54 - 48) * 256 + x] = wallWord;
      ram[0x3000 + (82 - 48) * 256 + x] = wallWord;
    }
    // Trigger Guqin note on channel 0
    ram[MMIO.ACOUSTIC_EXCITATION_START] = packAcousticControl(
      AcousticInstrument.GUQIN_PLUCK,
      0,
      1,
      1,
      3,
    );
    ram[MMIO.ACOUSTIC_EXCITATION_START + 1] = packAcousticPosition(120, 68);

    engine.syncFromVm(ram);
    engine.setEars(72, 42, 88, 42);

    const outL = new Float32Array(FDTD_AUDIO_BLOCK_FRAMES);
    const outR = new Float32Array(FDTD_AUDIO_BLOCK_FRAMES);
    let maxAbs = 0;
    for (let block = 0; block < 24; block += 1) {
      kernel.processBlock(outL, outR);
      for (let i = 0; i < FDTD_AUDIO_BLOCK_FRAMES; i += 1) {
        const l = outL[i]!;
        const r = outR[i]!;
        expect(Number.isFinite(l)).toBe(true);
        expect(Number.isFinite(r)).toBe(true);
        expect(Math.abs(l)).toBeLessThan(1.0);
        expect(Math.abs(r)).toBeLessThan(1.0);
        maxAbs = Math.max(maxAbs, Math.abs(l), Math.abs(r));
      }
    }
    expect(maxAbs).toBeGreaterThan(0.005);

    const field = new Float32Array(FDTD_PREVIEW_CELLS);
    const telemetry = engine.readSnapshot(field);
    expect(telemetry.ready).toBe(true);
    expect(telemetry.blockCount).toBe(24);
    expect(telemetry.effectiveLambda).toBeCloseTo(FDTD_CFL_MAX, 4);
    let fieldEnergy = 0;
    for (let i = 0; i < field.length; i += 1) {
      fieldEnergy += field[i]! * field[i]!;
    }
    expect(fieldEnergy).toBeGreaterThan(0.01);
    expect(engine.getCommittedWalls().length).toBe(FDTD_GRID_CELLS);
    const pcmMono = new Float32Array(FDTD_AUDIO_BLOCK_FRAMES);
    const readFrames = engine.readPcmBlock(pcmMono);
    expect(readFrames).toBe(FDTD_AUDIO_BLOCK_FRAMES);
    expect(pcmMono.some((v) => Math.abs(v) > 1e-4)).toBe(true);
  });

  it("computes a 128-sample WASM SIMD128 FDTD block in strictly under 1.8 ms", async () => {
    const { engine, kernel } = await createKernelPair(48_000);
    // Add walls so both open-row and boundary-row SIMD loops run.
    for (let x = 40; x <= 120; x += 1) {
      engine.setWallCell(x, 33, 1.0);
      engine.setWallCell(x, 51, 1.0);
    }
    engine.triggerNote(AcousticInstrument.BIANZHONG_ZHENGGU, 7, 2, 70, 42, 3, 0);

    const outL = new Float32Array(FDTD_AUDIO_BLOCK_FRAMES);
    const outR = new Float32Array(FDTD_AUDIO_BLOCK_FRAMES);

    // Warm up JIT / TurboFan Liftoff->TurboFan tier-up
    for (let i = 0; i < 48; i += 1) {
      kernel.processBlock(outL, outR);
    }

    const timings: number[] = [];
    for (let i = 0; i < 128; i += 1) {
      const t0 = performance.now();
      kernel.processBlock(outL, outR);
      timings.push(performance.now() - t0);
    }
    timings.sort((a, b) => a - b);
    const medianMs = timings[Math.floor(timings.length * 0.5)] ?? 999;
    const p95Ms = timings[Math.floor(timings.length * 0.95)] ?? 999;
    console.info(
      `[bench] WASM SIMD128 128-sample FDTD block: median=${medianMs.toFixed(4)} ms, p95=${p95Ms.toFixed(4)} ms`,
    );
    expect(medianMs).toBeLessThan(1.8);
  });
});

import {
  ACOUSTIC_PROBE_COUNT,
  ACOUSTIC_PROBE_Y,
  ACOUSTIC_PRESSURE_PIXELS,
  ACOUSTIC_OCCUPANCY_BYTES,
  FDTD_GRID_WIDTH,
  R12_DOOR_COL_COUNT,
  r12DoorBitToCell,
} from "@tianyuan/shared-abi";
import {
  DiffractionProbeBank,
  collectOpenDoors,
  pearsonCorrelation,
  probeAmplitude,
  probeX,
  singleDoorReference,
} from "../src/index.ts";

const PRESSURE_RECT = new Uint16Array(3); // all zero -> every door open

describe("round 12 FDTD mask batch, pressure pixels and probes", () => {
  it("applies door masks, keeps mask ownership, and rejects stale sequences", async () => {
    const { engine, kernel } = await createKernelPair();
    const outL = new Float32Array(128);
    const outR = new Float32Array(128);

    engine.applyR12Mask(0, 0xffff, 0, 1);
    kernel.processBlock(outL, outR);
    let walls = kernel.wallView();
    for (let bit = 0; bit < 16; bit += 1) {
      const cell = r12DoorBitToCell(bit);
      expect(walls[cell.y * FDTD_GRID_WIDTH + cell.x]).toBe(1);
    }

    // Open door bit 0; mask now owns that cell.
    engine.applyR12Mask(0, 0xfffe, 0, 2);
    kernel.processBlock(outL, outR);
    walls = kernel.wallView();
    const door0 = r12DoorBitToCell(0);
    expect(walls[door0.y * FDTD_GRID_WIDTH + door0.x]).toBe(0);

    // Legacy wall sync must not re-seal a mask-owned door.
    engine.setWallCell(door0.x, door0.y, 1.0);
    kernel.processBlock(outL, outR);
    walls = kernel.wallView();
    expect(walls[door0.y * FDTD_GRID_WIDTH + door0.x]).toBe(0);

    // Stale sequence is ignored.
    expect(kernel.applyR12Mask(0, 0xffff, 0, 1)).toBe(false);
    expect(kernel.maskSequence()).toBe(2);
  });

  it("publishes full-resolution pressure and occupancy", async () => {
    const { engine, kernel } = await createKernelPair(48_000);
    const outL = new Float32Array(128);
    const outR = new Float32Array(128);
    engine.triggerNote(AcousticInstrument.GUQIN_PLUCK, 0, 1, 72, 42, 3, 0);
    for (let i = 0; i < 16; i += 1) kernel.processBlock(outL, outR);

    const pressure = kernel.pressureView();
    expect(pressure).toHaveLength(ACOUSTIC_PRESSURE_PIXELS);
    let finite = true;
    let nonzero = 0;
    for (let i = 0; i < pressure.length; i += 1) {
      if (!Number.isFinite(pressure[i]!)) finite = false;
      if (Math.abs(pressure[i]!) > 1e-6) nonzero += 1;
    }
    expect(finite).toBe(true);
    expect(nonzero).toBeGreaterThan(0);
    expect(kernel.probeCell(72, 42)).toBeCloseTo(pressure[42 * FDTD_GRID_WIDTH + 72]!, 6);

    kernel.exports.fdtd_write_occupancy(1e-4);
    const occupancy = kernel.occupancyView();
    expect(occupancy).toHaveLength(ACOUSTIC_OCCUPANCY_BYTES);

    const snapshot = new Float32Array(ACOUSTIC_PRESSURE_PIXELS);
    expect(engine.readPressurePixels(snapshot)).toBe(true);
    for (let i = 0; i < 64; i += 1) {
      expect(snapshot[i]).toBeCloseTo(pressure[i]!, 6);
    }
    const occ = new Uint8Array(ACOUSTIC_OCCUPANCY_BYTES);
    expect(engine.readOccupancyMask(occ)).toBe(true);
  });

  it("computes the single-door reference and correlation machinery", () => {
    const doors = collectOpenDoors(PRESSURE_RECT);
    expect(doors).toHaveLength(R12_DOOR_COL_COUNT);
    const k = 0.1;
    const ref = new Float32Array(ACOUSTIC_PROBE_COUNT);
    singleDoorReference(doors, k, ref);
    expect(ref.some((v) => v > 0)).toBe(true);
    // No doors -> reference intensity is exactly zero.
    const closed = singleDoorReference([], k, new Float32Array(ACOUSTIC_PROBE_COUNT));
    expect(closed.every((v) => v === 0)).toBe(true);
    // A synthetic field equal to the reference correlates perfectly.
    const bank = new DiffractionProbeBank();
    const pressure = new Float32Array(ACOUSTIC_PRESSURE_PIXELS);
    for (let i = 0; i < ACOUSTIC_PROBE_COUNT; i += 1) {
      pressure[ACOUSTIC_PROBE_Y * FDTD_GRID_WIDTH + probeX(i)] = Math.sqrt(ref[i]!);
    }
    bank.accumulate(pressure);
    bank.finalize();
    bank.buildReference(doors, k);
    expect(bank.correlation()).toBeCloseTo(1, 6);
    expect(pearsonCorrelation([1, 2, 3], [2, 4, 6])).toBeCloseTo(1, 9);
  });

  it("opening doors raises measured probe energy versus a sealed row", async () => {
    async function run(maskWords: Uint16Array): Promise<number> {
      const { engine, kernel } = await createKernelPair(48_000);
      const outL = new Float32Array(128);
      const outR = new Float32Array(128);
      for (let w = 0; w < 3; w += 1) engine.applyR12Mask(w, maskWords[w] ?? 0, 0, w + 1);
      engine.triggerNote(AcousticInstrument.GUQIN_PLUCK, 0, 1, 72, 42, 3, 0);
      let energy = 0;
      for (let b = 0; b < 64; b += 1) {
        kernel.processBlock(outL, outR);
        if (b > 32) {
          for (let i = 0; i < ACOUSTIC_PROBE_COUNT; i += 1) {
            const p = probeAmplitude(kernel.pressureView(), i);
            energy += p * p;
          }
        }
      }
      return energy;
    }
    const open = await run(new Uint16Array(3)); // all bits 0 -> all doors open
    const sealed = await run(new Uint16Array(3).fill(0xffff)); // all solid
    expect(open).toBeGreaterThan(sealed);
  });

  it("emits the expected lu frequency from a guqin excitation", async () => {
    const { engine, kernel } = await createKernelPair(48_000);
    const outL = new Float32Array(128);
    const outR = new Float32Array(128);
    engine.triggerNote(AcousticInstrument.GUQIN_PLUCK, 0, 0, 72, 42, 3, 0);
    // Collect 4096 output samples after a short warm-up.
    for (let i = 0; i < 8; i += 1) kernel.processBlock(outL, outR);
    const samples = new Float32Array(4096);
    let cursor = 0;
    while (cursor < samples.length) {
      kernel.processBlock(outL, outR);
      const take = Math.min(128, samples.length - cursor);
      samples.set(outL.subarray(0, take), cursor);
      cursor += take;
    }
    // Goertzel magnitude at the base 黄钟 frequency and at ±one semitone.
    const freq = engine.getLu12Frequency(0, 0);
    const goertzel = (signal: Float32Array, f: number, sr: number): number => {
      const w = (2 * Math.PI * f) / sr;
      const coeff = 2 * Math.cos(w);
      let s0 = 0;
      let s1 = 0;
      let s2 = 0;
      for (let i = 0; i < signal.length; i += 1) {
        s0 = signal[i]! + coeff * s1 - s2;
        s2 = s1;
        s1 = s0;
      }
      return Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - coeff * s1 * s2));
    };
    const base = goertzel(samples, freq, 48_000);
    const below = goertzel(samples, freq * Math.pow(2, -2 / 12), 48_000);
    const above = goertzel(samples, freq * Math.pow(2, 2 / 12), 48_000);
    expect(base).toBeGreaterThan(below);
    expect(base).toBeGreaterThan(above);
  });
});

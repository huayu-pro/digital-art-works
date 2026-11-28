import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import {
  CIE_1931_XYZ_3X8,
  CPSR_FAULT,
  D65_ILLUMINANT_8,
  JFA_UNIFORM_BYTES,
  MINERAL_REFLECTANCE,
  OPCODE_COUNT,
  OPTICS_FIELD_HEIGHT,
  OPTICS_FIELD_WIDTH,
  RC_CASCADE_COUNT,
  RC_UNIFORM_BYTES,
  SCENE_CELL_OPTICS_BYTES,
  SPECTRAL_TONEMAP_UNIFORM_BYTES,
  SPECTRAL_WAVELENGTHS_NM,
  TIANYUAN_SEED,
  VM_FUSION_UNIFORM_BYTES,
  generatePcg64Stream,
  generateU64Stream,
} from "@tianyuan/shared-abi";
import {
  Tianyuan16,
  assembleSource,
  instantiateTianyuan,
  pcg64Words,
  sharedAbiSnapshot,
  xoshiroWords,
} from "../ts/index";

const wasmPath = fileURLToPath(new URL("../pkg/vm_tianyuan16_bg.wasm", import.meta.url));
const wasmBytes = readFileSync(wasmPath);

async function bootVm(): Promise<Tianyuan16> {
  return instantiateTianyuan(wasmBytes);
}

beforeAll(async () => {
  await bootVm();
});

describe("Rust/TypeScript deterministic generator parity", () => {
  it("matches the first 10,000 u64 values from seed 0x5449414E5955414E bit for bit", () => {
    const typescript = generateU64Stream(TIANYUAN_SEED, 10_000);
    const rust = xoshiroWords(TIANYUAN_SEED, 10_000);
    expect(rust).toHaveLength(10_000);
    for (let index = 0; index < 10_000; index += 1) {
      expect(rust[index]).toBe(typescript[index]);
    }
  });

  it("matches the first 10,000 PCG64 u64 values between Rust and TypeScript bit for bit", () => {
    const typescript = generatePcg64Stream(TIANYUAN_SEED, 10_000);
    const rust = pcg64Words(TIANYUAN_SEED, 10_000);
    expect(rust).toHaveLength(10_000);
    for (let index = 0; index < 10_000; index += 1) {
      expect(rust[index]).toBe(typescript[index]);
    }
  });
});

describe("WASM ABI and boot kernel", () => {
  it("matches every Rust ABI, spectral and CIE constant", () => {
    const snapshot = JSON.parse(sharedAbiSnapshot()) as {
      regions: Record<string, [number, number]>;
      mmio: Record<string, number | number[]>;
      spectra: {
        wavelengths: number[];
        d65: number[];
        paper: number[];
        ink: number[];
        cinnabar: number[];
        azurite: number[];
        gold: number[];
        cie: number[][];
      };
      optics: {
        field: [number, number];
        cascades: number;
        sceneCellBytes: number;
        jfaUniformBytes: number;
        rcUniformBytes: number;
        vmFusionUniformBytes: number;
        tonemapUniformBytes: number;
      };
      seed: string;
    };
    expect(snapshot.regions).toEqual({
      boot: [0x0000, 0x1fff],
      mmio: [0x2000, 0x207f],
      scratch: [0x2080, 0x2fff],
      field: [0x3000, 0x5fff],
      heap: [0x6000, 0x7bff],
      stack: [0x7c00, 0x7eff],
      ivt: [0x7f00, 0x7fff],
    });
    expect(snapshot.mmio).toMatchObject({
      atten: 0x2000,
      omega: [0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006],
      slice: 0x2007,
      acousticStart: 0x2020,
      acousticEnd: 0x203f,
    });
    expect(snapshot.spectra.wavelengths).toEqual(SPECTRAL_WAVELENGTHS_NM);
    expect(snapshot.spectra.d65).toEqual([...D65_ILLUMINANT_8]);
    expect(snapshot.spectra.paper).toEqual(MINERAL_REFLECTANCE.XUAN_PAPER);
    expect(snapshot.spectra.ink).toEqual(MINERAL_REFLECTANCE.PINE_SOOT_INK);
    expect(snapshot.spectra.cinnabar).toEqual(MINERAL_REFLECTANCE.CINNABAR_HGS);
    expect(snapshot.spectra.azurite).toEqual(MINERAL_REFLECTANCE.AZURITE_CUCO3);
    expect(snapshot.spectra.gold).toEqual(MINERAL_REFLECTANCE.GOLD_LEAF_AU);
    expect(snapshot.spectra.cie).toEqual(CIE_1931_XYZ_3X8.map((row) => [...row]));
    expect(snapshot.optics).toEqual({
      field: [OPTICS_FIELD_WIDTH, OPTICS_FIELD_HEIGHT],
      cascades: RC_CASCADE_COUNT,
      sceneCellBytes: SCENE_CELL_OPTICS_BYTES,
      jfaUniformBytes: JFA_UNIFORM_BYTES,
      rcUniformBytes: RC_UNIFORM_BYTES,
      vmFusionUniformBytes: VM_FUSION_UNIFORM_BYTES,
      tonemapUniformBytes: SPECTRAL_TONEMAP_UNIFORM_BYTES,
    });
    expect(snapshot.seed).toBe("0x5449414e5955414e");
  });

  it("caches zero-copy views and mirrors host inputs and spatial courtyard walls", async () => {
    const vm = await bootVm();
    const viewsA = vm.views();
    const viewsB = vm.views();
    expect(viewsA).toBe(viewsB);
    vm.setHostInput(0, 128);
    expect(viewsA.ram[0x2010]).toBe(128);
    vm.stepCycles(24_000);
    expect(viewsA.ram[0x3640]).toBe(0x00dc);
    expect(viewsA.ram[0x4458]).toBe(0xeaff);
    expect(viewsA.ram[0x44a8]).toBe(0xccff);
    expect(viewsA.ram[0x2000]).toBeGreaterThanOrEqual(0x00a0);
    expect(viewsA.ram[0x2000]).toBeLessThanOrEqual(0x00df);
  });

  it("exports aligned zero-copy RAM, heatmap and fault views", async () => {
    const vm = await bootVm();
    const views = vm.views();
    expect(OPCODE_COUNT).toBe(32);
    expect(vm.handle.wordLength()).toBe(32768);
    expect(vm.handle.ramPtr() % 2).toBe(0);
    expect(vm.handle.heatmapPtr() % 4).toBe(0);
    expect(views.ram.length).toBe(32768);
    expect(views.heatmap.length).toBe(32768);
    expect(views.faults.length).toBe(32768);
    expect(views.ram.byteLength).toBe(65536);
    expect(views.heatmap.byteLength).toBe(131072);
    expect(views.faults.byteLength).toBe(32768);
    expect(vm.handle.ramPtr() + 65536).toBeLessThanOrEqual(vm.wasm.memory.buffer.byteLength);
    expect(views.regs.length).toBe(16);
    expect(views.regs[15]).toBe(0x7eff);
  });

  it("supports hardware execution breakpoints, single-step, resume, and explicit crackle faults", async () => {
    const vm = await bootVm();
    vm.stepCycles(24_000);
    vm.saveCheckpoint(0);
    vm.setBreakpoint(0x000f);
    expect(vm.hasBreakpoint(0x000f)).toBe(true);
    vm.stepCycles(4096);
    expect(vm.handle.pc).toBe(0x000f);
    expect(vm.breakpointHit()).toBe(0x000f);
    expect(vm.stepCycles(256)).toBe(0);
    expect(vm.stepOne()).toBe(true);
    expect(vm.handle.pc).toBe(0x0010);
    vm.clearBreakpoint(0x000f);
    vm.resumeFromBreakpoint();
    expect(vm.stepCycles(256)).toBe(256);

    vm.triggerCrackleFault(0x4050);
    expect(vm.handle.faulted).toBe(true);
    expect(vm.handle.faultCells).toBeGreaterThan(64);
    vm.rollbackCheckpoint(0);
    expect(vm.handle.faulted).toBe(false);
    expect(vm.handle.faultCells).toBe(0);
  });

  it("writes epigraphy and evolves SO(4), acoustics and reservoir over 1,000,000 cycles", async () => {
    const vm = await bootVm();
    expect(vm.handle.sp).toBe(0x7eff);
    const initial = vm.views();
    const so4Before = Array.from(initial.ram.slice(0x2001, 0x2008));
    const acousticBefore = Array.from(initial.ram.slice(0x2020, 0x2030));
    const cycles = vm.stepCycles(1_000_000);
    expect(cycles).toBe(1_000_000);
    expect(vm.handle.faulted).toBe(false);
    const final = vm.views();
    expect(Array.from(final.ram.slice(0x2001, 0x2008))).not.toEqual(so4Before);
    expect(Array.from(final.ram.slice(0x2020, 0x2030))).not.toEqual(acousticBefore);
    for (let channel = 0; channel < 12; channel += 1) {
      expect((final.ram[0x2020 + channel * 2] ?? 0) & 4).toBe(4);
    }
    expect(final.ram[0x0201]! >> 11).toBe(13);
    expect(final.ram[0x0201]! & 0x7f).not.toBe(42);
    expect(vm.handle.intercalaryReservoir).toBeGreaterThan(0);
    expect(vm.handle.waveEvents).toBeGreaterThan(0);
    const expected = Array.from("宋刻本·天元一尺　测圆海镜").map((ch) => ch.charCodeAt(0));
    expect(Array.from(final.ram.slice(0x6000, 0x6000 + expected.length))).toEqual(expected);
  });

  it("disassembles and reassembles its running code byte exactly", async () => {
    const vm = await bootVm();
    const text = vm.handle.disassembleRange(0, 16);
    expect(text).toContain(".org 0x0000");
    const assembled = assembleSource(text);
    expect(assembled.length).toBe(16);
    expect(Array.from(assembled.slice(0, 5))).toEqual(
      Array.from(vm.views().ram.slice(0, 5)),
    );
  });
});

describe("VM numerical budget and controlled faults", () => {
  it("averages below 1.2 ms per 65,536 cycles after warm-up", async () => {
    const vm = await bootVm();
    vm.stepCycles(65_536);
    vm.stepCycles(65_536);
    const samples: number[] = [];
    for (let iteration = 0; iteration < 8; iteration += 1) {
      const start = performance.now();
      vm.stepCycles(65_536);
      samples.push(performance.now() - start);
    }
    const average = samples.reduce((sum, value) => sum + value, 0) / samples.length;
    console.info(`[bench] mean ${average.toFixed(4)} ms per 65,536 cycles`);
    expect(average).toBeLessThan(1.2);
  });

  it("captures divide by zero, paints a crackle topology and restores RAM hash", async () => {
    const vm = await bootVm();
    vm.stepCycles(2000);
    vm.saveCheckpoint(0);
    const before = vm.ramHashHex();
    vm.handle.injectAsm(0x1f00, "LDI R1, 7\nLDI R2, 0\nDIV R1, R2\nHALT");
    vm.handle.setPc(0x1f00);
    vm.stepCycles(8);
    expect(vm.handle.faulted).toBe(true);
    expect(vm.handle.cpsr & CPSR_FAULT).toBe(CPSR_FAULT);
    expect(vm.handle.faultCells).toBeGreaterThan(16);
    expect(vm.handle.faultInfoCode()).toBe(1);
    expect(vm.views().faults.some((cell) => cell !== 0)).toBe(true);
    vm.rollbackCheckpoint(0);
    expect(vm.handle.faulted).toBe(false);
    expect(vm.ramHashHex()).toBe(before);
    expect(vm.handle.faultCells).toBe(0);
    expect(vm.views().faults.every((cell) => cell === 0)).toBe(true);
  });

  it("contains infinite CALL recursion as a stack-overflow crackle", async () => {
    const vm = await bootVm();
    vm.handle.injectAsm(0, "loop:\nCALL loop\nHALT");
    vm.handle.reset();
    vm.stepCycles(2000);
    expect(vm.handle.faulted).toBe(true);
    expect(vm.handle.faultInfoCode()).toBe(2);
    expect(vm.handle.faultCells).toBeGreaterThan(32);
  });
});
import { describe, expect, it } from "vitest";
import {
  ADDRESS_SPACE_BYTES,
  ADDRESS_SPACE_WORDS,
  ACOUSTIC_CHANNELS,
  ACOUSTIC_WORDS,
  HEAP_START,
  HOST_INPUT_REGISTERS,
  IVT_START,
  MEMORY_REGIONS,
  MMIO,
  READ_ONLY_MMIO_RANGES,
  SO4_OMEGA_REGISTERS,
  STACK_END,
  STACK_START,
  STRATA_HOST_REGISTERS,
  STRATA_PRESET_COUNT,
  STRATA_PRESET_MAX,
  STRATA_PRESET_MIN,
  addressToScreen,
  isMmio,
  isReadOnlyMmio,
  packAcousticControl,
  packAcousticPosition,
  q4_12ToFloat,
  q8_8ToFloat,
  screenToAddress,
} from "../src/index";

describe("shared memory ABI", () => {
  it("mirrors the complete AGENT.md region table", () => {
    expect(ADDRESS_SPACE_WORDS).toBe(32768);
    expect(ADDRESS_SPACE_BYTES).toBe(65536);
    expect(MEMORY_REGIONS.bootKernel).toMatchObject({ start: 0x0000, end: 0x1fff, size: 0x2000 });
    expect(MEMORY_REGIONS.mmio).toMatchObject({ start: 0x2000, end: 0x207f, size: 0x80 });
    expect(MEMORY_REGIONS.scratch).toMatchObject({ start: 0x2080, end: 0x2fff, size: 0x0f80 });
    expect(MEMORY_REGIONS.spatialField).toMatchObject({
      start: 0x3000,
      end: 0x5fff,
      size: 0x3000,
    });
    expect(MEMORY_REGIONS.epigraphyHeap).toMatchObject({
      start: 0x6000,
      end: 0x7bff,
      size: 0x1c00,
    });
    expect(MEMORY_REGIONS.stack).toMatchObject({ start: 0x7c00, end: 0x7eff, size: 0x0300 });
    expect(MEMORY_REGIONS.ivt).toMatchObject({ start: 0x7f00, end: 0x7fff, size: 0x0100 });
    expect(HEAP_START).toBe(0x6000);
    expect(STACK_START).toBe(0x7c00);
    expect(STACK_END).toBe(0x7eff);
    expect(IVT_START).toBe(0x7f00);
  });

  it("mirrors every mandatory MMIO offset", () => {
    expect(MMIO.OPTICS_CASCADE_ATTEN).toBe(0x2000);
    expect(SO4_OMEGA_REGISTERS).toEqual([
      0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006,
    ]);
    expect(MMIO.SO4_W_SLICE).toBe(0x2007);
    expect([
      MMIO.SCALE_LOG10,
      MMIO.TDSE_HBAR_EFF,
      MMIO.ASEMIC_ENTROPY,
      MMIO.FDTD_WAVE_C,
      MMIO.FDTD_DAMPING,
      MMIO.POLARITY_INVERT,
      MMIO.INTERCALARY_DRIFT_LO,
      MMIO.INTERCALARY_DRIFT_HI,
    ]).toEqual([
      0x2008, 0x2009, 0x200a, 0x200b, 0x200c, 0x200d, 0x200e, 0x200f,
    ]);
    expect(HOST_INPUT_REGISTERS).toEqual([
      0x2010, 0x2011, 0x2012, 0x2013, 0x2014, 0x2015, 0x2016, 0x2017,
    ]);
    expect(MMIO.ACOUSTIC_EXCITATION_START).toBe(0x2020);
    expect(MMIO.ACOUSTIC_EXCITATION_END).toBe(0x203f);
    expect(ACOUSTIC_CHANNELS * 2).toBe(ACOUSTIC_WORDS);
  });

  it("reserves the Round 11 five-strata registers without disturbing legacy MMIO", () => {
    expect([
      MMIO.STRATA_SCROLL_X,
      MMIO.STRATA_SCROLL_Y,
      MMIO.STRATA_WIND_MM,
      MMIO.STRATA_PRESET,
    ]).toEqual([0x2018, 0x2019, 0x201a, 0x201b]);
    expect(STRATA_HOST_REGISTERS).toEqual([0x2018, 0x2019, 0x201a]);
    expect([STRATA_PRESET_MIN, STRATA_PRESET_MAX, STRATA_PRESET_COUNT]).toEqual([0, 3, 4]);
    // Legacy ABI is untouched.
    expect(MMIO.POLARITY_INVERT).toBe(0x200d);
    expect([MMIO.HEAD_DX, MMIO.HEAD_DY, MMIO.HEAD_DZ]).toEqual([0x2015, 0x2016, 0x2017]);
    // New registers fit inside the declared MMIO window.
    expect(isMmio(MMIO.STRATA_SCROLL_X)).toBe(true);
    expect(isMmio(MMIO.STRATA_PRESET)).toBe(true);
  });

  it("enforces only the declared read-only MMIO windows", () => {
    expect(READ_ONLY_MMIO_RANGES).toEqual([
      { start: 0x200e, end: 0x200f },
      { start: 0x2010, end: 0x2017 },
    ]);
    expect(isReadOnlyMmio(0x200e)).toBe(true);
    expect(isReadOnlyMmio(0x200f)).toBe(true);
    expect(isReadOnlyMmio(0x2017)).toBe(true);
    expect(isReadOnlyMmio(0x2000)).toBe(false);
    expect(isReadOnlyMmio(0x2020)).toBe(false);
    expect(isMmio(0x207f)).toBe(true);
    expect(isMmio(0x2080)).toBe(false);
  });

  it("is bijective with the 256x128 display", () => {
    for (let y = 0; y < 128; y += 1) {
      for (let x = 0; x < 256; x += 1) {
        expect(addressToScreen(screenToAddress(x, y))).toStrictEqual({ x, y });
      }
    }
  });

  it("packs acoustic words exactly as specified", () => {
    const control = packAcousticControl(3, 17, 2, 1, 2);
    expect(control >>> 12).toBe(3);
    expect((control >>> 6) & 0x3f).toBe(17);
    expect((control >>> 3) & 7).toBe(2);
    expect((control >>> 2) & 1).toBe(1);
    expect(control & 3).toBe(2);
    expect(packAcousticPosition(0xff, 0x7f)).toBe(0x7fff);
  });

  it("decodes signed Q formats", () => {
    expect(q8_8ToFloat(0x0100)).toBe(1);
    expect(q8_8ToFloat(0xff00)).toBe(-1);
    expect(q4_12ToFloat(0x1000)).toBe(1);
    expect(q4_12ToFloat(0xf000)).toBe(-1);
  });
});
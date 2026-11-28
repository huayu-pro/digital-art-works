import { describe, expect, it } from "vitest";
import {
  ACOUSTIC_COMMAND_BYTES,
  ACOUSTIC_RING_PAYLOAD_BYTES,
  ACOUSTIC_TELEMETRY_BYTES,
  ACOUSTIC_TELEMETRY_HEADER_BYTES,
  AcousticCommandTag,
  FDTD_CFL_MAX,
  FDTD_GRID_CELLS,
  FDTD_GRID_HEIGHT,
  FDTD_GRID_WIDTH,
  FDTD_PML_LAYERS,
  FDTD_PREVIEW_CELLS,
  LU12_BASE_FREQ_HZ,
  LU12_NAMES,
  LU12_TABLE_LEN,
  SCREEN_COLS,
  SCREEN_ROWS,
  encodeAcousticCommand,
  packEarCoordQ88,
  packSpatialWallWord,
  packWallDiffEntry,
  projectSpatialRamToFdtdWalls,
  SpatialMaterial,
  unpackEarCoordQ88,
} from "../src/index";

describe("shared acoustic ABI", () => {
  it("matches FDTD grid, PML, CFL, and telemetry byte dimensions", () => {
    expect(FDTD_GRID_WIDTH).toBe(160);
    expect(FDTD_GRID_HEIGHT).toBe(80);
    expect(FDTD_GRID_CELLS).toBe(12_800);
    expect(FDTD_PML_LAYERS).toBe(6);
    expect(FDTD_CFL_MAX).toBeCloseTo(0.6929, 6);
    expect(FDTD_PREVIEW_CELLS).toBe(3200);
    expect(ACOUSTIC_COMMAND_BYTES).toBe(16);
    expect(ACOUSTIC_TELEMETRY_HEADER_BYTES).toBe(64);
    expect(ACOUSTIC_TELEMETRY_BYTES).toBe(64 + 3200 * 4);
    expect(ACOUSTIC_RING_PAYLOAD_BYTES & (ACOUSTIC_RING_PAYLOAD_BYTES - 1)).toBe(0);
    expect(LU12_BASE_FREQ_HZ).toBeCloseTo(261.6256, 6);
    expect(LU12_NAMES).toHaveLength(12);
    expect(LU12_TABLE_LEN).toBe(60);
  });

  it("encodes 16-byte acoustic commands and Q8.8 ear coordinates cleanly", () => {
    const cmd = new Uint32Array(4);
    const leftPacked = packEarCoordQ88(60.25, 40.5);
    const rightPacked = packEarCoordQ88(99.75, 40.5);
    encodeAcousticCommand(cmd, AcousticCommandTag.SET_EARS, leftPacked, rightPacked, 0);
    expect(cmd[0]).toBe(AcousticCommandTag.SET_EARS);
    expect(unpackEarCoordQ88(cmd[1] ?? 0)).toEqual({ x: 60.25, y: 40.5 });
    expect(unpackEarCoordQ88(cmd[2] ?? 0)).toEqual({ x: 99.75, y: 40.5 });

    const diffEntry = packWallDiffEntry(12345, 255);
    expect(diffEntry & 0xffff).toBe(12345);
    expect((diffEntry >>> 16) & 0xff).toBe(255);
  });

  it("projects 0x3000..0x5FFF thin walls watertight while opening 1-2 char apertures", () => {
    const ram = new Uint16Array(SCREEN_COLS * SCREEN_ROWS);
    const wall = packSpatialWallWord(220, SpatialMaterial.PINE_SOOT_INK, false, 0);
    // Horizontal wall along y=54, x=64..191 (1 VM row thick)
    for (let x = 64; x <= 191; x += 1) {
      ram[0x3000 + (54 - 48) * SCREEN_COLS + x] = wall;
    }
    const refl = new Float32Array(FDTD_GRID_CELLS);
    projectSpatialRamToFdtdWalls(ram, refl);

    const gy = Math.floor((54 * FDTD_GRID_HEIGHT) / SCREEN_ROWS); // row 33
    for (let gx = 40; gx <= 119; gx += 1) {
      expect(refl[gy * FDTD_GRID_WIDTH + gx]).toBe(1.0);
    }

    // Carve a 2-character opening at x=128..129
    ram[0x3000 + (54 - 48) * SCREEN_COLS + 128] = 0;
    ram[0x3000 + (54 - 48) * SCREEN_COLS + 129] = 0;
    projectSpatialRamToFdtdWalls(ram, refl);
    const openGx = Math.floor((128 * FDTD_GRID_WIDTH) / SCREEN_COLS); // col 80
    expect(refl[gy * FDTD_GRID_WIDTH + openGx]).toBe(0);
  });
});

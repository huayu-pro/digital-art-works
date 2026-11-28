import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  ADDRESS_MASK,
  FDTD_INTERIOR_X_MAX,
  FDTD_INTERIOR_X_MIN,
  FDTD_INTERIOR_Y_MAX,
  FDTD_INTERIOR_Y_MIN,
  MMIO_EXT,
  R12_DOOR_COL_COUNT,
  R12_DOOR_COL_START,
  R12_DOOR_ROW,
  R12_EXT_MMIO_END,
  R12_EXT_MMIO_START,
  R12_EXT_MMIO_WORDS,
  R12_WALL_CELL_COUNT,
  R12_WALL_COL_START,
  R12_WALL_ROW,
  RD_GLYPH_COUNT,
  AcousticInstrument,
  chooseR12Instrument,
  isR12ExtendedMmio,
  r12DoorBitToCell,
  r12DoorWordOf,
  r12ExtendedIndex,
  r12WallBitToCell,
  readR12DoorSolid,
  readR12WallSolid,
  writeR12DoorSolid,
  writeR12WallSolid,
} from "@tianyuan/shared-abi";
import { instantiateTianyuan } from "@tianyuan/vm-tianyuan16";
import {
  QiFluidField,
  QI_CELLS,
  QI_HEIGHT,
  QI_WIDTH,
  R12_GLYPH_COUNT,
  R12_GLYPH_ID_MAX,
  R12_GLYPH_ID_MIN,
  R12_GLYPH_LUT_BASE,
  allR12Glyphs,
  appendR12GlyphsToLut,
  buildR12CoverageAtlas,
  buildR12Glyph,
  createGlyph,
  decodeGlyphLut,
  decodeR12GlyphId,
  encodeR12GlyphId,
  r12GlyphById,
  r12GlyphLutIndex,
} from "@tianyuan/gpu-optics";
import {
  QiFieldGlyphEngine,
  QI_GLYPH_ID_MIN,
  directionToFamily,
  encodeQiGlyphId,
  quantizeDirection,
  selectVariant,
} from "../../packages/app-instrument/src/glyph/QiFieldGlyphEngine";
import {
  QI_FIELD_HEIGHT,
  QI_FIELD_WIDTH,
  ScreenFieldMapper,
  clientToScreen,
  newScreenCoord,
  screenToFdtd,
  screenToNca,
  screenToQi,
  screenToTdse,
} from "../../packages/app-instrument/src/interaction/ScreenFieldMapper";

const VM_WASM = readFileSync(
  fileURLToPath(new URL("../../packages/vm-tianyuan16/pkg/vm_tianyuan16_bg.wasm", import.meta.url)),
);

describe("round 12 extended MMIO contract", () => {
  it("declares a 28-word window that cannot alias the 15-bit address space", () => {
    expect(R12_EXT_MMIO_START).toBe(0xf030);
    expect(R12_EXT_MMIO_END).toBe(0xf04b);
    expect(R12_EXT_MMIO_WORDS).toBe(28);
    expect(MMIO_EXT.R12_DOOR_MASK_0).toBe(0xf030);
    expect(MMIO_EXT.R12_WALL_MASK_1).toBe(0xf034);
    expect(MMIO_EXT.R12_MASK_SEQUENCE).toBe(0xf035);
    // Every extended address is above the mask, so a raw alias would corrupt the heap.
    for (let a = R12_EXT_MMIO_START; a <= R12_EXT_MMIO_END; a += 1) {
      expect(a).toBeGreaterThan(ADDRESS_MASK);
      expect(isR12ExtendedMmio(a)).toBe(true);
      expect((a & ADDRESS_MASK) >= 0x6000).toBe(true);
      expect(r12ExtendedIndex(a)).toBe(a - R12_EXT_MMIO_START);
    }
    expect(isR12ExtendedMmio(0x2008)).toBe(false);
    expect(r12ExtendedIndex(0x2008)).toBe(-1);
  });

  it("routes patch/read through the extended bank without touching RAM", async () => {
    const vm = await instantiateTianyuan(VM_WASM);
    const views = vm.views();
    const heapBefore = views.ram[0x7030];
    vm.patchWord(0xf030, 0xbeef);
    expect(vm.readWord(0xf030)).toBe(0xbeef);
    expect(views.extendedMmio[0]).toBe(0xbeef);
    // No alias into 0x7030 or the 64 KiB RAM.
    expect(views.ram[0x7030]).toBe(heapBefore);
    // Ordinary MMIO still behaves exactly as before.
    vm.patchWord(0x2008, 0x0100);
    expect(vm.readWord(0x2008)).toBe(0x0100);
    // The extended bank is not part of the RAM hash surface.
    expect(vm.readWord(0xf035)).toBe(0);
    vm.patchWord(0xf035, 7);
    expect(vm.readWord(0xf035)).toBe(7);
  });
});

describe("round 12 mask coordinates", () => {
  it("keeps every door and wall bit inside the PML-free interior", () => {
    for (let bit = 0; bit < R12_DOOR_COL_COUNT; bit += 1) {
      const { x, y } = r12DoorBitToCell(bit);
      expect(x).toBe(R12_DOOR_COL_START + bit);
      expect(x).toBeGreaterThanOrEqual(FDTD_INTERIOR_X_MIN);
      expect(x).toBeLessThanOrEqual(FDTD_INTERIOR_X_MAX);
      expect(y).toBe(R12_DOOR_ROW);
      expect(y).toBeGreaterThanOrEqual(FDTD_INTERIOR_Y_MIN);
      expect(y).toBeLessThanOrEqual(FDTD_INTERIOR_Y_MAX);
      expect(r12DoorWordOf(bit)).toBe((bit / 16) | 0);
    }
    for (let bit = 0; bit < R12_WALL_CELL_COUNT; bit += 1) {
      const { x, y } = r12WallBitToCell(bit);
      expect(x).toBe(R12_WALL_COL_START + bit);
      expect(x).toBeGreaterThanOrEqual(FDTD_INTERIOR_X_MIN);
      expect(x).toBeLessThanOrEqual(FDTD_INTERIOR_X_MAX);
      expect(y).toBe(R12_WALL_ROW);
    }
    // Corners of each region are interior, not PML.
    expect(r12DoorBitToCell(0).x).toBe(56);
    expect(r12DoorBitToCell(R12_DOOR_COL_COUNT - 1).x).toBe(103);
    expect(r12WallBitToCell(R12_WALL_CELL_COUNT - 1).x).toBe(111);
  });

  it("round-trips door and wall solidity through packed word banks", () => {
    const doors = new Uint16Array(3);
    expect(readR12DoorSolid(doors, 0)).toBe(false);
    writeR12DoorSolid(doors, 0, true);
    writeR12DoorSolid(doors, 17, true);
    writeR12DoorSolid(doors, 47, true);
    expect(doors[0]).toBe(1);
    expect(doors[1]).toBe(2);
    expect(doors[2]).toBe(0x8000);
    expect(readR12DoorSolid(doors, 0)).toBe(true);
    expect(readR12DoorSolid(doors, 1)).toBe(false);
    writeR12DoorSolid(doors, 0, false);
    expect(readR12DoorSolid(doors, 0)).toBe(false);
    // Out-of-range reads default to solid, never an accidental aperture.
    expect(readR12DoorSolid(doors, 48)).toBe(true);

    const walls = new Uint16Array(2);
    writeR12WallSolid(walls, 0, true);
    writeR12WallSolid(walls, 4, true);
    expect(walls[0]).toBe(1);
    expect(walls[1]).toBe(1);
    expect(readR12WallSolid(walls, 3)).toBe(false);
    expect(readR12WallSolid(walls, 8)).toBe(true);
  });

  it("maps three instrument zones across the FDTD width", () => {
    expect(chooseR12Instrument(10, 40).instrument).toBe(AcousticInstrument.GUQIN_PLUCK);
    const midEven = chooseR12Instrument(60, 40);
    expect([AcousticInstrument.BIANZHONG_ZHENGGU, AcousticInstrument.BIANZHONG_CEGU]).toContain(
      midEven.instrument,
    );
    expect(midEven.luIndex).toBe((60 + 40) % 12);
    const midOdd = chooseR12Instrument(61, 40);
    expect(midOdd.instrument).not.toBe(midEven.instrument);
    const right = chooseR12Instrument(150, 40);
    expect(right.instrument).toBe(AcousticInstrument.DIRAC_IMPULSE);
    expect(right.luIndex).toBe(0);
  });
});

const RECT = { left: 100, top: 50, width: 512, height: 256 } as const;

describe("round 12 screen field mapping", () => {
  it("maps client pixels into screen, Qi, FDTD, NCA and TDSE grids", () => {
    const out = newScreenCoord();
    clientToScreen(RECT.left, RECT.top, RECT, out);
    expect(out).toMatchObject({ sx: 0, sy: 0, fx: 0, fy: 0 });
    clientToScreen(RECT.left + RECT.width - 1, RECT.top + RECT.height - 1, RECT, out);
    expect(out.sx).toBe(255);
    expect(out.sy).toBe(127);

    const qi = screenToQi(0, 0, { qx: 0, qy: 0 });
    expect([qi.qx, qi.qy]).toEqual([0, 0]);
    const qiMax = screenToQi(255, 127, { qx: 0, qy: 0 });
    expect(qiMax.qx).toBe(QI_FIELD_WIDTH - 1);
    expect(qiMax.qy).toBe(QI_FIELD_HEIGHT - 1);

    const fdtd = screenToFdtd(0, 0, { gx: 0, gy: 0 });
    expect(fdtd.gx).toBe(FDTD_INTERIOR_X_MIN);
    expect(fdtd.gy).toBe(FDTD_INTERIOR_Y_MIN);
    const fdtdMax = screenToFdtd(255, 127, { gx: 0, gy: 0 });
    expect(fdtdMax.gx).toBe(FDTD_INTERIOR_X_MAX);
    expect(fdtdMax.gy).toBe(FDTD_INTERIOR_Y_MAX);

    const nca = screenToNca(255, 127, { nx: 0, ny: 0 });
    expect([nca.nx, nca.ny]).toEqual([159, 89]);
    const tdse = screenToTdse(128, 64, { tx: 0, ty: 0 });
    expect([tdse.tx, tdse.ty]).toEqual([128, 128]);
  });

  it("reuses its output buffers on every call", () => {
    const mapper = new ScreenFieldMapper(() => RECT);
    const a = mapper.screen(RECT.left, RECT.top);
    const b = mapper.screen(RECT.left + 10, RECT.top + 10);
    expect(a).toBe(b);
    expect(b.sx).toBe(5);
    expect(b.sy).toBe(5);
  });
});

describe("round 12 Qi fluid field", () => {
  it("injects directionally legible momentum and stays finite", () => {
    const field = new QiFluidField({ obstacleDensity: 0 });
    field.reset(0x1234);
    const cx = QI_WIDTH >> 1;
    const cy = QI_HEIGHT >> 1;
    field.pulse(cx, cy, 6, 0.05, 0);
    field.collideStream(1);
    const out = new Float32Array(4);
    field.sampleCell(cx, cy + 6, out); // just outside the central square
    expect(Number.isFinite(out[0]!)).toBe(true);
    expect(Number.isFinite(out[1]!)).toBe(true);
    expect(out[1]!).toBeGreaterThan(0); // impulse was +u
    expect(field.getExceptionCount()).toBe(0);
    expect(field.totalMass()).toBeGreaterThan(0);
  });

  it("conserves mass and stays stable for 3000 steps", () => {
    const field = new QiFluidField({ obstacleDensity: 0.05 });
    field.reset(0x6d2b79f5);
    const cx = QI_WIDTH >> 1;
    const cy = QI_HEIGHT >> 1;
    for (let i = 0; i < 12; i += 1) field.pulse(cx + (i % 3) - 1, cy, 4, 0.02 * (i % 2 === 0 ? 1 : -1), 0.01);
    const mass0 = field.totalMass();
    field.collideStream(3000);
    const mass1 = field.totalMass();
    expect(field.getExceptionCount()).toBe(0);
    expect(Number.isFinite(mass1)).toBe(true);
    expect(Math.abs(mass1 - mass0) / mass0).toBeLessThan(0.02);
    expect(field.maxSpeed()).toBeLessThan(0.5);
    const fields = field.getFields();
    for (let i = 0; i < QI_CELLS; i += 1) {
      expect(Number.isFinite(fields.mass[i]!)).toBe(true);
      expect(Number.isFinite(fields.u[i]!)).toBe(true);
      expect(Number.isFinite(fields.v[i]!)).toBe(true);
    }
  });

  it("keeps obstacle cells solid and free of normal penetration", () => {
    const field = new QiFluidField({ obstacleDensity: 0 });
    const fields = field.getFields();
    let obstacleCells = 0;
    for (let i = 0; i < QI_CELLS; i += 1) {
      if (fields.obstacle[i] === 1) {
        obstacleCells += 1;
        expect(fields.u[i]).toBe(0);
        expect(fields.v[i]).toBe(0);
        expect(fields.occupancy[i]).toBe(0);
      }
    }
    expect(obstacleCells).toBeGreaterThan(0);
  });

  it("is deterministic for a fixed seed", () => {
    const a = new QiFluidField({ obstacleDensity: 0.1 });
    const b = new QiFluidField({ obstacleDensity: 0.1 });
    a.reset(0xdeadbeef);
    b.reset(0xdeadbeef);
    a.pulse(20, 20, 5, 0.03, 0.01);
    b.pulse(20, 20, 5, 0.03, 0.01);
    a.collideStream(40);
    b.collideStream(40);
    expect(a.getFields().u).toEqual(b.getFields().u);
    expect(a.getFields().v).toEqual(b.getFields().v);
    expect(a.getFields().mass).toEqual(b.getFields().mass);
  });

  it("decays kinetic energy after input stops", () => {
    const field = new QiFluidField({ obstacleDensity: 0 });
    field.reset(7);
    field.pulse(QI_WIDTH >> 1, QI_HEIGHT >> 1, 5, 0.04, 0);
    field.collideStream(80);
    const energyAfterStir = field.kineticEnergy();
    field.collideStream(240);
    expect(field.kineticEnergy()).toBeLessThan(energyAfterStir);
  });
});

describe("round 12 procedural glyph inventory", () => {
  it("builds 160 unique, complete 8x16 glyphs", () => {
    const glyphs = allR12Glyphs();
    expect(glyphs).toHaveLength(R12_GLYPH_COUNT);
    const ids = new Set<number>();
    for (const { meta, glyph } of glyphs) {
      expect(ids.has(meta.id)).toBe(false);
      ids.add(meta.id);
      expect(meta.id).toBeGreaterThanOrEqual(R12_GLYPH_ID_MIN);
      expect(meta.id).toBeLessThanOrEqual(R12_GLYPH_ID_MAX);
      expect(meta.coverage).toHaveLength(128);
      expect(meta.bleed).toHaveLength(128);
      expect(glyph.coverage).toHaveLength(128);
      expect(glyph.tensor).toHaveLength(3);
      expect(glyph.features).toHaveLength(6);
      expect(glyph.blockMeans).toHaveLength(16);
      expect(Number.isFinite(glyph.mean)).toBe(true);
      expect(Number.isFinite(glyph.variance)).toBe(true);
    }
    expect(ids.size).toBe(160);
  });

  it("matches the createGlyph reference bit for bit", () => {
    for (const family of [0, 1, 2, 3, 4, 5, 6, 7] as const) {
      for (const variant of [0, 7, 19]) {
        const record = buildR12Glyph(family, variant);
        const samples = Float32Array.from(record.meta.coverage, (v) => Math.fround(v / 255));
        const reference = createGlyph(record.meta.id, samples, record.meta.rate);
        expect(record.glyph.mean).toBe(reference.mean);
        expect(record.glyph.variance).toBe(reference.variance);
        expect(Array.from(record.glyph.tensor)).toEqual(Array.from(reference.tensor));
        expect(Array.from(record.glyph.features)).toEqual(Array.from(reference.features));
        expect(Array.from(record.glyph.blockMeans)).toEqual(Array.from(reference.blockMeans));
        expect(record.glyph.angle).toBe(reference.angle);
      }
    }
  });

  it("encodes the 3-bit family / 5-bit variant address without touching old ids", () => {
    expect(encodeR12GlyphId(0, 0)).toBe(0x100);
    expect(encodeR12GlyphId(7, 19)).toBe(0x19f);
    expect(encodeR12GlyphId(0, 20)).toBeNull();
    expect(encodeR12GlyphId(8, 0)).toBeNull();
    expect(decodeR12GlyphId(0x100)).toEqual({ family: 0, variant: 0 });
    expect(decodeR12GlyphId(0x19f)).toEqual({ family: 7, variant: 19 });
    expect(decodeR12GlyphId(0x200)).toBeNull();
    expect(r12GlyphById(0x105)).toBeTruthy();
    expect(r12GlyphById(0x099)).toBeUndefined();
    // Physical LUT indices are appended after the legacy inventory.
    expect(r12GlyphLutIndex(0x100)).toBe(R12_GLYPH_LUT_BASE);
    expect(r12GlyphLutIndex(0x19f)).toBe(R12_GLYPH_LUT_BASE + 159);
    expect(R12_GLYPH_LUT_BASE).toBeGreaterThan(R12_GLYPH_ID_MAX);
  });

  it("quantises direction and selects a glyph family and variant", () => {
    expect(quantizeDirection(1, 0)).toBe(0);
    expect(quantizeDirection(0, 1)).toBe(2);
    expect(quantizeDirection(-1, 0)).toBe(4);
    expect(directionToFamily(0, 0)).toBe(0);
    expect(directionToFamily(0, 0.1)).toBe(1);
    expect(selectVariant(0, 0)).toBe(0);
    expect(selectVariant(1, 1)).toBe(19);
    expect(encodeQiGlyphId(7, 19)).toBe(QI_GLYPH_ID_MIN + 7 * 20 + 19);
  });
});

describe("round 12 Qi glyph engine", () => {
  it("only overrides cells with fluid occupancy", () => {
    const field = new QiFluidField({ obstacleDensity: 0 });
    field.reset(3);
    field.pulse(QI_WIDTH >> 1, QI_HEIGHT >> 1, 6, 0.04, 0.02);
    field.collideStream(5);
    const engine = new QiFieldGlyphEngine(field);
    engine.update(1);
    expect(engine.getScreenCells()).toHaveLength(256 * 128 * 4);
    expect(engine.getGlyphIds()).toHaveLength(256 * 128);
    expect(engine.getSourceMask()).toHaveLength(256 * 128);
    // Some cells are covered, but not the whole screen.
    expect(engine.getActiveCount()).toBeGreaterThan(0);
    expect(engine.getActiveCount()).toBeLessThan(256 * 128);
    let inactiveWithGlyph = 0;
    for (let i = 0; i < 256 * 128; i += 1) {
      if (engine.getSourceMask()[i] === 0 && engine.getGlyphIds()[i] !== 0) inactiveWithGlyph += 1;
    }
    expect(inactiveWithGlyph).toBe(0);
  });

  it("reuses its buffers across frames", () => {
    const field = new QiFluidField({ obstacleDensity: 0 });
    const engine = new QiFieldGlyphEngine(field);
    engine.update(0);
    const cells = engine.getScreenCells();
    engine.update(1);
    expect(engine.getScreenCells()).toBe(cells);
  });
});

describe("round 12 glyph LUT and coverage atlas integration", () => {
  const LUT_PATH = fileURLToPath(
    new URL("../../packages/gpu-optics/assets/glyph_rd_lut.bin", import.meta.url),
  );

  /** Rebuild the legacy-only LUT (2432 records) out of the shipped one. */
  function trimToLegacy(lut: ArrayBuffer): ArrayBuffer {
    const view = new DataView(lut);
    const coverageOffset = view.getUint32(20, true);
    const legacyCount = RD_GLYPH_COUNT;
    const out = new ArrayBuffer(64 + legacyCount * 224 + legacyCount * 128);
    const dst = new DataView(out);
    const src = new Uint8Array(lut);
    for (let word = 0; word < 8; word += 1) dst.setUint32(word * 4, view.getUint32(word * 4, true), true);
    dst.setUint32(8, legacyCount, true);
    dst.setUint32(20, 64 + legacyCount * 224, true);
    new Uint8Array(out, 64, legacyCount * 224).set(src.subarray(64, 64 + legacyCount * 224));
    new Uint8Array(out, 64 + legacyCount * 224, legacyCount * 128).set(
      src.subarray(coverageOffset, coverageOffset + legacyCount * 128),
    );
    return out;
  }

  it("appends 160 glyphs without mutating legacy records", () => {
    const original = readFileSync(LUT_PATH);
    const shipped = original.buffer.slice(original.byteOffset, original.byteOffset + original.byteLength);
    const legacy = decodeGlyphLut(trimToLegacy(shipped));
    const legacyCount = legacy.records.length;
    const extended = appendR12GlyphsToLut(trimToLegacy(shipped));
    const decoded = decodeGlyphLut(extended);
    expect(decoded.records.length).toBe(legacyCount + R12_GLYPH_COUNT);
    // Legacy records are byte-identical.
    for (let i = 0; i < legacyCount; i += 1) {
      expect(decoded.records[i]).toEqual(legacy.records[i]);
    }
    // New records carry the procedural sentinel and match createGlyph features.
    const record = decoded.records[R12_GLYPH_LUT_BASE];
    expect(record?.layer).toBe(0xff);
    expect(record?.glyphId).toBe(R12_GLYPH_LUT_BASE);
    const expected = allR12Glyphs()[0]!.glyph;
    expect(record?.mean).toBe(expected.mean);
    expect(Array.from(record?.features ?? [])).toEqual(Array.from(expected.features));
    const decodedTensor = record?.tensor ?? [];
    for (let i = 0; i < 3; i += 1) {
      // Tensor components are stored as float32; the reference keeps doubles.
      expect(decodedTensor[i]!).toBeCloseTo(expected.tensor[i]!, 6);
    }
  });

  it("ships the 160 Round 12 glyphs in the LUT with a real atlas placement", () => {
    const original = readFileSync(LUT_PATH);
    const shipped = original.buffer.slice(original.byteOffset, original.byteOffset + original.byteLength);
    const decoded = decodeGlyphLut(shipped);
    expect(decoded.records.length).toBe(RD_GLYPH_COUNT + R12_GLYPH_COUNT);
    // Every legacy glyph keeps its id and its atlas tile.
    expect(decoded.records[0]?.glyphId).toBe(0);
    expect(decoded.records[RD_GLYPH_COUNT - 1]?.glyphId).toBe(RD_GLYPH_COUNT - 1);
    expect(decoded.records[RD_GLYPH_COUNT - 1]?.layer).toBe(5);
    expect(decoded.records[RD_GLYPH_COUNT - 1]?.atlasIndex).toBe(511);
    // The Round 12 records point at the real layer-1 tiles 368..527.
    const glyphs = allR12Glyphs();
    for (let i = 0; i < R12_GLYPH_COUNT; i += 1) {
      const record = decoded.records[RD_GLYPH_COUNT + i];
      expect(record?.glyphId).toBe(RD_GLYPH_COUNT + i);
      expect(record?.layer).toBe(1);
      expect(record?.atlasIndex).toBe(368 + i);
      expect(record?.mean).toBeCloseTo(glyphs[i]!.glyph.mean, 6);
      expect(Array.from(record?.features ?? [])).toEqual(Array.from(glyphs[i]!.glyph.features));
    }
  });

  it("packs all 160 glyphs into an 8x16 coverage atlas", () => {
    const atlas = buildR12CoverageAtlas(20);
    expect(atlas.columns).toBe(20);
    expect(atlas.rows).toBe(8);
    expect(atlas.width).toBe(20 * 8);
    expect(atlas.height).toBe(8 * 16);
    expect(atlas.data).toHaveLength(atlas.width * atlas.height);
    const glyphs = allR12Glyphs();
    const first = glyphs[0]!.meta.coverage;
    // First cell occupies the top-left 8x16 tile.
    for (let y = 0; y < 16; y += 1) {
      for (let x = 0; x < 8; x += 1) {
        expect(atlas.data[y * atlas.width + x]).toBe(first[y * 8 + x]);
      }
    }
  });
});

import {
  SCALE_LOG10_STOPS,
  SCALE_LOG10_STOP_COUNT,
  SCALE_LOG10_MAX,
  SCALE_LOG10_MIN,
  nearestScaleStopIndex,
} from "@tianyuan/shared-abi";
import {
  CAMERA_PITCH_LIMIT,
  So4CameraController,
  anchorWorld,
  centerAfterZoom,
} from "../../packages/app-instrument/src/camera/So4CameraController";
import {
  PointerGestureFSM,
  type GestureAction,
} from "../../packages/app-instrument/src/interaction/PointerGestureFSM";

describe("round 12 So4 camera controller", () => {
  it("exposes 18 stops and keeps legacy -6/+6 reachable", () => {
    expect(SCALE_LOG10_STOP_COUNT).toBe(18);
    expect(SCALE_LOG10_STOPS[0]).toBe(-9);
    expect(SCALE_LOG10_STOPS[17]).toBeCloseTo(Math.log10(1.2e8), 6);
    expect(SCALE_LOG10_MIN).toBe(-9);
    expect(SCALE_LOG10_MAX).toBeCloseTo(Math.log10(1.2e8), 6);
    expect(nearestScaleStopIndex(-6)).toBe(3);
    expect(nearestScaleStopIndex(6)).toBe(15);
  });

  it("wraps yaw and clamps pitch away from gimbal lock", () => {
    const cam = new So4CameraController(0);
    cam.orbit(10000, 10000);
    expect(Math.abs(cam.yaw)).toBeLessThanOrEqual(Math.PI);
    expect(cam.pitch).toBeCloseTo(CAMERA_PITCH_LIMIT, 6);
    cam.orbit(0, -100000);
    expect(cam.pitch).toBeCloseTo(-CAMERA_PITCH_LIMIT, 6);
  });

  it("uses the fixed 0.001 wheel step and clamps to the range", () => {
    const cam = new So4CameraController(0);
    expect(cam.zoomWheel(100)).toBeCloseTo(0.1, 6);
    cam.zoomWheel(-100000);
    expect(cam.scaleLog10).toBe(SCALE_LOG10_MIN);
    cam.zoomWheel(100000);
    expect(cam.scaleLog10).toBeCloseTo(SCALE_LOG10_MAX, 5);
  });

  it("keeps the anchored world point fixed across an 18-stop zoom", () => {
    const cam = new So4CameraController(-2);
    cam.pan(120, -80, { width: 800, height: 600 });
    const anchor = { offsetXCell: 37, offsetYCell: -19 };
    const center = cam.getParams().cameraTarget;
    const before = anchorWorld(center[0], center[1], anchor, cam.scaleLog10);
    cam.zoomAt(4, anchor);
    // The controller updates its pan; re-anchor from the new centre and scale.
    const after = anchorWorld(cam.getParams().cameraTarget[0], cam.getParams().cameraTarget[1], anchor, cam.scaleLog10);
    // State lives in Float32; allow a fixed float tolerance.
    expect(Math.abs(after.x - before.x)).toBeLessThan(1e-3);
    expect(Math.abs(after.y - before.y)).toBeLessThan(1e-3);
    // Pure helper agrees with the controller formula.
    const c = centerAfterZoom(before.x, before.y, anchor, cam.scaleLog10);
    const roundTrip = anchorWorld(c.x, c.y, anchor, cam.scaleLog10);
    expect(roundTrip.x).toBeCloseTo(before.x, 6);
    expect(roundTrip.y).toBeCloseTo(before.y, 6);
  });

  it("snapshots and restores without transient gesture state", () => {
    const cam = new So4CameraController(-1);
    cam.orbit(50, 20);
    cam.pan(30, 10, { width: 400, height: 300 });
    const snap = cam.snapshot(new Float32Array(9));
    const yaw = cam.yaw;
    cam.orbit(-200, -100);
    cam.restore(snap);
    expect(cam.yaw).toBeCloseTo(yaw, 6);
    expect(cam.getSo4Angles()).toHaveLength(6);
  });
});

function makeFsm() {
  const actions: GestureAction[] = [];
  const captures: number[] = [];
  const releases: number[] = [];
  let clock = 1000;
  const fsm = new PointerGestureFSM((a) => actions.push(a), {
    capture: (id) => captures.push(id),
    release: (id) => releases.push(id),
    now: () => clock,
  });
  return { fsm, actions, captures, releases, advance: (ms: number) => (clock += ms) };
}

describe("round 12 pointer gesture FSM", () => {
  it("defers a left click to pointerup and emits one strum", () => {
    const { fsm, actions, captures, releases } = makeFsm();
    fsm.handlePointerDown({ pointerId: 1, button: 0, clientX: 10, clientY: 10, shiftKey: false });
    expect(actions).toHaveLength(0);
    fsm.handlePointerUp({ pointerId: 1, clientX: 10, clientY: 10 });
    expect(actions).toEqual([{ type: "strum", x: 10, y: 10 }]);
    expect(captures).toEqual([1]);
    expect(releases).toEqual([1]);
    expect(fsm.getState()).toBe("idle");
  });

  it("promotes a left drag to a stir without a stray strum", () => {
    const { fsm, actions } = makeFsm();
    fsm.handlePointerDown({ pointerId: 1, button: 0, clientX: 10, clientY: 10, shiftKey: false });
    fsm.handlePointerMove({ pointerId: 1, clientX: 20, clientY: 10 });
    fsm.handlePointerMove({ pointerId: 1, clientX: 30, clientY: 10 });
    fsm.handlePointerUp({ pointerId: 1, clientX: 30, clientY: 10 });
    const types = actions.map((a) => `${a.type}:${"phase" in a ? a.phase : ""}`);
    expect(types).toEqual(["stir:begin", "stir:move", "stir:end"]);
    expect(actions.some((a) => a.type === "strum")).toBe(false);
  });

  it("recognises a double click as touch ink", () => {
    const { fsm, actions, advance } = makeFsm();
    fsm.handlePointerDown({ pointerId: 1, button: 0, clientX: 10, clientY: 10, shiftKey: false });
    fsm.handlePointerUp({ pointerId: 1, clientX: 10, clientY: 10 });
    advance(120);
    fsm.handlePointerDown({ pointerId: 2, button: 0, clientX: 11, clientY: 10, shiftKey: false });
    fsm.handlePointerUp({ pointerId: 2, clientX: 11, clientY: 10 });
    expect(actions.map((a) => a.type)).toEqual(["strum", "touchInk"]);
  });

  it("prioritises shift orbit and space pan over left soil", () => {
    const orbit = makeFsm();
    orbit.fsm.handlePointerDown({ pointerId: 1, button: 0, clientX: 0, clientY: 0, shiftKey: true });
    expect(orbit.fsm.getState()).toBe("orbit");
    orbit.fsm.handlePointerMove({ pointerId: 1, clientX: 20, clientY: 0 });
    expect(orbit.actions[0]?.type).toBe("orbit");

    const pan = makeFsm();
    pan.fsm.handleKeyDown("Space", false);
    pan.fsm.handlePointerDown({ pointerId: 1, button: 0, clientX: 0, clientY: 0, shiftKey: false });
    expect(pan.fsm.getState()).toBe("pan");
    pan.fsm.handlePointerUp({ pointerId: 1, clientX: 0, clientY: 0 });
    // Space was used in the drag, so its release must not toggle pause.
    pan.fsm.handleKeyUp("Space");
    expect(pan.actions.some((a) => a.type === "pause")).toBe(false);
  });

  it("maps middle drag to pan and right click/drag to collapse/potential", () => {
    const middle = makeFsm();
    middle.fsm.handlePointerDown({ pointerId: 1, button: 1, clientX: 0, clientY: 0, shiftKey: false });
    expect(middle.fsm.getState()).toBe("pan");

    const rightClick = makeFsm();
    rightClick.fsm.handlePointerDown({ pointerId: 1, button: 2, clientX: 5, clientY: 5, shiftKey: false });
    rightClick.fsm.handlePointerUp({ pointerId: 1, clientX: 5, clientY: 5 });
    expect(rightClick.actions).toEqual([{ type: "collapse", x: 5, y: 5 }]);

    const rightDrag = makeFsm();
    rightDrag.fsm.handlePointerDown({ pointerId: 1, button: 2, clientX: 5, clientY: 5, shiftKey: false });
    rightDrag.fsm.handlePointerMove({ pointerId: 1, clientX: 40, clientY: 6 });
    rightDrag.fsm.handlePointerUp({ pointerId: 1, clientX: 40, clientY: 6 });
    expect(rightDrag.actions.map((a) => a.type)).toEqual(["potential", "potential"]);
  });

  it("emits pause only for an unused space tap and zooms on wheel", () => {
    const { fsm, actions } = makeFsm();
    fsm.handleKeyDown("Space", false);
    fsm.handleKeyUp("Space");
    fsm.handleWheel(120, 3, 4);
    expect(actions).toEqual([
      { type: "pause" },
      { type: "zoom", deltaY: 120, x: 3, y: 4 },
    ]);
  });

  it("cancels a gesture without committing a latent click", () => {
    const { fsm, actions } = makeFsm();
    fsm.handlePointerDown({ pointerId: 1, button: 0, clientX: 0, clientY: 0, shiftKey: false });
    fsm.handlePointerCancel(1);
    expect(actions).toHaveLength(0);
    expect(fsm.getState()).toBe("idle");
  });
});

import {
  ACOUSTIC_WEAR_ENVELOPE_FRAMES,
  ACOUSTIC_WEAR_F_NUMBER,
  FDTD_GRID_CELLS,
} from "@tianyuan/shared-abi";
import {
  ACOUSTIC_WEAR_CELLS,
  ACOUSTIC_WEAR_SIDECAR_BYTES,
  acousticBell,
  acousticScratch,
  apertureRadius,
  cocFraction,
  computeAcousticWearField,
  countActiveScratches,
  crackDirections,
  doubleClickEnvelope,
  scratchStats,
} from "@tianyuan/gpu-optics";

describe("round 12 acoustic wear reference", () => {
  it("declares a 512 KiB sidecar and f/8 aperture", () => {
    expect(ACOUSTIC_WEAR_SIDECAR_BYTES).toBe(256 * 128 * 16);
    expect(ACOUSTIC_WEAR_SIDECAR_BYTES).toBe(512 * 1024);
    expect(ACOUSTIC_WEAR_F_NUMBER).toBe(8);
    expect(ACOUSTIC_WEAR_ENVELOPE_FRAMES).toBe(30);
  });

  it("is strictly silent when pressure is zero", () => {
    const pressure = new Float32Array(FDTD_GRID_CELLS);
    const sidecar = new Float32Array(ACOUSTIC_WEAR_CELLS * 4);
    computeAcousticWearField(
      { pressure, frameIndex: 0, framesSinceDoubleClick: -1, cocT: 0, pixelSize: 1 },
      sidecar,
    );
    expect(countActiveScratches(sidecar)).toBe(0);
    const stats = scratchStats(sidecar);
    expect(stats.max).toBe(0);
    expect(stats.mean).toBe(0);
  });

  it("produces scratches under pressure and blends them by CoC", () => {
    const pressure = new Float32Array(FDTD_GRID_CELLS);
    pressure.fill(0.02);
    const sidecar = new Float32Array(ACOUSTIC_WEAR_CELLS * 4);
    computeAcousticWearField(
      { pressure, frameIndex: 0, framesSinceDoubleClick: -1, cocT: 0, pixelSize: 1 },
      sidecar,
    );
    const near = scratchStats(sidecar);
    expect(near.max).toBeGreaterThan(0);
    computeAcousticWearField(
      { pressure, frameIndex: 0, framesSinceDoubleClick: -1, cocT: 1, pixelSize: 1 },
      sidecar,
    );
    expect(scratchStats(sidecar).max).toBe(0);
  });

  it("ends the double-click envelope after 30 frames", () => {
    expect(doubleClickEnvelope(0)).toBe(1);
    expect(doubleClickEnvelope(15)).toBeCloseTo(0.5, 6);
    expect(doubleClickEnvelope(30)).toBe(0);
    expect(doubleClickEnvelope(31)).toBe(0);
    const pressure = new Float32Array(FDTD_GRID_CELLS);
    const sidecar = new Float32Array(ACOUSTIC_WEAR_CELLS * 4);
    computeAcousticWearField(
      { pressure, frameIndex: 0, framesSinceDoubleClick: 0, cocT: 0, pixelSize: 1 },
      sidecar,
    );
    expect(countActiveScratches(sidecar)).toBeGreaterThan(0);
    computeAcousticWearField(
      { pressure, frameIndex: 0, framesSinceDoubleClick: 30, cocT: 0, pixelSize: 1 },
      sidecar,
    );
    expect(countActiveScratches(sidecar)).toBe(0);
  });

  it("hashes four distinct crack directions and a Gaussian peak", () => {
    const dirs = crackDirections(0x1234, new Float32Array(4));
    expect(new Set(Array.from(dirs).map((v) => v.toFixed(4))).size).toBe(4);
    expect(acousticBell(0, 1)).toBeCloseTo(1, 6);
    expect(acousticBell(1, 1)).toBeLessThan(0.01);
  });

  it("shrinks the aperture and scratch depth-of-field response from f/8 to f/11.4", () => {
    expect(apertureRadius(8)).toBeGreaterThan(apertureRadius(11.4));
    // Smaller aperture (larger f-number) -> less blur at a defocused depth.
    expect(cocFraction(900, 420, 11.4, 18)).toBeLessThan(cocFraction(900, 420, 8, 18));
    // Scratch depth response (focused vs defocused) is significantly smaller at f/11.4.
    const response = (fNumber: number): number => {
      const focused = acousticScratch(0.05, 7, 0, 0, cocFraction(420, 420, fNumber, 18), 0, 1);
      const defocused = acousticScratch(0.05, 7, 0, 0, cocFraction(900, 420, fNumber, 18), 0, 1);
      return Math.abs(focused - defocused);
    };
    expect(response(11.4)).toBeLessThan(response(8));
  });
});

import { describe, expect, it } from "vitest";
import {
  DYNAMIC_ASEMIC_GLYPH_OFFSET,
  MMIO,
  MSDF_ATLAS_CELL_SIZE,
  encodeAsemicEntropyWord,
} from "@tianyuan/shared-abi";
import {
  AsemicMorphEngine,
  CLASSICAL_IDS_ENTRIES,
  CLASSICAL_MOJING_PASSAGES,
  CLASSICAL_ZHOUYI_PASSAGES,
  IDS_OPERATORS,
  RADICAL_OUTLINES,
  bakePlacementsToMsdf64,
  collectIdsLeaves,
  isRealUnicodeCjkCodepoint,
  isRealUnicodeCjkIds,
  parseIds,
  validateIdsPlacement,
} from "../src/index.ts";

describe("Xu Bing IDS & Stroke-Mechanics AsemicMorphEngine", () => {
  it("provides >= 500 classical Hanzi IDS trees, >= 10 topologies, and >= 180 Songti radicals", () => {
    expect(CLASSICAL_IDS_ENTRIES.length).toBeGreaterThanOrEqual(500);
    expect(IDS_OPERATORS.length).toBeGreaterThanOrEqual(10);
    expect(RADICAL_OUTLINES.length).toBeGreaterThanOrEqual(180);

    for (const r of RADICAL_OUTLINES) {
      expect(r.path.length).toBeGreaterThan(0);
      expect(r.strokes).toBeGreaterThanOrEqual(1);
      expect(r.inkWeight).toBeGreaterThan(0);
    }

    const usedOps = new Set<string>();
    for (const entry of CLASSICAL_IDS_ENTRIES) {
      const ast = parseIds(entry.ids);
      expect(validateIdsPlacement(ast)).toBe(true);
      if (ast.kind === "compound") usedOps.add(ast.op);
    }
    expect(usedOps.size).toBeGreaterThanOrEqual(10);
  });

  it("generates 500 pseudo-glyphs with 0% real CJK hits, 0% illegal radical positions, and 100% CoG offset < 8%", () => {
    const engine = new AsemicMorphEngine(0x5449414e5955414en);
    const seenIds = new Set<string>();

    let realCjkHits = 0;
    let illegalSlotCount = 0;
    let cogViolations = 0;
    let maxCogOffset = 0;

    for (let i = 0; i < 500; i += 1) {
      const g = engine.generatePseudoGlyph();
      expect(seenIds.has(g.ids)).toBe(false);
      seenIds.add(g.ids);

      if (isRealUnicodeCjkCodepoint(g.codepoint) || isRealUnicodeCjkIds(g.ids)) {
        realCjkHits += 1;
      }

      if (!validateIdsPlacement(g.ast)) {
        illegalSlotCount += 1;
      }

      // Explicit sanity check on strict directional radicals
      const leaves = collectIdsLeaves(g.ast);
      for (const leaf of leaves) {
        if (leaf.radicalId === "氵" && leaf.slot !== "left") illegalSlotCount += 1;
        if (leaf.radicalId === "刂" && leaf.slot !== "right") illegalSlotCount += 1;
        if (leaf.radicalId === "心_B" && leaf.slot !== "bottom") illegalSlotCount += 1;
        if (leaf.radicalId === "灬" && leaf.slot !== "bottom") illegalSlotCount += 1;
        if (leaf.radicalId === "艹" && leaf.slot !== "top") illegalSlotCount += 1;
      }

      maxCogOffset = Math.max(maxCogOffset, g.cogOffset);
      if (g.cogOffset >= 0.08) {
        cogViolations += 1;
      }
      expect(g.minComponentGap).toBeGreaterThanOrEqual(0);
    }

    expect(realCjkHits).toBe(0);
    expect(illegalSlotCount).toBe(0);
    expect(cogViolations).toBe(0);
    expect(maxCogOffset).toBeLessThan(0.08);
  });

  it("responds live to MMIO ASEMIC_ENTROPY (0x200A) and bakes valid 64x64 Chlumsky MSDF tiles", () => {
    const engine = new AsemicMorphEngine();
    const ram = new Uint16Array(32768);
    const passage = `${CLASSICAL_ZHOUYI_PASSAGES[0]}${CLASSICAL_MOJING_PASSAGES[0]}`;

    const uploadedSlots = new Map<number, Uint8Array>();
    const boundCodepoints = new Map<number, number>();
    const mockTarget = {
      uploadDynamicMsdfSlot(slot: number, rgba: Uint8Array) {
        uploadedSlots.set(slot, rgba);
      },
      setCodepointDynamicGlyph(cp: number, glyphId: number) {
        boundCodepoints.set(cp, glyphId);
      },
    };

    ram[MMIO.ASEMIC_ENTROPY] = encodeAsemicEntropyWord(0.0);
    const e0 = engine.syncFromMmio(ram);
    const res0 = engine.morphClassicalText(passage, e0, mockTarget);
    expect(res0.every((r) => !r.isAsemic)).toBe(true);

    ram[MMIO.ASEMIC_ENTROPY] = encodeAsemicEntropyWord(0.5);
    const eMid = engine.syncFromMmio(ram);
    const resMid = engine.morphClassicalText(passage, eMid, mockTarget);
    const midCount = resMid.filter((r) => r.isAsemic).length;
    expect(midCount).toBeGreaterThan(0);
    expect(midCount).toBeLessThan(resMid.length);

    ram[MMIO.ASEMIC_ENTROPY] = encodeAsemicEntropyWord(1.0);
    const e1 = engine.syncFromMmio(ram);
    const res1 = engine.morphClassicalText(passage, e1, mockTarget);
    expect(res1.every((r) => r.isAsemic)).toBe(true);
    expect(uploadedSlots.size).toBeGreaterThan(10);

    for (const gid of boundCodepoints.values()) {
      expect(gid).toBeGreaterThanOrEqual(DYNAMIC_ASEMIC_GLYPH_OFFSET);
      expect(gid).toBeLessThan(DYNAMIC_ASEMIC_GLYPH_OFFSET + 128);
    }

    // Verify Chlumsky MSDF tile has both inside (>128) and outside (<128) median values
    const denseAsemic =
      res1.find((r) => (r.asemic?.totalStrokes ?? 0) >= 10)?.asemic ?? res1[0]!.asemic!;
    const msdf = bakePlacementsToMsdf64(denseAsemic.placements);
    expect(msdf.byteLength).toBe(MSDF_ATLAS_CELL_SIZE * MSDF_ATLAS_CELL_SIZE * 4);
    let inside = 0;
    let outside = 0;
    for (let i = 0; i < msdf.length; i += 4) {
      const r = msdf[i]!;
      const g = msdf[i + 1]!;
      const b = msdf[i + 2]!;
      const med = Math.max(Math.min(r, g), Math.min(Math.max(r, g), b));
      if (med > 128) inside += 1;
      else if (med < 128) outside += 1;
    }
    expect(inside).toBeGreaterThan(40);
    expect(outside).toBeGreaterThan(1000);
  });
});

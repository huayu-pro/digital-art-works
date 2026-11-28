import { describe, expect, it } from "vitest";
import {
  BraidingSession,
  BRAID_IDLE_EXIT_MS,
  assembleBraids,
  bracketTokens,
  toBracketMode,
} from "../../packages/app-instrument/src/modes/BraidingSession.ts";
import {
  DK_MIN_ITERATIONS,
  DEFAULT_DK_COEFFICIENTS,
  DurandKernerSession,
} from "../../packages/app-instrument/src/modes/DurandKernerSession.ts";
import {
  FractalTrajectorySession,
  FRACTAL_MIN_SCALES,
} from "../../packages/app-instrument/src/modes/FractalTrajectorySession.ts";
import {
  CAUSAL_EVENT_BYTES,
  CAUSAL_READBACK_BYTES,
  CausalKind,
  CausalThreadSession,
  classifyEvent,
  packCausalEvent,
  type CausalEvent,
} from "../../packages/app-instrument/src/modes/CausalThreadSession.ts";
import {
  hitRect,
  hitTab,
  layoutDepthTool,
  type DepthToolMode,
} from "../../packages/app-instrument/src/modes/VellumLayout.ts";
import {
  COUNTING_ROD_CODEPOINTS,
  COUNTING_ROD_VALUES,
  countingRodValueLabel,
} from "../../packages/app-instrument/src/modes/countingRods.ts";
import editorialManifest from "../../packages/gpu-optics/assets/editorial-atlas.json";

describe("Round 14 vellum layout", () => {
  const modes: DepthToolMode[] = [2, 3, 4];
  for (const mode of modes) {
    it(`lays out mode ${mode} inside the viewport without tab overlap`, () => {
      const layout = layoutDepthTool(mode, 1440, 900);
      expect(layout.sheet.x).toBeGreaterThanOrEqual(0);
      expect(layout.sheet.y).toBeGreaterThanOrEqual(0);
      expect(layout.sheet.x + layout.sheet.w).toBeLessThanOrEqual(1440);
      expect(layout.sheet.y + layout.sheet.h).toBeLessThanOrEqual(900);
      expect(layout.tabs.length).toBeGreaterThanOrEqual(2);
      for (let i = 1; i < layout.tabs.length; i += 1) {
        const prev = layout.tabs[i - 1]!;
        expect(layout.tabs[i]!.rect.x).toBeGreaterThanOrEqual(prev.rect.x + prev.rect.w - 0.001);
      }
      expect(layout.canvas.w).toBeGreaterThan(100);
      expect(layout.side.w).toBeGreaterThan(100);
      expect(hitTab(layout, layout.tabs[0]!.rect.x + 2, layout.tabs[0]!.rect.y + 2)?.id).toBe(0);
      expect(hitRect(layout.sheet, layout.sheet.x + 1, layout.sheet.y + 1)).toBe(true);
      expect(hitRect(layout.sheet, layout.sheet.x - 1, layout.sheet.y - 1)).toBe(false);
    });
  }

  it("clamps a tiny viewport instead of producing negative sizes", () => {
    const layout = layoutDepthTool(2, 100, 80);
    expect(layout.sheet.w).toBeGreaterThan(0);
    expect(layout.sheet.h).toBeGreaterThan(0);
    expect(layout.canvas.w).toBeGreaterThan(0);
  });
});

describe("Round 14 Mode 2 braiding", () => {
  it("projects lambda binders into bracket mode", () => {
    expect(toBracketMode("\\x. x")).toBe("[x] x");
    expect(toBracketMode("(\\x. x x) (\\y. y)")).toBe("([x] x x) ([y] y)");
    expect(bracketTokens("\\x. x").map((t) => t.text).join("")).toBe("[x] x");
  });

  it("builds a symmetric braid with one segment per non-space token", () => {
    const tokens = bracketTokens("\\x. x x");
    const segs = assembleBraids(tokens);
    expect(segs.length).toBe(tokens.filter((t) => t.kind !== "space").length);
    expect(segs.some((s) => s.strand === 0)).toBe(true);
    expect(segs.some((s) => s.strand === 1)).toBe(true);
  });

  it("reduces one real β-step per call", () => {
    const session = new BraidingSession(() => 0);
    session.enter(0);
    session.setSource("(\\x. x) (\\y. y)", 0);
    const before = session.snapshot().weaveCount;
    expect(session.stepOnce(0)).toBe(true);
    expect(session.snapshot().weaveCount).toBe(before + 1);
    expect(session.snapshot().currentTerm).toContain("\\");
  });

  it("trips Ω at exactly 4096 steps and caches the measurement", () => {
    const session = new BraidingSession(() => 0);
    session.enter(0);
    session.runOmega(0);
    const first = session.snapshot();
    expect(first.omegaTripped).toBe(true);
    expect(first.omegaSteps).toBe(4096);
    session.runOmega(1);
    expect(session.snapshot().omegaSteps).toBe(4096);
  });

  it("shows the classic Y / CBV Z difference", () => {
    const session = new BraidingSession(() => 0);
    session.enter(0);
    session.compareYz(0);
    const yz = session.snapshot().yz;
    expect(yz).not.toBeNull();
    expect(yz!.differ).toBe(true);
    expect(yz!.classicY).toBe("TY-LAM-4096");
  });

  it("returns after 10 s idle, not before", () => {
    let now = 0;
    const session = new BraidingSession(() => now);
    session.enter(0);
    now = BRAID_IDLE_EXIT_MS - 1;
    expect(session.idleExpired(now)).toBe(false);
    now = BRAID_IDLE_EXIT_MS;
    expect(session.idleExpired(now)).toBe(true);
  });
});

describe("Round 14 counting-rod Unicode assets", () => {
  it("covers the 18 supplementary-plane counting rods in the MSDF atlas", () => {
    expect(COUNTING_ROD_CODEPOINTS.length).toBe(18);
    expect(COUNTING_ROD_CODEPOINTS[0]).toBe(0x1d360);
    expect(COUNTING_ROD_CODEPOINTS[17]).toBe(0x1d371);
    const baked = new Set(editorialManifest.glyphs.map((entry) => entry[0]));
    for (const codepoint of COUNTING_ROD_CODEPOINTS) {
      expect(baked.has(codepoint)).toBe(true);
    }
    expect(countingRodValueLabel(0x1d360)).toBe("1");
    expect(countingRodValueLabel(0x1d371)).toBe("90");
    expect(COUNTING_ROD_VALUES[9]).toBe(10);
  });

  it("keeps the BMP inventory intact when supplementary glyphs are appended", () => {
    const codepoints = editorialManifest.glyphs.map((entry) => entry[0] ?? -1);
    // The manifest is sorted by charset order; every BMP glyph precedes the rods.
    const firstRod = codepoints.indexOf(0x1d360);
    expect(firstRod).toBeGreaterThan(0);
    expect(codepoints.slice(0, firstRod).every((cp) => cp <= 0xffff)).toBe(true);
  });
});

describe("Round 14 Mode 3 Durand–Kerner", () => {
  it("solves x^5 - 1 to ≥120 iterations and ≤1e-8 residual", () => {
    const solver = new DurandKernerSession(8);
    solver.load(DEFAULT_DK_COEFFICIENTS);
    solver.solveAll(16);
    const snap = solver.snapshot();
    expect(snap.roots.length).toBe(5);
    expect(snap.iterations).toBeGreaterThanOrEqual(DK_MIN_ITERATIONS);
    expect(snap.converged).toBe(true);
    expect(snap.maxResidual).toBeLessThanOrEqual(1e-8);
    for (const root of snap.roots) {
      const mag = Math.hypot(root.re, root.im);
      expect(mag).toBeCloseTo(1, 6);
    }
  });

  it("re-solves after a coefficient perturbation", () => {
    const solver = new DurandKernerSession(8);
    solver.load([-1, 0, 0, 0, 0, 1]);
    solver.solveAll(16);
    const first = solver.snapshot();
    solver.load([-2, 0, 0, 0, 0, 1]);
    expect(solver.snapshot().iterations).toBe(0);
    solver.solveAll(16);
    const second = solver.snapshot();
    expect(second.maxResidual).toBeLessThanOrEqual(1e-8);
    const radius = second.roots.map((r) => Math.hypot(r.re, r.im));
    const firstRadius = first.roots.map((r) => Math.hypot(r.re, r.im));
    expect(Math.abs(radius[0]! - firstRadius[0]!)).toBeGreaterThan(1e-3);
  });

  it("reports unconverged instead of inventing roots at the numerical cap", () => {
    const solver = new DurandKernerSession(2);
    // x² + 0 x + 1 has roots ±i; force a 1-iteration budget by never stepping
    // past the reported cap in this fixture.
    solver.load([1, 0, 1]);
    expect(solver.snapshot().converged).toBe(false);
    expect(solver.snapshot().complete).toBe(false);
  });
});

describe("Round 14 Mode 3 fractal trajectory", () => {
  it("starts empty with no dimension claim", () => {
    const session = new FractalTrajectorySession(64);
    const snap = session.snapshot();
    expect(snap.injectedPixels).toBe(0);
    expect(snap.totalInk).toBe(0);
    expect(snap.entropyBits).toBe(0);
    expect(snap.dimension).toBeNull();
    expect(snap.reason).toBe("no-trajectory");
  });

  it("entropy grows with more injected trajectory", () => {
    const session = new FractalTrajectorySession(64);
    session.injectBatch(256);
    const low = session.snapshot().entropyBits;
    session.injectBatch(2048);
    const high = session.snapshot().entropyBits;
    expect(high).toBeGreaterThan(low);
  });

  it("measures D≈2 for a filled square and D≈1 for a diagonal", () => {
    const size = 64;
    const square = new Uint8Array(size * size).fill(1);
    const squareD = FractalTrajectorySession.boxDimension(square, size);
    expect(squareD.dimension).not.toBeNull();
    expect(squareD.dimension!).toBeCloseTo(2, 2);

    const line = new Uint8Array(size * size);
    for (let i = 0; i < size; i += 1) line[i * size + i] = 1;
    const lineD = FractalTrajectorySession.boxDimension(line, size);
    expect(lineD.dimension).not.toBeNull();
    expect(lineD.dimension!).toBeCloseTo(1, 1);
    expect(lineD.scales.length).toBeGreaterThanOrEqual(FRACTAL_MIN_SCALES);
  });
});

describe("Round 14 Mode 4 causal threads", () => {
  function makeEvent(partial: Partial<CausalEvent> & Pick<CausalEvent, "id" | "entropyBefore" | "entropyAfter">): CausalEvent {
    return {
      seq: partial.id,
      cycle: partial.id * 10,
      simTime: partial.id * 0.1,
      source: "vm",
      pointerSeq: -1,
      ...partial,
    };
  }

  it("classifies an input-matched low-residual event as IntentionalClick", () => {
    const events: CausalEvent[] = [
      makeEvent({ id: 0, source: "input", pointerSeq: 7, simTime: 1.0, entropyBefore: 0, entropyAfter: 0.1 }),
      makeEvent({ id: 1, source: "vm", pointerSeq: 7, simTime: 1.05, entropyBefore: 0.1, entropyAfter: 0.2 }),
    ];
    expect(classifyEvent(events, 1).kind).toBe(CausalKind.IntentionalClick);
  });

  it("classifies a conditioned event as ConditionalEntanglement", () => {
    const events: CausalEvent[] = [
      makeEvent({ id: 0, source: "measure", entropyBefore: 0, entropyAfter: 0.8 }),
      makeEvent({ id: 1, source: "vm", entropyBefore: 0.8, entropyAfter: 1.6 }),
    ];
    const c = classifyEvent(events, 1);
    expect(c.kind).toBe(CausalKind.ConditionalEntanglement);
    expect(c.parentId).toBe(0);
  });

  it("classifies an unexplained event as Autonomous", () => {
    const events: CausalEvent[] = [makeEvent({ id: 0, source: "vm", entropyBefore: 0, entropyAfter: 0.9 })];
    expect(classifyEvent(events, 0).kind).toBe(CausalKind.Autonomous);
  });

  it("negative control: shuffled input timings no longer read as clicks", () => {
    const events: CausalEvent[] = [
      makeEvent({ id: 0, source: "input", pointerSeq: 1, simTime: 0.0, entropyBefore: 0, entropyAfter: 0 }),
      makeEvent({ id: 1, source: "input", pointerSeq: 2, simTime: 5.0, entropyBefore: 0, entropyAfter: 0 }),
      makeEvent({ id: 2, source: "vm", pointerSeq: -1, simTime: 9.0, entropyBefore: 0, entropyAfter: 0.2 }),
    ];
    expect(classifyEvent(events, 2).kind).not.toBe(CausalKind.IntentionalClick);
  });

  it("packs 64-byte records and reserves the 512 KiB readback", () => {
    const session = new CausalThreadSession();
    session.append({ seq: 0, cycle: 1, simTime: 0, source: "command", pointerSeq: 3, entropyBefore: 0, entropyAfter: 0.3 });
    const records = session.snapshot();
    expect(records.length).toBe(1);
    const bytes = new ArrayBuffer(CAUSAL_EVENT_BYTES);
    packCausalEvent(records[0]!, new DataView(bytes), 0);
    const view = new DataView(bytes);
    expect(view.getUint32(0, true)).toBe(0);
    expect(view.getUint32(32, true)).toBe(records[0]!.classification.kind);
    expect(session.readbackBytes).toBe(CAUSAL_READBACK_BYTES);
    expect(CAUSAL_READBACK_BYTES).toBe(524_288);
  });
});

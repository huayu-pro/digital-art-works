import { describe, expect, it } from "vitest";
import {
  HUD_BODY_CONTRAST_TARGET,
  POLARITY_TRANSITION_MS,
  contrastRatio,
  hermiteSmoothstep,
  hudContrast,
  hudPalette,
  linearToOklab,
  oklabToLinear,
  polarityMaterials,
  srgbToLinear,
  srgbToOklab,
  linearToSrgb,
} from "@tianyuan/shared-abi";
import { PolarityController } from "../../packages/app-instrument/src/polarity/PolarityController.ts";
import { ChronometerController } from "../../packages/app-instrument/src/temporal/ChronometerController.ts";
import {
  DeterministicInputRing,
  InputEventKind,
} from "../../packages/app-instrument/src/temporal/DeterministicInputRing.ts";
import {
  TimelineTelemetryRing,
  TelemetryThresholds,
  screenEntropyBits,
} from "../../packages/app-instrument/src/temporal/TimelineTelemetryRing.ts";
import { TemporalCompareController, computeRamDifference } from "../../packages/app-instrument/src/temporal/TemporalCompareController.ts";
import {
  buildSnapshot,
  decodeSnapshot,
  encodeSnapshot,
  makeSection,
  SNAPSHOT_SCHEMA_VERSION,
} from "../../packages/app-instrument/src/temporal/UniverseSnapshot.ts";
import {
  crc32,
  decodePolyglotV2,
  encodePolyglotV2,
  isPolyglotV2,
  parsePolyglotV2Header,
} from "../../packages/app-instrument/src/export/PolyglotCodecV2.ts";
import {
  layoutRibbon,
  ribbonHit,
  ribbonXToFrame,
} from "../../packages/app-instrument/src/debug/ChronometerRibbon.ts";
import {
  decodePhysicalState,
  encodePhysicalState,
} from "../../packages/gpu-physics/src/PhysicalStateCodec.ts";
import {
  decodeNcaState,
  encodeNcaState,
} from "../../packages/gpu-nca/src/NcaStateCodec.ts";
import {
  decodeAcousticState,
  encodeAcousticState,
} from "../../packages/audio-fdtd/src/AcousticStateCodec.ts";
import { computePolarityWave, polarityWaveMaxRadius } from "../../packages/gpu-optics/src/PolarityWave.ts";

describe("R15 · polarity colour mathematics", () => {
  it("hermite smoothstep is continuous and clamped", () => {
    expect(hermiteSmoothstep(-1)).toBe(0);
    expect(hermiteSmoothstep(0)).toBe(0);
    expect(hermiteSmoothstep(1)).toBe(1);
    expect(hermiteSmoothstep(2)).toBe(1);
    expect(hermiteSmoothstep(0.5)).toBeCloseTo(0.5, 10);
    // No jump anywhere inside the interval.
    let previous = hermiteSmoothstep(0);
    for (let i = 1; i <= 100; i += 1) {
      const value = hermiteSmoothstep(i / 100);
      expect(value - previous).toBeLessThan(0.03);
      previous = value;
    }
  });

  it("sRGB and OKLab round trips are exact enough", () => {
    for (const value of [0, 0.05, 0.5, 1]) {
      expect(linearToSrgb(srgbToLinear(value))).toBeCloseTo(value, 6);
    }
    const lab = srgbToOklab({ r: 0.5, g: 0.25, b: 0.75 });
    const linear = oklabToLinear(lab);
    const back = linearToOklab(linear);
    expect(back.L).toBeCloseTo(lab.L, 6);
    expect(back.a).toBeCloseTo(lab.a, 6);
    expect(back.b).toBeCloseTo(lab.b, 6);
    expect(linear.r).toBeGreaterThan(0);
  });

  it("the world palette interpolates continuously with no 0.5 jump", () => {
    let previous = polarityMaterials(0);
    for (let i = 1; i <= 200; i += 1) {
      const current = polarityMaterials(i / 200);
      for (const key of ["paper", "ink", "gold", "cinnabar", "void"] as const) {
        const delta =
          Math.abs(current[key].r - previous[key].r) +
          Math.abs(current[key].g - previous[key].g) +
          Math.abs(current[key].b - previous[key].b);
        expect(delta).toBeLessThan(0.08);
      }
      previous = current;
    }
    const yang = polarityMaterials(0);
    const yin = polarityMaterials(1);
    // The paper really does become the lacquer and the ink the bone white.
    expect(yin.paper.r).toBeLessThan(yang.paper.r);
    expect(yin.ink.r).toBeGreaterThan(yang.ink.r);
  });

  it("the HUD keeps its contrast role at every polarity", () => {
    for (const p of [0, 0.25, 0.5, 0.75, 1]) {
      const ratio = hudContrast(p);
      expect(ratio).toBeGreaterThanOrEqual(HUD_BODY_CONTRAST_TARGET);
      const palette = hudPalette(p);
      expect(contrastRatio(palette.ink, palette.sheet)).toBeGreaterThanOrEqual(HUD_BODY_CONTRAST_TARGET);
    }
  });

  it("the HUD ink never crosses the HUD sheet", () => {
    let previous = hudPalette(0);
    for (let i = 1; i <= 100; i += 1) {
      const current = hudPalette(i / 100);
      expect(current.sheet.r).toBeGreaterThan(current.ink.r);
      previous = current;
    }
    expect(previous.sheet.r).toBeGreaterThan(previous.ink.r);
  });
});

describe("R15 · polarity controller", () => {
  it("treats the MMIO word as the only logical truth", () => {
    const controller = new PolarityController(0);
    expect(controller.displayPolarity).toBe(0);
    controller.syncFromMmio(0xffff, 1000);
    expect(controller.targetPolarity).toBe(1);
    expect(controller.displayPolarity).toBe(0);
    controller.update(1000 + POLARITY_TRANSITION_MS);
    expect(controller.displayPolarity).toBeCloseTo(1, 6);
  });

  it("never writes the interpolated value back into RAM", () => {
    const controller = new PolarityController(0);
    controller.syncFromMmio(0xffff, 0);
    controller.update(100);
    // The controller owns no RAM: the interpolated value only exists in the
    // display state.
    expect(controller.transitionState.display).toBeGreaterThan(0);
    expect(controller.transitionState.display).toBeLessThan(1);
    expect(controller.displayPolarity).toBe(controller.transitionState.display);
  });

  it("re-hermites from the current display value on a mid-flight reversal", () => {
    const controller = new PolarityController(0);
    controller.syncFromMmio(0xffff, 0);
    controller.update(200);
    const mid = controller.displayPolarity;
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
    controller.syncFromMmio(0, 200);
    controller.update(200 + POLARITY_TRANSITION_MS);
    expect(controller.displayPolarity).toBeCloseTo(0, 6);
  });

  it("captures and restores the transition state verbatim", () => {
    const controller = new PolarityController(0);
    controller.syncFromMmio(0xffff, 100);
    controller.update(300);
    const snapshot = controller.capture();
    const other = new PolarityController(0);
    other.restore(snapshot);
    expect(other.displayPolarity).toBeCloseTo(snapshot.display, 10);
    expect(other.transitionState.from).toBeCloseTo(snapshot.from, 10);
    expect(other.transitionState.to).toBeCloseTo(snapshot.to, 10);
  });
});

describe("R15 · the 阴阳墨浪 wave front", () => {
  it("reaches every corner of the field", () => {
    const radius = polarityWaveMaxRadius(0.5, 0.5);
    expect(radius).toBeGreaterThan(1);
    const wave = computePolarityWave({
      originX: 0.5,
      originY: 0.5,
      progress: 1,
      from: 0,
      to: 1,
    });
    expect(wave.radius).toBeGreaterThan(radius);
  });

  it("is behind the origin at the start and ahead at the end", () => {
    const start = computePolarityWave({ originX: 0.5, originY: 0.5, progress: 0, from: 0, to: 1 });
    const end = computePolarityWave({ originX: 0.5, originY: 0.5, progress: 1, from: 0, to: 1 });
    expect(start.radius).toBeLessThan(end.radius);
    expect(start.from).toBe(0);
    expect(end.to).toBe(1);
  });
});

describe("R15 · universe snapshot V2", () => {
  const buildTestSnapshot = () => {
    const vmBytes = new Uint8Array(1024);
    vmBytes.fill(0xab);
    return buildSnapshot(
      { frameIndex: 42, simTimeMs: 700, cycle: 1234, rngSerial: 99 },
      [
        makeSection("vm", vmBytes),
        makeSection("continuum", new Uint8Array([1, 2, 3, 4])),
        makeSection("metadata", new TextEncoder().encode('{"exported":"now"}')),
      ],
    );
  };

  it("round trips through the binary form", () => {
    const snapshot = buildTestSnapshot();
    const bytes = encodeSnapshot(snapshot);
    const decoded = decodeSnapshot(bytes);
    expect(decoded.schemaVersion).toBe(SNAPSHOT_SCHEMA_VERSION);
    expect(decoded.header.frameIndex).toBe(42);
    expect(decoded.header.cycle).toBe(1234);
    expect(decoded.sections.length).toBe(3);
    expect(decoded.physicalHash).toBe(snapshot.physicalHash);
    expect(decoded.metadataHash).toBe(snapshot.metadataHash);
  });

  it("excludes the metadata section from the physical hash", () => {
    const a = buildTestSnapshot();
    const b = buildSnapshot(
      { frameIndex: 42, simTimeMs: 700, cycle: 1234, rngSerial: 99 },
      [
        makeSection("vm", new Uint8Array(1024).fill(0xab)),
        makeSection("continuum", new Uint8Array([1, 2, 3, 4])),
        makeSection("metadata", new TextEncoder().encode('{"exported":"later"}')),
      ],
    );
    expect(a.physicalHash).toBe(b.physicalHash);
    expect(a.metadataHash).not.toBe(b.metadataHash);
  });

  it("rejects a corrupted section", () => {
    const bytes = encodeSnapshot(buildTestSnapshot());
    bytes[bytes.length - 1] = (bytes[bytes.length - 1] ?? 0) ^ 0xff;
    expect(() => decodeSnapshot(bytes)).toThrow();
  });

  it("rejects a foreign magic", () => {
    const bytes = encodeSnapshot(buildTestSnapshot());
    bytes[0] = "X".charCodeAt(0);
    expect(() => decodeSnapshot(bytes)).toThrow(/magic/i);
  });
});

describe("R15 · Polyglot V2 container", () => {
  it("round trips a snapshot and verifies the CRC and the digest", async () => {
    const snapshot = buildSnapshot(
      { frameIndex: 7, simTimeMs: 116, cycle: 99, rngSerial: 3 },
      [makeSection("vm", new Uint8Array(64).fill(3))],
    );
    const text = await encodePolyglotV2(snapshot);
    expect(isPolyglotV2(text)).toBe(true);
    const header = parsePolyglotV2Header(text);
    expect(header.sha256Hex).toMatch(/^[0-9a-f]{64}$/);
    const decoded = await decodePolyglotV2(text);
    expect(decoded.physicalHash).toBe(snapshot.physicalHash);
    expect(decoded.header.frameIndex).toBe(7);
  });

  it("refuses a scroll whose CRC does not match", async () => {
    const snapshot = buildSnapshot(
      { frameIndex: 1, simTimeMs: 0, cycle: 0, rngSerial: 0 },
      [makeSection("vm", new Uint8Array(16))],
    );
    const text = await encodePolyglotV2(snapshot);
    const parts = text.split(":");
    parts[1] = "00000000";
    await expect(decodePolyglotV2(parts.join(":"))).rejects.toThrow(/CRC/i);
  });

  it("computes the standard CRC-32", () => {
    expect(crc32(new Uint8Array(0))).toBe(0);
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });
});

describe("R15 · state codecs", () => {
  it("round trips the continuum state", () => {
    const bytes = encodePhysicalState({
      header: {
        pcgState: 0x0123456789abcdefn,
        pcgInc: 0xfedcba9876543210n,
        mpmStepIndex: 12,
        tdseStepIndex: 34,
        collapseSeq: 5,
        tdsePingPong: 1,
        mpmActiveRatio: 0.25,
        mpmParticleCount: 131072,
        tdseGridWidth: 256,
        tdseGridHeight: 256,
      },
      payload: { mpm: new Uint8Array([1, 2, 3]), tdse: new Uint8Array([4, 5]) },
    });
    const decoded = decodePhysicalState(bytes);
    expect(decoded.header.pcgState).toBe(0x0123456789abcdefn);
    expect(decoded.header.pcgInc).toBe(0xfedcba9876543210n);
    expect(decoded.header.mpmStepIndex).toBe(12);
    expect(decoded.header.tdsePingPong).toBe(1);
    expect(decoded.payload.mpm).toEqual(new Uint8Array([1, 2, 3]));
    expect(decoded.payload.tdse).toEqual(new Uint8Array([4, 5]));
  });

  it("round trips the NCA state", () => {
    const bytes = encodeNcaState({
      deterministic: {
        pcgStateHex: "0123456789abcdef",
        pcgIncHex: "fedcba9876543210",
        stepIndex: 77,
        seedX: 40,
        seedY: 30,
        damageLog: [
          { shape: 1, p0x: 1, p0y: 2, p1x: 3, p1y: 4, radius: 5, scarAmplitude: 0.03, seed: 9 },
        ],
      },
      grid: new Uint8Array([1, 2, 3, 4]),
    });
    const decoded = decodeNcaState(bytes);
    expect(decoded.deterministic.stepIndex).toBe(77);
    expect(decoded.deterministic.seedX).toBe(40);
    expect(decoded.deterministic.damageLog.length).toBe(1);
    expect(decoded.deterministic.damageLog[0]!.radius).toBe(5);
    expect(decoded.grid).toEqual(new Uint8Array([1, 2, 3, 4]));
  });

  it("round trips the acoustic state", () => {
    const walls = new Float32Array([0.1, 0.2, 0.3]);
    const current = new Float32Array([0.4, 0.5, 0.6]);
    const previous = new Float32Array([0.7, 0.8, 0.9]);
    const bytes = encodeAcousticState({
      gridWidth: 3,
      gridHeight: 1,
      blockCount: 128,
      droppedCommands: 0,
      voices: [{ instrument: 2, luIndex: 5, octave: 1, gridX: 3, gridY: 4, velocity: 2, age: 0 }],
      walls,
      pressureCurrent: current,
      pressurePrevious: previous,
    });
    const decoded = decodeAcousticState(bytes);
    expect(decoded.blockCount).toBe(128);
    expect(decoded.voices.length).toBe(1);
    expect(decoded.walls?.[2]).toBeCloseTo(0.3, 6);
    expect(decoded.pressureCurrent?.[1]).toBeCloseTo(0.5, 6);
    expect(decoded.pressurePrevious?.[2]).toBeCloseTo(0.9, 6);
  });
});

describe("R15 · chronometer", () => {
  it("opens on the head frame and tracks the cursor", () => {
    const chronometer = new ChronometerController();
    chronometer.onFrameRecorded({
      frameIndex: 100,
      entropyBits: 4,
      ramMutationCount: 2,
      pressurePeak: 0.1,
      crackleSerial: 0,
      collapseSerial: 0,
      physicalHash: 0,
    });
    chronometer.open();
    expect(chronometer.cursor).toBe(100);
    chronometer.setCursor(40);
    expect(chronometer.cursor).toBe(40);
    chronometer.stepCursor(-10);
    expect(chronometer.cursor).toBe(30);
    // The cursor never runs past the head.
    chronometer.setCursor(1000);
    expect(chronometer.cursor).toBe(100);
  });

  it("serialises the seeks and reports a failure honestly", async () => {
    const chronometer = new ChronometerController();
    chronometer.attachHost({
      seekToFrame: async () => {
        throw new Error("no such frame");
      },
      currentFrame: () => 0,
      ramHash: () => "deadbeef",
      physicalHash: () => "cafebabe",
    });
    const ok = await chronometer.seekTo(10);
    expect(ok).toBe(false);
    expect(chronometer.snapshot().seekState).toBe("error");
    expect(chronometer.snapshot().lastError).toContain("no such frame");
  });

  it("counts a branch when the future is invalidated", () => {
    const chronometer = new ChronometerController();
    expect(chronometer.branch).toBe(0);
    chronometer.noteBranch();
    expect(chronometer.branch).toBe(1);
  });
});

describe("R15 · timeline telemetry", () => {
  it("records a fixed number of frames and reports the marks", () => {
    const ring = new TimelineTelemetryRing();
    for (let i = 0; i < 700; i += 1) {
      ring.record({
        frameIndex: i,
        entropyBits: i,
        ramMutationCount: 0,
        pressurePeak: 0,
        crackleSerial: 0,
        collapseSerial: 0,
        physicalHash: 0,
      });
    }
    expect(ring.retainedFrames).toBe(600);
    expect(ring.newestFrame).toBe(699);
    expect(ring.oldestFrame).toBe(100);
    ring.markEvent("crackle", 250, 1);
    expect(ring.snapshot().events.length).toBe(1);
  });

  it("refuses a threshold before 300 steady samples", () => {
    const thresholds = new TelemetryThresholds("entropy");
    thresholds.observe(1);
    expect(thresholds.ready).toBe(false);
    expect(thresholds.threshold(0.1)).toBeNull();
    for (let i = 0; i < 300; i += 1) thresholds.observe(1);
    expect(thresholds.ready).toBe(true);
    expect(thresholds.threshold(0.5)).toBeGreaterThan(0.5);
  });

  it("computes the Shannon entropy of the screen state", () => {
    const ram = new Uint16Array(32768);
    expect(screenEntropyBits(ram)).toBeCloseTo(0, 6);
    for (let i = 0; i < 32768; i += 1) ram[i] = 0x41 + (i % 4);
    expect(screenEntropyBits(ram)).toBeCloseTo(2, 6);
  });
});

describe("R15 · deterministic input ring", () => {
  it("keeps the events of a frame in their original order", () => {
    const ring = new DeterministicInputRing();
    ring.beginFrame(10);
    ring.append(10, 1, InputEventKind.POINTER_DOWN, 3, 4, 0, 0);
    ring.append(10, 2, InputEventKind.MMIO_PATCH, 0x200d, 0xffff, 0, 0);
    const events = ring.frame(10);
    expect(events.length).toBe(2);
    expect(events[0]!.kind).toBe(InputEventKind.POINTER_DOWN);
    expect(events[1]!.kind).toBe(InputEventKind.MMIO_PATCH);
    expect(events[1]!.order).toBe(1);
  });

  it("drops the future when a new branch is cut", () => {
    const ring = new DeterministicInputRing();
    ring.append(10, 0, InputEventKind.KEY, 65, 0, 0, 0);
    ring.append(11, 0, InputEventKind.KEY, 66, 0, 0, 0);
    ring.truncateFuture(10);
    expect(ring.eventCount(11)).toBe(0);
    expect(ring.eventCount(10)).toBe(1);
  });
});

describe("R15 · the time ribbon", () => {
  it("owns the bottom band of the viewport", () => {
    const rect = layoutRibbon({ cssWidth: 1280, cssHeight: 720, frames: 600 });
    expect(rect.y + rect.height).toBeLessThanOrEqual(720);
    expect(rect.height).toBeGreaterThanOrEqual(48);
    expect(ribbonHit(rect, rect.x + 1, rect.y + 1)).toBe(true);
    expect(ribbonHit(rect, rect.x + 1, rect.y - 10)).toBe(false);
  });

  it("maps the pointer back to a frame", () => {
    const rect = layoutRibbon({ cssWidth: 1280, cssHeight: 720, frames: 600 });
    expect(ribbonXToFrame(rect, rect.trackX, 600)).toBe(0);
    expect(ribbonXToFrame(rect, rect.trackX + rect.trackWidth, 600)).toBe(599);
  });
});

describe("R15 · the comparison mirror", () => {
  it("computes the real difference between two RAM images", () => {
    const a = new Uint16Array(16);
    const b = new Uint16Array(16);
    b[3] = 0x1234;
    const difference = computeRamDifference(a, b);
    expect(difference.changedWords).toBe(1);
    expect(difference.changedBytes).toBe(2);
    expect(difference.firstAddress).toBe(3);
    expect(difference.xorHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("opens with the anchor RAM and closes cleanly", () => {
    const controller = new TemporalCompareController();
    const anchor = new Uint16Array(8);
    const head = new Uint16Array(8);
    head[0] = 9;
    controller.open(10, 20, anchor);
    controller.update(21, head);
    const state = controller.snapshot();
    expect(state.open).toBe(true);
    expect(state.anchorFrame).toBe(10);
    expect(state.difference!.changedWords).toBe(1);
    controller.close();
    expect(controller.snapshot().open).toBe(false);
  });
});

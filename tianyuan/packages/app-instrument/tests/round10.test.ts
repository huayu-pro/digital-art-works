import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { MMIO, SCREEN_COLS, SCREEN_ROWS } from "@tianyuan/shared-abi";
import {
  CosmicClock,
  datetimeToJd,
  initSimWasm,
  solarAltitudeDeg,
} from "@tianyuan/sim-wasm";
import { instantiateTianyuan } from "@tianyuan/vm-tianyuan16";
import {
  GENESIS_DURATION_SEC,
  SilentGenesisFSM,
  computeSolarTermCosmicConfig,
} from "../src/boot/SilentGenesisFSM.ts";
import {
  TIMELINE_HARD_CAP_BYTES,
  TimeTravelRing,
  type TimelineExtraState,
} from "../src/debug/TimeTravelRing.ts";
import {
  PolyglotArchiver,
  findGoldenColophonRegion,
  generateShoushanSealGeometry,
  isFullWidthCodepoint,
  ramToLeBytes,
  sha256Hex,
} from "../src/export/PolyglotArchiver.ts";
import { AccessibilityNarrator } from "../src/governor/AccessibilityNarrator.ts";
import { AdaptiveGovernor } from "../src/governor/AdaptiveGovernor.ts";

const VM_WASM = readFileSync(
  fileURLToPath(new URL("../../vm-tianyuan16/pkg/vm_tianyuan16_bg.wasm", import.meta.url)),
);
const SIM_WASM = readFileSync(
  fileURLToPath(new URL("../../sim-wasm/pkg/sim_wasm_bg.wasm", import.meta.url)),
);

function displayCols(line: string): number {
  let cols = 0;
  for (let i = 0; i < line.length; i += 1) {
    cols += isFullWidthCodepoint(line.charCodeAt(i)) ? 2 : 1;
  }
  return cols;
}

describe("Round 10 Core Subsystems", () => {
  it("SilentGenesisFSM selects daylight Xuan vs nocturnal obsidian and unfolds 4.8s causal order", async () => {
    await initSimWasm(SIM_WASM);
    const jdNoon = datetimeToJd(2026, 11, 27, 4, 0, 0); // Beijing 12:00 CST
    const jdNight = datetimeToJd(2026, 11, 27, 16, 0, 0); // Beijing 00:00 CST
    expect(solarAltitudeDeg(jdNoon, 39.9042, 116.4074)).toBeGreaterThan(20);
    expect(solarAltitudeDeg(jdNight, 39.9042, 116.4074)).toBeLessThan(-40);

    const fsmDay = new SilentGenesisFSM({
      initialJdUt: jdNoon,
      observerLatDeg: 39.9042,
      observerLonDeg: 116.4074,
    });
    expect(fsmDay.tone.isDaylight).toBe(true);
    expect(fsmDay.tone.bgCssHex).toBe("#dfd8c4");

    const fsmNight = new SilentGenesisFSM({
      initialJdUt: jdNight,
      observerLatDeg: 39.9042,
      observerLonDeg: 116.4074,
    });
    expect(fsmNight.tone.isDaylight).toBe(false);
    expect(fsmNight.tone.bgCssHex).toBe("#030304");

    let audioUnlocked = false;
    const e0 = fsmDay.update(1000);
    expect(e0.phase).toBe("DORMANT");
    expect(e0.vmCyclesBudget).toBe(0);
    expect(e0.opticsExposureScale).toBe(0);

    expect(
      fsmDay.awaken(1000, () => {
        audioUnlocked = true;
      }),
    ).toBe(true);
    expect(audioUnlocked).toBe(true);

    // Frame 0: single 0x0000 fetch pulse
    const e1 = fsmDay.update(1000);
    expect(e1.phase).toBe("IGNITING");
    expect(e1.shouldTriggerFirstFetchPulse).toBe(true);
    expect(e1.vmCyclesBudget).toBe(1);
    expect(e1.shouldTriggerFundamental).toBe(false);

    // At 1.0s: FDTD cavity fundamental unlocked
    const e2 = fsmDay.update(2000);
    expect(e2.shouldTriggerFundamental).toBe(true);
    expect(e2.acousticGainFactor).toBeGreaterThan(0);

    // At 2.5s: Radiance Cascades bounce rising
    const e3 = fsmDay.update(3500);
    expect(e3.opticsExposureScale).toBeGreaterThan(0.4);
    expect(e3.opticsBounceGain).toBeGreaterThan(0.1);

    // At 3.2s: Solar Term cosmic configuration triggers
    const e4 = fsmDay.update(4200);
    expect(e4.shouldApplySolarTermConfig).toBe(true);

    // At >= 4.8s: ACTIVE steady-state
    const e5 = fsmDay.update(1000 + GENESIS_DURATION_SEC * 1000 + 20);
    expect(e5.phase).toBe("ACTIVE");
    expect(e5.progress).toBe(1);
    expect(e5.scaleReveal).toBe(1);

    const cfg = computeSolarTermCosmicConfig(16, 245, 25);
    expect(cfg.luIndex).toBe(4);
    expect(cfg.nightPolarityWord).toBe(0);
  });

  it("TimeTravelRing stays strictly < 32 MB and achieves bit-exact 600-frame XOR rewind & micro-cycle stepping", async () => {
    await initSimWasm(SIM_WASM);
    const vm = await instantiateTianyuan(VM_WASM);
    const clock = new CosmicClock(datetimeToJd(2026, 11, 27, 4, 0, 0), 39.9042, 116.4074);

    const ring = new TimeTravelRing();
    expect(ring.allocatedBytes).toBeLessThan(TIMELINE_HARD_CAP_BYTES);
    console.info(
      `[bench] TimeTravelRing pre-allocated ${(ring.allocatedBytes / (1024 * 1024)).toFixed(2)} MiB (< 32 MiB)`,
    );

    let frameIdx = 0;
    const captureExtra = (): TimelineExtraState => {
      const snap = clock.snapshot();
      return {
        cosmicJdUt: snap.jdUt,
        cosmicDriftTotal: snap.intercalaryDriftTotal,
        scaleLog10: 0,
        frameIndex: frameIdx,
        physicsSeedLo: 1,
        mpmPcgState: 10n,
        mpmPcgInc: 11n,
        mpmStepIndex: frameIdx,
        tdseStepIndex: frameIdx,
        tdseCollapseSeq: 0,
        ncaPcgState: 20n,
        ncaPcgInc: 21n,
        ncaStepIndex: frameIdx + 48,
      };
    };
    const restoreExtra = (extra: TimelineExtraState): void => {
      clock.restoreState(extra.cosmicJdUt, extra.cosmicDriftTotal);
      frameIdx = extra.frameIndex;
    };
    const stepOneDetFrame = (): TimelineExtraState => {
      vm.stepCycles(2048);
      const drift = clock.advanceDays((1 / 60) * 0.15);
      vm.addIntercalaryDrift(drift);
      frameIdx += 1;
      return captureExtra();
    };

    ring.reset(vm, captureExtra());

    // Advance 300 frames and record XOR deltas
    for (let f = 0; f < 300; f += 1) {
      const extra = stepOneDetFrame();
      ring.recordFrame(vm, extra);
    }
    const hashAt300 = vm.ramHashHex();
    const driftAt300 = vm.handle.intercalaryReservoir;
    const cyclesAt300 = vm.handle.cycles;

    // Rewind 150 frames
    for (let b = 0; b < 150; b += 1) {
      const rew = ring.stepFrameBackward(vm, restoreExtra);
      expect(rew).not.toBeNull();
    }
    expect(frameIdx).toBe(150);
    expect(vm.ramHashHex()).not.toBe(hashAt300);

    // Deterministically re-execute 150 frames forward
    for (let f = 0; f < 150; f += 1) {
      ring.stepFrameForward(vm, stepOneDetFrame, restoreExtra);
    }
    expect(frameIdx).toBe(300);
    expect(vm.handle.cycles).toBe(cyclesAt300);
    expect(vm.ramHashHex()).toBe(hashAt300);
    expect(vm.handle.intercalaryReservoir).toBe(driftAt300);

    // Single CPU machine-cycle micro-stepping & MMIO mutation audit
    // Locate a ST instruction modifying MMIO (e.g. update_so4 or write_acoustics) and verify single-cycle audit + exact undo
    let foundMmioWrite = false;
    const pcBeforeMicro = vm.handle.pc;
    const hashBeforeMicro = vm.ramHashHex();
    for (let c = 0; c < 120; c += 1) {
      const rep = ring.stepCycleForward(vm, captureExtra);
      if (rep.mmioMutations.length > 0) {
        foundMmioWrite = true;
        expect(rep.mmioMutations[0]!.address).toBeGreaterThanOrEqual(0x2000);
        expect(rep.mmioMutations[0]!.address).toBeLessThanOrEqual(0x203f);
        break;
      }
    }
    expect(foundMmioWrite).toBe(true);

    // Rewind every micro-step cleanly back to frame 300
    while (ring.getTelemetry().microStepsDepth > 0) {
      const back = ring.stepCycleBackward(vm, restoreExtra);
      expect(back).not.toBeNull();
    }
    expect(vm.handle.pc).toBe(pcBeforeMicro);
    expect(vm.ramHashHex()).toBe(hashBeforeMicro);

    // Also verify cross-frame boundary single-cycle backward step
    const crossBack = ring.stepCycleBackward(vm, restoreExtra);
    expect(crossBack).not.toBeNull();
    expect(vm.handle.cycles).toBe(cyclesAt300 - 1n);

    clock.dispose();
  });

  it("PolyglotArchiver matches Node SHA-256, locates low-entropy colophon, and round-trips compressed state", async () => {
    await initSimWasm(SIM_WASM);
    const vm = await instantiateTianyuan(VM_WASM);
    const clock = new CosmicClock(datetimeToJd(2026, 11, 27, 4, 0, 0), 39.9042, 116.4074);

    // 1. NIST SHA-256 parity
    expect(sha256Hex(new TextEncoder().encode("abc"))).toBe(
      createHash("sha256").update("abc").digest("hex"),
    );

    // 2. Run VM + inject extreme mutations into 0x6000, 0x3640, and wearMap
    vm.stepCycles(32_768);
    vm.patchWord(MMIO.POLARITY_INVERT, 0xffff);
    vm.patchWord(0x3640, 0x0000); // carve FDTD wall opening
    vm.patchWord(0x2090, 0xa55a);
    const wearMap = new Float32Array(32768);
    wearMap[0x6000] = 0.875;

    // 3. Test 2D entropy heatmap avoids noisy block and picks quiet quadrant
    const testGrid = new Uint32Array(SCREEN_COLS * SCREEN_ROWS).fill(0x20);
    for (let y = 0; y < 64; y += 1) {
      for (let x = 0; x < SCREEN_COLS; x += 1) {
        testGrid[y * SCREEN_COLS + x] = 0x2800 + ((x * 17 + y * 31) & 0xff);
      }
    }
    const region = findGoldenColophonRegion(testGrid);
    expect(region.y0).toBeGreaterThanOrEqual(60);
    expect(region.localEntropyBits).toBeLessThan(0.5);

    const archiver = new PolyglotArchiver();
    const views = vm.views();
    const cosmic = clock.snapshot();
    const exported = await archiver.exportPolyglot({
      ram: views.ram,
      regs: views.regs,
      pc: vm.handle.pc,
      sp: vm.handle.sp,
      cpsr: vm.handle.cpsr,
      cycles: Number(vm.handle.cycles),
      intercalaryReservoir: vm.handle.intercalaryReservoir,
      vmStateBytes: vm.exportStateBytes(),
      wearMap,
      cosmic,
      scaleLog10: -2.25,
      frameIndex: 144,
      epigraphyText: "宋刻本·天元一尺",
      exportPaused: true,
    });

    const lines = exported.text.split("\n");
    const tapestryLines = lines.slice(0, SCREEN_ROWS);
    expect(tapestryLines).toHaveLength(SCREEN_ROWS);
    for (const line of tapestryLines) {
      expect(displayCols(line)).toBe(SCREEN_COLS);
    }
    expect(exported.text).toContain("TY16P1:");
    expect(exported.text).toContain(exported.ramSha256Hex.slice(0, 8).toUpperCase());

    // Seal geometry determinism check
    const sealA = generateShoushanSealGeometry(exported.ramSha256Hex);
    const sealB = generateShoushanSealGeometry(exported.ramSha256Hex);
    expect(sealA.polygonPoints).toEqual(sealB.polygonPoints);
    expect(sealA.cinnabarHex).toMatch(/^#[0-9a-f]{6}$/);

    // Advance control VM 120 frames
    for (let f = 0; f < 120; f += 1) {
      vm.stepCycles(2048);
      vm.addIntercalaryDrift(clock.advanceDays((1 / 60) * 0.15));
    }
    const ctrlRam = ramToLeBytes(vm.views().ram);
    const ctrlDrift = vm.handle.intercalaryReservoir;

    // Parse Polyglot scroll into a brand-new blank VM and advance 120 frames
    const parsed = await archiver.parsePolyglot(exported.text);
    expect(parsed.wearMap[0x6000]).toBeCloseTo(0.875, 5);
    expect(parsed.metadata.scaleLog10).toBeCloseTo(-2.25, 6);
    expect(parsed.metadata.exportPaused).toBe(true);

    const restoredVm = await instantiateTianyuan(VM_WASM);
    restoredVm.importStateBytes(parsed.vmStateBytes);
    const restoredClock = new CosmicClock(
      parsed.metadata.cosmicJdUt,
      39.9042,
      116.4074,
    );
    restoredClock.restoreState(parsed.metadata.cosmicJdUt, parsed.metadata.cosmicDriftTotal);

    for (let f = 0; f < 120; f += 1) {
      restoredVm.stepCycles(2048);
      restoredVm.addIntercalaryDrift(restoredClock.advanceDays((1 / 60) * 0.15));
    }
    const restRam = ramToLeBytes(restoredVm.views().ram);
    expect(Buffer.compare(Buffer.from(ctrlRam), Buffer.from(restRam))).toBe(0);
    expect(restoredVm.handle.intercalaryReservoir).toBe(ctrlDrift);

    // Tampered payload must be rejected by SHA-256 check
    const tampered = exported.text.replace("TY16P1:", "TY16P1:A");
    await expect(archiver.parsePolyglot(tampered)).rejects.toThrow();

    // SVG & Print Report smoke validation
    const svg = archiver.exportSvg({
      ram: views.ram,
      regs: views.regs,
      pc: vm.handle.pc,
      sp: vm.handle.sp,
      cpsr: vm.handle.cpsr,
      cycles: Number(vm.handle.cycles),
      intercalaryReservoir: vm.handle.intercalaryReservoir,
      vmStateBytes: vm.exportStateBytes(),
      wearMap,
      cosmic,
      scaleLog10: 0,
      frameIndex: 144,
      epigraphyText: "宋刻本·天元一尺",
    });
    expect(svg).toContain('viewBox="0 0 3840 2160"');
    expect(svg).toContain("<polygon points=");

    const printReport = archiver.formatPrintSurveyReport({
      ram: views.ram,
      regs: views.regs,
      pc: vm.handle.pc,
      sp: vm.handle.sp,
      cpsr: vm.handle.cpsr,
      cycles: Number(vm.handle.cycles),
      intercalaryReservoir: vm.handle.intercalaryReservoir,
      vmStateBytes: vm.exportStateBytes(),
      wearMap,
      cosmic,
      scaleLog10: 0,
      frameIndex: 144,
      epigraphyText: "宋刻本·天元一尺",
    });
    expect(printReport).toContain("INDUSTRIAL DOT-MATRIX SURVEY ARCHIVE");
    expect(printReport).toContain(exported.ramSha256Hex.toUpperCase());

    clock.dispose();
    restoredClock.dispose();
  });

  it("AdaptiveGovernor scales down RC Cascade-0 spacing & MPM particle ratio when avg > 18.5ms and recovers smoothly", () => {
    const gov = new AdaptiveGovernor({ warmupFrames: 5, windowSize: 20, cooldownFrames: 20 });
    for (let i = 0; i < 6; i += 1) {
      gov.recordFrame(12.0);
    }
    expect(gov.snapshot().tier).toBe(0);
    expect(gov.snapshot().rcBaseSpacing).toBe(2);
    expect(gov.snapshot().mpmParticleRatio).toBe(1.0);

    // Feed 22ms frames -> should cascade down tiers
    for (let i = 0; i < 90; i += 1) {
      gov.recordFrame(22.0);
    }
    const degraded = gov.snapshot();
    expect(degraded.tier).toBeGreaterThanOrEqual(2);
    expect(degraded.rcBaseSpacing).toBeGreaterThanOrEqual(4);
    expect(degraded.mpmParticleRatio).toBeLessThan(0.75);

    // Feed 9ms frames -> should recover back toward tier 0
    for (let i = 0; i < 200; i += 1) {
      gov.recordFrame(9.0);
    }
    const recovered = gov.snapshot();
    expect(recovered.tier).toBeLessThan(degraded.tier);
    expect(recovered.mpmParticleRatio).toBeGreaterThan(degraded.mpmParticleRatio);
  });

  it("AccessibilityNarrator enforces aria-live narration and bare-metal API contract", () => {
    const narrator = new AccessibilityNarrator({ throttleMs: 1000 });
    expect(narrator.narrateMode(2, 100)).toBe(true);
    expect(narrator.currentAnnouncement).toContain("量测态");
    expect(narrator.say("频繁提示", 200, false)).toBe(false);
    expect(narrator.say("已更新", 1300, false)).toBe(true);
  });
});

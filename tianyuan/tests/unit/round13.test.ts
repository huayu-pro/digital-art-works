import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  EXHIBITION_REALM_LOG10,
  nearestExhibitionRealm,
  q8_8ToFloat,
  encodeQ8_8Signed,
} from "@tianyuan/shared-abi";
import {
  EditorialBatch,
  EditorialChangeTracker,
  EditorialFont,
  createEditorialFrameUniforms,
  editorialRgb,
  type EditorialAtlasManifest,
} from "@tianyuan/gpu-optics";
import { DEFAULT_DOUBLE_SLIT, writeDoubleSlitAsciiBarrier } from "@tianyuan/gpu-physics";
import {
  PoeticPreludeFSM,
  PRELUDE_UNFURL_SEC,
  PRELUDE_GLIDE_DISSOLVE_PX,
} from "../../packages/app-instrument/src/boot/PoeticPreludeFSM.ts";
import {
  RealmFlightDirector,
  REALM_FLIGHT_MAX_SEC,
  quantizeLog10,
} from "../../packages/app-instrument/src/guide/RealmFlightDirector.ts";
import {
  FiveRealmsNavigator,
  REALM_SWITCH_LOCK_MS,
} from "../../packages/app-instrument/src/guide/FiveRealmsNavigator.ts";
import { RealmSceneBridge, REALM_FIELD_START, REALM_FIELD_WORDS } from "../../packages/app-instrument/src/guide/RealmSceneBridge.ts";
import {
  ExhibitionGuide,
  HIT_NONE,
  createGuideState,
  hitRealm,
  hitKind,
  packHit,
  setGuideViewport,
  HIT_SPINE,
  HIT_VERNIER,
} from "../../packages/app-instrument/src/guide/ExhibitionGuide.ts";
import {
  ExhibitionAtlasOverlay,
  createAtlasNow,
  formatBeijingClock,
  setAtlasViewport,
  updateAtlasNow,
} from "../../packages/app-instrument/src/guide/ExhibitionAtlasOverlay.ts";
import { GuideInputRouter } from "../../packages/app-instrument/src/guide/GuideInputRouter.ts";
import { DiscoveryJournal } from "../../packages/app-instrument/src/guide/DiscoveryJournal.ts";
import { CompassGesture, GuideAction } from "../../packages/app-instrument/src/guide/guideCopy.ts";
import { AccessibilityNarrator } from "../../packages/app-instrument/src/governor/AccessibilityNarrator.ts";

const manifest = JSON.parse(
  readFileSync(fileURLToPath(new URL("../../packages/gpu-optics/assets/editorial-atlas.json", import.meta.url)), "utf8"),
) as EditorialAtlasManifest;

function makeFont(): EditorialFont {
  return EditorialFont.fromManifest(manifest);
}

describe("R13 realms", () => {
  it("returns each realm at its curated residence scale", () => {
    EXHIBITION_REALM_LOG10.forEach((log, realm) => {
      expect(nearestExhibitionRealm(log)).toBe(realm);
    });
  });

  it("switches at the four midpoints", () => {
    expect(nearestExhibitionRealm(-4.55 + 1e-6)).toBe(1);
    expect(nearestExhibitionRealm(-4.55 - 1e-6)).toBe(2);
    expect(nearestExhibitionRealm(-1.725 + 1e-6)).toBe(0);
    expect(nearestExhibitionRealm(-1.725 - 1e-6)).toBe(1);
    expect(nearestExhibitionRealm(0.875 + 1e-6)).toBe(3);
    expect(nearestExhibitionRealm(0.875 - 1e-6)).toBe(0);
    expect(nearestExhibitionRealm(3.10 + 1e-6)).toBe(4);
    expect(nearestExhibitionRealm(3.10 - 1e-6)).toBe(3);
  });
});

describe("R13 flight director", () => {
  it("uses the 0.85 s + 0.55 s/decade curve, capped at 3.05 s", () => {
    const flight = new RealmFlightDirector();
    flight.begin(0, 1, 0);
    expect(flight.snapshot().durationSec).toBeCloseTo(0.85 + 0.55 * 3.45, 6);
    flight.begin(0, 2, 0);
    expect(flight.snapshot().durationSec).toBe(REALM_FLIGHT_MAX_SEC);
    flight.begin(0, 0, 0);
    expect(flight.snapshot().durationSec).toBeCloseTo(0.85, 6);
  });

  it("follows smoothstep and lands on the Q8.8 quantization exactly once", () => {
    const flight = new RealmFlightDirector();
    let applied = 0;
    flight.begin(0, 1, 1_000);
    expect(flight.update(1_000, (log) => { applied = log; })).toBe(-1);
    expect(applied).toBeCloseTo(0, 12);
    const half = 1_000 + ((0.85 + 0.55 * 3.45) * 1000) / 2;
    expect(flight.update(half, (log) => { applied = log; })).toBe(-1);
    expect(applied).toBeCloseTo(-3.45 * 0.5, 6);
    expect(flight.update(10_000, (log) => { applied = log; })).toBe(1);
    expect(applied).toBe(quantizeLog10(-3.45));
    expect(Math.abs(applied - -3.45)).toBeLessThanOrEqual(1 / 256);
    expect(flight.update(10_050, (log) => { applied = log; })).toBe(-1);
    expect(flight.arrivalSerial).toBe(1);
  });

  it("interrupts without applying the target", () => {
    const flight = new RealmFlightDirector();
    let applied = 0;
    flight.begin(0, 4, 0);
    flight.update(100, (log) => { applied = log; });
    expect(flight.interrupt()).toBe(true);
    expect(flight.isActive).toBe(false);
    expect(applied).not.toBe(quantizeLog10(4.45));
  });
});

describe("R13 navigator", () => {
  it("requests, redirects and reports one arrival", () => {
    let scale = 0;
    const nav = new FiveRealmsNavigator(() => scale);
    expect(nav.currentRealm).toBe(0);
    expect(nav.requestRealm(0, 0)).toBe(false);
    expect(nav.requestRealm(1, 0)).toBe(true);
    expect(nav.flightActive).toBe(true);
    // Redirect to 4 from the current displayed scale.
    expect(nav.requestRealm(4, 100)).toBe(true);
    expect(nav.targetRealm).toBe(4);
    const arrived = nav.update(10_000, (log) => { scale = log; });
    expect(arrived).toBe(4);
    expect(nav.currentRealm).toBe(4);
    expect(nav.arrivalSerial).toBe(1);
    expect(nav.update(10_100, (log) => { scale = log; })).toBe(-1);
  });

  it("locks automatic realm switches for 650 ms", () => {
    let scale = 0;
    const nav = new FiveRealmsNavigator(() => scale);
    expect(nav.observeScale(-4.0, 0)).toBe(1);
    scale = -5.0;
    expect(nav.observeScale(-5.0, 100)).toBe(-1);
    expect(nav.observeScale(-5.0, REALM_SWITCH_LOCK_MS + 1)).toBe(2);
  });

  it("interrupt keeps the continuous scale and adopts no arrival", () => {
    let scale = 0;
    const nav = new FiveRealmsNavigator(() => scale);
    nav.requestRealm(2, 0);
    scale = -2.0;
    expect(nav.interrupt(500)).toBe(true);
    expect(nav.currentRealm).toBe(nearestExhibitionRealm(-2.0));
    expect(nav.arrivalSerial).toBe(0);
    expect(nav.flightActive).toBe(false);
  });
});

describe("R13 prelude", () => {
  it("swallows the first input, skips on the second and auto-activates at 3.2 s", () => {
    const prelude = new PoeticPreludeFSM();
    expect(prelude.phase).toBe("PRELUDE");
    expect(prelude.noteDiscreteInput(1_000, "pointer")).toBe("dissolve");
    expect(prelude.phase).toBe("UNFURLING");
    expect(prelude.update(1_016).becameActive).toBe(false);
    expect(prelude.noteDiscreteInput(1_200, "pointer")).toBe("skip");
    expect(prelude.phase).toBe("ACTIVE");
    expect(prelude.update(1_200).becameActive).toBe(true);

    const timer = new PoeticPreludeFSM();
    timer.dissolve(0);
    expect(timer.update(PRELUDE_UNFURL_SEC * 1000 - 1).phase).toBe("UNFURLING");
    expect(timer.update(PRELUDE_UNFURL_SEC * 1000).phase).toBe("ACTIVE");
  });

  it("dissolves on a deliberate glide but not on a nudge", () => {
    const prelude = new PoeticPreludeFSM();
    expect(prelude.notePointerMove(PRELUDE_GLIDE_DISSOLVE_PX - 2, 0)).toBe("none");
    expect(prelude.notePointerMove(4, 10)).toBe("dissolve");
  });

  it("adopts a restored scroll without a chime", () => {
    const prelude = new PoeticPreludeFSM();
    prelude.adoptRestoredState();
    expect(prelude.isActive).toBe(true);
    const env = prelude.update(0);
    expect(env.chimeDue).toBe(false);
    expect(env.preludeOpacity).toBe(0);
    expect(env.guideOpacity).toBe(1);
  });
});

describe("R13 editorial change tracking", () => {
  it("presents only on real changes and reports the reason", () => {
    const font = makeFont();
    const batch = new EditorialBatch(font);
    const frame = createEditorialFrameUniforms();
    const tracker = new EditorialChangeTracker();
    batch.reset(1);
    expect(tracker.update(batch, frame, 1280, 720)).toBe(true);
    expect(tracker.lastDirtyReason).toBe("count");
    expect(tracker.update(batch, frame, 1280, 720)).toBe(false);
    expect(tracker.lastDirtyReason).toBe("clean");
    batch.text("天元", 10, 30, 16, editorialRgb("#dfd8c4"), 1);
    expect(tracker.update(batch, frame, 1280, 720)).toBe(true);
    expect(tracker.lastDirtyReason).toBe("count");
    expect(tracker.update(batch, frame, 1280, 720)).toBe(false);
    batch.data[0] = (batch.data[0] ?? 0) + 1;
    expect(tracker.update(batch, frame, 1280, 720)).toBe(true);
    expect(tracker.lastDirtyReason).toBe("instances");
    frame.layerAlpha = 0.5;
    expect(tracker.update(batch, frame, 1280, 720)).toBe(true);
    expect(tracker.lastDirtyReason).toBe("uniforms");
    expect(tracker.update(batch, frame, 1280, 720)).toBe(false);
    tracker.invalidate();
    expect(tracker.update(batch, frame, 1280, 720)).toBe(true);
  });

  it("covers every static guide glyph", () => {
    const font = makeFont();
    expect(font.has("天".charCodeAt(0))).toBe(true);
    expect(font.has("聚".charCodeAt(0))).toBe(true);
    expect(font.has("?".charCodeAt(0))).toBe(true);
    expect(font.missingCodepoints.length).toBe(0);
  });
});

describe("R13 guide layout and hit testing", () => {
  it("lays out bookmarks and resolves spine/vernier hits", () => {
    setGuideViewport(1280, 720);
    const batch = new EditorialBatch(makeFont());
    batch.reset(1);
    const guide = new ExhibitionGuide(batch);
    const state = createGuideState();
    state.guideOpacity = 1;
    guide.layout(state, true);
    expect(batch.count).toBeGreaterThan(10);
    const spine = guide.hitTest(34, 96 + 70 + 104 + 20);
    expect(spine).not.toBe(HIT_NONE);
    expect(hitKind(spine)).toBe(HIT_SPINE);
    expect(hitRealm(spine)).toBe(1);
    const vernier = guide.hitTest(1280 - 46, 118 + ((0 + 6.4) / 11.3) * (588 - 118));
    expect(hitKind(vernier)).toBe(HIT_VERNIER);
    expect(hitRealm(vernier)).toBe(0);
    expect(guide.hitTest(600, 300)).toBe(HIT_NONE);
  });

  it("skips relayout while nothing changed", () => {
    setGuideViewport(1280, 720);
    const batch = new EditorialBatch(makeFont());
    batch.reset(1);
    const guide = new ExhibitionGuide(batch);
    const state = createGuideState();
    state.guideOpacity = 1;
    guide.layout(state, true);
    const first = batch.count;
    batch.reset(1);
    guide.layout(state, false);
    expect(batch.count).toBe(0);
    expect(first).toBeGreaterThan(0);
  });
});

describe("R13 atlas", () => {
  it("formats the Beijing clock independently of the host zone", () => {
    const { clock, offset } = formatBeijingClock(new Date(Date.UTC(2026, 0, 1, 16, 30, 5)));
    expect(clock).toBe("2026-01-02 00:30:05");
    expect(offset).toBe("+08:00");
  });

  it("lays out four columns and closes on outside taps", () => {
    setAtlasViewport(1280, 720);
    const batch = new EditorialBatch(makeFont());
    batch.reset(1);
    const atlas = new ExhibitionAtlasOverlay(batch);
    const now = createAtlasNow();
    now.solarTermName = "冬至";
    now.huangjiLine = "第1元 第1会 第1运 第1世";
    now.hexagramLine = "运卦乾 世卦坤 年卦屯";
    now.ganzhiLine = "子 甲子年 丙寅月 戊辰日 子时";
    now.clock = "2026-01-01 00:00:00";
    now.solarLongitudeDeg = 280.5;
    const drew = atlas.layout({ open: true, reveal: 1, daylight: true, now });
    expect(drew).toBe(true);
    expect(batch.count).toBeGreaterThan(20);
    const outside = atlas.hitTest(20, 700);
    expect(outside.inside).toBe(false);
    const inside = atlas.hitTest(400, 300);
    expect(inside.inside).toBe(true);
  });

  it("reflects the cosmic snapshot into the present-moment record", () => {
    const out = createAtlasNow();
    const snapshot = {
      jdUt: 0, jdTt: 0, year: 2026, month: 1, day: 1, hour: 0, minute: 0, second: 0,
      solarLongitudeDeg: 281.25, solarAltitudeDeg: -30, solarTermIndex: 0, solarTermName: "冬至",
      lstRad: 0, obliquityRad: 0.409, intercalaryDriftTotal: 0,
      huangji: { yuan: 1, hui: 2, huiBranch: "子", yun: 3, shi: 4, nian: 5, yunHex: "乾", shiHex: "坤", nianHex: "屯" },
      ganzhi: { year: "甲子", month: "丙寅", day: "戊辰", shichen: "子" },
    };
    updateAtlasNow(out, snapshot, new Date(Date.UTC(2026, 0, 1, 0, 0, 0)));
    expect(out.solarTermName).toBe("冬至");
    expect(out.solarLongitudeDeg).toBe(281.25);
    expect(out.clock).toBe("2026-01-01 08:00:00");
    expect(out.huangjiLine).toContain("第2会");
    expect(out.ganzhiLine).toContain("甲子年");
  });
});

describe("R13 input router", () => {
  it("orders system > atlas toggle > atlas > prelude > guide > world", () => {
    const router = new GuideInputRouter();
    expect(router.keyboard({ ctrlKey: true, metaKey: false, key: "s" })).toBe("system");
    expect(router.keyboard({ ctrlKey: false, metaKey: false, key: "?" })).toBe("atlas-toggle");
    expect(router.keyboard({ ctrlKey: false, metaKey: false, key: "a" })).toBe("prelude");
    expect(router.pointer(HIT_NONE).route).toBe("prelude");

    router.setPreludePhase("ACTIVE");
    expect(router.keyboard({ ctrlKey: false, metaKey: false, key: "a" })).toBe("legacy");
    expect(router.pointer(HIT_NONE).route).toBe("world");
    const spine = router.pointer(packHit(HIT_SPINE, 3));
    expect(spine.route).toBe("guide-spine");
    expect(spine.realm).toBe(3);
    const vernier = router.pointer(packHit(HIT_VERNIER, 4));
    expect(vernier.route).toBe("guide-vernier");
    expect(vernier.realm).toBe(4);

    router.setAtlasOpen(true);
    expect(router.keyboard({ ctrlKey: false, metaKey: false, key: "Escape" })).toBe("atlas");
    expect(router.pointer(packHit(HIT_SPINE, 0)).route).toBe("atlas");
  });

  it("routes the wheel by realm, flight and modifier", () => {
    const router = new GuideInputRouter();
    router.setPreludePhase("ACTIVE");
    expect(router.wheel({ shiftKey: false, realm: 0, flying: false })).toBe("scale");
    expect(router.wheel({ shiftKey: true, realm: 0, flying: false })).toBe("w-slice");
    expect(router.wheel({ shiftKey: false, realm: 3, flying: false })).toBe("w-slice");
    expect(router.wheel({ shiftKey: false, realm: 1, flying: true })).toBe("interrupt-zoom");
    router.setAtlasOpen(true);
    expect(router.wheel({ shiftKey: false, realm: 1, flying: false })).toBe("atlas");
  });
});

describe("R13 realm scene bridge", () => {
  function makeBridge(): { bridge: RealmSceneBridge; ram: Uint16Array; counts: { ink: number; quantum: number; syncs: number; lens: boolean } } {
    const ram = new Uint16Array(0x8000);
    const counts = { ink: 0, quantum: 0, syncs: 0, lens: false };
    const bridge = new RealmSceneBridge({
      ram,
      syncSpatialField: () => { counts.syncs += 1; },
      prepareInk: () => { counts.ink += 1; },
      prepareQuantum: () => { counts.quantum += 1; },
      applySo4: () => {},
      setLensingOverride: (active) => { counts.lens = active; },
    });
    return { bridge, ram, counts };
  }

  it("writes the double slit once and restores the stele field on return", () => {
    const { bridge, ram, counts } = makeBridge();
    bridge.adoptBootRealm(0);
    ram[REALM_FIELD_START + 0x123] = 0xbeef;
    expect(bridge.enter(2, false)).toBe(true);
    expect(counts.quantum).toBe(1);
    expect(ram[REALM_FIELD_START + 0x123]).toBe(0);
    // A wall row is solid; the slit rows are open.
    const solidRow = ram[REALM_FIELD_START + 114 + (60 - 48) * 256] ?? 0;
    const openRow = ram[REALM_FIELD_START + 114 + (64 - 48) * 256] ?? 0;
    expect(solidRow).not.toBe(0);
    expect(openRow).toBe(0);
    let carved = 0;
    for (let i = 0; i < REALM_FIELD_WORDS; i += 1) if ((ram[REALM_FIELD_START + i] ?? 0) !== 0) carved += 1;
    expect(carved).toBeGreaterThan(100);

    expect(bridge.enter(0, false)).toBe(true);
    expect(ram[REALM_FIELD_START + 0x123]).toBe(0xbeef);

    expect(bridge.enter(2, false)).toBe(true);
    expect(counts.quantum).toBe(1);
    expect(bridge.enter(2, true)).toBe(true);
    expect(counts.quantum).toBe(2);
  });

  it("resets the ink showcase only once for automatic entry", () => {
    const { bridge, counts } = makeBridge();
    bridge.adoptBootRealm(0);
    bridge.enter(1, false);
    bridge.enter(0, false);
    bridge.enter(1, false);
    expect(counts.ink).toBe(1);
    bridge.enter(1, true);
    expect(counts.ink).toBe(2);
  });

  it("toggles the macro lensing override only in 巡天", () => {
    const { bridge, counts } = makeBridge();
    bridge.adoptBootRealm(0);
    bridge.enter(4, false);
    expect(counts.lens).toBe(true);
    bridge.enter(0, false);
    expect(counts.lens).toBe(false);
  });

  it("matches the ABI double-slit helper", () => {
    const ram = new Uint16Array(0x8000);
    writeDoubleSlitAsciiBarrier(ram, DEFAULT_DOUBLE_SLIT);
    let walls = 0;
    for (let i = REALM_FIELD_START; i < REALM_FIELD_START + REALM_FIELD_WORDS; i += 1) {
      if ((ram[i] ?? 0) !== 0) walls += 1;
    }
    // 44 solid rows x 4 columns, two 3-row slits removed.
    expect(walls).toBe((48 - 6) * 4);
  });
});

describe("R13 debug and discovery surfaces", () => {
  it("keeps the five-method bare-metal API exactly", () => {
    const narrator = new AccessibilityNarrator();
    const previous = (globalThis as Record<string, unknown>).__TIANYUAN__;
    try {
      narrator.attachGlobalApi({
        inspect: () => ({}),
        patch: () => ({ address: 0, value: 0 }),
        exec: () => [],
        step: () => ({}),
        exportPolyglot: async () => ({}),
      });
      const api = (globalThis as Record<string, unknown>).__TIANYUAN__ as Record<string, unknown>;
      expect(Object.keys(api).sort()).toEqual(["exec", "exportPolyglot", "inspect", "patch", "step"]);
    } finally {
      (globalThis as Record<string, unknown>).__TIANYUAN__ = previous;
    }
  });

  it("journal persists realms, gestures and actions in memory", () => {
    const journal = new DiscoveryJournal(null);
    expect(journal.markRealm(2)).toBe(true);
    expect(journal.markRealm(2)).toBe(false);
    expect(journal.markGesture(CompassGesture.GATHER, 500)).toBe(true);
    expect(journal.hasGesture(CompassGesture.GATHER)).toBe(true);
    expect(journal.litAt(CompassGesture.GATHER)).toBe(500);
    expect(journal.markAction(GuideAction.LENS)).toBe(true);
    expect(journal.actionMask).toBe(1 << GuideAction.LENS);
    expect(journal.snapshot().realmsVisited).toBe(1);
  });

  it("Q8.8 rounding is the requested precision", () => {
    const q = q8_8ToFloat(encodeQ8_8Signed(-5.65));
    expect(Math.abs(q - -5.65)).toBeLessThanOrEqual(1 / 256);
  });
});

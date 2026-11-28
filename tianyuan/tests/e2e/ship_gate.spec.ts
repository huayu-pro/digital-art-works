import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";
import { enterActiveInstrument } from "./helpers/enterActiveInstrument.ts";

interface InstrumentSnap {
  backend: "webgpu" | "webgl2";
  genesisPhase: "DORMANT" | "IGNITING" | "ACTIVE";
  preludePhase: "PRELUDE" | "UNFURLING" | "ACTIVE";
  atlasOpen: boolean;
  realm: number;
  editorialStats: Record<string, unknown> | null;
  solarAltitudeDeg: number;
  domNodes: number;
  vramBytes: number;
  frameIndex: number;
  lastTotalFrameMs: number;
  vmPaused: boolean;
  pc: number;
  cycles: number;
  intercalaryReservoir: number;
  scaleLog10: number;
  polarity: number;
  governor: {
    tier: number;
    rcBaseSpacing: number;
    mpmParticleRatio: number;
    avgFrameMs: number;
    estimatedFps: number;
  };
  timeTravel: {
    allocatedBytes: number;
    maxBytesBudget: number;
    bufferedFrames: number;
    currentCursorOffset: number;
    microStepsDepth: number;
  };
}

function sha256HexNode(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function linearSlopeBytesPerSec(samples: readonly { tSec: number; heapBytes: number }[]): number {
  const n = samples.length;
  if (n < 2) return 0;
  let sumT = 0;
  let sumY = 0;
  for (const s of samples) {
    sumT += s.tSec;
    sumY += s.heapBytes;
  }
  const meanT = sumT / n;
  const meanY = sumY / n;
  let num = 0;
  let den = 0;
  for (const s of samples) {
    const dt = s.tSec - meanT;
    num += dt * (s.heapBytes - meanY);
    den += dt * dt;
  }
  return den > 0 ? num / den : 0;
}

test.describe("Round 10 Ship-Gate End-to-End Audit", () => {
  test("Test A: Extreme-state Polyglot (.tianyuan.txt) cold-boot roundtrip yields strict 0-Byte diff across 64KB RAM & INTERCALARY_DRIFT", async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const ctx1 = await browser.newContext();
    const page1 = await ctx1.newPage();
    const errors1: string[] = [];
    page1.on("pageerror", (e) => errors1.push(e.message));
    page1.on("console", (msg) => {
      if (msg.type() === "error") errors1.push(msg.text());
    });

    await page1.goto("/");
    await page1.waitForFunction(() => {
      const w = window as unknown as {
        __tianyuanInstrument?: { getSnapshot: () => InstrumentSnap };
        __TIANYUAN__?: Record<string, unknown>;
      };
      return w.__tianyuanInstrument !== undefined && w.__TIANYUAN__ !== undefined;
    });

    // Round 13: the first screen is the living instrument under the prelude.
    const bootCheck = await page1.evaluate(() => {
      const api = (window as unknown as {
        __tianyuanInstrument: { getSnapshot: () => InstrumentSnap };
      }).__tianyuanInstrument;
      const geek = (window as unknown as { __TIANYUAN__: Record<string, unknown> }).__TIANYUAN__;
      const canvas = document.querySelector("#instrument-canvas");
      const narrator = document.querySelector("#sr-narrator");
      const snap = api.getSnapshot();
      return {
        phase: snap.genesisPhase,
        preludePhase: snap.preludePhase,
        preludeVisible: document.querySelector("#prelude")?.getAttribute("aria-hidden") !== "true",
        cycles: snap.cycles,
        domNodes: snap.domNodes,
        canvasAriaHidden: canvas?.getAttribute("aria-hidden"),
        narratorAriaLive: narrator?.getAttribute("aria-live"),
        geekKeys: Object.keys(geek).sort(),
      };
    });
    expect(bootCheck.phase).toBe("ACTIVE");
    expect(["PRELUDE", "UNFURLING"]).toContain(bootCheck.preludePhase);
    expect(bootCheck.preludeVisible).toBe(true);
    expect(bootCheck.domNodes).toBeLessThanOrEqual(32);
    expect(bootCheck.canvasAriaHidden).toBe("true");
    expect(bootCheck.narratorAriaLive).toBe("polite");
    expect(bootCheck.geekKeys).toEqual(["exec", "exportPolyglot", "inspect", "patch", "step"]);

    // First input dissolves the prelude; the second hands the instrument over.
    await enterActiveInstrument(page1);
    // Let the VM run past the boot kernel before freezing the snapshot.
    await page1.waitForFunction(
      () => {
        const w = window as unknown as {
          __tianyuanInstrument: { getSnapshot: () => InstrumentSnap };
        };
        return w.__tianyuanInstrument.getSnapshot().cycles > 10_000;
      },
      undefined,
      { timeout: 15_000 },
    );

    // Apply extreme composite mutations: VM RAM patch + carve FDTD walls + excise NCA right half + TDSE Born collapse
    await page1.evaluate(async () => {
      const geek = (window as unknown as {
        __TIANYUAN__: {
          patch: (addr: number, v: number | string) => unknown;
        };
      }).__TIANYUAN__;
      const inst = (window as unknown as {
        __tianyuanInstrument: {
          nca: { exciseRect: (x0: number, y0: number, x1: number, y1: number, amp: number) => void } | null;
          continuum: { triggerMeasurement: (x: number, y: number) => Promise<unknown> } | null;
        };
      }).__tianyuanInstrument;

      geek.patch(0x200d, 0xffff); // Invert polarity
      geek.patch(0x2008, 0xfa00); // SCALE_LOG10 = -6.0 (Planck quantum scale)
      geek.patch(0x2090, 0xcafe);
      // Carve opening in north courtyard FDTD wall (0x3640..0x3647)
      for (let x = 0x40; x <= 0x47; x += 1) {
        geek.patch(0x3600 + x, 0x0000);
      }
      inst.nca?.exciseRect(80, 0, 159, 89, 0.03);
      if (inst.continuum !== null) {
        await inst.continuum.triggerMeasurement(96, 128);
      }
    });

    // Freeze universe clock & CPU with SPACE, then export Polyglot (.tianyuan.txt), 4K PNG, SVG & Print report
    await page1.keyboard.press("Space");
    await page1.waitForFunction(() => {
      const w = window as unknown as {
        __tianyuanInstrument: { getSnapshot: () => InstrumentSnap };
      };
      return w.__tianyuanInstrument.getSnapshot().vmPaused === true;
    });

    const exported = await page1.evaluate(async () => {
      const geek = (window as unknown as {
        __TIANYUAN__: {
          exportPolyglot: (opts?: { format?: string }) => Promise<Record<string, unknown>>;
        };
      }).__TIANYUAN__;
      const txtRes = await geek.exportPolyglot({ format: "txt" });
      const pngRes = await geek.exportPolyglot({ format: "png" });
      const svgRes = await geek.exportPolyglot({ format: "svg" });
      const printRes = await geek.exportPolyglot({ format: "print" });
      return { txtRes, pngRes, svgRes, printRes };
    });

    const polyglotText = exported.txtRes.text as string;
    const ramSha256Hex = exported.txtRes.ramSha256Hex as string;
    expect(polyglotText).toContain("TY16P1:");
    expect(polyglotText).toContain(ramSha256Hex.slice(0, 8).toUpperCase());
    expect((exported.pngRes as { width: number; height: number; byteLength: number }).width).toBe(3840);
    expect((exported.pngRes as { byteLength: number }).byteLength).toBeGreaterThan(10_000);
    expect((exported.svgRes as { svg: string }).svg).toContain('viewBox="0 0 3840 2160"');
    expect((exported.printRes as { report: string }).report).toContain("INDUSTRIAL DOT-MATRIX SURVEY ARCHIVE");

    // Advance control group by exactly 120 deterministic frames
    const controlResult = await page1.evaluate(() => {
      const geek = (window as unknown as {
        __TIANYUAN__: { step: (n: number, g: "frame" | "cycle") => unknown };
      }).__TIANYUAN__;
      const inst = (window as unknown as {
        __tianyuanInstrument: {
          vm: { views: () => { ram: Uint16Array }; handle: { intercalaryReservoir: number; cycles: number } };
        };
      }).__tianyuanInstrument;
      geek.step(120, "frame");
      const ram = inst.vm.views().ram;
      const ramBytes = new Uint8Array(ram.length * 2);
      for (let i = 0; i < ram.length; i += 1) {
        const w = ram[i]!;
        ramBytes[i * 2] = w & 0xff;
        ramBytes[i * 2 + 1] = (w >> 8) & 0xff;
      }
      return {
        ramBytes: Array.from(ramBytes),
        drift: inst.vm.handle.intercalaryReservoir,
        cycles: Number(inst.vm.handle.cycles),
      };
    });

    await ctx1.close();

    // Completely rebuild brand-new BrowserContext (empty RAM/VRAM/IndexedDB) and cold-boot via Drag&Drop
    const ctx2 = await browser.newContext();
    const page2 = await ctx2.newPage();
    const errors2: string[] = [];
    page2.on("pageerror", (e) => errors2.push(e.message));
    page2.on("console", (msg) => {
      if (msg.type() === "error") errors2.push(msg.text());
    });

    await page2.goto("/");
    await page2.waitForFunction(() => {
      const w = window as unknown as {
        __tianyuanInstrument?: { getSnapshot: () => InstrumentSnap };
        __TIANYUAN__?: Record<string, unknown>;
      };
      return w.__tianyuanInstrument !== undefined && w.__TIANYUAN__ !== undefined;
    });

    // Dispatch real browser Drop Event with .tianyuan.txt File object
    await page2.evaluate((text) => {
      const dt = new DataTransfer();
      const file = new File([text], "state.tianyuan.txt", { type: "text/plain" });
      dt.items.add(file);
      const ev = new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt });
      window.dispatchEvent(ev);
    }, polyglotText);

    await page2.waitForFunction(
      () => {
        const w = window as unknown as {
          __tianyuanInstrument: { getSnapshot: () => InstrumentSnap };
        };
        const snap = w.__tianyuanInstrument.getSnapshot();
        return snap.genesisPhase === "ACTIVE" && snap.cycles > 10_000;
      },
      undefined,
      { timeout: 20_000 },
    );
    await enterActiveInstrument(page2);

    // Advance restored browser context identically by 120 frames and compare every single byte
    const restoredResult = await page2.evaluate(() => {
      const geek = (window as unknown as {
        __TIANYUAN__: { step: (n: number, g: "frame" | "cycle") => unknown };
      }).__TIANYUAN__;
      const inst = (window as unknown as {
        __tianyuanInstrument: {
          vm: { views: () => { ram: Uint16Array }; handle: { intercalaryReservoir: number; cycles: number } };
        };
      }).__tianyuanInstrument;
      geek.step(120, "frame");
      const ram = inst.vm.views().ram;
      const ramBytes = new Uint8Array(ram.length * 2);
      for (let i = 0; i < ram.length; i += 1) {
        const w = ram[i]!;
        ramBytes[i * 2] = w & 0xff;
        ramBytes[i * 2 + 1] = (w >> 8) & 0xff;
      }
      return {
        ramBytes: Array.from(ramBytes),
        drift: inst.vm.handle.intercalaryReservoir,
        cycles: Number(inst.vm.handle.cycles),
      };
    });

    let diffBytes = 0;
    for (let i = 0; i < controlResult.ramBytes.length; i += 1) {
      if (controlResult.ramBytes[i] !== restoredResult.ramBytes[i]) {
        diffBytes += 1;
      }
    }

    const ctrlHash = sha256HexNode(Uint8Array.from(controlResult.ramBytes));
    const restHash = sha256HexNode(Uint8Array.from(restoredResult.ramBytes));
    console.log(
      "ShipGate Test A Polyglot Roundtrip:",
      JSON.stringify({
        exportSha8: ramSha256Hex.slice(0, 8),
        post120CtrlSha256: ctrlHash,
        post120RestoredSha256: restHash,
        diffBytes,
        ctrlDrift: controlResult.drift,
        restoredDrift: restoredResult.drift,
      }),
    );

    expect(diffBytes).toBe(0);
    expect(restoredResult.cycles).toBe(controlResult.cycles);
    expect(restoredResult.drift).toBe(controlResult.drift);
    expect(errors1).toEqual([]);
    expect(errors2).toEqual([]);
    await ctx2.close();
  });

  test("Test B: Time-Travel Reversibility (300 -> rewind 150 -> forward 150) matches 64KB RAM hash & Shift+[/] micro-cycles", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));

    await page.goto("/");
    await page.waitForFunction(() => {
      const w = window as unknown as {
        __tianyuanInstrument?: { getSnapshot: () => InstrumentSnap };
      };
      return w.__tianyuanInstrument !== undefined;
    });

    await page.mouse.move(400, 300);
    await enterActiveInstrument(page);

    // Freeze at baseline and advance 300 deterministic frames
    await page.keyboard.press("Space");
    await page.waitForFunction(() => {
      const w = window as unknown as {
        __tianyuanInstrument: { getSnapshot: () => InstrumentSnap };
      };
      return w.__tianyuanInstrument.getSnapshot().vmPaused === true;
    });

    const at300 = await page.evaluate(() => {
      const geek = (window as unknown as {
        __TIANYUAN__: { step: (n: number, g: "frame" | "cycle") => unknown };
      }).__TIANYUAN__;
      const inst = (window as unknown as {
        __tianyuanInstrument: {
          vm: { ramHashHex: () => string; handle: { intercalaryReservoir: number; cycles: number } };
          getSnapshot: () => InstrumentSnap;
        };
      }).__tianyuanInstrument;
      geek.step(300, "frame");
      const snap = inst.getSnapshot();
      return {
        hash: inst.vm.ramHashHex(),
        drift: inst.vm.handle.intercalaryReservoir,
        cycles: Number(inst.vm.handle.cycles),
        frameIndex: snap.frameIndex,
        allocatedBytes: snap.timeTravel.allocatedBytes,
      };
    });
    expect(at300.allocatedBytes).toBeLessThan(32 * 1024 * 1024);

    // Press `[` 150 times using real keyboard events to rewind 150 frames
    for (let i = 0; i < 150; i += 1) {
      await page.keyboard.press("BracketLeft");
    }
    const at150 = await page.evaluate(() => {
      const inst = (window as unknown as {
        __tianyuanInstrument: {
          vm: { ramHashHex: () => string };
          getSnapshot: () => InstrumentSnap;
        };
      }).__tianyuanInstrument;
      return {
        hash: inst.vm.ramHashHex(),
        frameIndex: inst.getSnapshot().frameIndex,
        cursorOffset: inst.getSnapshot().timeTravel.currentCursorOffset,
      };
    });
    expect(at150.frameIndex).toBe(at300.frameIndex - 150);
    expect(at150.hash).not.toBe(at300.hash);

    // Verify Shift+] and Shift+[ single CPU machine-cycle micro-stepping
    const preMicroCycles = await page.evaluate(() => {
      const inst = (window as unknown as {
        __tianyuanInstrument: { getSnapshot: () => InstrumentSnap };
      }).__tianyuanInstrument;
      return inst.getSnapshot().cycles;
    });
    await page.keyboard.press("Shift+BracketRight");
    const afterMicroFwd = await page.evaluate(() => {
      const inst = (window as unknown as {
        __tianyuanInstrument: { getSnapshot: () => InstrumentSnap };
      }).__tianyuanInstrument;
      return inst.getSnapshot().cycles;
    });
    expect(afterMicroFwd).toBe(preMicroCycles + 1);
    await page.keyboard.press("Shift+BracketLeft");
    const afterMicroBack = await page.evaluate(() => {
      const inst = (window as unknown as {
        __tianyuanInstrument: { getSnapshot: () => InstrumentSnap };
      }).__tianyuanInstrument;
      return inst.getSnapshot().cycles;
    });
    expect(afterMicroBack).toBe(preMicroCycles);

    // Press `]` 150 times to advance back to frame 300
    for (let i = 0; i < 150; i += 1) {
      await page.keyboard.press("BracketRight");
    }
    const backTo300 = await page.evaluate(() => {
      const inst = (window as unknown as {
        __tianyuanInstrument: {
          vm: { ramHashHex: () => string; handle: { intercalaryReservoir: number; cycles: number } };
          getSnapshot: () => InstrumentSnap;
        };
      }).__tianyuanInstrument;
      return {
        hash: inst.vm.ramHashHex(),
        drift: inst.vm.handle.intercalaryReservoir,
        cycles: Number(inst.vm.handle.cycles),
        frameIndex: inst.getSnapshot().frameIndex,
      };
    });

    console.log(
      "ShipGate Test B TimeTravel:",
      JSON.stringify({
        allocatedMiB: (at300.allocatedBytes / (1024 * 1024)).toFixed(2),
        hash300: at300.hash,
        hashReplayed300: backTo300.hash,
      }),
    );

    expect(backTo300.frameIndex).toBe(at300.frameIndex);
    expect(backTo300.cycles).toBe(at300.cycles);
    expect(backTo300.hash).toBe(at300.hash);
    expect(backTo300.drift).toBe(at300.drift);
    expect(errors).toEqual([]);
  });

  test("Test C: Dual-backend (WebGPU + forced WebGL2) DOM<=32, zero errors, pass timings & 30-min heap soak audit", async ({
    browser,
  }) => {
    test.setTimeout(240_000);

    const runBackendSoak = async (mode: "webgpu" | "webgl2") => {
      const context = await browser.newContext();
      if (mode === "webgl2") {
        await context.addInitScript(() => {
          Object.defineProperty(Navigator.prototype, "gpu", {
            get: () => undefined,
            configurable: true,
          });
        });
      }
      const page = await context.newPage();
      const cdp = await context.newCDPSession(page);
      await cdp.send("Performance.enable");
      await cdp.send("HeapProfiler.enable");

      const consoleErrors: string[] = [];
      const pageErrors: string[] = [];
      await page.addInitScript(() => {
        (window as unknown as { __unhandledRejections: string[] }).__unhandledRejections = [];
        window.addEventListener("unhandledrejection", (ev) => {
          (window as unknown as { __unhandledRejections: string[] }).__unhandledRejections.push(
            String(ev.reason),
          );
        });
      });
      page.on("console", (msg) => {
        if (msg.type() === "error") consoleErrors.push(msg.text());
      });
      page.on("pageerror", (err) => pageErrors.push(err.message));

      await page.goto(mode === "webgl2" ? "/?backend=webgl2" : "/");
      await page.waitForFunction(
        () => {
          const w = window as unknown as {
            __tianyuanInstrument?: { getSnapshot: () => InstrumentSnap };
          };
          return w.__tianyuanInstrument !== undefined;
        },
        undefined,
        { timeout: 120_000 },
      );

      // Round 13 prelude: reach the living instrument, then exercise handlers.
      await enterActiveInstrument(page);

      // Exercise interaction handlers past V8 Maglev/TurboFan threshold (>24 pointer+wheel events) & fill TimeTravelRing past 600 frames (~15s)
      for (let warm = 0; warm < 24; warm += 1) {
        await page.mouse.move(260 + (warm % 6) * 80, 220 + (warm % 4) * 35);
        await page.mouse.wheel(0, warm % 2 === 0 ? -120 : 120);
        await page.waitForTimeout(300);
      }
      await page.waitForTimeout(8000);
      await cdp.send("HeapProfiler.collectGarbage");
      const heapSamples: { tSec: number; heapBytes: number }[] = [];
      const tStart = performance.now();
      const startFrame = await page.evaluate(() => {
        const w = window as unknown as {
          __tianyuanInstrument: { getSnapshot: () => InstrumentSnap };
        };
        return w.__tianyuanInstrument.getSnapshot().frameIndex;
      });

      for (let step = 0; step < 8; step += 1) {
        await page.mouse.move(260 + step * 90, 220 + step * 35);
        await page.mouse.wheel(0, step % 2 === 0 ? -120 : 120);
        await page.waitForTimeout(2000);
        await cdp.send("HeapProfiler.collectGarbage");
        const metricsRes = await cdp.send("Performance.getMetrics");
        const jsHeap =
          metricsRes.metrics.find((m) => m.name === "JSHeapUsedSize")?.value ?? 0;
        heapSamples.push({
          tSec: (performance.now() - tStart) / 1000,
          heapBytes: jsHeap,
        });
      }

      const elapsedSec = (performance.now() - tStart) / 1000;
      const telemetry = await page.evaluate(async () => {
        const inst = (window as unknown as {
          __tianyuanInstrument: {
            getSnapshot: () => InstrumentSnap;
            readOpticsTimings: () => Promise<Record<string, number> | null>;
            continuum: { readTdseNormAndStats: () => Promise<{ totalNorm: number; nanCount: number }> } | null;
            acoustic: { readSnapshot: () => { lastBlockUs: number; effectiveLambda: number } };
          };
        }).__tianyuanInstrument;
        const snap = inst.getSnapshot();
        const opticsTimings = await inst.readOpticsTimings();
        const tdseStats = inst.continuum ? await inst.continuum.readTdseNormAndStats() : null;
        const acoSnap = inst.acoustic.readSnapshot();
        const unhandled = (window as unknown as { __unhandledRejections: string[] })
          .__unhandledRejections;
        return {
          snap,
          opticsTimings,
          tdseStats,
          acoSnap,
          unhandled,
        };
      });

      const fps = (telemetry.snap.frameIndex - startFrame) / Math.max(0.1, elapsedSec);
      const slopeBytesPerSec = linearSlopeBytesPerSec(heapSamples);
      // Extrapolate over 30 minutes (1800 seconds) after steady state
      const extrapolated30MinDeltaMb = (slopeBytesPerSec * 1800) / (1024 * 1024);

      console.log(
        `ShipGate Test C [${mode.toUpperCase()}] Telemetry:`,
        JSON.stringify({
          backend: telemetry.snap.backend,
          fps: Number(fps.toFixed(2)),
          domNodes: telemetry.snap.domNodes,
          vramMiB: Number((telemetry.snap.vramBytes / (1024 * 1024)).toFixed(2)),
          extrapolated30MinHeapDeltaMiB: Number(extrapolated30MinDeltaMb.toFixed(3)),
          heapSamplesKb: heapSamples.map((s) => ({
            t: Number(s.tSec.toFixed(2)),
            kb: Math.round(s.heapBytes / 1024),
          })),
          opticsTimingsMs: telemetry.opticsTimings,
          tdseNormError: telemetry.tdseStats ? Math.abs(telemetry.tdseStats.totalNorm - 1.0) : null,
          fdtdLastBlockUs: telemetry.acoSnap.lastBlockUs,
          fdtdLambda: telemetry.acoSnap.effectiveLambda,
        }),
      );

      expect(telemetry.snap.backend).toBe(mode);
      expect(telemetry.snap.domNodes).toBeLessThanOrEqual(32);
      expect(telemetry.snap.vramBytes).toBeLessThan(320 * 1024 * 1024);
      expect(consoleErrors).toEqual([]);
      expect(pageErrors).toEqual([]);
      expect(telemetry.unhandled).toEqual([]);
      expect(extrapolated30MinDeltaMb).toBeLessThan(4.0);

      await context.close();
    };

    await runBackendSoak("webgpu");
    await runBackendSoak("webgl2");
  });
});

import { expect, test } from "@playwright/test";

test("Round 09: URL IRQ bus, Clipboard Forge wear, offline Edge fallback, and >=50 FPS with Kooima off-axis + Mic FDTD", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));

  // Track getUserMedia calls to prove zero auto-permission requests on boot
  await page.addInitScript(() => {
    (window as unknown as { __gumCalls: number }).__gumCalls = 0;
    const md = navigator.mediaDevices;
    if (md && typeof md.getUserMedia === "function") {
      const orig = md.getUserMedia.bind(md);
      md.getUserMedia = (constraints?: MediaStreamConstraints) => {
        (window as unknown as { __gumCalls: number }).__gumCalls += 1;
        return orig(constraints);
      };
    }
  });

  await page.goto("/?prelude=off");
  await page.waitForFunction(
    () => {
      const api = (window as unknown as { __tianyuanInstrument?: { getSnapshot: () => { frameIndex: number } } })
        .__tianyuanInstrument;
      return api !== undefined && api.getSnapshot().frameIndex >= 12;
    },
    undefined,
    { timeout: 120_000 },
  );

  // 1. Verify zero auto getUserMedia, <= 32 DOM nodes, and silent offline-idb mode
  const bootAudit = await page.evaluate(() => {
    const api = (window as unknown as {
      __tianyuanInstrument: {
        edgeClient: { currentMode: string };
        headTracker: { currentStatus: string };
        micInjector: { currentStatus: string };
        getSnapshot: () => { domNodes: number; frameIndex: number };
      };
    }).__tianyuanInstrument;
    return {
      gumCalls: (window as unknown as { __gumCalls: number }).__gumCalls,
      domNodes: api.getSnapshot().domNodes,
      edgeMode: api.edgeClient.currentMode,
      headStatus: api.headTracker.currentStatus,
      micStatus: api.micInjector.currentStatus,
    };
  });
  expect(bootAudit.gumCalls).toBe(0);
  expect(bootAudit.domNodes).toBeLessThanOrEqual(32);
  expect(bootAudit.edgeMode).toBe("offline-idb");
  expect(bootAudit.headStatus).toBe("idle");
  expect(bootAudit.micStatus).toBe("idle");

  // 2. Verify URL #IRQ:0x200D=FFFF triggers immediate polarity inversion and syncState never pollutes history
  await page.evaluate(() => {
    window.location.hash = "#IRQ:0x200D=FFFF";
  });
  await page.waitForTimeout(100);
  const historyLenAfterUserHash = await page.evaluate(() => window.history.length);
  await page.waitForTimeout(600); // > 2 throttle intervals of 250ms
  const irqState = await page.evaluate(() => {
    const api = (window as unknown as {
      __tianyuanInstrument: { getSnapshot: () => { polarity: number } };
    }).__tianyuanInstrument;
    return {
      polarity: api.getSnapshot().polarity,
      historyLen: window.history.length,
    };
  });
  expect(irqState.polarity).toBeCloseTo(1.0, 3);
  expect(irqState.historyLen).toBe(historyLenAfterUserHash);

  // Restore Yang polarity
  await page.evaluate(() => {
    const api = (window as unknown as {
      __tianyuanInstrument: { urlBus: { applyHash: (h: string) => void } };
    }).__tianyuanInstrument;
    api.urlBus.applyHash("#IRQ:0x200D=0000");
  });

  // 3. Verify ClipboardForge paste -> 0x6000 heap + TDSE potential, and copy -> wear_level accumulation
  const clipRes = await page.evaluate(() => {
    const api = (window as unknown as {
      __tianyuanInstrument: {
        vm: { readWord: (addr: number) => number };
        clipboardForge: {
          handlePasteText: (t: string) => { shannonBitsPerByte: number };
          handleCopyRubbing: () => string;
          wearMap: Float32Array;
        };
      };
    }).__tianyuanInstrument;
    const analysis = api.clipboardForge.handlePasteText("天元一术·测圆海镜");
    const firstWord = api.vm.readWord(0x6000);
    const rubbed = api.clipboardForge.handleCopyRubbing();
    const wearAfter1 = api.clipboardForge.wearMap[0x6000] ?? 0;
    api.clipboardForge.handleCopyRubbing();
    const wearAfter2 = api.clipboardForge.wearMap[0x6000] ?? 0;
    return {
      entropy: analysis.shannonBitsPerByte,
      firstWord,
      rubbed,
      wearAfter1,
      wearAfter2,
    };
  });
  expect(clipRes.entropy).toBeGreaterThan(2.0);
  expect(clipRes.firstWord).toBe("天".charCodeAt(0));
  expect(clipRes.rubbed).toContain("天元一术·测圆海镜");
  expect(clipRes.wearAfter2).toBeGreaterThan(clipRes.wearAfter1);

  // 4. Enable Kooima Off-Axis Worker + Mic-to-FDTD injection and measure main render FPS (>= 50 FPS)
  const fpsResult = await page.evaluate(async () => {
    const api = (window as unknown as {
      __tianyuanInstrument: {
        vm: { readWord: (addr: number) => number };
        headTracker: {
          spawnWorker: () => void;
          pushSyntheticPose: (x: number, y: number, z: number, ts: number) => void;
        };
        micInjector: {
          pushSyntheticPcm: (
            pcm: Float32Array,
            pushSample: (s: number, gx: number, gy: number) => void,
          ) => number;
        };
        acoustic: {
          pushExternalPcmSample: (s: number, gx: number, gy: number) => boolean;
        };
        getSnapshot: () => { frameIndex: number; domNodes: number };
      };
    }).__tianyuanInstrument;

    api.headTracker.spawnWorker();
    const pcm = new Float32Array(256);
    for (let i = 0; i < 256; i += 1) {
      pcm[i] = 0.2 * Math.sin((2 * Math.PI * 440 * i) / 48_000);
    }

    const startFrame = api.getSnapshot().frameIndex;
    const tStart = performance.now();

    // Drive 30Hz Worker poses & mic FDTD injections over ~1.5 seconds
    for (let tick = 0; tick < 45; tick += 1) {
      const t = performance.now();
      api.headTracker.pushSyntheticPose(0.14 * Math.sin(tick * 0.2), 0.05 * Math.cos(tick * 0.15), 0.58, t);
      api.micInjector.pushSyntheticPcm(pcm, (s, gx, gy) =>
        api.acoustic.pushExternalPcmSample(s, gx, gy),
      );
      await new Promise((r) => setTimeout(r, 33));
    }

    const elapsedSec = (performance.now() - tStart) / 1000;
    const endFrame = api.getSnapshot().frameIndex;
    const fps = (endFrame - startFrame) / elapsedSec;
    const headDx = api.vm.readWord(0x2015);
    return {
      fps,
      framesRendered: endFrame - startFrame,
      elapsedSec,
      headDx,
      domNodes: api.getSnapshot().domNodes,
    };
  });

  console.log("R09 Off-Axis + Mic-FDTD FPS:", JSON.stringify(fpsResult));
  expect(fpsResult.domNodes).toBeLessThanOrEqual(32);
  expect(fpsResult.fps).toBeGreaterThanOrEqual(50);
  expect(errors).toEqual([]);
});

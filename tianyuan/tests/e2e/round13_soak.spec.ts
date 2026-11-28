import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { enterActiveInstrument } from "./helpers/enterActiveInstrument.ts";

interface InstrumentHandle {
  getSnapshot: () => { backend: string; domNodes: number; frameIndex: number };
  getEditorialStats: () => { presentedFrames: number; drawCalls: number } | null;
  getR13Snapshot: () => { realm: number; arrivalSerial: number };
}

test.use({ trace: "off" });

const OUT = "verification/round13";
const minutes = Number.parseInt(process.env.R13_SOAK_MINUTES ?? "1", 10);
const BACKENDS = (process.env.R13_SOAK_BACKENDS ?? "webgpu,webgl2").split(",") as Array<"webgpu" | "webgl2">;

for (const backend of BACKENDS) {
  test(`R13 soak on ${backend} for ${minutes} min`, async ({ browser }) => {
    test.setTimeout((minutes + 3) * 60_000);
    mkdirSync(OUT, { recursive: true });
    const context = await browser.newContext();
    const page = await context.newPage();
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => consoleErrors.push(err.message));

    const cdp = await context.newCDPSession(page);
    await cdp.send("Performance.enable");
    await cdp.send("HeapProfiler.enable");
    const sampleHeap = async (): Promise<number> => {
      // Same-method sampling: collect twice with a settle window in between.
      await cdp.send("HeapProfiler.collectGarbage");
      await page.waitForTimeout(400);
      await cdp.send("HeapProfiler.collectGarbage");
      await page.waitForTimeout(200);
      const m = await cdp.send("Performance.getMetrics");
      return m.metrics.find((entry) => entry.name === "JSHeapUsedSize")?.value ?? 0;
    };

    await page.goto(backend === "webgl2" ? "/?backend=webgl2&r13test=1" : "/?r13test=1");
    await enterActiveInstrument(page);

    // Warm-up: fill every one-time cache (atlas strings, guide layout, glyph
    // metrics) before the soak baseline, so the budget measures steady state.
    let tick = 0;
    const pump = async (): Promise<void> => {
      const x = 320 + ((tick * 97) % 640);
      const y = 240 + ((tick * 53) % 300);
      await page.mouse.move(x, y);
      if (tick % 5 === 0) await page.mouse.wheel(0, tick % 10 === 0 ? -240 : 240);
      if (tick % 7 === 0) await page.mouse.click(x, y);
      if (tick % 23 === 0) await page.keyboard.press("?");
      if (tick % 29 === 0) await page.keyboard.press("Escape");
      tick += 1;
      await page.waitForTimeout(250);
    };
    const warmUntil = Date.now() + 15_000;
    while (Date.now() < warmUntil) await pump();
    await page.waitForTimeout(1000);
    const heapStart = await sampleHeap();
    const frameStart = await page.evaluate(() => {
      const w = window as unknown as { __tianyuanInstrument: InstrumentHandle };
      return w.__tianyuanInstrument.getSnapshot().frameIndex;
    });

    const deadline = Date.now() + minutes * 60_000;
    const tStart = Date.now();
    while (Date.now() < deadline) {
      const x = 320 + ((tick * 97) % 640);
      const y = 240 + ((tick * 53) % 300);
      await page.mouse.move(x, y);
      if (tick % 5 === 0) await page.mouse.wheel(0, tick % 10 === 0 ? -240 : 240);
      if (tick % 7 === 0) await page.mouse.click(x, y);
      if (tick % 23 === 0) await page.keyboard.press("?");
      if (tick % 29 === 0) await page.keyboard.press("Escape");
      if (tick % 41 === 0) {
        await page.evaluate(() => {
          const w = window as unknown as { __tianyuanInstrument: InstrumentHandle };
          const realm = w.__tianyuanInstrument.getR13Snapshot().realm;
          const target = (realm + 1) % 5;
          (w.__tianyuanInstrument as unknown as { requestRealmForTest: ((r: number) => number) | null })
            .requestRealmForTest?.(target);
        });
      }
      tick += 1;
      await page.waitForTimeout(250);
    }

    const heapEnd = await sampleHeap();
    const final = await page.evaluate(() => {
      const w = window as unknown as { __tianyuanInstrument: InstrumentHandle };
      return {
        snap: w.__tianyuanInstrument.getSnapshot(),
        editorial: w.__tianyuanInstrument.getEditorialStats(),
        r13: w.__tianyuanInstrument.getR13Snapshot(),
      };
    });

    const elapsedSec = (Date.now() - tStart) / 1000;
    const report = {
      backend,
      minutes,
      elapsedSec,
      browserVersion: context.browser()?.version() ?? "unknown",
      domNodes: final.snap.domNodes,
      frameIndexStart: frameStart,
      frameIndexEnd: final.snap.frameIndex,
      fps: (final.snap.frameIndex - frameStart) / Math.max(1, elapsedSec),
      heapStartBytes: heapStart,
      heapEndBytes: heapEnd,
      heapDeltaBytes: heapEnd - heapStart,
      editorial: final.editorial,
      realm: final.r13.realm,
      arrivalSerial: final.r13.arrivalSerial,
      consoleErrors,
    };
    writeFileSync(`${OUT}/soak-${backend}.json`, JSON.stringify(report, null, 2));

    expect(report.domNodes).toBeLessThanOrEqual(24);
    expect(report.heapDeltaBytes).toBeLessThan(256 * 1024);
    expect(consoleErrors).toEqual([]);
    await context.close();
  });
}

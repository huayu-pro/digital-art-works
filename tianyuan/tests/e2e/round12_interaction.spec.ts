import { expect, test } from "@playwright/test";

interface R12Snapshot {
  gestureState: string;
  lastGesture: string;
  gestureEvents: number;
  scaleIndex: number;
  scaleLog10: number;
  qiExceptionCount: number;
  qiActiveCells: number;
  doubleClickFrame: number;
  acousticMaskSequence: number;
  extendedMmio: number[];
}

interface DebugApi {
  getR12Snapshot: () => R12Snapshot;
  getSnapshot: () => { frameIndex: number; domNodes: number; scaleLog10: number };
}

async function waitReady(page: import("@playwright/test").Page): Promise<void> {
  await page.waitForFunction(() => {
    const api = (window as unknown as { __tianyuanInstrument?: DebugApi }).__tianyuanInstrument;
    return api !== undefined && api.getSnapshot().frameIndex >= 10;
  }, undefined, { timeout: 120_000 });
}

async function snapshot(page: import("@playwright/test").Page): Promise<R12Snapshot> {
  return page.evaluate(() => {
    const api = (window as unknown as { __tianyuanInstrument: DebugApi }).__tianyuanInstrument;
    return api.getR12Snapshot();
  });
}

test("Round 12 unified gestures, camera and Qi snapshot", async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.goto("/?prelude=off");
  await waitReady(page);

  const initial = await snapshot(page);
  expect(initial.extendedMmio).toHaveLength(6);
  expect(initial.qiExceptionCount).toBe(0);
  expect(initial.gestureState).toBe("idle");

  // Left click -> strum (single semantic event).
  await page.mouse.move(410, 300);
  await page.mouse.click(410, 300);
  await page.waitForTimeout(120);
  let snap = await snapshot(page);
  expect(snap.lastGesture).toBe("strum");
  expect(snap.gestureEvents).toBeGreaterThan(initial.gestureEvents);

  // Double click -> touch ink.
  await page.mouse.dblclick(430, 310, { delay: 60 });
  await page.waitForTimeout(160);
  snap = await snapshot(page);
  expect(snap.lastGesture).toBe("touchInk");
  expect(snap.doubleClickFrame).toBeGreaterThanOrEqual(0);

  // Round 13: Shift + drag in 碑之会 is the wall cut (it was R12's orbit).
  await page.keyboard.down("Shift");
  await page.mouse.move(420, 300);
  await page.mouse.down();
  await page.mouse.move(500, 340, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up("Shift");
  await page.waitForTimeout(120);
  snap = await snapshot(page);
  expect(["cut", "idle"]).toContain(snap.gestureState);
  expect(snap.lastGesture).toBe("cut");

  // Space + drag -> pan (not a pause).
  await page.keyboard.down("Space");
  await page.mouse.move(420, 300);
  await page.mouse.down();
  await page.mouse.move(470, 320, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up("Space");
  await page.waitForTimeout(120);
  snap = await snapshot(page);
  expect(snap.lastGesture).toBe("pan");

  // Right click -> Born collapse.
  await page.mouse.click(400, 280, { button: "right" });
  await page.waitForTimeout(120);
  snap = await snapshot(page);
  expect(snap.lastGesture).toBe("collapse");

  // Wheel changes the scale index/log10.
  const before = await snapshot(page);
  await page.mouse.move(420, 300);
  await page.mouse.wheel(0, -600);
  await page.waitForTimeout(160);
  snap = await snapshot(page);
  expect(snap.scaleLog10).toBeGreaterThan(before.scaleLog10);

  expect(errors).toEqual([]);
  expect(initial.qiActiveCells).toBeGreaterThanOrEqual(0);
});

test("Round 12 extended MMIO window is addressable and does not alias RAM", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/?prelude=off");
  await waitReady(page);
  const result = await page.evaluate(() => {
    const api = (window as unknown as {
      __TIANYUAN__: {
        patch: (a: number, v: number) => { extendedMmio?: boolean };
        inspect: (a: number) => { inspected?: { word: string; extendedMmio?: boolean } };
      };
    }).__TIANYUAN__;
    const patched = api.patch(0xf030, 0xbeef);
    const inspected = api.inspect(0xf030);
    const legacy = api.inspect(0x2008);
    return { patched, inspected, legacy };
  });
  expect(result.patched.extendedMmio).toBe(true);
  expect(result.inspected.inspected?.extendedMmio).toBe(true);
  expect(result.inspected.inspected?.word).toBe("0xbeef");
  expect(result.legacy.inspected?.extendedMmio).toBe(false);
});

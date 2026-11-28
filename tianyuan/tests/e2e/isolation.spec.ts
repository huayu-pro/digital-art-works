import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { enterActiveInstrument } from "./helpers/enterActiveInstrument.ts";

interface IsolationSnap {
  crossOriginIsolated: boolean;
  sharedArrayBuffer: boolean;
  backend: string;
  frameIndex: number;
  cycles: number;
  waveEvents: number;
  acousticMaskSequence: number;
  preludePhase: string;
}

/**
 * Round 14: the isolation gate reads the live instrument's own runtime
 * snapshot. The old `#isolation` / hidden `#status` text is no longer
 * consulted — those nodes never existed on the live path, and the boot
 * diagnostic VM is not the instrument the user actually runs.
 */
test("TIANYUAN boots inside a cross-origin-isolated document", async ({ page }) => {
  await page.goto("/");
  const isolated = await page.evaluate(() => globalThis.crossOriginIsolated);
  expect(isolated).toBe(true);

  await enterActiveInstrument(page);

  await page.waitForFunction(
    () => {
      const w = window as unknown as {
        __tianyuanInstrument?: { getIsolationSnapshot?: () => IsolationSnap };
      };
      const snap = w.__tianyuanInstrument?.getIsolationSnapshot?.();
      if (snap === undefined) return false;
      // The boot kernel must have actually run (cycles committed) and the
      // sound hardware must have emitted at least one WAVE_EMIT that the
      // acoustic engine consumed.
      return snap.cycles >= 65_536 && snap.waveEvents > 0;
    },
    undefined,
    { timeout: 120_000 },
  );

  const snap = await page.evaluate(() => {
    const w = window as unknown as {
      __tianyuanInstrument: { getIsolationSnapshot: () => IsolationSnap };
    };
    return w.__tianyuanInstrument.getIsolationSnapshot();
  });
  expect(snap.crossOriginIsolated).toBe(true);
  expect(snap.sharedArrayBuffer).toBe(true);
  expect(snap.cycles).toBeGreaterThanOrEqual(65_536);
  expect(snap.waveEvents).toBeGreaterThan(0);
  expect(Number.isInteger(snap.acousticMaskSequence)).toBe(true);
  expect(snap.preludePhase).toBe("ACTIVE");

  mkdirSync("verification/round14", { recursive: true });
  writeFileSync(
    "verification/round14/isolation.json",
    JSON.stringify(snap, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2),
  );
});

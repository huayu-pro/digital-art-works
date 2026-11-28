import type { Page } from "@playwright/test";

/**
 * Brings the instrument to the live ACTIVE phase through real input.
 *
 * R13 boots under the poetic prelude: the first discrete input dissolves it
 * and is swallowed, a second one skips the 3.2 s unfurl. Legacy specs that
 * need the world can equally use `?prelude=off`.
 */
export async function enterActiveInstrument(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const inst = (window as unknown as { __tianyuanInstrument?: { prelude?: { phase?: string } } }).__tianyuanInstrument;
    return inst?.prelude?.phase !== undefined;
  }, undefined, { timeout: 120_000 });

  const phase = (): Promise<string> =>
    page.evaluate(() => {
      const inst = (window as unknown as { __tianyuanInstrument: { prelude: { phase: string } } }).__tianyuanInstrument;
      return inst.prelude.phase;
    });

  const viewport = page.viewportSize() ?? { width: 1280, height: 720 };
  const x = Math.round(viewport.width / 2);
  const y = Math.round(viewport.height / 2);
  if ((await phase()) === "PRELUDE") {
    await page.mouse.click(x, y);
  }
  await page.waitForFunction(
    () => {
      const inst = (window as unknown as { __tianyuanInstrument: { prelude: { phase: string } } }).__tianyuanInstrument;
      return inst.prelude.phase === "UNFURLING" || inst.prelude.phase === "ACTIVE";
    },
    undefined,
    { timeout: 15_000 },
  );
  if ((await phase()) === "UNFURLING") {
    await page.mouse.click(x, y);
  }
  await page.waitForSelector('#prelude[aria-hidden="true"]', { state: "attached", timeout: 20_000 });
}

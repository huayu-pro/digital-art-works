import { chromium } from "@playwright/test";
const browser = await chromium.launch({ channel: "chrome", args: ["--enable-unsafe-webgpu", "--enable-features=Vulkan,WebGPU", "--use-angle=vulkan"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto("http://127.0.0.1:4174/?r13test=1");
await page.waitForFunction(() => window.__tianyuanInstrument?.prelude?.phase !== undefined, undefined, { timeout: 120000 });
await page.mouse.click(640, 360);
await page.waitForTimeout(5000);
const out = await page.evaluate(async () => {
  const inst = window.__tianyuanInstrument;
  const a = inst.getEditorialStats();
  const t0 = performance.now();
  await new Promise((r) => setTimeout(r, 1000));
  const b = inst.getEditorialStats();
  const s = inst.getR15Snapshot();
  return { before: a.drawCalls, after: b.drawCalls, dt: performance.now() - t0, polarity: s.polarity.displayValue, frame: s.frameIndex };
});
console.log(JSON.stringify(out));
await browser.close();

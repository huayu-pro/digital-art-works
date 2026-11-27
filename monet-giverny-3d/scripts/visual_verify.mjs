import { chromium } from 'playwright';
import { createServer } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const RENDERS_DIR = path.join(ROOT, 'artifacts', 'renders');
const METRICS_PATH = path.join(ROOT, 'artifacts', 'perf_metrics.json');

const SHOTS = [
  { filename: 'cam1_bridge_morning.png', cam: 'cam1', era: 'morning_1899', channel: 'final' },
  { filename: 'cam2_path_summer.png', cam: 'cam2', era: 'summer_1900', channel: 'final' },
  { filename: 'cam3_willows_sunset.png', cam: 'cam3', era: 'sunset_orangerie', channel: 'final' },
  { filename: 'cam1_bridge_late.png', cam: 'cam1', era: 'late_1918', channel: 'final' },
  { filename: 'cam4_arches.png', cam: 'cam4', era: 'summer_1900', channel: 'final' },
  { filename: 'cam5_aerial.png', cam: 'cam5', era: 'summer_1900', channel: 'final' },
  { filename: 'debug_raw_vs_final.png', cam: 'cam1', era: 'morning_1899', channel: 'split' },
];

async function main() {
  fs.mkdirSync(RENDERS_DIR, { recursive: true });
  const server = await createServer({
    root: ROOT,
    server: { port: 4174, strictPort: true },
    logLevel: 'silent',
  });
  await server.listen();

  const errors = [];
  const warnings = [];
  const shotStats = [];

  try {
    const browser = await chromium.launch({
      headless: true,
      args: [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
      ],
    });
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });

    page.on('pageerror', (err) => {
      errors.push(`PAGEERROR: ${err.message}`);
    });
    page.on('console', (msg) => {
      const text = msg.text();
      if (msg.type() === 'error') {
        errors.push(`CONSOLE_ERROR: ${text}`);
      } else if (msg.type() === 'warning' && /shader|webgl|glsl/i.test(text)) {
        warnings.push(`SHADER_WARN: ${text}`);
      }
    });

    await page.goto('http://localhost:4174/?paused=1', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => Boolean(window.__MONET_APP__), { timeout: 30000 });

    await page.evaluate(() => {
      window.__MONET_APP__.setPaused(true);
      window.__MONET_APP__.setUiVisible(false);
    });

    for (const shot of SHOTS) {
      await page.evaluate((s) => {
        window.__MONET_APP__.setCameraPreset(s.cam);
        window.__MONET_APP__.setEra(s.era);
        window.__MONET_APP__.setViewChannel(s.channel);
      }, shot);

      // Step 20 frames in small batches so GPU command queue stays responsive
      for (let b = 0; b < 4; b++) {
        await page.evaluate(() => {
          window.__MONET_APP__.stepFrames(5);
        });
      }
      const m = await page.evaluate(() => window.__MONET_APP__.getMetrics());

      const outPath = path.join(RENDERS_DIR, shot.filename);
      await page.screenshot({ path: outPath, timeout: 120000 });
      shotStats.push({ shot: shot.filename, ...m });
      console.log(
        `[RENDER] ${shot.filename}: drawCalls=${m.drawCalls}, triangles=${m.triangles}, instances=${m.totalInstances}`
      );
    }

    // Smoke test interactive UI + walk mode + TA panel toggle without errors
    await page.evaluate(() => {
      window.__MONET_APP__.setUiVisible(true);
      window.__MONET_APP__.setViewChannel('final');
    });
    await page.keyboard.press('KeyH');
    await page.keyboard.press('KeyH');

    await browser.close();

    const maxDrawCalls = Math.max(...shotStats.map((s) => s.drawCalls));
    const maxTriangles = Math.max(...shotStats.map((s) => s.triangles));
    const report = {
      timestamp: new Date().toISOString(),
      maxDrawCalls,
      maxTriangles,
      totalInstances: shotStats[0]?.totalInstances ?? 0,
      shaderErrors: errors.length + warnings.length,
      errors,
      warnings,
      shots: shotStats,
    };
    fs.writeFileSync(METRICS_PATH, JSON.stringify(report, null, 2));
    console.log(
      `[PERF] maxDrawCalls=${maxDrawCalls} (<120: ${maxDrawCalls < 120}), instances=${report.totalInstances}, errors=${report.shaderErrors}`
    );

    if (errors.length > 0 || warnings.length > 0) {
      console.error('VISUAL_VERIFY_ERRORS:', [...errors, ...warnings].join('\n'));
      process.exitCode = 1;
    } else if (maxDrawCalls >= 120) {
      console.error(`Draw calls exceeded limit: ${maxDrawCalls} >= 120`);
      process.exitCode = 1;
    }
  } finally {
    await server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

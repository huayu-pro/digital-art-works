import { chromium } from 'playwright';
import { createServer } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const OUT_PATH = path.join(ROOT, 'artifacts', 'renders', 'gate2_shader_test.png');

async function main() {
  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  const server = await createServer({
    root: ROOT,
    server: { port: 4173, strictPort: true },
    logLevel: 'silent',
  });
  await server.listen();
  const errors = [];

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
    page.on('pageerror', (e) => errors.push(`PAGEERROR: ${e.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error' || msg.type() === 'warning') {
        const text = msg.text();
        if (text.includes('Shader') || msg.type() === 'error') {
          errors.push(`CONSOLE_${msg.type().toUpperCase()}: ${text}`);
        }
      }
    });

    await page.goto('http://localhost:4173/', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => window.__GATE2_APP__ && window.__GATE2_APP__.getInfo().frames >= 6, {
      timeout: 30000,
    });
    const info = await page.evaluate(() => {
      window.__GATE2_APP__.setPaused(true);
      window.__GATE2_APP__.renderNow();
      return window.__GATE2_APP__.getInfo();
    });
    await page.screenshot({ path: OUT_PATH });
    await browser.close();

    console.log('GATE2_INFO:', JSON.stringify(info));
    if (errors.length > 0) {
      console.error('GATE2_ERRORS:\n' + errors.join('\n'));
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

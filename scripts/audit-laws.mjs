import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { chromium } from 'playwright';
import { preview } from 'vite';

const ROOT = process.cwd();
const PORT = 4181;
const BASE_URL = `http://127.0.0.1:${PORT}`;

const FORBIDDEN_FONT_EXTS = new Set(['.woff', '.woff2', '.ttf', '.otf']);
const FORBIDDEN_PACKAGES = [
  'react',
  'react-dom',
  'vue',
  'tailwindcss',
  'three',
  'pixi.js',
  '@fortawesome',
  'lucide-react',
  'lucide',
  'heroicons',
  '@fontsource',
];

const STATIC_RULES = [
  {
    name: 'External Font / CDN Link',
    regex:
      /(fonts\.googleapis|fonts\.gstatic|typekit|cdn\.jsdelivr|unpkg\.com|cdnjs\.cloudflare|<link[^>]+href=["']https?:|@import\s+(?:url\()?["']?https?:)/i,
  },
  {
    name: 'CSS @font-face or Font Binary Reference',
    regex: /(@font-face|\.(?:woff2?|ttf|otf)\b)/i,
  },
  {
    name: 'Canvas Native Text API (fillText / strokeText)',
    regex: /\b(fillText|strokeText)\b/,
  },
  {
    name: 'Forbidden Framework / Glassmorphism / Flat Canvas2D Shadow Hack',
    regex: /(\btailwindcss\b|@tailwind\b|-webkit-backdrop-filter|backdrop-filter|\bshadowBlur\b)/i,
  },
  {
    name: 'Unicode Emoji',
    regex: /\p{Extended_Pictographic}/u,
  },
  {
    name: 'Gray / Black Shadow or Dark Void',
    regex: /(rgba?\(\s*0\s*,\s*0\s*,\s*0\b|#000000\b|#000(?![0-9a-fA-F])|#0a0a0f\b)/i,
  },
  {
    name: 'Literal Religious / Theological Term',
    regex:
      /(神迹|神性|圣殿|圣环|圣纹|祈祷|祝福|\b(?:God|Divine|Sacred|Holy|Sanctuary|Cathedral|Blessing|Choir|Astrolabe)\b)/i,
  },
];

function walkFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, out);
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

function runStaticAudit() {
  const violations = [];

  const pkgPath = path.join(ROOT, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const allDeps = {
    ...(pkg.dependencies ?? {}),
    ...(pkg.devDependencies ?? {}),
  };
  for (const forbidden of FORBIDDEN_PACKAGES) {
    if (Object.prototype.hasOwnProperty.call(allDeps, forbidden)) {
      violations.push(`package.json: forbidden dependency "${forbidden}"`);
    }
  }

  const filesToScan = [
    path.join(ROOT, 'index.html'),
    ...walkFiles(path.join(ROOT, 'src')),
  ].filter((p) => fs.existsSync(p));

  for (const filePath of filesToScan) {
    const rel = path.relative(ROOT, filePath);
    const ext = path.extname(filePath).toLowerCase();
    if (FORBIDDEN_FONT_EXTS.has(ext)) {
      violations.push(`${rel}: forbidden font asset (${ext})`);
      continue;
    }

    const content = fs.readFileSync(filePath, 'utf8');
    const lines = content.split(/\r?\n/);
    for (const rule of STATIC_RULES) {
      for (let i = 0; i < lines.length; i++) {
        const match = lines[i].match(rule.regex);
        if (match) {
          violations.push(
            `${rel}:${i + 1} [${rule.name}] matched "${match[0]}"`,
          );
        }
      }
    }
  }

  return violations;
}

async function launchChromium() {
  const launchOpts = {
    headless: true,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl'],
  };
  try {
    return await chromium.launch(launchOpts);
  } catch {
    const systemChrome = '/usr/bin/google-chrome';
    if (fs.existsSync(systemChrome)) {
      return await chromium.launch({
        ...launchOpts,
        executablePath: systemChrome,
      });
    }
    throw new Error(
      'Unable to launch Playwright Chromium or /usr/bin/google-chrome. Run `npx playwright install chromium`.',
    );
  }
}

async function runRuntimeAudit() {
  const distIndex = path.join(ROOT, 'dist', 'index.html');
  if (!fs.existsSync(distIndex)) {
    return ['dist/index.html missing — run `npm run build` before `npm run audit:laws`.'];
  }

  const violations = [];
  const server = await preview({
    root: ROOT,
    preview: {
      host: '127.0.0.1',
      port: PORT,
      strictPort: true,
    },
  });

  let browser = null;
  try {
    browser = await launchChromium();

    for (const route of ['/', '/?debug=physics', '/?debug=gi', '/?specimen=1']) {
      const context = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 2,
      });
      const page = await context.newPage();

      const externalRequests = [];
      const consoleErrors = [];
      const pageErrors = [];

      page.on('request', (req) => {
        const url = req.url();
        if (
          !url.startsWith(BASE_URL) &&
          !url.startsWith('data:') &&
          !url.startsWith('blob:')
        ) {
          externalRequests.push(url);
        }
      });
      page.on('console', (msg) => {
        if (msg.type() === 'error') {
          consoleErrors.push(msg.text());
        }
      });
      page.on('pageerror', (err) => {
        pageErrors.push(String(err));
      });

      await page.goto(`${BASE_URL}${route}`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(400);

      const domAudit = await page.evaluate(() => {
        const fontCount = document.fonts ? document.fonts.size : 0;
        const visibleTextNodes = [];

        const walker = document.createTreeWalker(
          document.body,
          NodeFilter.SHOW_TEXT,
        );
        let node = walker.nextNode();
        while (node) {
          const text = (node.nodeValue ?? '').trim();
          if (text.length > 0) {
            const parent = node.parentElement;
            const tag = parent?.tagName?.toUpperCase() ?? '';
            const ignoredTag =
              tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT';
            const inSrOnly = Boolean(parent?.closest('.sr-only'));
            if (!ignoredTag && !inSrOnly) {
              visibleTextNodes.push({
                tag,
                text: text.slice(0, 60),
              });
            }
          }
          node = walker.nextNode();
        }

        const canvas = document.getElementById('cosmos');
        const canvasRect = canvas ? canvas.getBoundingClientRect() : null;

        return {
          fontCount,
          visibleTextNodes,
          canvasWidth: canvasRect?.width ?? 0,
          canvasHeight: canvasRect?.height ?? 0,
        };
      });

      if (domAudit.fontCount !== 0) {
        violations.push(`${route}: document.fonts.size === ${domAudit.fontCount} (expected 0)`);
      }
      if (domAudit.visibleTextNodes.length > 0) {
        violations.push(
          `${route}: found visible native DOM text outside .sr-only: ${JSON.stringify(domAudit.visibleTextNodes)}`,
        );
      }
      if (domAudit.canvasWidth <= 0 || domAudit.canvasHeight <= 0) {
        violations.push(`${route}: #cosmos has zero rendered dimensions`);
      }
      if (externalRequests.length > 0) {
        violations.push(`${route}: external network requests detected: ${externalRequests.join(', ')}`);
      }
      if (consoleErrors.length > 0) {
        violations.push(`${route}: console errors: ${consoleErrors.join(' | ')}`);
      }
      if (pageErrors.length > 0) {
        violations.push(`${route}: uncaught page errors: ${pageErrors.join(' | ')}`);
      }

      await context.close();
    }
  } finally {
    if (browser) await browser.close();
    await server.close();
  }

  return violations;
}

async function main() {
  console.log('[audit:laws] Running static law scan across index.html, package.json, src/** ...');
  const staticViolations = runStaticAudit();
  if (staticViolations.length > 0) {
    console.error('[audit:laws] STATIC VIOLATIONS FOUND:');
    for (const v of staticViolations) {
      console.error(`  - ${v}`);
    }
    process.exit(1);
  }
  console.log('[audit:laws] Static law scan PASSED (0 violations).');

  console.log('[audit:laws] Running Playwright runtime audit on /, /?debug=physics, /?debug=gi, and /?specimen=1 ...');
  const runtimeViolations = await runRuntimeAudit();
  if (runtimeViolations.length > 0) {
    console.error('[audit:laws] RUNTIME VIOLATIONS FOUND:');
    for (const v of runtimeViolations) {
      console.error(`  - ${v}`);
    }
    process.exit(1);
  }
  console.log('[audit:laws] Runtime Playwright audit PASSED (0 fonts, 0 visible native text, 0 external requests, 0 console errors).');
  process.exit(0);
}

main().catch((err) => {
  console.error('[audit:laws] Fatal error:', err);
  process.exit(1);
});

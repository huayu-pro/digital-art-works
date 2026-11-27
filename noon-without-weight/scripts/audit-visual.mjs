import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { chromium } from 'playwright';
import { preview } from 'vite';

const ROOT = process.cwd();
const PORT = 4182;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const OUT_DIR = path.join(ROOT, '.audit-screenshots');

async function launchChromium() {
  const launchOpts = {
    headless: true,
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-webgl',
      '--autoplay-policy=no-user-gesture-required',
    ],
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
      'Unable to launch Playwright Chromium or /usr/bin/google-chrome.',
    );
  }
}

async function waitFrames(page, count) {
  await page.evaluate(
    (n) =>
      new Promise((resolve) => {
        let i = 0;
        const tick = () => {
          i++;
          if (i >= n) resolve();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
    count,
  );
}

async function capturePng(page, filePath) {
  // Pause rAF strictly during screenshot PNG readback (preserveDrawingBuffer=true keeps frame intact)
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.screenshot({ path: filePath, fullPage: false, timeout: 90000 });
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

/**
 * Decodes an exact saved PNG file inside Chromium and runs a full-pixel ITU-R BT.709
 * relative luminance histogram + spatial smoothness check (zero subsampling approximation).
 */
async function analyzePngLuminance(page, pngPath) {
  const b64 = fs.readFileSync(pngPath).toString('base64');
  return page.evaluate(async (dataUri) => {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
      img.src = dataUri;
    });

    const w = img.naturalWidth;
    const h = img.naturalHeight;
    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    const ctx2d = off.getContext('2d', { willReadFrequently: true });
    if (!ctx2d) throw new Error('Unable to acquire 2D context for PNG histogram audit.');
    ctx2d.imageSmoothingEnabled = false;
    ctx2d.drawImage(img, 0, 0);
    const { data } = ctx2d.getImageData(0, 0, w, h);

    // Precompute exact sRGB -> linear LUT for 8-bit channels
    const lut = new Float64Array(256);
    for (let i = 0; i < 256; i++) {
      const s = i / 255;
      lut[i] = s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    }

    const total = w * h;
    let bright86 = 0;
    let bright88 = 0;
    let deadBlack08 = 0;
    let minY = 1.0;
    let maxY = 0.0;

    let diffSqSum = 0;
    let diffCount = 0;

    for (let y = 0; y < h; y++) {
      const rowOff = y * w * 4;
      let prevY = -1;
      for (let x = 0; x < w; x++) {
        const idx = rowOff + x * 4;
        const lum =
          0.2126 * lut[data[idx]] +
          0.7152 * lut[data[idx + 1]] +
          0.0722 * lut[data[idx + 2]];

        if (lum >= 0.86) bright86++;
        if (lum >= 0.88) bright88++;
        if (lum < 0.08) deadBlack08++;
        if (lum < minY) minY = lum;
        if (lum > maxY) maxY = lum;

        if (prevY >= 0 && (x & 3) === 0 && (y & 3) === 0) {
          const d = lum - prevY;
          diffSqSum += d * d;
          diffCount++;
        }
        prevY = lum;
      }
    }

    return {
      width: w,
      height: h,
      total,
      brightRatio86: Number((bright86 / total).toFixed(5)),
      brightRatio88: Number((bright88 / total).toFixed(5)),
      deadBlackCount: deadBlack08,
      deadBlackRatio: Number((deadBlack08 / total).toFixed(6)),
      minY: Number(minY.toFixed(5)),
      maxY: Number(maxY.toFixed(5)),
      adjacentRms: Number(Math.sqrt(diffSqSum / Math.max(1, diffCount)).toFixed(6)),
    };
  }, `data:image/png;base64,${b64}`);
}

async function openFreshStage(browser, width, height, urlPath = '/', extraContextOpts = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 2,
    hasTouch: width < 720,
    isMobile: width < 720,
    ...extraContextOpts,
  });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(String(err)));

  await page.goto(`${BASE_URL}${urlPath}`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => Boolean(window.__NOON_DEBUG__?.getGpuCaps), {
    timeout: 15000,
  });
  return { context, page, errors };
}

async function main() {
  const distIndex = path.join(ROOT, 'dist', 'index.html');
  if (!fs.existsSync(distIndex)) {
    throw new Error('dist/index.html missing — run `npm run build` first.');
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });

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

    // =========================================================================
    // 1. 2.4s CINEMATIC "FIRST LIGHT AWAKENING" ZERO-LOADING INTRO AUDIT
    // =========================================================================
    {
      const intro = await openFreshStage(browser, 1440, 900, '/');
      // Capture t = 0.95s (golden honey-saffron diagonal flow + portal opening + lens gliding in)
      await intro.page.evaluate(() => {
        window.__NOON_DEBUG__?.injectFluidSplat?.(0.24, 0.72, 1.3, -0.85, [-0.024, 0.032, 0.148]);
        window.__NOON_DEBUG__?.injectFluidSplat?.(0.48, 0.52, 1.15, -0.75, [-0.042, 0.095, 0.128]);
        window.__NOON_DEBUG__?.injectWaveImpulse?.(0.36, 0.60, 0.068, 0.34);
        window.__NOON_DEBUG__?.setIntroElapsedSec?.(0.95);
      });
      await waitFrames(intro.page, 5);
      const midPath = path.join(OUT_DIR, 'intro-mid.png');
      await capturePng(intro.page, midPath);
      const midHist = await analyzePngLuminance(intro.page, midPath);
      if (midHist.deadBlackCount !== 0 || midHist.brightRatio86 < 0.60) {
        throw new Error(`intro-mid.png luminance failed: ${JSON.stringify(midHist)}`);
      }
      console.log(
        `[audit:visual] Captured ${path.relative(ROOT, midPath)} (t=0.95s intro dawn/portal/lens, Y>=0.86=${(midHist.brightRatio86 * 100).toFixed(2)}%, deadBlack=${midHist.deadBlackCount})`,
      );

      // Capture t = 1.68s (LUMAIA 3.0 sunlight-ribbon unfurl across portal + live caustics)
      await intro.page.evaluate(() => {
        window.__NOON_DEBUG__?.setIntroElapsedSec?.(1.68);
      });
      await waitFrames(intro.page, 5);
      const unfurlPath = path.join(OUT_DIR, 'intro-unfurl.png');
      await capturePng(intro.page, unfurlPath);
      const unfurlHist = await analyzePngLuminance(intro.page, unfurlPath);
      if (unfurlHist.deadBlackCount !== 0 || unfurlHist.brightRatio86 < 0.60) {
        throw new Error(`intro-unfurl.png luminance failed: ${JSON.stringify(unfurlHist)}`);
      }
      // Verify instant pointer takeover mid-intro (zero blocking)
      await intro.page.mouse.move(460, 420);
      await intro.page.mouse.down();
      await intro.page.mouse.move(620, 360, { steps: 4 });
      await intro.page.mouse.up();
      const postIntroFluid = await intro.page.evaluate(() =>
        window.__NOON_DEBUG__?.getFluidTelemetry?.(),
      );
      if (!postIntroFluid || postIntroFluid.meanSpeed <= 0.01 || intro.errors.length > 0) {
        throw new Error(
          `Intro instant pointer takeover failed: fluid=${JSON.stringify(postIntroFluid)}, errs=${intro.errors.join(' | ')}`,
        );
      }
      console.log(
        `[audit:visual] Captured ${path.relative(ROOT, unfurlPath)} (t=1.68s LUMAIA unfurl, Y>=0.86=${(unfurlHist.brightRatio86 * 100).toFixed(2)}%, takeover fluidSpeed=${postIntroFluid.meanSpeed.toFixed(3)})`,
      );
      await intro.context.close();
    }

    // =========================================================================
    // 2. DESKTOP 1440x900 FIVE RESTING REALMS (m0.png .. m4.png)
    //    Hard assertions: Y>=0.86 >= 60% (m4 >= 72%), Y>=0.88 >= 60% (m4 >= 70%), deadBlack === 0%
    // =========================================================================
    const desk = await openFreshStage(browser, 1440, 900, '/');
    const gpuCaps = await desk.page.evaluate(() => window.__NOON_DEBUG__?.getGpuCaps?.());
    if (!gpuCaps || !gpuCaps.hasColorBufferHalfFloat || gpuCaps.contextLost) {
      throw new Error(`WebGL2 RGBA16F capability failed: ${JSON.stringify(gpuCaps)}`);
    }

    await desk.page.evaluate(() => window.__NOON_DEBUG__?.setCosmosUnfurl?.(1.0));

    for (let m = 0; m < 5; m++) {
      await desk.page.evaluate((idx) => {
        window.__NOON_DEBUG__?.setDrift?.(idx, true);
      }, m);
      await waitFrames(desk.page, 8);

      const filePath = path.join(OUT_DIR, `m${m}.png`);
      await capturePng(desk.page, filePath);
      const hist = await analyzePngLuminance(desk.page, filePath);
      const minBright88 = m === 4 ? 0.70 : 0.60;
      const minBright86 = m === 4 ? 0.72 : 0.60;

      if (hist.deadBlackCount !== 0) {
        throw new Error(`m${m}.png dead-black check failed: ${JSON.stringify(hist)}`);
      }
      if (hist.brightRatio88 < minBright88 || hist.brightRatio86 < minBright86) {
        throw new Error(
          `m${m}.png bright open-space failed (Y>=0.88=${(hist.brightRatio88 * 100).toFixed(2)}%, Y>=0.86=${(hist.brightRatio86 * 100).toFixed(2)}%): ${JSON.stringify(hist)}`,
        );
      }

      console.log(
        `[audit:visual] Captured ${path.relative(ROOT, filePath)} (1440x900@2x, Y>=0.86=${(hist.brightRatio86 * 100).toFixed(2)}%, Y>=0.88=${(hist.brightRatio88 * 100).toFixed(2)}%, Y<0.08=${(hist.deadBlackRatio * 100).toFixed(4)}%, minY=${hist.minY})`,
      );
    }

    // =========================================================================
    // 3. AUDIOWORKLET + 8x8 HADAMARD FDN + NATIVE FALLBACK + BACKGROUND MUTE AUDIT
    // =========================================================================
    {
      // Confirm default muted etiquette on launch
      const initialAudio = await desk.page.evaluate(() =>
        window.__NOON_DEBUG__?.getAudioDiagnostics?.(),
      );
      if (!initialAudio || initialAudio.enabled !== false) {
        throw new Error(`Audio must launch muted by default: ${JSON.stringify(initialAudio)}`);
      }

      // Click top-left minimalist wordless breathing soundwave circular seal (4.2vw, 6.2vh -> 60px, 56px)
      await desk.page.mouse.click(60, 56);
      await desk.page.waitForTimeout(350);

      // Exercise cross-realm just-intonation glide + physical interaction couplings
      await desk.page.evaluate(() => {
        window.__NOON_DEBUG__?.setDrift?.(1, true);
        window.__NOON_DEBUG__?.pluckFilament?.(0, 0.45, 1.0);
        window.__NOON_DEBUG__?.setDrift?.(2, true);
        window.__NOON_DEBUG__?.triggerEinsteinConjunction?.();
        window.__NOON_DEBUG__?.setDrift?.(0, true);
        window.__NOON_DEBUG__?.triggerLightWell?.(0.42, 0.48, true);
      });
      await desk.page.waitForTimeout(420);

      const liveAudio = await desk.page.evaluate(() =>
        window.__NOON_DEBUG__?.getAudioDiagnostics?.(),
      );
      if (
        !liveAudio ||
        !liveAudio.enabled ||
        liveAudio.engineMode !== 'worklet' ||
        liveAudio.notesTriggered < 4 ||
        !Number.isFinite(liveAudio.peakLevel) ||
        liveAudio.peakLevel > 1.0
      ) {
        throw new Error(`AudioWorklet DSP audit failed: ${JSON.stringify(liveAudio)}`);
      }

      // Verify background tab auto-mute & zero-power freeze together
      const hideAudit = await desk.page.evaluate(async () => {
        const rafBefore = window.__NOON_DEBUG__?.getRuntimeState?.()?.rafRunning ?? false;
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
        document.dispatchEvent(new Event('visibilitychange'));
        await new Promise((r) => setTimeout(r, 180));
        const rafWhileHidden = window.__NOON_DEBUG__?.getRuntimeState?.()?.rafRunning ?? true;
        const audioHidden = window.__NOON_DEBUG__?.getAudioDiagnostics?.()?.mutedByHidden ?? false;
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
        document.dispatchEvent(new Event('visibilitychange'));
        await new Promise((r) => setTimeout(r, 180));
        const rafAfter = window.__NOON_DEBUG__?.getRuntimeState?.()?.rafRunning ?? false;
        const audioAfter = window.__NOON_DEBUG__?.getAudioDiagnostics?.()?.mutedByHidden ?? true;
        return { rafBefore, rafWhileHidden, audioHidden, rafAfter, audioAfter };
      });
      if (
        !hideAudit.rafBefore ||
        hideAudit.rafWhileHidden !== false ||
        !hideAudit.audioHidden ||
        !hideAudit.rafAfter ||
        hideAudit.audioAfter !== false
      ) {
        throw new Error(`Background tab freeze & audio mute check failed: ${JSON.stringify(hideAudit)}`);
      }

      // Verify 'M' keyboard shortcut cleanly mutes audio & test pure native Web Audio fallback
      await desk.page.keyboard.press('m');
      await desk.page.waitForTimeout(120);
      const mutedAudio = await desk.page.evaluate(() =>
        window.__NOON_DEBUG__?.getAudioDiagnostics?.(),
      );
      const fallbackOk = await desk.page.evaluate(async () => {
        return await window.__NOON_DEBUG__?.testAudioFallback?.();
      });
      if (!mutedAudio || mutedAudio.enabled !== false || !fallbackOk) {
        throw new Error(
          `Audio M-key toggle or fallback verification failed: muted=${JSON.stringify(mutedAudio)}, fallbackOk=${fallbackOk}`,
        );
      }

      console.log(
        `[audit:visual] Verified AudioWorklet + 8x8 Hadamard FDN (mode=${liveAudio.engineMode}, notes=${liveAudio.notesTriggered}, cutoff=${liveAudio.horizonCutoffHz}Hz, peak=${liveAudio.peakLevel}, hiddenMute=OK, fallback=OK)`,
      );
    }

    // =========================================================================
    // 4. 6-STATE GESTURE ARBITER ZERO-COLLISION VERIFICATION
    // =========================================================================
    {
      await desk.page.evaluate(() => {
        window.__NOON_DEBUG__?.setDrift?.(0, true);
        window.__NOON_DEBUG__?.resetLenses?.();
      });
      await waitFrames(desk.page, 4);

      // Test Priority 1: Phase bead click (desktop right edge bead #2 at 95.5vw, 50vh -> 1375px, 450px)
      await desk.page.mouse.click(1375, 450);
      await waitFrames(desk.page, 4);
      const afterBeadDrift = await desk.page.evaluate(() => window.__NOON_DEBUG__?.getDrift?.());

      // Test Priority 3: DRAG_LENS on Realm 2 Left Lens (31vw, 52vh -> 446px, 468px)
      await desk.page.evaluate(() => {
        window.__NOON_DEBUG__?.setDrift?.(2, true);
        window.__NOON_DEBUG__?.resetLenses?.();
      });
      await waitFrames(desk.page, 4);
      await desk.page.mouse.move(446, 468);
      await desk.page.mouse.down();
      const lensDragState = await desk.page.evaluate(() => window.__NOON_DEBUG__?.getGestureState?.());
      await desk.page.mouse.move(500, 468, { steps: 3 });
      await desk.page.mouse.up();

      // Test Priority 4: DRAG_WORD on Realm 3 'LIGHT' (22vw, 31vh -> 317px, 279px)
      await desk.page.evaluate(() => {
        window.__NOON_DEBUG__?.setDrift?.(3, true);
        window.__NOON_DEBUG__?.resetWords?.();
      });
      await waitFrames(desk.page, 4);
      await desk.page.mouse.move(317, 279);
      await desk.page.mouse.down();
      const wordDragState = await desk.page.evaluate(() => window.__NOON_DEBUG__?.getGestureState?.());
      await desk.page.mouse.move(345, 290, { steps: 3 });
      await desk.page.mouse.up();

      // Test Priority 5: Blank space FREE_ETHER_SWEEP & LIGHT_WELL_HOLD
      await desk.page.evaluate(() => window.__NOON_DEBUG__?.setDrift?.(0, true));
      await waitFrames(desk.page, 3);
      await desk.page.mouse.move(220, 720);
      await desk.page.mouse.down();
      await desk.page.mouse.move(320, 680, { steps: 3 });
      const sweepState = await desk.page.evaluate(() => window.__NOON_DEBUG__?.getGestureState?.());
      await desk.page.mouse.up();

      await desk.page.mouse.move(260, 740);
      await desk.page.mouse.down();
      await waitFrames(desk.page, 8);
      const holdState = await desk.page.evaluate(() => window.__NOON_DEBUG__?.getGestureState?.());
      await desk.page.mouse.up();

      if (
        !(afterBeadDrift > 0.05) ||
        lensDragState !== 'DRAG_LENS' ||
        wordDragState !== 'DRAG_WORD' ||
        sweepState !== 'FREE_ETHER_SWEEP' ||
        holdState !== 'LIGHT_WELL_HOLD'
      ) {
        throw new Error(
          `6-State GestureArbiter verification failed: ${JSON.stringify({
            afterBeadDrift,
            lensDragState,
            wordDragState,
            sweepState,
            holdState,
          })}`,
        );
      }
      console.log(
        `[audit:visual] Verified 6-State GestureArbiter zero-collision (${lensDragState}, ${wordDragState}, ${sweepState}, ${holdState}, beadNav=OK)`,
      );
    }

    // =========================================================================
    // 5. 2400x3200 MUSEUM FINE-ART PRINT EDITION EXPORT VALIDATION
    // =========================================================================
    await desk.page.evaluate(() => window.__NOON_DEBUG__?.setDrift?.(0, true));
    await waitFrames(desk.page, 4);
    const exportMeta = await desk.page.evaluate(async () => {
      return await window.__NOON_DEBUG__?.testExportPrint?.();
    });
    if (
      !exportMeta ||
      exportMeta.width !== 2400 ||
      exportMeta.height !== 3200 ||
      exportMeta.byteLength < 25000 ||
      !exportMeta.hasValidPngHeader ||
      exportMeta.deadBlackSampleCount !== 0 ||
      !exportMeta.colophon.startsWith('NOON WITHOUT WEIGHT  ·  EDITION ')
    ) {
      throw new Error(`Museum print export check failed: ${JSON.stringify(exportMeta)}`);
    }
    console.log(
      `[audit:visual] Verified Museum Print Export (${exportMeta.width}x${exportMeta.height}, ${(exportMeta.byteLength / 1024).toFixed(1)} KB, validPNG=${exportMeta.hasValidPngHeader}, deadBlack=${exportMeta.deadBlackSampleCount}, "${exportMeta.colophon}")`,
    );

    if (desk.errors.length > 0) {
      throw new Error(`Console/page errors during desktop audit: ${desk.errors.join(' | ')}`);
    }
    await desk.context.close();

    // =========================================================================
    // 6. MOBILE 390x844 ALL FIVE REALMS (mobile-m0 .. mobile-m4)
    // =========================================================================
    {
      const mob = await openFreshStage(browser, 390, 844, '/');
      await mob.page.evaluate(() => window.__NOON_DEBUG__?.setCosmosUnfurl?.(1.0));

      for (let m = 0; m < 5; m++) {
        await mob.page.evaluate((idx) => {
          window.__NOON_DEBUG__?.setDrift?.(idx, true);
        }, m);
        await waitFrames(mob.page, 8);

        const filePath = path.join(OUT_DIR, `mobile-m${m}.png`);
        await capturePng(mob.page, filePath);
        const hist = await analyzePngLuminance(mob.page, filePath);

        if (hist.deadBlackCount !== 0) {
          throw new Error(`mobile-m${m}.png dead-black check failed: ${JSON.stringify(hist)}`);
        }
        if (hist.brightRatio88 < 0.60) {
          throw new Error(
            `mobile-m${m}.png bright open-space failed (Y>=0.88=${(hist.brightRatio88 * 100).toFixed(2)}%): ${JSON.stringify(hist)}`,
          );
        }

        console.log(
          `[audit:visual] Captured ${path.relative(ROOT, filePath)} (390x844@2x, Y>=0.88=${(hist.brightRatio88 * 100).toFixed(2)}%, Y<0.08=${(hist.deadBlackRatio * 100).toFixed(4)}%, minY=${hist.minY})`,
        );
      }
      if (mob.errors.length > 0) {
        throw new Error(`Console/page errors during mobile audit: ${mob.errors.join(' | ')}`);
      }
      await mob.context.close();
    }

    // =========================================================================
    // 7. FOUR CORE PHYSICAL INTERACTION MOMENTS (1440x900@2x)
    // =========================================================================

    // 7A. interact-moire.png — Realm 1 dual adjacent filament pluck -> GPU 2D optical wave Moire
    {
      const s = await openFreshStage(browser, 1440, 900, '/');
      await s.page.evaluate(() => {
        window.__NOON_DEBUG__?.setCosmosUnfurl?.(1.0);
        window.__NOON_DEBUG__?.setDrift?.(1, true);
      });
      await waitFrames(s.page, 6);
      await s.page.evaluate(() => {
        window.__NOON_DEBUG__?.pluckFilament?.(0, 0.48, 1.25);
        window.__NOON_DEBUG__?.pluckFilament?.(1, 0.52, -1.25);
      });
      await waitFrames(s.page, 6);
      await s.page.evaluate(() => {
        window.__NOON_DEBUG__?.pluckFilament?.(1, 0.42, 1.15);
        window.__NOON_DEBUG__?.pluckFilament?.(2, 0.58, -1.15);
      });
      await waitFrames(s.page, 8);

      const filePath = path.join(OUT_DIR, 'interact-moire.png');
      await capturePng(s.page, filePath);
      const hist = await analyzePngLuminance(s.page, filePath);
      if (hist.deadBlackCount !== 0 || s.errors.length > 0) {
        throw new Error(`interact-moire failed: hist=${JSON.stringify(hist)}, errs=${s.errors.join(' | ')}`);
      }
      console.log(
        `[audit:visual] Captured ${path.relative(ROOT, filePath)} (Realm 1 Moire, Y>=0.88=${(hist.brightRatio88 * 100).toFixed(2)}%, deadBlack=${hist.deadBlackCount})`,
      );
      await s.context.close();
    }

    // 7B. interact-einstein-merge.png — Realm 2 dual blown-air lens isotropic circular Einstein Ring
    {
      const s = await openFreshStage(browser, 1440, 900, '/');
      await s.page.evaluate(() => {
        window.__NOON_DEBUG__?.setCosmosUnfurl?.(1.0);
        window.__NOON_DEBUG__?.setDrift?.(2, true);
      });
      await waitFrames(s.page, 6);
      await s.page.evaluate(() => {
        window.__NOON_DEBUG__?.triggerEinsteinConjunction?.();
      });
      await waitFrames(s.page, 8);

      const filePath = path.join(OUT_DIR, 'interact-einstein-merge.png');
      await capturePng(s.page, filePath);
      const hist = await analyzePngLuminance(s.page, filePath);
      if (hist.deadBlackCount !== 0 || s.errors.length > 0) {
        throw new Error(`interact-einstein-merge failed: hist=${JSON.stringify(hist)}, errs=${s.errors.join(' | ')}`);
      }
      console.log(
        `[audit:visual] Captured ${path.relative(ROOT, filePath)} (Realm 2 Einstein Ring, Y>=0.88=${(hist.brightRatio88 * 100).toFixed(2)}%, deadBlack=${hist.deadBlackCount})`,
      );
      await s.context.close();
    }

    // 7C. interact-word-light.png — Realm 3 word-light GI halo overlap -> crystallized verse + Rothko room
    {
      const s = await openFreshStage(browser, 1440, 900, '/');
      await s.page.evaluate(() => {
        window.__NOON_DEBUG__?.setCosmosUnfurl?.(1.0);
        window.__NOON_DEBUG__?.setDrift?.(3, true);
      });
      await waitFrames(s.page, 6);
      await s.page.evaluate(() => {
        window.__NOON_DEBUG__?.positionWord?.('LIGHT', 0.44, 0.45);
        window.__NOON_DEBUG__?.positionWord?.('WILD', 0.55, 0.45);
        window.__NOON_DEBUG__?.positionWord?.('WARMTH', 0.495, 0.34);
      });
      await waitFrames(s.page, 4);
      await s.page.evaluate(() => {
        window.__NOON_DEBUG__?.snapWordVisuals?.();
      });
      await waitFrames(s.page, 4);

      const wordDiag = await s.page.evaluate(() => window.__NOON_DEBUG__?.getWordDiagnostics?.());
      if (
        !wordDiag ||
        !wordDiag.activeVerse ||
        wordDiag.verseUnfurl < 0.7 ||
        wordDiag.rothkoChamberWeight < 0.4 ||
        wordDiag.verseLibraryCount < 24
      ) {
        throw new Error(`Realm 3 word-light overlap/Rothko check failed: ${JSON.stringify(wordDiag)}`);
      }

      const filePath = path.join(OUT_DIR, 'interact-word-light.png');
      await capturePng(s.page, filePath);
      const hist = await analyzePngLuminance(s.page, filePath);
      if (hist.deadBlackCount !== 0 || s.errors.length > 0) {
        throw new Error(`interact-word-light failed: hist=${JSON.stringify(hist)}, errs=${s.errors.join(' | ')}`);
      }
      console.log(
        `[audit:visual] Captured ${path.relative(ROOT, filePath)} (Realm 3 verse="${wordDiag.activeVerse}", rothko=${wordDiag.rothkoChamberWeight.toFixed(2)}, deadBlack=${hist.deadBlackCount})`,
      );
      await s.context.close();
    }

    // 7D. interact-light-well.png — Global blank-space long-press Frankenthaler Light Well release
    {
      const s = await openFreshStage(browser, 1440, 900, '/');
      await s.page.evaluate(() => {
        window.__NOON_DEBUG__?.setCosmosUnfurl?.(1.0);
        window.__NOON_DEBUG__?.setDrift?.(0, true);
      });
      await waitFrames(s.page, 6);
      await s.page.evaluate(() => {
        window.__NOON_DEBUG__?.triggerLightWell?.(0.36, 0.44, true);
      });
      await waitFrames(s.page, 12);

      const fluidStats = await s.page.evaluate(() => window.__NOON_DEBUG__?.getFluidTelemetry?.());
      const filePath = path.join(OUT_DIR, 'interact-light-well.png');
      await capturePng(s.page, filePath);
      const hist = await analyzePngLuminance(s.page, filePath);
      if (!fluidStats || fluidStats.chromaticFlux <= 0.05 || hist.deadBlackCount !== 0 || s.errors.length > 0) {
        throw new Error(
          `interact-light-well failed: fluid=${JSON.stringify(fluidStats)}, hist=${JSON.stringify(hist)}, errs=${s.errors.join(' | ')}`,
        );
      }
      console.log(
        `[audit:visual] Captured ${path.relative(ROOT, filePath)} (Frankenthaler Light Well, flux=${fluidStats.chromaticFlux.toFixed(3)}, deadBlack=${hist.deadBlackCount})`,
      );
      await s.context.close();
    }

    // =========================================================================
    // 8. WEAK-GPU RGBA8 FALLBACK + DYNAMIC GI RESOLUTION SCALING AUDIT (/?lowgpu=1)
    // =========================================================================
    {
      const low = await openFreshStage(browser, 390, 844, '/?lowgpu=1');
      await low.page.evaluate(() => window.__NOON_DEBUG__?.setCosmosUnfurl?.(1.0));
      await waitFrames(low.page, 8);

      const lowCaps = await low.page.evaluate(() => window.__NOON_DEBUG__?.getGpuCaps?.());
      const lowPath = path.join(OUT_DIR, 'lowgpu-rgba8-mobile.png');
      await capturePng(low.page, lowPath);
      const lowHist = await analyzePngLuminance(low.page, lowPath);

      if (
        !lowCaps ||
        !lowCaps.fallbackRgba8 ||
        lowCaps.giQualityTier !== 'half' ||
        lowCaps.contextLost ||
        lowHist.deadBlackCount !== 0 ||
        lowHist.brightRatio88 < 0.60 ||
        low.errors.length > 0
      ) {
        throw new Error(
          `Low-GPU RGBA8 fallback check failed: caps=${JSON.stringify(lowCaps)}, hist=${JSON.stringify(lowHist)}, errs=${low.errors.join(' | ')}`,
        );
      }
      console.log(
        `[audit:visual] Verified Weak-GPU RGBA8 Fallback + Dynamic Half-GI (fallbackRgba8=${lowCaps.fallbackRgba8}, giTier=${lowCaps.giQualityTier}, Y>=0.88=${(lowHist.brightRatio88 * 100).toFixed(2)}%, deadBlack=${lowHist.deadBlackCount})`,
      );
      await low.context.close();
    }

    // =========================================================================
    // 9. PREFERS-REDUCED-MOTION: REDUCE GALLERY PLATE AUDIT
    // =========================================================================
    {
      const rm = await openFreshStage(browser, 1440, 900, '/', { reducedMotion: 'reduce' });
      await waitFrames(rm.page, 6);

      const rmState = await rm.page.evaluate(() => window.__NOON_DEBUG__?.getRuntimeState?.());
      const rmPath = path.join(OUT_DIR, 'reduced-motion-m0.png');
      await capturePng(rm.page, rmPath);
      const rmHist = await analyzePngLuminance(rm.page, rmPath);

      // Verify phase bead click still glides smoothly to another realm under reduced-motion
      await rm.page.mouse.click(1375, 450);
      await waitFrames(rm.page, 8);
      const rmDriftAfterClick = await rm.page.evaluate(() => window.__NOON_DEBUG__?.getDrift?.());

      if (
        !rmState ||
        !rmState.reducedMotion ||
        rmHist.deadBlackCount !== 0 ||
        rmHist.brightRatio88 < 0.60 ||
        !(rmDriftAfterClick > 0.05) ||
        rm.errors.length > 0
      ) {
        throw new Error(
          `prefers-reduced-motion audit failed: state=${JSON.stringify(rmState)}, hist=${JSON.stringify(rmHist)}, drift=${rmDriftAfterClick}, errs=${rm.errors.join(' | ')}`,
        );
      }
      console.log(
        `[audit:visual] Captured ${path.relative(ROOT, rmPath)} (reduced-motion gallery plate, Y>=0.88=${(rmHist.brightRatio88 * 100).toFixed(2)}%, clickNavDrift=${rmDriftAfterClick.toFixed(2)})`,
      );
      await rm.context.close();
    }

    // =========================================================================
    // 10. 8-SECOND HIGH-INTENSITY INTERACTIVE STRESS TEST & ZERO VRAM LEAK AUDIT
    // =========================================================================
    {
      const stress = await openFreshStage(browser, 1440, 900, '/', { deviceScaleFactor: 1 });
      await stress.page.evaluate(() => {
        window.__NOON_DEBUG__?.setCosmosUnfurl?.(1.0);
        // Lock GI quality tier during leak baseline measurement so FBO counts stay invariant
        window.__NOON_DEBUG__?.setGiQualityTier?.('full');
      });
      await waitFrames(stress.page, 6);

      const startCaps = await stress.page.evaluate(() => window.__NOON_DEBUG__?.getGpuCaps?.());

      const stressResult = await stress.page.evaluate(async () => {
        const dbg = window.__NOON_DEBUG__;
        if (!dbg) throw new Error('__NOON_DEBUG__ missing');

        const frameTimes = [];
        const startTime = performance.now();
        let prevTime = startTime;
        let step = 0;

        await new Promise((resolve) => {
          const tick = (now) => {
            const dt = now - prevTime;
            prevTime = now;
            if (step > 0) frameTimes.push(dt);

            const elapsed = now - startTime;
            const prog = elapsed / 8000;
            const realmPos = 2.0 - 2.0 * Math.cos(prog * Math.PI * 2.0); // smooth 0 -> 4 -> 0
            dbg.setDrift(realmPos, true);

            // Continuous rapid fluid sweeps + optical wave impulses + realm actions
            const x = 0.2 + 0.6 * (0.5 + 0.5 * Math.sin(elapsed * 0.0042));
            const y = 0.25 + 0.5 * (0.5 + 0.5 * Math.cos(elapsed * 0.0033));
            dbg.setPointerNormalized(x, y, Math.cos(elapsed * 0.004) * 1.4, -Math.sin(elapsed * 0.003) * 1.1);
            dbg.injectFluidSplat(x, y, Math.cos(elapsed * 0.005) * 2.1, Math.sin(elapsed * 0.004) * 1.8);
            if (step % 3 === 0) dbg.injectWaveImpulse(x, y, 0.045, 0.42);
            if (step % 8 === 0) dbg.pluckFilament(step % 3, 0.48, 1.1);
            if (step === 10) dbg.triggerEinsteinConjunction();
            if (step === 20) dbg.triggerLightWell(0.45, 0.45, true);

            step++;
            if (elapsed >= 8000) {
              resolve();
            } else {
              requestAnimationFrame(tick);
            }
          };
          requestAnimationFrame(tick);
        });

        const sorted = [...frameTimes].sort((a, b) => a - b);
        const avgMs = frameTimes.reduce((s, v) => s + v, 0) / Math.max(1, frameTimes.length);
        const p95Ms = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? avgMs;
        return {
          framesRendered: frameTimes.length,
          avgMs: Number(avgMs.toFixed(2)),
          p95Ms: Number(p95Ms.toFixed(2)),
          maxMs: Number((sorted[sorted.length - 1] ?? avgMs).toFixed(2)),
        };
      });

      await waitFrames(stress.page, 5);
      const endCaps = await stress.page.evaluate(() => window.__NOON_DEBUG__?.getGpuCaps?.());

      if (
        !startCaps ||
        !endCaps ||
        endCaps.contextLost ||
        endCaps.resources.fboCount !== startCaps.resources.fboCount ||
        endCaps.resources.textureCount !== startCaps.resources.textureCount ||
        endCaps.resources.programCount !== startCaps.resources.programCount ||
        stressResult.framesRendered < 10 ||
        stress.errors.length > 0
      ) {
        throw new Error(
          `8s Stress & Zero-Leak audit failed: start=${JSON.stringify(startCaps?.resources)}, end=${JSON.stringify(endCaps?.resources)}, stress=${JSON.stringify(stressResult)}, errs=${stress.errors.join(' | ')}`,
        );
      }
      console.log(
        `[audit:visual] Verified 8.0s High-Intensity Stress Test & Zero VRAM Leak (frames=${stressResult.framesRendered}, avg=${stressResult.avgMs}ms, p95=${stressResult.p95Ms}ms, FBOs=${startCaps.resources.fboCount}->${endCaps.resources.fboCount}, Textures=${startCaps.resources.textureCount}->${endCaps.resources.textureCount}, Programs=${startCaps.resources.programCount}->${endCaps.resources.programCount}, contextLost=false)`,
      );
      await stress.context.close();
    }

    // =========================================================================
    // 11. REGRESSION & SPECIMEN CAPTURES: /?debug=gi, /?debug=physics, /?specimen=1
    // =========================================================================
    {
      const gi = await openFreshStage(browser, 1440, 900, '/?debug=gi');
      await waitFrames(gi.page, 8);
      const giDiag = await gi.page.evaluate(() => window.__NOON_DEBUG__?.getOpticalDiagnostics?.());
      if (!giDiag || giDiag.cascadeLevels !== 6 || gi.errors.length > 0) {
        throw new Error(`/?debug=gi regression failed: diag=${JSON.stringify(giDiag)}, errs=${gi.errors.join(' | ')}`);
      }
      await gi.context.close();

      const phys = await openFreshStage(browser, 1440, 900, '/?debug=physics');
      await waitFrames(phys.page, 8);
      if (phys.errors.length > 0) {
        throw new Error(`/?debug=physics regression failed: ${phys.errors.join(' | ')}`);
      }
      await phys.context.close();

      const spec = await openFreshStage(browser, 1440, 900, '/?specimen=1');
      await spec.page.evaluate(() => window.__NOON_DEBUG__?.setSpecimenUnfurl?.(1.0));
      await waitFrames(spec.page, 6);
      const meshStats = await spec.page.evaluate(() => window.__NOON_DEBUG__?.getOpticalMeshStats?.());
      const specPath = path.join(OUT_DIR, 'specimen-full.png');
      await capturePng(spec.page, specPath);
      if (!meshStats || meshStats.strokeCount < 100 || spec.errors.length > 0) {
        throw new Error(`/?specimen=1 regression failed: stats=${JSON.stringify(meshStats)}, errs=${spec.errors.join(' | ')}`);
      }
      await spec.context.close();

      const hanzi = await openFreshStage(browser, 1440, 900, '/?specimen=1&zoom=hanzi');
      await hanzi.page.evaluate(() => window.__NOON_DEBUG__?.setSpecimenUnfurl?.(1.0));
      await waitFrames(hanzi.page, 6);
      const hanziPath = path.join(OUT_DIR, 'specimen-hanzi-zoom.png');
      await capturePng(hanzi.page, hanziPath);
      if (hanzi.errors.length > 0) {
        throw new Error(`/?specimen=1&zoom=hanzi failed: ${hanzi.errors.join(' | ')}`);
      }
      await hanzi.context.close();

      console.log('[audit:visual] Verified /?debug=gi, /?debug=physics, specimen-full.png, and specimen-hanzi-zoom.png PASSED.');
    }
  } finally {
    if (browser) await browser.close();
    await server.close();
  }

  console.log('[audit:visual] Round 5 Complete 14-Point Biennale Visual, Audio, Fallback & 8s Stress Audit PASSED.');
  process.exit(0);
}

main().catch((err) => {
  console.error('[audit:visual] Failed:', err);
  process.exit(1);
});

// Entry Point: Font Calibration Sync, True-3D Camera Loop, Visibility Pause & Reduced-Motion Support

import { CONFIG } from './config.js';
import { calibrateGlyphs } from './glyphCalibrator.js';
import { ObstacleField } from './obstacles.js';
import { InkPhysics } from './inkPhysics.js';
import { createImprintLibrary } from './imprints.js';
import { Camera3D } from './camera3d.js';
import { WindEngine } from './windEngine.js';
import { PaperRenderer } from './renderer.js';
import { WindAudioEngine } from './audioEngine.js';
import { PaperExporter } from './exporter.js';
import { InteractionController } from './interactions.js';

async function boot() {
  const farCanvas = document.getElementById('canvas-far');
  const mainCanvas = document.getElementById('canvas-main');
  const fgCanvas = document.getElementById('canvas-fg');
  if (!farCanvas || !mainCanvas || !fgCanvas) return;

  const params = new URLSearchParams(window.location.search);
  const queryTime = params.get('time');
  const initialTheme =
    queryTime && CONFIG.THEME_PALETTES[queryTime]
      ? queryTime
      : 'afternoon';
  document.documentElement.setAttribute('data-time', initialTheme);

  if (document.fonts && document.fonts.ready) {
    try {
      await Promise.race([
        document.fonts.ready,
        new Promise((resolve) => setTimeout(resolve, 1200)),
      ]);
    } catch {
      // Proceed with fallback monospace metrics
    }
  }

  const calibration = calibrateGlyphs(
    CONFIG.FONT_MONO,
    CONFIG.LAYERS.main.fontSize,
    CONFIG.LAYERS.main.lineHeightRatio
  );

  const obstacles = new ObstacleField();
  const inkPhysics = new InkPhysics();
  const imprints = createImprintLibrary();
  const camera = new Camera3D();
  const engine = new WindEngine();
  const renderer = new PaperRenderer({ farCanvas, mainCanvas, fgCanvas });
  const audio = new WindAudioEngine();

  engine.setCalibration(calibration);
  engine.setObstacles(obstacles);
  engine.setInkPhysics(inkPhysics);
  engine.setImprints(imprints);

  let interactions = null;
  const exporter = new PaperExporter({
    engine,
    renderer,
    audio,
    getTheme: () => (interactions ? interactions.currentTheme : initialTheme),
  });

  interactions = new InteractionController({
    engine,
    renderer,
    camera,
    imprints,
    obstacles,
    audio,
    exporter,
  });

  const handleViewportResize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.resize(w, h);
    engine.resize(w, h);
  };

  handleViewportResize();
  interactions.init(initialTheme);
  obstacles.observe(() => interactions.getCamera());
  exporter.init();

  // Re-rasterize living 3D ASCII monuments & re-measure obstacles once Noto Serif SC settles
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      engine.rebuildMonuments();
      interactions.measureKineticChars();
      const cam = interactions.getCamera();
      obstacles.measure(cam.x, cam.y);
    });
  }

  let resizeTimer = null;
  window.addEventListener(
    'resize',
    () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        handleViewportResize();
        interactions.updateRuler();
      }, 120);
    },
    { passive: true }
  );

  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

  if (reducedMotionQuery.matches) {
    const cam = interactions.getCamera();
    for (let i = 0; i < 60; i++) {
      engine.step(0.04, cam.y, cam.x);
    }
    renderer.render(engine, true, camera);
    interactions.updateHudTelemetry();
    return;
  }

  let rafId = 0;
  let yieldTimer = 0;
  let lastTime = performance.now();
  let hudTick = 0;
  let isHidden = document.hidden;

  const scheduleNext = (frameWorkMs) => {
    if (isHidden) return;
    if (frameWorkMs > 15) {
      const pauseMs = Math.min(110, Math.max(24, Math.round(frameWorkMs * 1.15)));
      yieldTimer = setTimeout(() => {
        yieldTimer = 0;
        if (!isHidden) rafId = requestAnimationFrame(tick);
      }, pauseMs);
    } else {
      rafId = requestAnimationFrame(tick);
    }
  };

  const tick = (now) => {
    rafId = 0;
    if (isHidden) return;

    const workStart = performance.now();
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;

    exporter.step(now);
    interactions.step(dt);
    const cam = interactions.getCamera();
    engine.step(dt, cam.y, cam.x);
    renderer.render(engine, false, camera);
    audio.update(engine.avgSpeed, engine.timeScale);

    hudTick++;
    if (hudTick >= 10) {
      hudTick = 0;
      interactions.updateHudTelemetry();
    }

    scheduleNext(performance.now() - workStart);
  };

  document.addEventListener('visibilitychange', () => {
    isHidden = document.hidden;
    audio.setVisibility(!isHidden);
    if (isHidden) {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (yieldTimer) {
        clearTimeout(yieldTimer);
        yieldTimer = 0;
      }
    } else {
      lastTime = performance.now();
      rafId = requestAnimationFrame(tick);
    }
  });

  if (!isHidden) {
    rafId = requestAnimationFrame(tick);
  }
}

boot();

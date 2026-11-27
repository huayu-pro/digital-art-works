import * as THREE from 'three';
import type { EraId } from './config/eras';
import { CAMERA_PRESETS, type CameraId } from './config/worldLayout';
import { PainterlyPipeline } from './post/PainterlyPipeline';
import { CameraRig } from './systems/cameraRig';
import {
  UIOverlay,
  channelToPostViewMode,
  type DebugChannel,
} from './systems/uiOverlay';
import { loadMonetExtractedAssets } from './textures/extractedAssets';
import { MonetWorld, type QualityTier } from './world/MonetWorld';

async function bootstrapMonetWorld(): Promise<void> {
  const appEl = document.getElementById('app');
  if (!appEl) throw new Error('#app mount element missing');

  const assets = await loadMonetExtractedAssets();

  const width = window.innerWidth || 1280;
  const height = window.innerHeight || 720;

  const renderer = new THREE.WebGLRenderer({
    antialias: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true,
  });
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr);
  renderer.setSize(width, height, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  appEl.appendChild(renderer.domElement);

  const initialCam: CameraId = 'cam1';
  const initialEra: EraId = CAMERA_PRESETS[initialCam].defaultEra;

  const pipeline = new PainterlyPipeline({
    renderer,
    width: Math.floor(width * dpr),
    height: Math.floor(height * dpr),
    lutA: assets.luts[initialEra],
    lutB: assets.luts[initialEra],
    linenWeave: assets.linenWeave,
    linenNormal: assets.linenNormal,
    sunDir: new THREE.Vector3(0.4, 0.5, 0.7).normalize(),
  });

  const world = new MonetWorld(assets, pipeline, initialEra);
  const cameraRig = new CameraRig(width / height, renderer.domElement);

  const applyChannel = (ch: DebugChannel) => {
    world.setSplatsOnlyMode(ch === 'splats');
    pipeline.setViewMode(channelToPostViewMode(ch));
  };

  const ui = new UIOverlay(world.eras, initialEra, initialCam, {
    onSelectEra: (era) => world.setEra(era, false),
    onSelectCamera: (cam) => {
      cameraRig.goToPreset(cam, false);
      const targetEra = CAMERA_PRESETS[cam].defaultEra;
      world.setEra(targetEra, false);
      ui.setActiveEra(targetEra);
    },
    onSelectNavMode: (mode) => cameraRig.setMode(mode),
    onSelectViewChannel: applyChannel,
    onChangeKuwaharaRadius: (v) => pipeline.setParameters({ kuwaharaRadius: v }),
    onChangeLutStrength: (v) => pipeline.setParameters({ lutStrength: v }),
    onChangeCanvasStrength: (v) => pipeline.setParameters({ canvasStrength: v }),
    onChangeWindSpeed: (v) => world.setWindSpeed(v),
    onSelectQuality: (tier: QualityTier) => world.setQuality(tier),
  });

  window.addEventListener('resize', () => {
    const w = window.innerWidth || 1280;
    const h = window.innerHeight || 720;
    const curDpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(curDpr);
    renderer.setSize(w, h, false);
    cameraRig.camera.aspect = w / h;
    cameraRig.camera.updateProjectionMatrix();
    pipeline.setSize(Math.floor(w * curDpr), Math.floor(h * curDpr));
  });

  const urlParams = new URLSearchParams(window.location.search);
  let frameCount = 0;
  let paused = urlParams.get('paused') === '1';
  let lastDrawCalls = 0;
  let lastTriangles = 0;
  let lastFps = 60;
  let lastTime = performance.now();
  const startTime = lastTime;

  const renderFrame = (dtSec: number, elapsedSec: number) => {
    cameraRig.update(dtSec);
    world.update(dtSec, elapsedSec);

    pipeline.render(
      world.scene,
      cameraRig.camera,
      world.waterMesh,
      (active) => world.setReflectionPass(active),
      (vp) => world.syncReflectionMatrix(vp)
    );
    lastDrawCalls = pipeline.lastSceneDrawCalls;
    lastTriangles = pipeline.lastSceneTriangles;
    frameCount++;

    ui.updateStats({
      drawCalls: lastDrawCalls,
      triangles: lastTriangles,
      instances: world.totalInstances,
      fps: lastFps,
    });
  };

  // Automated testing & TA verification API required by Phase 4
  (window as unknown as Record<string, unknown>).__MONET_APP__ = {
    setCameraPreset: (camId: CameraId) => {
      cameraRig.goToPreset(camId, true);
      ui.setActiveCam(camId);
    },
    setEra: (eraId: EraId) => {
      world.setEra(eraId, true);
      ui.setActiveEra(eraId);
    },
    setViewChannel: (ch: DebugChannel) => {
      applyChannel(ch);
      ui.setActiveChannel(ch);
    },
    setUiVisible: (visible: boolean) => {
      ui.setVisible(visible);
    },
    setPaused: (v: boolean) => {
      paused = v;
    },
    stepFrames: (n: number) => {
      const t = (performance.now() - startTime) * 0.001;
      for (let i = 0; i < n; i++) {
        renderFrame(1 / 60, t + i * (1 / 60));
      }
    },
    getMetrics: () => ({
      frames: frameCount,
      drawCalls: lastDrawCalls,
      totalPassCalls: pipeline.lastTotalDrawCalls,
      triangles: lastTriangles,
      totalInstances: world.totalInstances,
      programs: renderer.info.programs?.length ?? 0,
      cameraPos: cameraRig.camera.position.toArray(),
      era: world.getCurrentEra(),
    }),
  };

  const animate = (now: number) => {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) * 0.001));
    lastTime = now;
    lastFps = 0.9 * lastFps + 0.1 * (1 / dt);
    if (!paused) {
      renderFrame(dt, (now - startTime) * 0.001);
    }
    requestAnimationFrame(animate);
  };
  requestAnimationFrame(animate);
}

bootstrapMonetWorld().catch((err) => {
  console.error('MONET_BOOTSTRAP_ERROR:', err);
  throw err;
});

/**
 * Entry bootstrap for NOON WITHOUT WEIGHT (《白炽正午》) — Round 4 Unified
 * Five-Realm Continuous Physical Optics Universe (`drift in [0.0, 4.0]`).
 *
 * Routes:
 *   - `/`                        : Five continuous physical light realms sharing one coupled
 *                                  WebGL2 RGBA16F pipeline (6-level Radiance Cascades GI,
 *                                  Eulerian light fluid, 2D isotropic optical waves, Eliasson
 *                                  triple colored penumbras, LUMAIA 3.0 3D crystal typography,
 *                                  wind filaments, dual Einstein-Ring air lenses, 7 GI word
 *                                  luminaires + Rothko chamber, Turrell x Albers retinal
 *                                  afterglow, Frankenthaler Light Well, and 2400x3200 print export)
 *   - `/?debug=gi`               : Pure 6-level noise-free Radiance Cascades irradiance view
 *   - `/?debug=physics`          : 4-quadrant GPU fluid, dye, wave & JFA Euclidean SDF diagnostics
 *   - `/?specimen=1`             : Museum glyph & optical-relief normal/thickness specimen
 *   - `/?specimen=1&zoom=hanzi`  : High-magnification 6-Hanzi + optical normal closeup
 */

import './styles/radiance.css';

import { AcousticSculpture, type AudioDiagnostics } from './audio/acousticSculpture';
import { BreathClock } from './core/breathClock';
import { oklchToOklab, PALETTE, sampleMovementPalette } from './core/colorScore';
import { GestureArbiter, type GestureState } from './core/gestureArbiter';
import { LightRig } from './core/lightRig';
import { clamp, clamp01, expDamp, smootherstep, smoothstep } from './core/motionPhysics';
import { EtherFluid, type FluidTelemetry } from './gpu/etherFluid';
import { GLCore, type GpuResourceCounts } from './gpu/glCore';
import { JfaSdf } from './gpu/jfaSdf';
import { LuminousCompositor } from './gpu/luminousCompositor';
import { OpticalSceneAtlas, TextSceneManager } from './gpu/opticalSceneAtlas';
import { OpticalWaveField } from './gpu/opticalWaveField';
import {
  RadianceCascades,
  type GiQualityTier,
} from './gpu/radianceCascades';
import { Round1Scene } from './gpu/round1Scene';
import { SpectralOptics } from './gpu/spectralOptics';
import { DriftConductor } from './movements/driftConductor';
import { PhaseNav } from './movements/phaseNav';
import {
  REALMS,
  sampleRealmGiPools,
  sampleRealmSplatPalette,
  type TextBlockAnchor,
} from './movements/realmsData';
import { LensRig } from './optics/lensRig';
import { LuminousWords, type WordLightDiagnostics } from './optics/luminousWords';
import { ResonantFilaments } from './optics/resonantFilaments';
import { StillnessAfterglow } from './optics/stillnessAfterglow';
import { exportMuseumEditionPng, type EditionExportMetadata } from './post/artworkExporter';
import { lumaiaEngine, oklchToLinearRgb } from './typeface/lumaiaEngine';
import { SpecimenView, type SpecimenVariant } from './typeface/specimenView';
import type { OpticalMeshStats, TextRunSpec } from './typeface/types';

type AppMode = 'cosmos' | 'debug-physics' | 'debug-gi' | 'specimen';

declare global {
  interface Window {
    __NOON_DEBUG__?: {
      readonly mode: AppMode;
      readonly getFps: () => number;
      readonly getFrameCount: () => number;
      readonly getBreath: () => number;
      readonly getDrift: () => number;
      readonly setDrift: (drift: number, snap?: boolean) => void;
      readonly getGestureState: () => GestureState;
      readonly getGpuCaps: () => {
        readonly useDisplayP3: boolean;
        readonly hasHalfFloatLinear: boolean;
        readonly hasColorBufferHalfFloat: boolean;
        readonly fallbackRgba8: boolean;
        readonly giQualityTier: GiQualityTier;
        readonly bufferWidth: number;
        readonly bufferHeight: number;
        readonly contextLost: boolean;
        readonly resources: GpuResourceCounts;
      };
      readonly getAudioDiagnostics: () => AudioDiagnostics;
      readonly toggleAudio: (forceState?: boolean) => Promise<boolean>;
      readonly testAudioFallback: () => Promise<boolean>;
      readonly setIntroElapsedSec: (sec: number | null) => void;
      readonly getIntroElapsedSec: () => number;
      readonly setGiQualityTier: (mode: 'auto' | GiQualityTier) => void;
      readonly getFluidTelemetry: () => FluidTelemetry;
      readonly getOpticalMeshStats: () => OpticalMeshStats;
      readonly getOpticalDiagnostics: () => {
        readonly cascadeLevels: number;
        readonly activeLensCount: number;
        readonly portalCenterUv: readonly [number, number];
        readonly portalRadii: readonly [number, number];
      };
      readonly getWordDiagnostics: () => WordLightDiagnostics;
      readonly getRuntimeState: () => {
        readonly rafRunning: boolean;
        readonly paused: boolean;
        readonly reducedMotion: boolean;
      };
      readonly setSpecimenUnfurl: (value: number | null) => void;
      readonly getSpecimenUnfurl: () => number;
      readonly setCosmosUnfurl: (value: number | null) => void;
      readonly setLensState: (
        index: number,
        xNorm: number,
        yNorm: number,
        radius: number,
        height: number,
      ) => void;
      readonly resetLenses: () => void;
      readonly setPortalState: (
        xNorm: number,
        yNorm: number,
        rx?: number,
        ry?: number,
      ) => void;
      readonly setPointerNormalized: (
        xNorm: number,
        yNorm: number,
        vxNorm?: number,
        vyNorm?: number,
      ) => void;
      readonly injectWaveImpulse: (
        xNorm: number,
        yNorm: number,
        radius?: number,
        amplitude?: number,
      ) => void;
      readonly injectFluidSplat: (
        xNorm: number,
        yNorm: number,
        dx: number,
        dy: number,
        oklabDelta?: readonly [number, number, number],
      ) => void;
      readonly pluckFilament: (index: number, tAlong?: number, signedStrength?: number) => void;
      readonly triggerEinsteinConjunction: () => void;
      readonly positionWord: (word: string, xNorm: number, yNorm: number) => void;
      readonly snapWordVisuals: () => void;
      readonly resetWords: () => void;
      readonly triggerLightWell: (xNorm: number, yNorm: number, release?: boolean) => void;
      readonly testExportPrint: () => Promise<EditionExportMetadata>;
    };
  }
}

function parseRouteMode(): {
  readonly mode: AppMode;
  readonly specimenVariant: SpecimenVariant;
  readonly lowGpu: boolean;
} {
  const params = new URLSearchParams(window.location.search);
  const lowGpu = params.get('lowgpu') === '1';
  if (params.get('specimen') === '1') {
    const zoom = params.get('zoom');
    return {
      mode: 'specimen',
      specimenVariant: zoom === 'hanzi' ? 'hanzi-zoom' : 'full',
      lowGpu,
    };
  }
  const debugParam = params.get('debug');
  if (debugParam === 'physics') {
    return { mode: 'debug-physics', specimenVariant: 'full', lowGpu };
  }
  if (debugParam === 'gi') {
    return { mode: 'debug-gi', specimenVariant: 'full', lowGpu };
  }
  return { mode: 'cosmos', specimenVariant: 'full', lowGpu };
}

function mapPointerToPhysicsCoords(nx: number, ny: number, debugPhysics: boolean): { u: number; v: number } {
  if (!debugPhysics) {
    return { u: nx, v: ny };
  }
  return {
    u: clamp01((nx * 2) % 1),
    v: clamp01((ny * 2) % 1),
  };
}

function emitTextBlockRuns(
  block: TextBlockAnchor,
  runs: TextRunSpec[],
  params: {
    readonly viewportW: number;
    readonly viewportH: number;
    readonly parallaxY: number;
    readonly opacity: number;
    readonly unfurl: number;
    readonly colorStart: readonly [number, number, number];
    readonly colorEnd: readonly [number, number, number];
    readonly fluidYieldScale: number;
    readonly breathFloatPx: number;
    readonly showBeads: boolean;
  },
): void {
  if (params.opacity <= 0.01 || params.unfurl <= 0.01) return;
  const minDim = Math.min(params.viewportW, params.viewportH);
  const fontSizePx = clamp(minDim * block.sizeMinDimFactor, block.minPx, block.maxPx);
  const lineStep = fontSizePx * block.lineHeightEm;
  const anchorX = block.xVw * params.viewportW;
  const baseY = block.yVh * params.viewportH + params.parallaxY;

  for (let i = 0; i < block.lines.length; i++) {
    const lineText = block.lines[i]!;
    runs.push({
      id: `${block.id}-${i}`,
      text: lineText,
      x: anchorX,
      y: baseY + i * lineStep,
      fontSizePx,
      align: block.align,
      letterSpacingEm: block.letterSpacingEm,
      unfurl: clamp01(params.unfurl * 1.15 - i * 0.10),
      opacity: params.opacity,
      materialClass: 0.25,
      colorStartRgb: params.colorStart,
      colorEndRgb: params.colorEnd,
      fluidYieldScale: params.fluidYieldScale,
      breathFloatPx: params.breathFloatPx,
      showBeads: params.showBeads,
    });
  }
}

function bootstrap(): void {
  const canvas = document.getElementById('cosmos');
  if (!(canvas instanceof HTMLCanvasElement)) return;

  const { mode, specimenVariant, lowGpu } = parseRouteMode();
  const debugPhysics = mode === 'debug-physics';
  const debugGi = mode === 'debug-gi';
  const isSpecimen = mode === 'specimen';
  const isCosmos = mode === 'cosmos';

  const glCore = new GLCore(canvas, { forceLowGpu: lowGpu });
  const breathClock = new BreathClock();

  let viewportW = Math.max(1, window.innerWidth);
  let viewportH = Math.max(1, window.innerHeight);
  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  let aspect = viewportW / viewportH;

  const lightRig = new LightRig(viewportW, viewportH);
  const etherFluid = new EtherFluid(glCore, aspect);
  const waveField = new OpticalWaveField(glCore, aspect);
  const jfaSdf = new JfaSdf(glCore);
  const opticalAtlas = new OpticalSceneAtlas(glCore, aspect);
  const srRoot = document.getElementById('sr-layer');
  const textScene = new TextSceneManager(opticalAtlas, srRoot);
  const radianceCascades = new RadianceCascades(glCore, lowGpu ? 'half' : 'full');
  const spectralOptics = new SpectralOptics(glCore, aspect);
  const luminousCompositor = new LuminousCompositor(glCore, aspect);
  const stageScene = new Round1Scene(glCore, aspect);
  const specimenView = isSpecimen ? new SpecimenView(glCore, specimenVariant) : null;

  // Round 4 & 5 unified five-realm orchestra + mastering-grade AudioWorklet acoustic sculpture
  const driftConductor = isCosmos ? new DriftConductor() : null;
  const resonantFilaments = new ResonantFilaments(viewportW);
  const lensRig = new LensRig(aspect);
  const luminousWords = new LuminousWords(viewportW, viewportH);
  const stillnessAfterglow = new StillnessAfterglow(viewportW, viewportH);
  const phaseNav = new PhaseNav(viewportW, viewportH);

  const audioSrBtn = document.getElementById('audio-toggle-sr');
  const acousticSculpture = new AcousticSculpture(viewportW, viewportH, (enabled) => {
    if (audioSrBtn) {
      audioSrBtn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
    }
  });
  const handleAudioSrClick = (): void => {
    void acousticSculpture.toggle();
  };
  audioSrBtn?.addEventListener('click', handleAudioSrClick);

  let rafId = 0;
  let frameCount = 0;
  let emaFrameMs = 16.67;
  let lastFrameMs = performance.now();
  let contextLost = false;
  let colorCycle = 0;
  let lastActiveLensCount = 0;

  // 2.4-second "First Light Awakening" zero-loading cinematic intro state
  const INTRO_DURATION_SEC = 2.4;
  let introElapsedSec =
    !isCosmos || breathClock.getSnapshot().reducedMotion ? INTRO_DURATION_SEC : 0;
  let introElapsedOverride: number | null = null;
  let cosmosUnfurlOverride: number | null = null;
  let introFluidStage = introElapsedSec >= INTRO_DURATION_SEC ? 3 : 0;
  let introWaveFired = introElapsedSec >= INTRO_DURATION_SEC;

  // Adaptive dynamic GI resolution scaling controller for weak GPUs
  let giQualityMode: 'auto' | GiQualityTier = lowGpu ? 'half' : 'auto';
  let slowFrameSec = 0;
  let fastFrameSec = 0;

  // Latent verse soft reveals (Realms 0, 1, 2; Realm 4 comes directly from stillnessAfterglow)
  const latentReveals = new Float32Array(5);

  // Desktop soft 15px optical halo cursor tracking
  let pointerClientX = viewportW * 0.5;
  let pointerClientY = viewportH * 0.5;
  let pointerHoverActive = false;
  let pointerIsFine = false;
  let cursorVis = 0;
  let cursorScale = 1;
  let lightWellWaveCooldown = 0;

  const sampleFluidDisplacement = (worldX: number, worldY: number): readonly [number, number] => {
    const xNorm = clamp01(worldX / Math.max(1, viewportW));
    const yNorm = clamp01(worldY / Math.max(1, viewportH));
    const [vx, vy] = etherFluid.sampleViewportVelocity(xNorm, yNorm);
    const yieldGain = isSpecimen ? 6.5 : 8.8;
    return [vx * yieldGain, vy * yieldGain];
  };

  const getDriftSnapshot = () =>
    driftConductor
      ? driftConductor.getSnapshot()
      : {
          drift: 0,
          targetDrift: 0,
          velocity: 0,
          activeIndex: 0,
          weights: [1, 0, 0, 0, 0] as const,
          physics: REALMS[0]!.physics,
          idleSec: 2,
          isSettling: false,
        };

  // Exclusive 6-state GestureArbiter (Priority 0 = top-left wordless audio seal)
  const gestureArbiter = new GestureArbiter(canvas, {
    getViewport: () => ({ width: viewportW, height: viewportH }),
    hitTestAudioSeal: (xPx, yPx) => (isCosmos ? acousticSculpture.hitTestSeal(xPx, yPx) : false),
    onToggleAudioSeal: () => {
      void acousticSculpture.toggle();
    },
    hitTestNavBead: (xPx, yPx) => (isCosmos ? phaseNav.hitTest(xPx, yPx) : null),
    onSelectNavBead: (idx) => {
      driftConductor?.goToRealm(idx);
    },
    hitTestRealm4Seal: (xPx, yPx) =>
      isCosmos ? stillnessAfterglow.hitTestSeal(xPx, yPx, getDriftSnapshot().weights[4]) : null,
    onActivateRealm4Seal: (seal) => {
      if (seal === 'export') {
        void exportMuseumEditionPng(canvas, true);
      } else {
        driftConductor?.goToRealm(0);
      }
    },
    beginLensDrag: (xNorm, yNorm) => {
      if (!isCosmos) return false;
      const w = getDriftSnapshot().weights;
      return lensRig.beginDrag(xNorm, yNorm, w[0], w[2]);
    },
    moveLensDrag: (xNorm, yNorm) => {
      lensRig.moveDrag(xNorm, yNorm);
    },
    endLensDrag: () => {
      lensRig.endDrag();
    },
    beginWordDrag: (xPx, yPx) => {
      if (!isCosmos) return false;
      return luminousWords.beginDrag(xPx, yPx, getDriftSnapshot().weights[3]);
    },
    moveWordDrag: (xPx, yPx) => {
      luminousWords.moveDrag(xPx, yPx);
    },
    endWordDrag: () => {
      luminousWords.endDrag();
    },
    onPointerHover: (xPx, yPx, _xNorm, _yNorm, pointerType, dtSec) => {
      pointerClientX = xPx;
      pointerClientY = yPx;
      pointerHoverActive = true;
      pointerIsFine = pointerType !== 'touch';
      lightRig.setPointer(xPx, yPx, dtSec);
    },
    onPointerLeave: () => {
      pointerHoverActive = false;
    },
    onEtherSweep: (prevXNorm, prevYNorm, currXNorm, currYNorm, vxNorm, vyNorm, isPressed) => {
      const snap = getDriftSnapshot();
      const mapped = mapPointerToPhysicsCoords(currXNorm, currYNorm, debugPhysics);
      const speed = Math.hypot(vxNorm, vyNorm);

      // Realm 1 luminous wind filament crossing & Moire wave + acoustic felt-modal coupling
      if (isCosmos && snap.weights[1] > 0.15) {
        resonantFilaments.handlePointerSweep(
          prevXNorm,
          prevYNorm,
          currXNorm,
          currYNorm,
          speed,
          snap.weights[1],
          etherFluid,
          waveField,
          (fIdx, tAlong, str, px) => {
            acousticSculpture.triggerFilamentPluck(fIdx, tAlong, str, px);
          },
        );
      }

      if (speed > 0.025) {
        const swatches = sampleRealmSplatPalette(snap.drift);
        colorCycle = (colorCycle + 0.045) % swatches.length;
        const swatch = swatches[Math.floor(colorCycle)] ?? swatches[0]!;
        const pressBoost = isPressed ? 1.18 : 0.85;
        etherFluid.splat(
          mapped.u,
          mapped.v,
          vxNorm * 1.32,
          vyNorm * 1.32,
          swatch,
          0.086,
          clamp(speed * 0.21, 0.12, 0.68) * pressBoost,
        );
        waveField.impulse(
          mapped.u,
          mapped.v,
          0.036,
          clamp(speed * 0.052, 0.045, 0.24),
        );
      }
    },
    onQuickTap: (xNorm, yNorm) => {
      const snap = getDriftSnapshot();
      const mapped = mapPointerToPhysicsCoords(xNorm, yNorm, debugPhysics);
      const swatches = sampleRealmSplatPalette(snap.drift);
      const swatch = swatches[Math.floor(colorCycle) % swatches.length] ?? swatches[0]!;
      waveField.impulse(mapped.u, mapped.v, 0.052, 0.48);
      etherFluid.splat(mapped.u, mapped.v, 0.52, -0.36, swatch, 0.095, 0.54);
      if (isCosmos) {
        acousticSculpture.triggerQuickTap(xNorm, yNorm);
      }
      if (specimenView) {
        specimenView.replayUnfurl();
      }
    },
    onLightWellPour: (xNorm, yNorm, charge, holdSec, dtSec) => {
      // Global Helen Frankenthaler Soak-Stain Light Well: wide slow-rotating Oklab chromatic pour
      const snap = getDriftSnapshot();
      const mapped = mapPointerToPhysicsCoords(xNorm, yNorm, debugPhysics);
      const swatches = sampleRealmSplatPalette(snap.drift);
      const swatchIdx = Math.floor(holdSec * 1.35) % swatches.length;
      const swatch = swatches[swatchIdx] ?? swatches[0]!;

      const swirlAng = holdSec * 1.65;
      const radialSpeed = 0.72 + 0.85 * charge;
      const vx = Math.cos(swirlAng) * radialSpeed;
      const vy = Math.sin(swirlAng) * radialSpeed;
      const pourRadius = 0.135 + 0.065 * charge;
      const pourStrength = clamp((0.36 + 0.44 * charge) * (dtSec / 0.0167), 0.18, 0.72);

      etherFluid.splat(mapped.u, mapped.v, vx, vy, swatch, pourRadius, pourStrength);
      if (isCosmos) {
        acousticSculpture.triggerLightWellPulse(xNorm, charge);
      }

      // Slow serene concentric breathing wave ripples while held
      lightWellWaveCooldown -= dtSec;
      if (lightWellWaveCooldown <= 0) {
        waveField.impulse(mapped.u, mapped.v, 0.068, 0.36 + 0.22 * charge);
        lightWellWaveCooldown = 0.24;
      }
    },
    onLightWellRelease: (xNorm, yNorm, charge) => {
      // Majestic radial soak-stain light tide across the cosmos on release!
      const snap = getDriftSnapshot();
      const mapped = mapPointerToPhysicsCoords(xNorm, yNorm, debugPhysics);
      const swatches = sampleRealmSplatPalette(snap.drift);
      etherFluid.emitRadialTide(mapped.u, mapped.v, swatches, 0.88 + 0.42 * charge, 0.15);
      waveField.impulse(mapped.u, mapped.v, 0.082, 0.68);
      breathClock.triggerTimeDilation(0.68, 0.38);
      if (isCosmos) {
        acousticSculpture.triggerLightWellRelease(xNorm, charge);
      }
      lightWellWaveCooldown = 0;
    },
    onVerticalSwipeStart: () => {
      driftConductor?.beginVerticalSwipe();
    },
    onVerticalSwipeMove: (dyPx, vh, dtSec) => {
      driftConductor?.moveVerticalSwipe(dyPx, vh, dtSec);
    },
    onVerticalSwipeEnd: () => {
      driftConductor?.endVerticalSwipe();
    },
  });

  const handleResize = (): void => {
    viewportW = Math.max(1, window.innerWidth);
    viewportH = Math.max(1, window.innerHeight);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    aspect = viewportW / viewportH;

    canvas.width = Math.max(1, Math.round(viewportW * dpr));
    canvas.height = Math.max(1, Math.round(viewportH * dpr));
    canvas.style.width = `${viewportW}px`;
    canvas.style.height = `${viewportH}px`;

    lightRig.resize(viewportW, viewportH);
    etherFluid.resize(aspect);
    waveField.resize(aspect);
    opticalAtlas.resize(aspect);
    spectralOptics.resize(aspect);
    luminousCompositor.resize(aspect);
    stageScene.resize(aspect);
    resonantFilaments.resize(viewportW);
    lensRig.resize(aspect);
    luminousWords.resize(viewportW, viewportH);
    stillnessAfterglow.resize(viewportW, viewportH);
    phaseNav.resize(viewportW, viewportH);
    acousticSculpture.resize(viewportW, viewportH);
  };

  const handleKeyDown = (event: KeyboardEvent): void => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (specimenView && event.code === 'Space') {
      event.preventDefault();
      specimenView.replayUnfurl();
      return;
    }
    if (isCosmos && (event.key === 'm' || event.key === 'M')) {
      event.preventDefault();
      void acousticSculpture.toggle();
      return;
    }
    if (isCosmos && (event.key === 's' || event.key === 'S')) {
      event.preventDefault();
      void exportMuseumEditionPng(canvas, true);
    }
  };

  const buildActiveStageRuns = (
    driftSnap: ReturnType<typeof getDriftSnapshot>,
    introUnfurl: {
      readonly hero: number;
      readonly title: number;
      readonly verse: number;
    },
    stillnessLatent: number,
    phaseHoverRun: TextRunSpec | null,
  ): readonly TextRunSpec[] => {
    const isMobile = viewportW < 720;
    const palette = sampleMovementPalette(driftSnap.drift);
    const inkStart = oklchToLinearRgb(palette.glyphInkStart, glCore.useDisplayP3);
    const inkEnd = oklchToLinearRgb(palette.glyphInkEnd, glCore.useDisplayP3);
    const verseInk = oklchToLinearRgb(
      { l: Math.min(0.49, palette.glyphInkStart.l + 0.065), c: palette.glyphInkStart.c * 0.94, h: palette.glyphInkStart.h },
      glCore.useDisplayP3,
    );
    const latentInk = oklchToLinearRgb(
      { l: 0.48, c: 0.138, h: 40 },
      glCore.useDisplayP3,
    );

    const runs: TextRunSpec[] = [];

    for (let rIdx = 0; rIdx < REALMS.length; rIdx++) {
      const weight = driftSnap.weights[rIdx] ?? 0;
      if (weight <= 0.01) continue;

      const realm = REALMS[rIdx]!;
      const layout = isMobile ? realm.mobile : realm.desktop;
      const parallaxY = (rIdx - driftSnap.drift) * viewportH * 0.05;
      const heroUnfurl = rIdx === 0 ? introUnfurl.hero : clamp01(weight * 1.18);
      const titleUnfurl = rIdx === 0 ? introUnfurl.title : smoothstep(0.10, 1.0, clamp01(weight * 1.18));
      const verseUnfurl = rIdx === 0 ? introUnfurl.verse : smoothstep(0.22, 1.0, clamp01(weight * 1.18));

      // 1. Hero CJK optical relief glyphs
      if (heroUnfurl > 0.008) {
        for (const hero of layout.heroGlyphs) {
          let fontSizePx = clamp(viewportH * hero.sizeVh, hero.minPx, hero.maxPx);
          if (isMobile) {
            const measured = lumaiaEngine.measureTextWidth(hero.text, fontSizePx, hero.letterSpacingEm, 0.5);
            const maxAllowedW = viewportW * 0.80;
            if (measured > maxAllowedW && measured > 1) {
              fontSizePx *= maxAllowedW / measured;
            }
          }
          const baselineY = hero.centerYVh * viewportH + fontSizePx * 0.42 + parallaxY;
          runs.push({
            id: hero.id,
            text: hero.text,
            x: hero.xVw * viewportW,
            y: baselineY,
            fontSizePx,
            align: hero.align,
            letterSpacingEm: hero.letterSpacingEm,
            unfurl: heroUnfurl,
            opacity: weight * (hero.baseOpacity ?? 1.0),
            materialClass: 0.25,
            colorStartRgb: inkStart,
            colorEndRgb: inkEnd,
            fluidYieldScale: hero.baseOpacity !== undefined ? 0.42 : 1.0,
            breathFloatPx: 2.2,
            showBeads: hero.showBeads ?? true,
          });
        }
      }

      // 2. Realm title
      if (layout.title && titleUnfurl > 0.008) {
        emitTextBlockRuns(layout.title, runs, {
          viewportW,
          viewportH,
          parallaxY,
          opacity: weight,
          unfurl: titleUnfurl,
          colorStart: inkStart,
          colorEnd: inkEnd,
          fluidYieldScale: 0.68,
          breathFloatPx: 1.7,
          showBeads: true,
        });
      }

      // 3. Explicit poetic line
      if (verseUnfurl > 0.008) {
        emitTextBlockRuns(layout.explicitVerse, runs, {
          viewportW,
          viewportH,
          parallaxY,
          opacity: weight,
          unfurl: verseUnfurl,
          colorStart: verseInk,
          colorEnd: inkEnd,
          fluidYieldScale: 0.48,
          breathFloatPx: 1.3,
          showBeads: false,
        });
      }

      // 4. Latent fluid/warmth/stillness-revealed poetic line
      if (layout.latentVerse) {
        const reveal = rIdx === 4 ? stillnessLatent : (latentReveals[rIdx] ?? 0);
        if (reveal > 0.025) {
          emitTextBlockRuns(layout.latentVerse, runs, {
            viewportW,
            viewportH,
            parallaxY,
            opacity: weight * reveal * 0.88,
            unfurl: clamp01(reveal * 1.15),
            colorStart: latentInk,
            colorEnd: inkEnd,
            fluidYieldScale: 0.55,
            breathFloatPx: 1.1,
            showBeads: false,
          });
        }
      }
    }

    // Realm 3: 7 floating Radiance Cascades self-emitting word luminaires + crystallized verse
    const w3 = driftSnap.weights[3] ?? 0;
    if (isCosmos && w3 > 0.01) {
      runs.push(...luminousWords.buildTextRuns(w3, glCore.useDisplayP3));
    }

    // Miniature LUMAIA 3.0 Roman numeral hover whisper beside phase nav beads
    if (isCosmos && phaseHoverRun) {
      runs.push(phaseHoverRun);
    }

    // Diagnostic self-emitting GI tags exclusively on /?debug=gi
    if (debugGi) {
      const emitterStart = oklchToLinearRgb(PALETTE.persimmonGlow, glCore.useDisplayP3);
      const emitterEnd = oklchToLinearRgb(PALETTE.saffronNoon, glCore.useDisplayP3);
      const ceruleanEmit = oklchToLinearRgb(PALETTE.ceruleanAir, glCore.useDisplayP3);
      const minDim = Math.min(viewportW, viewportH);
      runs.push(
        {
          id: 'gi-emitter-warm',
          text: 'WARMTH',
          x: viewportW * 0.72,
          y: viewportH * 0.34,
          fontSizePx: clamp(minDim * 0.052, 32, 52),
          align: 'center',
          letterSpacingEm: 0.16,
          unfurl: 1.0,
          materialClass: 0.75,
          colorStartRgb: emitterStart,
          colorEndRgb: emitterEnd,
          fluidYieldScale: 0.6,
          breathFloatPx: 1.6,
          srHidden: true,
        },
        {
          id: 'gi-emitter-air',
          text: 'AIR',
          x: viewportW * 0.74,
          y: viewportH * 0.70,
          fontSizePx: clamp(minDim * 0.056, 36, 56),
          align: 'center',
          letterSpacingEm: 0.18,
          unfurl: 1.0,
          materialClass: 0.75,
          colorStartRgb: ceruleanEmit,
          colorEndRgb: emitterEnd,
          fluidYieldScale: 0.6,
          breathFloatPx: 1.6,
          srHidden: true,
        },
        {
          id: 'gi-caption',
          text: 'RADIANCE CASCADES C5 — C0',
          x: viewportW * 0.052,
          y: viewportH * 0.072,
          fontSizePx: clamp(viewportH * 0.019, 13, 18),
          align: 'left',
          letterSpacingEm: 0.14,
          unfurl: 1.0,
          materialClass: 0.25,
          colorStartRgb: verseInk,
          colorEndRgb: emitterStart,
          fluidYieldScale: 0.0,
          breathFloatPx: 0.0,
          srHidden: true,
        },
      );
    }

    return runs;
  };

  const renderFrame = (nowMs: number): void => {
    if (contextLost || document.hidden) {
      rafId = 0;
      return;
    }

    const wallDtMs = Math.max(0.5, nowMs - lastFrameMs);
    lastFrameMs = nowMs;
    emaFrameMs = expDamp(emaFrameMs, Math.min(wallDtMs, 100), 6, Math.min(wallDtMs / 1000, 0.05));

    const snap = breathClock.tick(nowMs);
    const simDt = snap.reducedMotion ? 0 : snap.dt;

    // 0. Advance 2.4s Cinematic "First Light Awakening" Intro (0ms -> 2400ms, instant takeover)
    if (isCosmos && !snap.reducedMotion && introElapsedSec < INTRO_DURATION_SEC) {
      introElapsedSec = Math.min(INTRO_DURATION_SEC, introElapsedSec + snap.rawDt);
    }
    const effIntroSec =
      !isCosmos || snap.reducedMotion || cosmosUnfurlOverride === 1.0
        ? INTRO_DURATION_SEC
        : introElapsedOverride !== null
          ? clamp(introElapsedOverride, 0, INTRO_DURATION_SEC)
          : introElapsedSec;

    // 0-650ms: Golden lower-left -> upper-right wide honey-saffron warm current + first ripple
    if (isCosmos && !snap.reducedMotion && introElapsedOverride === null) {
      const saffronDelta = REALMS[0]!.splatDeltas[0];
      const apricotDelta = REALMS[0]!.splatDeltas[1];
      if (introFluidStage === 0 && effIntroSec >= 0.01) {
        introFluidStage = 1;
        etherFluid.splat(0.18, 0.78, 1.35, -0.92, saffronDelta, 0.175, 0.56);
      }
      if (introFluidStage === 1 && effIntroSec >= 0.24) {
        introFluidStage = 2;
        etherFluid.splat(0.42, 0.56, 1.25, -0.82, apricotDelta, 0.165, 0.44);
      }
      if (introFluidStage === 2 && effIntroSec >= 0.48) {
        introFluidStage = 3;
        etherFluid.splat(0.68, 0.34, 0.95, -0.58, saffronDelta, 0.155, 0.38);
      }
      if (!introWaveFired && effIntroSec >= 0.18) {
        introWaveFired = true;
        waveField.impulse(0.36, 0.60, 0.095, 0.20);
      }
    }

    const introWarmVeil = isCosmos ? 1 - smootherstep(0.0, 0.65, effIntroSec) : 0;
    const portalIntroProgress = isCosmos ? smootherstep(0.55, 1.48, effIntroSec) : 1;
    const lensIntroProgress = isCosmos ? smootherstep(0.55, 1.50, effIntroSec) : 1;
    const opticsIntroReveal = isCosmos ? smootherstep(0.50, 1.45, effIntroSec) : 1;

    // Adaptive dynamic GI resolution scaling on weak GPUs (leaves /?debug=gi locked at full 6-level)
    if (isCosmos && giQualityMode === 'auto' && !glCore.fallbackRgba8 && frameCount > 90) {
      if (emaFrameMs > 28) {
        slowFrameSec += snap.rawDt;
        fastFrameSec = 0;
        if (slowFrameSec > 2.5 && radianceCascades.getQualityTier() === 'full') {
          radianceCascades.setQualityTier('half');
          slowFrameSec = 0;
        }
      } else if (emaFrameMs < 14.5) {
        fastFrameSec += snap.rawDt;
        slowFrameSec = 0;
        if (fastFrameSec > 3.2 && radianceCascades.getQualityTier() === 'half') {
          radianceCascades.setQualityTier('full');
          fastFrameSec = 0;
        }
      } else {
        slowFrameSec = Math.max(0, slowFrameSec - snap.rawDt * 0.5);
        fastFrameSec = Math.max(0, fastFrameSec - snap.rawDt * 0.5);
      }
    }

    // 1. Advance GestureArbiter hold timer & continuous DriftConductor (7 physics constants!)
    gestureArbiter.step(snap.rawDt);
    const driftSnap = driftConductor
      ? driftConductor.update(snap.rawDt, snap.reducedMotion)
      : getDriftSnapshot();
    const { physics, weights } = driftSnap;

    // 2. Step Realm 4 stillness retinal afterglow protocol first (feeds extra fluid damping)
    const ptrVel = lightRig.getPointerVelocity();
    const ptrSpeedPx = Math.hypot(ptrVel.vx, ptrVel.vy);
    const stillnessFrame = stillnessAfterglow.step({
      dt: snap.rawDt,
      time: snap.time,
      breathValue: snap.breathValue,
      realm4Weight: isCosmos ? weights[4] : 0,
      pointerX: pointerClientX,
      pointerY: pointerClientY,
      pointerSpeedPx: ptrSpeedPx,
      pointerHoverActive,
    });

    // 3. Step Eliasson triple-sun rig, Eulerian light fluid, 2D optical waves & realm instruments
    lightRig.setMovementPosition(driftSnap.drift);
    lightRig.setSunAngleOffset(physics.sunRigAngleOffset);
    lightRig.update(snap.rawDt, snap.time, snap.breathValue);

    etherFluid.step(simDt, snap.breathValue, snap.time, {
      fluidDamping: physics.fluidDamping + stillnessFrame.extraFluidDamping,
      curlStrength: physics.curlStrength,
    });
    waveField.step(simDt, physics.waveSpeed);

    if (isCosmos) {
      resonantFilaments.step(
        simDt,
        snap.time,
        snap.breathValue,
        weights[1],
        snap.reducedMotion,
        etherFluid,
        waveField,
      );
    }

    const lensFrame = lensRig.step({
      dt: simDt,
      rawDt: snap.rawDt,
      time: snap.time,
      breathValue: snap.breathValue,
      reducedMotion: snap.reducedMotion,
      realm0Weight: isCosmos ? weights[0] : 0,
      realm2Weight: isCosmos ? weights[2] : 0,
      introProgress: lensIntroProgress,
      useDisplayP3: glCore.useDisplayP3,
      breathClock,
      etherFluid,
      waveField,
      onConjunctionStart: (cxNorm) => {
        acousticSculpture.triggerEinsteinConjunction(cxNorm);
      },
    });
    lastActiveLensCount = lensFrame.activeCount;

    const rothkoChamber = luminousWords.step({
      dt: simDt,
      time: snap.time,
      breathValue: snap.breathValue,
      reducedMotion: snap.reducedMotion,
      realm3Weight: isCosmos ? weights[3] : 0,
      etherFluid,
    });
    if (isCosmos && (rothkoChamber.newlyCrystallized || rothkoChamber.newlyFormedTriad)) {
      acousticSculpture.triggerWordCrystallize(
        rothkoChamber.eventXNorm,
        rothkoChamber.newlyFormedTriad,
      );
    }

    const phaseNavFrame = phaseNav.step({
      dt: snap.rawDt,
      drift: driftSnap.drift,
      breathValue: snap.breathValue,
      pointerX: pointerClientX,
      pointerY: pointerClientY,
      pointerHoverActive,
      useDisplayP3: glCore.useDisplayP3,
    });

    // Step mastering-grade AudioWorklet acoustic sculpture (streams fluid telemetry + Eno tracks)
    const audioSealFrame = acousticSculpture.step({
      dt: snap.rawDt,
      time: snap.time,
      drift: driftSnap.drift,
      breathValue: snap.breathValue,
      telemetry: etherFluid.getTelemetry(),
      pointerX: pointerClientX,
      pointerY: pointerClientY,
      pointerHoverActive,
      stillnessPhase: stillnessFrame.phase,
    });

    // Update latent verse physical reveal accumulators (Realms 0, 1, 2)
    if (isCosmos) {
      const ptrNormX = pointerClientX / Math.max(1, viewportW);
      const ptrNormY = pointerClientY / Math.max(1, viewportH);

      // Realm 0 latent verse at (54vw, 82vh): awakens via fluid vorticity or pointer warmth
      const [fvx0, fvy0] = etherFluid.sampleViewportVelocity(0.64, 0.82);
      const flowR0 = Math.hypot(fvx0, fvy0);
      const nearR0 =
        pointerHoverActive && Math.hypot(ptrNormX - 0.64, ptrNormY - 0.82) < 0.20 ? 1 : 0;
      const targetR0 = weights[0] > 0.4 && (flowR0 > 0.24 || nearR0 > 0) ? 1 : 0;
      latentReveals[0] = expDamp(latentReveals[0]!, targetR0, targetR0 > 0 ? 2.6 : 0.35, snap.rawDt);

      // Realm 1 latent verse: awakens only on genuine pluck vibration or upper-right warmth
      const filEnergy = resonantFilaments.getTotalEnergy();
      const nearR1 =
        pointerHoverActive && Math.hypot(ptrNormX - 0.60, ptrNormY - 0.22) < 0.22 ? 1 : 0;
      const targetR1 = weights[1] > 0.4 && (filEnergy > 0.14 || nearR1 > 0) ? 1 : 0;
      latentReveals[1] = expDamp(latentReveals[1]!, targetR1, targetR1 > 0 ? 3.2 : 0.45, snap.rawDt);

      // Realm 2 latent verse: awakens as lenses approach, yields cleanly during full Einstein conjunction
      const nearR2 =
        pointerHoverActive && Math.hypot(ptrNormX - 0.50, ptrNormY - 0.52) < 0.16 ? 1 : 0;
      const inConjunction = lensFrame.conjunctionPhase === 'CONJUNCTION_LOCK';
      const targetR2 =
        !inConjunction && weights[2] > 0.4 && (lensFrame.approachProximity > 0.22 || nearR2 > 0)
          ? 1
          : 0;
      latentReveals[2] = expDamp(
        latentReveals[2]!,
        targetR2,
        inConjunction ? 14 : targetR2 > 0 ? 2.8 : 0.45,
        snap.rawDt,
      );
    }

    // 4. Build & Rasterize LUMAIA 3.0 3D Optical-Relief Mesh + Realm 1 Self-Emitting Wind Filaments
    if (specimenView) {
      specimenView.step(snap.rawDt, snap.reducedMotion);
      textScene.setRuns(specimenView.buildTextRuns(viewportW, viewportH));
    } else {
      const introUnfurl =
        cosmosUnfurlOverride !== null
          ? {
              hero: cosmosUnfurlOverride,
              title: smoothstep(0.10, 1.0, cosmosUnfurlOverride),
              verse: smoothstep(0.22, 1.0, cosmosUnfurlOverride),
            }
          : debugPhysics || debugGi || snap.reducedMotion
            ? { hero: 1.0, title: 1.0, verse: 1.0 }
            : {
                // 1050ms - 2400ms: LUMAIA 3.0 ribbons unfurl sequentially like living sunlight
                hero: smootherstep(1.05, 2.15, effIntroSec),
                title: smootherstep(1.26, 2.28, effIntroSec),
                verse: smootherstep(1.46, 2.40, effIntroSec),
              };
      textScene.setRuns(
        buildActiveStageRuns(
          driftSnap,
          introUnfurl,
          stillnessFrame.latentReveal,
          phaseNavFrame.hoverLabelRun,
        ),
      );
    }

    textScene.render({
      viewportW,
      viewportH,
      breathValue: snap.breathValue,
      useDisplayP3: glCore.useDisplayP3,
      sampleFluidDisplacement: snap.reducedMotion ? undefined : sampleFluidDisplacement,
      emitExtraGeometry:
        isCosmos && weights[1] > 0.01
          ? (mesh, aaPadPx) => {
              resonantFilaments.emitOpticalMesh(
                mesh,
                viewportW,
                viewportH,
                weights[1],
                snap.breathValue,
                glCore.useDisplayP3,
                aaPadPx,
              );
            }
          : undefined,
    });

    // 5. Compute 9-Pass JFA Euclidean SDF from live uSceneOpticalA
    if (!specimenView) {
      jfaSdf.compute(opticalAtlas.uSceneOpticalA, aspect);
    }

    // 6. Physical Optics Passes & Unified HDR Final Compositor
    if (specimenView) {
      specimenView.renderToScreen({
        sceneOpticalA: opticalAtlas.uSceneOpticalA,
        sceneOpticalB: opticalAtlas.uSceneOpticalB,
        dyeTex: etherFluid.uDyeTex,
        waveTex: waveField.uWaveTex,
        breathValue: snap.breathValue,
        aspect,
      });
    } else if (debugPhysics) {
      stageScene.renderToScreen({
        debugPhysics: true,
        velocityTex: etherFluid.uVelocityTex,
        dyeTex: etherFluid.uDyeTex,
        waveTex: waveField.uWaveTex,
        sceneOpticalA: opticalAtlas.uSceneOpticalA,
        sceneOpticalB: opticalAtlas.uSceneOpticalB,
        sdfTex: jfaSdf.uSdfTex,
        breathValue: snap.breathValue,
        time: snap.time,
      });
    } else {
      const gpuLights = lightRig.getGpuLightUniforms(driftSnap.drift);
      const giPoolLabs = sampleRealmGiPools(driftSnap.drift);

      // 6A. Noise-Free 2D Radiance Cascades Global Illumination (C_top -> C0 -> uFinalGITex)
      radianceCascades.compute({
        sdfTex: jfaSdf.uSdfTex,
        sceneOpticalA: opticalAtlas.uSceneOpticalA,
        sceneOpticalB: opticalAtlas.uSceneOpticalB,
        dyeTex: etherFluid.uDyeTex,
        lightPosUv: gpuLights.lightPosUv,
        aspect,
        breathValue: snap.breathValue,
        time: snap.time,
        ambientPoolStrength: debugGi ? 0.68 : 0.30,
        giRadianceBoost: physics.giRadianceBoost,
        poolColorsLab: giPoolLabs,
      });

      // 6B. Broad-Source Triple Penumbra + Typography Transmissive Caustics MRT
      if (!debugGi) {
        spectralOptics.compute({
          sdfTex: jfaSdf.uSdfTex,
          sceneOpticalA: opticalAtlas.uSceneOpticalA,
          sceneOpticalB: opticalAtlas.uSceneOpticalB,
          lightPosUv: gpuLights.lightPosUv,
          lightColorsLinear: gpuLights.lightColorsLinear,
          autonomousLeadUv: gpuLights.autonomousLeadUv,
          breathValue: snap.breathValue,
        });
      }

      // Compute desktop 15px soft warm-gold optical halo cursor state
      const lwSnap = gestureArbiter.getLightWellSnapshot();
      const hoveringInteractive =
        isCosmos &&
        pointerHoverActive &&
        (acousticSculpture.hitTestSeal(pointerClientX, pointerClientY) ||
          phaseNavFrame.hoveredIndex !== null ||
          stillnessAfterglow.hitTestSeal(pointerClientX, pointerClientY, weights[4]) !== null ||
          lensRig.isHoveringLens(
            pointerClientX / Math.max(1, viewportW),
            pointerClientY / Math.max(1, viewportH),
            weights[0],
            weights[2],
          ) ||
          luminousWords.isHoveringWord(pointerClientX, pointerClientY, weights[3]));
      const targetVis = isCosmos && pointerHoverActive && pointerIsFine ? 1.0 : 0.0;
      const targetScale = lwSnap.active
        ? 1.0 + 0.95 * lwSnap.charge
        : hoveringInteractive
          ? 1.32
          : 1.0;
      cursorVis = expDamp(cursorVis, targetVis, 14, snap.rawDt);
      cursorScale = expDamp(cursorScale, targetScale, 12, snap.rawDt);
      const cursorRadiusIso = (7.5 / Math.max(400, viewportH)) * cursorScale;

      const realmPalette = sampleMovementPalette(driftSnap.drift);
      const groundOklab = oklchToOklab(realmPalette.ground);

      // 6C. Unified Two-Pass HDR Physical Optical Compositor
      luminousCompositor.renderToScreen({
        debugGi,
        dyeTex: etherFluid.uDyeTex,
        waveTex: waveField.uWaveTex,
        sceneOpticalA: opticalAtlas.uSceneOpticalA,
        sceneOpticalB: opticalAtlas.uSceneOpticalB,
        finalGITex: radianceCascades.uFinalGITex,
        penumbraTex: spectralOptics.uPenumbraTex,
        causticTex: spectralOptics.uCausticTex,
        lightPosUv: gpuLights.lightPosUv,
        pointerUv: gpuLights.pointerUv,
        breathValue: snap.breathValue,
        time: snap.time,
        groundLab: [groundOklab.L, groundOklab.a, groundOklab.b],
        portalOpacity: isCosmos ? physics.portalOpacity * portalIntroProgress : 0,
        portalScale: isCosmos ? 0.22 + 0.78 * portalIntroProgress : 1.0,
        opticsReveal: opticsIntroReveal,
        introWarmVeil,
        lensUniforms: lensFrame.lensUniforms,
        lensTints: lensFrame.lensTints,
        lensCount: lensFrame.activeCount,
        dispersionScale: physics.lensDispersion,
        einsteinBoost: lensFrame.einsteinBoost,
        triadVertsUv: rothkoChamber.vertsUv,
        triadWeight: rothkoChamber.weight,
        triadTintLab: rothkoChamber.tintLab,
        stillnessHalo: stillnessFrame.haloUniform,
        stillnessColorLab: stillnessFrame.haloColorLab,
        phaseBeadsUniform: phaseNavFrame.beadsUniform,
        phaseAccentRgb: phaseNavFrame.accentRgb,
        sealsUniform: stillnessFrame.sealsUniform,
        sealsOpacity: isCosmos ? stillnessFrame.sealsOpacity : 0,
        audioSealGeom: isCosmos ? audioSealFrame.sealGeom : [0.042, 0.938, 0.0, 0.0],
        audioSealState: audioSealFrame.sealState,
        cursorUniform: [
          clamp01(pointerClientX / Math.max(1, viewportW)),
          clamp01(1 - pointerClientY / Math.max(1, viewportH)),
          cursorRadiusIso,
          cursorVis,
        ],
      });
    }

    frameCount++;
    rafId = window.requestAnimationFrame(renderFrame);
  };

  const ensureLoopRunning = (): void => {
    if (rafId === 0 && !document.hidden && !contextLost) {
      lastFrameMs = performance.now();
      rafId = window.requestAnimationFrame(renderFrame);
    }
  };

  const handleVisibilityChange = (): void => {
    acousticSculpture.handleVisibilityChange(document.hidden);
    if (document.hidden) {
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    } else {
      ensureLoopRunning();
    }
  };

  const handleContextLost = (event: Event): void => {
    event.preventDefault();
    contextLost = true;
    if (rafId !== 0) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };

  const handleContextRestored = (): void => {
    contextLost = false;
    ensureLoopRunning();
  };

  handleResize();

  if (debugPhysics) {
    waveField.impulse(0.5, 0.5, 0.05, 0.42);
    etherFluid.splat(0.45, 0.52, 1.4, 0.8, REALMS[0]!.splatDeltas[1], 0.11, 0.68);
  } else if (debugGi) {
    etherFluid.splat(0.28, 0.36, 0.9, -0.5, REALMS[0]!.splatDeltas[1], 0.12, 0.78);
    etherFluid.splat(0.68, 0.34, -0.7, 0.4, REALMS[0]!.splatDeltas[0], 0.13, 0.82);
    etherFluid.splat(0.56, 0.68, 0.6, 0.6, REALMS[1]!.splatDeltas[0], 0.12, 0.72);
    etherFluid.splat(0.24, 0.72, 0.5, -0.4, REALMS[2]!.splatDeltas[1], 0.11, 0.72);
  } else if (isCosmos && breathClock.getSnapshot().reducedMotion) {
    // Serene static warm sunlit breath veil for prefers-reduced-motion fine-art gallery plate
    etherFluid.splat(0.26, 0.64, 0.0, 0.0, REALMS[0]!.splatDeltas[0], 0.22, 0.42);
    etherFluid.splat(0.68, 0.32, 0.0, 0.0, REALMS[0]!.splatDeltas[1], 0.20, 0.30);
  }

  window.addEventListener('resize', handleResize, { passive: true });
  window.addEventListener('keydown', handleKeyDown);
  document.addEventListener('visibilitychange', handleVisibilityChange);
  canvas.addEventListener('webglcontextlost', handleContextLost);
  canvas.addEventListener('webglcontextrestored', handleContextRestored);

  window.__NOON_DEBUG__ = {
    mode,
    getFps: () => (emaFrameMs > 0 ? Math.round(1000 / emaFrameMs) : 60),
    getFrameCount: () => frameCount,
    getBreath: () => breathClock.getSnapshot().breathValue,
    getDrift: () => getDriftSnapshot().drift,
    setDrift: (drift: number, snap = true) => {
      if (!driftConductor) return;
      if (snap) driftConductor.snapToDrift(drift);
      else driftConductor.setTargetDrift(drift);
    },
    getGestureState: () => gestureArbiter.getState(),
    getGpuCaps: () => ({
      useDisplayP3: glCore.useDisplayP3,
      hasHalfFloatLinear: glCore.hasHalfFloatLinear,
      hasColorBufferHalfFloat: glCore.hasColorBufferHalfFloat,
      fallbackRgba8: glCore.fallbackRgba8,
      giQualityTier: radianceCascades.getQualityTier(),
      bufferWidth: canvas.width,
      bufferHeight: canvas.height,
      contextLost,
      resources: glCore.getResourceCounts(),
    }),
    getAudioDiagnostics: () => acousticSculpture.getDiagnostics(),
    toggleAudio: (forceState?: boolean) =>
      forceState === undefined
        ? acousticSculpture.toggle()
        : acousticSculpture.setEnabled(forceState),
    testAudioFallback: () => acousticSculpture.testFallbackPath(),
    setIntroElapsedSec: (sec: number | null) => {
      introElapsedOverride = sec === null ? null : clamp(sec, 0, INTRO_DURATION_SEC);
      if (sec !== null) {
        introElapsedSec = introElapsedOverride!;
      }
    },
    getIntroElapsedSec: () =>
      introElapsedOverride !== null ? introElapsedOverride : introElapsedSec,
    setGiQualityTier: (nextMode: 'auto' | GiQualityTier) => {
      giQualityMode = nextMode;
      if (nextMode !== 'auto') {
        radianceCascades.setQualityTier(nextMode);
      }
    },
    getFluidTelemetry: () => etherFluid.getTelemetry(),
    getOpticalMeshStats: () => opticalAtlas.getStats(),
    getOpticalDiagnostics: () => ({
      cascadeLevels: radianceCascades.getActiveLevelCount(),
      activeLensCount: lastActiveLensCount,
      ...luminousCompositor.getPortalDiagnostics(),
    }),
    getWordDiagnostics: () => luminousWords.getDiagnostics(),
    getRuntimeState: () => ({
      rafRunning: rafId !== 0,
      paused: breathClock.getSnapshot().paused,
      reducedMotion: breathClock.getSnapshot().reducedMotion,
    }),
    setSpecimenUnfurl: (value: number | null) => {
      specimenView?.setUnfurlOverride(value);
    },
    getSpecimenUnfurl: () => specimenView?.getCurrentUnfurl() ?? 1.0,
    setCosmosUnfurl: (value: number | null) => {
      cosmosUnfurlOverride = value === null ? null : clamp01(value);
      if (value !== null && value >= 0.99) {
        introElapsedSec = INTRO_DURATION_SEC;
        introFluidStage = 3;
        introWaveFired = true;
        etherFluid.clear();
        waveField.clear();
        latentReveals.fill(0);
      }
    },
    setLensState: (index: number, xNorm: number, yNorm: number, radius: number, height: number) => {
      lensRig.setLensDeterministic(index, xNorm, yNorm, radius, height);
    },
    resetLenses: () => {
      lensRig.resetPositions();
    },
    setPortalState: (xNorm: number, yNorm: number, rx?: number, ry?: number) => {
      luminousCompositor.setPortalState(xNorm, yNorm, rx, ry);
    },
    setPointerNormalized: (xNorm: number, yNorm: number, vxNorm = 0, vyNorm = 0) => {
      pointerClientX = clamp01(xNorm) * viewportW;
      pointerClientY = clamp01(yNorm) * viewportH;
      lightRig.setPointerImmediate(xNorm, yNorm, vxNorm, vyNorm);
    },
    injectWaveImpulse: (xNorm: number, yNorm: number, radius = 0.05, amplitude = 0.55) => {
      waveField.impulse(xNorm, yNorm, radius, amplitude);
    },
    injectFluidSplat: (
      xNorm: number,
      yNorm: number,
      dx: number,
      dy: number,
      oklabDelta: readonly [number, number, number] = REALMS[0]!.splatDeltas[1],
    ) => {
      etherFluid.splat(xNorm, yNorm, dx, dy, oklabDelta, 0.085, 0.72);
    },
    pluckFilament: (index: number, tAlong = 0.5, signedStrength = 1.0) => {
      resonantFilaments.pluckFilament(index, tAlong, signedStrength, etherFluid, waveField, (fIdx, t, str, px) => {
        acousticSculpture.triggerFilamentPluck(fIdx, t, str, px);
      });
    },
    triggerEinsteinConjunction: () => {
      lensRig.triggerConjunctionDeterministic(breathClock, etherFluid, waveField, (cxNorm) => {
        acousticSculpture.triggerEinsteinConjunction(cxNorm);
      });
    },
    positionWord: (word: string, xNorm: number, yNorm: number) => {
      luminousWords.setWordPositionNormalized(word, xNorm, yNorm);
    },
    snapWordVisuals: () => {
      luminousWords.snapInteractiveVisuals();
    },
    resetWords: () => {
      luminousWords.resetToSpiral();
    },
    triggerLightWell: (xNorm: number, yNorm: number, release = true) => {
      gestureArbiter.triggerDeterministicLightWell(xNorm, yNorm, release);
    },
    testExportPrint: () => exportMuseumEditionPng(canvas, false),
  };

  window.addEventListener('beforeunload', () => {
    if (rafId !== 0) window.cancelAnimationFrame(rafId);
    audioSrBtn?.removeEventListener('click', handleAudioSrClick);
    acousticSculpture.dispose();
    gestureArbiter.dispose(canvas);
    driftConductor?.dispose();
    breathClock.dispose();
    specimenView?.dispose();
    stageScene.dispose();
    luminousCompositor.dispose();
    spectralOptics.dispose();
    radianceCascades.dispose();
    opticalAtlas.dispose();
    jfaSdf.dispose();
    waveField.dispose();
    etherFluid.dispose();
    glCore.dispose();
  });

  ensureLoopRunning();
}

bootstrap();

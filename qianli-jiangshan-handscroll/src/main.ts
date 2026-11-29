import './index.css';
import * as THREE from 'three';
import { IN_SITU_ANCHORS, findNearestLandmark, getRealmForProgress } from './config/curatorData';
import { RenderGraph } from './core/RenderGraph';
import { VirtualTileManager } from './core/VirtualTileManager';
import { PerformanceGovernor } from './core/PerformanceGovernor';
import { initCalligraphyFonts, assertAncientFontsOnly } from './core/FontPurityGuard';
import { KinematicsEngine } from './core/KinematicsEngine';
import { WheelArbitrator } from './core/WheelArbitrator';
import { KineticEntropyTracker } from './core/KineticEntropyTracker';
import { CameraRig6DOF } from './core/CameraRig6DOF';
import { SkyLightController } from './core/SkyLightController';
import { SemanticTouchRouter } from './core/SemanticTouchRouter';
import { LocalScrollRemounter } from './core/LocalScrollRemounter';
import { KeepsakeExporter } from './core/KeepsakeExporter';
import { AutoSemanticAnalyzer } from './simulation/AutoSemanticAnalyzer';
import { FluidEngineBFECC } from './simulation/FluidEngineBFECC';
import { WaterWaveFBO } from './simulation/WaterWaveFBO';
import { StructureTensorPass } from './simulation/StructureTensorPass';
import { SixPlaneTheater } from './scene/SixPlaneTheater';
import { SongLandscape3DWorld } from './scene/SongLandscape3DWorld';
import { computeFull3DRidgeProfile, computeOpening3DRidgePoints } from './scene/songTerrainMath';
import { OneStrokeIntro } from './scene/OneStrokeIntro';
import { MicroDetailWhisper } from './scene/MicroDetailWhisper';
import { Calligraphy3DLayer } from './scene/Calligraphy3DLayer';
import { InkRiverNav } from './scene/InkRiverNav';
import { ColophonSealSystem, type ViewerBehaviorProfile } from './scene/ColophonSealSystem';
import { CalligraphicHUD } from './scene/CalligraphicHUD';
import { SongSoundscapeEngine } from './audio/SongSoundscapeEngine';
import masterCompositeFrag from './shaders/main/masterComposite.frag.glsl';
import separableDoFFrag from './shaders/main/separableDoF.frag.glsl';

export interface GlobalUniformBus {
  uTime: { value: number };
  uDeltaTime: { value: number };
  uResolution: { value: Float32Array };
  uDpr: { value: number };
  uScrollProgress: { value: number };
  uScrollVelocity: { value: number };
  uTimeOfDay: { value: number };
  uSunDir: { value: Float32Array };
  uAlbedoTex: { value: THREE.Texture };
  uDepthTex: { value: THREE.Texture };
  uMaskTex: { value: THREE.Texture };
  uFlowTex: { value: THREE.Texture };
}

const PIGMENT_STAGES: ReadonlyArray<{ value: number; label: string }> = [
  { value: 1.0, label: '满青' },
  { value: 0.0, label: '墨骨' },
  { value: 0.33, label: '赭底' },
  { value: 0.66, label: '石绿' },
];

export class EngineBootstrap {
  private readonly container: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly canvas: HTMLCanvasElement;
  private readonly governor: PerformanceGovernor;
  private readonly graph: RenderGraph;
  private readonly tileManager: VirtualTileManager;
  private readonly analyzer: AutoSemanticAnalyzer;
  private readonly fluid: FluidEngineBFECC;
  private readonly waterWave: WaterWaveFBO;
  private readonly tensorPass: StructureTensorPass;
  private readonly theater: SixPlaneTheater;
  private readonly world3D: SongLandscape3DWorld;
  private useCustom2DScroll = false;
  private readonly cameraRig: CameraRig6DOF;
  private readonly kinematics: KinematicsEngine;
  private readonly wheelArbitrator: WheelArbitrator;
  private readonly entropyTracker: KineticEntropyTracker;
  private readonly skyLight: SkyLightController;
  private readonly touchRouter: SemanticTouchRouter;
  private readonly remounter: LocalScrollRemounter;
  private readonly keepsakeExporter: KeepsakeExporter;
  private readonly intro: OneStrokeIntro;
  private readonly microWhisper: MicroDetailWhisper;
  private readonly calligraphy3D: Calligraphy3DLayer;
  private readonly inkRiverNav: InkRiverNav;
  private readonly colophon: ColophonSealSystem;
  private readonly hud: CalligraphicHUD;
  private readonly soundscape: SongSoundscapeEngine;

  // Render targets (zero runtime reallocation)
  private readonly sceneMrt: THREE.WebGLRenderTarget;
  private readonly compositeTarget: THREE.WebGLRenderTarget;
  private readonly dofTempTarget: THREE.WebGLRenderTarget;
  private readonly masterCompositeMat: THREE.RawShaderMaterial;
  private readonly dofMat: THREE.RawShaderMaterial;

  public readonly uniforms: GlobalUniformBus;

  // Pre-allocated scratch uniform vectors (Zero-GC render loop)
  private readonly uScrollUvWindow = new THREE.Vector2(0.84, 1.0);
  private readonly uResolutionVec = new THREE.Vector2(1440, 900);
  private readonly uSunDirVec = new THREE.Vector3(0.2, 0.85, 0.5);
  private readonly uOklabShiftVec = new THREE.Vector3(0, 0, 0);
  private readonly uMountainPulseVec = new THREE.Vector4(0, 0, 10, 0);
  private readonly uDofDirVec = new THREE.Vector2(1 / 1440, 0);
  private readonly hearthUniforms: THREE.Vector4[] = [];

  // Pigment peel & brush corridor state
  private pigmentStageIdx = 0;
  private currentPigmentState = 1.0;
  private targetPigmentState = 1.0;
  private washWaveFront = 1.0;
  private brushBoneActive = false;

  // Behavioral profiling accumulators for Round 9 "千人千印"
  private diveSeconds = 0;
  private stillnessSeconds = 0;
  private bonePeelSeconds = 0;
  private totalScrollTravel = 0;
  private prevProgressForTravel = 0.04;

  // Pointer & multitouch gesture state
  private readonly activePointers = new Map<number, { x: number; y: number }>();
  private primaryPointerId: number | null = null;
  private dragStartX = 0;
  private dragStartY = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private lastPointerTime = 0;
  private pointerMovedDist = 0;
  private isDraggingScroll = false;
  private longPressTimer: number | null = null;
  private pinchStartDist = 0;

  // Loop & lifecycle
  private readonly reducedMotion: boolean;
  private resizeObserver: ResizeObserver;
  private unbindContextRecovery: () => void;
  private frameHandle = 0;
  private lastFrameMs = 0;
  private elapsedTime = 0;
  private viewportW = window.innerWidth;
  private viewportH = window.innerHeight;
  private contextLost = false;
  private disposed = false;
  private atlasNeedsAnalysis = false;
  private lastBoatWakeTime = 0;

  constructor(container: HTMLElement) {
    this.container = container;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const params = new URLSearchParams(window.location.search);
    const skipIntro = params.get('autostart') === '1';
    const initialProgressParam = params.get('progress');

    this.governor = new PerformanceGovernor((newDpr, newTier) => {
      this.applyDynamicQuality(newDpr, newTier);
    });
    const profile = this.governor.getProfile();

    // Round 1: True linear-light WebGL2 renderer locked to Palace Museum sRGB output
    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      powerPreference: 'high-performance',
      alpha: false,
      preserveDrawingBuffer: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setPixelRatio(this.governor.getDpr());
    this.renderer.setSize(this.viewportW, this.viewportH, false);
    this.renderer.setClearColor(0xd4c4a2, 1);

    this.canvas = this.renderer.domElement;
    this.canvas.className = 'webgl-stage-canvas';
    this.canvas.setAttribute('data-testid', 'scroll-webgl-canvas');
    this.container.appendChild(this.canvas);

    this.graph = new RenderGraph(this.renderer);
    const physW = Math.max(2, Math.floor(this.viewportW * this.governor.getDpr()));
    const physH = Math.max(2, Math.floor(this.viewportH * this.governor.getDpr()));
    this.graph.resize(physW, physH);

    // Core tile streamer & GPU 5-channel semantic analyzer
    this.tileManager = new VirtualTileManager(
      this.renderer,
      this.governor.isSoftwareGl,
      this.governor.isMobile,
      () => {
        this.atlasNeedsAnalysis = true;
      }
    );
    this.analyzer = new AutoSemanticAnalyzer(this.graph, this.tileManager.atlasTexture, this.governor.isSoftwareGl);

    // Simulation engines
    this.fluid = new FluidEngineBFECC(this.graph, profile, this.analyzer.depthTexture);
    this.waterWave = new WaterWaveFBO(this.graph, profile, this.analyzer.maskTexture);
    this.tensorPass = new StructureTensorPass(this.graph, this.governor.isSoftwareGl);

    // Six-Plane physical theater
    this.theater = new SixPlaneTheater(profile, {
      albedo: this.tileManager.atlasTexture,
      depth: this.analyzer.depthTexture,
      mask: this.analyzer.maskTexture,
      flow: this.analyzer.flowTexture,
      wave: this.waterWave.texture,
      fluidVel: this.fluid.velocityTexture,
      mist: this.fluid.mistTexture,
    });

    // Global Uniform Bus contract
    this.uniforms = {
      uTime: { value: 0 },
      uDeltaTime: { value: 0.016 },
      uResolution: { value: new Float32Array([physW, physH]) },
      uDpr: { value: this.governor.getDpr() },
      uScrollProgress: { value: 0.04 },
      uScrollVelocity: { value: 0 },
      uTimeOfDay: { value: 0.5 },
      uSunDir: { value: new Float32Array([0.2, 0.85, 0.5]) },
      uAlbedoTex: { value: this.tileManager.atlasTexture },
      uDepthTex: { value: this.analyzer.depthTexture },
      uMaskTex: { value: this.analyzer.maskTexture },
      uFlowTex: { value: this.analyzer.flowTexture },
    };

    // Core interaction, camera, sky, kinematics & audio controllers
    this.kinematics = new KinematicsEngine();
    if (initialProgressParam !== null) {
      const parsed = Number(initialProgressParam);
      if (Number.isFinite(parsed)) {
        const clamped = Math.max(0, Math.min(1, parsed));
        this.kinematics.progress = clamped;
        this.kinematics.targetProgress = clamped;
        this.kinematics.autoCruise = false;
      }
    }
    this.wheelArbitrator = new WheelArbitrator();
    this.entropyTracker = new KineticEntropyTracker();
    this.cameraRig = new CameraRig6DOF(this.viewportW / Math.max(1, this.viewportH));
    this.world3D = new SongLandscape3DWorld(
      this.viewportW / Math.max(1, this.viewportH),
      this.governor.isSoftwareGl,
      this.kinematics.progress,
      this.graph.getPreferredFloatType()
    );
    this.skyLight = new SkyLightController(this.container);
    this.touchRouter = new SemanticTouchRouter();
    this.keepsakeExporter = new KeepsakeExporter();
    this.soundscape = new SongSoundscapeEngine();

    // MRT HDR scene buffer (Slot 0: linear RGB color, Slot 1: linear depth + relief normal)
    this.sceneMrt = new THREE.WebGLRenderTarget(physW, physH, {
      count: 2,
      type: this.graph.getPreferredFloatType(),
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
    });

    this.compositeTarget = new THREE.WebGLRenderTarget(physW, physH, {
      type: this.graph.getPreferredFloatType(),
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    });

    this.dofTempTarget = new THREE.WebGLRenderTarget(physW, physH, {
      type: this.graph.getPreferredFloatType(),
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    });

    // Pack authentic night hearth anchors
    const hearths = IN_SITU_ANCHORS.filter((a) => a.kind === 'hearth');
    for (let i = 0; i < 5; i++) {
      const h = hearths[i] ?? { u: 0.46, v: 0.52, radius: 0.015 };
      this.hearthUniforms.push(new THREE.Vector4(h.u, h.v, h.radius, 0));
    }

    // Round 10 Merged Master Composite Pass
    this.masterCompositeMat = this.graph.createFullscreenMaterial(masterCompositeFrag, {
      uSceneTex: { value: this.sceneMrt.textures[0] },
      uDepthNormalTex: { value: this.sceneMrt.textures[1] },
      uMaskTex: { value: this.analyzer.maskTexture },
      uDepthTex: { value: this.analyzer.depthTexture },
      uTensorTex: { value: this.tensorPass.tensorTexture },
      uLicInkTex: { value: this.tensorPass.licInkTexture },
      uMistField: { value: this.fluid.mistTexture },
      uInkField: { value: this.fluid.inkTexture },
      uScrollUvWindow: { value: this.uScrollUvWindow },
      uResolution: { value: this.uResolutionVec },
      uTime: { value: 0 },
      uTimeOfDay: { value: this.skyLight.timeOfDay },
      uSunDir: { value: this.uSunDirVec },
      uOklabShift: { value: this.uOklabShiftVec },
      uCloudContrast: { value: 0.1 },
      uTyndallStrength: { value: 0.05 },
      uNightLamp: { value: 0.0 },
      uWeatherMoisture: { value: this.skyLight.weatherMoisture },
      uPigmentState: { value: 1.0 },
      uWashWaveFront: { value: 1.0 },
      uBrushPeelActive: { value: 0.0 },
      uEntropy: { value: 0.0 },
      uStillnessFactor: { value: 0.0 },
      uDiveFactor: { value: 0.0 },
      uMountainPulse: { value: this.uMountainPulseVec },
      uHearths: { value: this.hearthUniforms },
      uIs3DWorld: { value: 1.0 },
    });

    // Round 7 Anti-Bleeding 2-pass Separable Optical DoF
    this.dofMat = this.graph.createFullscreenMaterial(separableDoFFrag, {
      uColorTex: { value: this.compositeTarget.texture },
      uDepthNormalTex: { value: this.sceneMrt.textures[1] },
      uDirection: { value: this.uDofDirVec },
      uFocusDepth: { value: 0.34 },
      uFocusDeadzone: { value: 0.06 },
      uApertureScale: { value: 0.0 },
      uMaxCoc: { value: 1.0 },
    });

    // Scene overlays & curatorial systems
    this.microWhisper = new MicroDetailWhisper(this.container);
    this.calligraphy3D = new Calligraphy3DLayer(this.fluid.velocityTexture);
    this.inkRiverNav = new InkRiverNav(this.graph, computeFull3DRidgeProfile(128));

    this.colophon = new ColophonSealSystem(
      this.container,
      () => this.collectBehaviorProfile(),
      () => {
        this.soundscape.triggerInteractiveNote(0.28, 0.25, 'silk');
      },
      (seal) => {
        const realm = getRealmForProgress(this.kinematics.progress);
        void this.keepsakeExporter.exportKeepsake(this.canvas, realm, seal, () => {
          this.renderSingleFrame(0.016);
        });
      }
    );

    this.hud = new CalligraphicHUD(this.container, {
      onSelectTime: (id) => {
        this.skyLight.setTimePreset(id);
        this.kinematics.markUserActivity();
        this.soundscape.triggerInteractiveNote(0.25, 0.85, 'sky');
      },
      onSelectWeather: (id) => {
        this.skyLight.setWeatherPreset(id);
        this.kinematics.markUserActivity();
        this.soundscape.triggerInteractiveNote(0.42, 0.15, 'water');
      },
      onToggleCruise: () => {
        return this.kinematics.toggleAutoCruise();
      },
      onToggleBrushBone: () => {
        this.brushBoneActive = !this.brushBoneActive;
        this.kinematics.markUserActivity();
        return this.brushBoneActive;
      },
      onCyclePigmentPeel: () => {
        this.pigmentStageIdx = (this.pigmentStageIdx + 1) % PIGMENT_STAGES.length;
        this.targetPigmentState = PIGMENT_STAGES[this.pigmentStageIdx].value;
        this.washWaveFront = 0.0;
        this.kinematics.markUserActivity();
        this.soundscape.triggerInteractiveNote(0.55, 0.5, 'mountain');
        return PIGMENT_STAGES[this.pigmentStageIdx].label;
      },
      onToggleAudio: async () => {
        this.kinematics.markUserActivity();
        return this.soundscape.toggle();
      },
      onOpenRemount: () => {
        this.kinematics.markUserActivity();
        this.remounter.openPicker();
      },
      onTogglePureView: () => {
        this.soundscape.triggerInteractiveNote(0.18, 0.88, 'silk');
      },
    });
    this.hud.setActiveTime(this.skyLight.getActiveCircadianId());

    // Round 3 One-Stroke Opening Ceremony
    this.intro = new OneStrokeIntro(
      this.graph,
      this.container,
      computeOpening3DRidgePoints(24),
      this.reducedMotion,
      skipIntro,
      () => {
        this.cameraRig.triggerOpeningBreathPush();
        this.hud.setVisible(true);
      }
    );
    this.hud.setVisible(this.intro.isActive());

    // Round 3 Local Ultra-HD Scroll Remounter
    this.remounter = new LocalScrollRemounter(this.container, async (file) => {
      const { aspect } = await this.tileManager.remountLocalScroll(file);
      this.useCustom2DScroll = true;
      this.cameraRig.setScrollAspect(aspect);
      this.analyzer.analyze(this.tileManager.atlasTexture);
      this.inkRiverNav.setRidgeProfile(this.tileManager.extractFullRidgeProfile(128));
      this.intro.updateRidgeSpline(this.tileManager.extractOpeningRidgePoints(24));
      this.kinematics.jumpToProgress(0.04);
      if (!this.intro.isActive()) {
        this.intro.triggerOpen();
      }
    });

    // Bind ResizeObserver, WebGL context recovery & unified gesture listeners
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);
    this.unbindContextRecovery = this.governor.bindContextRecovery(
      this.canvas,
      () => {
        this.contextLost = true;
      },
      () => {
        this.contextLost = false;
        this.atlasNeedsAnalysis = true;
      }
    );

    this.bindInputListeners();
    void initCalligraphyFonts().then(() => {
      if (!this.disposed) {
        assertAncientFontsOnly(document.body, false);
      }
    });

    this.lastFrameMs = performance.now();
    this.scheduleNextFrame();
  }

  private bindInputListeners(): void {
    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('keydown', this.onKeyDown);
  }

  private readonly onPointerDown = (e: PointerEvent): void => {
    this.hud.wakeFromPureView();
    this.kinematics.markUserActivity();
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // Any gesture while in INTRO begins the ink dissolve gracefully
    if (!this.intro.isActive()) {
      this.intro.triggerOpen();
      return;
    }

    // Two-finger pinch gesture -> free Z-axis depth exploration
    if (this.activePointers.size === 2) {
      this.clearLongPress();
      const pts = Array.from(this.activePointers.values());
      this.pinchStartDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      return;
    }

    // Top 10% Sky Filament Drag ("掌中日月")
    if (this.skyLight.tryBeginSkyDrag(e.pointerId, e.clientX, e.clientY, this.viewportW, this.viewportH)) {
      return;
    }

    // Bottom 8.5% InkRiverNav silk string scrubbing ("墨川抚弦")
    const ribbonProgress = this.inkRiverNav.handlePointerDown(e.clientX, e.clientY, this.viewportW, this.viewportH);
    if (ribbonProgress !== null) {
      this.kinematics.jumpToProgress(ribbonProgress);
      this.hud.setCruiseActive(false);
      this.soundscape.triggerInteractiveNote(0.25, e.clientX / Math.max(1, this.viewportW), 'silk');
      return;
    }

    this.primaryPointerId = e.pointerId;
    this.dragStartX = e.clientX;
    this.dragStartY = e.clientY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.lastPointerTime = performance.now();
    this.pointerMovedDist = 0;
    this.isDraggingScroll = false;

    // 400ms stationary hold -> "芥子须弥" real Z-axis physical micro-dive
    this.clearLongPress();
    const ndcX = (e.clientX / Math.max(1, this.viewportW)) * 2 - 1;
    const ndcY = 1 - (e.clientY / Math.max(1, this.viewportH)) * 2;
    this.longPressTimer = window.setTimeout(() => {
      if (this.primaryPointerId === e.pointerId && this.pointerMovedDist < 6) {
        this.cameraRig.startMustardDive(ndcX, ndcY);
        const [su, sv] = this.cameraRig.screenToScrollUV(
          e.clientX / Math.max(1, this.viewportW),
          1 - e.clientY / Math.max(1, this.viewportH)
        );
        const lm = findNearestLandmark(su, sv, 1.85);
        if (lm) this.microWhisper.show(lm);
      }
    }, 400);
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    const x01 = Math.max(0, Math.min(1, e.clientX / Math.max(1, this.viewportW)));
    const y01BottomUp = Math.max(0, Math.min(1, 1 - e.clientY / Math.max(1, this.viewportH)));

    // Always feed subtle gaze tilt (+-2.5 deg parallax)
    this.cameraRig.setGazeNdc(x01 * 2 - 1, y01BottomUp * 2 - 1);

    if (this.activePointers.has(e.pointerId)) {
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    // Two-finger pinch zoom
    if (this.activePointers.size === 2) {
      const pts = Array.from(this.activePointers.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const delta = (this.pinchStartDist - dist) * 0.004;
      this.pinchStartDist = dist;
      this.cameraRig.adjustFreeZoom(delta);
      return;
    }

    // Top sky light drag
    if (this.skyLight.moveSkyDrag(e.pointerId, e.clientX, this.viewportW)) {
      this.hud.setActiveTime(this.skyLight.getActiveCircadianId());
      return;
    }

    if (!this.intro.isActive()) return;

    // Bottom InkRiverNav hover pluck / scrub
    const ribbonProgress = this.inkRiverNav.handlePointerMove(
      e.clientX,
      e.clientY,
      this.viewportW,
      this.viewportH,
      (pluckX) => {
        this.soundscape.triggerInteractiveNote(0.22, pluckX, 'silk');
      }
    );
    if (ribbonProgress !== null) {
      this.kinematics.jumpToProgress(ribbonProgress);
      return;
    }

    // 240Hz getCoalescedEvents() Capsule SDF fluid injection
    const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
    const list = events.length > 0 ? events : [e];
    let prevX = this.lastPointerX || e.clientX;
    let prevY = this.lastPointerY || e.clientY;
    for (let i = 0; i < list.length; i++) {
      const ev = list[i];
      const dx = ev.clientX - prevX;
      const dy = ev.clientY - prevY;
      const dist = Math.hypot(dx, dy);
      if (dist > 0.5) {
        const ax = prevX / Math.max(1, this.viewportW);
        const ay = 1 - prevY / Math.max(1, this.viewportH);
        const bx = ev.clientX / Math.max(1, this.viewportW);
        const by = 1 - ev.clientY / Math.max(1, this.viewportH);
        const vx = Math.max(-95, Math.min(95, dx * 2.1));
        const vy = Math.max(-95, Math.min(95, -dy * 2.1));
        const mistAmt = this.brushBoneActive ? 0.04 : 0.12;
        const inkAmt = this.brushBoneActive ? 0.65 : 0.0;
        this.fluid.enqueueCapsule(ax, ay, bx, by, vx, vy, mistAmt, inkAmt, this.brushBoneActive ? 0.052 : 0.032);
      }
      prevX = ev.clientX;
      prevY = ev.clientY;
    }

    // Check Round 9 "拂字化烟" (sweeping fast across suspended Z5 calligraphy)
    const now = performance.now();
    const dtMs = Math.max(4, now - this.lastPointerTime);
    const speed = Math.hypot(e.clientX - this.lastPointerX, e.clientY - this.lastPointerY) / dtMs;
    this.calligraphy3D.checkBrushToSmoke(x01, y01BottomUp, speed, this.elapsedTime, (sx, sy, vx, vy) => {
      this.fluid.enqueueCapsule(sx, sy, sx - 0.015, sy + 0.01, vx, vy, 0.08, 0.55, 0.042);
    });

    // Primary drag handscroll unfolding (drag right -> scroll unfolds leftward, natural handscroll feel)
    if (this.primaryPointerId === e.pointerId) {
      const dxTotal = e.clientX - this.dragStartX;
      const dyTotal = e.clientY - this.dragStartY;
      this.pointerMovedDist = Math.hypot(dxTotal, dyTotal);

      if (this.pointerMovedDist > 6 && !this.cameraRig.isDiving()) {
        this.clearLongPress();
        if (!this.isDraggingScroll) {
          this.isDraggingScroll = true;
          this.kinematics.beginDrag();
          this.hud.setCruiseActive(false);
        }
        const dxStep = e.clientX - this.lastPointerX;
        // Dragging canvas rightward brings the left part of the scroll into view (1:1 physical feel across full 23:1 scroll)
        const deltaP = (dxStep / Math.max(320, this.viewportW)) * 0.078;
        this.kinematics.dragBy(deltaP);
        this.entropyTracker.recordImpulse(Math.abs(dxStep) * 0.018, this.elapsedTime);
      }
    }

    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.lastPointerTime = now;
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    this.activePointers.delete(e.pointerId);
    this.skyLight.endSkyDrag(e.pointerId);
    this.inkRiverNav.handlePointerUp();

    if (this.primaryPointerId !== e.pointerId) return;
    this.clearLongPress();

    const wasDiving = this.cameraRig.isDiving();
    if (wasDiving) {
      this.cameraRig.stopMustardDive();
      this.microWhisper.hide();
    } else if (this.isDraggingScroll) {
      const dtSec = Math.max(0.016, (performance.now() - this.lastPointerTime) / 1000);
      const releaseVel = ((e.clientX - this.lastPointerX) / Math.max(320, this.viewportW)) * 0.078 / dtSec;
      this.kinematics.endDrag(releaseVel);
    } else if (this.pointerMovedDist < 6 && this.intro.isActive()) {
      // Short click (< 400ms, < 6px drift) -> 5-surface SemanticTouchRouter
      const x01 = Math.max(0, Math.min(1, e.clientX / Math.max(1, this.viewportW)));
      const y01BottomUp = Math.max(0, Math.min(1, 1 - e.clientY / Math.max(1, this.viewportH)));
      const [su, sv] = this.cameraRig.screenToScrollUV(x01, y01BottomUp);
      const hit = this.touchRouter.routeClick(x01, y01BottomUp, su, sv, this.kinematics.progress);
      this.dispatchSemanticHit(hit);
    }

    this.primaryPointerId = null;
    this.isDraggingScroll = false;
  };

  private dispatchSemanticHit(hit: ReturnType<SemanticTouchRouter['routeClick']>): void {
    if (hit.isColophonTail) {
      this.colophon.stampPersonalSeal(this.collectBehaviorProfile(), () => {
        this.soundscape.triggerInteractiveNote(0.28, 0.25, 'silk');
      });
      return;
    }

    if (hit.surface === 'water') {
      // 语义一：点江水 -> 3D 物理水波扩散 + 2D 波场反馈 + 古琴水韵泛音
      if (!this.useCustom2DScroll) {
        this.world3D.triggerWaterRippleAtNdc(hit.screenX01 * 2 - 1, hit.screenY01 * 2 - 1);
      }
      this.waterWave.addImpulse(hit.screenX01, hit.screenY01, 0.022, 0.62);
      this.soundscape.triggerInteractiveNote(1 - hit.screenY01, hit.screenX01, 'water');
    } else if (hit.surface === 'mountain') {
      // 语义二：点山峰 -> 沿结构张量皴法流淌 2.8s 的极淡墨青大地气脉微痕
      this.uMountainPulseVec.set(hit.scrollU, hit.scrollV, 0.0, 1.0);
      this.soundscape.triggerInteractiveNote(1 - hit.screenY01, hit.screenX01, 'mountain');
    } else if (hit.surface === 'village') {
      // 语义三：点村舍/长桥/孤舟 -> 淡炊烟或舟尾柔波 + 二字微景墨签
      if (hit.landmark?.kind === 'boat' || hit.landmark?.kind === 'bridge') {
        const wy = Math.max(0.08, hit.screenY01 - 0.03);
        if (!this.useCustom2DScroll) {
          this.world3D.triggerWaterRippleAtNdc(hit.screenX01 * 2 - 1, wy * 2 - 1);
        }
        this.waterWave.addImpulse(hit.screenX01, wy, 0.016, 0.42);
      } else {
        this.fluid.enqueueCapsule(hit.screenX01, hit.screenY01, hit.screenX01 - 0.008, hit.screenY01 + 0.04, -6, 18, 0.36, 0.0, 0.028);
      }
      if (hit.landmark) {
        this.microWhisper.show(hit.landmark, 4200);
      }
      this.soundscape.triggerInteractiveNote(1 - hit.screenY01, hit.screenX01, 'village');
    } else if (hit.surface === 'sky') {
      // 语义四：点天幕留白旋起柔云；双击唤出当前画境唐宋孤句
      this.fluid.enqueueCapsule(hit.screenX01, hit.screenY01, hit.screenX01 - 0.03, hit.screenY01 + 0.01, -24, 6, 0.34, 0.0, 0.048);
      if (hit.isDoubleClick) {
        this.calligraphy3D.summonRealmPoem(this.kinematics.progress, this.elapsedTime);
      }
      this.soundscape.triggerInteractiveNote(0.2, hit.screenX01, 'sky');
    }
  }

  private readonly onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.hud.wakeFromPureView();
    if (!this.intro.isActive()) {
      this.intro.triggerOpen();
      return;
    }

    const res = this.wheelArbitrator.arbitrate(e.deltaX, e.deltaY, e.shiftKey, e.ctrlKey);
    if (res.isZoomGesture) {
      this.cameraRig.adjustFreeZoom(res.deltaZoom);
      this.kinematics.markUserActivity();
      return;
    }

    if (Math.abs(res.deltaProgress) > 1e-6) {
      this.kinematics.nudgeProgress(res.deltaProgress, res.isIntentional);
      if (res.isIntentional) {
        this.hud.setCruiseActive(false);
        this.entropyTracker.recordImpulse(Math.abs(res.deltaProgress) * 18, this.elapsedTime);
      }
    }
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    this.hud.wakeFromPureView();
    if (!this.intro.isActive()) {
      if (e.code === 'Space' || e.code === 'Enter' || e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
        e.preventDefault();
        this.intro.triggerOpen();
      }
      return;
    }

    if (e.code === 'ArrowLeft') {
      e.preventDefault();
      // Left arrow advances further leftward down the handscroll toward tail (progress++)
      this.kinematics.nudgeProgress(0.022, true);
      this.hud.setCruiseActive(false);
    } else if (e.code === 'ArrowRight') {
      e.preventDefault();
      // Right arrow returns rightward toward scroll opening (progress--)
      this.kinematics.nudgeProgress(-0.022, true);
      this.hud.setCruiseActive(false);
    } else if (e.code === 'Space') {
      e.preventDefault();
      const on = this.kinematics.toggleAutoCruise();
      this.hud.setCruiseActive(on);
    } else if (e.code === 'Escape') {
      this.cameraRig.stopMustardDive();
      this.microWhisper.hide();
    }
  };

  private clearLongPress(): void {
    if (this.longPressTimer !== null) {
      window.clearTimeout(this.longPressTimer);
      this.longPressTimer = null;
    }
  }

  private collectBehaviorProfile(): ViewerBehaviorProfile {
    const skyBeh = this.skyLight.getBehaviorTelemetry();
    return {
      avgEntropy: this.entropyTracker.getAverageEntropy(),
      waterClicks: this.touchRouter.waterClicks,
      mountainClicks: this.touchRouter.mountainClicks,
      diveSeconds: this.diveSeconds,
      stillnessSeconds: this.stillnessSeconds,
      nightSeconds: skyBeh.nightSec,
      rainSeconds: skyBeh.rainSec,
      mistSeconds: skyBeh.mistSec,
      bonePeelSeconds: this.bonePeelSeconds,
      totalScrollTravel: this.totalScrollTravel,
    };
  }

  private applyDynamicQuality(newDpr: number, _tier: string): void {
    const profile = this.governor.getProfile();
    this.renderer.setPixelRatio(newDpr);
    this.uniforms.uDpr.value = newDpr;
    this.fluid.setJacobiSteps(profile.jacobiIterations);
    this.theater.z3Mat.uniforms.uPomSteps.value = profile.pomSteps;
    this.handleResize();
  }

  private handleResize(): void {
    const rect = this.container.getBoundingClientRect();
    this.viewportW = Math.max(2, Math.floor(rect.width || window.innerWidth));
    this.viewportH = Math.max(2, Math.floor(rect.height || window.innerHeight));
    const dpr = this.governor.getDpr();
    const physW = Math.max(2, Math.floor(this.viewportW * dpr));
    const physH = Math.max(2, Math.floor(this.viewportH * dpr));

    this.renderer.setSize(this.viewportW, this.viewportH, false);
    this.graph.resize(physW, physH);
    this.sceneMrt.setSize(physW, physH);
    this.compositeTarget.setSize(physW, physH);
    this.dofTempTarget.setSize(physW, physH);
    const nextAspect = this.viewportW / Math.max(1, this.viewportH);
    this.cameraRig.setViewportAspect(nextAspect);
    this.world3D.setViewportAspect(nextAspect);

    this.uniforms.uResolution.value[0] = physW;
    this.uniforms.uResolution.value[1] = physH;
    this.uResolutionVec.set(physW, physH);

    // Repaint synchronously after target resize so viewport switches never display a blank clear-color frame
    if (!this.contextLost && !this.disposed && this.lastFrameMs > 0) {
      this.renderSingleFrame(0.016);
    }
  }

  /** 软件 WebGL 下使用 fenceSync + 80ms 节奏护航，彻底避免无 GPU 沙盒卡死主线程 */
  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        this.frameHandle = window.setTimeout(poll, 6);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameHandle = window.setTimeout(cb, 80);
      }
    };
    this.frameHandle = window.setTimeout(poll, 6);
  }

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.governor.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameHandle = requestAnimationFrame(this.tick);
    }
  }

  private readonly tick = (): void => {
    if (this.disposed) return;
    const now = performance.now();
    const frameMs = Math.max(4, Math.min(160, now - this.lastFrameMs));
    this.lastFrameMs = now;
    const dtSec = frameMs * 0.001;

    if (!this.contextLost) {
      this.governor.recordFrame(frameMs);
      this.renderSingleFrame(dtSec);
    }

    this.scheduleNextFrame();
  };

  private renderSingleFrame(dtSec: number): void {
    this.elapsedTime += dtSec;

    const isActive = this.intro.isActive();

    // 1. Update RK4 Kinematics, Kinetic Entropy, SkyLight & 6-DOF Camera
    this.kinematics.update(dtSec, isActive, this.cameraRig.isDiving());
    const entropy = this.entropyTracker.update(dtSec, this.elapsedTime, this.kinematics.velocity);
    const sky = this.skyLight.update(dtSec);
    const camState = this.cameraRig.update(dtSec, this.elapsedTime, this.kinematics.progress, this.reducedMotion);

    // Re-run GPU auto-semantic analysis & viewport-exact skyline extraction whenever scroll tiles finish updating
    if (this.atlasNeedsAnalysis) {
      this.atlasNeedsAnalysis = false;
      this.analyzer.analyze(this.tileManager.atlasTexture);
      this.inkRiverNav.setRidgeProfile(this.tileManager.extractFullRidgeProfile(128));
      if (!isActive) {
        this.intro.updateRidgeSpline(
          this.tileManager.extractOpeningRidgePoints(24, camState.scrollWindowLeftU, camState.scrollWindowRightU)
        );
      }
    }

    // Sync behavioral metrics for Round 9 "千人千印"
    this.totalScrollTravel += Math.abs(this.kinematics.progress - this.prevProgressForTravel);
    this.prevProgressForTravel = this.kinematics.progress;
    if (camState.diveFactor > 0.35) this.diveSeconds += dtSec;
    if (this.kinematics.stillnessFactor > 0.65) this.stillnessSeconds += dtSec;
    if (this.brushBoneActive || this.currentPigmentState < 0.75) this.bonePeelSeconds += dtSec;

    // Smooth pigment wash-front & state interpolation
    this.currentPigmentState += (this.targetPigmentState - this.currentPigmentState) * (1 - Math.exp(-dtSec * 3.4));
    this.washWaveFront = Math.min(1.0, this.washWaveFront + dtSec / 1.6);

    // Advance click-mountain structure-tensor pulse
    if (this.uMountainPulseVec.w > 0.01) {
      this.uMountainPulseVec.z += dtSec;
      if (this.uMountainPulseVec.z > 2.9) {
        this.uMountainPulseVec.w = 0.0;
      }
    }

    // 2. Sync Global Uniform Bus & Tile Prefetcher
    this.uniforms.uTime.value = this.elapsedTime;
    this.uniforms.uDeltaTime.value = dtSec;
    this.uniforms.uScrollProgress.value = this.kinematics.progress;
    this.uniforms.uScrollVelocity.value = this.kinematics.velocity;
    this.uniforms.uTimeOfDay.value = this.skyLight.timeOfDay;
    this.uniforms.uSunDir.value[0] = sky.sunDir[0];
    this.uniforms.uSunDir.value[1] = sky.sunDir[1];
    this.uniforms.uSunDir.value[2] = sky.sunDir[2];

    this.tileManager.updateFrustum(this.kinematics.progress, this.kinematics.velocity, camState.diveFactor);

    // 3. Inject subtle authentic in-situ boat wakes, cliff waterfall spray & cottage hearth smoke
    const spanU = Math.max(0.01, camState.scrollWindowRightU - camState.scrollWindowLeftU);
    if (this.elapsedTime - this.lastBoatWakeTime > 0.65) {
      this.lastBoatWakeTime = this.elapsedTime;
      for (let i = 0; i < IN_SITU_ANCHORS.length; i++) {
        const a = IN_SITU_ANCHORS[i];
        if (a.u < camState.scrollWindowLeftU || a.u > camState.scrollWindowRightU) continue;
        const sx = (a.u - camState.scrollWindowLeftU) / spanU;
        if (a.kind === 'boat') {
          this.waterWave.addImpulse(sx, a.v, 0.009, 0.14);
        } else if (a.kind === 'waterfall') {
          this.fluid.enqueueCapsule(sx, a.v - 0.12, sx, a.v - 0.16, -4, 4, 0.10, 0.0, 0.022);
        } else if (a.kind === 'hearth') {
          this.fluid.enqueueCapsule(sx, a.v, sx - 0.005, a.v + 0.022, -3, 11, 0.065, 0.0, 0.016);
        }
      }
    }

    // 4. Step GPU Simulations (7-Pass BFECC Fluid + Neumann 2D Water Wave Equation)
    const aspect = this.viewportW / Math.max(1, this.viewportH);
    this.fluid.step(
      dtSec,
      this.elapsedTime,
      aspect,
      camState.scrollWindowLeftU,
      camState.scrollWindowRightU,
      this.kinematics.velocity
    );
    this.waterWave.step(camState.scrollWindowLeftU, camState.scrollWindowRightU, this.skyLight.weatherMoisture);

    // 5. Render Procedural Three.js 3D Living 《千里江山图》 World (or Remounted Local Scroll Theater) into MRT HDR Buffer
    if (!this.useCustom2DScroll) {
      const offsets = this.cameraRig.getInteractionOffsets();
      this.world3D.update({
        dtSec,
        elapsedTime: this.elapsedTime,
        scrollProgress: this.kinematics.progress,
        gazeX: offsets.gazeX,
        gazeY: offsets.gazeY,
        diveFactor: camState.diveFactor,
        diveNdcX: offsets.diveNdcX,
        diveNdcY: offsets.diveNdcY,
        zoomOffset: offsets.zoomOffset,
        timeOfDay: this.skyLight.timeOfDay,
        sunDir: sky.sunDir,
        nightLamp: sky.nightLampIntensity,
        weatherMoisture: this.skyLight.weatherMoisture,
        pigmentState: this.currentPigmentState,
        reducedMotion: this.reducedMotion,
      });

      this.world3D.renderReflection(this.renderer);

      this.renderer.setRenderTarget(this.sceneMrt);
      this.renderer.autoClear = true;
      this.renderer.clear(true, true, false);
      this.renderer.render(this.world3D.scene, this.world3D.camera);
    } else {
      this.theater.update({
        camera: this.cameraRig.camera,
        scrollLeftU: camState.scrollWindowLeftU,
        scrollRightU: camState.scrollWindowRightU,
        elapsedTime: this.elapsedTime,
        scrollVelocity: this.kinematics.velocity,
        shearWave: this.kinematics.shearWave,
        weatherMoisture: this.skyLight.weatherMoisture,
        nightLamp: sky.nightLampIntensity,
        sunDir: sky.sunDir,
        windZ2: this.fluid.windZ2,
        windZ3: this.fluid.windZ3,
        windZ4: this.fluid.windZ4,
        waveTex: this.waterWave.texture,
        fluidVelTex: this.fluid.velocityTexture,
        mistTex: this.fluid.mistTexture,
        diveFactor: camState.diveFactor,
      });

      this.renderer.setRenderTarget(this.sceneMrt);
      this.renderer.autoClear = true;
      this.renderer.clear(true, true, false);
      this.renderer.render(this.theater.mainScene, this.cameraRig.camera);
    }

    // 6. Round 8 Structure Tensor + Flow-Aligned LIC Ink-Bone Pass
    this.tensorPass.execute(this.sceneMrt.textures[0]);

    // 7. Round 10 Merged Master Composite Pass (OKLab, Kubelka-Munk, Silk SSS, Mineral BRDF, Cloud Shadows, Tyndall, Night Lamps, Filmic + IGN)
    this.uScrollUvWindow.set(camState.scrollWindowLeftU, camState.scrollWindowRightU);
    this.uSunDirVec.set(sky.sunDir[0], sky.sunDir[1], sky.sunDir[2]);
    this.uOklabShiftVec.set(sky.deltaL, sky.deltaA, sky.deltaB);

    const mc = this.masterCompositeMat.uniforms;
    mc.uSceneTex.value = this.sceneMrt.textures[0];
    mc.uDepthNormalTex.value = this.sceneMrt.textures[1];
    mc.uTensorTex.value = this.tensorPass.tensorTexture;
    mc.uLicInkTex.value = this.tensorPass.licInkTexture;
    mc.uMistField.value = this.fluid.mistTexture;
    mc.uInkField.value = this.fluid.inkTexture;
    mc.uTime.value = this.elapsedTime;
    mc.uTimeOfDay.value = this.skyLight.timeOfDay;
    mc.uCloudContrast.value = sky.cloudShadowContrast;
    mc.uTyndallStrength.value = sky.tyndallStrength;
    mc.uNightLamp.value = sky.nightLampIntensity;
    mc.uWeatherMoisture.value = this.skyLight.weatherMoisture;
    mc.uPigmentState.value = this.currentPigmentState;
    mc.uWashWaveFront.value = this.washWaveFront;
    mc.uBrushPeelActive.value = this.brushBoneActive ? 1.0 : 0.0;
    mc.uEntropy.value = entropy;
    mc.uStillnessFactor.value = this.kinematics.stillnessFactor;
    mc.uDiveFactor.value = camState.diveFactor;
    mc.uIs3DWorld.value = this.useCustom2DScroll ? 0.0 : 1.0;

    const enableDoF = this.governor.getProfile().enableDoF && camState.diveFactor > 0.04;
    const renderToIntro = !this.intro.isActive();

    if (renderToIntro || enableDoF) {
      this.graph.runFullscreenPass(this.masterCompositeMat, this.compositeTarget);
    } else {
      this.graph.runFullscreenPass(this.masterCompositeMat, null);
    }

    // 8. Round 7 Anti-Bleeding Separable Optical DoF (active smoothly during Mustard-Seed Z-dive)
    let finalTex = this.compositeTarget.texture;
    if (enableDoF) {
      const physW = this.uResolutionVec.x;
      const physH = this.uResolutionVec.y;
      this.dofMat.uniforms.uFocusDepth.value = camState.focusLinearDepth;
      this.dofMat.uniforms.uApertureScale.value = camState.diveFactor * 2.2;

      this.dofMat.uniforms.uColorTex.value = this.compositeTarget.texture;
      this.uDofDirVec.set(1 / Math.max(1, physW), 0);
      this.graph.runFullscreenPass(this.dofMat, this.dofTempTarget);

      this.dofMat.uniforms.uColorTex.value = this.dofTempTarget.texture;
      this.uDofDirVec.set(0, 1 / Math.max(1, physH));
      this.graph.runFullscreenPass(this.dofMat, renderToIntro ? this.compositeTarget : null);
      finalTex = this.compositeTarget.texture;
    }

    // 9. Round 3 Opening Ceremony Brush + Ink Dissolve OR Active Z5 3D Calligraphy + InkRiverNav
    const nightFlag = this.skyLight.isNight();
    document.body.dataset.night = nightFlag ? 'true' : 'false';
    document.body.dataset.scrollProgress = this.kinematics.progress.toFixed(3);
    document.body.dataset.timeOfDay = this.skyLight.getActiveCircadianId();
    document.body.dataset.weather = this.skyLight.activeWeatherId;
    document.body.dataset.pigment = PIGMENT_STAGES[this.pigmentStageIdx].label;

    let renderedIntro = false;
    if (renderToIntro) {
      renderedIntro = this.intro.updateAndRender(dtSec, this.elapsedTime, aspect, finalTex, null);
      if (!renderedIntro) {
        this.graph.runFullscreenPass(this.masterCompositeMat, null);
      }
    }
    if (!renderedIntro) {
      // Z5 3D spatial walk-through calligraphy overlay
      this.calligraphy3D.update({
        dtSec,
        nowSec: this.elapsedTime,
        scrollProgress: this.kinematics.progress,
        diveFactor: camState.diveFactor,
        nightMode: nightFlag ? 1.0 : 0.0,
        fluidVelTex: this.fluid.velocityTexture,
        width: this.uResolutionVec.x,
        height: this.uResolutionVec.y,
      });
      this.renderer.setRenderTarget(null);
      this.renderer.autoClear = false;
      this.renderer.render(this.calligraphy3D.scene, this.cameraRig.camera);
      this.renderer.autoClear = true;

      // Bottom WebGL "墨川抚弦" 1D standing-wave silk ribbon navigation
      this.inkRiverNav.updateAndRender(
        this.kinematics.progress,
        this.kinematics.stillnessFactor,
        nightFlag ? 1.0 : 0.0,
        this.viewportW,
        this.viewportH
      );

      // Update curatorial HUD & scroll-tail Colophon
      const realm = getRealmForProgress(this.kinematics.progress);
      this.hud.updateRealmAndStillness(realm.name, camState.mode, this.kinematics.stillnessFactor, camState.diveFactor);
      this.colophon.updateVisibility(this.kinematics.progress, camState.diveFactor);
    }

    // 10. Round 10 Zero-GC X/Z Spatial Audio Telemetry
    this.soundscape.updateSpatialTelemetry(
      this.kinematics.progress,
      camState.diveFactor,
      this.skyLight.weatherMoisture,
      this.fluid.getKineticEnergy(),
      this.skyLight.timeOfDay,
      this.kinematics.stillnessFactor
    );
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameHandle);
    clearTimeout(this.frameHandle);
    this.clearLongPress();
    this.resizeObserver.disconnect();
    this.unbindContextRecovery();

    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    this.canvas.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('keydown', this.onKeyDown);

    this.intro.dispose();
    this.hud.dispose();
    this.colophon.dispose();
    this.microWhisper.dispose();
    this.remounter.dispose();
    this.skyLight.dispose();
    this.calligraphy3D.dispose();
    this.inkRiverNav.dispose();
    this.world3D.dispose();
    this.theater.dispose();
    this.tensorPass.dispose();
    this.waterWave.dispose();
    this.fluid.dispose();
    this.analyzer.dispose();
    this.tileManager.dispose();
    this.soundscape.dispose();
    this.sceneMrt.dispose();
    this.compositeTarget.dispose();
    this.dofTempTarget.dispose();
    this.masterCompositeMat.dispose();
    this.dofMat.dispose();
    this.graph.dispose();
    this.renderer.dispose();
    this.canvas.remove();
  }
}

const root = document.getElementById('stage-root');
if (root) {
  const engine = new EngineBootstrap(root);
  window.addEventListener('beforeunload', () => engine.dispose());
}

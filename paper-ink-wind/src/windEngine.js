// Four-Layer Z-Axis & True-3D Wind Physics Controller:
// - Curl-noise main ASCII field (80+ rich directional variants) + Wet/Dry Ink + Reef SDF + Venturi
// - Living 3D Flowing ASCII Chinese Monuments (风 / 石 / 峡 / 影 / 裁) with wind flow & pointer dispersion
// - Volumetric 3D Spatial Floating Wind Glyphs across Z = -2500..+260
// - Interactive Fluid Iridescent Prism Stream Engine (controllable liquid mother-of-pearl light!)

import { CONFIG, SPLASH_GLYPHS, SEMANTIC_PRESETS, PRISM_PALETTES, SHADOW_VERSES, CORRIDOR_VERSES } from './config.js';
import { SimplexNoise, createRng } from './noise.js';
import { pickDirectionalGlyph } from './glyphCalibrator.js';
import { buildCastAsciiCells, rasterizeChineseAscii, getPrismaticBranchBirdAscii } from './asciiGlyphs.js';
import { REALM_3D_ANCHORS, MAX_REALM_INDEX } from './camera3d.js';
import { PrismFluidField } from './prismFluid.js';
import { VolumetricAsciiSculpture, InkDragon3D } from './sculpture3d.js';
import { InteractiveWarpField } from './domainWarpField.js';

const COMPASS_ARROWS = ['→', '↘', '↓', '↙', '←', '↖', '↑', '↗'];
const COMPASS_CODES = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'];
const FG_STROKE_GLYPHS = ['丿', '丶', '一', '╱', '╲', '⌒', '✧', '◦', '~'];
const SHARD_GLYPHS = ['#', '%', '╱', '╲', '│', '─', '✧', '☆', '°', '⌒', '÷', '×'];
const SPACE3D_GLYPHS = ['·', '°', '✧', '☆', '◦', '╱', '╲', '─', '│', '~', '⌒', '+', '◈'];
const WATERFALL_GLYPHS = ['║', '┃', '│', '┆', '┊', '¦', ':', '╱', '╲'];
const WATERFALL_MIST = ['°', '◦', '✧', '·', '~', '☆'];
const VORTEX_GLYPHS = ['#', '◈', '❖', '✦', '=', '⌒', '╱', '╲', '│', '─', '◦', '✧', '°', '·'];
const PETAL_GLYPHS = ['✿', '❀', '✾', '✧', '◦', '☆', '·'];
const CUSTOM_STONE_CHARS = ['岩', '峰', '礁', '峦', '崖'];
const RIBBON_COUNT = 34;
const RIBBON_TRAIL = 8;
const SHARD_COUNT = 360;
const PRISM_POOL_SIZE = 120;
const SPACE3D_PARTICLE_COUNT = 126;
const WATERFALL_COUNT = 240;
const VORTEX_NODE_COUNT = 380;
const PETAL_COUNT = 96;

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export class WindEngine {
  constructor() {
    this.noise = new SimplexNoise(CONFIG.NOISE_SEED);
    this.farNoise = new SimplexNoise(CONFIG.NOISE_SEED + 97);
    this.rng = createRng(CONFIG.NOISE_SEED + 313);

    this.width = 1440;
    this.height = 900;
    this.baseCellW = 9.4;
    this.baseCellH = 21.4;
    this.fontSizePx = 6;
    this.glyphScale = this.fontSizePx / CONFIG.LAYERS.main.fontSize;
    this.cellW = 9.4;
    this.cellH = 21.4;
    this.cellAspect = 9.4 / 21.4;
    this.thresholds = new Float32Array([0.44, 0.57, 0.71, 0.85]);

    // Z = 0 Main Grid (Pre-allocated TypedArrays)
    this.cols = 0;
    this.rows = 0;
    this.count = 0;
    this.vx = new Float32Array(0);
    this.vy = new Float32Array(0);
    this.density = new Float32Array(0);
    this.smoothDensity = new Float32Array(0);
    this.userVx = new Float32Array(0);
    this.userVy = new Float32Array(0);
    this.condenseBoost = new Float32Array(0);
    this.splashFlag = new Uint8Array(0);
    this.level = new Uint8Array(0);
    this.chars = [];

    // Z = -2 Far Atmosphere Grid
    this.farCols = 0;
    this.farRows = 0;
    this.farCellW = 6.8;
    this.farCellH = 16.5;
    this.farLevel = new Uint8Array(0);
    this.farChars = [];
    this.farDirty = true;
    this.frameCount = 0;

    // Z = +1 Foreground Dust Pool
    this.dust = [];
    this._initDustPool();

    // True 3D Volumetric Floating Wind Glyphs spanning all 4 realms in 3D space
    this.particles3D = [];
    this._init3DParticles();

    // Living Flowing 3D ASCII Chinese Monuments (风, 石, 峡, 影, 裁)
    this.gorgeHalfSpan = 260;
    this.monuments = [];
    this.rebuildMonuments();

    // Living Perched Sparrow + Branch cell offsets (so branch & sparrow also sway & react to wind!)
    this.branchOffsets = [];
    this._initBranchOffsets();

    // Interactive Ink-in-Water Iridescent Fluid Diffusion Field + lightweight tracker nodes
    this.prismFluid = new PrismFluidField(180, 112, CONFIG.NOISE_SEED + 81);
    // Interactive Q-Noise / Two-Level Nested Domain Warping + fract Iso-Contour Gold Veins + Relief Light Field
    this.warpField = new InteractiveWarpField();
    this.prismPalette = 'opal';
    this.brushMode = 'ink'; // 'ink' | 'prism' | 'stamp'
    this.prismEmissionTimer = 0;
    this.prismPulse = 0;
    this.prismCenterScreen = { x: 1080, y: 420 };
    this._lastPrismPaintX = -1;
    this._lastPrismPaintY = -1;
    this._lastPrismPaintTime = -10;
    this.prismNodes = Array.from({ length: PRISM_POOL_SIZE }, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      age: 0,
      maxAge: 2.2,
      radius: 42,
      huePhase: 0,
      intensity: 0.75,
      isUser: false,
    }));
    this._prismCursor = 0;

    // Connected 4-Chapter Shan-Shui State & Clarity-First Envelope (3.5s crisp hold -> gentle poetic drift)
    this.activeRealmIdx = 0;
    this.chapterFocusAge = 0;
    // Chapter II (idx 1): 《溪山飞瀑》 Monumental 3D Volumetric ASCII Waterfall & Interactive Hand-Parting Cascade
    this.waterfallMode = 'cascade'; // 'gentle' | 'cascade' | 'torrent'
    this.waterfallParticles = [];
    this.waterfallRings = [];
    this._wfSplashTimer = 0;
    this._initWaterfall3D();

    // Realm III (idx 2): Wind-Tunnel Sandbox (custom stones + Venturi tracer)
    this.gorgeSpeed = 1.48;
    this.tunnelTracerEnabled = true;
    this._tunnelTimer = 0;
    this.customStones = []; // up to 5 user-placed living 3D ASCII rock cairns

    // Realm IV (idx 3): True 3D Z-Buffered Normal-Lit Volumetric ASCII Sculpture + orbital nodes
    this.vortexShape = 'knot'; // 'knot' | 'mobius' | 'mountain' | 'armillary' (plus legacy aliases)
    this.vortexSpinDir = 1;
    this.vortexAngle = 0;
    this.vortexNodes = [];
    this.sculpture3D = new VolumetricAsciiSculpture(72, 18);
    this._initVortexSculpture3D();

    // Global Living 3D Articulated ASCII Ink Dragon ("游龙穿墨") & Gravity Roar Shockwave
    this.dragon3D = new InkDragon3D(36);
    this._dragonFluidTimer = 0;
    this.gravityPulse = { active: false, x: 720, y: 450, age: 0, duration: 1.45 };

    // Realm V (idx 4): 3D Lantern & Shadow-Poetry Theater
    this.lanternPos = { u: 0.54, v: 0.42 };
    this.activeVerseIdx = 0;
    this.activeVerse = SHADOW_VERSES[0];

    // Realm VI (idx 5): 3D Perspective Classical Poetry & Falling Petal Corridor
    this.poetryGathered = false;
    this.poetryGatherMix = 0;
    this.poetryStreams = [];
    this.petals3D = [];
    this._initPoetryTunnel3D();

    // Realm VII (idx 6): Interactive Seal Carving & Live Scroll Stamping
    this.sealConfig = { text: '风墨', style: 'zhu', shape: 'square' };
    this.userSeals = [];
    this.stampMode = false;
    // Multi-character staggered phrase ghosts ("投字入风")
    this.castGhosts = [];

    // Fixed Pool of Interactive Shockwave Ripples (Zero GC)
    this.ripples = Array.from({ length: 8 }, () => ({
      active: false,
      x: 0,
      y: 0,
      radius: 0,
      maxRadius: 240,
      strength: 1.0,
      life: 0,
      accent: false,
    }));
    this._rippleCursor = 0;

    // Fixed Pool of Local Double-Click Whirlpools (Zero GC)
    this.vortices = Array.from({ length: 4 }, () => ({
      active: false,
      x: 0,
      y: 0,
      spin: 1,
      age: 0,
      duration: 4.2,
      strength: 2.6,
    }));
    this._vortexCursor = 0;

    // Fixed Ring Buffer of Pointer Wind-Wake Trail Points (Zero GC)
    this.wake = Array.from({ length: 24 }, () => ({
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      life: 0,
    }));
    this._wakeHead = 0;

    // Fixed Pool of 88 Silky Calligraphic Ink-Filament Wind Ribbons (Zero GC)
    this.ribbons = Array.from({ length: RIBBON_COUNT }, (_, i) => ({
      x: 0,
      y: 0,
      tx: new Float32Array(RIBBON_TRAIL),
      ty: new Float32Array(RIBBON_TRAIL),
      count: 0,
      age: 0,
      maxAge: 2.2 + (i % 7) * 0.45,
      weight: 0.8 + (i % 5) * 0.34,
      accent: i % 11 === 0,
      speed: 0,
    }));
    this._initRibbons();

    // Fixed Pool of 340 Shatter-to-Wind Calligraphic Shards (Zero GC)
    this.shards = Array.from({ length: SHARD_COUNT }, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      hold: 0,
      age: 0,
      maxAge: 3.0,
      size: 14,
      rot: 0,
      vrot: 0,
      glyph: '╱',
      accent: false,
      isDot: false,
      prismTint: 0,
    }));
    this._shardCursor = 0;

    // Active Monumental Cast Character ASCII Sculpture ("投字入风")
    this.castGhost = {
      active: false,
      char: '',
      x: 720,
      y: 360,
      age: 0,
      duration: 1.35,
      cells: [],
    };

    // Hold-to-charge ink comet ring state
    this.chargeRing = {
      active: false,
      x: 720,
      y: 450,
      charge: 0,
    };

    // Velocity-Sensitive Living Calligraphy Brush Segments
    this.brushNodes = Array.from({ length: 120 }, () => ({
      active: false,
      x: 0,
      y: 0,
      px: 0,
      py: 0,
      width: 6,
      dry: 0,
      age: 0,
      maxAge: 2.2,
      dissolved: false,
    }));
    this._brushCursor = 0;

    // Pluggable Subsystems
    this.obstacles = null;
    this.inkPhysics = null;
    this.imprints = null;

    // Time, Breathing & Opening Curve
    this.simTime = 0;
    this.openingTime = 0;
    this.timeScale = 1.0;
    this.breathPhase = 0;
    this.scrollY = 0;
    this.scrollX = 0;
    this.scrollVelocity = 0;
    this.scrollVelocityX = 0;
    this._rainRippleTimer = 0;

    // Semantic Wind Target & Smoothed State
    this.semanticMode = 'ambient';
    this.sem = { ...SEMANTIC_PRESETS.ambient };
    this.voidOriginX = 720;
    this.voidOriginY = 450;
    this.voidWaveAge = 99;
    this.gustWaveAge = 99;

    // Pointer State
    this.pointerX = 720;
    this.pointerY = 450;
    this.pointerNormX = 0;
    this.pointerNormY = 0;
    this.idleTime = 0;

    // Telemetry
    this.avgSpeed = 0.68;
    this.dominantAngle = -0.65;
    this.compassArrow = '↗';
    this.compassCode = 'NE';
    this.blankRatio = 0.5;
    this.sheenBoost = 0;

    // Reusable scratch buffers (zero per-frame allocation)
    this._curlVec = new Float32Array(2);
    this._glyphOut = { char: ' ', level: 0 };
    this._reefOut = { mask: 1, pushX: 0, pushY: 0, topEdgeHit: 0 };
    this._venturiOut = {
      vxMult: 1,
      vyMult: 1,
      addVx: 0,
      addVy: 0,
      densityLift: 0,
      inChannel: 0,
    };
    this._imprintUV = new Float32Array(2);
    this._projScratch = { sx: 0, sy: 0, scale: 1, depth: 980, fog: 1, visible: true };
  }

  _initBranchOffsets() {
    const art = getPrismaticBranchBirdAscii();
    this.branchOffsets = art.cells.map(() => ({
      ox: 0,
      oy: 0,
      vx: 0,
      vy: 0,
    }));
  }

  _init3DParticles() {
    this.particles3D = new Array(SPACE3D_PARTICLE_COUNT);
    for (let i = 0; i < SPACE3D_PARTICLE_COUNT; i++) {
      const rIdx = i % REALM_3D_ANCHORS.length;
      const anchor = REALM_3D_ANCHORS[rIdx];
      this.particles3D[i] = {
        wx: anchor.x + (this.rng() - 0.5) * 1650,
        wy: anchor.y + (this.rng() - 0.5) * 960,
        wz: anchor.z + (this.rng() - 0.5) * 920 + (i % 7 === 0 ? 320 : 0),
        baseSize: 12 + (i % 6) * 2.6,
        ch: SPACE3D_GLYPHS[i % SPACE3D_GLYPHS.length],
        phase: this.rng() * Math.PI * 2,
        speed: 0.65 + this.rng() * 0.85,
        accent: i % 13 === 0,
        realmIdx: rIdx,
      };
    }
  }

  _initWaterfall3D() {
    this.waterfallParticles = new Array(WATERFALL_COUNT);
    for (let i = 0; i < WATERFALL_COUNT; i++) {
      const u = (this.rng() - 0.5) * 2; // -1..1 across cliff cleft
      const progress = this.rng();
      this.waterfallParticles[i] = {
        lx: u * 235,
        ly: -315 + progress * 545,
        lz: Math.cos(u * Math.PI * 0.5) * 115 + (this.rng() - 0.5) * 65,
        vx: (this.rng() - 0.5) * 18,
        vy: 165 + this.rng() * 195,
        vz: (this.rng() - 0.5) * 24,
        isMist: progress > 0.86,
        life: progress,
        ch: WATERFALL_GLYPHS[i % WATERFALL_GLYPHS.length],
        mistCh: WATERFALL_MIST[i % WATERFALL_MIST.length],
        size: 13.5 + (i % 5) * 2.2,
        prism: i % 5 === 0 ? 0.85 : 0.15,
      };
    }
    this.waterfallRings = Array.from({ length: 7 }, (_, i) => ({
      phase: i / 7,
      ox: (i - 3) * 74,
      oz: Math.sin(i * 1.4) * 58,
    }));
  }

  _initVortexSculpture3D() {
    this.vortexNodes = new Array(VORTEX_NODE_COUNT);
    for (let i = 0; i < VORTEX_NODE_COUNT; i++) {
      const frac = i / VORTEX_NODE_COUNT;
      this.vortexNodes[i] = {
        idx: i,
        frac,
        strand: i % 2,
        lx: 0,
        ly: 0,
        lz: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        ch: VORTEX_GLYPHS[i % VORTEX_GLYPHS.length],
        size: 12.5 + (i % 5) * 2.1,
        accent: i % 17 === 0,
        prism: i % 3 === 0 ? 0.9 : 0.25,
        seed: (i * 37) % 101,
      };
    }
    // Snap initial positions to helix so frame 0 is already sculpted
    this._stepVortexSculpture3D(0.016, true);
  }

  _initPoetryTunnel3D() {
    this.poetryStreams = CORRIDOR_VERSES.map((text, idx) => {
      const angle = (idx / CORRIDOR_VERSES.length) * Math.PI * 2;
      const ringR = 230 + (idx % 3) * 125;
      return {
        text,
        chars: Array.from(text),
        laneAngle: angle,
        ringR,
        lx: Math.cos(angle) * ringR * 1.42,
        ly: Math.sin(angle) * ringR * 0.62 - 65,
        lz: -420 + (idx / CORRIDOR_VERSES.length) * 860,
        speed: 44 + (idx % 4) * 14,
        phase: idx * 0.85,
        accent: idx % 4 === 0,
      };
    });

    this.petals3D = new Array(PETAL_COUNT);
    for (let i = 0; i < PETAL_COUNT; i++) {
      this.petals3D[i] = {
        lx: (this.rng() - 0.5) * 1120,
        ly: (this.rng() - 0.5) * 620,
        lz: (this.rng() - 0.5) * 880,
        vx: 16 + this.rng() * 34,
        vy: 14 + this.rng() * 26,
        vz: 26 + this.rng() * 52,
        rot: this.rng() * Math.PI * 2,
        vrot: (this.rng() - 0.5) * 2.4,
        ch: PETAL_GLYPHS[i % PETAL_GLYPHS.length],
        size: 13 + (i % 5) * 2.4,
        accent: i % 3 === 0,
        phase: this.rng() * Math.PI * 2,
      };
    }
  }

  rebuildMonuments() {
    const r0 = REALM_3D_ANCHORS[0];
    const r3 = REALM_3D_ANCHORS[MAX_REALM_INDEX];

    const specs = [
      // Chapter I 《千里江山》: Enlarged, unmistakable hero calligraphy '风' (clear-hold 3.5s -> gentle wind breath)
      { id: 'hero-wind', realmIdx: 0, char: '风', cx: r0.x - 368, cy: r0.y - 62, cz: r0.z + 28, spanW: 395, spanH: 365, cols: 38, rows: 24, fontSize: 16.0 },
      // Chapter IV 《早春云岳》: Sculptural poetic seal-meditation '印' balanced left of Guo Xi's soaring spire
      { id: 'seal-cut', realmIdx: MAX_REALM_INDEX, char: '印', cx: r3.x - 325, cy: r3.y - 72, cz: r3.z + 28, spanW: 335, spanH: 305, cols: 34, rows: 21, fontSize: 15.2 },
    ];

    this.monuments = specs.map((sp) => {
      const art = rasterizeChineseAscii(sp.char, sp.cols, sp.rows);
      const cellW = sp.spanW / art.cols;
      const cellH = sp.spanH / art.rows;
      const left = -sp.spanW * 0.5;
      const top = -sp.spanH * 0.5;

      const glyphs = art.cells.map((cell) => ({
        lx: left + (cell.c + 0.5) * cellW,
        ly: top + (cell.r + 0.5) * cellH,
        lz: cell.zRelief,
        ox: 0,
        oy: 0,
        oz: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        ch: cell.ch,
        density: cell.density,
        isEdge: cell.isEdge,
        seedHash: cell.seedHash,
        normX: cell.c / Math.max(1, art.cols - 1),
        normY: cell.r / Math.max(1, art.rows - 1),
      }));

      return {
        ...sp,
        glyphs,
      };
    });
  }

  setActiveRealm(idx) {
    const clamped = clamp(Math.round(idx), 0, MAX_REALM_INDEX);
    if (clamped !== this.activeRealmIdx) {
      this.activeRealmIdx = clamped;
      this.chapterFocusAge = 0; // Fresh 3.5s razor-sharp clarity window on every chapter arrival!
    }
  }

  refreshClarity() {
    this.chapterFocusAge = 0;
  }

  // Clear-first, then gently dissolve poetic envelope:
  // 0.0..3.5s => 1.0 (razor-sharp readability); 3.5..6.8s => smooth ease to 0.42 (soft atmospheric drift)
  getClarityFactor() {
    const holdSec = 3.5;
    const fadeSec = 3.3;
    if (this.chapterFocusAge <= holdSec) return 1.0;
    const p = clamp((this.chapterFocusAge - holdSec) / fadeSec, 0, 1);
    const smooth = p * p * (3 - 2 * p);
    return 1.0 - smooth * 0.58;
  }

  // Real-time interactive character size control supporting exact 1px .. 30px (microscopic needlepoint to bold poster!)
  setFontSizePx(px) {
    const num = Number(px);
    const nextPx = clamp(Math.round(Number.isFinite(num) ? num : 6), 1, 30);
    const scale = nextPx / CONFIG.LAYERS.main.fontSize;
    this.fontSizePx = nextPx;
    this.setGlyphScale(scale, nextPx);
    return this.fontSizePx;
  }

  // Backward-compatible scale setter (supports full 1px..30px => scale 0.0625..1.875)
  setGlyphScale(scale, exactPx = null) {
    const baseMain = CONFIG.LAYERS.main.fontSize;
    const minScale = 1 / baseMain;
    const maxScale = 30 / baseMain;
    const next = clamp(Number(scale) || 1, minScale, maxScale);
    const nextPx = exactPx !== null ? clamp(exactPx, 1, 30) : clamp(Math.round(next * baseMain * 10) / 10, 1, 30);
    if (Math.abs(next - this.glyphScale) < 0.002 && Math.abs(nextPx - this.fontSizePx) < 0.05) {
      return this.glyphScale;
    }
    this.glyphScale = next;
    this.fontSizePx = nextPx;
    const gridScale = next < 1 ? 0.74 + 0.26 * next : next;
    this.cellW = Math.max(7.2, this.baseCellW * gridScale);
    this.cellH = Math.max(13.8, this.baseCellH * gridScale);
    this.cellAspect = this.cellW / Math.max(1, this.cellH);
    const farRatio = CONFIG.LAYERS.far.fontSize / CONFIG.LAYERS.main.fontSize;
    this.farCellW = Math.max(6.8, this.cellW * farRatio);
    this.farCellH = Math.max(13.0, this.cellH * farRatio);
    this.resize(this.width, this.height);
    this.farDirty = true;
    return this.glyphScale;
  }

  getMainFontSize() {
    return this.fontSizePx;
  }

  getFarFontSize() {
    return Math.max(4, Math.round(CONFIG.LAYERS.far.fontSize * Math.max(0.45, this.glyphScale) * 10) / 10);
  }

  getFgFontSize() {
    return Math.max(8, Math.round(CONFIG.LAYERS.fg.fontSize * Math.max(0.55, this.glyphScale) * 10) / 10);
  }

  // Realm II (idx 1): Waterfall Controls
  setWaterfallMode(mode) {
    if (mode === 'gentle' || mode === 'cascade' || mode === 'torrent') {
      this.waterfallMode = mode;
      this.spawnRipple(this.width * 0.5, this.height * 0.56, 260, 1.2, true);
    }
  }

  triggerWaterfallSplash() {
    for (let i = 0; i < this.waterfallParticles.length; i++) {
      const p = this.waterfallParticles[i];
      if (p.ly > 80 || p.isMist) {
        p.vy -= 140 + this.rng() * 140;
        p.vx += (this.rng() - 0.5) * 190;
        p.vz += (this.rng() - 0.5) * 160;
      }
    }
    for (let k = 0; k < 4; k++) {
      const bx = this.width * (0.34 + k * 0.11);
      const by = this.height * (0.64 + (k % 2) * 0.04);
      this.dropPrismInk(bx, by, 1.18);
      this.stirPrismAt(bx, by, (k - 1.5) * 32, -38, 140);
    }
    this.spawnRipple(this.width * 0.5, this.height * 0.66, 360, 1.45, true);
  }

  // Realm IV (idx 3): 3D Z-Buffered Normal-Lit Volumetric ASCII Sculpture Controls
  setVortexShape(shape) {
    const valid = ['knot', 'mobius', 'mountain', 'armillary', 'helix', 'tornado', 'sphere'];
    if (valid.includes(shape)) {
      this.vortexShape = shape;
      this.sculpture3D.setShape(shape);
      this.spawnRipple(this.width * 0.5, this.height * 0.48, 320, 1.35, true);
      this.dropPrismInk(this.width * 0.5, this.height * 0.48, 1.15);
    }
  }

  reverseVortexSpin() {
    this.vortexSpinDir *= -1;
    this.sculpture3D.reverseSpin();
    this.spawnRipple(this.width * 0.5, this.height * 0.48, 260, 1.15, false);
    return this.vortexSpinDir;
  }

  pulseVortexBurst() {
    this.sculpture3D.triggerBurst(1.18);
    for (let i = 0; i < this.vortexNodes.length; i++) {
      const n = this.vortexNodes[i];
      const len = Math.hypot(n.lx, n.ly, n.lz) + 1;
      const spd = 290 + (n.seed % 180);
      n.vx += (n.lx / len) * spd;
      n.vy += (n.ly / len) * spd;
      n.vz += (n.lz / len) * spd;
    }
    this.dropPrismInk(this.width * 0.5, this.height * 0.48, 1.35);
    this.spawnRipple(this.width * 0.5, this.height * 0.48, 420, 1.6, true);
  }

  // Global Living 3D Articulated ASCII Ink Dragon ("游龙穿墨") & Dragon-Roar Gravity Pulse ("破空")
  toggleInkDragon(force = null) {
    const on = this.dragon3D.toggle(force);
    if (on) {
      this.spawnRipple(this.width * 0.52, this.height * 0.46, 360, 1.35, true);
      this.dropPrismInk(this.width * 0.52, this.height * 0.46, 1.15);
    }
    return on;
  }

  triggerDragonRoar(screenX = null, screenY = null) {
    const sx = screenX === null ? this.width * 0.5 : screenX;
    const sy = screenY === null ? this.height * 0.48 : screenY;
    this.dragon3D.triggerRoar();
    this.gravityPulse.active = true;
    this.gravityPulse.x = sx;
    this.gravityPulse.y = sy;
    this.gravityPulse.age = 0;
    this.spawnRipple(sx, sy, 460, 1.75, true);
    this.spawnVortex(sx, sy, this.vortexSpinDir, 4.4);
    this.shedSparks(sx, sy, 0, -0.25, 22, 0.55);
    // Inject a dramatic radial ring of Suminagashi marbled prism ink!
    for (let k = 0; k < 6; k++) {
      const ang = (k / 6) * Math.PI * 2 + this.simTime * 0.4;
      const rx = sx + Math.cos(ang) * 92;
      const ry = sy + Math.sin(ang) * 68;
      this.dropPrismInk(rx, ry, 1.1);
      this.stirPrismAt(rx, ry, Math.cos(ang) * 48, Math.sin(ang) * 48, 145);
    }
    if (this.activeRealmIdx === 3) {
      this.sculpture3D.triggerBurst(0.92);
    }
  }

  // Realm VI (idx 5): 3D Poetry & Petal Corridor Controls
  togglePoetryGather(force = null) {
    this.poetryGathered = force === null ? !this.poetryGathered : Boolean(force);
    this.spawnRipple(this.width * 0.5, this.height * 0.46, 320, 1.25, true);
    this.dropPrismInk(this.width * 0.5, this.height * 0.46, 1.0);
    return this.poetryGathered;
  }

  triggerPetalStorm() {
    for (let i = 0; i < this.petals3D.length; i++) {
      const pt = this.petals3D[i];
      pt.vx += 75 + this.rng() * 95;
      pt.vy += (this.rng() - 0.5) * 75;
      pt.vz += 110 + this.rng() * 90;
    }
    for (let k = 0; k < 3; k++) {
      this.dropPrismInk(this.width * (0.28 + k * 0.22), this.height * (0.36 + (k % 2) * 0.16), 1.05);
    }
    this.spawnRipple(this.width * 0.5, this.height * 0.45, 360, 1.4, true);
  }

  setGorgeOffset(gorgeWidthPx, leftOffsetY = null, rightOffsetY = null) {
    this.gorgeHalfSpan = clamp(148 + gorgeWidthPx * 0.78, 185, 365);
    this.gorgeSpeed = clamp(0.88 + (290 / Math.max(54, gorgeWidthPx)) * 0.62, 0.95, 4.2);
    const r2 = REALM_3D_ANCHORS[2];
    for (let i = 0; i < this.monuments.length; i++) {
      const m = this.monuments[i];
      if (m.id === 'stele-stone') {
        m.cx = r2.x - this.gorgeHalfSpan;
        if (leftOffsetY !== null) m.cy = r2.y - 55 + clamp(leftOffsetY, -135, 135);
      }
      if (m.id === 'stele-gorge') {
        m.cx = r2.x + this.gorgeHalfSpan;
        if (rightOffsetY !== null) m.cy = r2.y + 10 + clamp(rightOffsetY, -135, 135);
      }
    }
  }

  // Realm III (idx 2): Place a living 3D ASCII stone cairn into the wind-tunnel canyon
  addCustomStone(normX = null, normY = null) {
    const r2 = REALM_3D_ANCHORS[2];
    const idx = this.customStones.length;
    const ch = CUSTOM_STONE_CHARS[idx % CUSTOM_STONE_CHARS.length];
    const u = normX !== null ? clamp(normX, 0.14, 0.86) : 0.32 + ((idx * 0.19) % 0.42);
    const v = normY !== null ? clamp(normY, 0.2, 0.72) : 0.28 + ((idx * 0.23) % 0.34);

    const art = rasterizeChineseAscii(ch, 22, 14);
    const spanW = 148;
    const spanH = 136;
    const cellW = spanW / art.cols;
    const cellH = spanH / art.rows;
    const glyphs = art.cells.map((cell) => ({
      lx: -spanW * 0.5 + (cell.c + 0.5) * cellW,
      ly: -spanH * 0.5 + (cell.r + 0.5) * cellH,
      lz: cell.zRelief,
      ox: 0,
      oy: 0,
      oz: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      ch: cell.ch,
      density: cell.density,
      isEdge: cell.isEdge,
      seedHash: cell.seedHash,
      normX: cell.c / Math.max(1, art.cols - 1),
      normY: cell.r / Math.max(1, art.rows - 1),
    }));

    const stone = {
      id: `custom-stone-${Date.now()}-${idx}`,
      char: ch,
      nx: u,
      ny: v,
      wx: r2.x + (u - 0.5) * 920,
      wy: r2.y + (v - 0.46) * 520,
      wz: r2.z + 18 + (idx % 3) * 16,
      radiusPx: 74,
      fontSize: 13.5,
      glyphs,
    };

    if (this.customStones.length >= 5) {
      this.customStones.shift();
    }
    this.customStones.push(stone);
    this.spawnRipple(u * this.width, v * this.height, 210, 1.25, true);
    this.dropPrismInk(u * this.width, v * this.height, 0.95);
    return stone;
  }

  clearCustomStones() {
    this.customStones = [];
    this.spawnRipple(this.width * 0.5, this.height * 0.48, 280, 1.1, false);
  }

  toggleTunnelTracer(force = null) {
    this.tunnelTracerEnabled = force === null ? !this.tunnelTracerEnabled : Boolean(force);
    return this.tunnelTracerEnabled;
  }

  // Realm III: Interactive 3D Paper Lantern & Backlit Shadow Poetry
  setLanternPos(u, v) {
    this.lanternPos.u = clamp(u, 0.08, 0.92);
    this.lanternPos.v = clamp(v, 0.1, 0.9);
  }

  setShadowVerse(text) {
    const clean = String(text || '').trim().slice(0, 24);
    if (clean) {
      this.activeVerse = clean;
      this.spawnRipple(this.width * 0.62, this.height * 0.48, 240, 1.0, true);
    }
  }

  nextShadowVerse() {
    this.activeVerseIdx = (this.activeVerseIdx + 1) % SHADOW_VERSES.length;
    this.activeVerse = SHADOW_VERSES[this.activeVerseIdx];
    this.spawnRipple(this.width * 0.62, this.height * 0.48, 240, 1.0, true);
    return this.activeVerse;
  }

  // Realm IV: Interactive Custom Vermilion Seal Carver & Live Scroll Stamping
  setSealConfig(partial) {
    if (!partial) return;
    if (typeof partial.text === 'string') {
      const cleaned = partial.text.trim().slice(0, 4);
      this.sealConfig.text = cleaned || '风墨';
    }
    if (partial.style === 'zhu' || partial.style === 'bai') {
      this.sealConfig.style = partial.style;
    }
    if (partial.shape === 'square' || partial.shape === 'oval' || partial.shape === 'gourd') {
      this.sealConfig.shape = partial.shape;
    }
  }

  setStampMode(active) {
    this.stampMode = Boolean(active);
  }

  stampCustomSeal(px, py) {
    const nx = clamp(px / Math.max(1, this.width), 0.06, 0.94);
    const ny = clamp(py / Math.max(1, this.height), 0.1, 0.88);
    const seal = {
      text: this.sealConfig.text || '风墨',
      style: this.sealConfig.style,
      shape: this.sealConfig.shape,
      nx,
      ny,
      angle: (this.rng() - 0.5) * 0.09,
      seed: Math.floor(this.rng() * 9999),
      age: 0,
    };
    if (this.userSeals.length >= 12) {
      this.userSeals.shift();
    }
    this.userSeals.push(seal);
    this.spawnRipple(px, py, 190, 1.25, true);
    this.dropPrismInk(px, py, 0.72);
    return seal;
  }

  undoCustomSeal() {
    if (this.userSeals.length > 0) {
      this.userSeals.pop();
    }
  }

  clearCustomSeals() {
    this.userSeals = [];
  }

  setPrismPalette(paletteId) {
    if (PRISM_PALETTES[paletteId]) {
      this.prismPalette = paletteId;
      this.triggerPrismPulse(1.1);
    }
  }

  setBrushMode(mode) {
    this.brushMode = mode === 'prism' ? 'prism' : 'ink';
    if (this.brushMode === 'prism') {
      this.stampMode = false;
    }
  }

  // Drop a natural organic ink-in-water iridescent bloom at (px, py)
  dropPrismInk(x, y, strength = 1.05) {
    const nx = clamp(x / Math.max(1, this.width), 0.02, 0.98);
    const ny = clamp(y / Math.max(1, this.height), 0.02, 0.98);
    const phase = this.simTime * 1.15 + nx * 3.1 + ny * 2.4;
    this.prismFluid.dropInk(nx, ny, 0.048, strength, phase, (this.rng() - 0.5) * 28, (this.rng() - 0.5) * 24);
  }

  // Emit a living organic ink-in-water iridescent filament along pointer or wind motion (NEVER simple ovals!)
  paintPrismStream(x, y, dvx = 0, dvy = 0, radius = 58, intensity = 0.92, isUser = true) {
    const nx = clamp(x / Math.max(1, this.width), 0.02, 0.98);
    const ny = clamp(y / Math.max(1, this.height), 0.02, 0.98);
    const phase = this.simTime * 1.3 + this._prismCursor * 0.23;
    const radNorm = clamp(radius / Math.max(600, this.width), 0.022, 0.068);

    // Inject continuous marbled ink-in-water stroke into the real 2D fluid diffusion field!
    if (
      isUser &&
      this._lastPrismPaintX >= 0 &&
      this.simTime - this._lastPrismPaintTime < 0.14 &&
      Math.hypot(x - this._lastPrismPaintX, y - this._lastPrismPaintY) < 260
    ) {
      const pnx = clamp(this._lastPrismPaintX / Math.max(1, this.width), 0.02, 0.98);
      const pny = clamp(this._lastPrismPaintY / Math.max(1, this.height), 0.02, 0.98);
      this.prismFluid.dragStroke(pnx, pny, nx, ny, radNorm, intensity * 0.78, phase);
    } else {
      this.prismFluid.dropInk(nx, ny, radNorm, intensity * 0.85, phase, dvx * 1.8, dvy * 1.8);
    }
    if (isUser) {
      this._lastPrismPaintX = x;
      this._lastPrismPaintY = y;
      this._lastPrismPaintTime = this.simTime;
    }

    // Also update lightweight tracker pool (keeps advection physics queries & unit tests fast)
    const node = this.prismNodes[this._prismCursor];
    this._prismCursor = (this._prismCursor + 1) % this.prismNodes.length;
    node.active = true;
    node.x = x;
    node.y = y;
    node.vx = clamp(dvx * 2.4, -180, 180);
    node.vy = clamp(dvy * 2.4, -180, 180);
    node.age = 0;
    node.maxAge = isUser ? 3.2 + this.rng() * 1.5 : 2.4 + this.rng() * 1.2;
    node.radius = radius;
    node.huePhase = phase;
    node.intensity = clamp(intensity, 0.25, 1.35);
    node.isUser = isUser;

    // Subtle prismatic dew sparks along fast user light trails
    if (isUser && Math.hypot(dvx, dvy) > 8 && this.rng() < 0.35) {
      const s = this.shards[this._shardCursor];
      this._shardCursor = (this._shardCursor + 1) % this.shards.length;
      s.active = true;
      s.x = x + (this.rng() - 0.5) * 18;
      s.y = y + (this.rng() - 0.5) * 18;
      s.vx = dvx * 1.6 + (this.rng() - 0.5) * 32;
      s.vy = dvy * 1.6 + (this.rng() - 0.5) * 32;
      s.hold = 0;
      s.age = 0;
      s.maxAge = 1.4 + this.rng() * 1.0;
      s.size = 13 + this.rng() * 5;
      s.rot = (this.rng() - 0.5) * 0.8;
      s.vrot = (this.rng() - 0.5) * 1.6;
      s.glyph = ['✧', '☆', '°', '◦', '✦', '⌒'][Math.floor(this.rng() * 6)];
      s.accent = false;
      s.isDot = false;
      s.prismTint = 1.0;
    }
  }

  // Stir the real ink-in-water iridescent fluid field like pulling a stylus through Suminagashi water!
  stirPrismAt(px, py, dvx, dvy, radiusPx = 155) {
    const nx = clamp(px / Math.max(1, this.width), 0.01, 0.99);
    const ny = clamp(py / Math.max(1, this.height), 0.01, 0.99);
    this.prismFluid.swirlAt(nx, ny, dvx * 1.4, dvy * 1.4, clamp(radiusPx / Math.max(600, this.width), 0.06, 0.14));

    let stirred = false;
    for (let i = 0; i < this.prismNodes.length; i++) {
      const n = this.prismNodes[i];
      if (!n.active) continue;
      const dx = n.x - px;
      const dy = n.y - py;
      const dist = Math.hypot(dx, dy);
      if (dist < radiusPx) {
        const w = 1 - dist / radiusPx;
        n.vx += dvx * 3.8 * w;
        n.vy += dvy * 3.8 * w;
        n.intensity = Math.min(1.35, n.intensity + 0.08 * w);
        stirred = true;
      }
    }
    // Sweeping near the plum branch draws fresh marbled ink-in-water iridescent tendrils out!
    const bd = Math.hypot(px - this.prismCenterScreen.x, py - this.prismCenterScreen.y);
    if (bd < 135 && Math.hypot(dvx, dvy) > 2.2) {
      this.paintPrismStream(px, py, dvx * 1.5, dvy * 1.5, 52, 0.95, true);
      this.triggerPrismPulse(0.75);
      stirred = true;
    }
    return stirred;
  }

  // Sample real ink-in-water fluid iridescent energy & phase at any screen coordinate
  samplePrismAt(sx, sy, out) {
    const nx = sx / Math.max(1, this.width);
    const ny = sy / Math.max(1, this.height);
    this.prismFluid.sample(nx, ny, out);

    // Blend tiny local tracker fallback if fluid hasn't stepped yet
    if (out.energy < 0.05) {
      let energy = 0;
      let phaseSum = 0;
      for (let i = 0; i < this.prismNodes.length; i++) {
        const n = this.prismNodes[i];
        if (!n.active) continue;
        const dx = sx - n.x;
        const dy = sy - n.y;
        const r = n.radius * 1.15;
        if (Math.abs(dx) > r || Math.abs(dy) > r) continue;
        const d2 = dx * dx + dy * dy;
        const r2 = r * r;
        if (d2 >= r2) continue;
        const env = Math.sin(Math.min(1, n.age / n.maxAge) * Math.PI);
        const falloff = 1 - d2 / r2;
        const w = falloff * falloff * env * n.intensity;
        energy += w;
        phaseSum += n.huePhase * w;
      }
      if (energy > out.energy) {
        out.energy = Math.min(1.4, energy);
        out.phase = energy > 0.001 ? phaseSum / energy : this.simTime;
      }
    }
    return out;
  }

  // Physically blow & scatter living 3D ASCII Chinese monuments when pointer/wind sweeps across them!
  disturbMonumentsAtScreen(sx, sy, dvx, dvy, camera, radiusPx = 148) {
    if (!camera) return;
    const speed = Math.hypot(dvx, dvy);
    if (speed < 0.8) return;
    const vw = this.width;
    const vh = this.height;
    const proj = this._projScratch;

    for (let mi = 0; mi < this.monuments.length; mi++) {
      const m = this.monuments[mi];
      // Quick center visibility check
      camera.project(m.cx, m.cy, m.cz, vw, vh, proj);
      if (!proj.visible || proj.fog < 0.12) continue;
      if (Math.hypot(proj.sx - sx, proj.sy - sy) > 360 * proj.scale + radiusPx) continue;

      const glyphs = m.glyphs;
      for (let i = 0; i < glyphs.length; i++) {
        const g = glyphs[i];
        camera.project(m.cx + g.lx + g.ox, m.cy + g.ly + g.oy, m.cz + g.lz + g.oz, vw, vh, proj);
        if (!proj.visible) continue;
        const dx = proj.sx - sx;
        const dy = proj.sy - sy;
        const dist = Math.hypot(dx, dy);
        if (dist >= radiusPx) continue;
        const w = Math.pow(1 - dist / radiusPx, 1.5);
        const invScale = 1 / Math.max(0.4, proj.scale);
        const nx = dx / (dist + 1);
        const ny = dy / (dist + 1);
        // Scatter in X, Y, and subtly burst outward in Z depth!
        g.vx += (dvx * 16.5 + nx * 135) * w * invScale;
        g.vy += (dvy * 16.5 + ny * 135) * w * invScale;
        g.vz += ((g.seedHash % 2 === 0 ? 1 : -1) * 95 + speed * 4.5) * w;
      }
    }

    // Also disturb perched sparrow branch tips subtly when swept
    const art = getPrismaticBranchBirdAscii();
    const anchor = REALM_3D_ANCHORS[0];
    const baseWx = anchor.x + 285;
    const baseWy = anchor.y - 45;
    const baseWz = anchor.z + 10;
    const cellW = 11.4;
    const cellH = 20.5;
    const halfW = (art.cols * cellW) * 0.5;
    const halfH = (art.rows * cellH) * 0.5;

    for (let i = 0; i < art.cells.length; i++) {
      const cell = art.cells[i];
      const off = this.branchOffsets[i];
      const wx = baseWx - halfW + (cell.col + 0.5) * cellW + off.ox;
      const wy = baseWy - halfH + (cell.row + 0.5) * cellH + off.oy;
      const wz = baseWz + cell.zDepth;
      camera.project(wx, wy, wz, vw, vh, proj);
      if (!proj.visible) continue;
      const dx = proj.sx - sx;
      const dy = proj.sy - sy;
      const dist = Math.hypot(dx, dy);
      if (dist >= 115) continue;
      const w = (1 - dist / 115) * (cell.isBird ? 0.32 : 0.95);
      off.vx += dvx * 10.5 * w;
      off.vy += dvy * 10.5 * w;
    }
  }

  _initDustPool() {
    const count = CONFIG.LAYERS.fg.count;
    this.dust = new Array(count);
    for (let i = 0; i < count; i++) {
      const depth =
        CONFIG.LAYERS.fg.minDepth +
        this.rng() * (CONFIG.LAYERS.fg.maxDepth - CONFIG.LAYERS.fg.minDepth);
      this.dust[i] = {
        x: this.rng() * this.width,
        y: this.rng() * this.height,
        vx: 14 + this.rng() * 20,
        vy: -6 + this.rng() * 12,
        depth,
        alpha: 0.16 + this.rng() * 0.24,
        char: FG_STROKE_GLYPHS[i % FG_STROKE_GLYPHS.length],
        size: 20 + (i % 5) * 6,
        angle: (this.rng() - 0.5) * 1.4,
        vrot: (this.rng() - 0.5) * 0.55,
        accent: i % 6 === 0,
        phase: this.rng() * Math.PI * 2,
      };
    }
  }

  _initRibbons() {
    for (let i = 0; i < this.ribbons.length; i++) {
      this._respawnRibbon(this.ribbons[i], true);
    }
  }

  _respawnRibbon(rb, staggerAge = false) {
    rb.x = this.rng() * this.width;
    rb.y = this.rng() * this.height;
    rb.count = 1;
    rb.tx[0] = rb.x;
    rb.ty[0] = rb.y;
    rb.maxAge = 2.0 + this.rng() * 2.8;
    rb.age = staggerAge ? this.rng() * rb.maxAge : 0;
    rb.speed = 0;
  }

  setCalibration(cal) {
    if (!cal) return;
    this.baseCellW = cal.cellW;
    this.baseCellH = cal.cellH;
    const gridScale = this.glyphScale < 1 ? 0.72 + 0.28 * this.glyphScale : this.glyphScale;
    this.cellW = Math.max(7.2, cal.cellW * gridScale);
    this.cellH = Math.max(13.8, cal.cellH * gridScale);
    this.cellAspect = this.cellW / Math.max(1, this.cellH);
    this.thresholds = cal.thresholds;
    const farRatio = CONFIG.LAYERS.far.fontSize / CONFIG.LAYERS.main.fontSize;
    this.farCellW = Math.max(6.8, this.cellW * farRatio);
    this.farCellH = Math.max(13.0, this.cellH * farRatio);
  }

  setObstacles(obstacles) {
    this.obstacles = obstacles;
  }

  setInkPhysics(inkPhysics) {
    this.inkPhysics = inkPhysics;
    if (this.inkPhysics && this.cols > 0 && this.rows > 0) {
      this.inkPhysics.resize(this.cols, this.rows);
    }
  }

  setImprints(imprints) {
    this.imprints = imprints;
  }

  setTimeScale(scale) {
    this.timeScale = clamp(scale, 0, 1);
  }

  setSemanticMode(mode, originX = this.width * 0.5, originY = this.height * 0.5) {
    const target = SEMANTIC_PRESETS[mode] ? mode : 'ambient';
    this.semanticMode = target;
    if (target === 'void') {
      this.voidOriginX = originX;
      this.voidOriginY = originY;
      this.voidWaveAge = 0;
      this.spawnRipple(originX, originY, Math.max(this.width, this.height) * 0.65, 1.5, true);
    } else if (target === 'gust') {
      this.gustWaveAge = 0;
      this.spawnRipple(originX, originY, 320, 1.35, true);
      // Gust excites all living monuments slightly!
      for (let mi = 0; mi < this.monuments.length; mi++) {
        const glyphs = this.monuments[mi].glyphs;
        for (let i = 0; i < glyphs.length; i++) {
          glyphs[i].vx += 120 + (glyphs[i].seedHash % 70);
          glyphs[i].vy -= 38;
        }
      }
    } else if (target === 'vortex') {
      this.spawnRipple(this.width * 0.5, this.height * 0.5, 290, 1.2, true);
    } else if (target !== 'ambient') {
      this.spawnRipple(originX, originY, 220, 0.9, false);
    }
  }

  spawnRipple(x, y, maxRadius = 250, strength = 1.35, accent = false) {
    const r = this.ripples[this._rippleCursor];
    this._rippleCursor = (this._rippleCursor + 1) % this.ripples.length;
    r.active = true;
    r.x = x;
    r.y = y;
    r.radius = 12;
    r.maxRadius = maxRadius;
    r.strength = strength;
    r.life = 1.0;
    r.accent = accent;
  }

  spawnVortex(x, y, spin = 1, duration = 4.5) {
    const v = this.vortices[this._vortexCursor];
    this._vortexCursor = (this._vortexCursor + 1) % this.vortices.length;
    v.active = true;
    v.x = x;
    v.y = y;
    v.spin = spin >= 0 ? 1 : -1;
    v.age = 0;
    v.duration = duration;
    v.strength = 2.8;
    this.spawnRipple(x, y, 240, 1.45, true);
  }

  pushWakePoint(x, y, vx, vy) {
    const node = this.wake[this._wakeHead];
    this._wakeHead = (this._wakeHead + 1) % this.wake.length;
    node.x = x;
    node.y = y;
    node.vx = vx;
    node.vy = vy;
    node.life = 1.0;
  }

  clearAllInk(originX = this.width * 0.5, originY = this.height * 0.5) {
    if (this.inkPhysics) {
      this.inkPhysics.reset();
    }
    this.prismFluid.clear();
    if (this.warpField) {
      this.warpField.clearInteractive();
    }
    for (let i = 0; i < this.shards.length; i++) {
      this.shards[i].active = false;
    }
    for (let i = 0; i < this.prismNodes.length; i++) {
      if (this.prismNodes[i].isUser) this.prismNodes[i].active = false;
    }
    this.castGhost.active = false;
    this.castGhosts = [];
    this.spawnRipple(originX, originY, Math.max(this.width, this.height) * 0.72, 1.5, true);
  }

  shedSparks(px, py, dvx = 0, dvy = 0, count = 6, accentChance = 0.22) {
    for (let i = 0; i < count; i++) {
      const s = this.shards[this._shardCursor];
      this._shardCursor = (this._shardCursor + 1) % this.shards.length;
      const a = this.rng() * Math.PI * 2;
      const spd = 24 + this.rng() * 68;
      s.active = true;
      s.x = px + (this.rng() - 0.5) * 26;
      s.y = py + (this.rng() - 0.5) * 26;
      s.vx = dvx * 26 + Math.cos(a) * spd;
      s.vy = dvy * 26 + Math.sin(a) * spd;
      s.hold = 0;
      s.age = 0;
      s.maxAge = 1.4 + this.rng() * 1.4;
      s.size = 12 + this.rng() * 8;
      s.rot = (this.rng() - 0.5) * 1.4;
      s.vrot = (this.rng() - 0.5) * 2.2;
      s.glyph = SHARD_GLYPHS[Math.floor(this.rng() * SHARD_GLYPHS.length)];
      s.accent = this.rng() < accentChance;
      s.isDot = this.rng() < 0.35;
      s.prismTint = 0;
    }
  }

  // Cast 1..4 Chinese characters ("投字入风" / poetic phrase) as staggered flowing ASCII sculptures dissolving in wind
  castPhraseIntoWind(rawText, cx = this.width * 0.48, cy = this.height * 0.43) {
    const clean = String(rawText || '风').trim().replace(/\s+/g, '').slice(0, 4) || '风';
    const chars = Array.from(clean);
    if (chars.length <= 1) {
      this.castCharacterIntoWind(chars[0], cx, cy);
      return;
    }

    const n = chars.length;
    const span = Math.min(220, Math.max(150, Math.min(this.width, this.height) * 0.25));
    const stepX = Math.min(200, (this.width * 0.62) / n);
    const startX = cx - ((n - 1) * stepX) * 0.5;

    this.castGhosts = [];
    this.spawnRipple(cx, cy, 420, 1.45, true);

    for (let ci = 0; ci < n; ci++) {
      const ch = chars[ci];
      const gx = clamp(startX + ci * stepX, 160, this.width - 160);
      const gy = clamp(cy + (ci % 2 === 0 ? -24 : 24), 170, this.height - 200);
      const built = buildCastAsciiCells(ch, gx, gy, span);
        this.castGhosts.push({
        active: true,
        char: built.char,
        x: gx,
        y: gy,
        age: -ci * 0.22,
        duration: 4.8, // Hold razor-sharp clarity first, then peel poetically into the wind!
        cells: built.cells,
      });

      this.dropPrismInk(gx, gy, 0.85);
      const maxPerChar = Math.floor(240 / n);
      const step = Math.max(1, Math.floor(built.cells.length / Math.max(1, maxPerChar)));
      let spawned = 0;
      for (let i = 0; i < built.cells.length && spawned < maxPerChar; i += step) {
        const pt = built.cells[i];
        const s = this.shards[this._shardCursor];
        this._shardCursor = (this._shardCursor + 1) % this.shards.length;
        const dx = pt.x - gx;
        const dy = pt.y - gy;
        const dist = Math.hypot(dx, dy) + 1;
        s.active = true;
        s.x = pt.x;
        s.y = pt.y;
        s.vx = (dx / dist) * (16 + this.rng() * 28) + 22;
        s.vy = (dy / dist) * (16 + this.rng() * 28) - 10;
        s.hold = 2.15 + ci * 0.24 + (1 - clamp(pt.normX, 0, 1)) * 0.45;
        s.age = 0;
        s.maxAge = 2.8 + this.rng() * 1.8;
        s.size = pt.density > 0.65 ? 15 : 13;
        s.rot = (this.rng() - 0.5) * 0.5;
        s.vrot = (this.rng() - 0.5) * 1.9;
        s.glyph = pt.ch;
        s.accent = spawned % 14 === 0;
        s.isDot = false;
        s.prismTint = pt.normX > 0.55 ? 0.9 : 0.25;
        spawned++;
      }
    }
    if (this.castGhosts.length > 0) {
      const first = this.castGhosts[0];
      this.castGhost.active = true;
      this.castGhost.char = first.char;
      this.castGhost.x = first.x;
      this.castGhost.y = first.y;
      this.castGhost.age = 0;
      this.castGhost.duration = first.duration;
      this.castGhost.cells = first.cells;
    }
  }

  // Creative centerpiece: materialize any Chinese character as a crisp high-res flowing ASCII sculpture,
  // hold its razor-sharp form for ~2.4s, then peel it apart glyph-by-glyph into the live wind!
  castCharacterIntoWind(rawChar, cx = this.width * 0.48, cy = this.height * 0.44) {
    const ch = String(rawChar || '风').trim().slice(0, 1) || '风';
    const span = Math.min(390, Math.max(260, Math.min(this.width, this.height) * 0.44));
    const built = buildCastAsciiCells(ch, cx, cy, span);

    this.chapterFocusAge = 0;
    this.castGhost.active = true;
    this.castGhost.char = built.char;
    this.castGhost.x = cx;
    this.castGhost.y = cy;
    this.castGhost.age = 0;
    this.castGhost.duration = 4.4;
    this.castGhost.cells = built.cells;
    this.castGhosts = [];

    this.spawnRipple(cx, cy, 360, 1.5, true);
    this.spawnRipple(cx, cy, 230, 1.1, false);
    this.dropInkAtPixel(cx, cy, 20, 0.45, false);
    this.dropPrismInk(cx + span * 0.16, cy - span * 0.06, 0.95);

    const points = built.cells;
    const maxSpawn = Math.min(270, points.length);
    const step = Math.max(1, Math.floor(points.length / Math.max(1, maxSpawn)));
    let spawned = 0;
    for (let i = 0; i < points.length && spawned < maxSpawn; i += step) {
      const pt = points[i];
      const s = this.shards[this._shardCursor];
      this._shardCursor = (this._shardCursor + 1) % this.shards.length;
      const dx = pt.x - cx;
      const dy = pt.y - cy;
      const dist = Math.hypot(dx, dy) + 1;
      s.active = true;
      s.x = pt.x;
      s.y = pt.y;
      s.vx = (dx / dist) * (18 + this.rng() * 34) + (this.rng() - 0.32) * 28;
      s.vy = (dy / dist) * (18 + this.rng() * 34) - 10 + (this.rng() - 0.5) * 22;
      s.hold = 2.05 + (1 - clamp(pt.normX, 0, 1)) * 0.55 + this.rng() * 0.18;
      s.age = 0;
      s.maxAge = 2.8 + this.rng() * 2.1;
      s.size = pt.density > 0.65 ? 16 : 14;
      s.rot = (this.rng() - 0.5) * 0.6;
      s.vrot = (this.rng() - 0.5) * 2.1;
      s.glyph = pt.ch;
      s.accent = spawned % 15 === 0;
      s.isDot = false;
      s.prismTint = pt.normX > 0.65 ? 0.85 : 0;
      spawned++;
    }
  }

  triggerPrismPulse(strength = 1.0) {
    this.prismPulse = Math.min(1.6, Math.max(this.prismPulse, strength));
    // Launch a cascading burst of fluid opalescent light along the plum branch
    for (let i = 0; i < 6; i++) {
      const ang = -0.35 + i * 0.24;
      this.paintPrismStream(
        this.prismCenterScreen.x + (i - 2.5) * 18,
        this.prismCenterScreen.y + (i - 2.5) * 11,
        Math.cos(ang) * 48,
        Math.sin(ang) * 36 - 14,
        62,
        1.05,
        false
      );
    }
  }

  setChargeRing(active, x, y, charge = 0) {
    this.chargeRing.active = active;
    this.chargeRing.x = x;
    this.chargeRing.y = y;
    this.chargeRing.charge = clamp(charge, 0, 1);
  }

  paintBrushStroke(x, y, px, py, speedPx) {
    const seg = this.brushNodes[this._brushCursor];
    this._brushCursor = (this._brushCursor + 1) % this.brushNodes.length;
    const clampedSpd = Math.min(48, Math.max(0, speedPx));
    const nibWidth = clamp(6.8 - clampedSpd * 0.14, 1.8, 6.8);
    seg.active = true;
    seg.x = x;
    seg.y = y;
    seg.px = px;
    seg.py = py;
    seg.width = nibWidth;
    seg.dry = clamp((clampedSpd - 14) / 28, 0, 1);
    seg.age = 0;
    seg.maxAge = 2.1 + this.rng() * 0.7;
    seg.dissolved = false;
  }

  injectHorizontalScrollVelocity(deltaX) {
    this.scrollVelocityX = clamp(this.scrollVelocityX - deltaX * 0.018, -4.2, 4.2);
  }

  getWindAtPixel(px, py, outVec) {
    if (this.cols === 0 || this.rows === 0) {
      outVec[0] = 0;
      outVec[1] = 0;
      return outVec;
    }
    const c = clamp(Math.floor(px / this.cellW), 0, this.cols - 1);
    const r = clamp(Math.floor(py / this.cellH), 0, this.rows - 1);
    const idx = r * this.cols + c;
    outVec[0] = this.vx[idx];
    outVec[1] = this.vy[idx];
    return outVec;
  }

  setPointerPosition(x, y, isMoving = false) {
    this.pointerX = x;
    this.pointerY = y;
    this.pointerNormX = (x / Math.max(1, this.width) - 0.5) * 2;
    this.pointerNormY = (y / Math.max(1, this.height) - 0.5) * 2;
    if (this.warpField) {
      this.warpField.setPointerLight(x / Math.max(1, this.width), y / Math.max(1, this.height), isMoving);
    }
    if (isMoving) {
      this.idleTime = 0;
    }
  }

  toggleGoldVein(force = null) {
    return this.warpField ? this.warpField.toggleGoldVein(force) : false;
  }

  toggleReliefLight(force = null) {
    return this.warpField ? this.warpField.toggleReliefLight(force) : false;
  }

  injectWarpSwirl(px, py, dvx, dvy, strength = 0.85, spin = 0) {
    if (!this.warpField) return;
    const w = Math.max(1, this.width);
    const h = Math.max(1, this.height);
    this.warpField.injectWarpSwirl(px / w, py / h, dvx / 36, dvy / 36, strength, spin);
  }

  spawnReliefRipple(px, py, strength = 1.0) {
    if (!this.warpField) return;
    const w = Math.max(1, this.width);
    const h = Math.max(1, this.height);
    this.warpField.spawnReliefRipple(px / w, py / h, strength);
  }

  injectScrollVelocity(deltaY) {
    this.scrollVelocity = clamp(this.scrollVelocity + deltaY * 0.015, -4.0, 4.0);
  }

  injectPointerImpulse(px, py, dvx, dvy, radiusPx = 156) {
    if (this.cols === 0 || this.rows === 0) return;
    const minC = Math.max(0, Math.floor((px - radiusPx) / this.cellW));
    const maxC = Math.min(this.cols - 1, Math.ceil((px + radiusPx) / this.cellW));
    const minR = Math.max(0, Math.floor((py - radiusPx) / this.cellH));
    const maxR = Math.min(this.rows - 1, Math.ceil((py + radiusPx) / this.cellH));
    const invR = 1 / radiusPx;
    const speedMag = Math.hypot(dvx, dvy);

    if (speedMag > 0.35) {
      this.pushWakePoint(px, py, dvx, dvy);
    }

    for (let r = minR; r <= maxR; r++) {
      const cy = (r + 0.5) * this.cellH;
      const dy = cy - py;
      const rowOff = r * this.cols;
      for (let c = minC; c <= maxC; c++) {
        const cx = (c + 0.5) * this.cellW;
        const dx = cx - px;
        const dist = Math.hypot(dx, dy) * invR;
        if (dist >= 1.0) continue;
        const w = (1 - dist) * (1 - dist);
        const idx = rowOff + c;
        const perpX = -dy * invR * 0.28 * speedMag;
        const perpY = dx * invR * 0.28 * speedMag;
        this.userVx[idx] = clamp(this.userVx[idx] + (dvx * 1.35 + perpX) * w, -5.5, 5.5);
        this.userVy[idx] = clamp(this.userVy[idx] + (dvy * 1.35 + perpY) * w, -5.5, 5.5);
        this.condenseBoost[idx] = Math.min(0.65, this.condenseBoost[idx] + w * Math.min(0.45, speedMag * 0.14));
      }
    }
  }

  dropInkAtPixel(px, py, radiusPx = 18, strength = 0.9, withRipple = true) {
    if (!this.inkPhysics || this.cols === 0 || this.rows === 0) return;
    const col = px / this.cellW;
    const row = py / this.cellH;
    const radiusCells = Math.max(0.95, radiusPx / this.cellH);
    this.inkPhysics.dropInk(col, row, radiusCells, strength, this.cellAspect);

    if (withRipple) {
      this.spawnRipple(px, py, 165, 1.15, false);
    }

    const outerR = radiusPx * 1.75;
    const minC = Math.max(0, Math.floor((px - outerR) / this.cellW));
    const maxC = Math.min(this.cols - 1, Math.ceil((px + outerR) / this.cellW));
    const minR = Math.max(0, Math.floor((py - outerR) / this.cellH));
    const maxR = Math.min(this.rows - 1, Math.ceil((py + outerR) / this.cellH));
    for (let r = minR; r <= maxR; r++) {
      const cy = (r + 0.5) * this.cellH;
      const dy = cy - py;
      const rowOff = r * this.cols;
      for (let c = minC; c <= maxC; c++) {
        const cx = (c + 0.5) * this.cellW;
        const dx = cx - px;
        const d = Math.hypot(dx, dy);
        if (d < 2 || d > outerR) continue;
        const w = (1 - d / outerR) * 0.9;
        const idx = rowOff + c;
        this.userVx[idx] = clamp(this.userVx[idx] + (dx / d) * w, -5.0, 5.0);
        this.userVy[idx] = clamp(this.userVy[idx] + (dy / d) * w, -5.0, 5.0);
      }
    }
  }

  injectTitleCondense(left, top, width, height) {
    if (this.cols === 0 || this.rows === 0) return;
    const cx = left + width * 0.5;
    const cy = top + height * 0.5;
    const pad = 48;
    const minC = Math.max(0, Math.floor((left - pad) / this.cellW));
    const maxC = Math.min(this.cols - 1, Math.ceil((left + width + pad) / this.cellW));
    const minR = Math.max(0, Math.floor((top - pad) / this.cellH));
    const maxR = Math.min(this.rows - 1, Math.ceil((top + height + pad) / this.cellH));

    for (let r = minR; r <= maxR; r++) {
      const py = (r + 0.5) * this.cellH;
      const rowOff = r * this.cols;
      for (let c = minC; c <= maxC; c++) {
        const px = (c + 0.5) * this.cellW;
        const dx = cx - px;
        const dy = cy - py;
        const d = Math.hypot(dx, dy) + 1;
        const idx = rowOff + c;
        this.userVx[idx] = clamp(this.userVx[idx] + (dx / d) * 1.25, -4.0, 4.0);
        this.userVy[idx] = clamp(this.userVy[idx] + (dy / d) * 1.25, -4.0, 4.0);
        this.condenseBoost[idx] = Math.min(0.68, this.condenseBoost[idx] + 0.45);
      }
    }
  }

  injectSelectionRipple(left, top, width, height) {
    if (this.cols === 0 || this.rows === 0) return;
    const cx = left + width * 0.5;
    const cy = top + height * 0.5;
    this.spawnRipple(cx, cy, Math.max(width, 140), 0.85, false);
  }

  resize(width, height) {
    this.width = Math.max(320, width);
    this.height = Math.max(320, height);

    const cols = Math.max(24, Math.ceil(this.width / this.cellW));
    const rows = Math.max(16, Math.ceil(this.height / this.cellH));

    if (cols !== this.cols || rows !== this.rows) {
      this.cols = cols;
      this.rows = rows;
      this.count = cols * rows;
      this.vx = new Float32Array(this.count);
      this.vy = new Float32Array(this.count);
      this.density = new Float32Array(this.count);
      this.smoothDensity = new Float32Array(this.count);
      this.userVx = new Float32Array(this.count);
      this.userVy = new Float32Array(this.count);
      this.condenseBoost = new Float32Array(this.count);
      this.splashFlag = new Uint8Array(this.count);
      this.level = new Uint8Array(this.count);
      this.chars = new Array(this.count).fill(' ');

      if (this.inkPhysics) {
        this.inkPhysics.resize(cols, rows);
      }
    }

    const farCols = Math.max(32, Math.ceil(this.width / this.farCellW));
    const farRows = Math.max(20, Math.ceil(this.height / this.farCellH));
    if (farCols !== this.farCols || farRows !== this.farRows) {
      this.farCols = farCols;
      this.farRows = farRows;
      const farCount = farCols * farRows;
      this.farLevel = new Uint8Array(farCount);
      this.farChars = new Array(farCount).fill(' ');
      this.farDirty = true;
    }

    for (let i = 0; i < this.dust.length; i++) {
      this.dust[i].x = this.dust[i].x % this.width;
      this.dust[i].y = this.dust[i].y % this.height;
    }
    this._initRibbons();
  }

  step(rawDt, scrollY = 0, scrollX = 0) {
    this.scrollY = scrollY;
    this.scrollX = scrollX;
    this.frameCount++;
    const dt = rawDt * this.timeScale;
    this.idleTime += rawDt;

    if (dt <= 0.00001) {
      return;
    }

    this.simTime += dt;
    this.chapterFocusAge += dt;
    this.openingTime = Math.min(CONFIG.OPENING_DURATION, this.openingTime + dt);

    const target = SEMANTIC_PRESETS[this.semanticMode] || SEMANTIC_PRESETS.ambient;
    const sl = 1 - Math.pow(1 - CONFIG.SEMANTIC_LERP * 1.4, Math.max(0.5, dt * 60));
    this.sem.speedScale = lerp(this.sem.speedScale, target.speedScale, sl);
    this.sem.biasVx = lerp(this.sem.biasVx, target.biasVx, sl);
    this.sem.biasVy = lerp(this.sem.biasVy, target.biasVy, sl);
    this.sem.curlScale = lerp(this.sem.curlScale, target.curlScale, sl);
    this.sem.densityOffset = lerp(this.sem.densityOffset, target.densityOffset, sl);
    this.sem.breathGain = lerp(this.sem.breathGain, target.breathGain, sl);
    this.sem.damping = lerp(this.sem.damping, target.damping, sl);
    this.sem.vortexStrength = lerp(this.sem.vortexStrength, target.vortexStrength, sl);
    this.sem.rainMode = lerp(this.sem.rainMode, target.rainMode, sl);
    this.sem.voidWave = lerp(this.sem.voidWave, target.voidWave, sl);

    for (let i = 0; i < this.ripples.length; i++) {
      const rp = this.ripples[i];
      if (!rp.active) continue;
      rp.radius += dt * 310;
      rp.life = Math.max(0, 1 - rp.radius / rp.maxRadius);
      if (rp.life <= 0.005) rp.active = false;
    }

    for (let i = 0; i < this.vortices.length; i++) {
      const vt = this.vortices[i];
      if (!vt.active) continue;
      vt.age += dt;
      if (vt.age >= vt.duration) vt.active = false;
    }

    for (let i = 0; i < this.wake.length; i++) {
      const wk = this.wake[i];
      if (wk.life <= 0) continue;
      wk.life = Math.max(0, wk.life - dt * 2.5);
    }

    if (this.sem.rainMode > 0.55) {
      this._rainRippleTimer += dt;
      if (this._rainRippleTimer > 0.42) {
        this._rainRippleTimer = 0;
        this.spawnRipple(
          this.width * (0.12 + this.rng() * 0.76),
          this.height * (0.18 + this.rng() * 0.68),
          125,
          0.72,
          false
        );
      }
    }

    this.scrollVelocity *= Math.exp(-dt * 4.0);
    this.scrollVelocityX *= Math.exp(-dt * 4.2);
    this.prismPulse *= Math.exp(-dt * 2.2);

    for (let i = 0; i < this.brushNodes.length; i++) {
      const bn = this.brushNodes[i];
      if (!bn.active) continue;
      bn.age += dt;
      if (!bn.dissolved && bn.age > 0.72) {
        bn.dissolved = true;
        this.shedSparks(bn.x, bn.y, 0.35, -0.15, 2, 0.14);
      }
      if (bn.age >= bn.maxAge) {
        bn.active = false;
      }
    }

    if (this.imprints) {
      this.imprints.step(dt);
    }
    this.voidWaveAge += dt;
    this.gustWaveAge += dt;

    if (this.sem.voidWave > 0.25 && this.inkPhysics) {
      const vCol = this.voidOriginX / this.cellW;
      const vRow = this.voidOriginY / this.cellH;
      const waveRadiusCells = (this.voidWaveAge * 380 + 56) / this.cellH;
      this.inkPhysics.clearInk(vCol, vRow, waveRadiusCells, this.cellAspect);
    }

    if (this.inkPhysics) {
      this.inkPhysics.step(dt, this.vx, this.vy, this.userVx, this.userVy, this.cellAspect);
    }

    this._stepMainGrid(dt);

    if (this.frameCount % CONFIG.LAYERS.far.updateSkip === 1 || this.openingTime < CONFIG.OPENING_DURATION) {
      this._stepFarGrid();
    }

    this._stepLivingMonuments(dt);
    this._step3DParticles(dt);
    this._stepWaterfall3D(dt);
    this._stepVortexSculpture3D(dt);
    this._stepInkDragon3D(dt);
    this._stepPoetryTunnel3D(dt);
    this._stepPrismStreams(dt);
    this._stepRibbons(dt);
    this._stepShards(dt);
    this._stepForegroundDust(dt);
  }

  _stepInkDragon3D(dt) {
    const ptrLocalX = (this.pointerX - this.width * 0.5) * 0.96;
    const ptrLocalY = (this.pointerY - this.height * 0.5) * 0.96;
    this.sculpture3D.step(dt, ptrLocalX, ptrLocalY, this.activeRealmIdx === 3);
    this.dragon3D.step(dt, ptrLocalX, ptrLocalY, this.idleTime < 4.0);

    if (this.gravityPulse.active) {
      this.gravityPulse.age += dt;
      if (this.gravityPulse.age >= this.gravityPulse.duration) {
        this.gravityPulse.active = false;
      }
    }

    // Soaring cranes leave a whisper-light marbled Suminagashi prism trail along their slipstream in Chapter III (富春山居)
    if (this.dragon3D.enabled && this.activeRealmIdx === 2) {
      this._dragonFluidTimer += dt;
      if (this._dragonFluidTimer > 0.32) {
        this._dragonFluidTimer = 0;
        const tailIdx = 10;
        const nx = clamp(0.5 + this.dragon3D.segX[tailIdx] / Math.max(640, this.width), 0.08, 0.92);
        const ny = clamp(0.5 + this.dragon3D.segY[tailIdx] / Math.max(420, this.height), 0.14, 0.82);
        const dvx = clamp(this.dragon3D.headVx * 0.06, -18, 18);
        const dvy = clamp(this.dragon3D.headVy * 0.06, -14, 14);
        this.prismFluid.dropInk(nx, ny, 0.016, 0.32, this.simTime * 1.25, dvx, dvy);
      }
    }
  }

  _stepWaterfall3D(dt) {
    const modeMul = this.waterfallMode === 'gentle' ? 0.58 : this.waterfallMode === 'torrent' ? 1.55 : 1.0;
    const gravity = 310 * modeMul;
    const ptrLocalX = (this.pointerX - this.width * 0.5) * 0.95;
    const ptrLocalY = (this.pointerY - this.height * 0.5) * 0.95;
    const interactive = this.activeRealmIdx === 1;

    for (let i = 0; i < this.waterfallParticles.length; i++) {
      const p = this.waterfallParticles[i];
      if (!p.isMist) {
        p.vy += gravity * dt;
        p.lx += p.vx * dt;
        p.ly += p.vy * dt;
        p.lz += p.vz * dt;

        // Interactive 3D Hand-Parting Umbrella: cursor splits the falling ASCII cascade physically!
        if (interactive) {
          const dx = p.lx - ptrLocalX;
          const dy = p.ly - ptrLocalY;
          const dist = Math.hypot(dx, dy);
          if (dist < 118) {
            const w = 1 - dist / 118;
            const pushSign = dx >= 0 ? 1 : -1;
            p.vx += (pushSign * 360 + dx * 2.4) * w * dt * 6.5;
            p.vy *= 1 - 0.16 * w;
            p.vz += (pushSign * 140) * w * dt * 4.0;
          }
        }

        // Hit the mist basin at ly > 235 -> rebound as iridescent mist spray!
        if (p.ly > 235) {
          p.isMist = true;
          p.ly = 235;
          p.vy = -(56 + this.rng() * 120) * modeMul;
          p.vx = (p.lx > 0 ? 1 : -1) * (38 + this.rng() * 102) + (this.rng() - 0.5) * 86;
          p.vz = (this.rng() - 0.5) * 140;
          p.life = 1.0;
        }
      } else {
        p.life -= dt * 1.15;
        p.vy += 120 * dt;
        p.lx += p.vx * dt;
        p.ly += p.vy * dt;
        p.lz += p.vz * dt;
        p.vx *= Math.exp(-dt * 1.8);
        if (p.life <= 0 || p.ly > 275) {
          const u = (this.rng() - 0.5) * 2;
          p.isMist = false;
          p.lx = u * 285;
          p.ly = -315 - this.rng() * 28;
          p.lz = Math.cos(u * Math.PI * 0.5) * 115 + (this.rng() - 0.5) * 60;
          p.vx = u * 16 + (this.rng() - 0.5) * 20;
          p.vy = (145 + this.rng() * 125) * modeMul;
          p.vz = (this.rng() - 0.5) * 20;
          p.life = 1.0;
        }
      }
    }

    for (let i = 0; i < this.waterfallRings.length; i++) {
      this.waterfallRings[i].phase = (this.waterfallRings[i].phase + dt * 0.42 * modeMul) % 1;
    }

    // Subtle iridescent waterfall mist bloom into the live ink-in-water fluid field
    if (interactive) {
      this._wfSplashTimer += dt;
      if (this._wfSplashTimer > 0.22) {
        this._wfSplashTimer = 0;
        const bx = 0.5 + (this.rng() - 0.5) * 0.32;
        this.prismFluid.dropInk(bx, 0.72, 0.032, 0.65 * modeMul, this.simTime * 1.3 + bx * 4, (bx - 0.5) * 32, -14);
      }
    }
  }

  _stepVortexSculpture3D(dt, snap = false) {
    const spinSpeed = (this.vortexShape === 'tornado' ? 1.55 : this.vortexShape === 'sphere' ? 0.72 : 1.05) * this.vortexSpinDir;
    this.vortexAngle += dt * spinSpeed;
    const ang0 = this.vortexAngle;
    const t = this.simTime;
    const interactive = this.activeRealmIdx === 3;
    const ptrLocalX = (this.pointerX - this.width * 0.5) * 0.88;
    const ptrLocalY = (this.pointerY - this.height * 0.5) * 0.88;
    const stiffness = 16.5;
    const damping = 4.4;

    for (let i = 0; i < this.vortexNodes.length; i++) {
      const n = this.vortexNodes[i];
      const f = n.frac; // 0..1
      let tx = 0;
      let ty = 0;
      let tz = 0;

      if (this.vortexShape === 'helix') {
        // Twin Taiji Double-Helix ascending through 3D space with luminous cross-bridges
        const turns = f * Math.PI * 6.5 + ang0 + (n.strand ? Math.PI : 0);
        const isBridge = i % 11 === 0;
        const rad = isBridge ? (Math.sin(f * 31) * 165) : (168 + Math.sin(f * Math.PI) * 58);
        tx = Math.cos(turns) * rad;
        ty = (f - 0.5) * 470;
        tz = Math.sin(turns) * rad;
      } else if (this.vortexShape === 'tornado') {
        // Swirling Ink-Tornado Funnel narrowing at base and flaring overhead
        const h = f;
        const rad = 42 + Math.pow(h, 1.35) * 265 + Math.sin(t * 2.2 + f * 12) * 14;
        const theta = f * Math.PI * 11 + ang0 * (1.8 - h * 0.7) + (n.strand ? Math.PI : 0);
        tx = Math.cos(theta) * rad;
        ty = (0.5 - h) * 460;
        tz = Math.sin(theta) * rad;
      } else {
        // Ancient Chinese Armillary Celestial Sphere (浑天星仪) with 3 intersecting gimbal rings + star core
        const ringIdx = i % 3;
        const theta = f * Math.PI * 2 * 3 + ang0 * (ringIdx === 0 ? 1 : ringIdx === 1 ? -0.85 : 0.6);
        const rBase = ringIdx === 0 ? 235 : ringIdx === 1 ? 185 : 132;
        if (ringIdx === 0) {
          tx = Math.cos(theta) * rBase;
          ty = Math.sin(theta) * rBase * 0.34;
          tz = Math.sin(theta) * rBase * 0.94;
        } else if (ringIdx === 1) {
          tx = Math.cos(theta) * rBase * 0.65;
          ty = Math.sin(theta) * rBase;
          tz = Math.cos(theta) * rBase * 0.75;
        } else {
          tx = Math.sin(theta) * rBase;
          ty = Math.cos(theta) * rBase * 0.85;
          tz = Math.cos(theta * 2) * rBase * 0.55;
        }
      }

      if (snap) {
        n.lx = tx;
        n.ly = ty;
        n.lz = tz;
        n.vx = 0;
        n.vy = 0;
        n.vz = 0;
        continue;
      }

      // Live 3D gravitational cursor warp inside Realm IV
      if (interactive) {
        const dx = n.lx - ptrLocalX;
        const dy = n.ly - ptrLocalY;
        const d = Math.hypot(dx, dy);
        if (d < 175) {
          const w = 1 - d / 175;
          n.vx += (-dy / (d + 12)) * 280 * w * dt;
          n.vy += (dx / (d + 12)) * 280 * w * dt;
          n.vz += 140 * w * dt;
        }
      }

      n.vx += ((tx - n.lx) * stiffness - n.vx * damping) * dt;
      n.vy += ((ty - n.ly) * stiffness - n.vy * damping) * dt;
      n.vz += ((tz - n.lz) * stiffness - n.vz * damping) * dt;
      n.lx += n.vx * dt;
      n.ly += n.vy * dt;
      n.lz += n.vz * dt;
    }

    // Subtle spiraling iridescent prism pulse inside the vortex core
    if (interactive && this.frameCount % 14 === 0) {
      const a = this.vortexAngle * 1.4;
      const nx = clamp(0.5 + Math.cos(a) * 0.14, 0.15, 0.85);
      const ny = clamp(0.48 + Math.sin(a * 0.7) * 0.16, 0.15, 0.85);
      this.prismFluid.dropInk(nx, ny, 0.03, 0.52, this.simTime * 1.5, -Math.sin(a) * 18, Math.cos(a) * 12);
    }
  }

  _stepPoetryTunnel3D(dt) {
    const targetGather = this.poetryGathered ? 1 : 0;
    this.poetryGatherMix += (targetGather - this.poetryGatherMix) * (1 - Math.exp(-dt * 4.5));
    const t = this.simTime;

    for (let i = 0; i < this.poetryStreams.length; i++) {
      const ps = this.poetryStreams[i];
      if (!this.poetryGathered) {
        ps.lz += ps.speed * dt;
        if (ps.lz > 420) ps.lz -= 880;
        ps.lx = Math.cos(ps.laneAngle + t * 0.07) * ps.ringR * 1.4;
        ps.ly = Math.sin(ps.laneAngle + t * 0.07) * ps.ringR * 0.56 - 55;
      } else {
        // Pull all classical poetry verses into a swirling 3D spherical poetry lantern!
        const ang = ps.laneAngle + t * 0.55;
        const tx = Math.cos(ang) * 265;
        const ty = Math.sin(ps.phase + t * 0.6) * 75 - 50;
        const tz = Math.sin(ang) * 245;
        ps.lx += (tx - ps.lx) * Math.min(1, dt * 4.2);
        ps.ly += (ty - ps.ly) * Math.min(1, dt * 4.2);
        ps.lz += (tz - ps.lz) * Math.min(1, dt * 4.2);
      }
    }

    for (let i = 0; i < this.petals3D.length; i++) {
      const pt = this.petals3D[i];
      pt.lx += (pt.vx + Math.sin(t * 1.4 + pt.phase) * 28) * dt;
      pt.ly += (pt.vy + Math.cos(t * 1.1 + pt.phase) * 18) * dt;
      pt.lz += pt.vz * dt;
      pt.rot += pt.vrot * dt;
      pt.vx *= Math.exp(-dt * 0.5);
      pt.vx = Math.max(14, pt.vx);
      pt.vz = Math.max(24, pt.vz * Math.exp(-dt * 0.45));

      if (pt.lx > 580) pt.lx -= 1160;
      if (pt.ly > 340) pt.ly -= 680;
      if (pt.ly < -340) pt.ly += 680;
      if (pt.lz > 440) pt.lz -= 880;
    }
  }

  _stepLivingMonuments(dt) {
    const t = this.simTime;
    const windSpd = Math.max(0.18, this.sem.speedScale * this.sem.damping);
    const curl = this._curlVec;
    // Clarity-first rhythm: razor-sharp for 3.5s on arrival/cast, then gently breathing into atmospheric drift!
    const clarity = this.getClarityFactor();
    const driftScale = 0.06 + (1 - clarity) * 1.35;
    const stiffness = 17.5 + clarity * 8.5;
    const damping = 4.6 + clarity * 1.8;

    for (let mi = 0; mi < this.monuments.length; mi++) {
      const m = this.monuments[mi];
      const glyphs = m.glyphs;
      for (let i = 0; i < glyphs.length; i++) {
        const g = glyphs[i];
        this.noise.sampleCurl(
          (m.cx + g.lx) * 0.0042,
          (m.cy + g.ly) * 0.0042,
          t * 0.42 * windSpd,
          curl
        );

        const edgeAmp = (g.isEdge ? 13.5 : 4.2) * driftScale;
        const peelCycle = g.isEdge && clarity < 0.85
          ? (Math.max(0, Math.sin(t * 0.95 + g.seedHash * 0.07) - 0.62) / 0.38) * (1 - clarity) * 1.4
          : 0;
        const targetOx =
          (curl[0] * edgeAmp + this.sem.biasVx * (g.isEdge ? 14 : 4) * driftScale) * windSpd +
          peelCycle * (24 + this.sem.biasVx * 18);
        const targetOy =
          (curl[1] * edgeAmp + this.sem.biasVy * (g.isEdge ? 10 : 3) * driftScale) * windSpd -
          peelCycle * 9;
        const targetOz =
          Math.sin(t * 1.15 + g.normX * 4.2 + g.normY * 3.1) * (g.isEdge ? 12 : 6) * driftScale +
          peelCycle * 14;

        g.vx += ((targetOx - g.ox) * stiffness - g.vx * damping) * dt;
        g.vy += ((targetOy - g.oy) * stiffness - g.vy * damping) * dt;
        g.vz += ((targetOz - g.oz) * (stiffness * 0.85) - g.vz * damping) * dt;

        g.ox = clamp(g.ox + g.vx * dt, -260, 260);
        g.oy = clamp(g.oy + g.vy * dt, -220, 220);
        g.oz = clamp(g.oz + g.vz * dt, -180, 180);
      }
    }

    // Spring return for perched sparrow branch offsets
    for (let i = 0; i < this.branchOffsets.length; i++) {
      const off = this.branchOffsets[i];
      off.vx += (-off.ox * 22 - off.vx * 5.2) * dt;
      off.vy += (-off.oy * 22 - off.vy * 5.2) * dt;
      off.ox = clamp(off.ox + off.vx * dt, -75, 75);
      off.oy = clamp(off.oy + off.vy * dt, -75, 75);
    }
  }

  _step3DParticles(dt) {
    const t = this.simTime;
    const windGain = 36 * Math.max(0.15, this.sem.speedScale * this.sem.damping);
    const curl = this._curlVec;

    for (let i = 0; i < this.particles3D.length; i++) {
      const p = this.particles3D[i];
      const anchor = REALM_3D_ANCHORS[p.realmIdx];
      this.noise.sampleCurl(p.wx * 0.0014, p.wy * 0.0014, t * 0.16 + p.phase * 0.1, curl);
      p.wx += (curl[0] + this.sem.biasVx * 0.85) * windGain * p.speed * dt;
      p.wy += (curl[1] + this.sem.biasVy * 0.85) * windGain * p.speed * dt;
      p.wz += Math.sin(t * 0.45 + p.phase) * 18 * dt;

      // Soft wrap within each realm's generous 3D atmospheric volume
      if (p.wx > anchor.x + 880) p.wx -= 1760;
      if (p.wx < anchor.x - 880) p.wx += 1760;
      if (p.wy > anchor.y + 540) p.wy -= 1080;
      if (p.wy < anchor.y - 540) p.wy += 1080;
    }
  }

  _stepPrismStreams(dt) {
    // 1. Auto-emit organic ink-in-water iridescent wisps along the plum branch's localized corridor (Realm I)
    this.prismEmissionTimer += dt;
    if (this.prismEmissionTimer > 0.24) {
      this.prismEmissionTimer = 0;
      const cx = this.prismCenterScreen.x;
      const cy = this.prismCenterScreen.y;
      if (cx > 40 && cx < this.width - 40 && cy > 40 && cy < this.height - 40) {
        const slide = (this.rng() - 0.5) * 86;
        const px = cx + slide * 0.72;
        const py = cy + slide * 0.55;
        this.paintPrismStream(
          px,
          py,
          14 + this.sem.biasVx * 22 + (this.rng() - 0.5) * 14,
          6 + this.sem.biasVy * 14 + (this.rng() - 0.5) * 12,
          44 + this.rng() * 18,
          0.52 + this.prismPulse * 0.25,
          false
        );
      }
    }

    // 2. Step the real 2D Semi-Lagrangian Ink-in-Water Fluid Diffusion Field (rendered as crisp ASCII!)
    const fluidBiasX = this.sem.biasVx * this.sem.speedScale * 0.72;
    const fluidBiasY = this.sem.biasVy * this.sem.speedScale * 0.72;
    this.prismFluid.step(dt, fluidBiasX, fluidBiasY, Math.max(0.45, this.sem.curlScale));
    if (this.warpField) {
      this.warpField.step(dt);
    }

    // 4. Advance stamped custom seals' subtle settling animation
    for (let i = 0; i < this.userSeals.length; i++) {
      this.userSeals[i].age += dt;
    }

    // 5. Advect lightweight tracker nodes along the live wind field
    const cols = this.cols;
    const rows = this.rows;
    const invW = this.cellW > 0 ? 1 / this.cellW : 0.1;
    const invH = this.cellH > 0 ? 1 / this.cellH : 0.05;
    const windGain = 62 * Math.max(0.25, this.sem.speedScale);

    for (let i = 0; i < this.prismNodes.length; i++) {
      const n = this.prismNodes[i];
      if (!n.active) continue;
      n.age += dt;
      if (n.age >= n.maxAge) {
        n.active = false;
        continue;
      }

      if (cols > 0 && rows > 0) {
        const c = clamp(Math.floor(n.x * invW), 0, cols - 1);
        const r = clamp(Math.floor(n.y * invH), 0, rows - 1);
        const idx = r * cols + c;
        const targetVx = this.vx[idx] * windGain;
        const targetVy = this.vy[idx] * windGain;
        n.vx += (targetVx - n.vx) * Math.min(1, dt * 2.2);
        n.vy += (targetVy - n.vy) * Math.min(1, dt * 2.2);
      }

      n.x += n.vx * dt;
      n.y += n.vy * dt;
      n.huePhase += dt * 1.45;
    }
  }

  _stepMainGrid(dt) {
    const cols = this.cols;
    const rows = this.rows;
    if (cols === 0 || rows === 0) return;

    const t = this.simTime;
    const cellW = this.cellW;
    const cellH = this.cellH;
    const scrollY = this.scrollY;
    const openFrac = clamp(this.openingTime / CONFIG.OPENING_DURATION, 0, 1);
    const openEased = 1 - Math.pow(1 - openFrac, 2.4);

    this.breathPhase = Math.sin(t * Math.PI * 2 * CONFIG.BREATH_HZ);

    const sem = this.sem;
    const userDecay = Math.exp(-dt * 2.5);
    const condenseDecay = Math.exp(-dt * 2.3);
    const densitySmooth = 1 - Math.exp(-dt * 7.2);

    const curlVec = this._curlVec;
    const glyphOut = this._glyphOut;
    const reefOut = this._reefOut;
    const venturiOut = this._venturiOut;
    const imprintUV = this._imprintUV;

    const obstacles = this.obstacles;
    const imprints = this.imprints;
    const hasImprint = imprints && imprints.getWeight() > 0.005;
    const ink = this.inkPhysics;

    const vw = this.width;
    const vh = this.height;
    const idleCalmWeight = this.idleTime > CONFIG.IDLE_CALM_SEC
      ? Math.min(1, (this.idleTime - CONFIG.IDLE_CALM_SEC) * 0.8)
      : 0;

    const v1x = vw * 0.39;
    const v2x = vw * 0.61;
    const vyCore = vh * 0.5;
    const vortexSigmaSq = Math.pow(Math.min(vw, vh) * 0.26, 2);

    let hasActiveRipple = false;
    for (let i = 0; i < this.ripples.length; i++) {
      if (this.ripples[i].active) { hasActiveRipple = true; break; }
    }
    let hasActiveVortex = false;
    for (let i = 0; i < this.vortices.length; i++) {
      if (this.vortices[i].active) { hasActiveVortex = true; break; }
    }

    let sumVx = 0;
    let sumVy = 0;
    let sumSpeed = 0;
    let blankCount = 0;

    const spatialFreq = 0.0021;
    const densityFreq = 0.0024;
    const timeAdv = t * 0.14 * Math.max(0.06, sem.speedScale);
    const variantTick = Math.floor(t * 2.2);

    const scrollX = this.scrollX || 0;
    for (let r = 0; r < rows; r++) {
      const py = (r + 0.5) * cellH;
      const docY = py + scrollY * 0.42;
      const rowOff = r * cols;

      for (let c = 0; c < cols; c++) {
        const idx = rowOff + c;
        const px = (c + 0.5) * cellW;
        const docX = px + scrollX * 0.42;

        const uvx = (this.userVx[idx] *= userDecay);
        const uvy = (this.userVy[idx] *= userDecay);
        const cBoost = (this.condenseBoost[idx] *= condenseDecay);

        this.noise.sampleCurl(docX * spatialFreq, docY * spatialFreq, timeAdv, curlVec);

        let vx = (curlVec[0] * sem.curlScale + sem.biasVx + this.scrollVelocityX) * sem.damping + uvx;
        let vy = (curlVec[1] * sem.curlScale + sem.biasVy + this.scrollVelocity) * sem.damping + uvy;
        let eventLift = 0;

        if (hasActiveRipple) {
          for (let ri = 0; ri < this.ripples.length; ri++) {
            const rp = this.ripples[ri];
            if (!rp.active) continue;
            const rdx = px - rp.x;
            const rdy = py - rp.y;
            const d = Math.hypot(rdx, rdy) + 0.001;
            const band = Math.abs(d - rp.radius);
            if (band < 46) {
              const crest = Math.exp(-(band * band) / 560) * rp.life * rp.strength;
              vx += (rdx / d) * crest * 1.9;
              vy += (rdy / d) * crest * 1.9;
              eventLift += crest * 0.34;
            }
          }
        }

        if (hasActiveVortex) {
          for (let vi = 0; vi < this.vortices.length; vi++) {
            const vt = this.vortices[vi];
            if (!vt.active) continue;
            const vdx = px - vt.x;
            const vdy = py - vt.y;
            const d2 = vdx * vdx + vdy * vdy;
            if (d2 > 48400) continue;
            const env = Math.sin(Math.min(1, vt.age / vt.duration) * Math.PI);
            const falloff = Math.exp(-d2 / 14500) * env * vt.strength;
            const rLen = Math.sqrt(d2 + 18);
            vx += ((-vdy / rLen) * vt.spin - (vdx / rLen) * 0.14) * falloff;
            vy += ((vdx / rLen) * vt.spin - (vdy / rLen) * 0.14) * falloff;
            eventLift += falloff * 0.22;
          }
        }

        if (sem.vortexStrength > 0.02) {
          const dx1 = px - v1x;
          const dy1 = py - vyCore;
          const d1Sq = dx1 * dx1 + dy1 * dy1;
          const f1 = Math.exp(-d1Sq / vortexSigmaSq) * sem.vortexStrength;
          const l1 = Math.sqrt(d1Sq + 24);
          vx += ((-dy1 / l1) - (dx1 / l1) * 0.08) * f1;
          vy += ((dx1 / l1) - (dy1 / l1) * 0.08) * f1;

          const dx2 = px - v2x;
          const dy2 = py - vyCore;
          const d2Sq = dx2 * dx2 + dy2 * dy2;
          const f2 = Math.exp(-d2Sq / vortexSigmaSq) * sem.vortexStrength;
          const l2 = Math.sqrt(d2Sq + 24);
          vx += ((dy2 / l2) - (dx2 / l2) * 0.08) * f2;
          vy += ((-dx2 / l2) - (dy2 / l2) * 0.08) * f2;

          eventLift += Math.max(f1, f2) * 0.14;
        }

        let voidClear = 0;
        if (sem.voidWave > 0.02) {
          const vdx = px - this.voidOriginX;
          const vdy = py - this.voidOriginY;
          const vDist = Math.hypot(vdx, vdy) + 1;
          const front = this.voidWaveAge * 400;
          const ring = Math.exp(-Math.pow((vDist - front) / 90, 2));
          vx += (vdx / vDist) * ring * 1.85 * sem.voidWave;
          vy += (vdy / vDist) * ring * 1.85 * sem.voidWave;
          if (vDist < front + 40) {
            voidClear = sem.voidWave * (1 - Math.min(1, vDist / (front + 220)));
          }
        }

        let reefMask = 1.0;
        let topEdgeHit = 0.0;
        let venturiLift = 0.0;

        if (obstacles) {
          obstacles.evalReefField(px, py, scrollY, reefOut, scrollX);
          reefMask = reefOut.mask;
          topEdgeHit = reefOut.topEdgeHit;
          vx += reefOut.pushX * 0.95;
          vy += reefOut.pushY * 0.95;

          obstacles.evalVenturiGutter(px, py, scrollY, venturiOut, scrollX);
          vx = vx * venturiOut.vxMult + venturiOut.addVx;
          vy = vy * venturiOut.vyMult + venturiOut.addVy;
          venturiLift = venturiOut.densityLift;
        }

        this.vx[idx] = vx;
        this.vy[idx] = vy;

        const speed = Math.hypot(vx, vy);
        sumVx += vx;
        sumVy += vy;
        sumSpeed += speed;

        const breath =
          Math.sin(t * Math.PI * 2 * CONFIG.BREATH_HZ + docX * 0.00085) *
          CONFIG.BREATH_AMP *
          sem.breathGain;
        const nVal = this.noise.noise3D(docX * densityFreq, docY * densityFreq, timeAdv * 0.85 + 7.3);

        let targetDens =
          0.426 +
          0.29 * nVal +
          0.062 * Math.min(1.6, speed) +
          breath +
          sem.densityOffset +
          venturiLift +
          cBoost +
          eventLift -
          voidClear * 0.55;

        if (sem.rainMode > 0.05) {
          const streak = this.noise.noise3D(px * 0.017 + py * 0.0024, py * 0.0026 - t * 2.1, 3.1);
          targetDens += sem.rainMode * (streak * 0.28 + 0.08);
        }

        if (hasImprint && obstacles && obstacles.getImprintUV(px, py, scrollY, imprintUV, scrollX)) {
          const impVal = imprints.sampleActive(imprintUV[0], imprintUV[1], t);
          if (impVal > 0.04) {
            targetDens = Math.max(targetDens, 0.44 + impVal * 0.72);
            const sweepMag = Math.hypot(uvx, uvy);
            if (sweepMag > 0.6) {
              targetDens *= Math.max(0.2, 1 - sweepMag * 0.22);
            }
          } else {
            targetDens *= 1 - imprints.getWeight() * 0.65;
          }
        }

        // Custom Realm III (idx 2) placed stones deflect wind & shed leeward vortices
        if (this.activeRealmIdx === 2 && this.customStones.length > 0) {
          for (let si = 0; si < this.customStones.length; si++) {
            const st = this.customStones[si];
            const sx = st.nx * vw;
            const sy = st.ny * vh;
            const sdx = px - sx;
            const sdy = py - sy;
            const sd = Math.hypot(sdx, sdy);
            const rStone = st.radiusPx;
            if (sd < rStone * 0.72) {
              reefMask *= 0.08;
            } else if (sd < rStone * 1.65) {
              const push = (1 - (sd - rStone * 0.72) / (rStone * 0.93));
              vx += (sdx / (sd + 1)) * push * 1.6;
              vy += (sdy / (sd + 1)) * push * 1.6;
              eventLift += push * 0.2;
            }
          }
        }

        // Gallery-clean HUD & bottom-dock quiet breathing margins (prevents ASCII soup overlapping UI text!)
        if (py < 74) {
          targetDens *= Math.max(0.08, (py - 16) / 58);
        } else if (py > vh - 86) {
          targetDens *= Math.max(0.12, (vh - py) / 86);
        }

        if (openFrac < 1.0) {
          const diag = (px / vw + (1 - py / vh)) * 0.5;
          const front = openEased * 1.32;
          const reveal = clamp((front - diag) * 3.8, 0, 1);
          targetDens *= reveal;
        }

        if (idleCalmWeight > 0.01) {
          const md = Math.hypot(px - this.pointerX, py - this.pointerY);
          if (md < CONFIG.IDLE_CALM_RADIUS) {
            const pocket = md / CONFIG.IDLE_CALM_RADIUS;
            targetDens *= 1 - idleCalmWeight * (1 - pocket * pocket) * 0.72;
          }
        }

        if (ink && ink.wet[idx] > 0.04) {
          targetDens = Math.max(targetDens, 0.48 + Math.min(0.6, ink.wet[idx] * 0.55));
        }

        targetDens *= reefMask;

        const prevSmooth = this.smoothDensity[idx];
        const effSmooth = reefMask < 0.25 ? Math.min(1, densitySmooth * 3.2) : densitySmooth;
        const smoothed = prevSmooth + (clamp(targetDens, 0, 1.2) - prevSmooth) * effSmooth;
        this.smoothDensity[idx] = smoothed;
        this.density[idx] = smoothed;

        if (sem.rainMode > 0.45 && topEdgeHit > 0.25 && smoothed > 0.3) {
          this.splashFlag[idx] = 1;
          const sIdx = Math.abs(c + r + Math.floor(t * 9)) % SPLASH_GLYPHS.length;
          this.level[idx] = 3;
          this.chars[idx] = SPLASH_GLYPHS[sIdx];
          continue;
        }
        this.splashFlag[idx] = 0;

        // Deterministic rich multi-variant glyph selection across 80+ curated ASCII characters
        const variantKey = (c * 5 + r * 11 + variantTick) & 15;
        pickDirectionalGlyph(smoothed, vx, vy, this.level[idx], this.thresholds, glyphOut, variantKey);
        this.level[idx] = glyphOut.level;
        this.chars[idx] = glyphOut.char;

        if (glyphOut.level === 0) {
          blankCount++;
        }
      }
    }

    const invN = 1 / Math.max(1, this.count);
    const meanVx = sumVx * invN;
    const meanVy = sumVy * invN;
    const meanSpeed = sumSpeed * invN;

    this.avgSpeed = lerp(this.avgSpeed, meanSpeed * 0.42, 0.12);
    this.dominantAngle = Math.atan2(meanVy, meanVx);
    this.blankRatio = blankCount * invN;

    const octant = Math.round(this.dominantAngle / (Math.PI / 4));
    const idx8 = ((octant % 8) + 8) % 8;
    this.compassArrow = COMPASS_ARROWS[idx8];
    this.compassCode = COMPASS_CODES[idx8];

    const gustPulse = this.gustWaveAge < 2.2 ? Math.sin((this.gustWaveAge / 2.2) * Math.PI) : 0;
    this.sheenBoost = clamp(this.avgSpeed * 0.55 + gustPulse * 1.15, 0, 1.6);
  }

  _stepFarGrid() {
    this.farDirty = true;
    const cols = this.farCols;
    const rows = this.farRows;
    if (cols === 0 || rows === 0) return;

    const t = this.simTime * 0.048;
    const cellW = this.farCellW;
    const cellH = this.farCellH;
    const scrollOffset = this.scrollY * 0.14;
    const openFrac = clamp(this.openingTime / CONFIG.OPENING_DURATION, 0, 1);
    const curlVec = this._curlVec;

    for (let r = 0; r < rows; r++) {
      const py = (r + 0.5) * cellH + scrollOffset;
      const rowOff = r * cols;
      for (let c = 0; c < cols; c++) {
        const idx = rowOff + c;
        const px = (c + 0.5) * cellW;
        const n = this.farNoise.noise3D(px * 0.0014, py * 0.0014, t);
        if (n * openFrac < 0.22) {
          this.farLevel[idx] = 0;
          this.farChars[idx] = ' ';
          continue;
        }
        this.farNoise.sampleCurl(px * 0.0012, py * 0.0012, t, curlVec);
        let angle = Math.atan2(curlVec[1], curlVec[0]);
        if (angle < 0) angle += Math.PI;
        this.farLevel[idx] = 1;
        if (n < 0.36) {
          this.farChars[idx] = (c + r) % 3 === 0 ? '◦' : '·';
        } else if (angle < 0.4 || angle >= 2.74) {
          this.farChars[idx] = (c % 2 === 0) ? '─' : '~';
        } else if (angle < 1.18) {
          this.farChars[idx] = '╲';
        } else if (angle < 1.96) {
          this.farChars[idx] = (r % 2 === 0) ? '│' : ':';
        } else {
          this.farChars[idx] = '╱';
        }
      }
    }
  }

  _stepRibbons(dt) {
    if (this.cols === 0 || this.rows === 0) return;
    const w = this.width;
    const h = this.height;
    const invW = 1 / this.cellW;
    const invH = 1 / this.cellH;
    const cols = this.cols;
    const rows = this.rows;
    const speedGain = 78 * Math.max(0.12, this.sem.speedScale);

    for (let i = 0; i < this.ribbons.length; i++) {
      const rb = this.ribbons[i];
      rb.age += dt;
      if (rb.age >= rb.maxAge || rb.x < -40 || rb.x > w + 40 || rb.y < -40 || rb.y > h + 40) {
        this._respawnRibbon(rb, false);
        continue;
      }

      const c = clamp(Math.floor(rb.x * invW), 0, cols - 1);
      const r = clamp(Math.floor(rb.y * invH), 0, rows - 1);
      const idx = r * cols + c;
      const vx = this.vx[idx];
      const vy = this.vy[idx];
      const spd = Math.hypot(vx, vy);
      rb.speed = spd;

      rb.x += vx * speedGain * dt;
      rb.y += vy * speedGain * dt;

      const nextCount = Math.min(RIBBON_TRAIL, rb.count + 1);
      for (let k = nextCount - 1; k > 0; k--) {
        rb.tx[k] = rb.tx[k - 1];
        rb.ty[k] = rb.ty[k - 1];
      }
      rb.tx[0] = rb.x;
      rb.ty[0] = rb.y;
      rb.count = nextCount;
    }
  }

  _stepShards(dt) {
    if (this.castGhost.active) {
      this.castGhost.age += dt;
      if (this.castGhost.age >= this.castGhost.duration) {
        this.castGhost.active = false;
      }
    }
    if (this.castGhosts.length > 0) {
      let anyAlive = false;
      for (let i = 0; i < this.castGhosts.length; i++) {
        const cg = this.castGhosts[i];
        if (!cg.active) continue;
        cg.age += dt;
        if (cg.age >= cg.duration) {
          cg.active = false;
        } else {
          anyAlive = true;
        }
      }
      if (!anyAlive) this.castGhosts = [];
    }

    if (this.cols === 0 || this.rows === 0) return;
    const cols = this.cols;
    const rows = this.rows;
    const invW = 1 / this.cellW;
    const invH = 1 / this.cellH;
    const windGain = 110 * Math.max(0.2, this.sem.speedScale);

    for (let i = 0; i < this.shards.length; i++) {
      const s = this.shards[i];
      if (!s.active) continue;
      if (s.hold > 0) {
        s.hold -= dt;
        s.x += Math.sin(this.simTime * 14 + i) * 0.25;
        continue;
      }
      s.age += dt;
      if (s.age >= s.maxAge) {
        s.active = false;
        continue;
      }

      const c = clamp(Math.floor(s.x * invW), 0, cols - 1);
      const r = clamp(Math.floor(s.y * invH), 0, rows - 1);
      const idx = r * cols + c;
      const targetVx = this.vx[idx] * windGain;
      const targetVy = this.vy[idx] * windGain;

      s.vx += (targetVx - s.vx) * Math.min(1, dt * 3.4);
      s.vy += (targetVy - s.vy) * Math.min(1, dt * 3.4);
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.rot += s.vrot * dt;
    }
  }

  _stepForegroundDust(dt) {
    const w = this.width;
    const h = this.height;
    const windScale = Math.max(0.08, this.sem.damping * this.sem.speedScale);
    const baseVx = (this.sem.biasVx * 44 + 18) * windScale;
    const baseVy = (this.sem.biasVy * 44 + this.scrollVelocity * 38) * windScale;
    const t = this.simTime;

    for (let i = 0; i < this.dust.length; i++) {
      const p = this.dust[i];
      const swayX = Math.cos(t * 0.58 + p.phase) * 14 * windScale;
      const swayY = Math.sin(t * 0.46 + p.phase * 1.3) * 11 * windScale;

      p.x += (baseVx + swayX) * p.depth * dt;
      p.y += (baseVy + swayY) * p.depth * dt;
      p.angle += p.vrot * windScale * dt;

      if (p.x > w + 56) p.x -= w + 112;
      if (p.x < -56) p.x += w + 112;
      if (p.y > h + 56) p.y -= h + 112;
      if (p.y < -56) p.y += h + 112;
    }
  }
}

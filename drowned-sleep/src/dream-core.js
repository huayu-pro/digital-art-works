(function (global) {
  'use strict';

  var TWO_PI = Math.PI * 2;
  var STORAGE_PREFIX = 'somnus:v0:';
  var FATE_MEMORY_KEY = 'drowned_sleep_delirium_v1';
  var RIPPLE_POOL_SIZE = 12;
  var EMPTY_OBJ = Object.freeze({});

  function makeColor(hex) {
    var r255 = parseInt(hex.slice(1, 3), 16);
    var g255 = parseInt(hex.slice(3, 5), 16);
    var b255 = parseInt(hex.slice(5, 7), 16);
    return Object.freeze({
      hex: hex,
      rgb: Object.freeze([r255 / 255, g255 / 255, b255 / 255]),
      rgb255: Object.freeze([r255, g255, b255])
    });
  }

  var RAW_PALETTE = {
    abyss: makeColor('#05070B'),
    indigoMist: makeColor('#121622'),
    slateVeil: makeColor('#3B3E4D'),
    boneParchment: makeColor('#C9C2B4'),
    rustOchre: makeColor('#7B5D4B'),
    clotCrimson: makeColor('#7A0B14'),
    arterialVein: makeColor('#B8121E'),
    drownedTeal: makeColor('#20323B'),
    mercuryFog: makeColor('#8FA3AE')
  };

  var PALETTE_KEYS = Object.freeze(Object.keys(RAW_PALETTE));
  var PALETTE_HEX = {};
  var PALETTE_RGB = {};
  for (var i = 0; i < PALETTE_KEYS.length; i++) {
    var key = PALETTE_KEYS[i];
    PALETTE_HEX[key] = RAW_PALETTE[key].hex;
    PALETTE_RGB[key] = RAW_PALETTE[key].rgb;
  }

  var PALETTE = Object.freeze({
    abyss: RAW_PALETTE.abyss,
    indigoMist: RAW_PALETTE.indigoMist,
    slateVeil: RAW_PALETTE.slateVeil,
    boneParchment: RAW_PALETTE.boneParchment,
    rustOchre: RAW_PALETTE.rustOchre,
    clotCrimson: RAW_PALETTE.clotCrimson,
    arterialVein: RAW_PALETTE.arterialVein,
    drownedTeal: RAW_PALETTE.drownedTeal,
    mercuryFog: RAW_PALETTE.mercuryFog,
    KEYS: PALETTE_KEYS,
    HEX: Object.freeze(PALETTE_HEX),
    RGB: Object.freeze(PALETTE_RGB),
    rgba: function (colorKey, alpha) {
      var entry = RAW_PALETTE[colorKey] || RAW_PALETTE.abyss;
      var a = alpha === undefined ? 1 : MATH.clamp01(alpha);
      return 'rgba(' + entry.rgb255[0] + ',' + entry.rgb255[1] + ',' + entry.rgb255[2] + ',' + a + ')';
    }
  });

  var MATH = Object.freeze({
    clamp: function (v, min, max) {
      if (typeof v !== 'number' || v !== v) {
        return min;
      }
      return v < min ? min : (v > max ? max : v);
    },
    clamp01: function (v) {
      if (typeof v !== 'number' || v !== v) {
        return 0;
      }
      return v < 0 ? 0 : (v > 1 ? 1 : v);
    },
    lerp: function (a, b, t) {
      return a + (b - a) * t;
    },
    mix: function (a, b, t) {
      return a + (b - a) * t;
    },
    remap: function (v, inMin, inMax, outMin, outMax) {
      if (inMax === inMin) {
        return outMin;
      }
      var t = MATH.clamp01((v - inMin) / (inMax - inMin));
      return outMin + (outMax - outMin) * t;
    },
    fract: function (x) {
      return x - Math.floor(x);
    },
    damp: function (current, target, lambda, dt) {
      var safeDt = dt > 0 ? dt : 0;
      var safeLambda = lambda > 0 ? lambda : 0;
      var factor = 1 - Math.exp(-safeLambda * safeDt);
      return current + (target - current) * factor;
    },
    dampAngle: function (current, target, lambda, dt) {
      var diff = ((target - current + Math.PI) % TWO_PI + TWO_PI) % TWO_PI - Math.PI;
      return current + diff * (1 - Math.exp(-Math.max(0, lambda) * Math.max(0, dt)));
    },
    smoothstep: function (edge0, edge1, x) {
      if (edge1 === edge0) {
        return x < edge0 ? 0 : 1;
      }
      var t = MATH.clamp01((x - edge0) / (edge1 - edge0));
      return t * t * (3 - 2 * t);
    },
    smootherstep: function (edge0, edge1, x) {
      if (edge1 === edge0) {
        return x < edge0 ? 0 : 1;
      }
      var t = MATH.clamp01((x - edge0) / (edge1 - edge0));
      return t * t * t * (t * (t * 6 - 15) + 10);
    },
    gravityCollapse: function (t, weight) {
      var u = MATH.clamp01(t);
      var p = weight > 0 ? weight : 2.6;
      return Math.pow(u, p);
    },
    viscousSettle: function (t, viscosity) {
      var u = MATH.clamp01(t);
      var v = viscosity > 0 ? viscosity : 3.2;
      var denom = 1 - Math.exp(-v);
      return denom > 0 ? (1 - Math.exp(-v * u)) / denom : u;
    },
    expDecay: function (value, rate, dt) {
      return value * Math.exp(-Math.max(0, rate) * Math.max(0, dt));
    }
  });

  var EVENTS = Object.freeze({
    BOOT: 'somnus:boot',
    RESIZE: 'somnus:resize',
    VISIBILITY: 'somnus:visibility',
    GPU_READY: 'somnus:gpu-ready',
    RIPPLE: 'somnus:ripple',
    EYELID_TEAR: 'somnus:eyelid-tear',
    FALSE_AWAKENING: 'somnus:false-awakening',
    FLASHBACK: 'somnus:flashback',
    VORTEX: 'somnus:vortex',
    INVERSION: 'somnus:inversion',
    GLYPH_EMERGE: 'somnus:glyph-emerge',
    APHASIA_KEY: 'somnus:aphasia-key',
    AUDIO_UNLOCK: 'somnus:audio-unlock',
    TAB_CAUGHT: 'somnus:tab-caught',
    SCHISM_FRACTURE: 'somnus:schism-fracture',
    SEAM_TOUCH: 'somnus:seam-touch',
    MOON_TEAR: 'somnus:moon-tear',
    SURFACE_BREACH: 'somnus:surface-breach',
    RELIC_GRAB: 'somnus:relic-grab',
    RELIC_SLIP: 'somnus:relic-slip',
    STRING_PLUCK: 'somnus:string-pluck',
    ABYSS_KNOCK: 'somnus:abyss-knock',
    ABYSS_ECHO: 'somnus:abyss-echo',
    GLYPH_WHISPER: 'somnus:glyph-whisper',
    POETIC_EYE_SOLO: 'somnus:poetic-eye-solo',
    APNEA_VACUUM: 'somnus:apnea-vacuum',
    DISCOVERY_UNLOCK: 'somnus:discovery-unlock',
    OPENING_BEAT: 'somnus:opening-beat',
    QUIET_FLOOR: 'somnus:quiet-floor',
    FOSSIL_HOVER: 'somnus:fossil-hover',
    DISINTEGRATION_ECHO: 'somnus:disintegration-echo',
    ARCHIVE_SHUTTER: 'somnus:archive-shutter',
    ARCHIVE_CAPTURED: 'somnus:archive-captured',
    LAYER_CHANGE: 'somnus:layer-change',
    MEMORY_RESET: 'somnus:memory-reset',
    WARMTH_FADED: 'warmthFaded',
    LANTERN_DROWNED: 'lanternDrowned',
    PENDULUM_STALLED: 'pendulumStalled',
    LETTER_TORN: 'letterTorn',
    ECHO_EXHAUSTED: 'echoExhausted',
    PENDULUM_TOLL: 'pendulumToll',
    PALM_WARMTH_START: 'palmWarmthStart',
    ESCAPE_SIGH: 'somnus:escape-sigh'
  });

  function createRipplePool() {
    var pool = new Array(RIPPLE_POOL_SIZE);

    for (var i = 0; i < RIPPLE_POOL_SIZE; i++) {
      pool[i] = {
        x: 0.5,
        y: 0.5,
        birthTime: -999,
        strength: 0,
        initialStrength: 0,
        radius: 0,
        active: false
      };
    }
    return pool;
  }

  function computeMaxDpr() {
    var raw = typeof global.devicePixelRatio === 'number' && global.devicePixelRatio > 0
      ? global.devicePixelRatio
      : 1;
    return Math.min(raw, 1.75);
  }

  var state = {
    time: 0,
    dt: 0,
    frame: 0,
    paused: false,
    width: 0,
    height: 0,
    dpr: 1,
    maxDpr: computeMaxDpr(),

    gpu: {
      ready: false,
      webgl2: false,
      extColorBufferFloat: false,
      extColorBufferHalfFloat: false,
      extTextureFloatLinear: false,
      extTextureHalfFloatLinear: false,
      fboStrategy: 'NONE',
      fboInternalFormat: 0,
      fboFormat: 0,
      fboType: 0,
      fboFilter: 0,
      maxTextureSize: 0,
      renderer: ''
    },

    breathPhase: 0,
    breathDepth: 1.0,
    breathPeriod: 13.5,
    breathRate: 1 / 13.5,
    breathValue: 0,
    breathInhale: 0,
    breathVelocity: 0,

    heartbeatPhase: 0,
    heartbeatBpm: 52,
    heartbeatPulse: 0,
    heartbeatGlow: 0,
    fever: 0.25,

    eyelidOpen: 0.0,
    eyelidTarget: 0.74,
    eyelidRestAperture: 0.74,
    eyelidVelocity: 0,
    eyelidBlinkTimer: 8.5,
    eyelidBlinkDepth: 0,
    eyelidPryActive: false,
    eyelidTearTension: 0,
    eyelidBloodshot: 0.42,
    eyelidHoldFullSec: 0,
    eyelidTremor: 0,
    eyelidGravityPenaltyTimer: 0,
    eyelidSlamBurn: 0,
    causticSharpness: 0,
    blinkPulse: 0,

    opening: {
      active: true,
      elapsed: 0,
      duration: 15.0,
      phase: 1,
      retinalBurn: 1.0,
      struggleTremor: 0,
      fogWave: 0,
      cueAlpha: 0,
      hasWiped: false,
      lanternReleased: false,
      stringShimmer: 0,
      waterGain: 0
    },

    quietFloorProgress: 0,
    quietFloor: {
      active: false,
      progress: 0,
      surrenderSeconds: 0,
      elapsed: 0,
      shatterFlash: 0,
      shatterTimer: 0,
      graceTimer: 0,
      verseStage: 0,
      count: 0
    },

    pacing: {
      cueWeight: 1.0,
      relicHighlight: 1.0,
      ambientDust: 1.0,
      maxFog: 0.64,
      climaxLock: 0.0
    },

    visualWeights: {
      tier1Climax: 0.0,
      tier2Optical: 1.0,
      tier3Somatic: 1.0,
      tier4Detail: 1.0,
      fogCap: 0.64,
      ambientDust: 1.0,
      cueWeight: 1.0,
      fossilWeight: 1.0,
      relicWeight: 1.0
    },

    dreamLayer: 1,
    dreamDepth: 0,
    viscosityMultiplier: 1.0,
    stillnessSeconds: 0,
    horizonTilt: 0,
    madness: 0.24,
    madnessBase: 0.24,
    visitCount: 1,
    lastVisitTs: 0,
    totalSubmergedSec: 0,

    falseAwakening: {
      active: false,
      phase: 0,
      progress: 0,
      elapsed: 0,
      duration: 4.5,
      count: 0,
      audioCut: 0,
      lightFlash: 0,
      crackProgress: 0,
      textBurn: 0,
      escalated: false
    },

    pointer: {
      x: 0.5,
      y: 0.5,
      rawX: 0.5,
      rawY: 0.5,
      vx: 0,
      vy: 0,
      speed: 0,
      down: false,
      leftDown: false,
      rightDown: false,
      button: -1,
      active: false,
      dwellTime: 0
    },

    gaze: {
      x: 0.5,
      y: 0.5,
      pupilRadius: 0.31
    },

    dollyZoom: 0,
    dollyZoomTarget: 0,
    fovShift: 0,
    cameraZ: 0,
    cameraRoll: 0,
    cameraYaw: 0,
    cameraPitch: 0,
    bodySway: {
      x: 0,
      y: 0,
      roll: 0
    },

    moonTearY: 0,
    moonTear: {
      active: false,
      phase: 'idle',
      elapsed: 0,
      y: 0,
      stretch: 0,
      alpha: 0,
      splash: 0,
      timer: 18.0,
      count: 0
    },

    inversion: {
      active: false,
      progress: 0,
      rollAngle: 0,
      targetRoll: 0,
      holdTime: 0,
      duration: 8.0,
      phosphene: 0,
      veilAlpha: 0,
      dissolvePulse: 0
    },

    flashback: {
      active: false,
      intensity: 0,
      elapsed: 0,
      duration: 0.35,
      pupilFlash: 0,
      seed: 0,
      shakeEnergy: 0,
      filmBurn: 0,
      frameSlip: 0,
      triggerCount: 0
    },

    resetRing: {
      x: 0.02,
      y: 0.72,
      cssX: 28,
      cssY: 500,
      radiusPx: 6,
      hover: false,
      holding: false,
      holdSec: 0,
      progress: 0,
      swallowFlash: 0
    },

    vortex: {
      strength: 0,
      angularVel: 0,
      centerX: 0.5,
      centerY: 0.5,
      direction: 1
    },

    ripples: createRipplePool(),
    rippleCursor: 0,

    glyph: {
      currentChar: '',
      currentIndex: -1,
      verseIndex: 0,
      reveal: 0,
      mode: 0,
      meltAmount: 0,
      typedBuffer: '',
      aphasiaEnergy: 0,
      activeText: '溺 眠',
      mirrorText: '',
      mirrorReveal: 0,
      warningActive: false,
      warningBlend: 0,
      dualMix: 0,
      leftText: '',
      rightText: '',
      seamTouchBurn: 0,
      upperText: '',
      lowerText: '',
      coupletReplyMix: 0,
      erosionProgress: 0,
      poeticEyeLinger: 0,
      soloEyeChar: '',
      palimpsestAlpha: 0
    },

    audio: {
      unlocked: false,
      muted: false,
      masterGain: 0,
      subPulse: 0,
      choirMix: 0,
      tapeDetune: 0,
      apneaVacuum: 0,
      wireHover: false,
      wireX: 0.96,
      wireY: 0.95,
      wireCssX: 0,
      wireCssY: 0,
      wireLengthPx: 34,
      wireTension: 0
    },

    tabReturnShock: 0,

    paranoia: {
      tabHidden: false,
      spyCount: 0,
      caughtPulse: 0,
      awaySeconds: 0,
      titleCorrupted: false
    },

    schismIntensity: 0,
    seamX: 0.5,
    pastSnapshot: {
      time: 0,
      breathValue: 0,
      eyelidOpen: 0,
      heartbeatPulse: 0,
      heartbeatGlow: 0,
      dollyZoom: 0,
      cameraRoll: 0,
      cameraYaw: 0,
      cameraPitch: 0,
      moonTearY: 0,
      cursorX: 0.5,
      cursorY: 0.5,
      gazeX: 0.5,
      gazeY: 0.5,
      delaySeconds: 0,
      ready: false,
      capturedAt: 0,
      age: 0,
      drift: 0,
      freezeFactor: 0,
      texUnit: -1
    },
    doppelganger: {
      active: false,
      autonomy: 0,
      x: 0.5,
      y: 0.5,
      prevX: 0.5,
      prevY: 0.5,
      vx: 0,
      vy: 0,
      targetX: 0.72,
      targetY: 0.5,
      touchCharge: 0,
      touching: false,
      touchBurst: 0,
      touchY: 0.5,
      behaviorMode: 'echo',
      fluidInject: 0,
      lagSeconds: 1.85,
      opacity: 0,
      divergence: 0,
      gazeAngle: 0
    },

    condensationAvg: 0,
    wipeActivity: 0,
    submersionLevel: 0.18,
    oxygenLevel: 1.0,
    holdingBreath: false,
    breathBursts: [],
    surfaceDropletSurge: 0,
    localFogAtPointer: 0,

    hoverTarget: null,
    activeGestureMode: 'none',
    discoveredInteractions: {
      wipeFog: false,
      pryEyelid: false,
      holdBreath: false,
      pullRelic: false,
      pluckString: false,
      echoKnock: false,
      deepDream: false
    },
    guidance: {
      activeCueKey: '',
      activeCueChar: '',
      cueX: 0.5,
      cueY: 0.5,
      cueAlpha: 0,
      discoveredCount: 0,
      cursor: {
        eyelidHint: 0,
        eyelidPull: 0,
        eyelidSnapFlash: 0,
        fogHalo: 0,
        fogTrailGlow: 0,
        relicTether: 0,
        relicTargetX: 0.5,
        relicTargetY: 0.5,
        relicDist: 1.0,
        stringNear: 0,
        stringPointX: 0.5,
        stringPointY: 0.5,
        stringIndex: -1,
        knockDwell: 0,
        seamPull: 0,
        seamAngle: 0
      },
      constellation: [
        { key: 'wipeFog', unlocked: false, ripple: 0, glow: 0 },
        { key: 'pryEyelid', unlocked: false, ripple: 0, glow: 0 },
        { key: 'holdBreath', unlocked: false, ripple: 0, glow: 0 },
        { key: 'pullRelic', unlocked: false, ripple: 0, glow: 0 },
        { key: 'pluckString', unlocked: false, ripple: 0, glow: 0 },
        { key: 'echoKnock', unlocked: false, ripple: 0, glow: 0 },
        { key: 'deepDream', unlocked: false, ripple: 0, glow: 0 }
      ]
    },
    tactile: {
      relicDragActive: false,
      relicType: '',
      relicTension: 0,
      relicPullX: 0.5,
      relicPullY: 0.5,
      relicPullVx: 0,
      relicPullVy: 0,
      relicFluidInject: 0,
      activeRelicCount: 0,
      stringExcitation: 0,
      avgWaterlog: 0,
      knockCount: 0,
      pendingEchoes: 0,
      lanternHeatX: 0.5,
      lanternHeatY: 0.5,
      lanternHeatStrength: 0
    },

    griefEntropy: 0,
    somaticCursor: {
      x: 0.5,
      y: 0.5,
      vx: 0,
      vy: 0
    },
    volitionalTension: 0,
    bodyWarmth: 1.0,
    palmWarmthIntensity: 0,
    knockCount: 0,
    echoExhaustion: 0,
    psyche: {
      maxWarmth: 1.0,
      palmWarmthX: 0.5,
      palmWarmthY: 0.5,
      palmWarmthAnchorAlpha: 0,
      palmFrostIntensity: 0,
      warmthDwellSec: 0,
      warmthActiveSource: '',
      intentX: 0.5,
      intentY: 0.5,
      warmthCelloPulse: 0
    },

    tankTilt: 0,
    tankSloshVel: 0,
    tankSqueezePulse: 0,
    realMoonPhase: 0.5,
    circadianNight: 0.5,
    gestureFossils: [],
    archiveUnlocked: false,
    archiveAperture: {
      x: 0.02,
      y: 0.24,
      cssX: 34,
      cssY: 180,
      radiusPx: 5,
      hover: false,
      holding: false,
      holdSec: 0,
      progress: 0
    },
    shutterFlash: 0,
    captureRequested: false,

    focusDepth: 0.42,
    targetFocusDepth: 0.42,
    irisExposure: 0.62,
    purkinjeFactor: 0.24
  };

  var listeners = Object.create(null);

  function on(event, fn) {
    if (typeof event !== 'string' || typeof fn !== 'function') {
      return function () {};
    }
    if (!listeners[event]) {
      listeners[event] = [];
    }
    listeners[event].push(fn);
    return function () {
      off(event, fn);
    };
  }

  function off(event, fn) {
    var list = listeners[event];
    if (!list) {
      return;
    }
    for (var i = list.length - 1; i >= 0; i--) {
      if (list[i] === fn) {
        list.splice(i, 1);
      }
    }
  }

  function once(event, fn) {
    if (typeof fn !== 'function') {
      return function () {};
    }
    var unsub = on(event, function (payload) {
      unsub();
      fn(payload);
    });
    return unsub;
  }

  function emit(event, payload) {
    var list = listeners[event];
    if (!list || list.length === 0) {
      return;
    }
    var snapshot = list.slice();
    for (var i = 0; i < snapshot.length; i++) {
      try {
        snapshot[i](payload);
      } catch (err) {
        if (global.console && typeof global.console.error === 'function') {
          global.console.error('[SOMNUS:BUS]', event, err);
        }
      }
    }
  }

  var memoryFallback = Object.create(null);
  var canUseLocalStorage = (function () {
    try {
      if (!global.localStorage) {
        return false;
      }
      var probeKey = STORAGE_PREFIX + '__probe__';
      global.localStorage.setItem(probeKey, '1');
      global.localStorage.removeItem(probeKey);
      return true;
    } catch (_err) {
      return false;
    }
  })();

  var storage = {
    isPersistent: canUseLocalStorage,
    get: function (key, fallback) {
      var fullKey = STORAGE_PREFIX + key;
      try {
        if (canUseLocalStorage) {
          var raw = global.localStorage.getItem(fullKey);
          return raw === null ? fallback : JSON.parse(raw);
        }
      } catch (_err) {
        // Fallback to in-memory store
      }
      return Object.prototype.hasOwnProperty.call(memoryFallback, fullKey)
        ? memoryFallback[fullKey]
        : fallback;
    },
    set: function (key, value) {
      var fullKey = STORAGE_PREFIX + key;
      memoryFallback[fullKey] = value;
      try {
        if (canUseLocalStorage) {
          global.localStorage.setItem(fullKey, JSON.stringify(value));
          return true;
        }
      } catch (_err) {
        // Ignore private mode / quota errors
      }
      return false;
    },
    remove: function (key) {
      var fullKey = STORAGE_PREFIX + key;
      delete memoryFallback[fullKey];
      try {
        if (canUseLocalStorage) {
          global.localStorage.removeItem(fullKey);
        }
      } catch (_err) {
        // Ignore
      }
    },
    loadMemory: function () {
      var now = Date.now();
      // Always start fresh from Layer 1 + 0.0s closed-eye opening ritual on every page load
      state.visitCount = 1;
      state.lastVisitTs = now;
      state.dreamLayer = 1;
      state.dreamDepth = 0;
      state.falseAwakening.count = 0;
      state.madnessBase = 0.24;
      state.madness = 0.24;
      state.totalSubmergedSec = 0;
      state.horizonTilt = 0;
      state.eyelidOpen = 0.0;
      state.opening.active = true;
      state.opening.elapsed = 0;
      state.opening.phase = 1;
      state.opening.retinalBurn = 1.0;
      state.opening.struggleTremor = 0;
      state.opening.fogWave = 0;
      state.opening.cueAlpha = 0;
      state.opening.hasWiped = false;
      state.opening.lanternReleased = false;
      state.opening.stringShimmer = 0;
      state.opening.waterGain = 0;
      var resetKeys = Object.keys(state.discoveredInteractions);
      for (var rk = 0; rk < resetKeys.length; rk++) {
        state.discoveredInteractions[resetKeys[rk]] = false;
      }
      storage.saveMemory();
      return null;
    },
    saveMemory: function () {
      var discSnap = {};
      var dKeys = Object.keys(state.discoveredInteractions);
      for (var dk = 0; dk < dKeys.length; dk++) {
        discSnap[dKeys[dk]] = !!state.discoveredInteractions[dKeys[dk]];
      }
      var payload = {
        dreamLayer: Math.max(1, Math.floor(state.dreamLayer || 1)),
        falseAwakenings: Math.max(0, Math.floor(state.falseAwakening.count || 0)),
        madness: Number(MATH.clamp(state.madnessBase, 0.24, 0.96).toFixed(4)),
        visitCount: state.visitCount,
        lastVisitTs: Date.now(),
        totalSubmergedSec: Number((state.totalSubmergedSec || 0).toFixed(2)),
        discoveredInteractions: discSnap
      };
      memoryFallback[FATE_MEMORY_KEY] = payload;
      try {
        if (canUseLocalStorage) {
          global.localStorage.setItem(FATE_MEMORY_KEY, JSON.stringify(payload));
          return true;
        }
      } catch (_err) {
        // Ignore private mode / quota errors
      }
      return false;
    },
    resetMemory: function () {
      delete memoryFallback[FATE_MEMORY_KEY];
      try {
        if (canUseLocalStorage) {
          global.localStorage.removeItem(FATE_MEMORY_KEY);
        }
      } catch (_err) {
        // Ignore
      }
      state.dreamLayer = 1;
      state.dreamDepth = 0;
      state.falseAwakening.count = 0;
      state.madnessBase = 0.24;
      state.madness = 0.24;
      state.horizonTilt = 0;
      state.viscosityMultiplier = 1.0;
      state.visitCount = 1;
      state.totalSubmergedSec = 0;
      state.eyelidOpen = 0.0;
      state.eyelidTremor = 0;
      state.opening.active = true;
      state.opening.elapsed = 0;
      state.opening.phase = 1;
      state.opening.duration = 15.0;
      state.opening.retinalBurn = 1.0;
      state.opening.struggleTremor = 0;
      state.opening.fogWave = 0;
      state.opening.cueAlpha = 0;
      state.opening.hasWiped = false;
      state.opening.lanternReleased = false;
      state.opening.stringShimmer = 0;
      state.opening.waterGain = 0;
      state.heartbeatBpm = 52;
      state.quietFloorProgress = 0;
      state.quietFloor.active = false;
      state.quietFloor.progress = 0;
      state.quietFloor.surrenderSeconds = 0;
      state.quietFloor.elapsed = 0;
      state.quietFloor.shatterFlash = 0;
      state.quietFloor.shatterTimer = 0;
      state.quietFloor.graceTimer = 0;
      state.quietFloor.verseStage = 0;
      state.pacing.cueWeight = 1.0;
      state.pacing.relicHighlight = 1.0;
      state.pacing.ambientDust = 1.0;
      state.pacing.maxFog = 0.64;
      state.pacing.climaxLock = 0.0;
      if (state.visualWeights) {
        state.visualWeights.tier1Climax = 0.0;
        state.visualWeights.tier2Optical = 1.0;
        state.visualWeights.tier3Somatic = 1.0;
        state.visualWeights.tier4Detail = 1.0;
        state.visualWeights.fogCap = 0.64;
        state.visualWeights.ambientDust = 1.0;
        state.visualWeights.cueWeight = 1.0;
        state.visualWeights.fossilWeight = 1.0;
        state.visualWeights.relicWeight = 1.0;
      }
      state.schismIntensity = 0;
      state.seamX = 0.5;
      state.doppelganger.active = false;
      state.doppelganger.autonomy = 0;
      state.doppelganger.touchCharge = 0;
      state.doppelganger.touching = false;
      state.doppelganger.touchBurst = 0;
      state.doppelganger.behaviorMode = 'echo';
      state.doppelganger.fluidInject = 0;
      state.doppelganger.opacity = 0;
      state.glyph.dualMix = 0;
      state.glyph.leftText = '';
      state.glyph.rightText = '';
      state.glyph.seamTouchBurn = 0;
      state.glyph.upperText = '';
      state.glyph.lowerText = '';
      state.glyph.coupletReplyMix = 0;
      state.glyph.erosionProgress = 0;
      state.glyph.poeticEyeLinger = 0;
      state.glyph.soloEyeChar = '';
      state.glyph.palimpsestAlpha = 0;
      if (state.audio) {
        state.audio.apneaVacuum = 0;
      }
      state.cameraYaw = 0;
      state.cameraPitch = 0;
      state.bodySway.x = 0;
      state.bodySway.y = 0;
      state.bodySway.roll = 0;
      state.moonTearY = 0;
      state.moonTear.active = false;
      state.moonTear.phase = 'idle';
      state.moonTear.elapsed = 0;
      state.moonTear.y = 0;
      state.moonTear.stretch = 0;
      state.moonTear.alpha = 0;
      state.moonTear.splash = 0;
      state.moonTear.timer = 18.0;
      state.moonTear.count = 0;
      state.hoverTarget = null;
      state.activeGestureMode = 'none';
      var discKeys = Object.keys(state.discoveredInteractions);
      for (var dIdx = 0; dIdx < discKeys.length; dIdx++) {
        state.discoveredInteractions[discKeys[dIdx]] = false;
      }
      if (state.guidance) {
        state.guidance.activeCueKey = '';
        state.guidance.activeCueChar = '';
        state.guidance.cueAlpha = 0;
        state.guidance.discoveredCount = 0;
        if (state.guidance.constellation) {
          for (var cIdx = 0; cIdx < state.guidance.constellation.length; cIdx++) {
            state.guidance.constellation[cIdx].unlocked = false;
            state.guidance.constellation[cIdx].ripple = 0;
            state.guidance.constellation[cIdx].glow = 0;
          }
        }
      }
      if (state.tactile) {
        state.tactile.relicDragActive = false;
        state.tactile.relicType = '';
        state.tactile.relicTension = 0;
        state.tactile.relicFluidInject = 0;
        state.tactile.stringExcitation = 0;
        state.tactile.avgWaterlog = 0;
        state.tactile.knockCount = 0;
        state.tactile.pendingEchoes = 0;
        state.tactile.lanternHeatStrength = 0;
      }
      state.griefEntropy = 0;
      state.somaticCursor.x = 0.5;
      state.somaticCursor.y = 0.5;
      state.somaticCursor.vx = 0;
      state.somaticCursor.vy = 0;
      state.volitionalTension = 0;
      state.bodyWarmth = 1.0;
      state.palmWarmthIntensity = 0;
      state.knockCount = 0;
      state.echoExhaustion = 0;
      if (state.psyche) {
        state.psyche.maxWarmth = 1.0;
        state.psyche.palmWarmthX = 0.5;
        state.psyche.palmWarmthY = 0.5;
        state.psyche.palmWarmthAnchorAlpha = 0;
        state.psyche.palmFrostIntensity = 0;
        state.psyche.warmthDwellSec = 0;
        state.psyche.warmthActiveSource = '';
        state.psyche.intentX = 0.5;
        state.psyche.intentY = 0.5;
        state.psyche.warmthCelloPulse = 0;
      }
      state.tankTilt = 0;
      state.tankSloshVel = 0;
      state.tankSqueezePulse = 0;
      state.archiveUnlocked = false;
      state.shutterFlash = 0;
      state.captureRequested = false;
      state.focusDepth = 0.42;
      state.targetFocusDepth = 0.42;
      state.irisExposure = 0.62;
      state.purkinjeFactor = 0.24;
      opticalBaseFocus = 0.42;
      if (state.archiveAperture) {
        state.archiveAperture.hover = false;
        state.archiveAperture.holding = false;
        state.archiveAperture.holdSec = 0;
        state.archiveAperture.progress = 0;
      }
      storage.saveMemory();
      emit(EVENTS.MEMORY_RESET, { dreamLayer: 1 });
    }
  };

  function testFramebufferSupport(gl, internalFormat, format, type) {
    if (!internalFormat || !type) {
      return false;
    }
    var tex = null;
    var fbo = null;
    var ok = false;
    try {
      tex = gl.createTexture();
      fbo = gl.createFramebuffer();
      if (!tex || !fbo) {
        return false;
      }
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, 4, 4, 0, format, type, null);

      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    } catch (_err) {
      ok = false;
    } finally {
      try {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.bindTexture(gl.TEXTURE_2D, null);
        if (fbo) {
          gl.deleteFramebuffer(fbo);
        }
        if (tex) {
          gl.deleteTexture(tex);
        }
      } catch (_cleanupErr) {
        // Ignore cleanup errors
      }
    }
    return ok;
  }

  function probeGPU(canvas) {
    state.maxDpr = computeMaxDpr();
    var gpu = state.gpu;
    gpu.ready = false;
    gpu.webgl2 = false;
    gpu.fboStrategy = 'NONE';

    if (!canvas || typeof canvas.getContext !== 'function') {
      emit(EVENTS.GPU_READY, { gl: null, gpu: gpu });
      return { gl: null, gpu: gpu };
    }

    var gl = null;
    try {
      gl = canvas.getContext('webgl2', {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        preserveDrawingBuffer: false,
        powerPreference: 'high-performance'
      });
    } catch (_err) {
      gl = null;
    }

    if (!gl) {
      emit(EVENTS.GPU_READY, { gl: null, gpu: gpu });
      return { gl: null, gpu: gpu };
    }

    var extColorBufferFloat = !!gl.getExtension('EXT_color_buffer_float');
    var extColorBufferHalfFloat = !!gl.getExtension('EXT_color_buffer_half_float');
    var extTextureFloatLinear = !!gl.getExtension('OES_texture_float_linear');
    var extTextureHalfFloatLinear = !!gl.getExtension('OES_texture_half_float_linear');

    var strategy = 'RGBA8';
    var internalFormat = gl.RGBA8;
    var format = gl.RGBA;
    var type = gl.UNSIGNED_BYTE;
    var filter = gl.LINEAR;

    if ((extColorBufferFloat || extColorBufferHalfFloat) &&
        typeof gl.RGBA16F === 'number' &&
        typeof gl.HALF_FLOAT === 'number' &&
        testFramebufferSupport(gl, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT)) {
      strategy = 'RGBA16F';
      internalFormat = gl.RGBA16F;
      type = gl.HALF_FLOAT;
      filter = gl.LINEAR;
    } else if (extColorBufferFloat &&
        typeof gl.RGBA32F === 'number' &&
        typeof gl.FLOAT === 'number' &&
        testFramebufferSupport(gl, gl.RGBA32F, gl.RGBA, gl.FLOAT)) {
      strategy = 'RGBA32F';
      internalFormat = gl.RGBA32F;
      type = gl.FLOAT;
      filter = extTextureFloatLinear ? gl.LINEAR : gl.NEAREST;
    } else {
      testFramebufferSupport(gl, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE);
    }

    var rendererName = '';
    try {
      var debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
      rendererName = debugInfo
        ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) || '')
        : String(gl.getParameter(gl.RENDERER) || '');
    } catch (_err2) {
      rendererName = '';
    }

    gpu.ready = true;
    gpu.webgl2 = true;
    gpu.extColorBufferFloat = extColorBufferFloat;
    gpu.extColorBufferHalfFloat = extColorBufferHalfFloat;
    gpu.extTextureFloatLinear = extTextureFloatLinear;
    gpu.extTextureHalfFloatLinear = extTextureHalfFloatLinear;
    gpu.fboStrategy = strategy;
    gpu.fboInternalFormat = internalFormat;
    gpu.fboFormat = format;
    gpu.fboType = type;
    gpu.fboFilter = filter;
    gpu.maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 0;
    gpu.renderer = rendererName;

    emit(EVENTS.GPU_READY, { gl: gl, gpu: gpu });
    return { gl: gl, gpu: gpu };
  }

  function pushRipple(x, y, strength) {
    var slot = state.ripples[state.rippleCursor];
    var s = MATH.clamp01(strength === undefined ? 0.85 : strength);
    slot.x = MATH.clamp01(x);
    slot.y = MATH.clamp01(y);
    slot.birthTime = state.time;
    slot.strength = s;
    slot.initialStrength = s;
    slot.radius = 0;
    slot.active = true;
    state.rippleCursor = (state.rippleCursor + 1) % RIPPLE_POOL_SIZE;
    emit(EVENTS.RIPPLE, slot);
    return slot;
  }

  function triggerMoonTear(source) {
    var mt = state.moonTear;
    if (!mt || mt.active) {
      return false;
    }
    if (state.falseAwakening && state.falseAwakening.active) {
      return false;
    }
    mt.active = true;
    mt.phase = 'swell';
    mt.elapsed = 0;
    mt.y = 0;
    mt.stretch = 0;
    mt.alpha = 0;
    mt.count = (mt.count || 0) + 1;
    state.moonTearY = 0;
    var nextInterval = 16.0 + MATH.fract(Math.sin(state.time * 1.73 + mt.count * 2.41) * 43758.5453) * 8.0;
    mt.timer = nextInterval;
    emit(EVENTS.MOON_TEAR, {
      phase: 'swell',
      source: source || 'auto',
      count: mt.count,
      time: state.time
    });
    return true;
  }

  function updateMoonTearState(safeDt) {
    var mt = state.moonTear;
    if (!mt) {
      return;
    }
    if (mt.splash > 0) {
      mt.splash = Math.max(0, mt.splash - safeDt / 5.6);
    }

    var openingActive = !!(state.opening && state.opening.active);
    var faActive = !!(state.falseAwakening && state.falseAwakening.active);
    var qfActive = !!(state.quietFloor && state.quietFloor.active);

    if (!mt.active) {
      if (!openingActive && !faActive && !qfActive && state.eyelidOpen > 0.28) {
        mt.timer -= safeDt;
        if (mt.timer <= 0) {
          triggerMoonTear('auto');
        }
      }
      mt.alpha = MATH.expDecay(mt.alpha, 3.5, safeDt);
      mt.stretch = MATH.expDecay(mt.stretch, 3.0, safeDt);
      return;
    }

    mt.elapsed += safeDt;
    var swellDur = 2.4;
    var fallDur = 3.2;
    var totalDur = swellDur + fallDur;

    if (mt.elapsed < swellDur) {
      var uS = MATH.clamp01(mt.elapsed / swellDur);
      mt.phase = 'swell';
      mt.alpha = MATH.smootherstep(0.0, 0.45, uS);
      mt.stretch = MATH.smootherstep(0.15, 1.0, uS);
      mt.y = 0.075 * MATH.smootherstep(0.0, 1.0, uS);
      state.moonTearY = mt.y;
    } else if (mt.elapsed < totalDur) {
      var uF = MATH.clamp01((mt.elapsed - swellDur) / fallDur);
      mt.phase = 'fall';
      mt.alpha = 1.0 - MATH.smootherstep(0.86, 1.0, uF) * 0.25;
      mt.stretch = 1.0 - 0.35 * MATH.smootherstep(0.0, 0.4, uF);
      mt.y = MATH.lerp(0.075, 1.0, MATH.gravityCollapse(uF, 2.15));
      state.moonTearY = mt.y;
    } else {
      mt.active = false;
      mt.phase = 'idle';
      mt.y = 1.0;
      mt.alpha = 0;
      mt.stretch = 0;
      mt.splash = 1.0;
      state.moonTearY = 1.0;
      pushRipple(0.50, 0.72, 0.56);
      emit(EVENTS.MOON_TEAR, {
        phase: 'splash',
        count: mt.count,
        time: state.time
      });
    }
  }

  function tick(dt) {
    var safeDt = MATH.clamp(dt, 0, 0.05);
    state.dt = safeDt;
    state.time += safeDt;
    state.frame += 1;
    state.totalSubmergedSec += safeDt;

    // 13.5-second deep-sea asthmatic breathing cycle
    var period = state.breathPeriod > 0 ? state.breathPeriod : 13.5;
    state.breathRate = 1 / period;
    state.breathPhase = (state.breathPhase + safeDt / period) % 1;
    var bp = state.breathPhase;
    var rawBreath = 0;
    if (bp < 0.42) {
      var uIn = bp / 0.42;
      var wheezeDip = 0.065 * Math.exp(-Math.pow((uIn - 0.58) / 0.11, 2));
      rawBreath = MATH.smootherstep(0, 1, uIn) - wheezeDip;
    } else if (bp < 0.56) {
      var uHold = (bp - 0.42) / 0.14;
      rawBreath = 0.94 + 0.06 * Math.sin(uHold * Math.PI);
    } else if (bp < 0.88) {
      var uOut = (bp - 0.56) / 0.32;
      rawBreath = 1.0 - MATH.gravityCollapse(uOut, 2.2);
    } else {
      var uRest = (bp - 0.88) / 0.12;
      rawBreath = 0.02 * (1.0 - uRest);
    }
    var prevBreathValue = state.breathValue;
    state.breathValue = MATH.clamp01(rawBreath) * state.breathDepth;
    state.breathVelocity = safeDt > 0.0001 ? (state.breathValue - prevBreathValue) / safeDt : 0;
    state.breathInhale = MATH.damp(state.breathInhale, bp < 0.56 ? 1.0 : 0.0, 2.5, safeDt);

    // Layer-driven amniotic fetal heartbeat: Opening=52 -> Layer 1=54 -> Layer 2=48 -> Layer 3=42 -> Layer 4+=36 BPM -> Quiet Floor=32 BPM
    var effLayer = Math.max(1, state.dreamLayer || 1);
    var qfProg = MATH.clamp01(state.quietFloorProgress || 0);
    var targetBpm = effLayer >= 4 ? 36 : (effLayer === 3 ? 42 : (effLayer === 2 ? 48 : 54));
    if (state.opening && state.opening.active && state.opening.elapsed < 6.5) {
      targetBpm = 52;
    }
    if (qfProg > 0.02) {
      targetBpm = MATH.lerp(targetBpm, 32, MATH.smoothstep(0.02, 0.78, qfProg));
    }
    var bpmLambda = qfProg > 0.02 ? 0.65 : 0.45;
    state.heartbeatBpm = MATH.damp(state.heartbeatBpm, targetBpm, bpmLambda, safeDt);
    var beatFreq = state.heartbeatBpm / 60;
    state.heartbeatPhase = (state.heartbeatPhase + safeDt * beatFreq) % 1;
    var hp = state.heartbeatPhase;
    var lub = Math.exp(-Math.pow((hp - 0.13) / 0.042, 2));
    var dub = 0.64 * Math.exp(-Math.pow((hp - 0.29) / 0.062, 2));
    var hbAmp = 1.0 - qfProg * 0.72;
    state.heartbeatPulse = MATH.clamp01((lub + dub) * hbAmp);
    var glowLambda = state.heartbeatPulse > state.heartbeatGlow ? 9.0 : 2.1;
    state.heartbeatGlow = MATH.damp(state.heartbeatGlow, state.heartbeatPulse, glowLambda, safeDt);

    // Layer-driven air viscosity multiplier (Layer 4+ doubles air viscosity damping)
    var targetVisc = effLayer >= 4 ? 2.0 : (effLayer === 3 ? 1.52 : (effLayer === 2 ? 1.22 : 1.0));
    state.viscosityMultiplier = MATH.damp(state.viscosityMultiplier, targetVisc, 1.5, safeDt);
    state.dreamDepth = Math.max(0, effLayer - 1);

    // First-person drowned neck parallax (high-viscosity yaw/pitch + slow breathing body sway)
    var headVisc = Math.max(1.0, state.viscosityMultiplier || 1.0);
    var swayScale = 1.0 - qfProg * 0.65;
    var targetYaw = MATH.clamp((state.pointer.x - 0.5) * 2.0 * 0.14 * swayScale, -0.14, 0.14);
    var targetPitch = MATH.clamp((0.5 - state.pointer.y) * 2.0 * 0.09 * swayScale, -0.09, 0.09);
    state.cameraYaw = MATH.clamp(MATH.damp(state.cameraYaw, targetYaw, 1.15 / headVisc, safeDt), -0.14, 0.14);
    state.cameraPitch = MATH.clamp(MATH.damp(state.cameraPitch, targetPitch, 1.05 / headVisc, safeDt), -0.09, 0.09);
    state.bodySway.x = (0.22 * Math.sin(state.time * 0.21) + 0.11 * Math.cos(state.time * 0.13 + 1.1)) * swayScale;
    state.bodySway.y = (0.19 * (state.breathValue - 0.45) + 0.08 * Math.sin(state.time * 0.29 + 0.6)) * swayScale;
    state.bodySway.roll = (0.016 * Math.sin(state.time * 0.19 + 0.4) + 0.009 * (state.breathValue - 0.5)) * swayScale;

    // Stage 16: Strict Visual Priority Pyramid Governor (65% breathing negative space & climax attenuation)
    updateVisualPriorityGovernor(safeDt, effLayer, qfProg);

    updateMoonTearState(safeDt);

    // High-viscosity mercury pointer & 3-second inertial lag blind-sun gaze
    if (SOMNUS.psycheErosion && !SOMNUS.psycheErosion.isStub && typeof SOMNUS.psycheErosion.stepSomaticCursor === 'function') {
      SOMNUS.psycheErosion.stepSomaticCursor(safeDt);
    } else {
      var prevPx = state.pointer.x;
      var prevPy = state.pointer.y;
      var ptrLambda = 3.4 / Math.max(1.0, state.viscosityMultiplier);
      state.pointer.x = MATH.damp(state.pointer.x, state.pointer.rawX, ptrLambda, safeDt);
      state.pointer.y = MATH.damp(state.pointer.y, state.pointer.rawY, ptrLambda, safeDt);
      if (safeDt > 0.0001) {
        var vx = (state.pointer.x - prevPx) / safeDt;
        var vy = (state.pointer.y - prevPy) / safeDt;
        state.pointer.vx = MATH.clamp(vx, -8, 8);
        state.pointer.vy = MATH.clamp(vy, -8, 8);
        state.pointer.speed = Math.min(8, Math.sqrt(vx * vx + vy * vy));
      } else {
        state.pointer.vx = 0;
        state.pointer.vy = 0;
        state.pointer.speed = 0;
      }
    }
    if (state.pointer.speed < 0.05) {
      state.pointer.dwellTime += safeDt;
    } else {
      state.pointer.dwellTime = MATH.expDecay(state.pointer.dwellTime, 2.5, safeDt);
    }

    var dwellDriftAmp = MATH.smoothstep(0.6, 4.5, state.pointer.dwellTime) * (1.0 - MATH.clamp01(state.tabReturnShock || 0));
    var microDriftX = dwellDriftAmp * (0.013 * Math.sin(state.time * 0.43 + 0.7) + 0.007 * Math.sin(state.time * 1.19));
    var microDriftY = dwellDriftAmp * (0.010 * Math.cos(state.time * 0.37 + 1.9) + 0.006 * Math.sin(state.time * 0.91 + 0.4));
    var gazeTargetX = MATH.clamp01(state.pointer.x + microDriftX);
    var gazeTargetY = MATH.clamp01(state.pointer.y + microDriftY);
    var gazeLambda = 0.52 / Math.max(1.0, state.viscosityMultiplier * 0.8);
    state.gaze.x = MATH.damp(state.gaze.x, gazeTargetX, gazeLambda, safeDt);
    state.gaze.y = MATH.damp(state.gaze.y, gazeTargetY, gazeLambda, safeDt);

    var hippus = 0.017 * Math.sin(state.time * 1.45) + 0.010 * Math.sin(state.time * 2.73 + 1.2);
    var targetPupil = 0.31
      + hippus
      + 0.016 * state.heartbeatGlow
      + 0.085 * state.madness
      + 0.024 * MATH.smoothstep(1, 4, effLayer)
      - 0.062 * MATH.clamp01(state.tabReturnShock || 0)
      - 0.145 * MATH.clamp01(state.falseAwakening.lightFlash || 0);
    state.gaze.pupilRadius = MATH.damp(
      typeof state.gaze.pupilRadius === 'number' ? state.gaze.pupilRadius : 0.31,
      MATH.clamp(targetPupil, 0.15, 0.52),
      2.4,
      safeDt
    );

    // Organic madness drift bounded by madnessBase floor (paused in Quiet Floor)
    var madFloor = MATH.clamp(state.madnessBase, 0.24, 0.96);
    if (qfProg < 0.08) {
      state.madness = MATH.clamp(
        state.madness +
        safeDt * 0.0085 * (0.78 - state.madness) +
        safeDt * Math.min(state.pointer.speed, 1.5) * 0.015,
        madFloor,
        1.0
      );
    }

    // Delegate eyelid, dollyZoom & cameraRoll to interactions controller once de-stubbed
    var hasInteractions = !!(SOMNUS.interactions && !SOMNUS.interactions.isStub);
    if (!hasInteractions) {
      state.eyelidBlinkTimer -= safeDt;
      if (state.eyelidBlinkTimer <= 0) {
        state.eyelidBlinkTimer = 8.5 + (Math.sin(state.time * 1.37) * 0.5 + 0.5) * 5.0;
        state.eyelidBlinkDepth = 0.62;
      } else {
        state.eyelidBlinkDepth = MATH.expDecay(state.eyelidBlinkDepth, 0.85, safeDt);
      }
      state.blinkPulse = MATH.clamp01(state.eyelidBlinkDepth / 0.62);

      var targetOpen;
      if (state.pointer.down || state.eyelidPryActive) {
        targetOpen = 0.96;
        state.eyelidTearTension = MATH.damp(state.eyelidTearTension, 0.85, 3.5, safeDt);
      } else {
        var restDrop = state.eyelidRestAperture - 0.08 * state.breathValue - 0.06 * state.madness - state.eyelidBlinkDepth;
        targetOpen = MATH.clamp(restDrop, 0.10, 0.92);
        state.eyelidTearTension = MATH.damp(state.eyelidTearTension, 0, 2.2, safeDt);
      }
      state.eyelidTarget = targetOpen;

      var prevOpen = state.eyelidOpen;
      var lidLambda = targetOpen < state.eyelidOpen
        ? (2.6 + 1.8 * state.eyelidBlinkDepth)
        : (state.pointer.down ? 2.4 : 0.72);
      state.eyelidOpen = MATH.clamp01(MATH.damp(state.eyelidOpen, targetOpen, lidLambda, safeDt));
      state.eyelidVelocity = safeDt > 0.0001 ? (state.eyelidOpen - prevOpen) / safeDt : 0;
      state.eyelidBloodshot = MATH.clamp01(
        0.32 + 0.35 * state.madness + 0.22 * state.eyelidTearTension + 0.16 * state.heartbeatGlow
      );

      state.dollyZoom = MATH.damp(state.dollyZoom, state.dollyZoomTarget, 2.2, safeDt);
      if (state.inversion.active) {
        state.cameraRoll = state.inversion.rollAngle;
      }
    }

    // Stage 13: Darkroom optical rack-focus breathing, 2.4s retinal iris adaptation & scotopic Purkinje shift
    updateDarkroomOptics(safeDt, effLayer, qfProg);

    for (var i = 0; i < RIPPLE_POOL_SIZE; i++) {
      var r = state.ripples[i];
      if (!r.active) {
        continue;
      }
      var age = state.time - r.birthTime;
      if (age > 4.5) {
        r.active = false;
        r.strength = 0;
      } else {
        r.radius = MATH.viscousSettle(age / 4.5, 2.9) * 1.42;
        var baseStr = r.initialStrength > 0 ? r.initialStrength : r.strength;
        r.strength = baseStr * Math.exp(-age * 0.78);
      }
    }
  }

  var pointerBound = false;

  function bindPassivePointer() {
    if (pointerBound || typeof global.addEventListener !== 'function') {
      return;
    }
    pointerBound = true;

    function updateRaw(ev) {
      var w = Math.max(1, global.innerWidth || 1);
      var h = Math.max(1, global.innerHeight || 1);
      state.pointer.rawX = MATH.clamp01(ev.clientX / w);
      state.pointer.rawY = MATH.clamp01(ev.clientY / h);
      state.pointer.active = true;
    }

    global.addEventListener('pointermove', updateRaw, { passive: true });
    global.addEventListener('pointerdown', function (ev) {
      updateRaw(ev);
      state.pointer.down = true;
      pushRipple(state.pointer.rawX, state.pointer.rawY, 0.65);
    }, { passive: true });
    global.addEventListener('pointerup', function () {
      state.pointer.down = false;
    }, { passive: true });
    global.addEventListener('pointercancel', function () {
      state.pointer.down = false;
    }, { passive: true });
    global.addEventListener('pointerleave', function () {
      state.pointer.active = false;
      state.pointer.down = false;
    }, { passive: true });
  }

  var booted = false;

  function boot() {
    if (booted) {
      return SOMNUS;
    }
    if (!SOMNUS.webglEngine) {
      return SOMNUS;
    }
    booted = true;
    storage.loadMemory();
    if (!SOMNUS.interactions || SOMNUS.interactions.isStub) {
      bindPassivePointer();
    }

    var initOrder = [
      'temporalSchism',
      'somaticDrowning',
      'realityBleed',
      'psycheErosion',
      'tactileAbyss',
      'diegeticGuidance',
      'glyphSculptor',
      'shadersFluid',
      'shadersWorld',
      'overlayCanvas',
      'interactions',
      'audioEngine',
      'dreamArchive',
      'metaParanoia',
      'webglEngine'
    ];

    for (var i = 0; i < initOrder.length; i++) {
      var mod = SOMNUS[initOrder[i]];
      if (mod && typeof mod.init === 'function') {
        mod.init();
      }
    }

    if (SOMNUS.webglEngine && typeof SOMNUS.webglEngine.start === 'function') {
      SOMNUS.webglEngine.start();
    }

    emit(EVENTS.BOOT, { stage: SOMNUS.STAGE, version: SOMNUS.VERSION });
    return SOMNUS;
  }

  var opticalBaseFocus = 0.42;

  function updateDarkroomOptics(safeDt, effLayer, qfProg) {
    var ptr = state.pointer || EMPTY_OBJ;
    var ptrY = typeof ptr.y === 'number' ? ptr.y : 0.5;
    var ptrActive = !!ptr.active;
    var visc = Math.max(1.0, state.viscosityMultiplier || 1.0);
    var fa = state.falseAwakening || EMPTY_OBJ;
    var faActive = !!fa.active;
    var faLight = MATH.clamp01(fa.lightFlash || 0);
    var op = state.opening || EMPTY_OBJ;
    var opActive = !!op.active;
    var mt = state.moonTear || EMPTY_OBJ;
    var tac = state.tactile || EMPTY_OBJ;
    var subLevel = MATH.clamp01(state.submersionLevel || 0);
    var waterTopY = 1.0 - subLevel;

    // 1. Intentional rack-focus target (0.08 = near glass frost/droplets, 0.42 = sea caustics/relics, 0.80 = blind moon/colonnade)
    var targetFocus = 0.56;
    var wipingFog = state.activeGestureMode === 'fogWipe' || (state.wipeActivity || 0) > 0.14;
    var onThickGlass = ptrActive && ptrY < waterTopY - 0.04 && (state.localFogAtPointer || 0) > 0.24;
    var nearDropSurge = (state.surfaceDropletSurge || 0) > 0.15 || (opActive && (op.fogWave || 0) > 0.28);
    var haulingRelic = !!(tac.relicDragActive || state.hoverTarget === 'relic' || state.hoverTarget === 'string');
    var gazingSeaVerse = ptrActive && ptrY > 0.56 && ((state.glyph && state.glyph.reveal) || 0) > 0.20;
    var gazingMoon = ptrY < 0.40 || (state.cameraPitch || 0) > 0.025 || Math.abs(state.dollyZoom || 0) > 0.08 || !!mt.active;

    if (faActive) {
      targetFocus = faLight > 0.35 ? 0.72 : 0.42;
    } else if (wipingFog || nearDropSurge || (onThickGlass && !haulingRelic) || (state.palmWarmthIntensity || 0) > 0.16) {
      targetFocus = 0.08;
    } else if (haulingRelic || gazingSeaVerse) {
      targetFocus = 0.42;
    } else if (qfProg > 0.35) {
      targetFocus = MATH.lerp(0.56, 0.80, MATH.clamp01(qfProg));
    } else if (gazingMoon || state.eyelidPryActive) {
      targetFocus = 0.80;
    } else if ((ptr.dwellTime || 0) > 1.8 && ptrY <= 0.52) {
      targetFocus = 0.80;
    } else if ((state.condensationAvg || 0) > 0.48 && ptrY < waterTopY - 0.06) {
      targetFocus = 0.16;
    }

    state.targetFocusDepth = MATH.clamp01(targetFocus);
    var focusLambda = 1.35 / Math.sqrt(visc);
    opticalBaseFocus = MATH.damp(opticalBaseFocus, state.targetFocusDepth, focusLambda, safeDt);
    // Subtle +/-0.035 breathing rack-focus respiration
    var breathFocusOffset = ((state.breathValue || 0) - 0.5) * 0.07;
    state.focusDepth = MATH.clamp01(opticalBaseFocus + breathFocusOffset);

    // 2. Retinal iris adaptation with true 2.4s physiological dark-adaptation lag
    var eyeOpen = MATH.clamp01(state.eyelidOpen || 0);
    var openGate = MATH.smoothstep(0.08, 0.65, eyeOpen);
    var fbInt = MATH.clamp01((state.flashback && state.flashback.intensity) || 0);

    var targetExposure;
    var irisLambda;
    if (faLight > 0.22) {
      // Bright morning flash constricts pupil quickly
      targetExposure = MATH.lerp(0.86, 0.46, faLight);
      irisLambda = 2.4;
    } else if (fbInt > 0.25) {
      targetExposure = 0.56;
      irisLambda = 2.2;
    } else if (eyeOpen < 0.12) {
      // Closed eyelids rest at constricted/dark-waiting baseline so opening feels momentarily dim
      targetExposure = 0.54;
      irisLambda = 1.1;
    } else {
      // Dark-adapted steady state expands up to 1.42 in deep water, constrained by 2.4s dark-adaptation time constant
      var darkNeed = 1.04 + 0.24 * subLevel + 0.12 * MATH.smoothstep(1, 4, effLayer) + 0.06 * qfProg;
      targetExposure = MATH.clamp(MATH.lerp(0.56, darkNeed, openGate), 0.45, 1.65);
      // Rising exposure (dark adaptation after glare/eyelid closure) is strictly slow (2.4s lag)
      irisLambda = targetExposure > state.irisExposure ? (1.0 / 2.4) : 1.45;
    }
    state.irisExposure = MATH.clamp(MATH.damp(state.irisExposure, targetExposure, irisLambda, safeDt), 0.45, 1.65);

    // 3. Scotopic Purkinje shift factor (low light + eyelid closure + submersion + emotional/deep exhaustion)
    var nightDrive = MATH.clamp01(typeof state.circadianNight === 'number' ? state.circadianNight : 0.5);
    var lidClosedDrive = 1.0 - MATH.smoothstep(0.14, 0.78, eyeOpen);
    var deepSubDrive = MATH.smoothstep(0.16, 0.88, subLevel);
    var bodyWarmthVal = typeof state.bodyWarmth === 'number' ? MATH.clamp01(state.bodyWarmth) : 1.0;
    var exhaustDrive = MATH.clamp01(
      (state.madness || 0) * 0.38 +
      (1.0 - MATH.clamp01(state.oxygenLevel !== undefined ? state.oxygenLevel : 1.0)) * 0.42 +
      MATH.smoothstep(1, 4, effLayer) * 0.24 +
      (state.griefEntropy || 0) * 0.36 +
      (1.0 - bodyWarmthVal) * 0.24 +
      qfProg * 0.42
    );
    var rawPurkinje =
      0.16 +
      0.20 * nightDrive +
      0.22 * lidClosedDrive +
      0.32 * deepSubDrive +
      0.34 * exhaustDrive;
    if (faLight > 0.05) {
      rawPurkinje *= (1.0 - faLight * 0.92);
    }
    var purkLambda = faLight > 0.15 ? 3.2 : 0.85;
    state.purkinjeFactor = MATH.clamp01(MATH.damp(state.purkinjeFactor, MATH.clamp01(rawPurkinje), purkLambda, safeDt));
  }

  function updateVisualPriorityGovernor(safeDt, effLayer, qfProg) {
    var p = state.pacing;
    var vw = state.visualWeights;
    var faActive = !!(state.falseAwakening && state.falseAwakening.active);
    var inQuiet = qfProg > 0.08 || !!(state.quietFloor && state.quietFloor.active);
    var inSchism = effLayer >= 4 || (state.schismIntensity || 0) > 0.35;
    var touchWeight = state.doppelganger ? MATH.clamp01((state.doppelganger.touchBurst || 0) * 1.15) : 0.0;
    var shutterWeight = MATH.clamp01((state.shutterFlash || 0) * 1.25);
    var faWeight = faActive ? 1.0 : 0.0;
    var qfWeight = MATH.smoothstep(0.08, 0.72, qfProg);

    // Tier 1: Emotional cinema climaxes (False Awakening / Quiet Floor / Seam Touch / Darkroom Shutter)
    var targetTier1 = MATH.clamp01(Math.max(faWeight, qfWeight, touchWeight, shutterWeight));

    // Tier 2..4 & 65% negative-space condensation ceiling (strictly non-elastic damping)
    var baseFogCap = inSchism ? 0.48 : 0.64;
    var targetFogCap = inQuiet
      ? MATH.lerp(baseFogCap, 0.10, qfProg)
      : MATH.lerp(baseFogCap, 0.18, targetTier1);
    var targetCue = (faActive || inQuiet || touchWeight > 0.25 || shutterWeight > 0.25)
      ? 0.0
      : MATH.lerp(1.0, 0.18, targetTier1);
    var targetRelic = faActive
      ? 0.0
      : (inQuiet ? MATH.lerp(1.0, 0.16, qfProg) : MATH.lerp(1.0, 0.24, targetTier1));
    var targetDust = faActive
      ? 0.16
      : (inQuiet ? MATH.lerp(1.0, 0.20, qfProg) : MATH.lerp(1.0, 0.26, targetTier1));
    var targetFossil = faActive
      ? 0.15
      : (inQuiet ? MATH.lerp(0.82, 0.30, qfProg) : MATH.lerp(1.0, 0.24, targetTier1));
    var targetTier3 = faActive
      ? 0.28
      : (shutterWeight > 0.20 ? 0.32 : MATH.lerp(1.0, 0.72, targetTier1));
    var targetTier4 = faActive
      ? 0.18
      : MATH.lerp(1.0, 0.26, targetTier1);

    vw.tier1Climax = MATH.damp(vw.tier1Climax, targetTier1, 4.0, safeDt);
    vw.tier2Optical = 1.0;
    vw.tier3Somatic = MATH.damp(vw.tier3Somatic, targetTier3, 3.0, safeDt);
    vw.tier4Detail = MATH.damp(vw.tier4Detail, targetTier4, 2.6, safeDt);
    vw.fogCap = MATH.damp(vw.fogCap, targetFogCap, 2.4, safeDt);
    vw.ambientDust = MATH.damp(vw.ambientDust, targetDust, 2.4, safeDt);
    vw.cueWeight = MATH.damp(vw.cueWeight, targetCue, 3.4, safeDt);
    vw.fossilWeight = MATH.damp(vw.fossilWeight, targetFossil, 2.4, safeDt);
    vw.relicWeight = MATH.damp(vw.relicWeight, targetRelic, 2.6, safeDt);

    // Keep legacy state.pacing synced seamlessly
    p.climaxLock = vw.tier1Climax;
    p.cueWeight = vw.cueWeight;
    p.relicHighlight = vw.relicWeight;
    p.ambientDust = vw.ambientDust;
    p.maxFog = vw.fogCap;
  }

  function finishOpeningForDebug() {
    if (state.opening && state.opening.active) {
      state.opening.active = false;
      state.opening.elapsed = state.opening.duration;
      state.opening.phase = 4;
      state.opening.retinalBurn = 0;
      state.opening.struggleTremor = 0;
      state.opening.fogWave = 0;
      state.opening.cueAlpha = 0;
      state.opening.lanternReleased = true;
      state.opening.waterGain = 1.0;
    }
    if (state.eyelidOpen < 0.68) {
      state.eyelidOpen = 0.74;
      state.eyelidTarget = 0.74;
    }
    state.irisExposure = 1.04;
    opticalBaseFocus = state.targetFocusDepth;
  }

  function debugSetLayer(n, instant) {
    var parsed = Math.floor(Number(n));
    var targetLayer = isFinite(parsed) && parsed >= 1 ? parsed : 1;
    var isInstant = !!(instant === true || (instant && instant.instant));

    state.dreamLayer = targetLayer;
    state.dreamDepth = Math.max(0, targetLayer - 1);
    state.horizonTilt = targetLayer >= 3 ? (3.8 * Math.PI / 180) : 0;

    finishOpeningForDebug();

    if (state.quietFloor && state.quietFloor.active) {
      state.quietFloor.active = false;
      state.quietFloor.progress = 0;
      state.quietFloor.surrenderSeconds = 0;
      state.quietFloorProgress = 0;
    }

    var layerMadness = targetLayer >= 4 ? 0.78 : (targetLayer === 3 ? 0.60 : (targetLayer === 2 ? 0.42 : 0.24));
    state.madnessBase = layerMadness;
    state.madness = layerMadness;
    state.viscosityMultiplier = targetLayer >= 4 ? 2.0 : (targetLayer === 3 ? 1.52 : (targetLayer === 2 ? 1.22 : 1.0));
    state.heartbeatBpm = targetLayer >= 4 ? 36 : (targetLayer === 3 ? 42 : (targetLayer === 2 ? 48 : 54));
    state.pacing.maxFog = targetLayer >= 4 ? 0.48 : 0.64;
    if (state.visualWeights) {
      state.visualWeights.fogCap = state.pacing.maxFog;
    }

    if (SOMNUS.temporalSchism && typeof SOMNUS.temporalSchism.onDebugLayerChange === 'function') {
      SOMNUS.temporalSchism.onDebugLayerChange(targetLayer, isInstant);
    }

    emit(EVENTS.LAYER_CHANGE, {
      dreamLayer: targetLayer,
      instant: isInstant,
      source: 'debugSetLayer'
    });

    return {
      dreamLayer: state.dreamLayer,
      schismIntensity: state.schismIntensity,
      seamX: state.seamX,
      maxFog: state.pacing.maxFog,
      doppelganger: state.doppelganger
    };
  }

  function debugSetSubmersion(v) {
    var parsed = Number(v);
    var target = isFinite(parsed) ? MATH.clamp01(parsed) : 0.5;
    finishOpeningForDebug();
    if (SOMNUS.somaticDrowning && typeof SOMNUS.somaticDrowning.setSubmersionTarget === 'function') {
      SOMNUS.somaticDrowning.setSubmersionTarget(target);
    }
    state.submersionLevel = target;
    return {
      submersionLevel: state.submersionLevel,
      oxygenLevel: state.oxygenLevel
    };
  }

  function debugTriggerQuietFloor(instant) {
    var isInstant = instant === undefined ? true : !!instant;
    finishOpeningForDebug();
    if (state.falseAwakening && state.falseAwakening.active) {
      state.falseAwakening.active = false;
      state.falseAwakening.lightFlash = 0;
      state.falseAwakening.crackProgress = 0;
      state.falseAwakening.textBurn = 0;
    }
    if (state.inversion && state.inversion.active) {
      state.inversion.active = false;
      state.inversion.phosphene = 0;
      state.inversion.veilAlpha = 0;
    }
    state.stillnessSeconds = 0;
    var subTarget = Math.max(0.88, state.submersionLevel || 0);
    if (SOMNUS.somaticDrowning && typeof SOMNUS.somaticDrowning.setSubmersionTarget === 'function') {
      SOMNUS.somaticDrowning.setSubmersionTarget(subTarget);
    }
    state.submersionLevel = subTarget;

    var qf = state.quietFloor;
    qf.active = true;
    qf.surrenderSeconds = 11.0;
    qf.elapsed = isInstant ? 2.5 : 0;
    qf.graceTimer = 0.85;
    qf.shatterTimer = 0;
    qf.shatterFlash = 0;
    qf.count = (qf.count || 0) + 1;
    if (isInstant) {
      qf.progress = 1.0;
      state.quietFloorProgress = 1.0;
      state.eyelidOpen = 0.52;
      state.eyelidTarget = 0.52;
      state.eyelidBloodshot = 0.14;
      state.heartbeatBpm = 32;
      state.pacing.maxFog = 0.10;
      if (state.visualWeights) {
        state.visualWeights.tier1Climax = 1.0;
        state.visualWeights.fogCap = 0.10;
        state.visualWeights.ambientDust = 0.20;
        state.visualWeights.cueWeight = 0.0;
        state.visualWeights.relicWeight = 0.16;
        state.visualWeights.fossilWeight = 0.30;
        state.visualWeights.tier4Detail = 0.26;
      }
    }
    emit(EVENTS.QUIET_FLOOR, {
      phase: 'enter',
      instant: isInstant,
      count: qf.count,
      time: state.time
    });
    return {
      active: qf.active,
      quietFloorProgress: state.quietFloorProgress,
      submersionLevel: state.submersionLevel,
      heartbeatBpm: state.heartbeatBpm
    };
  }

  function debugCapturePlate() {
    if (SOMNUS.dreamArchive && typeof SOMNUS.dreamArchive.triggerCapture === 'function') {
      return SOMNUS.dreamArchive.triggerCapture('debug');
    }
    return false;
  }

  function debugRestartFromBeginning() {
    storage.resetMemory();
    if (SOMNUS.psycheErosion && typeof SOMNUS.psycheErosion.reset === 'function') {
      SOMNUS.psycheErosion.reset();
    }
    if (SOMNUS.temporalSchism && typeof SOMNUS.temporalSchism.reset === 'function') {
      SOMNUS.temporalSchism.reset();
    }
    if (SOMNUS.tactileAbyss && typeof SOMNUS.tactileAbyss.reset === 'function') {
      SOMNUS.tactileAbyss.reset();
    }
    if (SOMNUS.webglEngine && typeof SOMNUS.webglEngine.clearFluid === 'function') {
      SOMNUS.webglEngine.clearFluid();
    }
    if (SOMNUS.webglEngine && typeof SOMNUS.webglEngine.clearFog === 'function') {
      SOMNUS.webglEngine.clearFog();
    }
    if (SOMNUS.glyphSculptor && typeof SOMNUS.glyphSculptor.resetToOpening === 'function') {
      SOMNUS.glyphSculptor.resetToOpening();
    }
    state.eyelidOpen = 0.0;
    state.submersionLevel = 0.08;
    state.dollyZoomTarget = 0;
    state.dollyZoom = 0;
    state.focusDepth = 0.42;
    state.targetFocusDepth = 0.42;
    state.irisExposure = 0.62;
    state.purkinjeFactor = 0.24;
    opticalBaseFocus = 0.42;
    return { dreamLayer: state.dreamLayer, openingActive: state.opening.active };
  }

  var SOMNUS = global.SOMNUS || {};
  SOMNUS.VERSION = '3.0.0-museum-edition';
  SOMNUS.STAGE = 16;
  SOMNUS.PALETTE = PALETTE;
  SOMNUS.MATH = MATH;
  SOMNUS.EVENTS = EVENTS;
  SOMNUS.state = state;
  SOMNUS.computeMaxDpr = computeMaxDpr;
  SOMNUS.on = on;
  SOMNUS.off = off;
  SOMNUS.once = once;
  SOMNUS.emit = emit;
  SOMNUS.storage = storage;
  SOMNUS.probeGPU = probeGPU;
  SOMNUS.pushRipple = pushRipple;
  SOMNUS.triggerMoonTear = triggerMoonTear;
  SOMNUS.tick = tick;
  SOMNUS.boot = boot;
  SOMNUS.debugSetLayer = debugSetLayer;
  SOMNUS.debugSetSubmersion = debugSetSubmersion;
  SOMNUS.debugTriggerQuietFloor = debugTriggerQuietFloor;
  SOMNUS.debugCapturePlate = debugCapturePlate;
  SOMNUS.debugRestartFromBeginning = debugRestartFromBeginning;

  global.SOMNUS = SOMNUS;

  if (global.document && typeof global.document.addEventListener === 'function') {
    if (global.document.readyState === 'complete') {
      global.setTimeout(boot, 0);
    } else {
      global.document.addEventListener('DOMContentLoaded', boot, { once: true });
      if (typeof global.addEventListener === 'function') {
        global.addEventListener('load', boot, { once: true });
      }
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);

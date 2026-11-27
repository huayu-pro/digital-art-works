(function (global) {
  'use strict';

  var SOMNUS = global.SOMNUS;
  if (!SOMNUS) {
    return;
  }

  var MATH = SOMNUS.MATH;
  var PALETTE = SOMNUS.PALETTE;
  var EVENTS = SOMNUS.EVENTS;
  var TWO_PI = Math.PI * 2;

  // Deterministic PRNG for organic silver-halide motion & delays
  var rngState = 0x4b8e2f91;
  function rand() {
    rngState = (rngState * 1664525 + 1013904223) >>> 0;
    return rngState / 4294967296;
  }

  // Warm dying ember color (#9A7B64) for the weeping lantern, desaturating toward lead-cold silver under Purkinje shift
  function emberRgba(alpha) {
    var st = SOMNUS.state;
    var purk = st && typeof st.purkinjeFactor === 'number' ? MATH.clamp01(st.purkinjeFactor) : 0;
    var faLight = st && st.falseAwakening ? MATH.clamp01(st.falseAwakening.lightFlash || 0) : 0;
    var effPurk = purk * (1.0 - faLight * 0.9);
    // Warm #9A7B64 (154, 123, 100) -> Scotopic lead-cold silver (116, 134, 146)
    var r = Math.round(MATH.lerp(154, 116, effPurk));
    var g = Math.round(MATH.lerp(123, 134, effPurk));
    var b = Math.round(MATH.lerp(100, 146, effPurk));
    return 'rgba(' + r + ',' + g + ',' + b + ',' + MATH.clamp01(alpha) + ')';
  }

  // ---------------------------------------------------------------------------
  // Constants
  // ---------------------------------------------------------------------------
  var RELIC_TYPES = ['lantern', 'pendulum', 'letter'];
  var RELIC_SLOT_COUNT = 2;
  var RELIC_HOVER_RADIUS = 0.11;
  var RELIC_HIGH_Y_LIMIT = 0.24;
  var RELIC_SNAP_HOLD_SEC = 1.6;

  var SLIP_WHISPERS = [
    ['挽', '不', '留'],
    ['光', '终', '散']
  ];
  var ECHO_WHISPERS = [
    ['谁', '在', '叩'],
    ['沉', '于', '无', '声']
  ];
  var WATERLOG_WHISPER = ['声', '止', '于', '静'];
  var LANTERN_DROWN_WHISPER = ['光', '已', '渐', '冷'];
  var PENDULUM_STALL_WHISPER = ['余', '声', '渐', '尽'];
  var LETTER_TEAR_WHISPER = ['空', '挽', '余', '光'];
  var EXHAUSTED_WHISPER = ['孤', '叩', '无', '声'];

  // 5 asymmetric underwater fate strings (D2 / A2 / Eb3 / F3 / C4 minor-9th drowned series)
  var STRING_NODES = 18;
  var STRING_SPECS = [
    { topX: 0.145, topY: 0.015, botX: 0.186, botY: 0.985, freq: 73.42,  parallax: 0.34, restAlpha: 0.11, phase: 0.4 },
    { topX: 0.278, topY: 0.025, botX: 0.244, botY: 0.975, freq: 110.00, parallax: 0.46, restAlpha: 0.13, phase: 1.7 },
    { topX: 0.716, topY: 0.020, botX: 0.748, botY: 0.980, freq: 155.56, parallax: 0.44, restAlpha: 0.14, phase: 2.9 },
    { topX: 0.804, topY: 0.030, botX: 0.778, botY: 0.970, freq: 174.61, parallax: 0.36, restAlpha: 0.12, phase: 4.1 },
    { topX: 0.892, topY: 0.040, botX: 0.858, botY: 0.960, freq: 261.63, parallax: 0.28, restAlpha: 0.09, phase: 5.3 }
  ];

  var MAX_MOTES = 180;
  var MAX_BUBBLES = 72;
  var MAX_RINGS = 28;
  var MAX_PENDING_ECHOES = 16;
  var MAX_PAPER_SHREDS = 64;

  // ---------------------------------------------------------------------------
  // Internal State & Zero-GC Pools
  // ---------------------------------------------------------------------------
  var initialized = false;
  var relicTypeCursor = 0;
  var slipWhisperIdx = 0;
  var echoWhisperIdx = 0;
  var whisperCooldown = 0;
  var waterlogWhisperCooldown = 0;

  var relics = [];
  var draggedRelic = null;
  var strings = [];
  var epScratch = { ax: 0, ay: 0, bx: 0, by: 0 };
  var relicHitScratch = { relic: null, dist: 0 };

  // Pointer history for string crossing detection
  var prevPtrX = 0.5;
  var prevPtrY = 0.5;
  var hasPrevPtr = false;

  // Abyssal echo-knock dialogue state
  var recentKnockTimes = [];
  var pendingEchoes = [];
  var fourEchoLockTimer = 0;
  var totalKnockCount = 0;

  // Pre-allocated dust / ash / black-silk peeling mote pool
  // kind: 0=lantern ash, 1=string silver dust, 2=letter black ink shred, 3=snap silver spark
  var mX = new Float32Array(MAX_MOTES);
  var mY = new Float32Array(MAX_MOTES);
  var mVx = new Float32Array(MAX_MOTES);
  var mVy = new Float32Array(MAX_MOTES);
  var mLife = new Float32Array(MAX_MOTES);
  var mMaxLife = new Float32Array(MAX_MOTES);
  var mSize = new Float32Array(MAX_MOTES);
  var mKind = new Uint8Array(MAX_MOTES);
  var moteCursor = 0;

  // Pre-allocated silver micro-bubble pool (independent of waterline)
  var bX = new Float32Array(MAX_BUBBLES);
  var bY = new Float32Array(MAX_BUBBLES);
  var bVx = new Float32Array(MAX_BUBBLES);
  var bVy = new Float32Array(MAX_BUBBLES);
  var bLife = new Float32Array(MAX_BUBBLES);
  var bMaxLife = new Float32Array(MAX_BUBBLES);
  var bRad = new Float32Array(MAX_BUBBLES);
  var bPhase = new Float32Array(MAX_BUBBLES);
  var bubbleCursor = 0;

  // Pre-allocated knock & deep abyssal echo rings
  var rings = [];

  // Pre-allocated torn wet-paper shred pool (28 fluttering pale shreds on rough pull)
  var pShredX = new Float32Array(MAX_PAPER_SHREDS);
  var pShredY = new Float32Array(MAX_PAPER_SHREDS);
  var pShredVx = new Float32Array(MAX_PAPER_SHREDS);
  var pShredVy = new Float32Array(MAX_PAPER_SHREDS);
  var pShredAng = new Float32Array(MAX_PAPER_SHREDS);
  var pShredSpin = new Float32Array(MAX_PAPER_SHREDS);
  var pShredLife = new Float32Array(MAX_PAPER_SHREDS);
  var pShredMaxLife = new Float32Array(MAX_PAPER_SHREDS);
  var pShredSize = new Float32Array(MAX_PAPER_SHREDS);
  var pShredCursor = 0;

  // ---------------------------------------------------------------------------
  // Pool Spawners
  // ---------------------------------------------------------------------------
  function spawnMote(x, y, vx, vy, maxLife, size, kind) {
    var i = moteCursor;
    moteCursor = (moteCursor + 1) % MAX_MOTES;
    mX[i] = x;
    mY[i] = y;
    mVx[i] = vx;
    mVy[i] = vy;
    mLife[i] = maxLife;
    mMaxLife[i] = maxLife;
    mSize[i] = size;
    mKind[i] = kind;
  }

  function spawnSilverBubbles(originX, originY, count) {
    var n = Math.max(1, Math.min(20, count || 12));
    for (var i = 0; i < n; i++) {
      var idx = bubbleCursor;
      bubbleCursor = (bubbleCursor + 1) % MAX_BUBBLES;
      var spreadX = (rand() - 0.5) * 0.055;
      var spreadY = (rand() - 0.5) * 0.045;
      bX[idx] = MATH.clamp(originX + spreadX, 0.03, 0.97);
      bY[idx] = MATH.clamp(originY + spreadY, 0.04, 0.97);
      bVx[idx] = (rand() - 0.5) * 0.022;
      bVy[idx] = -(0.048 + rand() * 0.075);
      bMaxLife[idx] = 1.6 + rand() * 1.9;
      bLife[idx] = bMaxLife[idx];
      bRad[idx] = 1.3 + Math.pow(rand(), 1.5) * 3.8;
      bPhase[idx] = rand() * TWO_PI;
    }
  }

  function spawnPaperShreds(originX, originY, count) {
    var n = Math.max(1, Math.min(32, count || 28));
    for (var i = 0; i < n; i++) {
      var idx = pShredCursor;
      pShredCursor = (pShredCursor + 1) % MAX_PAPER_SHREDS;
      var ang = rand() * TWO_PI;
      var spd = 0.015 + rand() * 0.055;
      pShredX[idx] = MATH.clamp(originX + (rand() - 0.5) * 0.032, 0.03, 0.97);
      pShredY[idx] = MATH.clamp(originY + (rand() - 0.5) * 0.036, 0.04, 0.97);
      pShredVx[idx] = Math.cos(ang) * spd;
      pShredVy[idx] = Math.sin(ang) * spd * 0.45 + 0.016 + rand() * 0.024;
      pShredAng[idx] = rand() * TWO_PI;
      pShredSpin[idx] = (rand() - 0.5) * 3.8;
      pShredMaxLife[idx] = 2.6 + rand() * 2.1;
      pShredLife[idx] = pShredMaxLife[idx];
      pShredSize[idx] = 2.6 + rand() * 3.8;
    }
  }

  function spawnKnockRing(x, y, isEcho, isExtraFourth, echoAlphaScale, isSilentRing) {
    if (rings.length >= MAX_RINGS) {
      rings.shift();
    }
    rings.push({
      x: x,
      y: y,
      age: 0,
      maxAge: isSilentRing ? 3.4 : (isEcho ? (isExtraFourth ? 3.8 : 2.9) : 1.45),
      isEcho: !!isEcho,
      isExtraFourth: !!isExtraFourth,
      isSilentRing: !!isSilentRing,
      alphaScale: typeof echoAlphaScale === 'number' ? echoAlphaScale : 1.0,
      sinkRate: isSilentRing ? 0.008 : (isEcho ? (isExtraFourth ? -0.008 : -0.015) : 0.032),
      maxRadius: isSilentRing ? 0.088 : (isEcho ? (isExtraFourth ? 0.145 : 0.115) : 0.068)
    });
  }

  // ---------------------------------------------------------------------------
  // System 1: Draggable Sinking Memory Relics
  // ---------------------------------------------------------------------------
  function pickRelicSpawnX(slotIndex) {
    // Alternate left-mid and right-mid corridors, avoiding lunar gauge (x<0.12), blind moon center, and right edge
    if (slotIndex === 0) {
      return 0.21 + rand() * 0.15;
    }
    return 0.64 + rand() * 0.16;
  }

  function createRelicSlot(slotIndex) {
    return {
      slot: slotIndex,
      active: false,
      type: 'lantern',
      x: 0.28,
      y: 0.36,
      vx: 0,
      vy: 0,
      anchorX: 0.28,
      alpha: 0,
      age: 0,
      glowLife: 1.0,
      hoverGlow: 0,
      grabbed: false,
      uncatchable: false,
      slipCooldown: 0,
      respawnTimer: slotIndex === 0 ? 1.4 : 6.2,
      pullDuration: 0,
      grabStartY: 0.5,
      highHoldTime: 0,
      tension: 0,
      soakFatigue: 0,
      // Snap visual remnants (severed viscous filament drifting downward, zero elastic rebound)
      snapFlash: 0,
      snapPtrX: 0.5,
      snapPtrY: 0.5,
      snapRelX: 0.5,
      snapRelY: 0.5,
      // Per-type organic motion parameters
      seed: rand() * 100.0,
      swingAngle: (rand() - 0.5) * 0.24,
      swingAmp: 0.18 + rand() * 0.08,
      swingPhase: rand() * TWO_PI,
      tilt: 0,
      moteAccum: 0,
      // Stage 14 material differentiation states
      extinguished: false,
      submergedSec: 0,
      smokeCount: 0,
      pendulumActive: false,
      pendulumHalfSwings: 0,
      pendulumStalled: false,
      letterHoldSec: 0,
      letterDissolveFade: 1.0
    };
  }

  function spawnRelicInSlot(r, initialY) {
    var nextType = RELIC_TYPES[relicTypeCursor % RELIC_TYPES.length];
    relicTypeCursor += 1;

    // Avoid identical type simultaneously across both slots
    for (var i = 0; i < relics.length; i++) {
      if (relics[i] !== r && relics[i].active && relics[i].type === nextType) {
        nextType = RELIC_TYPES[relicTypeCursor % RELIC_TYPES.length];
        relicTypeCursor += 1;
        break;
      }
    }

    r.active = true;
    r.type = nextType;
    r.x = pickRelicSpawnX(r.slot);
    r.anchorX = r.x;
    r.y = initialY !== undefined ? initialY : (0.28 + rand() * 0.15);
    r.vx = 0;
    r.vy = 0.008;
    r.alpha = 0;
    r.age = 0;
    r.glowLife = 1.0;
    r.hoverGlow = 0;
    r.grabbed = false;
    r.uncatchable = false;
    r.slipCooldown = 0;
    r.pullDuration = 0;
    r.highHoldTime = 0;
    r.tension = 0;
    r.soakFatigue = 0;
    r.snapFlash = 0;
    r.seed = rand() * 100.0;
    r.swingAngle = (rand() - 0.5) * 0.22;
    r.swingAmp = 0.17 + rand() * 0.07;
    r.swingPhase = rand() * TWO_PI;
    r.tilt = 0;
    r.moteAccum = 0;
    r.extinguished = false;
    r.submergedSec = 0;
    r.smokeCount = 0;
    r.pendulumActive = false;
    r.pendulumHalfSwings = 0;
    r.pendulumStalled = false;
    r.letterHoldSec = 0;
    r.letterDissolveFade = 1.0;
  }

  function emitClinicalWhisper(source, chars, x, y, duration) {
    SOMNUS.emit(EVENTS.GLYPH_WHISPER, {
      source: source,
      chars: chars,
      x: MATH.clamp(x, 0.26, 0.74),
      y: MATH.clamp(y, 0.30, 0.74),
      duration: duration || 3.4
    });
  }

  function emitRelicWhisper(r) {
    if (whisperCooldown > 0) {
      return;
    }
    whisperCooldown = 4.8;
    var chars = SLIP_WHISPERS[slipWhisperIdx % SLIP_WHISPERS.length];
    slipWhisperIdx += 1;

    SOMNUS.emit(EVENTS.GLYPH_WHISPER, {
      source: 'relic-slip',
      chars: chars,
      x: MATH.clamp(r.x, 0.28, 0.72),
      y: MATH.clamp(r.y + 0.10, 0.34, 0.74),
      duration: 3.4
    });
  }

  function slipRelic(r, reason) {
    if (!r || !r.grabbed) {
      return;
    }
    var st = SOMNUS.state;
    var liftedDelta = r.grabStartY - r.y;
    var wasMeaningful = reason === 'snap' || r.pullDuration > 0.30 || liftedDelta > 0.045;

    r.grabbed = false;
    if (draggedRelic === r) {
      draggedRelic = null;
    }

    r.snapFlash = reason === 'snap' ? 1.0 : (wasMeaningful ? 0.72 : 0.32);
    r.snapPtrX = st.pointer ? st.pointer.x : r.x;
    r.snapPtrY = st.pointer ? st.pointer.y : Math.max(0.05, r.y - 0.08);
    r.snapRelX = r.x;
    r.snapRelY = r.y;

    var prevTension = r.tension;
    r.tension = 0;
    r.highHoldTime = 0;

    if (reason === 'snap') {
      r.glowLife = Math.max(0.14, r.glowLife * 0.30);
      r.uncatchable = true;
      r.vy = Math.max(r.vy, 0.030);
      r.soakFatigue = 1.0;
      spawnSilverBubbles(r.x, r.y, 15);
      for (var k = 0; k < 10; k++) {
        var ang = rand() * TWO_PI;
        spawnMote(
          r.x + (rand() - 0.5) * 0.025,
          r.y + (rand() - 0.5) * 0.025,
          Math.cos(ang) * 0.022,
          Math.sin(ang) * 0.018 - 0.015,
          1.4 + rand() * 1.3,
          1.1 + rand() * 1.4,
          3
        );
      }
      SOMNUS.pushRipple(r.x, r.y, 0.42);
      emitRelicWhisper(r);
    } else if (wasMeaningful) {
      r.glowLife = Math.max(0.16, r.glowLife * 0.44);
      r.slipCooldown = 1.9;
      if (r.glowLife < 0.24) {
        r.uncatchable = true;
      }
      r.vy = Math.max(r.vy, 0.024);
      r.soakFatigue = MATH.clamp01(r.soakFatigue + 0.35);
      spawnSilverBubbles(r.x, r.y, 11);
      SOMNUS.pushRipple(r.x, r.y, 0.30);
      emitRelicWhisper(r);
    } else {
      r.slipCooldown = 0.45;
      r.vy = Math.max(r.vy, 0.015);
      spawnSilverBubbles(r.x, r.y, 5);
    }

    if (r.type === 'pendulum' && !r.pendulumStalled) {
      r.pendulumActive = true;
      r.pendulumHalfSwings = 4 + (rand() < 0.5 ? 2 : 0); // 2~3 slow heavy swings
      r.swingAmp = MATH.clamp(Math.max(r.swingAmp, 0.24), 0.20, 0.36);
    }

    SOMNUS.emit(EVENTS.RELIC_SLIP, {
      type: r.type,
      reason: reason || 'release',
      meaningful: wasMeaningful,
      x: r.x,
      y: r.y,
      tension: prevTension,
      liftedDelta: liftedDelta,
      glowLife: r.glowLife,
      time: st.time
    });
  }

  function findClosestRelic(nx, ny, requireGrabbable) {
    var best = null;
    var bestDist = RELIC_HOVER_RADIUS;
    for (var i = 0; i < relics.length; i++) {
      var r = relics[i];
      if (!r.active || r.alpha < 0.18) {
        continue;
      }
      if (requireGrabbable && (r.uncatchable || r.slipCooldown > 0)) {
        continue;
      }
      var dx = nx - r.x;
      var dy = ny - r.y;
      var dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < bestDist) {
        bestDist = dist;
        best = r;
      }
    }
    if (!best) {
      return null;
    }
    relicHitScratch.relic = best;
    relicHitScratch.dist = bestDist;
    return relicHitScratch;
  }

  function tryGrabRelic(nx, ny) {
    var st = SOMNUS.state;
    var op = st.opening;
    if ((st.falseAwakening && st.falseAwakening.active) || (op && op.active && !op.lanternReleased)) {
      return false;
    }
    if (draggedRelic) {
      return true;
    }
    var hit = findClosestRelic(nx, ny, true);
    if (!hit) {
      return false;
    }
    var r = hit.relic;
    r.grabbed = true;
    r.pullDuration = 0;
    r.grabStartY = r.y;
    r.highHoldTime = 0;
    r.snapFlash = 0;
    draggedRelic = r;

    SOMNUS.emit(EVENTS.RELIC_GRAB, {
      type: r.type,
      x: r.x,
      y: r.y,
      time: st.time
    });
    return true;
  }

  function releaseRelic() {
    if (!draggedRelic) {
      return false;
    }
    slipRelic(draggedRelic, 'release');
    return true;
  }

  function updateRelics(st, dt) {
    var t = st.time;
    var visc = Math.max(1.0, st.viscosityMultiplier || 1.0);
    var ptrActive = !!(st.pointer && st.pointer.active);
    var ptrX = st.pointer ? st.pointer.x : 0.5;
    var ptrY = st.pointer ? st.pointer.y : 0.5;
    var openingActive = !!(st.opening && st.opening.active);
    var faActive = !!(st.falseAwakening && st.falseAwakening.active);
    var qfSuppress = !!(st.quietFloor && st.quietFloor.active) || (st.quietFloorProgress || 0) > 0.35;

    if (faActive && draggedRelic) {
      slipRelic(draggedRelic, 'release');
    }

    var activeCount = 0;
    var hoveringRelic = false;
    var lanHeatX = 0.5;
    var lanHeatY = 0.5;
    var lanHeatStr = 0;

    for (var i = 0; i < relics.length; i++) {
      var r = relics[i];

      if (!r.active) {
        if (!openingActive && !faActive && !qfSuppress) {
          r.respawnTimer -= dt;
          if (r.respawnTimer <= 0) {
            spawnRelicInSlot(r);
          }
        }
        continue;
      }

      activeCount += 1;
      r.age += dt;
      if (r.slipCooldown > 0) {
        r.slipCooldown = Math.max(0, r.slipCooldown - dt);
      }
      if (r.snapFlash > 0) {
        r.snapFlash = MATH.expDecay(r.snapFlash, 2.35, dt);
        r.snapPtrY += 0.025 * dt;
        r.snapRelY += 0.032 * dt;
        if (r.snapFlash < 0.008) {
          r.snapFlash = 0;
        }
      }

      // Smooth fade-in from mist and fade-out at bottom abyss
      var enterAlpha = MATH.viscousSettle(MATH.clamp01(r.age / 2.6), 2.8);
      var exitAlpha = 1.0 - MATH.smoothstep(0.86, 1.04, r.y);
      r.alpha = MATH.clamp01(enterAlpha * exitAlpha);

      // Proximity hover check (< 0.11)
      var distToPtr = 9.0;
      if (ptrActive && !r.uncatchable && r.slipCooldown <= 0) {
        var hdx = ptrX - r.x;
        var hdy = ptrY - r.y;
        distToPtr = Math.sqrt(hdx * hdx + hdy * hdy);
      }
      var isHover = r.grabbed || distToPtr < RELIC_HOVER_RADIUS;
      if (isHover) {
        hoveringRelic = true;
      }
      var targetHover = r.grabbed
        ? 1.0
        : (distToPtr < RELIC_HOVER_RADIUS ? (1.0 - MATH.smoothstep(0.025, RELIC_HOVER_RADIUS, distToPtr)) : 0);
      r.hoverGlow = MATH.damp(r.hoverGlow, targetHover, isHover ? 4.8 : 2.2, dt);

      if (r.grabbed) {
        r.pullDuration += dt;
        var dx = ptrX - r.x;
        var dy = ptrY - r.y;
        var tetherLen = Math.sqrt(dx * dx + dy * dy);

        // Stage 14 Material Differentiation:
        //   pendulum = 2.2x heavy wet-iron drag; letter = featherweight fragile wet paper; lantern = balanced warm brass
        var matMass = r.type === 'pendulum' ? 2.2 : (r.type === 'letter' ? 0.55 : 1.0);

        // Hydrostatic resistance climbs sharply as user hauls relic up toward blind moon
        var altitudeWeight = MATH.smoothstep(0.76, 0.16, r.y);
        var gravPullY = (0.020 + 0.088 * altitudeWeight + 0.048 * r.soakFatigue) *
          (0.85 + 0.25 * (st.submersionLevel || 0)) *
          (r.type === 'pendulum' ? 1.85 : (r.type === 'letter' ? 0.52 : 1.0));
        var followLambda = (MATH.lerp(2.75, 1.08, altitudeWeight) / Math.sqrt(visc)) / matMass;

        // Overdamped viscous salvage velocity (zero spring overshoot)
        var desiredVx = dx * followLambda;
        var desiredVy = dy * followLambda + gravPullY;
        var maxV = r.type === 'pendulum' ? 0.34 : (r.type === 'letter' ? 0.78 : 0.58);
        r.vx = MATH.damp(r.vx, MATH.clamp(desiredVx, -maxV, maxV), r.type === 'pendulum' ? 3.4 : 4.6, dt);
        r.vy = MATH.damp(r.vy, MATH.clamp(desiredVy, -maxV, 0.42), r.type === 'pendulum' ? 3.2 : 4.4, dt);

        r.x = MATH.clamp(r.x + r.vx * dt, 0.08, 0.92);
        r.y = MATH.clamp(r.y + r.vy * dt, 0.12, 0.94);

        var pullSpeed = Math.sqrt(r.vx * r.vx + r.vy * r.vy);

        // Material 3: Dissolving Blank Letter — rough fast pull (> 0.42) tears into 28 pale shreds;
        // gentle slow cradling preserves it for 3.5s before dissolving into clear water mist
        if (r.type === 'letter') {
          if (r.pullDuration > 0.08 && pullSpeed > 0.42) {
            r.grabbed = false;
            if (draggedRelic === r) {
              draggedRelic = null;
            }
            r.active = false;
            r.alpha = 0;
            r.respawnTimer = 3.2 + rand() * 2.2;
            spawnPaperShreds(r.x, r.y, 28);
            SOMNUS.pushRipple(r.x, r.y, 0.28);
            SOMNUS.emit(EVENTS.LETTER_TORN, { x: r.x, y: r.y, pullSpeed: pullSpeed, time: t });
            continue;
          }
          r.letterHoldSec += dt;
          if (r.letterHoldSec > 2.3) {
            r.letterDissolveFade = MATH.clamp01(1.0 - (r.letterHoldSec - 2.3) / 1.2);
          }
          if (r.letterHoldSec >= 3.5) {
            r.grabbed = false;
            if (draggedRelic === r) {
              draggedRelic = null;
            }
            r.active = false;
            r.alpha = 0;
            r.respawnTimer = 3.2 + rand() * 2.0;
            for (var lm = 0; lm < 18; lm++) {
              var lAng = rand() * TWO_PI;
              spawnMote(
                r.x + (rand() - 0.5) * 0.03,
                r.y + (rand() - 0.5) * 0.03,
                Math.cos(lAng) * 0.015,
                -(0.008 + rand() * 0.016),
                1.8 + rand() * 1.4,
                1.4 + rand() * 2.0,
                1
              );
            }
            emitClinicalWhisper('letter-dissolved', LETTER_TEAR_WHISPER, r.x, r.y + 0.08, 3.2);
            continue;
          }
        }

        // Track high-altitude filament strain (y < 0.24 for > 1.6s -> wet filament silently snaps!)
        if (r.y < RELIC_HIGH_Y_LIMIT) {
          r.highHoldTime += dt;
        } else {
          r.highHoldTime = Math.max(0, r.highHoldTime - dt * 0.45);
        }

        var strainBoost = r.type === 'pendulum' ? 1.32 : 1.0;
        var pullStrain = MATH.clamp01((tetherLen / 0.155 + altitudeWeight * 0.42 + (r.highHoldTime / RELIC_SNAP_HOLD_SEC) * 0.55) * strainBoost);
        r.tension = MATH.damp(r.tension, pullStrain, 6.2, dt);
        r.soakFatigue = MATH.clamp01(r.soakFatigue + dt * (0.055 + 0.14 * altitudeWeight));

        // Gentle glow revival while held, yet dimming slightly under peak high-altitude strain
        var strainFlicker = r.highHoldTime > 0.6 ? (1.0 - 0.28 * (r.highHoldTime / RELIC_SNAP_HOLD_SEC)) : 1.0;
        r.glowLife = MATH.damp(r.glowLife, Math.min(1.0, Math.max(r.glowLife, 0.82) * strainFlicker), 1.4, dt);

        if (r.highHoldTime >= RELIC_SNAP_HOLD_SEC) {
          slipRelic(r, 'snap');
        }
      } else {
        // Default state: slow, irreversible descent into bottomless black sea + Stage 12 tank slosh inertia
        var deepFactor = MATH.smoothstep(0.32, 0.98, r.y);
        var baseSink = r.uncatchable
          ? (0.028 + 0.014 * deepFactor)
          : (0.0115 + 0.0055 * deepFactor + 0.004 * (st.submersionLevel || 0));
        if (r.type === 'lantern' && !r.extinguished && (st.palmWarmthIntensity || 0) > 0.12) {
          var psyW = st.psyche;
          var wDist = Math.hypot(r.x - (psyW ? psyW.palmWarmthX : ptrX), r.y - (psyW ? psyW.palmWarmthY : ptrY));
          if (wDist < 0.14) {
            baseSink *= MATH.lerp(1.0, 0.55, (1.0 - wDist / 0.14) * MATH.clamp01(st.palmWarmthIntensity));
          }
        }
        var sloshVel = st.tankSloshVel || 0;
        var tankTilt = st.tankTilt || 0;
        var sloshPushX = -sloshVel * 0.095 + tankTilt * 0.026;
        var swayVx = Math.sin(t * 0.42 + r.seed) * 0.0075 + Math.cos(t * 0.23 + r.seed * 1.7) * 0.004 + sloshPushX;

        r.vx = MATH.damp(r.vx, swayVx, 1.8 * visc, dt);
        r.vy = MATH.damp(r.vy, baseSink / Math.pow(visc, 0.25), 1.6, dt);
        r.x = MATH.clamp(r.x + r.vx * dt, 0.11, 0.89);
        r.y += r.vy * dt;
        r.tension = MATH.expDecay(r.tension, 4.5, dt);

        // Faint glow dims steadily as relic sinks deeper
        var depthDim = 1.0 - MATH.smoothstep(0.45, 1.02, r.y) * 0.72;
        if (r.glowLife > depthDim) {
          r.glowLife = MATH.damp(r.glowLife, depthDim, 0.45, dt);
        }
      }

      // Material 1: Weeping Lantern — emits fog-melting heat; underwater > 1.5s extinguishes & vents straight vertical smoke
      if (r.type === 'lantern' && !r.extinguished) {
        var waterTopAtRelic = 1.0 - ((st.submersionLevel || 0) + (r.x - 0.5) * (st.tankTilt || 0) * 0.28);
        if (r.y > waterTopAtRelic + 0.015) {
          r.submergedSec += dt;
          if (r.submergedSec >= 1.5) {
            r.extinguished = true;
            r.uncatchable = true;
            r.glowLife = 0;
            r.smokeCount = 16;
            if (r.grabbed) {
              slipRelic(r, 'drown');
            }
            spawnSilverBubbles(r.x, r.y, 10);
            SOMNUS.emit(EVENTS.LANTERN_DROWNED, { x: r.x, y: r.y, time: t });
          }
        } else {
          r.submergedSec = Math.max(0, r.submergedSec - dt * 0.5);
        }

        if (!r.extinguished && (r.grabbed || r.glowLife > 0.25)) {
          var lStr = r.grabbed ? 0.92 : (0.45 * r.glowLife);
          if (lStr > lanHeatStr) {
            lanHeatStr = lStr;
            lanHeatX = r.x;
            lanHeatY = r.y;
          }
        }
      }

      // Vertical straight pale/ash smoke plume after lantern drowns underwater
      if (r.type === 'lantern' && r.extinguished && r.smokeCount > 0) {
        r.moteAccum += dt;
        if (r.moteAccum >= 0.065) {
          r.moteAccum = 0;
          r.smokeCount -= 1;
          spawnMote(
            r.x + (rand() - 0.5) * 0.004,
            r.y - 0.022,
            0,
            -(0.058 + rand() * 0.024),
            2.4 + rand() * 1.2,
            1.1 + rand() * 0.8,
            4
          );
        }
      }

      // Per-relic secondary physical motion & ambient shedding motes (coupled to tank tilt & slosh)
      var relicSloshTilt = (st.tankTilt || 0) * 0.28 - (st.tankSloshVel || 0) * 0.14;
      r.tilt = MATH.damp(r.tilt, MATH.clamp(-r.vx * 2.4 + relicSloshTilt, -0.52, 0.52), 2.8, dt);
      if (r.type === 'pendulum') {
        if (r.pendulumStalled) {
          r.swingAmp = MATH.expDecay(r.swingAmp, 4.0, dt);
          r.swingAngle = MATH.damp(r.swingAngle, r.tilt * 0.12, 2.2, dt);
        } else if (r.pendulumActive && !r.grabbed) {
          var prevSin = Math.sin(r.swingPhase);
          r.swingPhase += dt * (2.15 / Math.sqrt(visc));
          var curSin = Math.sin(r.swingPhase);
          // Crossed lowest point -> halve swing amplitude & toll rusty deep-sea iron bell
          if ((prevSin < 0 && curSin >= 0) || (prevSin > 0 && curSin <= 0)) {
            r.swingAmp *= 0.5;
            r.pendulumHalfSwings -= 1;
            SOMNUS.pushRipple(r.x, r.y, MATH.clamp(0.18 + r.swingAmp * 0.9, 0.14, 0.42));
            SOMNUS.emit(EVENTS.PENDULUM_TOLL, {
              x: r.x,
              y: r.y,
              amp: r.swingAmp,
              remaining: Math.max(0, r.pendulumHalfSwings),
              time: t
            });
            if (r.pendulumHalfSwings <= 0) {
              r.pendulumActive = false;
              r.pendulumStalled = true;
              r.swingAmp = 0;
              SOMNUS.emit(EVENTS.PENDULUM_STALLED, { x: r.x, y: r.y, time: t });
            }
          }
          r.swingAngle = curSin * r.swingAmp + r.tilt * 0.35;
        } else {
          r.swingPhase += dt * (1.28 / Math.sqrt(visc));
          var sloshAmpBoost = Math.abs(st.tankSloshVel || 0) * 0.12;
          if (sloshAmpBoost > 0.01) {
            r.swingAmp = Math.min(0.38, r.swingAmp + sloshAmpBoost * dt * 2.2);
          }
          r.swingAmp = MATH.damp(r.swingAmp, 0.024, 0.085, dt);
          r.swingAngle = Math.sin(r.swingPhase) * r.swingAmp + r.tilt * 0.65;
        }
      }

      r.moteAccum += dt;
      if (r.type === 'lantern' && !r.extinguished && r.moteAccum >= (r.grabbed ? 0.14 : 0.24)) {
        r.moteAccum = 0;
        spawnMote(
          r.x + (rand() - 0.5) * 0.022,
          r.y + (rand() - 0.5) * 0.018,
          (rand() - 0.5) * 0.012 + r.vx * 0.2,
          -(0.008 + rand() * 0.014),
          2.0 + rand() * 2.2,
          0.9 + rand() * 1.4,
          0
        );
      } else if (r.type === 'letter' && r.moteAccum >= (r.grabbed ? 0.10 : 0.19)) {
        r.moteAccum = 0;
        spawnMote(
          r.x + (rand() - 0.5) * 0.042,
          r.y + 0.018 + (rand() - 0.5) * 0.016,
          (rand() - 0.5) * 0.014 + r.vx * 0.25,
          0.010 + rand() * 0.018,
          1.9 + rand() * 2.1,
          1.2 + rand() * 1.8,
          2
        );
      }

      // Dissolved into bottomless abyss -> schedule next relic
      if (r.y > 1.07 && !r.grabbed) {
        r.active = false;
        r.alpha = 0;
        r.respawnTimer = 2.6 + rand() * 2.4;
      }
    }

    // Sync state.hoverTarget & state.tactile for fluid shader & audio engine
    var tac = st.tactile;
    if (tac) {
      tac.activeRelicCount = activeCount;
      tac.lanternHeatX = lanHeatX;
      tac.lanternHeatY = lanHeatY;
      tac.lanternHeatStrength = MATH.damp(tac.lanternHeatStrength || 0, lanHeatStr, 5.0, dt);
      if (draggedRelic) {
        tac.relicDragActive = true;
        tac.relicType = draggedRelic.type;
        tac.relicTension = MATH.clamp01(draggedRelic.tension);
        tac.relicPullX = draggedRelic.x;
        tac.relicPullY = draggedRelic.y;
        tac.relicPullVx = draggedRelic.vx;
        tac.relicPullVy = draggedRelic.vy;
        var upwardBoost = draggedRelic.vy < -0.01 ? MATH.clamp01(-draggedRelic.vy * 4.5) : 0;
        var targetInject = MATH.clamp01(0.32 + 0.58 * draggedRelic.tension + 0.35 * upwardBoost);
        tac.relicFluidInject = MATH.damp(tac.relicFluidInject, targetInject, 5.0, dt);
      } else {
        tac.relicDragActive = false;
        tac.relicType = '';
        tac.relicTension = MATH.expDecay(tac.relicTension, 5.2, dt);
        tac.relicFluidInject = MATH.expDecay(tac.relicFluidInject, 3.6, dt);
      }
    }

    // Hover target priority (respects reset ring & audio wire if hovered)
    if (st.resetRing && st.resetRing.hover) {
      st.hoverTarget = 'reset';
    } else if (st.audio && st.audio.wireHover) {
      st.hoverTarget = 'audioWire';
    } else if (hoveringRelic) {
      st.hoverTarget = 'relic';
    } else if (st.hoverTarget === 'relic' || st.hoverTarget === 'reset' || st.hoverTarget === 'audioWire') {
      st.hoverTarget = null;
    }
  }

  // ---------------------------------------------------------------------------
  // System 2: 5 Pluckable Underwater Fate Strings (18-node 1D Viscous Wave)
  // ---------------------------------------------------------------------------
  function createStrings() {
    strings = [];
    for (var i = 0; i < STRING_SPECS.length; i++) {
      var sp = STRING_SPECS[i];
      strings.push({
        index: i,
        topX: sp.topX,
        topY: sp.topY,
        botX: sp.botX,
        botY: sp.botY,
        baseFreq: sp.freq,
        parallax: sp.parallax,
        restAlpha: sp.restAlpha,
        phase: sp.phase,
        waterlog: 0,
        hoverGlow: 0,
        hoverT: 0.5,
        hoverDist: 1.0,
        energy: 0,
        pluckCooldown: 0,
        bowCooldown: 0,
        disp: new Float32Array(STRING_NODES),
        vel: new Float32Array(STRING_NODES),
        tmpDisp: new Float32Array(STRING_NODES)
      });
    }
  }

  function getStringEndpoints(s, yaw, out) {
    var shift = -(yaw || 0) * 0.24 * s.parallax;
    var dst = out || { ax: 0, ay: 0, bx: 0, by: 0 };
    dst.ax = MATH.clamp(s.topX + shift, 0.06, 0.94);
    dst.ay = s.topY;
    dst.bx = MATH.clamp(s.botX + shift * 1.15, 0.06, 0.94);
    dst.by = s.botY;
    return dst;
  }

  function pluckString(s, tHit, dirSign, speed, bowing, hitX, hitY) {
    var st = SOMNUS.state;
    var intensity = MATH.clamp01((speed * 0.34) + (bowing ? 0.32 : 0.14));
    var maxAmp = bowing ? 0.028 : 0.022;
    var amp = (0.008 + maxAmp * intensity) * (1.0 - 0.32 * s.waterlog);

    // Smooth Gaussian displacement + heavy underwater velocity impulse across 18 nodes
    var centerNode = MATH.clamp(tHit * (STRING_NODES - 1), 1.5, STRING_NODES - 2.5);
    var sigma = bowing ? 2.8 : 2.1;
    var inv2Sig2 = 1.0 / (2.0 * sigma * sigma);
    for (var n = 1; n < STRING_NODES - 1; n++) {
      var dn = n - centerNode;
      var env = Math.exp(-(dn * dn) * inv2Sig2);
      var endMask = Math.sin((n / (STRING_NODES - 1)) * Math.PI);
      s.disp[n] = MATH.clamp(s.disp[n] + dirSign * amp * env * endMask * 0.72, -0.045, 0.045);
      s.vel[n] += dirSign * amp * env * endMask * (bowing ? 2.6 : 4.2);
    }

    // Irreversible "instrument drowning" — each pluck permanently soaks & loosens tension
    s.waterlog = MATH.clamp01(s.waterlog + (bowing ? 0.032 : 0.064) + intensity * 0.026);
    if (s.waterlog >= 0.65 && waterlogWhisperCooldown <= 0 && whisperCooldown <= 0) {
      waterlogWhisperCooldown = 14.0;
      whisperCooldown = 4.2;
      SOMNUS.emit(EVENTS.GLYPH_WHISPER, {
        source: 'string-waterlog',
        chars: WATERLOG_WHISPER,
        x: MATH.clamp(hitX, 0.26, 0.74),
        y: MATH.clamp(hitY, 0.30, 0.72),
        duration: 3.5
      });
    }
    s.energy = Math.min(1.0, Math.max(s.energy, 0.42 + intensity * 0.58));
    s.pluckCooldown = bowing ? 0.28 : 0.17;

    // Shed delicate fine silver dust along the plucked node
    var dustCount = bowing ? 4 : 8;
    for (var d = 0; d < dustCount; d++) {
      spawnMote(
        MATH.clamp01(hitX + (rand() - 0.5) * 0.014),
        MATH.clamp01(hitY + (rand() - 0.5) * 0.045),
        dirSign * (0.008 + rand() * 0.024) + (rand() - 0.5) * 0.010,
        -(0.006 + rand() * 0.016),
        1.5 + rand() * 1.8,
        0.85 + rand() * 1.25,
        1
      );
    }

    var detuneCents = -65.0 * s.waterlog;
    SOMNUS.emit(EVENTS.STRING_PLUCK, {
      index: s.index,
      baseFreq: s.baseFreq,
      waterlog: s.waterlog,
      detuneCents: detuneCents,
      intensity: intensity,
      hitT: tHit,
      x: hitX,
      y: hitY,
      bowing: !!bowing,
      time: st.time
    });
  }

  function updateStrings(st, dt) {
    var ptrActive = !!(st.pointer && st.pointer.active);
    var ptrX = st.pointer ? st.pointer.x : 0.5;
    var ptrY = st.pointer ? st.pointer.y : 0.5;
    if (!hasPrevPtr) {
      prevPtrX = ptrX;
      prevPtrY = ptrY;
      hasPrevPtr = true;
    }

    var ptrDown = !!(st.pointer && st.pointer.leftDown && !(st.resetRing && st.resetRing.holding));
    var ptrSpeed = st.pointer ? (st.pointer.speed || 0) : 0;
    var rawMoveX = ptrX - prevPtrX;
    var rawMoveY = ptrY - prevPtrY;
    var rawMove = Math.sqrt(rawMoveX * rawMoveX + rawMoveY * rawMoveY);
    var instSpeed = Math.max(ptrSpeed, dt > 0.0001 ? rawMove / dt : 0);

    var yaw = st.cameraYaw || 0;
    var visc = Math.max(1.0, st.viscosityMultiplier || 1.0);
    var substeps = 3;
    var subDt = dt / substeps;
    var faActive = !!(st.falseAwakening && st.falseAwakening.active);
    var op = st.opening;
    var openingLocked = !!(op && op.active && (op.elapsed || 0) < 6.5);

    var totalEnergy = 0;
    var totalWaterlog = 0;
    var hoveringAnyString = false;

    for (var i = 0; i < strings.length; i++) {
      var s = strings[i];
      if (s.pluckCooldown > 0) {
        s.pluckCooldown = Math.max(0, s.pluckCooldown - dt);
      }
      if (s.bowCooldown > 0) {
        s.bowCooldown = Math.max(0, s.bowCooldown - dt);
      }

      var ep = getStringEndpoints(s, yaw, epScratch);
      var segX = ep.bx - ep.ax;
      var segY = ep.by - ep.ay;
      var segLen = Math.sqrt(segX * segX + segY * segY) || 1.0;
      var tx = segX / segLen;
      var ty = segY / segLen;
      // Right-hand normal to the string
      var nx = ty;
      var ny = -tx;

      // Project previous & current pointer onto string axis
      var p0x = prevPtrX - ep.ax;
      var p0y = prevPtrY - ep.ay;
      var p1x = ptrX - ep.ax;
      var p1y = ptrY - ep.ay;

      var t0 = (p0x * tx + p0y * ty) / segLen;
      var t1 = (p1x * tx + p1y * ty) / segLen;
      var d0 = p0x * nx + p0y * ny;
      var d1 = p1x * nx + p1y * ny;

      var tClamped = MATH.clamp01(t1);
      var absDist = Math.abs(d1);

      // Proximity cold mercury glow + subtle water-attraction toward cursor
      var nearStr = ptrActive && t1 > 0.02 && t1 < 0.98 && absDist < 0.05;
      if (nearStr) {
        hoveringAnyString = true;
      }
      s.hoverT = tClamped;
      s.hoverDist = absDist;
      var targetGlow = nearStr ? (1.0 - MATH.smoothstep(0.006, 0.05, absDist)) : 0;
      s.hoverGlow = MATH.damp(s.hoverGlow, targetGlow, nearStr ? 6.5 : 2.6, dt);

      if (nearStr && !draggedRelic && !faActive && !openingLocked) {
        var attractSign = d1 >= 0 ? 1 : -1;
        var attractForce = (1.0 - absDist / 0.05) * 0.012 * dt;
        var cNode = MATH.clamp(tClamped * (STRING_NODES - 1), 1, STRING_NODES - 2);
        for (var an = 1; an < STRING_NODES - 1; an++) {
          var ad = an - cNode;
          var aEnv = Math.exp(-(ad * ad) / 4.5);
          s.vel[an] += attractSign * attractForce * aEnv * 18.0;
        }
      }

      // Zero-barrier crossing pluck (no click needed; never blocks pointer)
      if (ptrActive && !faActive && !openingLocked && !(st.resetRing && st.resetRing.holding)) {
        var crossed = (d0 * d1 <= 0) && (Math.abs(d1 - d0) > 0.0008);
        var inVerticalSpan = (t0 >= 0.03 && t0 <= 0.97) || (t1 >= 0.03 && t1 <= 0.97);
        if (crossed && inVerticalSpan && instSpeed > 0.022 && s.pluckCooldown <= 0) {
          var frac = Math.abs(d1 - d0) > 0.00001 ? MATH.clamp01(Math.abs(d0) / Math.abs(d1 - d0)) : 0.5;
          var tHit = MATH.clamp(MATH.lerp(t0, t1, frac), 0.06, 0.94);
          var dirSign = (d1 - d0) >= 0 ? 1 : -1;
          var hitX = ep.ax + segX * tHit;
          var hitY = ep.ay + segY * tHit;
          pluckString(s, tHit, dirSign, instSpeed, ptrDown && !draggedRelic, hitX, hitY);
        } else if (ptrDown && !draggedRelic && nearStr && absDist < 0.022 && instSpeed > 0.04 && s.bowCooldown <= 0) {
          // Held slow drag along string -> deep shuddering underwater bow tremor
          var dirBow = rawMoveX >= 0 ? 1 : -1;
          var bowX = ep.ax + segX * tClamped;
          var bowY = ep.ay + segY * tClamped;
          s.bowCooldown = 0.34;
          pluckString(s, MATH.clamp(tClamped, 0.08, 0.92), dirBow, Math.min(1.6, instSpeed * 0.75), true, bowX, bowY);
        }
      }

      // 18-node 1D heavily damped underwater wave equation (strictly viscous, never snappy rubber)
      // Wave stiffness falls and water drag rises permanently with waterlog + Stage 12 tank slosh force
      var waveStiff = MATH.lerp(21.5, 6.2, s.waterlog);
      var waterDrag = MATH.lerp(1.55, 3.05, s.waterlog) * (0.85 + 0.15 * visc);
      var dampFactor = Math.exp(-waterDrag * subDt);
      var sloshVelStr = st.tankSloshVel || 0;
      var sloshForce = -sloshVelStr * 0.036 * (0.7 + 0.6 * s.parallax);
      var ambientDrift = Math.sin(st.time * 0.65 + s.phase) * 0.00012;

      if (Math.abs(sloshVelStr) > 0.56 && s.pluckCooldown <= 0 && !faActive && !openingLocked) {
        // Heavy window slosh gently self-resonates submerged strings (flagged autonomous)
        s.pluckCooldown = 0.85 + i * 0.14;
        var autoDir = sloshVelStr >= 0 ? -1 : 1;
        var autoIntensity = MATH.clamp01((Math.abs(sloshVelStr) - 0.50) * 0.55);
        SOMNUS.emit(EVENTS.STRING_PLUCK, {
          index: s.index,
          baseFreq: s.baseFreq,
          waterlog: s.waterlog,
          detuneCents: -65.0 * s.waterlog,
          intensity: autoIntensity * 0.48,
          hitT: 0.5,
          x: (ep.ax + ep.bx) * 0.5,
          y: 0.5,
          bowing: true,
          autonomous: true,
          time: st.time
        });
      }

      for (var step = 0; step < substeps; step++) {
        s.tmpDisp[0] = 0;
        s.tmpDisp[STRING_NODES - 1] = 0;
        for (var n = 1; n < STRING_NODES - 1; n++) {
          var uL = s.disp[n - 1];
          var uC = s.disp[n];
          var uR = s.disp[n + 1];
          var lap = uL - 2.0 * uC + uR;
          var sloshNodeMask = Math.sin((n / (STRING_NODES - 1)) * Math.PI);
          var acc = lap * waveStiff - uC * 0.42 + ambientDrift + sloshForce * sloshNodeMask;
          var nextV = (s.vel[n] + acc * subDt) * dampFactor;
          // Mild spatial viscous smoothing kills high-frequency jitter
          var smoothU = uC + nextV * subDt + lap * (0.045 * subDt * 60.0);
          s.vel[n] = nextV;
          s.tmpDisp[n] = MATH.clamp(smoothU, -0.052, 0.052);
        }
        for (var m = 1; m < STRING_NODES - 1; m++) {
          s.disp[m] = s.tmpDisp[m];
        }
      }

      // Measure visual vibration energy
      var peak = 0;
      for (var k = 1; k < STRING_NODES - 1; k++) {
        var av = Math.abs(s.disp[k]);
        if (av > peak) {
          peak = av;
        }
      }
      var targetEnergy = MATH.clamp01(peak * 42.0);
      s.energy = MATH.damp(s.energy, targetEnergy, targetEnergy > s.energy ? 10.0 : 2.2, dt);

      totalEnergy += s.energy;
      totalWaterlog += s.waterlog;
    }

    if (st.tactile) {
      st.tactile.stringExcitation = MATH.clamp01(totalEnergy / 1.8);
      st.tactile.avgWaterlog = strings.length > 0 ? (totalWaterlog / strings.length) : 0;
    }
    if (!st.hoverTarget && hoveringAnyString) {
      st.hoverTarget = 'string';
    } else if (st.hoverTarget === 'string' && !hoveringAnyString) {
      st.hoverTarget = null;
    }

    prevPtrX = ptrX;
    prevPtrY = ptrY;
  }

  // ---------------------------------------------------------------------------
  // System 3: Abyssal Echo-Knock Dialogue
  // ---------------------------------------------------------------------------
  function triggerAbyssKnock(nx, ny) {
    var st = SOMNUS.state;
    if ((st.falseAwakening && st.falseAwakening.active) || (st.opening && st.opening.active)) {
      return false;
    }
    var x = MATH.clamp(nx, 0.08, 0.92);
    var y = MATH.clamp(ny, 0.48, 0.95);
    var now = st.time;

    totalKnockCount += 1;
    st.knockCount = totalKnockCount;
    st.echoExhaustion = MATH.clamp01((totalKnockCount - 1) / 6);

    spawnKnockRing(x, y, false, false, 1.0, false);
    SOMNUS.pushRipple(x, y, 0.44);

    // Prune taps older than 2.4 seconds
    for (var i = recentKnockTimes.length - 1; i >= 0; i--) {
      if (now - recentKnockTimes[i] > 2.4) {
        recentKnockTimes.splice(i, 1);
      }
    }
    recentKnockTimes.push(now);

    var rapidCount = recentKnockTimes.length;
    SOMNUS.emit(EVENTS.ABYSS_KNOCK, {
      x: x,
      y: y,
      rapidCount: rapidCount,
      totalKnocks: totalKnockCount,
      echoExhaustion: st.echoExhaustion,
      time: now
    });

    // Offset deeper coordinates where the distant drowned listener replies from below
    var offX = (rand() < 0.5 ? -1 : 1) * (0.045 + rand() * 0.065);
    var echoX = MATH.clamp(x + offX, 0.14, 0.86);
    var echoY = MATH.clamp(y + 0.055 + rand() * 0.085, 0.56, 0.93);

    // Stage 14 Echo Exhaustion Curve:
    //   Knocks 1..3: 1.3 ~ 1.8s clear reply (supports 3-tap 4-echo eerie motif)
    //   Knocks 4..6: 2.6 ~ 4.3s progressively dimmer, deeper, lower-pass replies
    //   Knock 7+ (echoExhaustion >= 1.0): 4.8s absolute silence -> lonely hollow ring + '沉 于 无 声'
    if (totalKnockCount >= 7 || st.echoExhaustion >= 1.0) {
      recentKnockTimes.length = 0;
      pendingEchoes.length = 0;
      pendingEchoes.push({
        remaining: 4.8,
        x: x,
        y: y,
        originX: x,
        originY: y,
        index: 1,
        total: 0,
        isExtraFourth: false,
        isSilentExhaustion: true,
        gainScale: 0,
        lpfHz: 120,
        alphaScale: 0.45
      });
    } else if (totalKnockCount <= 3 && rapidCount >= 3 && fourEchoLockTimer <= 0) {
      // 3 rapid knocks -> cancel pending single echoes, hold 2.0s eerie silence, then reply 4 times!
      recentKnockTimes.length = 0;
      pendingEchoes.length = 0;
      fourEchoLockTimer = 5.4;

      var delays = [2.0, 2.58, 3.24, 4.28];
      for (var k = 0; k < delays.length; k++) {
        var isFourth = k === 3;
        pendingEchoes.push({
          remaining: delays[k],
          x: MATH.clamp(echoX + (rand() - 0.5) * 0.024, 0.14, 0.86),
          y: MATH.clamp(echoY + (isFourth ? 0.025 : (rand() - 0.5) * 0.018), 0.56, 0.94),
          originX: x,
          originY: y,
          index: k + 1,
          total: 4,
          isExtraFourth: isFourth,
          isSilentExhaustion: false,
          gainScale: 1.0,
          lpfHz: isFourth ? 310 : 380,
          alphaScale: 1.0
        });
      }
    } else if (fourEchoLockTimer <= 0) {
      if (pendingEchoes.length >= MAX_PENDING_ECHOES) {
        pendingEchoes.shift();
      }
      var replyDelay;
      var gainScale;
      var lpfHz;
      var alphaScale;
      if (totalKnockCount <= 3) {
        replyDelay = 1.3 + rand() * 0.5;
        gainScale = 1.0;
        lpfHz = 380;
        alphaScale = 1.0;
      } else if (totalKnockCount === 4) {
        replyDelay = 2.6 + rand() * 0.4;
        gainScale = 0.52;
        lpfHz = 260;
        alphaScale = 0.62;
      } else if (totalKnockCount === 5) {
        replyDelay = 3.2 + rand() * 0.5;
        gainScale = 0.30;
        lpfHz = 195;
        alphaScale = 0.40;
      } else {
        replyDelay = 3.8 + rand() * 0.5;
        gainScale = 0.16;
        lpfHz = 145;
        alphaScale = 0.24;
      }
      pendingEchoes.push({
        remaining: replyDelay,
        x: echoX,
        y: Math.min(0.95, echoY + (totalKnockCount >= 4 ? 0.035 : 0)),
        originX: x,
        originY: y,
        index: 1,
        total: 1,
        isExtraFourth: false,
        isSilentExhaustion: false,
        gainScale: gainScale,
        lpfHz: lpfHz,
        alphaScale: alphaScale
      });
    }

    if (st.tactile) {
      st.tactile.knockCount = totalKnockCount;
      st.tactile.pendingEchoes = pendingEchoes.length;
    }
    return true;
  }

  function updateKnocksAndPools(st, dt) {
    if (fourEchoLockTimer > 0) {
      fourEchoLockTimer = Math.max(0, fourEchoLockTimer - dt);
    }
    if (whisperCooldown > 0) {
      whisperCooldown = Math.max(0, whisperCooldown - dt);
    }
    if (waterlogWhisperCooldown > 0) {
      waterlogWhisperCooldown = Math.max(0, waterlogWhisperCooldown - dt);
    }

    // Update pending abyssal reply queue
    for (var i = pendingEchoes.length - 1; i >= 0; i--) {
      var pe = pendingEchoes[i];
      pe.remaining -= dt;
      if (pe.remaining <= 0) {
        pendingEchoes.splice(i, 1);
        if (pe.isSilentExhaustion) {
          spawnKnockRing(pe.x, pe.y, false, false, pe.alphaScale, true);
          SOMNUS.emit(EVENTS.ECHO_EXHAUSTED, {
            x: pe.x,
            y: pe.y,
            knockCount: totalKnockCount,
            time: st.time
          });
          continue;
        }
        spawnKnockRing(pe.x, pe.y, true, pe.isExtraFourth, pe.alphaScale, false);
        SOMNUS.pushRipple(pe.x, pe.y, (pe.isExtraFourth ? 0.34 : 0.24) * (pe.alphaScale || 1.0));

        SOMNUS.emit(EVENTS.ABYSS_ECHO, {
          x: pe.x,
          y: pe.y,
          originX: pe.originX,
          originY: pe.originY,
          index: pe.index,
          total: pe.total,
          isExtraFourth: pe.isExtraFourth,
          gainScale: pe.gainScale !== undefined ? pe.gainScale : 1.0,
          lpfHz: pe.lpfHz !== undefined ? pe.lpfHz : 380,
          time: st.time
        });

        // Uncanny 4th extra knock floats a chilling deep-sea caustic whisper
        if (pe.isExtraFourth) {
          var chars = ECHO_WHISPERS[echoWhisperIdx % ECHO_WHISPERS.length];
          echoWhisperIdx += 1;
          SOMNUS.emit(EVENTS.GLYPH_WHISPER, {
            source: 'abyss-echo-4',
            chars: chars,
            x: MATH.clamp(pe.x, 0.28, 0.72),
            y: MATH.clamp(pe.y - 0.12, 0.42, 0.74),
            duration: 3.8
          });
        }
      }
    }

    if (st.tactile) {
      st.tactile.pendingEchoes = pendingEchoes.length;
    }

    // Update knock & echo wave rings
    for (var r = rings.length - 1; r >= 0; r--) {
      var ring = rings[r];
      ring.age += dt;
      ring.y += ring.sinkRate * dt;
      if (ring.age >= ring.maxAge) {
        rings.splice(r, 1);
      }
    }

    // Update fine ash / silver dust / peeling ink motes
    var moteDrag = Math.exp(-1.55 * dt);
    var t = st.time;
    for (var m = 0; m < MAX_MOTES; m++) {
      if (mLife[m] <= 0) {
        continue;
      }
      mLife[m] -= dt;
      if (mLife[m] <= 0) {
        continue;
      }
      var driftX = Math.sin(t * 1.4 + m * 0.73) * 0.008;
      var driftY = mKind[m] === 2 ? 0.007 : -0.004;
      mVx[m] = (mVx[m] + driftX * dt) * moteDrag;
      mVy[m] = (mVy[m] + driftY * dt) * moteDrag;
      mX[m] += mVx[m] * dt;
      mY[m] += mVy[m] * dt;
    }

    // Update relic slip silver micro-bubbles
    for (var b = 0; b < MAX_BUBBLES; b++) {
      if (bLife[b] <= 0) {
        continue;
      }
      bLife[b] -= dt;
      if (bLife[b] <= 0) {
        continue;
      }
      var wob = Math.sin(t * 4.2 + bPhase[b]) * 0.015;
      bX[b] = MATH.clamp(bX[b] + (bVx[b] + wob) * dt, 0.02, 0.98);
      bY[b] += bVy[b] * dt;
      bVy[b] *= Math.exp(-0.28 * dt);
    }

    // Update fluttering torn paper shreds (28 pale shreds sinking gently)
    for (var ps = 0; ps < MAX_PAPER_SHREDS; ps++) {
      if (pShredLife[ps] <= 0) {
        continue;
      }
      pShredLife[ps] -= dt;
      if (pShredLife[ps] <= 0) {
        continue;
      }
      var flutter = Math.sin(t * 3.4 + ps * 1.17) * 0.022;
      pShredVx[ps] = MATH.damp(pShredVx[ps], flutter, 2.4, dt);
      pShredVy[ps] = MATH.damp(pShredVy[ps], 0.026 + 0.008 * Math.cos(t * 2.1 + ps), 2.0, dt);
      pShredX[ps] = MATH.clamp(pShredX[ps] + pShredVx[ps] * dt, 0.02, 0.98);
      pShredY[ps] += pShredVy[ps] * dt;
      pShredAng[ps] += pShredSpin[ps] * dt;
    }
  }

  // ---------------------------------------------------------------------------
  // Painterly / Out-of-Focus Silver-Halide Canvas 2D Rendering
  // ---------------------------------------------------------------------------
  function renderStrings(ctx, w, h, dpr, eyelidVis, st) {
    if (eyelidVis <= 0.03) {
      return;
    }
    var yaw = st.cameraYaw || 0;
    var t = st.time;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (var i = 0; i < strings.length; i++) {
      var s = strings[i];
      var ep = getStringEndpoints(s, yaw, epScratch);
      var ax = ep.ax * w;
      var ay = ep.ay * h;
      var bx = ep.bx * w;
      var by = ep.by * h;

      var segX = bx - ax;
      var segY = by - ay;
      var segLen = Math.sqrt(segX * segX + segY * segY) || 1.0;
      var nx = segY / segLen;
      var ny = -segX / segLen;

      var excite = Math.max(s.energy, s.hoverGlow * 0.72);
      var opShimmer = (i === 0 && st.opening && st.opening.active) ? (st.opening.stringShimmer || 0) : 0;
      var vw = st.visualWeights;
      var tier4W = (vw && typeof vw.tier4Detail === 'number') ? vw.tier4Detail : 1.0;
      var strGov = MATH.lerp(0.26, 1.0, Math.max(tier4W, excite));
      var qfDim = 1.0 - MATH.clamp01(st.quietFloorProgress || 0) * 0.42;
      var baseAlpha = MATH.clamp(s.restAlpha + excite * 0.56 + opShimmer * 0.24, 0.08, 0.78) * eyelidVis * qfDim * strGov;
      var soakShift = s.waterlog;

      // Soft vertical fade gradient so strings emerge seamlessly from temple fog
      var coreColorKey = soakShift > 0.62 ? 'drownedTeal' : (excite > 0.25 ? 'boneParchment' : 'mercuryFog');
      var haloColorKey = soakShift > 0.65 ? 'slateVeil' : 'mercuryFog';

      var gradCore = ctx.createLinearGradient(ax, ay, bx, by);
      gradCore.addColorStop(0.0, PALETTE.rgba(coreColorKey, 0));
      gradCore.addColorStop(0.14, PALETTE.rgba(coreColorKey, baseAlpha * 0.75));
      gradCore.addColorStop(0.50, PALETTE.rgba(coreColorKey, baseAlpha));
      gradCore.addColorStop(0.86, PALETTE.rgba(coreColorKey, baseAlpha * 0.72));
      gradCore.addColorStop(1.0, PALETTE.rgba(coreColorKey, 0));

      // Trace smooth quadratic spline through 18 wave nodes
      ctx.beginPath();
      var prevPx = ax;
      var prevPy = ay;
      ctx.moveTo(ax, ay);
      for (var n = 1; n < STRING_NODES; n++) {
        var u = n / (STRING_NODES - 1);
        var dispPx = s.disp[n] * w;
        var microDrift = Math.sin(t * 0.8 + u * 5.2 + s.phase) * (1.1 + soakShift * 1.4) * dpr * Math.sin(u * Math.PI);
        var px = ax + segX * u + nx * (dispPx + microDrift);
        var py = ay + segY * u + ny * (dispPx + microDrift);
        if (n === 1) {
          prevPx = px;
          prevPy = py;
        } else {
          var midX = (prevPx + px) * 0.5;
          var midY = (prevPy + py) * 0.5;
          ctx.quadraticCurveTo(prevPx, prevPy, midX, midY);
          prevPx = px;
          prevPy = py;
        }
      }
      ctx.lineTo(bx, by);

      // Pass 1: Out-of-focus atmospheric silver water-glow halo
      if (excite > 0.04) {
        var haloGrad = ctx.createLinearGradient(ax, ay, bx, by);
        haloGrad.addColorStop(0.0, PALETTE.rgba(haloColorKey, 0));
        haloGrad.addColorStop(0.25, PALETTE.rgba(haloColorKey, 0.16 * excite * eyelidVis));
        haloGrad.addColorStop(0.75, PALETTE.rgba(haloColorKey, 0.14 * excite * eyelidVis));
        haloGrad.addColorStop(1.0, PALETTE.rgba(haloColorKey, 0));
        ctx.strokeStyle = haloGrad;
        ctx.lineWidth = (4.2 + 3.6 * excite) * dpr;
        ctx.stroke();
      }

      // Pass 2: Ultra-fine submerged mercury filament
      ctx.strokeStyle = gradCore;
      ctx.lineWidth = (0.72 + 0.42 * excite + 0.25 * soakShift) * dpr;
      ctx.stroke();

      // Pass 3: Localized cold-silver contour shimmer around hovered segment
      if (s.hoverGlow > 0.04) {
        var hSeg = 10;
        var tMin = Math.max(0.02, s.hoverT - 0.16);
        var tMax = Math.min(0.98, s.hoverT + 0.16);
        ctx.beginPath();
        for (var hs = 0; hs <= hSeg; hs++) {
          var hu = MATH.lerp(tMin, tMax, hs / hSeg);
          var fNode = hu * (STRING_NODES - 1);
          var n0 = Math.floor(fNode);
          var n1 = Math.min(STRING_NODES - 1, n0 + 1);
          var fracN = fNode - n0;
          var hDisp = MATH.lerp(s.disp[n0], s.disp[n1], fracN) * w;
          var hDrift = Math.sin(t * 0.8 + hu * 5.2 + s.phase) * (1.1 + soakShift * 1.4) * dpr * Math.sin(hu * Math.PI);
          var hx = ax + segX * hu + nx * (hDisp + hDrift);
          var hy = ay + segY * hu + ny * (hDisp + hDrift);
          if (hs === 0) {
            ctx.moveTo(hx, hy);
          } else {
            ctx.lineTo(hx, hy);
          }
        }
        var hGrad = ctx.createLinearGradient(
          ax + segX * tMin, ay + segY * tMin,
          ax + segX * tMax, ay + segY * tMax
        );
        hGrad.addColorStop(0.0, PALETTE.rgba('boneParchment', 0));
        hGrad.addColorStop(0.5, PALETTE.rgba('boneParchment', 0.65 * s.hoverGlow * eyelidVis));
        hGrad.addColorStop(1.0, PALETTE.rgba('boneParchment', 0));
        ctx.strokeStyle = hGrad;
        ctx.lineWidth = (1.55 + 1.2 * s.hoverGlow) * dpr;
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  function renderWeepingLantern(ctx, r, cx, cy, dpr, vis, t, hbGlow) {
    var glow = MATH.clamp01(r.glowLife) * (0.78 + 0.22 * r.hoverGlow);
    var flicker = 0.78 + 0.14 * Math.sin(t * 5.3 + r.seed) + 0.08 * Math.sin(t * 11.7 + r.seed * 2.1) + 0.10 * hbGlow;
    var emberInt = MATH.clamp01(glow * flicker);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(r.tilt * 0.55 + Math.sin(t * 0.72 + r.seed) * 0.05);

    // Half-submerged delicate hanging cord vanishing upward into abyssal mist
    var cordTop = -125 * dpr;
    var cordSway = Math.sin(t * 0.58 + r.seed) * 14 * dpr - r.vx * 110 * dpr;
    var cordGrad = ctx.createLinearGradient(0, -18 * dpr, cordSway, cordTop);
    cordGrad.addColorStop(0.0, PALETTE.rgba('mercuryFog', 0.30 * vis));
    cordGrad.addColorStop(0.45, PALETTE.rgba('slateVeil', 0.18 * vis));
    cordGrad.addColorStop(1.0, PALETTE.rgba('abyss', 0));
    ctx.beginPath();
    ctx.moveTo(0, -17 * dpr);
    ctx.quadraticCurveTo(cordSway * 0.45, -68 * dpr, cordSway, cordTop);
    ctx.strokeStyle = cordGrad;
    ctx.lineWidth = 0.9 * dpr;
    ctx.stroke();

    // Wide out-of-focus dying warm-ash atmospheric aura (#9A7B64 + rustOchre), extinguished when drowned
    if (!r.extinguished) {
      var outerR = (54 + 14 * r.hoverGlow) * dpr;
      var aura = ctx.createRadialGradient(0, 2 * dpr, 2 * dpr, 0, 2 * dpr, outerR);
      aura.addColorStop(0.0, emberRgba(0.32 * emberInt * vis));
      aura.addColorStop(0.36, PALETTE.rgba('rustOchre', 0.18 * emberInt * vis));
      aura.addColorStop(0.72, PALETTE.rgba('drownedTeal', 0.08 * vis));
      aura.addColorStop(1.0, PALETTE.rgba('abyss', 0));
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(0, 2 * dpr, outerR, 0, TWO_PI);
      ctx.fill();
    }

    // Soft defocused waterlogged lantern housing (layered translucent shadow washes, zero hard cartoon border)
    for (var s = 0; s < 3; s++) {
      var pad = s * 2.4 * dpr;
      var bw = (13.5 + pad) * dpr;
      var bh = (19.0 + pad) * dpr;
      var bodyGrad = ctx.createRadialGradient(0, 0, 2 * dpr, 0, 0, bh * 1.15);
      bodyGrad.addColorStop(0.0, emberRgba(0.22 * emberInt * vis / (s + 1)));
      bodyGrad.addColorStop(0.55, PALETTE.rgba('indigoMist', (0.34 - s * 0.08) * vis));
      bodyGrad.addColorStop(1.0, PALETTE.rgba('abyss', (0.42 - s * 0.11) * vis));
      ctx.fillStyle = bodyGrad;
      ctx.beginPath();
      ctx.ellipse(0, 0, bw, bh, 0, 0, TWO_PI);
      ctx.fill();
    }

    // Soft blurred top cap & bottom sediment droplet shadow
    var capGrad = ctx.createRadialGradient(0, -17 * dpr, 1 * dpr, 0, -17 * dpr, 13 * dpr);
    capGrad.addColorStop(0.0, PALETTE.rgba('slateVeil', 0.44 * vis));
    capGrad.addColorStop(1.0, PALETTE.rgba('abyss', 0));
    ctx.fillStyle = capGrad;
    ctx.beginPath();
    ctx.ellipse(0, -17 * dpr, 12 * dpr, 4.5 * dpr, 0, 0, TWO_PI);
    ctx.fill();

    // Trembling dying warm-ash ember core (#9A7B64), extinguished underwater
    if (!r.extinguished) {
      var ex = Math.sin(t * 7.4 + r.seed) * 1.2 * dpr;
      var ey = Math.cos(t * 6.1 + r.seed) * 1.5 * dpr;
      var coreR = (6.5 + 3.2 * emberInt) * dpr;
      var emberGrad = ctx.createRadialGradient(ex, ey, 0.5 * dpr, ex, ey, coreR * 2.2);
      emberGrad.addColorStop(0.0, PALETTE.rgba('boneParchment', 0.78 * emberInt * vis));
      emberGrad.addColorStop(0.28, emberRgba(0.86 * emberInt * vis));
      emberGrad.addColorStop(0.68, PALETTE.rgba('rustOchre', 0.34 * emberInt * vis));
      emberGrad.addColorStop(1.0, PALETTE.rgba('abyss', 0));
      ctx.fillStyle = emberGrad;
      ctx.beginPath();
      ctx.arc(ex, ey, coreR * 2.2, 0, TWO_PI);
      ctx.fill();
    }

    ctx.restore();
  }

  function renderStalledPendulum(ctx, r, cx, cy, dpr, vis, t) {
    var glow = MATH.clamp01(r.glowLife) * (0.72 + 0.28 * r.hoverGlow);
    var rodLen = 178 * dpr;
    var ang = r.swingAngle;
    var pivotX = cx - Math.sin(ang) * rodLen;
    var pivotY = cy - Math.cos(ang) * rodLen;

    ctx.save();

    // Very slender pale silver pendulum rod fading into upper dark sea mist
    var rodGrad = ctx.createLinearGradient(cx, cy, pivotX, pivotY);
    rodGrad.addColorStop(0.0, PALETTE.rgba('boneParchment', (0.34 + 0.24 * glow) * vis));
    rodGrad.addColorStop(0.35, PALETTE.rgba('mercuryFog', 0.26 * vis));
    rodGrad.addColorStop(0.75, PALETTE.rgba('slateVeil', 0.10 * vis));
    rodGrad.addColorStop(1.0, PALETTE.rgba('abyss', 0));

    // Soft defocused glow around rod
    ctx.beginPath();
    ctx.moveTo(pivotX, pivotY);
    ctx.lineTo(cx, cy);
    ctx.strokeStyle = PALETTE.rgba('mercuryFog', 0.08 * (0.5 + r.hoverGlow) * vis);
    ctx.lineWidth = 4.0 * dpr;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(pivotX, pivotY);
    ctx.lineTo(cx, cy);
    ctx.strokeStyle = rodGrad;
    ctx.lineWidth = 1.05 * dpr;
    ctx.stroke();

    // Pale silver teardrop plumb bob at bottom (pure layered soft gradients)
    ctx.translate(cx, cy);
    ctx.rotate(-ang);

    var haloR = (42 + 12 * r.hoverGlow) * dpr;
    var bobHalo = ctx.createRadialGradient(0, 4 * dpr, 2 * dpr, 0, 4 * dpr, haloR);
    bobHalo.addColorStop(0.0, PALETTE.rgba('mercuryFog', 0.24 * glow * vis));
    bobHalo.addColorStop(0.45, PALETTE.rgba('drownedTeal', 0.14 * vis));
    bobHalo.addColorStop(1.0, PALETTE.rgba('abyss', 0));
    ctx.fillStyle = bobHalo;
    ctx.beginPath();
    ctx.arc(0, 4 * dpr, haloR, 0, TWO_PI);
    ctx.fill();

    // Defocused multi-pass plumb teardrop silhouette
    for (var p = 0; p < 3; p++) {
      var scale = 1.0 + p * 0.18;
      var rx = 9.5 * dpr * scale;
      var topY = -14 * dpr * scale;
      var botY = 20 * dpr * scale;

      ctx.beginPath();
      ctx.moveTo(0, topY);
      ctx.bezierCurveTo(rx * 1.15, -2 * dpr, rx * 0.95, 11 * dpr, 0, botY);
      ctx.bezierCurveTo(-rx * 0.95, 11 * dpr, -rx * 1.15, -2 * dpr, 0, topY);
      ctx.closePath();

      var bobGrad = ctx.createRadialGradient(-rx * 0.25, -2 * dpr, 1 * dpr, 0, 4 * dpr, botY);
      bobGrad.addColorStop(0.0, PALETTE.rgba('boneParchment', (0.58 - p * 0.16) * glow * vis));
      bobGrad.addColorStop(0.48, PALETTE.rgba('mercuryFog', (0.36 - p * 0.10) * glow * vis));
      bobGrad.addColorStop(1.0, PALETTE.rgba('drownedTeal', (0.28 - p * 0.08) * vis));
      ctx.fillStyle = bobGrad;
      ctx.fill();
    }

    // Subtle specular lunar needle highlight along upper-left bevel
    ctx.beginPath();
    ctx.moveTo(-2.5 * dpr, -8 * dpr);
    ctx.quadraticCurveTo(-5.2 * dpr, 2 * dpr, -1.5 * dpr, 12 * dpr);
    ctx.strokeStyle = PALETTE.rgba('boneParchment', (0.42 + 0.24 * Math.sin(t * 1.4 + r.seed)) * glow * vis);
    ctx.lineWidth = 1.1 * dpr;
    ctx.stroke();

    ctx.restore();
  }

  function renderDissolvingLetter(ctx, r, cx, cy, dpr, vis, t) {
    var glow = MATH.clamp01(r.glowLife) * (0.74 + 0.26 * r.hoverGlow);
    var sheetW = 36 * dpr;
    var sheetH = 48 * dpr;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(r.tilt * 0.72 + Math.sin(t * 0.45 + r.seed) * 0.18);

    // Out-of-focus pale paper mist glow
    var auraR = (52 + 12 * r.hoverGlow) * dpr;
    var aura = ctx.createRadialGradient(0, 0, 3 * dpr, 0, 0, auraR);
    aura.addColorStop(0.0, PALETTE.rgba('boneParchment', 0.22 * glow * vis));
    aura.addColorStop(0.5, PALETTE.rgba('mercuryFog', 0.12 * glow * vis));
    aura.addColorStop(1.0, PALETTE.rgba('abyss', 0));
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, 0, auraR, 0, TWO_PI);
    ctx.fill();

    // 3 soft offset translucent gauze-paper layers (wet underwater curl deformation, zero hard outlines)
    var rows = 6;
    for (var pass = 0; pass < 3; pass++) {
      var blurSpread = pass * 2.6 * dpr;
      var layerAlpha = (pass === 0 ? 0.25 : (pass === 1 ? 0.14 : 0.08)) * glow * vis;

      ctx.beginPath();
      // Left edge top -> bottom
      for (var j = 0; j <= rows; j++) {
        var v = j / rows;
        var y = (v - 0.5) * (sheetH + blurSpread);
        var curl = Math.sin(t * 1.15 + v * 3.4 + r.seed) * 6.5 * dpr + Math.sin(v * Math.PI) * r.vx * 36 * dpr;
        var taper = 1.0 - v * 0.14;
        var xL = -(sheetW * 0.5 + blurSpread) * taper + curl;
        if (j === 0) {
          ctx.moveTo(xL, y);
        } else {
          ctx.lineTo(xL, y);
        }
      }
      // Right edge bottom -> top
      for (var k = rows; k >= 0; k--) {
        var vR = k / rows;
        var yR = (vR - 0.5) * (sheetH + blurSpread);
        var curlR = Math.sin(t * 1.15 + vR * 3.4 + r.seed + 0.7) * 6.8 * dpr + Math.sin(vR * Math.PI) * r.vx * 36 * dpr;
        var taperR = 1.0 - vR * 0.14;
        var xR = (sheetW * 0.5 + blurSpread) * taperR + curlR;
        ctx.lineTo(xR, yR);
      }
      ctx.closePath();

      var paperGrad = ctx.createLinearGradient(0, -sheetH * 0.6, 0, sheetH * 0.6);
      paperGrad.addColorStop(0.0, PALETTE.rgba('boneParchment', layerAlpha * 1.15));
      paperGrad.addColorStop(0.55, PALETTE.rgba('mercuryFog', layerAlpha * 0.85));
      paperGrad.addColorStop(1.0, PALETTE.rgba('drownedTeal', layerAlpha * 0.35));
      ctx.fillStyle = paperGrad;
      ctx.fill();
    }

    // Drowned horizontal ink-smudge shadows (zero text, pure washed ink bleed)
    for (var ln = 0; ln < 3; ln++) {
      var ly = (-10 + ln * 9.5) * dpr;
      var lCurl = Math.sin(t * 1.15 + (0.28 + ln * 0.20) * 3.4 + r.seed) * 5.2 * dpr;
      ctx.beginPath();
      ctx.moveTo(-10 * dpr + lCurl, ly);
      ctx.quadraticCurveTo(lCurl, ly + 1.4 * dpr, (8 - ln * 2.5) * dpr + lCurl, ly - 0.8 * dpr);
      ctx.strokeStyle = PALETTE.rgba('indigoMist', 0.24 * glow * vis);
      ctx.lineWidth = 2.0 * dpr;
      ctx.stroke();
    }

    // Dissolving black-silk ink tendrils bleeding off the soaked bottom edge
    for (var f = 0; f < 5; f++) {
      var fu = (f / 4) * 2 - 1;
      var baseX = fu * sheetW * 0.38 + Math.sin(t * 1.15 + 3.4 + r.seed) * 5.8 * dpr;
      var baseY = sheetH * 0.46;
      var tendrilLen = (14 + 10 * Math.sin(t * 0.9 + f * 1.7 + r.seed)) * dpr;
      var sway = Math.sin(t * 1.3 + f * 2.1) * 7 * dpr;
      var fGrad = ctx.createLinearGradient(baseX, baseY, baseX + sway, baseY + tendrilLen);
      fGrad.addColorStop(0.0, PALETTE.rgba('abyss', 0.42 * vis));
      fGrad.addColorStop(1.0, PALETTE.rgba('abyss', 0));
      ctx.beginPath();
      ctx.moveTo(baseX, baseY);
      ctx.quadraticCurveTo(baseX + sway * 0.5, baseY + tendrilLen * 0.5, baseX + sway, baseY + tendrilLen);
      ctx.strokeStyle = fGrad;
      ctx.lineWidth = 1.05 * dpr;
      ctx.stroke();
    }

    ctx.restore();
  }

  function renderRelicsAndTethers(ctx, w, h, dpr, eyelidVis, st) {
    if (eyelidVis <= 0.03) {
      return;
    }
    var t = st.time;
    var hbGlow = st.heartbeatGlow || 0;
    var relicPace = (st.visualWeights && typeof st.visualWeights.relicWeight === 'number')
      ? st.visualWeights.relicWeight
      : ((st.pacing && typeof st.pacing.relicHighlight === 'number') ? st.pacing.relicHighlight : 1.0);

    for (var i = 0; i < relics.length; i++) {
      var r = relics[i];
      if (!r.active || r.alpha <= 0.01) {
        continue;
      }
      var vis = r.alpha * eyelidVis * (r.grabbed ? 1.0 : relicPace) * (r.type === 'letter' ? (r.letterDissolveFade !== undefined ? r.letterDissolveFade : 1.0) : 1.0);
      var cx = r.x * w;
      var cy = r.y * h;

      // Subtle hover magnetic breathing halo
      if (r.hoverGlow > 0.02) {
        var breathR = (38 + 10 * Math.sin(t * 2.2 + r.seed) + 12 * r.hoverGlow) * dpr;
        var hGrad = ctx.createRadialGradient(cx, cy, 3 * dpr, cx, cy, breathR);
        hGrad.addColorStop(0.0, PALETTE.rgba('boneParchment', 0.16 * r.hoverGlow * vis));
        hGrad.addColorStop(0.55, PALETTE.rgba('mercuryFog', 0.10 * r.hoverGlow * vis));
        hGrad.addColorStop(1.0, PALETTE.rgba('abyss', 0));
        ctx.fillStyle = hGrad;
        ctx.beginPath();
        ctx.arc(cx, cy, breathR, 0, TWO_PI);
        ctx.fill();
      }

      if (r.type === 'lantern') {
        renderWeepingLantern(ctx, r, cx, cy, dpr, vis, t, hbGlow);
      } else if (r.type === 'pendulum') {
        renderStalledPendulum(ctx, r, cx, cy, dpr, vis, t);
      } else {
        renderDissolvingLetter(ctx, r, cx, cy, dpr, vis, t);
      }

      // Active taut viscous silver salvage filament while dragging
      if (r.grabbed && st.pointer) {
        var px = st.pointer.x * w;
        var py = st.pointer.y * h;
        var tension = MATH.clamp01(r.tension);
        var segs = 18;
        var dx = px - cx;
        var dy = py - cy;
        var len = Math.sqrt(dx * dx + dy * dy) || 1.0;
        var nx = -dy / len;
        var ny = dx / len;
        var sag = (1.0 - tension * 0.85) * Math.min(26 * dpr, len * 0.18);
        var vibAmp = (0.6 + 3.2 * tension * tension) * dpr;

        ctx.save();
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (var s = 0; s <= segs; s++) {
          var u = s / segs;
          var win = Math.sin(u * Math.PI);
          var shiver = (Math.sin(t * 38.0 + u * 16.0) * 0.65 + Math.sin(t * 61.0 - u * 23.0) * 0.35) * vibAmp * win;
          var sx = cx + dx * u + nx * shiver;
          var sy = cy + dy * u + ny * shiver + sag * win;
          if (s === 0) {
            ctx.moveTo(sx, sy);
          } else {
            ctx.lineTo(sx, sy);
          }
        }
        // Soft outer glow of taut wet silver filament
        ctx.strokeStyle = PALETTE.rgba('mercuryFog', (0.16 + 0.18 * tension) * eyelidVis);
        ctx.lineWidth = (3.4 + 1.8 * tension) * dpr;
        ctx.stroke();

        // Crisp slender silver core
        var coreKey = tension > 0.72 ? 'boneParchment' : 'mercuryFog';
        ctx.strokeStyle = PALETTE.rgba(coreKey, (0.45 + 0.42 * tension) * eyelidVis);
        ctx.lineWidth = (0.85 + 0.45 * tension) * dpr;
        ctx.stroke();

        // Tiny viscous water beads sliding down the taut filament
        for (var bd = 0; bd < 3; bd++) {
          var bu = MATH.fract(0.22 + bd * 0.31 - t * 0.24);
          var bWin = Math.sin(bu * Math.PI);
          var bx = cx + dx * bu;
          var by = cy + dy * bu + sag * bWin;
          ctx.beginPath();
          ctx.arc(bx, by, (1.35 + 0.55 * tension) * dpr, 0, TWO_PI);
          ctx.fillStyle = PALETTE.rgba('boneParchment', 0.58 * bWin * eyelidVis);
          ctx.fill();
        }
        ctx.restore();
      } else if (r.snapFlash > 0.02) {
        // Severed drooping filament halves dissolving slowly (zero elastic recoil)
        var sf = r.snapFlash;
        var spx = r.snapPtrX * w;
        var spy = r.snapPtrY * h;
        var srx = r.snapRelX * w;
        var sry = r.snapRelY * h;
        var midX = (spx + srx) * 0.5;
        var midY = (spy + sry) * 0.5;
        var droop = (1.0 - sf) * 26 * dpr;

        ctx.save();
        ctx.lineCap = 'round';
        ctx.strokeStyle = PALETTE.rgba('mercuryFog', 0.42 * sf * eyelidVis);
        ctx.lineWidth = 0.85 * dpr;

        // Upper severed end
        ctx.beginPath();
        ctx.moveTo(spx, spy);
        ctx.quadraticCurveTo(
          MATH.lerp(spx, midX, 0.55),
          MATH.lerp(spy, midY, 0.55) + droop * 0.6,
          MATH.lerp(spx, midX, 0.78),
          MATH.lerp(spy, midY, 0.78) + droop
        );
        ctx.stroke();

        // Lower severed end sinking with relic
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.quadraticCurveTo(
          MATH.lerp(cx, midX, 0.48),
          MATH.lerp(cy, midY, 0.48) + droop * 0.5,
          MATH.lerp(cx, midX, 0.72),
          MATH.lerp(cy, midY, 0.72) + droop * 1.15
        );
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  function renderKnockRings(ctx, w, h, dpr, eyelidVis) {
    if (rings.length === 0 || eyelidVis <= 0.03) {
      return;
    }
    var minDim = Math.min(w, h);
    ctx.save();

    for (var i = 0; i < rings.length; i++) {
      var ring = rings[i];
      var u = MATH.clamp01(ring.age / ring.maxAge);
      var ease = MATH.viscousSettle(u, 2.6);
      var fade = Math.sin(u * Math.PI) * (1.0 - u * 0.35);
      var alpha = fade * (ring.isSilentRing ? 0.24 : (ring.isEcho ? (ring.isExtraFourth ? 0.24 : 0.32) : 0.44)) * (ring.alphaScale || 1.0) * eyelidVis;
      if (alpha <= 0.008) {
        continue;
      }

      var rx = ring.x * w;
      var ry = ring.y * h;
      var radX = (8 * dpr) + ease * ring.maxRadius * minDim;
      var radY = radX * (ring.isSilentRing ? 0.58 : (ring.isEcho ? 0.52 : 0.62));

      if (ring.isSilentRing) {
        // Lonely unanswered hollow ring after echo exhaustion
        ctx.beginPath();
        ctx.ellipse(rx, ry, radX, radY, 0, 0, TWO_PI);
        ctx.strokeStyle = PALETTE.rgba('slateVeil', alpha * 0.85);
        ctx.lineWidth = 0.72 * dpr;
        ctx.stroke();
        continue;
      }

      // Soft outer water-blur halo
      ctx.beginPath();
      ctx.ellipse(rx, ry, radX, radY, 0, 0, TWO_PI);
      ctx.strokeStyle = PALETTE.rgba(ring.isEcho ? 'mercuryFog' : 'boneParchment', alpha * 0.35);
      ctx.lineWidth = (ring.isEcho ? 3.8 : 2.6) * dpr;
      ctx.stroke();

      // Delicate restrained inner ripple hairline
      ctx.beginPath();
      ctx.ellipse(rx, ry, radX, radY, 0, 0, TWO_PI);
      ctx.strokeStyle = PALETTE.rgba(ring.isEcho ? 'boneParchment' : 'mercuryFog', alpha * 0.85);
      ctx.lineWidth = (ring.isEcho ? 0.85 : 1.0) * dpr;
      ctx.stroke();

      // Secondary ghost echo ring rising from the abyss
      if (ring.isEcho) {
        ctx.beginPath();
        ctx.ellipse(rx, ry + 3 * dpr, radX * 0.68, radY * 0.68, 0, 0, TWO_PI);
        ctx.strokeStyle = PALETTE.rgba('drownedTeal', alpha * 0.65);
        ctx.lineWidth = 1.2 * dpr;
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  function renderMotesAndBubbles(ctx, w, h, dpr, eyelidVis) {
    if (eyelidVis <= 0.03) {
      return;
    }
    ctx.save();

    // 1. Fine ash, silver string dust & dissolving ink shreds
    for (var i = 0; i < MAX_MOTES; i++) {
      var life = mLife[i];
      if (life <= 0) {
        continue;
      }
      var frac = MATH.clamp01(life / Math.max(0.01, mMaxLife[i]));
      var fade = Math.sin(frac * Math.PI);
      var px = mX[i] * w;
      var py = mY[i] * h;
      var r = mSize[i] * dpr * (0.65 + 0.35 * frac);
      var kind = mKind[i];

      if (kind === 2) {
        // Peeling dark ink silk shred from dissolving letter
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px - mVx[i] * w * 0.14, py - mVy[i] * h * 0.14 - 4.2 * dpr);
        ctx.strokeStyle = PALETTE.rgba('abyss', 0.48 * fade * eyelidVis);
        ctx.lineWidth = Math.max(0.7, r * 0.55);
        ctx.stroke();
      } else if (kind === 4) {
        // Slender straight vertical pale/ash extinguish smoke plume from drowned lantern
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px, py + (12.0 + 9.0 * (1.0 - frac)) * dpr);
        ctx.strokeStyle = PALETTE.rgba(i % 2 === 0 ? 'mercuryFog' : 'slateVeil', 0.42 * fade * eyelidVis);
        ctx.lineWidth = Math.max(0.75, 1.05 * dpr * frac);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(px, py, r, 0, TWO_PI);
        if (kind === 0) {
          ctx.fillStyle = PALETTE.rgba('boneParchment', 0.34 * fade * eyelidVis);
        } else if (kind === 1) {
          ctx.fillStyle = PALETTE.rgba('mercuryFog', 0.42 * fade * eyelidVis);
        } else {
          ctx.fillStyle = PALETTE.rgba('boneParchment', 0.52 * fade * eyelidVis);
        }
        ctx.fill();
      }
    }

    // 2. Heartbreaking relic slip silver micro-bubbles
    for (var b = 0; b < MAX_BUBBLES; b++) {
      var bl = bLife[b];
      if (bl <= 0) {
        continue;
      }
      var bFrac = MATH.clamp01(bl / Math.max(0.01, bMaxLife[b]));
      var bFade = Math.sin(bFrac * Math.PI) * eyelidVis;
      if (bFade <= 0.01) {
        continue;
      }
      var bx = bX[b] * w;
      var by = bY[b] * h;
      var br = bRad[b] * dpr * (0.85 + 0.25 * (1.0 - bFrac));

      var grad = ctx.createRadialGradient(bx - br * 0.28, by - br * 0.28, br * 0.1, bx, by, br * 1.45);
      grad.addColorStop(0.0, PALETTE.rgba('boneParchment', 0.36 * bFade));
      grad.addColorStop(0.55, PALETTE.rgba('mercuryFog', 0.22 * bFade));
      grad.addColorStop(1.0, PALETTE.rgba('drownedTeal', 0));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(bx, by, br * 1.45, 0, TWO_PI);
      ctx.fill();

      ctx.beginPath();
      ctx.arc(bx, by, br * 0.88, Math.PI * 0.92, Math.PI * 1.68);
      ctx.strokeStyle = PALETTE.rgba('boneParchment', 0.62 * bFade);
      ctx.lineWidth = Math.max(0.65, 0.65 * dpr);
      ctx.stroke();
    }

    // 3. Torn wet-paper shreds fluttering slowly downward
    for (var ps = 0; ps < MAX_PAPER_SHREDS; ps++) {
      var pl = pShredLife[ps];
      if (pl <= 0) {
        continue;
      }
      var pFrac = MATH.clamp01(pl / Math.max(0.01, pShredMaxLife[ps]));
      var pFade = Math.sin(pFrac * Math.PI) * eyelidVis;
      if (pFade <= 0.01) {
        continue;
      }
      var sx = pShredX[ps] * w;
      var sy = pShredY[ps] * h;
      var sz = pShredSize[ps] * dpr;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(pShredAng[ps]);
      ctx.fillStyle = PALETTE.rgba(ps % 3 === 0 ? 'mercuryFog' : 'boneParchment', 0.46 * pFade);
      ctx.beginPath();
      ctx.moveTo(-sz, -sz * 0.45);
      ctx.lineTo(sz * 0.85, -sz * 0.25);
      ctx.lineTo(sz * 0.55, sz * 0.65);
      ctx.lineTo(-sz * 0.75, sz * 0.35);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // Lifecycle
  // ---------------------------------------------------------------------------
  function reset() {
    draggedRelic = null;
    relicTypeCursor = 0;
    whisperCooldown = 0;
    fourEchoLockTimer = 0;
    totalKnockCount = 0;
    recentKnockTimes.length = 0;
    pendingEchoes.length = 0;
    rings.length = 0;
    mLife.fill(0);
    bLife.fill(0);
    pShredLife.fill(0);

    relics = [];
    for (var i = 0; i < RELIC_SLOT_COUNT; i++) {
      relics.push(createRelicSlot(i));
    }
    // Wait for Opening Beat 3 wipe-reveal (or 8.8s fallback) to release the 1st weeping lantern
    relics[0].active = false;
    relics[0].respawnTimer = 11.0;
    relics[1].active = false;
    relics[1].respawnTimer = 18.5;

    createStrings();

    var st = SOMNUS.state;
    if (st.tactile) {
      st.tactile.relicDragActive = false;
      st.tactile.relicType = '';
      st.tactile.relicTension = 0;
      st.tactile.relicFluidInject = 0;
      st.tactile.activeRelicCount = 1;
      st.tactile.stringExcitation = 0;
      st.tactile.avgWaterlog = 0;
      st.tactile.knockCount = 0;
      st.tactile.pendingEchoes = 0;
    }
  }

  function init() {
    if (initialized) {
      return;
    }
    initialized = true;
    reset();
    SOMNUS.on(EVENTS.MEMORY_RESET, function () {
      reset();
    });
    if (EVENTS.OPENING_BEAT) {
      SOMNUS.on(EVENTS.OPENING_BEAT, function (payload) {
        if (payload && payload.beat === 'wipe-reveal' && relics[0] && !relics[0].active) {
          relicTypeCursor = 0; // Ensure 1st released relic is always the weeping lantern
          spawnRelicInSlot(relics[0], 0.30);
          relics[0].x = 0.34;
          relics[0].anchorX = 0.34;
          relics[0].vy = 0.006;
        }
      });
    }
  }

  function update(dt) {
    if (!initialized) {
      init();
    }
    var safeDt = MATH.clamp(dt, 0, 0.05);
    if (safeDt <= 0) {
      return;
    }
    var st = SOMNUS.state;
    updateRelics(st, safeDt);
    updateStrings(st, safeDt);
    updateKnocksAndPools(st, safeDt);
  }

  function render(ctx, w, h, dpr, eyelidVis) {
    if (!ctx || !initialized) {
      return;
    }
    var st = SOMNUS.state;
    var vis = MATH.clamp01(eyelidVis);
    renderStrings(ctx, w, h, dpr, vis, st);
    renderKnockRings(ctx, w, h, dpr, vis);
    renderRelicsAndTethers(ctx, w, h, dpr, vis, st);
    renderMotesAndBubbles(ctx, w, h, dpr, vis);
  }

  SOMNUS.tactileAbyss = {
    isStub: false,
    stage: 9,
    STRING_NODES: STRING_NODES,
    init: init,
    update: update,
    render: render,
    reset: reset,
    tryGrabRelic: tryGrabRelic,
    releaseRelic: releaseRelic,
    isDraggingRelic: function () {
      return !!draggedRelic;
    },
    getHoveredRelic: function (nx, ny) {
      var hit = findClosestRelic(nx, ny, true);
      return hit ? hit.relic : null;
    },
    triggerAbyssKnock: triggerAbyssKnock,
    getStringEndpoints: getStringEndpoints,
    getStrings: function () {
      return strings;
    },
    getRelics: function () {
      return relics;
    },
    getStatus: function () {
      var st = SOMNUS.state;
      return {
        activeRelics: st.tactile ? st.tactile.activeRelicCount : 0,
        dragging: !!draggedRelic,
        dragType: draggedRelic ? draggedRelic.type : '',
        tension: st.tactile ? st.tactile.relicTension : 0,
        avgWaterlog: st.tactile ? st.tactile.avgWaterlog : 0,
        knockCount: totalKnockCount,
        pendingEchoes: pendingEchoes.length
      };
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);

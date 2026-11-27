(function (global) {
  'use strict';

  var SOMNUS = global.SOMNUS;
  if (!SOMNUS) {
    return;
  }

  var MATH = SOMNUS.MATH;
  var EVENTS = SOMNUS.EVENTS;

  var WARMTH_WHISPER = ['余', '温', '渐', '冷'];
  var MAX_WARMTH_FLOOR = 0.12;
  var WARMTH_DEPLETE_THRESHOLD = 0.15;
  var GLASS_DWELL_TRIGGER_SEC = 0.6;

  var initialized = false;
  var eventsBound = false;

  // Volitional decoupling & raw-pointer velocity tracking
  var hasAlignedPointer = false;
  var prevRawX = 0.5;
  var prevRawY = 0.5;
  var rawSpeedEma = 0;

  // Hypothermia & phantom warmth state machine
  var maxWarmth = 1.0;
  var glassDwellSec = 0;
  var wasWarming = false;
  var warmthDepletedFired = false;
  var warmthWhisperCooldown = 0;
  var celloCooldown = 0;
  var echoExhaustGriefDone = false;
  var lanternHitScratch = { relic: null, dist: 0 };

  function ensurePsycheState(st) {
    if (!st.somaticCursor) {
      st.somaticCursor = { x: 0.5, y: 0.5, vx: 0, vy: 0 };
    }
    if (!st.psyche) {
      st.psyche = {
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
      };
    }
    return st.psyche;
  }

  function addGriefEntropy(delta) {
    var st = SOMNUS.state;
    var cur = typeof st.griefEntropy === 'number' ? st.griefEntropy : 0;
    st.griefEntropy = MATH.clamp01(cur + Math.max(0, delta || 0));
  }

  function stepSomaticCursor(dt) {
    var safeDt = MATH.clamp(dt, 0.0001, 0.05);
    var st = SOMNUS.state;
    var ptr = st.pointer;
    var som = st.somaticCursor;
    var psy = ensurePsycheState(st);

    var rawX = MATH.clamp01(typeof ptr.rawX === 'number' ? ptr.rawX : 0.5);
    var rawY = MATH.clamp01(typeof ptr.rawY === 'number' ? ptr.rawY : 0.5);

    if (!hasAlignedPointer && ptr.active) {
      hasAlignedPointer = true;
      prevRawX = rawX;
      prevRawY = rawY;
      som.x = rawX;
      som.y = rawY;
      psy.intentX = rawX;
      psy.intentY = rawY;
    }

    // 1. Intent Ring: bloodless, near-zero-latency tracking of raw mental will
    psy.intentX = MATH.damp(psy.intentX, rawX, 48.0, safeDt);
    psy.intentY = MATH.damp(psy.intentY, rawY, 48.0, safeDt);

    var rawDx = rawX - prevRawX;
    var rawDy = rawY - prevRawY;
    var instRawSpeed = Math.sqrt(rawDx * rawDx + rawDy * rawDy) / safeDt;
    rawSpeedEma = MATH.damp(rawSpeedEma, Math.min(8.0, instRawSpeed), instRawSpeed > rawSpeedEma ? 14.0 : 4.5, safeDt);
    prevRawX = rawX;
    prevRawY = rawY;

    // 2. Somatic Core: psychomotor retardation scales with griefEntropy & dream viscosity
    //    Gentle slow movement stays naturally aligned; frantic struggle reveals heavy sludge drag.
    var grief = MATH.clamp01(st.griefEntropy || 0);
    var visc = Math.max(1.0, st.viscosityMultiplier || 1.0);
    var qfProg = MATH.clamp01(st.quietFloorProgress || 0);
    var effGrief = grief * (1.0 - qfProg * 0.45);

    var urgency = MATH.smoothstep(0.16, 0.85, rawSpeedEma);
    var gentleLambda = MATH.lerp(8.2, 4.6, effGrief);
    var heavyLambda = MATH.lerp(3.6, 1.38, effGrief);
    var somLambda = MATH.lerp(gentleLambda, heavyLambda, urgency) / Math.pow(visc, 0.42);

    var prevSomX = som.x;
    var prevSomY = som.y;

    var nextX = MATH.damp(som.x, psy.intentX, somLambda, safeDt);
    var nextY = MATH.damp(som.y, psy.intentY, somLambda, safeDt);

    // Graceful maximum separation cap so interaction never feels broken
    var maxLag = MATH.lerp(0.115, 0.215, effGrief);
    var lagDx = psy.intentX - nextX;
    var lagDy = psy.intentY - nextY;
    var lagDist = Math.sqrt(lagDx * lagDx + lagDy * lagDy);
    if (lagDist > maxLag && lagDist > 0.00001) {
      var pullBack = (lagDist - maxLag) / lagDist;
      nextX += lagDx * pullBack;
      nextY += lagDy * pullBack;
      lagDist = maxLag;
    }

    som.x = MATH.clamp01(nextX);
    som.y = MATH.clamp01(nextY);

    var svx = (som.x - prevSomX) / safeDt;
    var svy = (som.y - prevSomY) / safeDt;
    som.vx = MATH.clamp(svx, -8, 8);
    som.vy = MATH.clamp(svy, -8, 8);

    // Sync somatic body back into SOMNUS.state.pointer so the world responds to the heavy body
    ptr.x = som.x;
    ptr.y = som.y;
    ptr.vx = som.vx;
    ptr.vy = som.vy;
    ptr.speed = Math.min(8, Math.sqrt(svx * svx + svy * svy));

    // 3. Volitional Tension: normalized tear distance between mental intent and heavy body
    var rawTension = ptr.active
      ? MATH.clamp01((lagDist - 0.010) / Math.max(0.055, maxLag * 0.78))
      : 0;
    st.volitionalTension = MATH.clamp01(
      MATH.damp(st.volitionalTension || 0, rawTension, rawTension > (st.volitionalTension || 0) ? 10.0 : 4.2, safeDt)
    );
  }

  function findNearLiveLantern(nx, ny) {
    var abyss = SOMNUS.tactileAbyss;
    if (!abyss || typeof abyss.getRelics !== 'function') {
      return null;
    }
    var list = abyss.getRelics();
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (!r || !r.active || r.type !== 'lantern' || r.extinguished || r.alpha < 0.20) {
        continue;
      }
      var dx = r.x - nx;
      var dy = r.y - ny;
      var dist = Math.sqrt(dx * dx + dy * dy);
      if (r.grabbed || dist < 0.095) {
        lanternHitScratch.relic = r;
        lanternHitScratch.dist = dist;
        return lanternHitScratch;
      }
    }
    return null;
  }

  function updateWarmthAndHypothermia(st, dt) {
    var psy = ensurePsycheState(st);
    var ptr = st.pointer;
    var som = st.somaticCursor;
    var opActive = !!(st.opening && st.opening.active);
    var faActive = !!(st.falseAwakening && st.falseAwakening.active);
    var qfProg = MATH.clamp01(st.quietFloorProgress || 0);

    if (warmthWhisperCooldown > 0) {
      warmthWhisperCooldown = Math.max(0, warmthWhisperCooldown - dt);
    }
    if (celloCooldown > 0) {
      celloCooldown = Math.max(0, celloCooldown - dt);
    }

    var ptrActive = !!(ptr && ptr.active);
    var somX = som ? som.x : 0.5;
    var somY = som ? som.y : 0.5;
    var somSpeed = ptr ? (ptr.speed || 0) : 0;
    var waterTopY = 1.0 - ((st.submersionLevel || 0) + (somX - 0.5) * (st.tankTilt || 0) * 0.28);
    var aboveWater = somY < waterTopY - 0.03;
    var localFog = st.localFogAtPointer || 0;
    var opWarmAllowed = !opActive || !!(st.opening && st.opening.lanternReleased);
    var nearLantern = (ptrActive && !faActive && opWarmAllowed) ? findNearLiveLantern(somX, somY) : null;

    var onFogGlass = ptrActive && !faActive && !opActive && aboveWater && localFog > 0.14 && somSpeed < 0.14;
    if (onFogGlass) {
      glassDwellSec = Math.min(3.0, glassDwellSec + dt);
    } else {
      glassDwellSec = MATH.expDecay(glassDwellSec, 2.4, dt);
    }
    psy.warmthDwellSec = glassDwellSec;

    var holdingOrCradlingLantern = !!(nearLantern && (nearLantern.relic.grabbed || somSpeed < 0.18));
    var seekingWarmth = !faActive && qfProg < 0.35 && ((opWarmAllowed && holdingOrCradlingLantern) || (!opActive && glassDwellSec >= GLASS_DWELL_TRIGGER_SEC));

    var warmth = typeof st.bodyWarmth === 'number' ? st.bodyWarmth : 1.0;
    var targetWarmthInt = 0;
    var targetFrostInt = 0;

    if (seekingWarmth) {
      if (warmth > 0.12 && !warmthDepletedFired) {
        // Conduct finite palm warmth into cold glass / weeping lantern
        targetWarmthInt = holdingOrCradlingLantern
          ? 1.0
          : MATH.smoothstep(GLASS_DWELL_TRIGGER_SEC, GLASS_DWELL_TRIGGER_SEC + 0.55, glassDwellSec);
        psy.warmthActiveSource = holdingOrCradlingLantern ? 'lantern' : 'glass';

        // Anchor warmth glow gently at somatic palm
        psy.palmWarmthX = MATH.damp(psy.palmWarmthX, somX, 7.5, dt);
        psy.palmWarmthY = MATH.damp(psy.palmWarmthY, somY, 7.5, dt);
        psy.palmWarmthAnchorAlpha = MATH.damp(psy.palmWarmthAnchorAlpha, 1.0, 4.5, dt);

        // Drain bodyWarmth and permanently erode maxWarmth ceiling toward 0.12 (calibrated for 2~3 tragic warmth cycles)
        var drainRate = holdingOrCradlingLantern ? 0.105 : 0.135;
        warmth = Math.max(0, warmth - drainRate * dt);
        maxWarmth = Math.max(MAX_WARMTH_FLOOR, maxWarmth - drainRate * 0.62 * dt);

        if (!wasWarming && targetWarmthInt > 0.25 && celloCooldown <= 0) {
          wasWarming = true;
          celloCooldown = 5.0;
          psy.warmthCelloPulse = 1.0;
          SOMNUS.emit(EVENTS.PALM_WARMTH_START, {
            source: psy.warmthActiveSource,
            x: somX,
            y: somY,
            bodyWarmth: warmth,
            time: st.time
          });
        }

        if (warmth < WARMTH_DEPLETE_THRESHOLD) {
          warmthDepletedFired = true;
          maxWarmth = Math.min(maxWarmth, 0.22);
          SOMNUS.emit(EVENTS.WARMTH_FADED, {
            x: somX,
            y: somY,
            bodyWarmth: warmth,
            maxWarmth: maxWarmth,
            time: st.time
          });
        }
      } else {
        // Hypothermia backlash: bodyWarmth < 0.15 -> palm freezes cold glass into frost scars
        wasWarming = false;
        psy.warmthActiveSource = '';
        if (onFogGlass && warmth < WARMTH_DEPLETE_THRESHOLD) {
          targetFrostInt = MATH.smoothstep(GLASS_DWELL_TRIGGER_SEC * 0.7, GLASS_DWELL_TRIGGER_SEC + 0.5, glassDwellSec);
          psy.palmWarmthX = MATH.damp(psy.palmWarmthX, somX, 7.5, dt);
          psy.palmWarmthY = MATH.damp(psy.palmWarmthY, somY, 7.5, dt);
        }
      }
    } else {
      wasWarming = false;
      psy.warmthActiveSource = '';
      // Extremely slow partial recovery, never exceeding permanently degraded maxWarmth
      if (warmth < maxWarmth) {
        warmth = Math.min(maxWarmth, warmth + 0.022 * dt);
      }
      if (warmth >= 0.18) {
        warmthDepletedFired = false;
      }
      psy.palmWarmthAnchorAlpha = MATH.expDecay(psy.palmWarmthAnchorAlpha, 1.4, dt);
    }

    st.bodyWarmth = MATH.clamp01(warmth);
    psy.maxWarmth = MATH.clamp(maxWarmth, MAX_WARMTH_FLOOR, 1.0);
    st.palmWarmthIntensity = MATH.clamp01(
      MATH.damp(st.palmWarmthIntensity || 0, targetWarmthInt, targetWarmthInt > (st.palmWarmthIntensity || 0) ? 4.2 : 1.6, dt)
    );
    psy.palmFrostIntensity = MATH.clamp01(
      MATH.damp(psy.palmFrostIntensity || 0, targetFrostInt, targetFrostInt > (psy.palmFrostIntensity || 0) ? 3.8 : 2.2, dt)
    );
    psy.warmthCelloPulse = MATH.expDecay(psy.warmthCelloPulse || 0, 0.55, dt);
  }

  function bindEvents() {
    if (eventsBound) {
      return;
    }
    eventsBound = true;

    SOMNUS.on(EVENTS.FALSE_AWAKENING, function (payload) {
      if (payload && payload.phase === 3) {
        addGriefEntropy(0.09);
      }
    });

    SOMNUS.on(EVENTS.RELIC_SLIP, function (payload) {
      if (!payload || payload.meaningful !== false) {
        addGriefEntropy(0.03);
      }
    });

    SOMNUS.on(EVENTS.WARMTH_FADED, function () {
      addGriefEntropy(0.045);
    });

    SOMNUS.on(EVENTS.LANTERN_DROWNED, function () {
      addGriefEntropy(0.055);
    });

    SOMNUS.on(EVENTS.PENDULUM_STALLED, function () {
      addGriefEntropy(0.045);
    });

    SOMNUS.on(EVENTS.LETTER_TORN, function () {
      addGriefEntropy(0.065);
    });

    SOMNUS.on(EVENTS.ECHO_EXHAUSTED, function () {
      if (!echoExhaustGriefDone) {
        echoExhaustGriefDone = true;
        addGriefEntropy(0.05);
      } else {
        addGriefEntropy(0.02);
      }
    });

    SOMNUS.on(EVENTS.MEMORY_RESET, function () {
      reset();
    });
  }

  function reset() {
    var st = SOMNUS.state;
    var psy = ensurePsycheState(st);

    hasAlignedPointer = false;
    prevRawX = st.pointer ? st.pointer.rawX : 0.5;
    prevRawY = st.pointer ? st.pointer.rawY : 0.5;
    rawSpeedEma = 0;

    maxWarmth = 1.0;
    glassDwellSec = 0;
    wasWarming = false;
    warmthDepletedFired = false;
    warmthWhisperCooldown = 0;
    celloCooldown = 0;
    echoExhaustGriefDone = false;

    st.griefEntropy = 0;
    st.somaticCursor.x = 0.5;
    st.somaticCursor.y = 0.5;
    st.somaticCursor.vx = 0;
    st.somaticCursor.vy = 0;
    st.volitionalTension = 0;
    st.bodyWarmth = 1.0;
    st.palmWarmthIntensity = 0;
    st.knockCount = 0;
    st.echoExhaustion = 0;

    psy.maxWarmth = 1.0;
    psy.palmWarmthX = 0.5;
    psy.palmWarmthY = 0.5;
    psy.palmWarmthAnchorAlpha = 0;
    psy.palmFrostIntensity = 0;
    psy.warmthDwellSec = 0;
    psy.warmthActiveSource = '';
    psy.intentX = 0.5;
    psy.intentY = 0.5;
    psy.warmthCelloPulse = 0;
  }

  function init() {
    if (initialized) {
      return;
    }
    initialized = true;
    ensurePsycheState(SOMNUS.state);
    bindEvents();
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
    var opActive = !!(st.opening && st.opening.active);
    var qfProg = MATH.clamp01(st.quietFloorProgress || 0);

    // Slow irreversible emotional exhaustion drift calibrated for 5-minute tragic arc
    if (!opActive && qfProg < 0.25) {
      addGriefEntropy(safeDt * 0.0026 * (0.65 + 0.70 * (st.submersionLevel || 0)));
    }

    updateWarmthAndHypothermia(st, safeDt);
  }

  SOMNUS.psycheErosion = {
    isStub: false,
    stage: 14,
    init: init,
    update: update,
    reset: reset,
    stepSomaticCursor: stepSomaticCursor,
    addGriefEntropy: addGriefEntropy,
    getStatus: function () {
      var st = SOMNUS.state;
      var psy = st.psyche || {};
      return {
        griefEntropy: st.griefEntropy,
        volitionalTension: st.volitionalTension,
        bodyWarmth: st.bodyWarmth,
        maxWarmth: psy.maxWarmth,
        palmWarmthIntensity: st.palmWarmthIntensity,
        palmFrostIntensity: psy.palmFrostIntensity,
        knockCount: st.knockCount,
        echoExhaustion: st.echoExhaustion
      };
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);

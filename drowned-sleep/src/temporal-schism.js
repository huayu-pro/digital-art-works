(function (global) {
  'use strict';

  var SOMNUS = global.SOMNUS;
  if (!SOMNUS) {
    return;
  }

  var MATH = SOMNUS.MATH;
  var EVENTS = SOMNUS.EVENTS;
  var TWO_PI = Math.PI * 2;

  // 240-slot fixed-60Hz zero-GC ring buffer (4.0 seconds exact real history at any monitor refresh rate)
  var HISTORY_SLOTS = 240;
  var SAMPLE_INTERVAL = 1 / 60;
  var LAYER4_CLIMB_SEC = 8.0;
  var AUTONOMY_DELAY_SEC = 10.0;
  var TOUCH_CHARGE_SEC = 1.4;
  var TOUCH_BURST_SEC = 2.6;
  var TOUCH_DIST_THRESHOLD = 0.032;

  var histTime = new Float64Array(HISTORY_SLOTS);
  var histBreath = new Float32Array(HISTORY_SLOTS);
  var histEyelid = new Float32Array(HISTORY_SLOTS);
  var histHeartbeat = new Float32Array(HISTORY_SLOTS);
  var histHeartbeatGlow = new Float32Array(HISTORY_SLOTS);
  var histDolly = new Float32Array(HISTORY_SLOTS);
  var histCamRoll = new Float32Array(HISTORY_SLOTS);
  var histCamYaw = new Float32Array(HISTORY_SLOTS);
  var histCamPitch = new Float32Array(HISTORY_SLOTS);
  var histMoonTearY = new Float32Array(HISTORY_SLOTS);
  var histCursorX = new Float32Array(HISTORY_SLOTS);
  var histCursorY = new Float32Array(HISTORY_SLOTS);
  var histGazeX = new Float32Array(HISTORY_SLOTS);
  var histGazeY = new Float32Array(HISTORY_SLOTS);

  var histCursor = 0;
  var histCount = 0;
  var sampleAccum = 0;

  var initialized = false;
  var layer4Elapsed = 0;
  var layer4SchismFloor = 0;
  var layer4FalseAwakeningBoost = false;
  var currentDelay = 0;
  var lastFractureEmitted = false;
  var lastLayerSeen = 1;

  // Autonomous doppelganger AI state (zero per-frame allocations)
  var BEHAVIOR_MODES = ['mirror', 'betrayal', 'lure'];
  var modeName = 'mirror'; // 'mirror' | 'betrayal' | 'lure'
  var modeTimer = 0;
  var modeDuration = 6.8;
  var modeCycleIdx = 0;
  var betrayalAngle = 0;
  var betrayalCenterX = 0.72;
  var betrayalCenterY = 0.50;
  var betrayalRippleTimer = 2.2;

  // Seam Touch Climax state
  var burstActive = false;
  var burstElapsed = 0;
  var touchCooldown = 0;
  var recedeTimer = 0;
  var spiralPhase = 0;

  // Deterministic lightweight PRNG for subtle organic durations (5~9s mode switch)
  var rngState = 0x73c41b29;
  function rand() {
    rngState = (rngState * 1664525 + 1013904223) >>> 0;
    return rngState / 4294967296;
  }

  function writeSlot(st, sampleTime) {
    histTime[histCursor] = sampleTime;
    histBreath[histCursor] = st.breathValue;
    histEyelid[histCursor] = st.eyelidOpen;
    histHeartbeat[histCursor] = st.heartbeatPulse;
    histHeartbeatGlow[histCursor] = st.heartbeatGlow;
    histDolly[histCursor] = st.dollyZoom;
    histCamRoll[histCursor] = st.cameraRoll;
    histCamYaw[histCursor] = st.cameraYaw || 0;
    histCamPitch[histCursor] = st.cameraPitch || 0;
    histMoonTearY[histCursor] = st.moonTearY || 0;
    histCursorX[histCursor] = st.pointer.x;
    histCursorY[histCursor] = st.pointer.y;
    histGazeX[histCursor] = st.gaze.x;
    histGazeY[histCursor] = st.gaze.y;

    histCursor = (histCursor + 1) % HISTORY_SLOTS;
    if (histCount < HISTORY_SLOTS) {
      histCount += 1;
    }
  }

  function seedHistory(st) {
    histCursor = 0;
    histCount = 0;
    sampleAccum = 0;
    var baseT = st.time || 0;
    // Pre-seed 120 slots (2.0s) so immediate debugSetLayer(4) never reads empty history
    for (var i = 119; i >= 0; i--) {
      writeSlot(st, baseT - i * SAMPLE_INTERVAL);
    }
  }

  function copySlotToSnapshot(idx, snap, ageSec) {
    snap.time = histTime[idx];
    snap.breathValue = histBreath[idx];
    snap.eyelidOpen = histEyelid[idx];
    snap.heartbeatPulse = histHeartbeat[idx];
    snap.heartbeatGlow = histHeartbeatGlow[idx];
    snap.dollyZoom = histDolly[idx];
    snap.cameraRoll = histCamRoll[idx];
    snap.cameraYaw = histCamYaw[idx];
    snap.cameraPitch = histCamPitch[idx];
    snap.moonTearY = histMoonTearY[idx];
    snap.cursorX = histCursorX[idx];
    snap.cursorY = histCursorY[idx];
    snap.gazeX = histGazeX[idx];
    snap.gazeY = histGazeY[idx];
    snap.age = ageSec;
    snap.ready = true;
  }

  function sampleHistoryAt(targetTime, latestTime, snap) {
    if (histCount === 0) {
      return false;
    }
    var oldestIdx = (histCursor - histCount + HISTORY_SLOTS) % HISTORY_SLOTS;
    var newestIdx = (histCursor - 1 + HISTORY_SLOTS) % HISTORY_SLOTS;

    if (targetTime <= histTime[oldestIdx]) {
      copySlotToSnapshot(oldestIdx, snap, Math.max(0, latestTime - histTime[oldestIdx]));
      return true;
    }
    if (targetTime >= histTime[newestIdx]) {
      copySlotToSnapshot(newestIdx, snap, 0);
      return true;
    }

    // Binary search inside circular buffer (O(log N), strictly monotonic histTime)
    var lo = 0;
    var hi = histCount - 1;
    while (lo + 1 < hi) {
      var mid = (lo + hi) >> 1;
      var midIdx = (oldestIdx + mid) % HISTORY_SLOTS;
      if (histTime[midIdx] <= targetTime) {
        lo = mid;
      } else {
        hi = mid;
      }
    }

    var idx0 = (oldestIdx + lo) % HISTORY_SLOTS;
    var idx1 = (oldestIdx + hi) % HISTORY_SLOTS;
    var t0 = histTime[idx0];
    var t1 = histTime[idx1];
    var span = t1 - t0;
    var u = span > 0.00001 ? MATH.clamp01((targetTime - t0) / span) : 0;

    snap.time = MATH.lerp(t0, t1, u);
    snap.breathValue = MATH.lerp(histBreath[idx0], histBreath[idx1], u);
    snap.eyelidOpen = MATH.lerp(histEyelid[idx0], histEyelid[idx1], u);
    snap.heartbeatPulse = MATH.lerp(histHeartbeat[idx0], histHeartbeat[idx1], u);
    snap.heartbeatGlow = MATH.lerp(histHeartbeatGlow[idx0], histHeartbeatGlow[idx1], u);
    snap.dollyZoom = MATH.lerp(histDolly[idx0], histDolly[idx1], u);
    snap.cameraRoll = MATH.lerp(histCamRoll[idx0], histCamRoll[idx1], u);
    snap.cameraYaw = MATH.lerp(histCamYaw[idx0], histCamYaw[idx1], u);
    snap.cameraPitch = MATH.lerp(histCamPitch[idx0], histCamPitch[idx1], u);
    snap.moonTearY = MATH.lerp(histMoonTearY[idx0], histMoonTearY[idx1], u);
    snap.cursorX = MATH.lerp(histCursorX[idx0], histCursorX[idx1], u);
    snap.cursorY = MATH.lerp(histCursorY[idx0], histCursorY[idx1], u);
    snap.gazeX = MATH.lerp(histGazeX[idx0], histGazeX[idx1], u);
    snap.gazeY = MATH.lerp(histGazeY[idx0], histGazeY[idx1], u);
    snap.age = Math.max(0, latestTime - snap.time);
    snap.ready = true;
    return true;
  }

  function pickNextBehaviorMode(st) {
    modeCycleIdx = (modeCycleIdx + 1) % BEHAVIOR_MODES.length;
    var next = BEHAVIOR_MODES[modeCycleIdx];

    // Bias toward betrayal when the user stops moving, or lure when user approaches seam
    var distToSeam = Math.abs((st.pointer ? st.pointer.x : 0.5) - st.seamX);
    if (distToSeam < 0.14 && st.pointer.speed < 0.45 && rand() < 0.65) {
      next = 'lure';
    } else if (st.pointer.dwellTime > 2.2 && rand() < 0.65) {
      next = 'betrayal';
    }

    modeName = next;
    modeTimer = 0;
    modeDuration = 5.0 + rand() * 4.0; // Smooth switch every 5 ~ 9 seconds

    if (modeName === 'betrayal') {
      betrayalCenterX = MATH.clamp(st.seamX + 0.16 + rand() * 0.16, st.seamX + 0.13, 0.84);
      betrayalCenterY = MATH.clamp(0.32 + rand() * 0.36, 0.24, 0.74);
      betrayalRippleTimer = 1.4;
    }
  }

  function resetAllState() {
    var st = SOMNUS.state;
    layer4Elapsed = 0;
    layer4SchismFloor = 0;
    layer4FalseAwakeningBoost = false;
    currentDelay = 0;
    lastFractureEmitted = false;
    lastLayerSeen = Math.max(1, st.dreamLayer || 1);

    modeName = 'mirror';
    modeTimer = 0;
    modeDuration = 6.5;
    modeCycleIdx = 0;
    betrayalAngle = 0;
    betrayalRippleTimer = 2.2;

    burstActive = false;
    burstElapsed = 0;
    touchCooldown = 0;
    recedeTimer = 0;
    spiralPhase = 0;

    st.schismIntensity = 0;
    st.seamX = 0.5;
    st.pastSnapshot.delaySeconds = 0;
    st.pastSnapshot.drift = 0;
    st.pastSnapshot.freezeFactor = 0;

    var dop = st.doppelganger;
    dop.active = false;
    dop.autonomy = 0;
    dop.x = st.pointer.x;
    dop.y = st.pointer.y;
    dop.prevX = dop.x;
    dop.prevY = dop.y;
    dop.vx = 0;
    dop.vy = 0;
    dop.targetX = 0.72;
    dop.targetY = 0.5;
    dop.touchCharge = 0;
    dop.touching = false;
    dop.touchBurst = 0;
    dop.touchY = 0.5;
    dop.behaviorMode = 'echo';
    dop.fluidInject = 0;
    dop.opacity = 0;
    dop.divergence = 0;

    seedHistory(st);
  }

  function onDebugLayerChange(targetLayer, instant) {
    var st = SOMNUS.state;
    var dop = st.doppelganger;
    lastLayerSeen = targetLayer;
    burstActive = false;
    burstElapsed = 0;
    recedeTimer = 0;
    touchCooldown = 0;
    dop.touchCharge = 0;
    dop.touching = false;
    dop.touchBurst = 0;

    if (targetLayer <= 2) {
      layer4Elapsed = 0;
      layer4SchismFloor = 0;
      layer4FalseAwakeningBoost = false;
      st.schismIntensity = 0;
      currentDelay = 0;
      dop.autonomy = 0;
      dop.active = false;
      dop.opacity = 0;
      dop.behaviorMode = 'echo';
      lastFractureEmitted = false;
      return;
    }

    if (targetLayer === 3) {
      layer4Elapsed = 0;
      layer4SchismFloor = 0;
      layer4FalseAwakeningBoost = false;
      st.schismIntensity = 0.22;
      currentDelay = 0.35;
      dop.autonomy = 0;
      dop.behaviorMode = 'echo';
      lastFractureEmitted = false;
      return;
    }

    // Layer 4+: start from Layer 3 omen (0.22) and climb slowly over 8s, or jump straight to climax if instant===true
    if (instant) {
      layer4Elapsed = AUTONOMY_DELAY_SEC + 2.0;
      layer4SchismFloor = 1.0;
      layer4FalseAwakeningBoost = true;
      st.schismIntensity = 1.0;
      currentDelay = 1.85;
      dop.autonomy = 1.0;
      dop.active = true;
      dop.opacity = 0.92;
      dop.x = MATH.clamp(st.seamX + 0.14, 0.58, 0.84);
      dop.y = 0.50;
      dop.prevX = dop.x;
      dop.prevY = dop.y;
      dop.targetX = dop.x;
      dop.targetY = dop.y;
      modeName = 'lure';
      modeTimer = 0;
      modeDuration = 7.0;
      dop.behaviorMode = 'lure';
      // Ensure pre-seeded history from closed opening ritual opens cleanly for instant QA inspection
      for (var hi = 0; hi < histCount; hi++) {
        if (histEyelid[hi] < 0.60) {
          histEyelid[hi] = 0.74;
        }
      }
    } else {
      layer4Elapsed = 0;
      layer4SchismFloor = Math.max(layer4SchismFloor, 0.22);
      layer4FalseAwakeningBoost = targetLayer >= 5;
      st.schismIntensity = layer4SchismFloor;
      currentDelay = Math.max(currentDelay, 0.35);
      dop.autonomy = targetLayer >= 5 ? 0.35 : 0;
      dop.behaviorMode = targetLayer >= 5 ? 'mirror' : 'echo';
    }

    if (!lastFractureEmitted) {
      lastFractureEmitted = true;
      SOMNUS.emit(EVENTS.SCHISM_FRACTURE, {
        schismIntensity: st.schismIntensity,
        seamX: st.seamX,
        dreamLayer: targetLayer,
        time: st.time
      });
    }
  }

  function triggerSeamTouchClimax(customY) {
    var st = SOMNUS.state;
    var dop = st.doppelganger;
    var touchY = MATH.clamp(
      typeof customY === 'number' && isFinite(customY) ? customY : ((st.pointer.y + dop.y) * 0.5),
      0.20,
      0.80
    );

    burstActive = true;
    burstElapsed = 0;
    touchCooldown = 6.5;
    recedeTimer = 0;
    spiralPhase = 0;

    dop.touching = false;
    dop.touchCharge = 1.0;
    dop.touchBurst = 1.0;
    dop.touchY = touchY;
    dop.active = true;
    dop.opacity = Math.max(dop.opacity, 0.92);

    SOMNUS.pushRipple(st.seamX, touchY, 0.88);
    SOMNUS.emit(EVENTS.SEAM_TOUCH, {
      phase: 'burst',
      x: st.seamX,
      y: touchY,
      duration: TOUCH_BURST_SEC,
      time: st.time
    });
    return true;
  }

  function captureSnapshot() {
    var st = SOMNUS.state;
    if (histCount < 4) {
      return false;
    }
    st.pastSnapshot.ready = true;
    st.pastSnapshot.capturedAt = st.time;
    SOMNUS.emit(EVENTS.SCHISM_FRACTURE, {
      schismIntensity: st.schismIntensity,
      seamX: st.seamX,
      time: st.time
    });
    return true;
  }

  function init() {
    if (initialized) {
      return;
    }
    initialized = true;

    var st = SOMNUS.state;
    lastLayerSeen = Math.max(1, st.dreamLayer || 1);
    if (lastLayerSeen >= 4) {
      layer4SchismFloor = 0.22;
      layer4FalseAwakeningBoost = lastLayerSeen >= 5;
    }
    seedHistory(st);

    SOMNUS.on(EVENTS.MEMORY_RESET, function () {
      resetAllState();
    });

    SOMNUS.on(EVENTS.FALSE_AWAKENING, function (payload) {
      if (!payload || payload.phase < 3) {
        return;
      }
      var newLayer = Math.max(1, payload.dreamLayer || SOMNUS.state.dreamLayer || 1);
      if (newLayer >= 5 || (lastLayerSeen >= 4 && newLayer >= 4)) {
        layer4FalseAwakeningBoost = true;
      }
      lastLayerSeen = newLayer;
    });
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
    var dop = st.doppelganger;
    var snap = st.pastSnapshot;
    var effLayer = Math.max(1, st.dreamLayer || 1);
    var openingActive = !!(st.opening && st.opening.active);

    // 1. Fixed-cadence 60Hz sampling into 240-slot ring buffer (frame-rate independent)
    sampleAccum += safeDt;
    if (sampleAccum >= SAMPLE_INTERVAL) {
      var steps = Math.min(4, Math.floor(sampleAccum / SAMPLE_INTERVAL));
      sampleAccum -= steps * SAMPLE_INTERVAL;
      for (var s = 0; s < steps; s++) {
        writeSlot(st, st.time - (steps - 1 - s) * SAMPLE_INTERVAL);
      }
    } else if (histCount === 0) {
      writeSlot(st, st.time);
    }

    // Detect layer entry transitions
    if (effLayer >= 4 && lastLayerSeen < 4) {
      layer4Elapsed = 0;
      layer4SchismFloor = Math.max(layer4SchismFloor, st.schismIntensity, 0.22);
    }
    if (effLayer >= 5) {
      layer4FalseAwakeningBoost = true;
    }
    lastLayerSeen = effLayer;

    // 2. Schism intensity evolution:
    //    Layer 1~2 => 0.0
    //    Layer 3   => 0.22 faint omen
    //    Layer 4+  => slow irreversible 8-second climb to 1.0
    if (effLayer <= 2) {
      layer4Elapsed = 0;
      layer4SchismFloor = 0;
      st.schismIntensity = MATH.damp(st.schismIntensity, 0.0, 2.0, safeDt);
      if (st.schismIntensity < 0.0005) {
        st.schismIntensity = 0;
      }
    } else if (effLayer === 3) {
      var targetL3 = openingActive ? 0.0 : 0.22;
      st.schismIntensity = MATH.damp(st.schismIntensity, targetL3, 0.65, safeDt);
    } else {
      if (!openingActive) {
        layer4Elapsed += safeDt;
      }
      var climbFrac = MATH.smootherstep(0.0, LAYER4_CLIMB_SEC, layer4Elapsed);
      var climbTarget = 0.22 + 0.78 * climbFrac;
      if (climbTarget > layer4SchismFloor) {
        layer4SchismFloor = climbTarget;
      }
      var irreversibleFloor = openingActive ? 0.0 : layer4SchismFloor;
      var damped = MATH.damp(st.schismIntensity, irreversibleFloor, 1.35, safeDt);
      st.schismIntensity = openingActive ? damped : Math.max(st.schismIntensity, damped);

      if (!lastFractureEmitted && st.schismIntensity >= 0.45) {
        lastFractureEmitted = true;
        SOMNUS.emit(EVENTS.SCHISM_FRACTURE, {
          schismIntensity: st.schismIntensity,
          seamX: st.seamX,
          dreamLayer: effLayer,
          time: st.time
        });
      }
    }

    var schism = MATH.clamp01(st.schismIntensity);

    // 3. Seam X coordinate: strictly bounded inside [0.45, 0.55], slowly breathing
    var breathOffset = (st.breathValue - 0.5) * 0.052;
    var tideOffset = 0.015 * Math.sin(st.time * 0.19) + 0.009 * Math.cos(st.time * 0.113);
    var targetSeam = MATH.clamp(0.50 + (breathOffset + tideOffset) * (0.35 + 0.65 * schism), 0.45, 0.55);
    st.seamX = MATH.clamp(MATH.damp(st.seamX, targetSeam, 0.85, safeDt), 0.45, 0.55);

    // 4. Delay stretching (Layer 3: 0.35s -> Layer 4+: linearly to 1.85s) & exact linear interpolation
    var targetDelay = 0;
    if (effLayer === 3) {
      targetDelay = 0.35 * MATH.clamp01(schism / 0.22);
    } else if (effLayer >= 4) {
      var l4Norm = MATH.clamp01((schism - 0.22) / 0.78);
      targetDelay = MATH.lerp(0.35, 1.85, l4Norm);
    }
    // Rate-limit delay growth strictly below 0.65 s/s so sampled past time stays smoothly forward-moving
    var maxStep = 0.55 * safeDt;
    if (targetDelay > currentDelay + maxStep) {
      currentDelay += maxStep;
    } else {
      currentDelay = MATH.damp(currentDelay, targetDelay, 1.8, safeDt);
    }
    snap.delaySeconds = currentDelay;
    dop.lagSeconds = currentDelay;

    sampleHistoryAt(st.time - currentDelay, st.time, snap);
    snap.capturedAt = st.time;
    snap.drift = MATH.damp(
      snap.drift,
      Math.abs(st.pointer.x - snap.cursorX) + Math.abs(st.pointer.y - snap.cursorY),
      2.2,
      safeDt
    );
    snap.freezeFactor = schism * (0.35 + 0.65 * st.madness);

    // 5. Autonomous Doppelganger Personality State Machine
    if (touchCooldown > 0) {
      touchCooldown = Math.max(0, touchCooldown - safeDt);
    }
    if (recedeTimer > 0) {
      recedeTimer = Math.max(0, recedeTimer - safeDt);
    }

    var shouldAwaken = effLayer >= 4 && !openingActive && (layer4Elapsed > AUTONOMY_DELAY_SEC || layer4FalseAwakeningBoost);
    if (shouldAwaken) {
      dop.autonomy = MATH.clamp01(MATH.damp(dop.autonomy, 1.0, 0.24, safeDt));
    } else if (effLayer <= 2) {
      dop.autonomy = MATH.expDecay(dop.autonomy, 2.2, safeDt);
    } else {
      dop.autonomy = MATH.damp(dop.autonomy, 0.0, 0.8, safeDt);
    }

    var autonomy = dop.autonomy;
    var userX = st.pointer.x;
    var userY = st.pointer.y;
    var seamX = st.seamX;
    var wantActive = schism > 0.12 && !openingActive && !(st.falseAwakening && st.falseAwakening.active);
    dop.active = wantActive;

    // 5a. Compute autonomous right-half target position
    var autoX = dop.targetX;
    var autoY = dop.targetY;
    var fluidInjectTarget = 0;

    if (burstActive) {
      burstElapsed += safeDt;
      var bu = MATH.clamp01(burstElapsed / TOUCH_BURST_SEC);
      if (burstElapsed >= TOUCH_BURST_SEC) {
        burstActive = false;
        dop.touchBurst = 0;
        dop.touchCharge = 0;
        recedeTimer = 3.8;
        modeName = 'mirror';
        modeTimer = 0;
        modeDuration = 6.5;
      } else {
        var rise = MATH.smootherstep(0.0, 0.16, burstElapsed);
        var fall = 1.0 - MATH.smootherstep(1.55, TOUCH_BURST_SEC, burstElapsed);
        dop.touchBurst = MATH.clamp01(rise * fall);
        dop.touchCharge = dop.touchBurst;

        if (burstElapsed < 1.68) {
          // Magnetic harmonic resonance against the seam synced with heartbeat
          var vib = Math.sin(st.time * 26.0) * (0.0014 + 0.0018 * st.heartbeatPulse);
          autoX = seamX + 0.011 + Math.abs(vib) * 0.5;
          autoY = MATH.clamp(dop.touchY + vib, 0.16, 0.84);
          dop.behaviorMode = 'lure';
          fluidInjectTarget = 0.85;
        } else {
          // Sorrowful/startled slow retreat back into right-side deep fog with silver spiral smoke
          var retU = MATH.smootherstep(1.68, TOUCH_BURST_SEC, burstElapsed);
          spiralPhase += safeDt * 3.1;
          var spR = 0.018 * (1.0 - retU * 0.4);
          autoX = MATH.lerp(seamX + 0.016, seamX + 0.24, retU) + Math.cos(spiralPhase) * spR;
          autoY = MATH.lerp(dop.touchY, 0.62, retU) + Math.sin(spiralPhase) * spR;
          dop.behaviorMode = 'recede';
          fluidInjectTarget = 0.92 * (1.0 - retU * 0.3);
        }
      }
    } else if (recedeTimer > 0) {
      // Lingering gentle drift into deep right fog leaving silver spiral trail
      var recFrac = recedeTimer / 3.8;
      spiralPhase += safeDt * 2.1;
      autoX = MATH.clamp(seamX + 0.22 + Math.cos(spiralPhase) * 0.032 * recFrac, seamX + 0.06, 0.90);
      autoY = MATH.clamp(0.58 + Math.sin(spiralPhase) * 0.038 * recFrac, 0.22, 0.80);
      dop.behaviorMode = 'recede';
      dop.touchBurst = 0;
      fluidInjectTarget = 0.62 * recFrac;
    } else {
      dop.touchBurst = MATH.expDecay(dop.touchBurst, 5.0, safeDt);

      if (autonomy > 0.04) {
        modeTimer += safeDt;
        if (modeTimer >= modeDuration && !dop.touching) {
          pickNextBehaviorMode(st);
        }

        // Reciprocal attraction when user intentionally hovers near the left side of the seam
        var userNearSeam = userX <= seamX + 0.025 && (seamX - userX) < 0.085 && schism > 0.35 && touchCooldown <= 0;
        if (userNearSeam && autonomy > 0.35) {
          modeName = 'lure';
        }

        if (modeName === 'mirror') {
          // Mode A: One-way glass slow vertical mirroring across seam
          var mirroredDist = userX < seamX ? (seamX - userX) * 0.72 : 0.14;
          autoX = MATH.clamp(seamX + Math.max(0.055, mirroredDist), seamX + 0.045, 0.90);
          autoY = MATH.clamp(userY + Math.sin(st.time * 0.65) * 0.012, 0.14, 0.86);
          fluidInjectTarget = 0.20;
        } else if (modeName === 'betrayal') {
          // Mode B: Betrayal of Stillness — keeps gliding & drawing slow circle while you are still
          betrayalAngle += safeDt * 0.62;
          var rx = 0.068 + 0.012 * Math.sin(st.time * 0.37);
          var ry = 0.082 + 0.014 * Math.cos(st.time * 0.31);
          autoX = MATH.clamp(betrayalCenterX + Math.cos(betrayalAngle) * rx, seamX + 0.055, 0.90);
          autoY = MATH.clamp(betrayalCenterY + Math.sin(betrayalAngle) * ry, 0.16, 0.84);
          var userStillBoost = st.pointer.speed < 0.08 ? 1.0 : 0.45;
          fluidInjectTarget = 0.68 * userStillBoost;

          if (wantActive && autonomy > 0.50 && st.pointer.speed < 0.08) {
            betrayalRippleTimer -= safeDt;
            if (betrayalRippleTimer <= 0) {
              betrayalRippleTimer = 3.1 + rand() * 1.8;
              SOMNUS.pushRipple(dop.x, dop.y, 0.24);
            }
          }
        } else {
          // Mode C: Lure at Seam — creeps right beside seamX and trembles softly with breath
          var breathTremorX = Math.sin(st.time * 3.8) * 0.0018 + (st.breathValue - 0.5) * 0.004;
          var breathTremorY = Math.cos(st.time * 2.9) * 0.0032 + st.heartbeatPulse * 0.0022;
          var lureY = userNearSeam ? MATH.lerp(dop.y, userY, 0.35) : MATH.lerp(0.48, userY, 0.42);
          autoX = MATH.clamp(seamX + (userNearSeam ? 0.013 : 0.018) + breathTremorX, seamX + 0.009, seamX + 0.042);
          autoY = MATH.clamp(lureY + breathTremorY, 0.20, 0.80);
          fluidInjectTarget = 0.32;
        }
        dop.behaviorMode = modeName;
      } else {
        // Pure temporal echo phase (Layer 3 or first 10s of Layer 4)
        autoX = snap.cursorX;
        autoY = snap.cursorY;
        dop.behaviorMode = 'echo';
        fluidInjectTarget = 0.12;
      }
    }

    // 5b. Blend echo trajectory -> autonomous right-half trajectory with high-viscosity mercury damping
    var targetX = MATH.lerp(snap.cursorX, autoX, autonomy);
    var targetY = MATH.lerp(snap.cursorY, autoY, autonomy);

    // Once awakened (autonomy > 0.55) keep autonomous entity on right half of the seam
    if (autonomy > 0.55 && !burstActive) {
      var minRightX = modeName === 'lure' ? (seamX + 0.010) : (seamX + 0.032);
      targetX = Math.max(targetX, minRightX);
    }

    dop.targetX = MATH.clamp(targetX, 0.06, 0.94);
    dop.targetY = MATH.clamp(targetY, 0.08, 0.92);

    dop.prevX = dop.x;
    dop.prevY = dop.y;
    var followLambda = burstActive ? 7.5 : (autonomy > 0.5 ? (modeName === 'lure' ? 2.1 : 1.45) : 3.4);
    dop.x = MATH.damp(dop.x, dop.targetX, followLambda, safeDt);
    dop.y = MATH.damp(dop.y, dop.targetY, followLambda, safeDt);
    dop.vx = MATH.clamp((dop.x - dop.prevX) / safeDt, -6, 6);
    dop.vy = MATH.clamp((dop.y - dop.prevY) / safeDt, -6, 6);

    var dxU = userX - dop.x;
    var dyU = userY - dop.y;
    var distToUser = Math.sqrt(dxU * dxU + dyU * dyU);
    dop.divergence = distToUser;
    dop.gazeAngle = Math.atan2(snap.gazeY - 0.5, snap.gazeX - 0.5);
    dop.fluidInject = MATH.damp(dop.fluidInject, wantActive ? fluidInjectTarget * Math.max(0.25, autonomy) : 0, 3.0, safeDt);

    // 6. Seam Touch Climax detection (user cursor approaches doppelganger across seam < 0.032)
    if (!burstActive && wantActive && schism > 0.35 && touchCooldown <= 0 && recedeTimer <= 0) {
      var nearSeamBoth = Math.abs(userX - seamX) < 0.048 && Math.abs(dop.x - seamX) < 0.048;
      var acrossOrTouching = (userX <= seamX + 0.014 && dop.x >= seamX - 0.008) || nearSeamBoth;
      var isClose = distToUser < TOUCH_DIST_THRESHOLD && acrossOrTouching;

      if (isClose) {
        dop.touching = true;
        dop.touchY = MATH.clamp((userY + dop.y) * 0.5, 0.18, 0.82);
        dop.touchCharge = MATH.clamp01(dop.touchCharge + safeDt / TOUCH_CHARGE_SEC);
        if (dop.touchCharge >= 1.0) {
          triggerSeamTouchClimax(dop.touchY);
        }
      } else {
        dop.touching = false;
        dop.touchCharge = MATH.expDecay(dop.touchCharge, 1.85, safeDt);
      }
    } else if (!burstActive) {
      dop.touching = false;
      dop.touchCharge = MATH.expDecay(dop.touchCharge, 2.5, safeDt);
    }

    // 7. Doppelganger visual opacity (smooth, zero snap)
    var moveOrAuto = Math.max(MATH.smoothstep(0.014, 0.085, distToUser), autonomy * 0.95, dop.touchBurst);
    var targetOp = wantActive ? MATH.clamp01(MATH.smoothstep(0.12, 0.42, schism) * (0.28 + 0.72 * moveOrAuto)) : 0.0;
    dop.opacity = MATH.damp(dop.opacity, targetOp, wantActive ? 1.8 : 2.6, safeDt);
  }

  SOMNUS.temporalSchism = {
    isStub: false,
    stage: 6,
    HISTORY_SLOTS: HISTORY_SLOTS,
    init: init,
    update: update,
    render: function () {},
    captureSnapshot: captureSnapshot,
    onDebugLayerChange: onDebugLayerChange,
    triggerSeamTouch: triggerSeamTouchClimax,
    reset: resetAllState,
    getSchismState: function () {
      var st = SOMNUS.state;
      return {
        schismIntensity: st.schismIntensity,
        seamX: st.seamX,
        pastSnapshot: st.pastSnapshot,
        doppelganger: st.doppelganger
      };
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);

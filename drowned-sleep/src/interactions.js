(function (global) {
  'use strict';

  var SOMNUS = global.SOMNUS;
  if (!SOMNUS) {
    return;
  }

  var MATH = SOMNUS.MATH;
  var EVENTS = SOMNUS.EVENTS;
  var TWO_PI = Math.PI * 2;
  var APHASIA_POOL = ['声', '死', '无', '溺', '喉', '醒'];
  var APHASIA_SCHISM_POOL = ['谁', '是', '我', '他', '声', '死', '无', '溺'];
  // Stage 16 philosophical Escape-key sighs (100% closed in 64-glyph dictionary)
  var ESCAPE_WHISPERS = [
    ['醒', '已', '无', '岸'],
    ['深', '眠', '无', '尽']
  ];

  var initialized = false;
  var listenersBound = false;

  // Multi-touch & pointer tracking
  var activePointers = Object.create(null);
  var pointerIds = [];
  var prevPinchDist = 0;
  var prevTwoFingerMidY = 0;
  var twoFingerUpAccum = 0;
  var touchBreathActive = false;
  var keyBreathHeld = false;

  // Hydraulic wheel / trackpad inertia impulse
  var wheelImpulse = 0;

  // Stage 16 Escape-key "no escape sigh" state
  var escapePressCount = 0;
  var escapeCooldown = 0;
  var escapeSpasmTimer = 0;

  // Thrashing detection state
  var lastRawX = 0.5;
  var lastRawY = 0.5;
  var lastMoveVx = 0;
  var lastMoveVy = 0;
  var lastMoveTime = 0;
  var thrashCooldown = 0;

  // Slow-circle vortex detection ring buffer (24 samples)
  var CIRCLE_SAMPLES = 24;
  var circleX = new Float32Array(CIRCLE_SAMPLES);
  var circleY = new Float32Array(CIRCLE_SAMPLES);
  var circleCount = 0;
  var circleCursor = 0;
  var slowCircleActive = false;

  // Dolly-zoom release hysteresis
  var dollyHoldCooldown = 0;

  // Aphasia non-repeating index
  var lastAphasiaIdx = -1;

  // Reset ring swallow transition state
  var resetSwallowTimer = 0;
  var resetPerformed = false;

  // Stage 9 zero-conflict 7-tier gesture arbitration state
  var pressMode = 'none'; // 'none' | 'audioWire' | 'reset' | 'relic' | 'fogWipe' | 'eyelid'
  var pressStartTime = 0;
  var pressStartX = 0.5;
  var pressStartY = 0.5;
  var pressMaxMove = 0;
  var startedInThickFog = false;

  function isInResetRing(clientX, clientY) {
    var ring = SOMNUS.state.resetRing;
    if (!ring) {
      return false;
    }
    var dpr = Math.max(1, SOMNUS.state.dpr || 1);
    var rx = ring.cssX !== undefined ? ring.cssX : (ring.x * (global.innerWidth || 1));
    var ry = ring.cssY !== undefined ? ring.cssY : (ring.y * (global.innerHeight || 1));
    var dx = clientX - rx;
    var dy = clientY - ry;
    var hitR = Math.max(13, (ring.radiusPx || 6) + 7);
    return (dx * dx + dy * dy) <= (hitR * hitR);
  }

  function isInArchiveAperture(clientX, clientY) {
    var st = SOMNUS.state;
    var ap = st.archiveAperture;
    if (!st.archiveUnlocked || !ap) {
      return false;
    }
    var ax = ap.cssX !== undefined ? ap.cssX : (ap.x * (global.innerWidth || 1));
    var ay = ap.cssY !== undefined ? ap.cssY : (ap.y * (global.innerHeight || 1));
    var dx = clientX - ax;
    var dy = clientY - ay;
    var hitR = Math.max(13, (ap.radiusPx || 5) + 8);
    return (dx * dx + dy * dy) <= (hitR * hitR);
  }

  function isInAudioWire(clientX, clientY) {
    var aud = SOMNUS.state.audio;
    if (!aud) {
      return false;
    }
    var cssW = Math.max(1, global.innerWidth || 1);
    var cssH = Math.max(1, global.innerHeight || 1);
    var wx = aud.wireCssX > 0 ? aud.wireCssX : (cssW - 36);
    var wy = aud.wireCssY > 0 ? aud.wireCssY : (cssH - 28);
    var halfW = Math.max(24, (aud.wireLengthPx || 34) * 0.5 + 10);
    var halfH = 16;
    return Math.abs(clientX - wx) <= halfW && Math.abs(clientY - wy) <= halfH;
  }

  function isInMoonRegion(nx, ny) {
    var st = SOMNUS.state;
    var yawShift = -(st.cameraYaw || 0) * 0.42;
    var pitchShift = (st.cameraPitch || 0) * 0.45;
    var moonCx = 0.50 + yawShift;
    var moonCy = 0.34 + pitchShift;
    var dx = (nx - moonCx) * 1.15;
    var dy = ny - moonCy;
    return (dx * dx + dy * dy) <= (0.19 * 0.19);
  }

  function resetCircleBuffer() {
    circleCount = 0;
    circleCursor = 0;
    slowCircleActive = false;
  }

  function pushCircleSample(nx, ny, speed) {
    circleX[circleCursor] = nx;
    circleY[circleCursor] = ny;
    circleCursor = (circleCursor + 1) % CIRCLE_SAMPLES;
    if (circleCount < CIRCLE_SAMPLES) {
      circleCount += 1;
    }
    if (circleCount < 14 || speed > 2.2) {
      if (speed > 2.6) {
        slowCircleActive = false;
      }
      return;
    }

    var cx = 0;
    var cy = 0;
    for (var i = 0; i < circleCount; i++) {
      cx += circleX[i];
      cy += circleY[i];
    }
    cx /= circleCount;
    cy /= circleCount;

    var minR = 999;
    var maxR = 0;
    var sweep = 0;
    var prevAng = 0;
    var hasPrev = false;

    for (var k = 0; k < circleCount; k++) {
      var idx = (circleCursor - circleCount + k + CIRCLE_SAMPLES) % CIRCLE_SAMPLES;
      var dx = circleX[idx] - cx;
      var dy = circleY[idx] - cy;
      var r = Math.sqrt(dx * dx + dy * dy);
      if (r < minR) {
        minR = r;
      }
      if (r > maxR) {
        maxR = r;
      }
      var ang = Math.atan2(dy, dx);
      if (hasPrev) {
        var da = ang - prevAng;
        while (da > Math.PI) {
          da -= TWO_PI;
        }
        while (da < -Math.PI) {
          da += TWO_PI;
        }
        sweep += da;
      }
      prevAng = ang;
      hasPrev = true;
    }

    if (minR > 0.015 && maxR < 0.24 && Math.abs(sweep) >= 1.35) {
      slowCircleActive = true;
      var st = SOMNUS.state;
      st.vortex.centerX = cx;
      st.vortex.centerY = cy;
      st.vortex.direction = sweep >= 0 ? 1 : -1;
      st.vortex.strength = MATH.clamp01(st.vortex.strength + 0.14);
      st.vortex.angularVel = st.vortex.direction * (1.2 + 2.4 * st.vortex.strength);
    }
  }

  function shatterQuietFloor(source) {
    var st = SOMNUS.state;
    var qf = st.quietFloor;
    if (!qf) {
      return false;
    }
    var wasActive = qf.active || qf.progress > 0.06 || (st.quietFloorProgress || 0) > 0.06;
    qf.surrenderSeconds = 0;
    if (!wasActive) {
      return false;
    }
    if (qf.graceTimer > 0) {
      return false;
    }
    qf.active = false;
    qf.elapsed = 0;
    qf.shatterTimer = 1.2;
    qf.shatterFlash = 1.0;

    // Heartbeat thud & sudden black-sea pressure surge back in
    st.heartbeatPulse = Math.max(st.heartbeatPulse, 0.92);
    st.heartbeatGlow = Math.max(st.heartbeatGlow, 0.88);
    st.eyelidBlinkDepth = Math.max(st.eyelidBlinkDepth, 0.34);
    SOMNUS.pushRipple(0.50, 0.50, 0.95);
    SOMNUS.emit(EVENTS.QUIET_FLOOR, {
      phase: 'shatter',
      source: source || 'input',
      duration: 1.2,
      time: st.time
    });
    return true;
  }

  function wakeFromStillness(source) {
    var st = SOMNUS.state;
    shatterQuietFloor(source || 'input');
    var wasDeep = st.stillnessSeconds > 8.0 || st.inversion.active || st.inversion.phosphene > 0.08 || st.inversion.veilAlpha > 0.08;
    st.stillnessSeconds = 0;
    if (wasDeep) {
      st.inversion.active = false;
      st.inversion.dissolvePulse = 1.0;
      if (SOMNUS.overlayCanvas && typeof SOMNUS.overlayCanvas.burstDissolveDust === 'function') {
        SOMNUS.overlayCanvas.burstDissolveDust();
      }
      SOMNUS.emit(EVENTS.INVERSION, { active: false, dissolved: true });
    }
  }

  function triggerFlashback() {
    var st = SOMNUS.state;
    if (st.falseAwakening.active) {
      return false;
    }
    st.flashback.active = true;
    st.flashback.elapsed = 0;
    st.flashback.duration = 0.35;
    st.flashback.intensity = 1.0;
    st.flashback.pupilFlash = 0;
    st.flashback.seed = (st.time * 13.37 + st.flashback.triggerCount * 3.17) % 100.0;
    st.flashback.filmBurn = 1.0;
    st.flashback.frameSlip = 1.0;
    st.flashback.triggerCount += 1;
    st.flashback.shakeEnergy = 0;

    // 5-second +60% eyelid gravity penalty & small permanent madness rise
    st.eyelidGravityPenaltyTimer = 5.0;
    st.madnessBase = MATH.clamp(st.madnessBase + 0.045, 0.24, 0.96);
    st.madness = MATH.clamp01(Math.max(st.madness + 0.08, st.madnessBase));
    SOMNUS.storage.saveMemory();

    SOMNUS.emit(EVENTS.FLASHBACK, {
      count: st.flashback.triggerCount,
      madness: st.madness,
      penaltySec: 5.0
    });
    return true;
  }

  function triggerFalseAwakening() {
    var st = SOMNUS.state;
    if (st.falseAwakening.active) {
      return false;
    }
    st.falseAwakening.active = true;
    st.falseAwakening.phase = 1;
    st.falseAwakening.elapsed = 0;
    st.falseAwakening.duration = 4.5;
    st.falseAwakening.progress = 0;
    st.falseAwakening.lightFlash = 0;
    st.falseAwakening.crackProgress = 0;
    st.falseAwakening.textBurn = 0;
    st.falseAwakening.audioCut = 0;
    st.falseAwakening.escalated = false;
    st.eyelidHoldFullSec = 0;
    st.eyelidPryActive = false;

    SOMNUS.emit(EVENTS.FALSE_AWAKENING, {
      phase: 1,
      dreamLayer: st.dreamLayer
    });
    return true;
  }

  function triggerReset() {
    var st = SOMNUS.state;
    resetSwallowTimer = 1.25;
    resetPerformed = false;
    st.resetRing.holding = false;
    st.resetRing.holdSec = 0;
    st.resetRing.progress = 1.0;
    st.vortex.centerX = st.resetRing.x;
    st.vortex.centerY = st.resetRing.y;
    st.vortex.strength = 1.0;
    st.vortex.direction = 1;
  }

  function syncHoldingBreath(st) {
    st.holdingBreath = !!(keyBreathHeld || touchBreathActive);
  }

  function triggerEscapeSigh(source) {
    var st = SOMNUS.state;
    if (st.falseAwakening && st.falseAwakening.active) {
      return false;
    }
    if (escapeCooldown > 0) {
      return false;
    }
    escapeCooldown = 1.75;
    escapeSpasmTimer = 0.62;
    wakeFromStillness(source || 'escape');

    var chars = ESCAPE_WHISPERS[escapePressCount % ESCAPE_WHISPERS.length];
    escapePressCount += 1;

    SOMNUS.pushRipple(0.50, 0.52, 0.36);
    SOMNUS.emit(EVENTS.AUDIO_UNLOCK, { source: source || 'escape' });
    if (EVENTS.ESCAPE_SIGH) {
      SOMNUS.emit(EVENTS.ESCAPE_SIGH, {
        count: escapePressCount,
        chars: chars,
        time: st.time
      });
    }
    if (EVENTS.GLYPH_WHISPER) {
      SOMNUS.emit(EVENTS.GLYPH_WHISPER, {
        source: 'escape-sigh',
        chars: chars,
        x: 0.50,
        y: 0.54,
        duration: 4.0
      });
    }
    return true;
  }

  function updateTwoFingerGesture(st) {
    if (pointerIds.length !== 2) {
      prevPinchDist = 0;
      prevTwoFingerMidY = 0;
      twoFingerUpAccum = 0;
      if (touchBreathActive) {
        touchBreathActive = false;
        syncHoldingBreath(st);
      }
      return;
    }
    var pA = activePointers[pointerIds[0]];
    var pB = activePointers[pointerIds[1]];
    if (!pA || !pB) {
      prevPinchDist = 0;
      prevTwoFingerMidY = 0;
      return;
    }
    var dx = pA.x - pB.x;
    var dy = pA.y - pB.y;
    var dist = Math.sqrt(dx * dx + dy * dy);
    var midY = (pA.y + pB.y) * 0.5;
    var vw = Math.max(200, global.innerWidth || 800);
    var vh = Math.max(200, global.innerHeight || 800);

    // 1. Two-finger pinch seamlessly drives hydraulic Dolly-Zoom
    if (prevPinchDist > 4 && dist > 4) {
      var pinchDelta = (dist - prevPinchDist) / vw;
      if (Math.abs(pinchDelta) > 0.0018) {
        st.dollyZoomTarget = MATH.clamp(st.dollyZoomTarget + pinchDelta * 3.6, -1.05, 1.05);
        dollyHoldCooldown = 0.24;
      }
    }

    // 2. Two-finger hold + upward swipe seamlessly equals Space breath-hold & surfacing lift
    if (prevTwoFingerMidY > 0) {
      var dyNorm = (midY - prevTwoFingerMidY) / vh;
      if (dyNorm < -0.0012) {
        twoFingerUpAccum = Math.min(0.25, twoFingerUpAccum + (-dyNorm));
        if (twoFingerUpAccum >= 0.016) {
          if (!touchBreathActive) {
            touchBreathActive = true;
            syncHoldingBreath(st);
            st.activeGestureMode = 'twoFingerBreath';
            SOMNUS.emit(EVENTS.AUDIO_UNLOCK, { source: 'two-finger-breath' });
          }
          if (SOMNUS.somaticDrowning && typeof SOMNUS.somaticDrowning.dragUpLift === 'function') {
            SOMNUS.somaticDrowning.dragUpLift(dyNorm * 1.45);
          }
        }
      } else if (dyNorm > 0.015) {
        twoFingerUpAccum = Math.max(0, twoFingerUpAccum - dyNorm * 1.2);
        if (touchBreathActive && twoFingerUpAccum <= 0.004) {
          touchBreathActive = false;
          syncHoldingBreath(st);
        }
      }
    }

    prevPinchDist = dist;
    prevTwoFingerMidY = midY;
  }

  function isInsideGuideUI(ev) {
    if (!ev || !ev.target) {
      return false;
    }
    var el = ev.target;
    if (typeof el.closest === 'function') {
      return !!el.closest('#somnus-guide-root');
    }
    while (el) {
      if (el.id === 'somnus-guide-root') {
        return true;
      }
      el = el.parentNode;
    }
    return false;
  }

  function handlePointerMove(ev) {
    if (isInsideGuideUI(ev)) {
      SOMNUS.state.pointer.active = false;
      return;
    }
    var w = Math.max(1, global.innerWidth || 1);
    var h = Math.max(1, global.innerHeight || 1);
    var nx = MATH.clamp01(ev.clientX / w);
    var ny = MATH.clamp01(ev.clientY / h);
    var st = SOMNUS.state;

    if (activePointers[ev.pointerId]) {
      activePointers[ev.pointerId].x = ev.clientX;
      activePointers[ev.pointerId].y = ev.clientY;
    }

    var dxRaw = nx - lastRawX;
    var dyRaw = ny - lastRawY;
    var moveDist = Math.sqrt(dxRaw * dxRaw + dyRaw * dyRaw);

    if (moveDist > 0.0028) {
      wakeFromStillness('pointermove');
    }

    st.pointer.rawX = nx;
    st.pointer.rawY = ny;
    st.pointer.active = true;
    st.resetRing.hover = isInResetRing(ev.clientX, ev.clientY);
    if (st.archiveAperture) {
      st.archiveAperture.hover = isInArchiveAperture(ev.clientX, ev.clientY);
      if (st.archiveAperture.hover) {
        st.hoverTarget = 'archive';
      } else if (st.hoverTarget === 'archive') {
        st.hoverTarget = null;
      }
    }
    if (st.audio) {
      st.audio.wireHover = isInAudioWire(ev.clientX, ev.clientY);
    }

    // Multi-touch pinch zoom & two-finger hold + up-swipe breath surfacing
    if (pointerIds.length === 2) {
      updateTwoFingerGesture(st);
      return;
    }

    if (st.pointer.leftDown) {
      var dragFromStart = Math.sqrt(
        (nx - pressStartX) * (nx - pressStartX) + (ny - pressStartY) * (ny - pressStartY)
      );
      if (dragFromStart > pressMaxMove) {
        pressMaxMove = dragFromStart;
      }
    }

    var isRelicLocked = pressMode === 'relic' ||
      !!(SOMNUS.tactileAbyss && typeof SOMNUS.tactileAbyss.isDraggingRelic === 'function' && SOMNUS.tactileAbyss.isDraggingRelic());

    // Thrashing detection (high-frequency velocity reversal)
    // Gesture arbitration Priority 2 (Relic) & Priority 3 (Thick condensation wiping, localFog > 0.32)
    var somX = st.somaticCursor ? st.somaticCursor.x : nx;
    var somY = st.somaticCursor ? st.somaticCursor.y : ny;
    var localFog = (SOMNUS.somaticDrowning && typeof SOMNUS.somaticDrowning.sampleLocalFog === 'function')
      ? SOMNUS.somaticDrowning.sampleLocalFog(somX, somY)
      : (st.localFogAtPointer || 0);
    var isWipingFog = !isRelicLocked && localFog > 0.32 && (Math.abs(dxRaw) >= Math.abs(dyRaw) * 0.7 || st.wipeActivity > 0.25);

    if (st.pointer.leftDown && pressMode === 'eyelid' && (startedInThickFog || localFog > 0.34) && pressMaxMove > 0.016 && isWipingFog) {
      pressMode = 'fogWipe';
      st.activeGestureMode = pressMode;
    }

    var now = st.time;
    var dtMove = Math.max(0.004, now - lastMoveTime);
    var curVx = dxRaw / dtMove;
    var curVy = dyRaw / dtMove;
    var curSpeed = Math.sqrt(curVx * curVx + curVy * curVy);

    if (!isRelicLocked && pressMode !== 'reset' && pressMode !== 'archive' && pressMode !== 'fogWipe' && !isWipingFog &&
        moveDist > 0.022 && curSpeed > 1.85 && thrashCooldown <= 0 && !st.falseAwakening.active) {
      var dot = curVx * lastMoveVx + curVy * lastMoveVy;
      if (dot < -1.8) {
        st.flashback.shakeEnergy = Math.min(2.2, st.flashback.shakeEnergy + 0.34 + Math.min(0.28, moveDist * 2.2));
        if (st.flashback.shakeEnergy >= 1.0) {
          thrashCooldown = 1.6;
          triggerFlashback();
        }
      }
    }

    // Priority 4 upward drag struggles lens out of water when submerged > 0.35 (isolated from relic drag & fog wipe)
    if (st.pointer.leftDown && pressMode === 'eyelid' && !st.resetRing.holding && !st.falseAwakening.active && st.submersionLevel > 0.35 && dyRaw < -0.002) {
      if (SOMNUS.somaticDrowning && typeof SOMNUS.somaticDrowning.dragUpLift === 'function') {
        SOMNUS.somaticDrowning.dragUpLift(dyRaw);
      }
    }

    if (moveDist > 0.004) {
      lastMoveVx = curVx;
      lastMoveVy = curVy;
      lastMoveTime = now;
    }
    lastRawX = nx;
    lastRawY = ny;

    // Right-drag vortex stirring
    if (st.pointer.rightDown && !st.falseAwakening.active) {
      var tangCross = (nx - 0.5) * dyRaw - (ny - 0.5) * dxRaw;
      st.vortex.centerX = nx;
      st.vortex.centerY = ny;
      if (Math.abs(tangCross) > 0.00015) {
        st.vortex.direction = tangCross >= 0 ? 1 : -1;
      }
      st.vortex.strength = MATH.clamp01(st.vortex.strength + Math.min(0.24, moveDist * 4.5));
      st.vortex.angularVel = st.vortex.direction * (1.5 + 2.8 * st.vortex.strength);
    } else if (st.pointer.leftDown && pressMode === 'eyelid' && !st.resetRing.holding && !st.falseAwakening.active) {
      pushCircleSample(nx, ny, curSpeed);
    }
  }

  function handlePointerDown(ev) {
    if (isInsideGuideUI(ev)) {
      return;
    }
    var w = Math.max(1, global.innerWidth || 1);
    var h = Math.max(1, global.innerHeight || 1);
    var nx = MATH.clamp01(ev.clientX / w);
    var ny = MATH.clamp01(ev.clientY / h);
    var st = SOMNUS.state;

    wakeFromStillness();

    if (!activePointers[ev.pointerId]) {
      pointerIds.push(ev.pointerId);
    }
    activePointers[ev.pointerId] = { x: ev.clientX, y: ev.clientY, button: ev.button };
    if (pointerIds.length === 2) {
      if (pressMode === 'relic' && SOMNUS.tactileAbyss && typeof SOMNUS.tactileAbyss.releaseRelic === 'function') {
        SOMNUS.tactileAbyss.releaseRelic();
      }
      pressMode = 'twoFinger';
      st.activeGestureMode = 'twoFinger';
      st.resetRing.holding = false;
      if (st.archiveAperture) {
        st.archiveAperture.holding = false;
      }
      prevPinchDist = 0;
      prevTwoFingerMidY = 0;
      twoFingerUpAccum = 0;
      updateTwoFingerGesture(st);
      return;
    }

    if (!st.pointer.active && st.somaticCursor) {
      st.somaticCursor.x = nx;
      st.somaticCursor.y = ny;
      st.somaticCursor.vx = 0;
      st.somaticCursor.vy = 0;
      st.pointer.x = nx;
      st.pointer.y = ny;
      if (st.psyche) {
        st.psyche.intentX = nx;
        st.psyche.intentY = ny;
      }
    }
    st.pointer.rawX = nx;
    st.pointer.rawY = ny;
    st.pointer.active = true;
    st.pointer.button = ev.button;
    lastRawX = nx;
    lastRawY = ny;
    var somX = st.somaticCursor ? st.somaticCursor.x : nx;
    var somY = st.somaticCursor ? st.somaticCursor.y : ny;

    if (ev.button === 2) {
      st.pointer.rightDown = true;
      st.pointer.down = false;
      st.vortex.centerX = nx;
      st.vortex.centerY = ny;
      st.vortex.strength = Math.max(st.vortex.strength, 0.35);
      return;
    }

    // Bottom-right 34px underwater silk audio mute filament (isolates from all gestures)
    if (isInAudioWire(ev.clientX, ev.clientY)) {
      pressMode = 'audioWire';
      st.activeGestureMode = pressMode;
      if (st.audio) {
        st.audio.wireHover = true;
      }
      if (SOMNUS.audioEngine && typeof SOMNUS.audioEngine.toggleMute === 'function') {
        SOMNUS.audioEngine.toggleMute();
      }
      SOMNUS.pushRipple((st.audio && st.audio.wireX) || nx, (st.audio && st.audio.wireY) || ny, 0.36);
      return;
    }

    // Left click or touch
    st.pointer.leftDown = true;
    st.pointer.down = true;
    resetCircleBuffer();
    pressStartTime = st.time;
    pressStartX = nx;
    pressStartY = ny;
    pressMaxMove = 0;
    startedInThickFog = false;

    // Priority 1: Hidden fate-memory reset ring long-press
    if (isInResetRing(ev.clientX, ev.clientY) && !st.falseAwakening.active) {
      pressMode = 'reset';
      st.activeGestureMode = pressMode;
      st.resetRing.holding = true;
      st.resetRing.hover = true;
      SOMNUS.pushRipple(st.resetRing.x, st.resetRing.y, 0.45);
      return;
    }

    // Priority 1b: Silent 10px Darkroom Aperture Mark long-press (2.2s wet-plate specimen capture)
    if (isInArchiveAperture(ev.clientX, ev.clientY) && !st.falseAwakening.active) {
      pressMode = 'archive';
      st.activeGestureMode = pressMode;
      st.archiveAperture.holding = true;
      st.archiveAperture.hover = true;
      SOMNUS.emit(EVENTS.AUDIO_UNLOCK, { source: 'archive-aperture' });
      return;
    }

    SOMNUS.emit(EVENTS.AUDIO_UNLOCK, { source: 'pointerdown' });

    // Priority 2: Grab & haul sinking memory relic (uses heavy Somatic Body coordinates)
    if (!st.falseAwakening.active &&
        SOMNUS.tactileAbyss &&
        typeof SOMNUS.tactileAbyss.tryGrabRelic === 'function' &&
        SOMNUS.tactileAbyss.tryGrabRelic(somX, somY)) {
      pressMode = 'relic';
      st.activeGestureMode = pressMode;
      SOMNUS.pushRipple(somX, somY, 0.36);
      return;
    }

    // Priority 3 / 4: Prepare fog-wipe detection or eyelid prying (Priority 6 short tap resolved on pointerup)
    var localFog = (SOMNUS.somaticDrowning && typeof SOMNUS.somaticDrowning.sampleLocalFog === 'function')
      ? SOMNUS.somaticDrowning.sampleLocalFog(somX, somY)
      : (st.localFogAtPointer || 0);
    startedInThickFog = localFog > 0.34;
    pressMode = 'eyelid';
    st.activeGestureMode = pressMode;

    SOMNUS.pushRipple(somX, somY, somY >= 0.48 ? 0.38 : 0.62);
  }

  function handlePointerUp(ev) {
    if (isInsideGuideUI(ev) && !SOMNUS.state.pointer.leftDown && !SOMNUS.state.pointer.rightDown) {
      return;
    }
    var st = SOMNUS.state;
    var w = Math.max(1, global.innerWidth || 1);
    var h = Math.max(1, global.innerHeight || 1);
    var upX = typeof ev.clientX === 'number' ? MATH.clamp01(ev.clientX / w) : st.pointer.rawX;
    var upY = typeof ev.clientY === 'number' ? MATH.clamp01(ev.clientY / h) : st.pointer.rawY;

    if (activePointers[ev.pointerId]) {
      delete activePointers[ev.pointerId];
      var idx = pointerIds.indexOf(ev.pointerId);
      if (idx !== -1) {
        pointerIds.splice(idx, 1);
      }
    }
    if (pointerIds.length < 2) {
      prevPinchDist = 0;
      prevTwoFingerMidY = 0;
      twoFingerUpAccum = 0;
      if (touchBreathActive) {
        touchBreathActive = false;
        syncHoldingBreath(st);
      }
    }

    if (ev.button === 2) {
      st.pointer.rightDown = false;
      return;
    }

    var activeMode = pressMode;
    var pressDur = Math.max(0, st.time - pressStartTime);
    var isShortTap = pressDur < 0.22 && pressMaxMove < 0.028;

    // Priority 2 release: slip dragged memory relic gently back into black sea
    if (activeMode === 'twoFinger' || activeMode === 'twoFingerBreath') {
      // Two-finger pinch/breath release never triggers accidental knock or eyelid slam
    } else if (activeMode === 'relic') {
      if (SOMNUS.tactileAbyss && typeof SOMNUS.tactileAbyss.releaseRelic === 'function') {
        SOMNUS.tactileAbyss.releaseRelic();
      }
    } else if (isShortTap && activeMode !== 'reset' && activeMode !== 'archive' && activeMode !== 'audioWire' && !st.falseAwakening.active) {
      // Priority 6: Short tap (< 220ms) distinguishes Blind Moon Tear vs Lower Black Sea Abyssal Echo-Knock
      var somUpX = st.somaticCursor ? st.somaticCursor.x : upX;
      var somUpY = st.somaticCursor ? st.somaticCursor.y : upY;
      if (isInMoonRegion(somUpX, somUpY)) {
        if (typeof SOMNUS.triggerMoonTear === 'function') {
          SOMNUS.triggerMoonTear('click');
        }
      } else if (somUpY >= 0.48) {
        if (SOMNUS.tactileAbyss && typeof SOMNUS.tactileAbyss.triggerAbyssKnock === 'function') {
          SOMNUS.tactileAbyss.triggerAbyssKnock(somUpX, somUpY);
        }
      }
    } else {
      // Priority 4 release: incomplete eyelid pry -> heavy gravitational slam & retinal burn
      var wasPrying = activeMode === 'eyelid' && st.pointer.leftDown && !st.resetRing.holding && !slowCircleActive && !st.falseAwakening.active;
      if (wasPrying && pressDur >= 0.22 && st.eyelidTearTension > 0.22 && st.eyelidHoldFullSec < 2.0) {
        st.eyelidSlamBurn = MATH.clamp01(Math.max(st.eyelidSlamBurn, 0.55 + 0.45 * st.eyelidTearTension));
        st.eyelidBlinkDepth = Math.max(st.eyelidBlinkDepth, 0.52);
        if (SOMNUS.glyphSculptor && typeof SOMNUS.glyphSculptor.triggerWarning === 'function') {
          SOMNUS.glyphSculptor.triggerWarning(1.6);
        }
      }
    }

    st.pointer.leftDown = false;
    st.pointer.down = false;
    st.pointer.button = -1;
    st.resetRing.holding = false;
    if (st.archiveAperture) {
      st.archiveAperture.holding = false;
    }
    pressMode = 'none';
    st.activeGestureMode = 'none';
    startedInThickFog = false;
    resetCircleBuffer();
  }

  function handleWheel(ev) {
    if (isInsideGuideUI(ev)) {
      return;
    }
    if (ev && typeof ev.preventDefault === 'function') {
      ev.preventDefault();
    }
    wakeFromStillness('wheel');
    var st = SOMNUS.state;
    if (st.falseAwakening.active) {
      return;
    }
    var rawDelta = ev.deltaY || 0;
    if (rawDelta === 0) {
      return;
    }
    // Cross-device normalization: pixel (0), line (1 -> x32), page (2 -> x320)
    var mode = ev.deltaMode || 0;
    var rawPx = mode === 1 ? (rawDelta * 32.0) : (mode === 2 ? (rawDelta * 320.0) : rawDelta);
    var absPx = Math.abs(rawPx);
    var sign = rawPx >= 0 ? 1 : -1;

    // Distinguish precision trackpad micro-inertia (<36px) vs mechanical mouse ratchet detents (>=36px)
    var step;
    if (absPx < 36.0) {
      step = rawPx / 420.0;
    } else {
      step = sign * (0.082 + 0.135 * Math.tanh((absPx - 36.0) / 145.0));
    }
    step = MATH.clamp(step, -0.24, 0.24);

    // Hydraulic blend: 35% immediate tactile yield + 65% smoothly damped hydraulic follow-through
    st.dollyZoomTarget = MATH.clamp(st.dollyZoomTarget - step * 0.35, -1.05, 1.05);
    wheelImpulse = MATH.clamp(wheelImpulse - step * 0.65, -0.52, 0.52);
    dollyHoldCooldown = 0.24;
  }

  function handleTouchStartGuard(ev) {
    if (isInsideGuideUI(ev)) {
      return;
    }
    SOMNUS.emit(EVENTS.AUDIO_UNLOCK, { source: 'touchstart' });
    if (ev && ev.touches && ev.touches.length >= 2 && typeof ev.preventDefault === 'function') {
      ev.preventDefault();
    }
  }

  function handleTouchMoveGuard(ev) {
    if (isInsideGuideUI(ev)) {
      return;
    }
    if (ev && typeof ev.preventDefault === 'function') {
      ev.preventDefault();
    }
  }

  function handleContextMenu(ev) {
    if (ev && typeof ev.preventDefault === 'function') {
      ev.preventDefault();
    }
  }

  function handleKeyDown(ev) {
    // Allow browser devtools and reload shortcuts
    if (ev.key === 'F12' || ((ev.ctrlKey || ev.metaKey) && (ev.key === 'r' || ev.key === 'R' || ev.key === 'I' || ev.key === 'i' || ev.key === 'J' || ev.key === 'j'))) {
      return;
    }
    // Ignore bare modifier keys so Shift+S never triggers an aphasia choke
    if (ev.key === 'Shift' || ev.key === 'Control' || ev.key === 'Alt' || ev.key === 'Meta') {
      return;
    }
    // Stage 12: Silent Shift + S darkroom archival specimen capture shortcut
    if (ev.shiftKey && (ev.key === 'S' || ev.key === 's' || ev.code === 'KeyS')) {
      if (ev && typeof ev.preventDefault === 'function') {
        ev.preventDefault();
      }
      SOMNUS.emit(EVENTS.AUDIO_UNLOCK, { source: 'shift-s' });
      if (SOMNUS.dreamArchive && typeof SOMNUS.dreamArchive.triggerCapture === 'function') {
        SOMNUS.dreamArchive.triggerCapture('shortcut');
      }
      return;
    }
    // Toggle hideable curator guide drawer with H
    if (ev.key === 'h' || ev.key === 'H') {
      if (typeof global.__SOMNUS_TOGGLE_GUIDE__ === 'function') {
        if (ev && typeof ev.preventDefault === 'function') {
          ev.preventDefault();
        }
        global.__SOMNUS_TOGGLE_GUIDE__(undefined);
        return;
      }
    }
    // Stage 16: Escape key — close guide if open; yield to browser fullscreen exit; else philosophical "No Escape Sigh"
    if (ev.key === 'Escape') {
      if (global.__SOMNUS_GUIDE_OPEN__ && typeof global.__SOMNUS_TOGGLE_GUIDE__ === 'function') {
        if (ev && typeof ev.preventDefault === 'function') {
          ev.preventDefault();
        }
        global.__SOMNUS_TOGGLE_GUIDE__(false);
        return;
      }
      if (global.document && (global.document.fullscreenElement || global.document.webkitFullscreenElement)) {
        return;
      }
      if (ev && typeof ev.preventDefault === 'function') {
        ev.preventDefault();
      }
      if (!ev.repeat) {
        triggerEscapeSigh('escape');
      }
      return;
    }
    if (ev && typeof ev.preventDefault === 'function') {
      ev.preventDefault();
    }
    wakeFromStillness();

    var st = SOMNUS.state;
    if (ev.code === 'Space' || ev.key === ' ') {
      keyBreathHeld = true;
      syncHoldingBreath(st);
      SOMNUS.emit(EVENTS.AUDIO_UNLOCK, { source: 'spacebar' });
      return;
    }
    if (st.falseAwakening.active) {
      return;
    }

    var activePool = (st.schismIntensity || 0) > 0.35 ? APHASIA_SCHISM_POOL : APHASIA_POOL;
    var pick = Math.floor(Math.abs(Math.sin(st.time * 23.17 + st.frame * 1.13)) * activePool.length) % activePool.length;
    if (pick === lastAphasiaIdx) {
      pick = (pick + 1) % activePool.length;
    }
    lastAphasiaIdx = pick;
    var ch = activePool[pick];

    var px = MATH.clamp(st.pointer.x || 0.5, 0.14, 0.86);
    var py = MATH.clamp(st.pointer.y || 0.5, 0.14, 0.86);

    st.glyph.aphasiaEnergy = 1.0;
    st.glyph.typedBuffer = '';
    SOMNUS.pushRipple(px, py, 0.92);

    if (SOMNUS.overlayCanvas && typeof SOMNUS.overlayCanvas.burstAphasiaBubbles === 'function') {
      SOMNUS.overlayCanvas.burstAphasiaBubbles(px, py);
    }

    SOMNUS.emit(EVENTS.AUDIO_UNLOCK, { source: 'keydown' });
    SOMNUS.emit(EVENTS.APHASIA_KEY, {
      char: ch,
      x: px,
      y: py,
      chokeSignal: true,
      key: ev.key || ''
    });
  }

  function handleKeyUp(ev) {
    if (ev.code === 'Space' || ev.key === ' ') {
      keyBreathHeld = false;
      syncHoldingBreath(SOMNUS.state);
    }
  }

  function clearAllPointers() {
    var st = SOMNUS.state;
    if (SOMNUS.tactileAbyss && typeof SOMNUS.tactileAbyss.releaseRelic === 'function') {
      SOMNUS.tactileAbyss.releaseRelic();
    }
    for (var i = 0; i < pointerIds.length; i++) {
      delete activePointers[pointerIds[i]];
    }
    pointerIds.length = 0;
    prevPinchDist = 0;
    prevTwoFingerMidY = 0;
    twoFingerUpAccum = 0;
    touchBreathActive = false;
    keyBreathHeld = false;
    st.pointer.active = false;
    st.pointer.leftDown = false;
    st.pointer.rightDown = false;
    st.pointer.down = false;
    st.pointer.button = -1;
    st.resetRing.holding = false;
    if (st.archiveAperture) {
      st.archiveAperture.holding = false;
      st.archiveAperture.hover = false;
    }
    st.holdingBreath = false;
    pressMode = 'none';
    st.activeGestureMode = 'none';
    startedInThickFog = false;
    resetCircleBuffer();
  }

  function bindDOM() {
    if (listenersBound || typeof global.addEventListener !== 'function') {
      return;
    }
    listenersBound = true;

    global.addEventListener('pointermove', handlePointerMove, { passive: true });
    global.addEventListener('pointerdown', handlePointerDown, { passive: true });
    global.addEventListener('pointerup', handlePointerUp, { passive: true });
    global.addEventListener('pointercancel', handlePointerUp, { passive: true });
    global.addEventListener('touchstart', handleTouchStartGuard, { passive: false });
    global.addEventListener('touchmove', handleTouchMoveGuard, { passive: false });
    global.addEventListener('wheel', handleWheel, { passive: false });
    global.addEventListener('contextmenu', handleContextMenu, { passive: false });
    global.addEventListener('keydown', handleKeyDown, { passive: false });
    global.addEventListener('keyup', handleKeyUp, { passive: true });
    global.addEventListener('selectstart', handleContextMenu, { passive: false });
    global.addEventListener('dragstart', handleContextMenu, { passive: false });
    global.addEventListener('gesturestart', handleContextMenu, { passive: false });
    global.addEventListener('blur', clearAllPointers, { passive: true });
    global.addEventListener('pointerleave', clearAllPointers, { passive: true });
    SOMNUS.on(EVENTS.VISIBILITY, function (payload) {
      if (payload && payload.hidden) {
        clearAllPointers();
      }
    });
    if (EVENTS.MEMORY_RESET) {
      SOMNUS.on(EVENTS.MEMORY_RESET, function () {
        escapePressCount = 0;
        escapeCooldown = 0;
        escapeSpasmTimer = 0;
        wheelImpulse = 0;
        touchBreathActive = false;
        keyBreathHeld = false;
      });
    }
  }

  function updateFalseAwakening(st, dt) {
    var fa = st.falseAwakening;
    fa.elapsed += dt;
    fa.progress = MATH.clamp01(fa.elapsed / fa.duration);

    if (fa.elapsed < 0.9) {
      // 0.0s ~ 0.9s: Cruel morning light hope
      fa.phase = 1;
      var u1 = MATH.smootherstep(0.0, 0.9, fa.elapsed);
      st.eyelidOpen = MATH.damp(st.eyelidOpen, 1.0, 7.5, dt);
      fa.lightFlash = u1;
      fa.crackProgress = 0;
      fa.textBurn = 0;
      fa.audioCut = MATH.smootherstep(0.0, 0.45, fa.elapsed);
      st.eyelidTearTension = MATH.damp(st.eyelidTearTension, 0, 5.0, dt);
    } else if (fa.elapsed < 2.2) {
      // 0.9s ~ 2.2s: Oblique black-mercury fissure & '你 并 未 醒' retinal burn
      fa.phase = 2;
      var u2 = MATH.smootherstep(0.9, 2.2, fa.elapsed);
      fa.lightFlash = 1.0 - u2 * 0.85;
      fa.crackProgress = MATH.smootherstep(0.9, 1.78, fa.elapsed);
      fa.textBurn = MATH.smootherstep(1.08, 1.85, fa.elapsed);
      fa.audioCut = 1.0;
      st.eyelidOpen = 1.0;
    } else if (fa.elapsed < 4.5) {
      // 2.2s ~ 4.5s: Permanent layer escalation & heavy collapse into deeper nightmare
      fa.phase = 3;
      if (!fa.escalated) {
        fa.escalated = true;
        st.dreamLayer = Math.max(2, (st.dreamLayer || 1) + 1);
        st.dreamDepth = Math.max(0, st.dreamLayer - 1);
        fa.count = (fa.count || 0) + 1;
        st.madnessBase = MATH.clamp(st.madnessBase + 0.14, 0.24, 0.96);
        st.madness = MATH.clamp01(Math.max(st.madness + 0.16, st.madnessBase));
        if (st.dreamLayer >= 3) {
          st.horizonTilt = 3.8 * Math.PI / 180;
        }
        SOMNUS.storage.saveMemory();
        SOMNUS.emit(EVENTS.FALSE_AWAKENING, {
          phase: 3,
          dreamLayer: st.dreamLayer,
          falseAwakenings: fa.count
        });
      }
      var u3 = MATH.smootherstep(2.2, 4.5, fa.elapsed);
      fa.lightFlash = Math.max(0, 0.15 * (1.0 - u3 * 2.0));
      fa.crackProgress = 1.0 - u3;
      fa.textBurn = 1.0 - MATH.smootherstep(2.8, 4.3, fa.elapsed);
      fa.audioCut = 1.0 - u3;
      st.eyelidOpen = MATH.clamp(MATH.lerp(0.98, 0.36, MATH.gravityCollapse(u3, 2.35)), 0.12, 1.0);
    } else {
      fa.active = false;
      fa.phase = 0;
      fa.progress = 0;
      fa.lightFlash = 0;
      fa.crackProgress = 0;
      fa.textBurn = 0;
      fa.audioCut = 0;
      st.eyelidBlinkDepth = 0.45;
    }
  }

  function updateOpeningRitual(st, dt) {
    var op = st.opening;
    var isPrying = (st.pointer.leftDown && pressMode === 'eyelid' && !st.resetRing.holding && !slowCircleActive && pointerIds.length <= 1) || st.eyelidPryActive;
    op.elapsed += dt * (isPrying && op.elapsed > 2.5 ? 1.45 : 1.0);
    var t = op.elapsed;

    // 4-Beat Somatic Choreography over 15.0 seconds:
    //   Beat 1 (0.0s ~ 2.5s): Closed-eye dark bloodshot field, '溺 眠' slowly melting in GPU fluid, 52 BPM heartbeat only
    //   Beat 2 (2.5s ~ 6.5s): Heavy eyelids tremble open to half-open, revealing 3D temple & first cold breath fog wave
    //   Beat 3 (6.5s ~ 11.0s): Faint caustic cue '拭' appears in fog; wiping (or 8.8s fallback) releases 1st weeping lantern & string #1 shimmer
    //   Beat 4 (11.0s ~ 15.0s): Waterline begins slow rise, eyelid gravity normalizes -> handoff to free play
    if (t < 2.5) {
      op.phase = 1;
    } else if (t < 6.5) {
      op.phase = 2;
    } else if (t < 11.0) {
      op.phase = 3;
    } else {
      op.phase = 4;
    }

    // Retinal burn: stays strong during 0.0~2.5s closed phase, then melts organically into fluid
    if (t <= 1.25) {
      op.retinalBurn = 1.0;
    } else if (t < 4.4) {
      op.retinalBurn = 1.0 - MATH.viscousSettle((t - 1.25) / 3.15, 2.2);
    } else {
      op.retinalBurn = 0.0;
    }

    // First cold breath fog wave sweeping across glass during 2.5s ~ 6.5s
    if (t < 2.5) {
      op.fogWave = 0;
    } else if (t < 6.5) {
      op.fogWave = MATH.smootherstep(2.5, 4.4, t) * (1.0 - 0.15 * MATH.smootherstep(5.6, 6.5, t));
    } else {
      op.fogWave = MATH.expDecay(op.fogWave, 1.8, dt);
    }

    // Beat 3: '拭' caustic cue in fog (6.5s ~ 11.0s) until viewer wipes glass
    if (!op.hasWiped && ((st.wipeActivity || 0) > 0.14 || (st.discoveredInteractions && st.discoveredInteractions.wipeFog)) && t >= 4.0) {
      op.hasWiped = true;
    }
    if (t >= 6.5 && t < 11.0 && !op.hasWiped) {
      var cueRise = MATH.smootherstep(6.5, 7.6, t);
      var cueFall = 1.0 - MATH.smootherstep(10.0, 11.0, t);
      op.cueAlpha = MATH.clamp01(cueRise * cueFall);
    } else {
      op.cueAlpha = MATH.expDecay(op.cueAlpha, 6.5, dt);
    }

    // Release 1st weeping lantern & ignite string #1 shimmer on wipe (or graceful 8.8s director fallback)
    if (!op.lanternReleased && ((op.hasWiped && t >= 5.2) || t >= 8.8)) {
      op.lanternReleased = true;
      SOMNUS.emit(EVENTS.OPENING_BEAT, {
        beat: 'wipe-reveal',
        wiped: !!op.hasWiped,
        time: st.time
      });
    }
    var targetShimmer = op.lanternReleased
      ? (t < 13.5 ? 1.0 : 1.0 - MATH.smootherstep(13.5, 15.0, t))
      : 0.0;
    op.stringShimmer = MATH.damp(op.stringShimmer || 0, targetShimmer, 2.6, dt);

    // Beat 4: Gentle waterline rise unlock (11.0s ~ 15.0s)
    op.waterGain = t >= 11.0 ? MATH.smootherstep(11.0, 15.0, t) : 0.0;

    // Eyelid choreography across 0.0s ~ 15.0s
    var targetOpen = 0.0;
    var tremor = 0.0;
    var restAperture = st.eyelidRestAperture || 0.74;

    if (t < 2.5) {
      targetOpen = 0.0;
      tremor = 0.06 * st.heartbeatPulse + (t > 1.8 ? 0.14 * MATH.smootherstep(1.8, 2.5, t) : 0);
    } else if (t < 4.2) {
      var u1 = MATH.smootherstep(2.5, 4.2, t);
      targetOpen = 0.24 * u1;
      tremor = 0.76 * Math.abs(Math.sin(t * 29.0) * 0.60 + Math.sin(t * 49.0) * 0.40);
    } else if (t < 4.75) {
      var u2 = MATH.gravityCollapse((t - 4.2) / 0.55, 2.1);
      targetOpen = MATH.lerp(0.24, 0.13, u2);
      tremor = 0.50 * (1.0 - 0.35 * u2);
    } else if (t < 6.5) {
      var u3 = MATH.smootherstep(4.75, 6.5, t);
      targetOpen = MATH.lerp(0.13, 0.54, u3);
      tremor = 0.58 * Math.sin(u3 * Math.PI) * (0.55 + 0.45 * Math.abs(Math.sin(t * 39.0)));
    } else if (t < 11.0) {
      targetOpen = 0.54 + 0.04 * Math.sin((t - 6.5) * 0.9);
      tremor = 0.14 * (1.0 - MATH.smootherstep(6.5, 9.0, t));
    } else {
      var u4 = MATH.viscousSettle((t - 11.0) / 4.0, 2.4);
      targetOpen = MATH.lerp(0.56, restAperture, u4);
      tremor = 0.08 * (1.0 - u4);
    }

    if (isPrying && t > 2.5) {
      targetOpen = Math.max(targetOpen, 0.92);
      tremor = Math.max(tremor, 0.52);
      st.eyelidTearTension = MATH.damp(st.eyelidTearTension, 0.85, 3.0, dt);
    } else {
      st.eyelidTearTension = MATH.damp(st.eyelidTearTension, 0, 2.2, dt);
    }

    var prevOpen = st.eyelidOpen;
    var lidLambda = targetOpen < prevOpen ? 3.8 : (isPrying ? 4.2 : 4.2);
    var nextOpen = t < 2.5 && !isPrying
      ? 0.0
      : MATH.damp(prevOpen, targetOpen, lidLambda, dt);
    if (tremor > 0.08 && t >= 2.5) {
      nextOpen += tremor * 0.0040 * Math.sin(t * 47.0);
    }
    var opEscapeBlood = 0;
    if (escapeSpasmTimer > 0) {
      var opSpasmU = 1.0 - MATH.clamp01(escapeSpasmTimer / 0.62);
      var opSpasm = MATH.smoothstep(0.0, 0.12, opSpasmU) * Math.pow(1.0 - opSpasmU, 1.45);
      tremor = Math.max(tremor, opSpasm * 0.56);
      if (t >= 2.5) {
        nextOpen += opSpasm * (0.012 * Math.sin(t * 54.0) - 0.026);
      }
      opEscapeBlood = opSpasm * 0.16;
    }

    st.eyelidOpen = MATH.clamp01(nextOpen);
    st.eyelidTarget = MATH.clamp01(targetOpen);
    st.eyelidVelocity = dt > 0.0001 ? (st.eyelidOpen - prevOpen) / dt : 0;
    st.eyelidTremor = tremor;
    op.struggleTremor = tremor;
    st.eyelidBloodshot = MATH.clamp01(0.42 + 0.28 * tremor + 0.18 * st.heartbeatGlow + 0.16 * st.madness + opEscapeBlood);
    st.causticSharpness = MATH.damp(st.causticSharpness, isPrying ? 1.0 : 0.0, 2.5, dt);

    if (op.elapsed >= op.duration) {
      op.active = false;
      op.phase = 4;
      op.retinalBurn = 0;
      op.struggleTremor = 0;
      op.fogWave = 0;
      op.cueAlpha = 0;
      op.stringShimmer = 0;
      op.waterGain = 1.0;
      st.eyelidBlinkTimer = 6.5;
    }
  }

  function updateEyelidAndPry(st, dt) {
    if (st.opening && st.opening.active) {
      updateOpeningRitual(st, dt);
      return;
    }
    if (st.eyelidGravityPenaltyTimer > 0) {
      st.eyelidGravityPenaltyTimer = Math.max(0, st.eyelidGravityPenaltyTimer - dt);
    }
    st.eyelidSlamBurn = MATH.expDecay(st.eyelidSlamBurn, 1.35, dt);

    st.eyelidBlinkTimer -= dt;
    if (st.eyelidBlinkTimer <= 0) {
      st.eyelidBlinkTimer = 8.5 + (Math.sin(st.time * 1.37) * 0.5 + 0.5) * 5.0;
      st.eyelidBlinkDepth = 0.62;
    } else {
      st.eyelidBlinkDepth = MATH.expDecay(st.eyelidBlinkDepth, 0.85, dt);
    }
    st.blinkPulse = MATH.clamp01(st.eyelidBlinkDepth / 0.62);

    var holdPastTap = (st.time - pressStartTime) >= 0.16;
    var isPrying = (st.pointer.leftDown && pressMode === 'eyelid' && holdPastTap && !st.resetRing.holding && !slowCircleActive && pointerIds.length <= 1) || st.eyelidPryActive;
    var gravityMult = st.eyelidGravityPenaltyTimer > 0 ? 1.60 : 1.0;

    var targetOpen;
    var qfProg = MATH.clamp01(st.quietFloorProgress || 0);
    if (st.quietFloor && st.quietFloor.active) {
      // Peaceful resting half-droop during The Quiet Floor
      targetOpen = 0.52 + 0.02 * st.breathValue;
      st.eyelidHoldFullSec = 0;
      st.eyelidBlinkDepth = MATH.expDecay(st.eyelidBlinkDepth, 3.5, dt);
      st.eyelidBlinkTimer = 8.5;
      st.eyelidTearTension = MATH.damp(st.eyelidTearTension, 0, 2.5, dt);
      st.eyelidTremor = MATH.expDecay(st.eyelidTremor, 5.0, dt);
    } else if (st.inversion.active) {
      // Nearly closed dark crimson slit during 180-deg out-of-body phosphene trance
      targetOpen = 0.11 + 0.03 * st.breathValue;
      st.eyelidHoldFullSec = 0;
      st.eyelidTearTension = MATH.damp(st.eyelidTearTension, 0, 2.0, dt);
      st.eyelidTremor = MATH.expDecay(st.eyelidTremor, 4.0, dt);
    } else if (isPrying) {
      targetOpen = 1.03;
      st.eyelidTearTension = MATH.damp(st.eyelidTearTension, 1.0, 2.8, dt);
      var strain = MATH.smoothstep(0.62, 0.97, st.eyelidOpen);
      var tremorWave = (Math.sin(st.time * 43.0) * 0.55 + Math.sin(st.time * 67.3) * 0.45);
      st.eyelidTremor = strain * (0.35 + 0.65 * Math.abs(tremorWave));
      if (st.eyelidOpen >= 0.96) {
        st.eyelidHoldFullSec += dt;
        if (st.eyelidHoldFullSec >= 2.0) {
          triggerFalseAwakening();
          return;
        }
      } else {
        st.eyelidHoldFullSec = Math.max(0, st.eyelidHoldFullSec - dt * 0.35);
      }
    } else {
      st.eyelidHoldFullSec = 0;
      st.eyelidTremor = MATH.expDecay(st.eyelidTremor, 4.5, dt);
      var penaltyDrop = st.eyelidGravityPenaltyTimer > 0 ? 0.16 : 0;
      var restDrop = st.eyelidRestAperture - 0.08 * st.breathValue - 0.06 * st.madness - st.eyelidBlinkDepth - penaltyDrop;
      targetOpen = MATH.clamp(restDrop, 0.10, 0.92);
      st.eyelidTearTension = MATH.damp(st.eyelidTearTension, 0, 2.2, dt);
    }

    st.eyelidTarget = MATH.clamp01(targetOpen);
    var prevOpen = st.eyelidOpen;
    var visc = Math.max(1.0, st.viscosityMultiplier || 1.0);
    var lidLambda;
    if (targetOpen < st.eyelidOpen) {
      lidLambda = (2.6 + 1.8 * st.eyelidBlinkDepth) * gravityMult;
    } else {
      lidLambda = isPrying ? (2.55 / Math.sqrt(visc)) : 0.72;
    }

    var nextOpen = MATH.damp(st.eyelidOpen, targetOpen, lidLambda, dt);
    if (isPrying && st.eyelidTremor > 0.05) {
      nextOpen += st.eyelidTremor * 0.0032 * Math.sin(st.time * 51.0);
    }
    var escapeBloodBoost = 0;
    if (escapeSpasmTimer > 0) {
      var spasmU = 1.0 - MATH.clamp01(escapeSpasmTimer / 0.62);
      var spasmEnv = MATH.smoothstep(0.0, 0.12, spasmU) * Math.pow(1.0 - spasmU, 1.45);
      st.eyelidTremor = Math.max(st.eyelidTremor, spasmEnv * 0.58);
      nextOpen += spasmEnv * (0.012 * Math.sin(st.time * 54.0) - 0.028);
      escapeBloodBoost = spasmEnv * 0.16;
    }
    st.eyelidOpen = MATH.clamp01(nextOpen);
    st.eyelidVelocity = dt > 0.0001 ? (st.eyelidOpen - prevOpen) / dt : 0;
    st.causticSharpness = MATH.damp(st.causticSharpness, isPrying ? 1.0 : 0.0, isPrying ? 3.5 : 1.6, dt);
    var rawBloodshot = 0.32 + 0.35 * st.madness + 0.32 * st.eyelidTearTension + 0.16 * st.heartbeatGlow + escapeBloodBoost;
    st.eyelidBloodshot = MATH.clamp01(MATH.lerp(rawBloodshot, 0.12, qfProg));

    if (isPrying && st.eyelidOpen > 0.72 && Math.floor((st.time - dt) * 4) !== Math.floor(st.time * 4)) {
      SOMNUS.emit(EVENTS.EYELID_TEAR, {
        eyelidOpen: st.eyelidOpen,
        holdSec: st.eyelidHoldFullSec
      });
    }
  }

  function updateFlashback(st, dt) {
    var fb = st.flashback;
    if (thrashCooldown > 0) {
      thrashCooldown = Math.max(0, thrashCooldown - dt);
    }
    fb.shakeEnergy = MATH.expDecay(fb.shakeEnergy, 2.2, dt);

    if (fb.active) {
      fb.elapsed += dt;
      if (fb.elapsed >= fb.duration) {
        fb.active = false;
        fb.intensity = 0;
        fb.pupilFlash = 0;
        fb.filmBurn = 0;
        fb.frameSlip = 0;
      } else {
        var u = fb.elapsed / fb.duration;
        fb.intensity = 1.0 - MATH.smootherstep(0.55, 1.0, u);
        fb.filmBurn = fb.intensity;
        fb.frameSlip = fb.intensity;
        // Exact 65ms (0.055s .. 0.120s) giant pale unfocused pupil flash
        if (fb.elapsed >= 0.055 && fb.elapsed <= 0.120) {
          var pU = (fb.elapsed - 0.055) / 0.065;
          fb.pupilFlash = Math.sin(pU * Math.PI);
        } else {
          fb.pupilFlash = 0;
        }
      }
    } else {
      fb.intensity = MATH.expDecay(fb.intensity, 8.0, dt);
      fb.pupilFlash = 0;
      fb.filmBurn = MATH.expDecay(fb.filmBurn, 8.0, dt);
      fb.frameSlip = MATH.expDecay(fb.frameSlip, 8.0, dt);
    }
  }

  function updateQuietFloor(st, dt) {
    var qf = st.quietFloor;
    if (!qf) {
      return;
    }
    if (qf.graceTimer > 0) {
      qf.graceTimer = Math.max(0, qf.graceTimer - dt);
    }

    var openingActive = !!(st.opening && st.opening.active);
    var faActive = !!(st.falseAwakening && st.falseAwakening.active);
    var relicActive = !!(st.tactile && st.tactile.relicDragActive);
    var deeplySubmerged = (st.submersionLevel || 0) >= 0.78;
    var struggling = !!(
      st.holdingBreath ||
      st.pointer.leftDown ||
      st.pointer.rightDown ||
      st.resetRing.holding ||
      relicActive ||
      st.eyelidPryActive ||
      (st.pointer && st.pointer.speed > 0.055)
    );

    if (openingActive || faActive) {
      qf.surrenderSeconds = 0;
      if (qf.active) {
        qf.active = false;
      }
    } else if (qf.active) {
      qf.elapsed += dt;
      if (struggling && qf.graceTimer <= 0) {
        shatterQuietFloor('struggle');
      }
    } else if (deeplySubmerged && !struggling) {
      qf.surrenderSeconds += dt;
      if (qf.surrenderSeconds >= 11.0) {
        qf.active = true;
        qf.elapsed = 0;
        qf.shatterTimer = 0;
        qf.shatterFlash = 0;
        qf.count = (qf.count || 0) + 1;
        // Gently dissolve any residual 180-deg inversion so polar ice sea is clear & upright
        if (st.inversion && st.inversion.active) {
          st.inversion.active = false;
        }
        SOMNUS.emit(EVENTS.QUIET_FLOOR, {
          phase: 'enter',
          instant: false,
          count: qf.count,
          time: st.time
        });
      }
    } else {
      qf.surrenderSeconds = Math.max(0, qf.surrenderSeconds - dt * 1.8);
    }

    if (qf.shatterTimer > 0) {
      qf.shatterTimer = Math.max(0, qf.shatterTimer - dt);
      var shU = 1.0 - qf.shatterTimer / 1.2;
      qf.shatterFlash = Math.pow(1.0 - shU, 1.5);
    } else {
      qf.shatterFlash = MATH.expDecay(qf.shatterFlash, 4.5, dt);
    }

    if (qf.active) {
      qf.progress = MATH.clamp01(MATH.damp(qf.progress, 1.0, 0.75, dt));
    } else {
      // Fragile 1.2s glass shatter collapse
      qf.progress = MATH.clamp01(MATH.damp(qf.progress, 0.0, 3.6, dt));
      if (qf.progress < 0.002) {
        qf.progress = 0;
      }
    }
    st.quietFloorProgress = qf.progress;
  }

  function updateStillnessAndInversion(st, dt) {
    var inv = st.inversion;
    var relicActive = !!(st.tactile && st.tactile.relicDragActive);
    var activeInput = st.pointer.leftDown || st.pointer.rightDown || st.resetRing.holding || relicActive ||
      st.falseAwakening.active || st.flashback.active || st.pointer.speed > 0.08;
    var deepQuietGate = (st.submersionLevel || 0) >= 0.78 || !!(st.quietFloor && st.quietFloor.active);

    if (activeInput) {
      st.stillnessSeconds = 0;
      if (inv.active) {
        wakeFromStillness('input');
      }
    } else if (deepQuietGate) {
      // Above 0.78 submersion, stillness leads to The Quiet Floor rather than 180-deg inversion
      st.stillnessSeconds = Math.max(0, st.stillnessSeconds - dt * 1.5);
      if (inv.active) {
        inv.active = false;
      }
    } else {
      st.stillnessSeconds += dt;
      if (st.stillnessSeconds > 8.0 && !inv.active) {
        inv.active = true;
        SOMNUS.emit(EVENTS.INVERSION, { active: true });
      }
    }

    var baseTilt = st.dreamLayer >= 3 ? (3.8 * Math.PI / 180) : 0;
    st.horizonTilt = MATH.damp(st.horizonTilt, baseTilt, 1.2, dt);

    if (inv.active) {
      inv.holdTime += dt;
      inv.progress = MATH.clamp01(inv.holdTime / 6.5);
      inv.targetRoll = Math.PI + st.horizonTilt;
      inv.rollAngle = MATH.damp(inv.rollAngle, inv.targetRoll, 0.42, dt);
      inv.phosphene = MATH.damp(inv.phosphene, 1.0, 0.75, dt);
      inv.veilAlpha = MATH.damp(inv.veilAlpha, 1.0, 0.62, dt);
    } else {
      inv.holdTime = 0;
      inv.progress = MATH.expDecay(inv.progress, 1.2, dt);
      inv.targetRoll = st.horizonTilt;
      inv.rollAngle = MATH.damp(inv.rollAngle, st.horizonTilt, 1.05, dt);
      inv.phosphene = MATH.expDecay(inv.phosphene, 2.4, dt);
      inv.veilAlpha = MATH.expDecay(inv.veilAlpha, 2.2, dt);
    }
    inv.dissolvePulse = MATH.expDecay(inv.dissolvePulse, 2.5, dt);

    // Combine inversion roll + subtle dolly-zoom vertigo roll
    st.cameraRoll = inv.rollAngle + st.dollyZoom * 0.032;
  }

  function updateArchiveAperture(st, dt) {
    var ap = st.archiveAperture;
    if (!ap) {
      return;
    }
    if (!st.archiveUnlocked) {
      ap.holding = false;
      ap.holdSec = 0;
      ap.progress = 0;
      return;
    }
    if (ap.holding && !st.falseAwakening.active) {
      ap.holdSec += dt;
      ap.progress = MATH.clamp01(ap.holdSec / 2.2);
      if (ap.holdSec >= 2.2) {
        ap.holding = false;
        ap.holdSec = 0;
        ap.progress = 0;
        if (SOMNUS.dreamArchive && typeof SOMNUS.dreamArchive.triggerCapture === 'function') {
          SOMNUS.dreamArchive.triggerCapture('aperture');
        }
      }
    } else {
      ap.holdSec = MATH.expDecay(ap.holdSec, 3.4, dt);
      ap.progress = MATH.expDecay(ap.progress, 3.8, dt);
    }
  }

  function updateResetRing(st, dt) {
    var ring = st.resetRing;
    if (resetSwallowTimer > 0) {
      resetSwallowTimer = Math.max(0, resetSwallowTimer - dt);
      var swallowU = 1.0 - resetSwallowTimer / 1.25;
      ring.swallowFlash = Math.pow(Math.sin(swallowU * Math.PI), 0.78) * (1.0 - swallowU * 0.22);
      if (resetSwallowTimer <= 0.62 && !resetPerformed) {
        resetPerformed = true;
        SOMNUS.storage.resetMemory();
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
        st.eyelidOpen = 0.0;
        st.dollyZoomTarget = 0;
        st.dollyZoom = 0;
      }
      if (resetSwallowTimer <= 0) {
        ring.swallowFlash = 0;
        ring.progress = 0;
      }
      return;
    }

    if (ring.holding) {
      ring.holdSec += dt;
      ring.progress = MATH.clamp01(ring.holdSec / 4.5);
      st.vortex.centerX = ring.x;
      st.vortex.centerY = ring.y;
      st.vortex.strength = Math.max(st.vortex.strength, ring.progress * 0.92);
      st.vortex.direction = 1;
      if (ring.holdSec >= 4.5) {
        triggerReset();
      }
    } else {
      ring.holdSec = MATH.expDecay(ring.holdSec, 2.6, dt);
      ring.progress = MATH.expDecay(ring.progress, 3.2, dt);
      ring.swallowFlash = MATH.expDecay(ring.swallowFlash, 3.0, dt);
    }
  }

  function init() {
    if (initialized) {
      return;
    }
    initialized = true;
    bindDOM();
  }

  function update(dt) {
    var safeDt = MATH.clamp(dt, 0, 0.05);
    if (safeDt <= 0) {
      return;
    }
    var st = SOMNUS.state;

    // 0. Stage 16 Escape-key spasm & cooldown decay
    if (escapeCooldown > 0) {
      escapeCooldown = Math.max(0, escapeCooldown - safeDt);
    }
    if (escapeSpasmTimer > 0) {
      escapeSpasmTimer = Math.max(0, escapeSpasmTimer - safeDt);
    }

    // 1. False Awakening 4.5s lock or normal eyelid & pry physics
    if (st.falseAwakening.active) {
      updateFalseAwakening(st, safeDt);
    } else {
      updateEyelidAndPry(st, safeDt);
    }

    // 2. Vertigo Dolly-Zoom hydraulic wheel integration + top-heavy slow return
    var visc = Math.max(1.0, st.viscosityMultiplier || 1.0);
    if (Math.abs(wheelImpulse) > 0.0004) {
      var stepApply = wheelImpulse * Math.min(1.0, safeDt * 7.8);
      st.dollyZoomTarget = MATH.clamp(st.dollyZoomTarget + stepApply, -1.05, 1.05);
      wheelImpulse = MATH.expDecay(wheelImpulse, 7.8, safeDt);
    } else {
      wheelImpulse = 0;
    }
    if (dollyHoldCooldown > 0) {
      dollyHoldCooldown = Math.max(0, dollyHoldCooldown - safeDt);
    } else {
      st.dollyZoomTarget = MATH.damp(st.dollyZoomTarget, 0, 0.30 / visc, safeDt);
    }
    st.dollyZoom = MATH.damp(st.dollyZoom, st.dollyZoomTarget, 2.2 / Math.sqrt(visc), safeDt);
    st.fovShift = st.dollyZoom;

    // 3. Thrashing film-tear flashback
    updateFlashback(st, safeDt);

    // 4. Vortex decay
    if (!st.pointer.rightDown && !slowCircleActive && !st.resetRing.holding && resetSwallowTimer <= 0) {
      st.vortex.strength = MATH.expDecay(st.vortex.strength, 0.85, safeDt);
      st.vortex.angularVel = MATH.expDecay(st.vortex.angularVel, 0.95, safeDt);
    }

    // 5. Aphasia energy decay
    st.glyph.aphasiaEnergy = MATH.expDecay(st.glyph.aphasiaEnergy, 1.35, safeDt);

    // 6. The Quiet Floor (11s surrender climax) & Stillness > 8s 180-deg soul inversion
    updateQuietFloor(st, safeDt);
    updateStillnessAndInversion(st, safeDt);

    // 7. 12px hidden reset ring & 10px silent darkroom aperture mark
    updateResetRing(st, safeDt);
    updateArchiveAperture(st, safeDt);
  }

  SOMNUS.interactions = {
    isStub: false,
    stage: 16,
    init: init,
    update: update,
    render: function () {},
    triggerFalseAwakening: triggerFalseAwakening,
    triggerFlashback: triggerFlashback,
    triggerReset: triggerReset,
    triggerEscapeSigh: triggerEscapeSigh,
    getStatus: function () {
      var st = SOMNUS.state;
      return {
        dreamLayer: st.dreamLayer,
        falseAwakenings: st.falseAwakening.count,
        falseAwakeningActive: st.falseAwakening.active,
        eyelidOpen: st.eyelidOpen,
        eyelidHoldFullSec: st.eyelidHoldFullSec,
        dollyZoom: st.dollyZoom,
        flashbackActive: st.flashback.active,
        vortexStrength: st.vortex.strength,
        stillnessSeconds: st.stillnessSeconds,
        inversionActive: st.inversion.active,
        viscosityMultiplier: st.viscosityMultiplier,
        heartbeatBpm: st.heartbeatBpm,
        resetProgress: st.resetRing.progress
      };
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);

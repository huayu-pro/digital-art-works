(function (global) {
  'use strict';

  var SOMNUS = global.SOMNUS;
  if (!SOMNUS) {
    return;
  }

  var MATH = SOMNUS.MATH;
  var EVENTS = SOMNUS.EVENTS;

  var DIMENSIONS = [
    'wipeFog',
    'pryEyelid',
    'holdBreath',
    'pullRelic',
    'pluckString',
    'echoKnock',
    'deepDream'
  ];

  var CUE_DEFS = [
    { key: 'wipeFog', char: '拭' },
    { key: 'pryEyelid', char: '撑' },
    { key: 'holdBreath', char: '浮' },
    { key: 'pullRelic', char: '挽' },
    { key: 'pluckString', char: '拨' },
    { key: 'echoKnock', char: '叩' }
  ];

  var SUSTAIN_SEC = 4.5;
  var CUE_MAX_SEC = 5.0;
  var CUE_COOLDOWN_SEC = 10.0;

  var initialized = false;
  var eventsBound = false;

  // Sustained interaction timers for discovery
  var wipeSustain = 0;
  var prySustain = 0;
  var holdSustain = 0;

  // Per-cue readiness timers (4.5s sustained condition required)
  var readiness = {
    wipeFog: 0,
    pryEyelid: 0,
    holdBreath: 0,
    pullRelic: 0,
    pluckString: 0,
    echoKnock: 0
  };

  var cueCursorIdx = 0;
  var activeCueKey = '';
  var activeCueChar = '';
  var cueElapsed = 0;
  var cueX = 0.5;
  var cueY = 0.5;
  var cueAlpha = 0;
  var cueCooldown = 3.5;

  var wasPryingFilaments = false;
  var relicHitScratch = { relic: null, dist: 1.0 };
  var strEpScratch = { ax: 0, ay: 0, bx: 0, by: 0 };
  var strHitScratch = { string: null, index: -1, dist: 1.0, x: 0.5, y: 0.5 };
  var anchorScratch = { x: 0.5, y: 0.5 };
  var fogPtScratch = { x: 0.5, y: 0.36, value: 0 };

  function syncConstellationFromState() {
    var st = SOMNUS.state;
    var disc = st.discoveredInteractions;
    var guid = st.guidance;
    if (!disc || !guid || !guid.constellation) {
      return;
    }
    var count = 0;
    for (var i = 0; i < guid.constellation.length; i++) {
      var slot = guid.constellation[i];
      var unlocked = !!disc[slot.key];
      slot.unlocked = unlocked;
      if (unlocked) {
        count += 1;
        slot.glow = Math.max(slot.glow, 1.0);
      } else {
        slot.glow = 0;
        slot.ripple = 0;
      }
    }
    guid.discoveredCount = count;
  }

  function unlockDimension(key, source) {
    var st = SOMNUS.state;
    var disc = st.discoveredInteractions;
    if (!disc || disc[key]) {
      return false;
    }
    disc[key] = true;

    var guid = st.guidance;
    var slotIndex = -1;
    if (guid && guid.constellation) {
      var count = 0;
      for (var i = 0; i < guid.constellation.length; i++) {
        var slot = guid.constellation[i];
        if (slot.key === key) {
          slot.unlocked = true;
          slot.ripple = 1.0;
          slot.glow = 1.0;
          slotIndex = i;
        }
        if (disc[slot.key]) {
          count += 1;
        }
      }
      guid.discoveredCount = count;
    }

    // Permanently extinguish matching subliminal cue if currently displayed
    if (activeCueKey === key) {
      activeCueKey = '';
      activeCueChar = '';
      cueElapsed = 0;
      cueAlpha = 0;
      cueCooldown = CUE_COOLDOWN_SEC;
      if (SOMNUS.glyphSculptor && typeof SOMNUS.glyphSculptor.clearLocalizedCue === 'function') {
        SOMNUS.glyphSculptor.clearLocalizedCue();
      }
    }
    if (Object.prototype.hasOwnProperty.call(readiness, key)) {
      readiness[key] = 0;
    }

    if (SOMNUS.storage && typeof SOMNUS.storage.saveMemory === 'function') {
      SOMNUS.storage.saveMemory();
    }

    SOMNUS.emit(EVENTS.DISCOVERY_UNLOCK, {
      key: key,
      index: slotIndex,
      discoveredCount: guid ? guid.discoveredCount : 1,
      source: source || 'interaction',
      time: st.time
    });
    return true;
  }

  function resetAll() {
    wipeSustain = 0;
    prySustain = 0;
    holdSustain = 0;
    wasPryingFilaments = false;
    activeCueKey = '';
    activeCueChar = '';
    cueElapsed = 0;
    cueAlpha = 0;
    cueCooldown = 4.0;
    cueCursorIdx = 0;

    for (var i = 0; i < CUE_DEFS.length; i++) {
      readiness[CUE_DEFS[i].key] = 0;
    }

    if (SOMNUS.glyphSculptor && typeof SOMNUS.glyphSculptor.clearLocalizedCue === 'function') {
      SOMNUS.glyphSculptor.clearLocalizedCue();
    }
    syncConstellationFromState();
  }

  function bindEvents() {
    if (eventsBound) {
      return;
    }
    eventsBound = true;

    SOMNUS.on(EVENTS.RELIC_GRAB, function () {
      unlockDimension('pullRelic', 'relic-grab');
    });
    SOMNUS.on(EVENTS.STRING_PLUCK, function () {
      unlockDimension('pluckString', 'string-pluck');
    });
    SOMNUS.on(EVENTS.ABYSS_KNOCK, function () {
      unlockDimension('echoKnock', 'abyss-knock');
    });
    SOMNUS.on(EVENTS.EYELID_TEAR, function () {
      unlockDimension('pryEyelid', 'eyelid-tear');
    });
    SOMNUS.on(EVENTS.FALSE_AWAKENING, function (payload) {
      if (payload && payload.phase >= 3) {
        unlockDimension('deepDream', 'false-awakening');
      }
    });
    SOMNUS.on(EVENTS.INVERSION, function (payload) {
      if (payload && payload.active) {
        unlockDimension('deepDream', 'stillness-inversion');
      }
    });
    SOMNUS.on(EVENTS.SEAM_TOUCH, function (payload) {
      if (payload && payload.phase === 'burst') {
        unlockDimension('deepDream', 'seam-touch');
      }
    });
    SOMNUS.on(EVENTS.SURFACE_BREACH, function () {
      unlockDimension('holdBreath', 'surface-breach');
    });
    SOMNUS.on(EVENTS.MEMORY_RESET, function () {
      resetAll();
    });
  }

  function findClosestCatchableRelic(nx, ny, maxRadius) {
    var abyss = SOMNUS.tactileAbyss;
    if (!abyss || typeof abyss.getRelics !== 'function') {
      return null;
    }
    var list = abyss.getRelics();
    var best = null;
    var bestDist = maxRadius;
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (!r || !r.active || r.alpha < 0.18 || r.uncatchable || r.slipCooldown > 0) {
        continue;
      }
      var dx = r.x - nx;
      var dy = r.y - ny;
      var d = Math.sqrt(dx * dx + dy * dy);
      if (d < bestDist) {
        bestDist = d;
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

  function findAnyVisibleRelic() {
    var abyss = SOMNUS.tactileAbyss;
    if (!abyss || typeof abyss.getRelics !== 'function') {
      return null;
    }
    var list = abyss.getRelics();
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (r && r.active && r.alpha > 0.28 && !r.uncatchable && r.y < 0.85) {
        return r;
      }
    }
    return null;
  }

  function findClosestStringPoint(nx, ny, maxDist) {
    var abyss = SOMNUS.tactileAbyss;
    if (!abyss || typeof abyss.getStrings !== 'function' || typeof abyss.getStringEndpoints !== 'function') {
      return null;
    }
    var list = abyss.getStrings();
    var yaw = SOMNUS.state.cameraYaw || 0;
    var best = null;
    var bestDist = maxDist;
    var bestX = nx;
    var bestY = ny;
    var bestIdx = -1;

    for (var i = 0; i < list.length; i++) {
      var s = list[i];
      var ep = abyss.getStringEndpoints(s, yaw, strEpScratch);
      var sx = ep.bx - ep.ax;
      var sy = ep.by - ep.ay;
      var len2 = sx * sx + sy * sy;
      if (len2 <= 0.00001) {
        continue;
      }
      var t = MATH.clamp(((nx - ep.ax) * sx + (ny - ep.ay) * sy) / len2, 0.04, 0.96);
      var px = ep.ax + sx * t;
      var py = ep.ay + sy * t;
      var dx = nx - px;
      var dy = ny - py;
      var d = Math.sqrt(dx * dx + dy * dy);
      if (d < bestDist) {
        bestDist = d;
        best = s;
        bestX = px;
        bestY = py;
        bestIdx = i;
      }
    }

    if (!best) {
      return null;
    }
    strHitScratch.string = best;
    strHitScratch.index = bestIdx;
    strHitScratch.dist = bestDist;
    strHitScratch.x = bestX;
    strHitScratch.y = bestY;
    return strHitScratch;
  }

  function updateCursorMorphTelemetry(st, dt) {
    var cur = st.guidance.cursor;
    var ptr = st.pointer;
    var ptrActive = !!(ptr && ptr.active);
    var ptrX = ptr ? ptr.x : 0.5;
    var ptrY = ptr ? ptr.y : 0.5;
    var openingActive = !!(st.opening && st.opening.active);
    var faActive = !!(st.falseAwakening && st.falseAwakening.active);
    var qfSuppress = (st.quietFloorProgress || 0) > 0.08 || (st.pacing && st.pacing.cueWeight < 0.35);
    var tac = st.tactile || {};
    var relicGrabbed = !!tac.relicDragActive;

    // 1. Eyelid pull filaments & tension hints
    var mode = st.activeGestureMode || 'none';
    var isPrying = !!(
      ptrActive &&
      ptr.leftDown &&
      mode === 'eyelid' &&
      !(st.resetRing && st.resetRing.holding) &&
      !openingActive &&
      !faActive &&
      !relicGrabbed
    );
    var wantHint = ptrActive && !isPrying && !relicGrabbed && st.eyelidOpen < 0.35 && !st.hoverTarget && !faActive && !qfSuppress;

    cur.eyelidHint = MATH.damp(cur.eyelidHint, wantHint ? 1.0 : 0.0, wantHint ? 4.2 : 6.0, dt);
    cur.eyelidPull = MATH.damp(cur.eyelidPull, isPrying ? 1.0 : 0.0, isPrying ? 9.5 : 8.5, dt);

    if (wasPryingFilaments && !isPrying) {
      cur.eyelidSnapFlash = 1.0;
      if (SOMNUS.overlayCanvas && typeof SOMNUS.overlayCanvas.burstEyelidFilamentDust === 'function') {
        SOMNUS.overlayCanvas.burstEyelidFilamentDust(ptrX, ptrY, st.eyelidOpen);
      }
    } else {
      cur.eyelidSnapFlash = MATH.expDecay(cur.eyelidSnapFlash, 4.5, dt);
    }
    wasPryingFilaments = isPrying;

    // 2. Fog-wipe palm halo
    var localFog = st.localFogAtPointer || 0;
    var wantFogHalo = ptrActive && !relicGrabbed && localFog > 0.32 && !faActive;
    var fogTarget = wantFogHalo ? MATH.smoothstep(0.32, 0.72, localFog) : 0.0;
    cur.fogHalo = MATH.damp(cur.fogHalo, fogTarget, wantFogHalo ? 5.5 : 4.0, dt);
    var trailTarget = wantFogHalo ? MATH.clamp01((st.wipeActivity || 0) * 1.35) : 0.0;
    cur.fogTrailGlow = MATH.damp(cur.fogTrailGlow, trailTarget, 7.0, dt);

    // 3. Relic magnetic silver tether (< 0.14 before click)
    var relicHit = (ptrActive && !relicGrabbed && !openingActive && !faActive && !qfSuppress)
      ? findClosestCatchableRelic(ptrX, ptrY, 0.14)
      : null;
    if (relicHit) {
      var prox = 1.0 - MATH.smoothstep(0.03, 0.14, relicHit.dist);
      cur.relicTether = MATH.damp(cur.relicTether, prox, 7.0, dt);
      cur.relicTargetX = MATH.damp(cur.relicTargetX, relicHit.relic.x, 12.0, dt);
      cur.relicTargetY = MATH.damp(cur.relicTargetY, relicHit.relic.y, 12.0, dt);
      cur.relicDist = relicHit.dist;
    } else {
      cur.relicTether = MATH.expDecay(cur.relicTether, 6.5, dt);
      cur.relicDist = 1.0;
    }

    // 4. Underwater string resonance (< 0.05)
    var strHit = (ptrActive && !relicGrabbed && !openingActive && !faActive && !qfSuppress)
      ? findClosestStringPoint(ptrX, ptrY, 0.05)
      : null;
    if (strHit) {
      var sProx = 1.0 - MATH.smoothstep(0.008, 0.05, strHit.dist);
      cur.stringNear = MATH.damp(cur.stringNear, sProx, 7.5, dt);
      cur.stringPointX = MATH.damp(cur.stringPointX, strHit.x, 14.0, dt);
      cur.stringPointY = MATH.damp(cur.stringPointY, strHit.y, 14.0, dt);
      cur.stringIndex = strHit.index;
    } else {
      cur.stringNear = MATH.expDecay(cur.stringNear, 5.5, dt);
      cur.stringIndex = -1;
    }

    // 5. Deep-sea knock dwell concentric micro-dot (dwell >= 1.2s over lower water)
    var wantKnockDwell = ptrActive &&
      !ptr.down &&
      !relicHit &&
      !strHit &&
      !st.hoverTarget &&
      ptrY >= 0.48 &&
      (ptr.dwellTime || 0) >= 1.2 &&
      !openingActive &&
      !faActive &&
      !qfSuppress;
    cur.knockDwell = MATH.damp(cur.knockDwell, wantKnockDwell ? 1.0 : 0.0, wantKnockDwell ? 3.2 : 6.0, dt);

    // 6. Layer 4 temporal seam mercury surface-tension bridge
    var dop = st.doppelganger;
    var schism = st.schismIntensity || 0;
    var seamX = st.seamX || 0.5;
    var distSeam = Math.abs(ptrX - seamX);
    var wantSeamPull = ptrActive && schism > 0.35 && dop && dop.active && distSeam < 0.14 && !faActive;
    if (wantSeamPull) {
      var seamStrength = (1.0 - MATH.smoothstep(0.02, 0.14, distSeam)) * MATH.smoothstep(0.35, 0.75, schism);
      cur.seamPull = MATH.damp(cur.seamPull, seamStrength, 5.2, dt);
      cur.seamAngle = Math.atan2(dop.y - ptrY, dop.x - ptrX);
    } else {
      cur.seamPull = MATH.expDecay(cur.seamPull, 5.0, dt);
    }
  }

  function updateDiscoveryPolling(st, dt) {
    var disc = st.discoveredInteractions;
    if (!disc) {
      return;
    }

    // 1. wipeFog: active wiping over fog
    if (!disc.wipeFog) {
      if ((st.wipeActivity || 0) > 0.24 && (st.localFogAtPointer || 0) > 0.18) {
        wipeSustain += dt;
        if (wipeSustain >= 0.28) {
          unlockDimension('wipeFog', 'fog-wipe');
        }
      } else {
        wipeSustain = Math.max(0, wipeSustain - dt * 0.6);
      }
    }

    // 2. pryEyelid: sustained eyelid prying tension
    if (!disc.pryEyelid) {
      if ((st.eyelidTearTension || 0) > 0.45 && st.pointer && st.pointer.leftDown) {
        prySustain += dt;
        if (prySustain >= 0.45) {
          unlockDimension('pryEyelid', 'eyelid-pry');
        }
      } else {
        prySustain = Math.max(0, prySustain - dt * 0.5);
      }
    }

    // 3. holdBreath: holding Spacebar
    if (!disc.holdBreath) {
      if (st.holdingBreath) {
        holdSustain += dt;
        if (holdSustain >= 0.35) {
          unlockDimension('holdBreath', 'spacebar');
        }
      } else {
        holdSustain = Math.max(0, holdSustain - dt * 0.5);
      }
    }

    // 4. deepDream: entering Layer 2+ or stillness inversion
    if (!disc.deepDream) {
      if ((st.dreamLayer || 1) >= 2 || (st.inversion && st.inversion.active)) {
        unlockDimension('deepDream', 'deep-layer');
      }
    }

    // Decay constellation unlock ripples smoothly
    var constel = st.guidance.constellation;
    if (constel) {
      for (var i = 0; i < constel.length; i++) {
        if (constel[i].ripple > 0) {
          constel[i].ripple = Math.max(0, constel[i].ripple - dt * 0.72);
        }
      }
    }
  }

  function evaluateCueConditionAndAnchor(key, st) {
    var ptrX = st.pointer ? st.pointer.x : 0.5;
    var ptrY = st.pointer ? st.pointer.y : 0.5;

    if (key === 'wipeFog') {
      if ((st.condensationAvg || 0) < 0.24) {
        return null;
      }
      var fogPt;
      if (SOMNUS.somaticDrowning && typeof SOMNUS.somaticDrowning.getThickestFogPoint === 'function') {
        fogPt = SOMNUS.somaticDrowning.getThickestFogPoint(fogPtScratch);
      } else {
        fogPtScratch.x = 0.5;
        fogPtScratch.y = 0.36;
        fogPtScratch.value = st.condensationAvg || 0;
        fogPt = fogPtScratch;
      }
      if (fogPt.value < 0.24) {
        return null;
      }
      anchorScratch.x = fogPt.x;
      anchorScratch.y = fogPt.y;
      return anchorScratch;
    }

    if (key === 'pryEyelid') {
      if (st.eyelidOpen > 0.42) {
        return null;
      }
      anchorScratch.x = 0.50;
      anchorScratch.y = 0.50;
      return anchorScratch;
    }

    if (key === 'holdBreath') {
      if ((st.submersionLevel || 0) < 0.48) {
        return null;
      }
      var waterTopY = MATH.clamp(1.0 - (st.submersionLevel || 0.5), 0.20, 0.78);
      anchorScratch.x = 0.50 + Math.sin(st.time * 0.4) * 0.08;
      anchorScratch.y = MATH.clamp(waterTopY + 0.04, 0.24, 0.78);
      return anchorScratch;
    }

    if (key === 'pullRelic') {
      var rel = findAnyVisibleRelic();
      if (!rel) {
        return null;
      }
      anchorScratch.x = MATH.clamp(rel.x + (rel.x < 0.5 ? 0.09 : -0.09), 0.18, 0.82);
      anchorScratch.y = MATH.clamp(rel.y - 0.02, 0.22, 0.78);
      return anchorScratch;
    }

    if (key === 'pluckString') {
      var sHit = findClosestStringPoint(ptrX, ptrY, 1.5);
      if (!sHit) {
        return null;
      }
      anchorScratch.x = MATH.clamp(sHit.x + (sHit.x < 0.5 ? 0.07 : -0.07), 0.16, 0.84);
      anchorScratch.y = MATH.clamp(sHit.y, 0.26, 0.72);
      return anchorScratch;
    }

    if (key === 'echoKnock') {
      if ((st.submersionLevel || 0) < 0.22 && st.time < 12.0) {
        return null;
      }
      anchorScratch.x = 0.50;
      anchorScratch.y = 0.72;
      return anchorScratch;
    }

    return null;
  }

  function updateCueScheduler(st, dt) {
    var guid = st.guidance;
    var disc = st.discoveredInteractions;
    var op = st.opening;

    // Opening Beat 3 (6.5s ~ 11.0s): weave faint '拭' caustic cue directly into cold fog
    if (op && op.active) {
      if ((op.cueAlpha || 0) > 0.01 && !op.hasWiped) {
        var opFogPt;
        if (SOMNUS.somaticDrowning && typeof SOMNUS.somaticDrowning.getThickestFogPoint === 'function') {
          opFogPt = SOMNUS.somaticDrowning.getThickestFogPoint(fogPtScratch);
        } else {
          fogPtScratch.x = 0.50;
          fogPtScratch.y = 0.36;
          opFogPt = fogPtScratch;
        }
        activeCueKey = 'wipeFog';
        activeCueChar = '拭';
        cueX = MATH.damp(cueX, opFogPt.x, 2.4, dt);
        cueY = MATH.damp(cueY, opFogPt.y, 2.4, dt);
        cueAlpha = MATH.clamp01(op.cueAlpha);
        if (SOMNUS.glyphSculptor && typeof SOMNUS.glyphSculptor.setLocalizedCue === 'function') {
          SOMNUS.glyphSculptor.setLocalizedCue('拭', cueX, cueY, cueAlpha);
        }
      } else {
        cueAlpha = MATH.expDecay(cueAlpha, 6.5, dt);
        if (cueAlpha < 0.008 && activeCueKey) {
          activeCueKey = '';
          activeCueChar = '';
          if (SOMNUS.glyphSculptor && typeof SOMNUS.glyphSculptor.clearLocalizedCue === 'function') {
            SOMNUS.glyphSculptor.clearLocalizedCue();
          }
        }
      }
      guid.activeCueKey = activeCueKey;
      guid.activeCueChar = activeCueChar;
      guid.cueX = cueX;
      guid.cueY = cueY;
      guid.cueAlpha = cueAlpha;
      return;
    }

    var suppressed = !!(
      (st.opening && st.opening.active) ||
      (st.falseAwakening && st.falseAwakening.active) ||
      (st.flashback && st.flashback.active) ||
      (st.resetRing && st.resetRing.holding) ||
      (st.glyph && st.glyph.seamTouchBurn > 0.2) ||
      (st.quietFloorProgress || 0) > 0.08 ||
      (st.pacing && st.pacing.cueWeight < 0.35)
    );

    if (suppressed) {
      cueAlpha = MATH.expDecay(cueAlpha, 6.0, dt);
      if (cueAlpha < 0.008 && activeCueKey) {
        activeCueKey = '';
        activeCueChar = '';
        cueElapsed = 0;
        if (SOMNUS.glyphSculptor && typeof SOMNUS.glyphSculptor.clearLocalizedCue === 'function') {
          SOMNUS.glyphSculptor.clearLocalizedCue();
        }
      }
      guid.activeCueKey = activeCueKey;
      guid.activeCueChar = activeCueChar;
      guid.cueAlpha = cueAlpha;
      return;
    }

    // Update readiness timers for all undiscovered cueable dimensions
    for (var i = 0; i < CUE_DEFS.length; i++) {
      var def = CUE_DEFS[i];
      if (disc[def.key]) {
        readiness[def.key] = 0;
        continue;
      }
      var anchor = evaluateCueConditionAndAnchor(def.key, st);
      if (anchor) {
        readiness[def.key] = Math.min(SUSTAIN_SEC + 2.0, readiness[def.key] + dt);
      } else {
        readiness[def.key] = Math.max(0, readiness[def.key] - dt * 0.5);
      }
    }

    if (activeCueKey) {
      if (disc[activeCueKey]) {
        activeCueKey = '';
        activeCueChar = '';
        cueAlpha = 0;
        cueCooldown = CUE_COOLDOWN_SEC;
        if (SOMNUS.glyphSculptor && typeof SOMNUS.glyphSculptor.clearLocalizedCue === 'function') {
          SOMNUS.glyphSculptor.clearLocalizedCue();
        }
      } else {
        cueElapsed += dt;
        var liveAnchor = evaluateCueConditionAndAnchor(activeCueKey, st);
        if (liveAnchor) {
          cueX = MATH.damp(cueX, liveAnchor.x, 3.0, dt);
          cueY = MATH.damp(cueY, liveAnchor.y, 3.0, dt);
        }
        var rise = MATH.smootherstep(0.0, 1.1, cueElapsed);
        var fall = 1.0 - MATH.smootherstep(CUE_MAX_SEC - 1.2, CUE_MAX_SEC, cueElapsed);
        cueAlpha = MATH.clamp01(rise * fall);

        if (SOMNUS.glyphSculptor && typeof SOMNUS.glyphSculptor.setLocalizedCue === 'function') {
          SOMNUS.glyphSculptor.setLocalizedCue(activeCueChar, cueX, cueY, cueAlpha);
        }

        if (cueElapsed >= CUE_MAX_SEC) {
          activeCueKey = '';
          activeCueChar = '';
          cueElapsed = 0;
          cueAlpha = 0;
          cueCooldown = CUE_COOLDOWN_SEC;
          if (SOMNUS.glyphSculptor && typeof SOMNUS.glyphSculptor.clearLocalizedCue === 'function') {
            SOMNUS.glyphSculptor.clearLocalizedCue();
          }
        }
      }
    } else {
      if (cueCooldown > 0) {
        cueCooldown = Math.max(0, cueCooldown - dt);
      } else {
        // Pick next ready undiscovered dimension
        for (var step = 0; step < CUE_DEFS.length; step++) {
          var idx = (cueCursorIdx + step) % CUE_DEFS.length;
          var cand = CUE_DEFS[idx];
          if (disc[cand.key] || readiness[cand.key] < SUSTAIN_SEC) {
            continue;
          }
          var startAnchor = evaluateCueConditionAndAnchor(cand.key, st);
          if (startAnchor) {
            activeCueKey = cand.key;
            activeCueChar = cand.char;
            cueElapsed = 0;
            cueX = startAnchor.x;
            cueY = startAnchor.y;
            cueAlpha = 0.01;
            cueCursorIdx = (idx + 1) % CUE_DEFS.length;
            if (SOMNUS.glyphSculptor && typeof SOMNUS.glyphSculptor.setLocalizedCue === 'function') {
              SOMNUS.glyphSculptor.setLocalizedCue(activeCueChar, cueX, cueY, cueAlpha);
            }
            break;
          }
        }
      }
    }

    guid.activeCueKey = activeCueKey;
    guid.activeCueChar = activeCueChar;
    guid.cueX = cueX;
    guid.cueY = cueY;
    guid.cueAlpha = cueAlpha;
  }

  function init() {
    if (initialized) {
      return;
    }
    initialized = true;
    bindEvents();
    syncConstellationFromState();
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
    updateDiscoveryPolling(st, safeDt);
    updateCursorMorphTelemetry(st, safeDt);
    updateCueScheduler(st, safeDt);
  }

  SOMNUS.diegeticGuidance = {
    isStub: false,
    stage: 11,
    DIMENSIONS: Object.freeze(DIMENSIONS.slice()),
    CUE_DEFS: Object.freeze(CUE_DEFS.slice()),
    init: init,
    update: update,
    render: function () {},
    reset: resetAll,
    unlockDimension: unlockDimension,
    getStatus: function () {
      var st = SOMNUS.state;
      return {
        discoveredCount: st.guidance ? st.guidance.discoveredCount : 0,
        discovered: st.discoveredInteractions,
        activeCueKey: activeCueKey,
        activeCueChar: activeCueChar,
        cueAlpha: cueAlpha,
        cursor: st.guidance ? st.guidance.cursor : null
      };
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);

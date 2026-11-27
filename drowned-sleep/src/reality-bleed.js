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

  // Astronomical constants: known New Moon 2000-01-06 18:14:00 UTC (JD 2451550.259722)
  var SYNODIC_MONTH_DAYS = 29.53058867;
  var NEW_MOON_EPOCH_JD = 2451550.259722;
  var MS_PER_DAY = 86400000;
  var UNIX_EPOCH_JD = 2440587.5;

  // Sunken Gesture Fossils constants
  var FOSSIL_STORAGE_KEY = 'drowned_sleep_fossils_v1';
  var MAX_FOSSILS = 12;
  var MAX_STORED_FOSSILS = 5;
  var FOSSIL_NODE_COUNT = 22;
  var FOSSIL_SLOW_RATE = 0.18;
  var FOSSIL_HOVER_DIST = 0.035;

  // Strictly closed within the 64-glyph dictionary
  var FOSSIL_WHISPERS = [
    ['旧', '影', '是', '我'],
    ['空', '留', '余', '温'],
    ['水', '留', '我', '影'],
    ['终', '留', '于', '梦']
  ];

  var initialized = false;
  var eventsBound = false;

  // Zero-permission window accelerometer baseline
  var hasWindowBaseline = false;
  var prevScreenX = 0;
  var prevScreenY = 0;
  var prevInnerW = 0;
  var prevInnerH = 0;

  // Astronomical clock refresh accumulator
  var astroAccum = 0;

  // Gesture fossil recording buffer
  var recordingActive = false;
  var recordingKind = '';
  var recordingPeakTension = 0;
  var rawPtsX = [];
  var rawPtsY = [];
  var rawArcLen = 0;
  var fossilIdCounter = 1;
  var fossilWhisperIdx = 0;
  var globalHoverWhisperCooldown = 0;
  var globalHoverAudioCooldown = 0;

  // Deterministic subtle sway PRNG
  var rngState = 0x73a5c129;
  function rand() {
    rngState = (rngState * 1664525 + 1013904223) >>> 0;
    return rngState / 4294967296;
  }

  function readScreenX() {
    if (typeof global.screenX === 'number' && isFinite(global.screenX)) {
      return global.screenX;
    }
    if (typeof global.screenLeft === 'number' && isFinite(global.screenLeft)) {
      return global.screenLeft;
    }
    return 0;
  }

  function readScreenY() {
    if (typeof global.screenY === 'number' && isFinite(global.screenY)) {
      return global.screenY;
    }
    if (typeof global.screenTop === 'number' && isFinite(global.screenTop)) {
      return global.screenTop;
    }
    return 0;
  }

  // Pure Julian Day calculation for tonight's real Earth lunar phase (0 = New Moon, 0.5 = Full Moon)
  function computeRealMoonPhase(nowMs) {
    var jd = (nowMs / MS_PER_DAY) + UNIX_EPOCH_JD;
    var cycles = (jd - NEW_MOON_EPOCH_JD) / SYNODIC_MONTH_DAYS;
    var phase = cycles - Math.floor(cycles);
    return phase < 0 ? phase + 1.0 : phase;
  }

  // Circadian hypothermia sync: 1.0 at local midnight (00:00), 0.0 at local noon (12:00)
  function computeCircadianNight(dateObj) {
    var d = dateObj || new Date();
    var localHour = d.getHours() + d.getMinutes() / 60.0 + d.getSeconds() / 3600.0;
    var rawCos = 0.5 + 0.5 * Math.cos((localHour / 24.0) * TWO_PI);
    return MATH.smootherstep(0.0, 1.0, rawCos);
  }

  function syncAstronomy(st) {
    var nowDate = new Date();
    st.realMoonPhase = computeRealMoonPhase(nowDate.getTime());
    st.circadianNight = computeCircadianNight(nowDate);
  }

  // Zero-permission desktop window tank physics (strictly overdamped heavy mercury, zero elastic bounce)
  function updateWindowTankPhysics(st, dt) {
    var curX = readScreenX();
    var curY = readScreenY();
    var curW = Math.max(1, global.innerWidth || 1);
    var curH = Math.max(1, global.innerHeight || 1);

    if (!hasWindowBaseline) {
      prevScreenX = curX;
      prevScreenY = curY;
      prevInnerW = curW;
      prevInnerH = curH;
      hasWindowBaseline = true;
      return;
    }

    var dx = MATH.clamp(curX - prevScreenX, -120, 120);
    var dy = MATH.clamp(curY - prevScreenY, -120, 120);
    var dw = curW - prevInnerW;
    var dh = curH - prevInnerH;

    prevScreenX = curX;
    prevScreenY = curY;
    prevInnerW = curW;
    prevInnerH = curH;

    var sloshVel = typeof st.tankSloshVel === 'number' ? st.tankSloshVel : 0;
    var tilt = typeof st.tankTilt === 'number' ? st.tankTilt : 0;

    // Horizontal window drag injects heavy liquid inertial impulse (opposite to frame acceleration)
    if (Math.abs(dx) > 0.5) {
      sloshVel = MATH.clamp(sloshVel - (dx / 120.0) * 2.55, -2.4, 2.4);
    }
    // Vertical window jolt adds slight turbulent cross-slosh
    if (Math.abs(dy) > 2.0) {
      var sideSign = tilt >= 0 ? 1.0 : -1.0;
      sloshVel = MATH.clamp(sloshVel + sideSign * (dy / 120.0) * 0.42, -2.4, 2.4);
    }

    // Window narrowing/shrinking claustrophobic wall-squeeze pulse
    if (dw < -2 || dh < -2) {
      var shrinkX = dw < -2 ? Math.min(1.0, (-dw) / 160.0) : 0;
      var shrinkY = dh < -2 ? Math.min(1.0, (-dh) / 180.0) : 0;
      var squeezeAmt = MATH.clamp01(shrinkX * 0.78 + shrinkY * 0.62);
      if (squeezeAmt > 0.01) {
        st.tankSqueezePulse = MATH.clamp01((st.tankSqueezePulse || 0) + squeezeAmt * 0.68);
        if (SOMNUS.somaticDrowning && typeof SOMNUS.somaticDrowning.injectSqueezeSurge === 'function') {
          SOMNUS.somaticDrowning.injectSqueezeSurge(squeezeAmt);
        }
        // Subtle inward slosh tremor
        var sqSign = (st.time % 2.0) < 1.0 ? 1.0 : -1.0;
        sloshVel = MATH.clamp(sloshVel + sqSign * squeezeAmt * 0.35, -2.4, 2.4);
      }
    }

    // Fullscreen / wide-stroke fallback so fullscreen viewers also feel viscous tank tilt
    var ptr = st.pointer;
    if (ptr && ptr.active && Math.abs(ptr.vx) > 1.05 && ptr.speed > 1.25) {
      var isFullscreen = !!(global.screen && curW >= (global.screen.width - 12));
      var strokeGain = isFullscreen ? 0.34 : 0.14;
      sloshVel = MATH.clamp(sloshVel - MATH.clamp(ptr.vx, -4.0, 4.0) * strokeGain * dt, -2.4, 2.4);
    }

    // Strictly overdamped heavy-mercury gravity leveling (zeta = c / (2*sqrt(k)) = 4.3 / (2*sqrt(3.0)) = 1.24 > 1.0)
    // Guarantees zero overshoot and zero elastic bounce once dragging stops.
    var visc = Math.max(1.0, st.viscosityMultiplier || 1.0);
    var gravRestore = 3.0 / Math.sqrt(visc);
    var fluidDrag = 4.3 * Math.pow(visc, 0.25);

    var acc = -gravRestore * tilt - fluidDrag * sloshVel;
    sloshVel += acc * dt;
    tilt += sloshVel * dt;

    if (tilt > 1.0) {
      tilt = 1.0;
      if (sloshVel > 0) {
        sloshVel *= 0.25;
      }
    } else if (tilt < -1.0) {
      tilt = -1.0;
      if (sloshVel < 0) {
        sloshVel *= 0.25;
      }
    }

    if (Math.abs(tilt) < 0.0005 && Math.abs(sloshVel) < 0.0005) {
      tilt = 0;
      sloshVel = 0;
    }

    st.tankTilt = tilt;
    st.tankSloshVel = sloshVel;
    st.tankSqueezePulse = MATH.expDecay(st.tankSqueezePulse || 0, 1.45, dt);
  }

  // ---------------------------------------------------------------------------
  // Sunken Gesture Fossils (22-node resampling, localStorage persistence, 0.18x drift)
  // ---------------------------------------------------------------------------
  function resampleStrokeTo22(xs, ys) {
    var n = xs.length;
    if (n < 2) {
      return null;
    }
    var cum = new Float32Array(n);
    cum[0] = 0;
    for (var i = 1; i < n; i++) {
      var dx = xs[i] - xs[i - 1];
      var dy = ys[i] - ys[i - 1];
      cum[i] = cum[i - 1] + Math.sqrt(dx * dx + dy * dy);
    }
    var totalLen = cum[n - 1];
    if (totalLen < 0.08) {
      return null;
    }

    var pts = new Array(FOSSIL_NODE_COUNT);
    var segIdx = 0;
    for (var k = 0; k < FOSSIL_NODE_COUNT; k++) {
      var targetDist = (k / (FOSSIL_NODE_COUNT - 1)) * totalLen;
      while (segIdx < n - 2 && cum[segIdx + 1] < targetDist) {
        segIdx += 1;
      }
      var segStart = cum[segIdx];
      var segEnd = cum[segIdx + 1];
      var span = segEnd - segStart;
      var frac = span > 0.00001 ? MATH.clamp01((targetDist - segStart) / span) : 0;
      pts[k] = {
        x: MATH.clamp(MATH.lerp(xs[segIdx], xs[segIdx + 1], frac), 0.04, 0.96),
        y: MATH.clamp(MATH.lerp(ys[segIdx], ys[segIdx + 1], frac), 0.06, 0.96)
      };
    }
    return pts;
  }

  function createFossilRecord(points22, kind, tension, fromStorage) {
    var sumY = 0;
    for (var i = 0; i < points22.length; i++) {
      sumY += points22[i].y;
    }
    var meanY = sumY / Math.max(1, points22.length);
    return {
      id: fossilIdCounter++,
      kind: kind || 'struggle',
      points: points22,
      livePoints: points22.map(function (pt) {
        return { x: pt.x, y: pt.y };
      }),
      meanY: meanY,
      sinkOffset: fromStorage ? (0.04 + rand() * 0.24) : 0,
      driftX: (rand() - 0.5) * 0.04,
      swayPhase: rand() * TWO_PI,
      swayAmp: 0.009 + rand() * 0.011,
      tension: MATH.clamp(typeof tension === 'number' ? tension : 0.65, 0.2, 1.0),
      alpha: fromStorage ? 0.65 : 0.05,
      hoverGlow: 0,
      hoverCooldown: 0,
      age: 0,
      fromStorage: !!fromStorage
    };
  }

  function saveFossilsToStorage(fossils) {
    if (!fossils || fossils.length === 0) {
      return;
    }
    // Keep up to 5 highest-tension recent fossils in compact quantized form
    var sorted = fossils.slice().sort(function (a, b) {
      return (b.tension + (b.fromStorage ? 0 : 0.15)) - (a.tension + (a.fromStorage ? 0 : 0.15));
    });
    var chosen = sorted.slice(0, MAX_STORED_FOSSILS);
    var compact = [];
    for (var i = 0; i < chosen.length; i++) {
      var f = chosen[i];
      var flat = new Array(FOSSIL_NODE_COUNT * 2);
      for (var k = 0; k < FOSSIL_NODE_COUNT; k++) {
        flat[k * 2] = Math.round(f.points[k].x * 1000) / 1000;
        flat[k * 2 + 1] = Math.round(f.points[k].y * 1000) / 1000;
      }
      compact.push({
        k: f.kind,
        t: Math.round(f.tension * 100) / 100,
        p: flat
      });
    }
    try {
      if (global.localStorage) {
        global.localStorage.setItem(FOSSIL_STORAGE_KEY, JSON.stringify(compact));
      }
    } catch (_err) {
      // Ignore quota or private-mode errors
    }
  }

  function loadFossilsFromStorage(st) {
    var raw = null;
    try {
      if (global.localStorage) {
        raw = global.localStorage.getItem(FOSSIL_STORAGE_KEY);
      }
    } catch (_err) {
      raw = null;
    }
    if (!raw) {
      return;
    }
    try {
      var parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        return;
      }
      for (var i = 0; i < parsed.length && st.gestureFossils.length < MAX_FOSSILS; i++) {
        var item = parsed[i];
        if (!item || !Array.isArray(item.p) || item.p.length < FOSSIL_NODE_COUNT * 2) {
          continue;
        }
        var pts = new Array(FOSSIL_NODE_COUNT);
        for (var k = 0; k < FOSSIL_NODE_COUNT; k++) {
          pts[k] = {
            x: MATH.clamp(Number(item.p[k * 2]) || 0.5, 0.04, 0.96),
            y: MATH.clamp(Number(item.p[k * 2 + 1]) || 0.5, 0.06, 0.94)
          };
        }
        st.gestureFossils.push(createFossilRecord(pts, item.k || 'memory', item.t || 0.62, true));
      }
    } catch (_parseErr) {
      // Ignore malformed storage
    }
  }

  function commitRecordedFossil(st) {
    if (rawPtsX.length >= 6 && rawArcLen >= 0.11) {
      var resampled = resampleStrokeTo22(rawPtsX, rawPtsY);
      if (resampled) {
        var tensionScore = MATH.clamp01(0.32 + Math.min(0.45, rawArcLen * 0.85) + recordingPeakTension * 0.35);
        var rec = createFossilRecord(resampled, recordingKind, tensionScore, false);
        st.gestureFossils.push(rec);
        while (st.gestureFossils.length > MAX_FOSSILS) {
          st.gestureFossils.shift();
        }
        saveFossilsToStorage(st.gestureFossils);
      }
    }
    recordingActive = false;
    recordingKind = '';
    recordingPeakTension = 0;
    rawPtsX.length = 0;
    rawPtsY.length = 0;
    rawArcLen = 0;
  }

  function updateFossilRecording(st) {
    var ptr = st.pointer;
    var mode = st.activeGestureMode || 'none';
    var tac = st.tactile;
    var isRelicDrag = !!(tac && tac.relicDragActive);
    var isEyelidStruggle = !!(ptr && ptr.leftDown && mode === 'eyelid' && (st.eyelidTearTension || 0) > 0.22);
    var isFogWipe = !!(ptr && ptr.active && (mode === 'fogWipe' || (st.wipeActivity || 0) > 0.30));

    var wantRecord = false;
    var kind = '';
    var curTension = 0;

    if (isRelicDrag) {
      wantRecord = true;
      kind = 'relic';
      curTension = tac.relicTension || 0.6;
    } else if (isEyelidStruggle) {
      wantRecord = true;
      kind = 'eyelid';
      curTension = st.eyelidTearTension || 0.55;
    } else if (isFogWipe) {
      wantRecord = true;
      kind = 'fogWipe';
      curTension = st.wipeActivity || 0.45;
    }

    if (wantRecord && ptr && ptr.active) {
      if (!recordingActive) {
        recordingActive = true;
        recordingKind = kind;
        recordingPeakTension = curTension;
        rawPtsX.length = 0;
        rawPtsY.length = 0;
        rawArcLen = 0;
        rawPtsX.push(ptr.x);
        rawPtsY.push(ptr.y);
      } else {
        if (curTension > recordingPeakTension) {
          recordingPeakTension = curTension;
        }
        var lastIdx = rawPtsX.length - 1;
        var dx = ptr.x - rawPtsX[lastIdx];
        var dy = ptr.y - rawPtsY[lastIdx];
        var seg = Math.sqrt(dx * dx + dy * dy);
        if (seg >= 0.008 && rawPtsX.length < 160) {
          rawPtsX.push(ptr.x);
          rawPtsY.push(ptr.y);
          rawArcLen += seg;
        }
      }
    } else if (recordingActive) {
      commitRecordedFossil(st);
    }
  }

  function updateFossilsMotionAndHover(st, dt) {
    var fossils = st.gestureFossils;
    if (!fossils || fossils.length === 0) {
      return;
    }

    if (globalHoverWhisperCooldown > 0) {
      globalHoverWhisperCooldown = Math.max(0, globalHoverWhisperCooldown - dt);
    }
    if (globalHoverAudioCooldown > 0) {
      globalHoverAudioCooldown = Math.max(0, globalHoverAudioCooldown - dt);
    }

    var slowDt = dt * FOSSIL_SLOW_RATE;
    var t = st.time || 0;
    var ptr = st.pointer;
    var ptrActive = !!(ptr && ptr.active);
    var ptrX = ptr ? ptr.x : -2;
    var ptrY = ptr ? ptr.y : -2;
    var tiltShift = (st.tankTilt || 0) * 0.018;
    var faActive = !!(st.falseAwakening && st.falseAwakening.active);
    var openingActive = !!(st.opening && st.opening.active);

    for (var i = 0; i < fossils.length; i++) {
      var f = fossils[i];
      f.age += slowDt;
      if (f.hoverCooldown > 0) {
        f.hoverCooldown = Math.max(0, f.hoverCooldown - dt);
      }

      // Heartbreaking 0.18x slow sinking drift into bottomless black sea
      f.sinkOffset += (0.045 + 0.022 * f.tension) * slowDt;
      f.driftX += (tiltShift * 0.45) * slowDt;
      f.driftX = MATH.clamp(f.driftX, -0.14, 0.14);

      // Wrap smoothly once sunk below abyssal floor so past fossils remain hauntingly present
      var minLiveY = 9.0;
      var maxLiveY = -9.0;
      var minDistToPtr = 9.0;
      var hitX = 0.5;
      var hitY = 0.5;

      for (var k = 0; k < f.points.length; k++) {
        var u = k / Math.max(1, f.points.length - 1);
        var base = f.points[k];
        var swayX = Math.sin(t * 0.24 + f.swayPhase + u * 3.4) * f.swayAmp;
        var swayY = Math.cos(t * 0.19 + f.swayPhase + u * 2.6) * (f.swayAmp * 0.45);
        var lx = MATH.clamp(base.x + f.driftX + swayX + (base.y - 0.5) * (st.tankTilt || 0) * 0.04, 0.03, 0.97);
        var ly = base.y + f.sinkOffset + swayY;

        f.livePoints[k].x = lx;
        f.livePoints[k].y = ly;

        if (ly < minLiveY) {
          minLiveY = ly;
        }
        if (ly > maxLiveY) {
          maxLiveY = ly;
        }

        if (ptrActive && ly > 0.05 && ly < 0.98) {
          var pdx = ptrX - lx;
          var pdy = ptrY - ly;
          var pd = Math.sqrt(pdx * pdx + pdy * pdy);
          if (pd < minDistToPtr) {
            minDistToPtr = pd;
            hitX = lx;
            hitY = ly;
          }
        }
      }

      if (minLiveY > 1.08) {
        // Re-emerge gently in mid-upper deep sea
        f.sinkOffset = -(f.meanY - 0.26);
        f.alpha = 0.02;
      }

      var enterFade = MATH.smootherstep(0.0, 1.4, f.age);
      var edgeFade = (1.0 - MATH.smoothstep(0.88, 1.08, minLiveY)) * MATH.smoothstep(-0.08, 0.18, maxLiveY);
      f.alpha = MATH.damp(f.alpha, MATH.clamp01(enterFade * edgeFade), 1.8, dt);

      // Cursor touching past gesture fossil (< 0.035)
      var touching = ptrActive && !faActive && !openingActive && minDistToPtr < FOSSIL_HOVER_DIST && f.alpha > 0.12;
      f.hoverGlow = MATH.damp(f.hoverGlow, touching ? 1.0 : 0.0, touching ? 5.2 : 1.8, dt);

      if (touching && f.hoverCooldown <= 0) {
        f.hoverCooldown = 6.5;
        if (globalHoverAudioCooldown <= 0) {
          globalHoverAudioCooldown = 2.4;
          SOMNUS.emit(EVENTS.FOSSIL_HOVER, {
            id: f.id,
            kind: f.kind,
            x: hitX,
            y: hitY,
            tension: f.tension,
            time: t
          });
        }
        if (globalHoverWhisperCooldown <= 0 && (st.quietFloorProgress || 0) < 0.20) {
          globalHoverWhisperCooldown = 7.8;
          var chars = FOSSIL_WHISPERS[fossilWhisperIdx % FOSSIL_WHISPERS.length];
          fossilWhisperIdx += 1;
          SOMNUS.emit(EVENTS.GLYPH_WHISPER, {
            source: 'gesture-fossil',
            chars: chars,
            x: MATH.clamp(hitX, 0.26, 0.74),
            y: MATH.clamp(hitY, 0.30, 0.74),
            duration: 3.4
          });
        }
      }
    }
  }

  function renderFossils(ctx, w, h, dpr, eyelidVis) {
    var st = SOMNUS.state;
    var fossils = st.gestureFossils;
    if (!ctx || !fossils || fossils.length === 0 || eyelidVis <= 0.03) {
      return;
    }

    // Especially lucid when half-submerged; yields smoothly to Tier 1 climaxes via visualWeights.fossilWeight
    var vw = st.visualWeights;
    var fossilWeight = (vw && typeof vw.fossilWeight === 'number') ? vw.fossilWeight : 1.0;
    var subBoost = MATH.lerp(0.48, 0.92, MATH.smoothstep(0.22, 0.62, st.submersionLevel || 0));
    var quietBoost = 1.0 + MATH.clamp01(st.quietFloorProgress || 0) * 0.25;
    var baseVis = eyelidVis * subBoost * quietBoost * fossilWeight;
    if (baseVis <= 0.015) {
      return;
    }

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (var i = 0; i < fossils.length; i++) {
      var f = fossils[i];
      if (f.alpha <= 0.015 || !f.livePoints || f.livePoints.length < 4) {
        continue;
      }
      var glow = f.hoverGlow || 0;
      var vis = MATH.clamp01(f.alpha * baseVis * (0.22 + 0.20 * f.tension + 0.56 * glow));
      if (vis <= 0.01) {
        continue;
      }

      var pts = f.livePoints;
      var len = pts.length;

      // Build smooth out-of-focus quadratic silk ribbon path
      ctx.beginPath();
      var p0x = pts[0].x * w;
      var p0y = pts[0].y * h;
      ctx.moveTo(p0x, p0y);
      for (var k = 1; k < len - 1; k++) {
        var cx = pts[k].x * w;
        var cy = pts[k].y * h;
        var nx = pts[k + 1].x * w;
        var ny = pts[k + 1].y * h;
        ctx.quadraticCurveTo(cx, cy, (cx + nx) * 0.5, (cy + ny) * 0.5);
      }
      var pEndX = pts[len - 1].x * w;
      var pEndY = pts[len - 1].y * h;
      ctx.lineTo(pEndX, pEndY);

      // Pass 1: Wide defocused underwater pale silk wake
      ctx.strokeStyle = PALETTE.rgba(glow > 0.25 ? 'mercuryFog' : 'drownedTeal', vis * (0.24 + 0.26 * glow));
      ctx.lineWidth = (4.6 + 3.2 * glow) * dpr;
      ctx.stroke();

      // Pass 2: Mid-soft gossamer silver veil
      ctx.strokeStyle = PALETTE.rgba('mercuryFog', vis * (0.34 + 0.30 * glow));
      ctx.lineWidth = (1.75 + 0.9 * glow) * dpr;
      ctx.stroke();

      // Pass 3: Hair-thin bone-parchment filament spine
      ctx.strokeStyle = PALETTE.rgba('boneParchment', vis * (0.42 + 0.48 * glow));
      ctx.lineWidth = (0.68 + 0.35 * glow) * dpr;
      ctx.stroke();
    }

    ctx.restore();
  }

  function resetFossils() {
    var st = SOMNUS.state;
    st.gestureFossils.length = 0;
    recordingActive = false;
    rawPtsX.length = 0;
    rawPtsY.length = 0;
    rawArcLen = 0;
    try {
      if (global.localStorage) {
        global.localStorage.removeItem(FOSSIL_STORAGE_KEY);
      }
    } catch (_err) {
      // Ignore
    }
  }

  function init() {
    if (initialized) {
      return;
    }
    initialized = true;
    var st = SOMNUS.state;
    syncAstronomy(st);
    loadFossilsFromStorage(st);

    if (!eventsBound) {
      eventsBound = true;
      if (EVENTS.RELIC_SLIP) {
        SOMNUS.on(EVENTS.RELIC_SLIP, function () {
          if (recordingActive && recordingKind === 'relic') {
            commitRecordedFossil(SOMNUS.state);
          }
        });
      }
      if (EVENTS.MEMORY_RESET) {
        SOMNUS.on(EVENTS.MEMORY_RESET, function () {
          resetFossils();
        });
      }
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

    astroAccum += safeDt;
    if (astroAccum >= 30.0) {
      astroAccum = 0;
      syncAstronomy(st);
    }

    updateWindowTankPhysics(st, safeDt);
    updateFossilRecording(st);
    updateFossilsMotionAndHover(st, safeDt);
  }

  SOMNUS.realityBleed = {
    isStub: false,
    stage: 12,
    FOSSIL_NODE_COUNT: FOSSIL_NODE_COUNT,
    MAX_FOSSILS: MAX_FOSSILS,
    init: init,
    update: update,
    renderFossils: renderFossils,
    resetFossils: resetFossils,
    computeRealMoonPhase: computeRealMoonPhase,
    computeCircadianNight: computeCircadianNight,
    getStatus: function () {
      var st = SOMNUS.state;
      return {
        tankTilt: st.tankTilt,
        tankSloshVel: st.tankSloshVel,
        tankSqueezePulse: st.tankSqueezePulse,
        realMoonPhase: st.realMoonPhase,
        circadianNight: st.circadianNight,
        fossilCount: st.gestureFossils ? st.gestureFossils.length : 0
      };
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);

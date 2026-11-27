(function (global) {
  'use strict';

  var SOMNUS = global.SOMNUS;
  if (!SOMNUS) {
    return;
  }

  var MATH = SOMNUS.MATH;
  var EVENTS = SOMNUS.EVENTS;

  var FOG_COLS = 16;
  var FOG_ROWS = 10;
  var fogGrid = new Float32Array(FOG_COLS * FOG_ROWS);
  var fogWeightMask = new Float32Array(FOG_COLS * FOG_ROWS);

  var MAX_BURST_BUBBLES = 96;
  var initialized = false;
  var fogPtScratch = { x: 0.5, y: 0.36, value: 0 };
  var bubbleFreePool = [];

  var prevPtrX = 0.5;
  var prevPtrY = 0.5;
  var hasPrevPtr = false;

  var holdDuration = 0;
  var wasHoldingBreath = false;
  var wasEarSubmerged = false;
  var waterOffset = 0;
  var waterReboundVel = 0;
  var debugBaselineSubmersion = -1;
  var chokeBubbleTimer = 0;
  var surfaceBreachCooldown = 0;
  var hypoxiaWhisperCooldown = 0;
  var hypoxiaWhisperIdx = 0;
  var HYPOXIA_WHISPERS = [
    ['息', '止', '于', '水'],
    ['水', '沉', '于', '喉']
  ];

  function buildFogWeightMask() {
    for (var r = 0; r < FOG_ROWS; r++) {
      var ny = (r + 0.5) / FOG_ROWS;
      for (var c = 0; c < FOG_COLS; c++) {
        var nx = (c + 0.5) / FOG_COLS;
        var dx = (nx - 0.5) * 1.15;
        var dy = ny - 0.52;
        var radial = Math.sqrt(dx * dx + dy * dy);
        // Stronger condensation around perimeter and lower-center; keeps upper-center sanctuary breathing (65% negative space)
        var edgeBias = MATH.smoothstep(0.22, 0.74, radial);
        var lowerCenterBias = Math.exp(-Math.pow((nx - 0.5) / 0.32, 2) - Math.pow((ny - 0.75) / 0.26, 2));
        fogWeightMask[r * FOG_COLS + c] = MATH.clamp(0.14 + 0.64 * edgeBias + 0.40 * lowerCenterBias, 0.12, 1.08);
      }
    }
  }

  function distToSeg2D(px, py, ax, ay, bx, by) {
    var pax = px - ax;
    var pay = py - ay;
    var bax = bx - ax;
    var bay = by - ay;
    var denom = bax * bax + bay * bay;
    var h = denom > 0.000001 ? MATH.clamp01((pax * bax + pay * bay) / denom) : 0;
    var dx = pax - bax * h;
    var dy = pay - bay * h;
    return Math.sqrt(dx * dx + dy * dy);
  }

  function sampleLocalFog(nx, ny) {
    var fx = MATH.clamp(nx * (FOG_COLS - 1), 0, FOG_COLS - 1.001);
    var fy = MATH.clamp(ny * (FOG_ROWS - 1), 0, FOG_ROWS - 1.001);
    var c0 = Math.floor(fx);
    var r0 = Math.floor(fy);
    var c1 = Math.min(FOG_COLS - 1, c0 + 1);
    var r1 = Math.min(FOG_ROWS - 1, r0 + 1);
    var tx = fx - c0;
    var ty = fy - r0;

    var v00 = fogGrid[r0 * FOG_COLS + c0];
    var v10 = fogGrid[r0 * FOG_COLS + c1];
    var v01 = fogGrid[r1 * FOG_COLS + c0];
    var v11 = fogGrid[r1 * FOG_COLS + c1];
    return MATH.lerp(MATH.lerp(v00, v10, tx), MATH.lerp(v01, v11, tx), ty);
  }

  function getThickestFogPoint(out) {
    var st = SOMNUS.state;
    var waterTopY = 1.0 - (st.submersionLevel || 0);
    var maxNy = Math.min(0.74, waterTopY - 0.06);
    var bestX = 0.5;
    var bestY = 0.36;
    var bestVal = 0;
    for (var r = 1; r < FOG_ROWS - 1; r++) {
      var ny = (r + 0.5) / FOG_ROWS;
      if (ny < 0.18 || ny > maxNy) {
        continue;
      }
      for (var c = 2; c < FOG_COLS - 2; c++) {
        var nx = (c + 0.5) / FOG_COLS;
        var v = fogGrid[r * FOG_COLS + c];
        if (v > bestVal) {
          bestVal = v;
          bestX = nx;
          bestY = ny;
        }
      }
    }
    var dst = out || fogPtScratch;
    dst.x = MATH.clamp(bestX, 0.18, 0.82);
    dst.y = MATH.clamp(bestY, 0.22, 0.74);
    dst.value = bestVal;
    return dst;
  }

  function spawnBreathBurst(count, originX, originY, isSuffocation) {
    var st = SOMNUS.state;
    var bursts = st.breathBursts;
    if (!bursts) {
      bursts = [];
      st.breathBursts = bursts;
    }
    var n = Math.max(1, Math.min(28, count || 8));
    var ox = originX !== undefined ? originX : 0.5;
    var oy = originY !== undefined ? originY : 0.90;

    for (var i = 0; i < n; i++) {
      var b;
      if (bursts.length >= MAX_BURST_BUBBLES) {
        b = bursts.shift();
      } else if (bubbleFreePool.length > 0) {
        b = bubbleFreePool.pop();
      } else {
        b = { x: 0.5, y: 0.9, vx: 0, vy: 0, radius: 2, alpha: 0.3, life: 0, maxLife: 2, wobblePhase: 0, isSuffocation: false };
      }
      var seedA = Math.sin((st.time * 17.3 + i * 3.17 + bursts.length * 1.41) * 12.9898) * 43758.5453;
      var seedB = Math.sin((st.time * 23.1 + i * 5.73 + bursts.length * 2.13) * 78.233) * 43758.5453;
      var r1 = MATH.fract(seedA);
      var r2 = MATH.fract(seedB);

      b.x = MATH.clamp(ox + (r1 - 0.5) * (isSuffocation ? 0.36 : 0.18), 0.04, 0.96);
      b.y = MATH.clamp(oy + (r2 - 0.5) * 0.08, 0.06, 0.98);
      b.vx = (r1 - 0.5) * 0.045;
      b.vy = -(0.12 + r2 * (isSuffocation ? 0.24 : 0.16));
      b.radius = (isSuffocation ? 2.8 : 1.8) + r1 * (isSuffocation ? 6.5 : 4.2);
      b.alpha = 0.24 + r2 * 0.34;
      b.life = 0;
      b.maxLife = 1.8 + r1 * 2.4;
      b.wobblePhase = r2 * Math.PI * 2;
      b.isSuffocation = !!isSuffocation;
      bursts.push(b);
    }
  }

  function dragUpLift(deltaNormY) {
    var st = SOMNUS.state;
    if (st.submersionLevel <= 0.35 || deltaNormY >= 0) {
      return;
    }
    var lift = Math.min(0.065, -deltaNormY * 0.85);
    waterOffset = Math.max(-0.55, waterOffset - lift);
  }

  function injectSqueezeSurge(amount) {
    var surge = MATH.clamp01(amount || 0);
    if (surge <= 0.005) {
      return;
    }
    waterOffset = Math.min(0.28, waterOffset + surge * 0.065);
    waterReboundVel = Math.min(0.32, waterReboundVel + surge * 0.08);
    if (SOMNUS.state.submersionLevel > 0.25) {
      spawnBreathBurst(Math.max(2, Math.round(surge * 6)), 0.5, 0.90, false);
    }
  }

  function updateFogMirror(st, dt) {
    var bp = st.breathPhase || 0;
    var bv = st.breathVelocity || 0;
    var isExhaling = bv < -0.005 || (bp >= 0.56 && bp < 0.88);
    var exhaleRate = isExhaling
      ? (0.095 + 0.075 * Math.min(1.0, Math.abs(bv) * 1.6)) * (0.85 + 0.35 * (st.madness || 0))
      : 0;
    var opFogWave = (st.opening && st.opening.active) ? (st.opening.fogWave || 0) : 0;
    var rawFogCap = (st.visualWeights && typeof st.visualWeights.fogCap === 'number')
      ? st.visualWeights.fogCap
      : ((st.pacing && typeof st.pacing.maxFog === 'number') ? st.pacing.maxFog : 0.64);
    var maxFog = MATH.clamp(rawFogCap, 0.08, 0.72);

    var ptrX = st.pointer ? st.pointer.x : 0.5;
    var ptrY = st.pointer ? st.pointer.y : 0.5;
    if (!hasPrevPtr) {
      prevPtrX = ptrX;
      prevPtrY = ptrY;
      hasPrevPtr = true;
    }

    var ptrDx = ptrX - prevPtrX;
    var ptrDy = ptrY - prevPtrY;
    var ptrMove = Math.sqrt(ptrDx * ptrDx + ptrDy * ptrDy);
    var ptrActive = !!(st.pointer && st.pointer.active);
    var ptrDown = !!(st.pointer && (st.pointer.down || st.pointer.leftDown));
    var wipeStrength = ptrActive ? Math.min(1.0, (ptrMove * 34.0) * (ptrDown ? 1.45 : 0.85)) : 0;
    var wipeRadius = ptrDown ? 0.095 : 0.070;

    var localFogBefore = sampleLocalFog(ptrX, ptrY);
    st.localFogAtPointer = localFogBefore;

    var psy = st.psyche;
    var palmWarm = MATH.clamp01(st.palmWarmthIntensity || 0);
    var palmFrost = MATH.clamp01(psy ? (psy.palmFrostIntensity || 0) : 0);
    var palmX = psy ? (psy.palmWarmthX !== undefined ? psy.palmWarmthX : ptrX) : ptrX;
    var palmY = psy ? (psy.palmWarmthY !== undefined ? psy.palmWarmthY : ptrY) : ptrY;
    var tac = st.tactile;
    var lanHeat = MATH.clamp01(tac ? (tac.lanternHeatStrength || 0) : 0);
    var lanX = tac ? (tac.lanternHeatX !== undefined ? tac.lanternHeatX : 0.5) : 0.5;
    var lanY = tac ? (tac.lanternHeatY !== undefined ? tac.lanternHeatY : 0.5) : 0.5;

    var sum = 0;
    for (var r = 0; r < FOG_ROWS; r++) {
      var ny = (r + 0.5) / FOG_ROWS;
      for (var c = 0; c < FOG_COLS; c++) {
        var nx = (c + 0.5) / FOG_COLS;
        var idx = r * FOG_COLS + c;
        var v = fogGrid[idx];

        // Exhale fog accumulation + opening cold breath wave + very slow natural evaporation
        v += (exhaleRate + opFogWave * 0.34) * fogWeightMask[idx] * dt;
        v *= Math.exp(-0.012 * dt);

        // Segment capsule wipe
        if (wipeStrength > 0.01) {
          var d = distToSeg2D(nx, ny, prevPtrX, prevPtrY, ptrX, ptrY);
          if (d < wipeRadius * 1.35) {
            var erase = 1.0 - MATH.smoothstep(wipeRadius * 0.45, wipeRadius * 1.35, d);
            v *= Math.max(0, 1.0 - erase * wipeStrength * 0.92);
          }
        }

        // Stage 14: Phantom palm warmth melt vs hypothermia frost scar + lantern thermal melt
        if (palmWarm > 0.01) {
          var pdx = nx - palmX;
          var pdy = ny - palmY;
          var pDist2 = pdx * pdx + pdy * pdy;
          if (pDist2 < 0.025) {
            var melt = Math.exp(-pDist2 / 0.0046) * palmWarm;
            v *= Math.max(0, 1.0 - melt * Math.min(0.45, dt * 4.8));
          }
        } else if (palmFrost > 0.01) {
          var fdx = nx - palmX;
          var fdy = ny - palmY;
          var fDist = Math.sqrt(fdx * fdx + fdy * fdy);
          if (fDist < 0.14) {
            var fRing = Math.exp(-Math.pow((fDist - 0.044) / 0.026, 2)) * palmFrost;
            v += fRing * dt * 0.65;
          }
        }
        if (lanHeat > 0.01) {
          var ldx = nx - lanX;
          var ldy = ny - lanY;
          var lDist2 = ldx * ldx + ldy * ldy;
          if (lDist2 < 0.022) {
            var lMelt = Math.exp(-lDist2 / 0.0038) * lanHeat;
            v *= Math.max(0, 1.0 - lMelt * Math.min(0.5, dt * 5.2));
          }
        }

        // Underwater submersion washes away lower-glass fog (coupled with tankTilt)
        var waterTopY = 1.0 - (st.submersionLevel + (nx - 0.5) * (st.tankTilt || 0) * 0.28);
        if (ny > waterTopY + 0.02) {
          v *= Math.exp(-4.5 * dt);
        }

        if (v > maxFog) {
          v = MATH.damp(v, maxFog, 2.2, dt);
        }
        v = MATH.clamp01(v);
        fogGrid[idx] = v;
        sum += v;
      }
    }

    st.condensationAvg = MATH.clamp01(sum / (FOG_COLS * FOG_ROWS));

    // Tactile wipe friction intensity (for wet-palm-on-cold-glass audio)
    var speed = st.pointer ? (st.pointer.speed || 0) : 0;
    var targetWipe = ptrActive && speed > 0.04
      ? MATH.clamp01(Math.min(1.0, speed * 0.65) * (0.25 + 0.95 * localFogBefore) * (ptrDown ? 1.2 : 0.85))
      : 0;
    var wipeLambda = targetWipe > st.wipeActivity ? 14.0 : 6.5;
    st.wipeActivity = MATH.clamp01(MATH.damp(st.wipeActivity, targetWipe, wipeLambda, dt));

    prevPtrX = ptrX;
    prevPtrY = ptrY;
  }

  function updateSubmersionAndOxygen(st, dt) {
    var fa = st.falseAwakening;
    var faCount = fa ? (fa.count || 0) : 0;
    var dreamDepth = Math.max(0, st.dreamDepth || 0);
    var op = st.opening;
    var openingActive = !!(op && op.active);
    var qfActive = !!(st.quietFloor && st.quietFloor.active);

    // 1. Rising water baseline:
    //    0.0s ~ 11.0s: low 0.08; 11.0s ~ 15.0s: gently rises to 0.18; 15.0s+: irreversibly accelerates upward
    var baseTarget = 0.18;
    if (openingActive) {
      baseTarget = MATH.lerp(0.08, 0.18, MATH.clamp01(op.waterGain || 0));
    } else if (st.time > 15.0) {
      var elapsedAfter15 = st.time - 15.0;
      // Calibrated for 3~6 min tragic arc: ear submersion ~1:07, deep submersion ~2:10~3:05
      var riseRate = 0.0052 + dreamDepth * 0.0034 + faCount * 0.0036;
      baseTarget = MATH.clamp(0.18 + elapsedAfter15 * riseRate, 0.18, 0.90);
    }
    if (debugBaselineSubmersion >= 0) {
      baseTarget = Math.max(baseTarget, debugBaselineSubmersion);
    }
    if (fa && fa.active) {
      // False awakening plunges deeper
      baseTarget = Math.max(baseTarget, 0.62);
    }

    // 2. Holding Spacebar: fight sinking vs. >4s muscle fatigue & rebound
    var holding = !!st.holdingBreath && !(fa && fa.active);
    if (holding) {
      holdDuration += dt;
      var fatigue = holdDuration > 4.0 ? MATH.clamp01((holdDuration - 4.0) / 2.2) : 0;
      var fightForce = (0.28 - 0.24 * fatigue);
      waterOffset = Math.max(-0.56, waterOffset - fightForce * dt);
      if (fatigue > 0.25) {
        // Muscle tremor shake in water offset
        waterOffset += Math.sin(st.time * 28.0) * 0.0025 * fatigue;
      }
      wasHoldingBreath = true;
    } else {
      if (wasHoldingBreath) {
        wasHoldingBreath = false;
        if (holdDuration > 0.35) {
          var burstCount = Math.min(26, 8 + Math.floor(holdDuration * 3.5));
          spawnBreathBurst(burstCount, 0.5 + (Math.sin(st.time * 3.1) * 0.08), 0.92, true);
          waterReboundVel = Math.min(0.42, 0.14 + holdDuration * 0.055);
        }
        holdDuration = 0;
      }
      // Natural viscous return of waterOffset toward 0
      waterOffset = MATH.damp(waterOffset, 0, 0.28, dt);
    }

    if (waterReboundVel > 0.001) {
      waterOffset = Math.min(0.22, waterOffset + waterReboundVel * dt);
      waterReboundVel = MATH.expDecay(waterReboundVel, 2.2, dt);
    }

    var targetSubmersion = MATH.clamp01(baseTarget + waterOffset);
    var subLambda = holding ? 1.6 : 1.15;
    st.submersionLevel = MATH.clamp01(MATH.damp(st.submersionLevel, targetSubmersion, subLambda, dt));

    // 3. Oxygen consumption & recovery
    if (st.submersionLevel > 0.50) {
      var depthFactor = MATH.remap(st.submersionLevel, 0.50, 0.95, 0.5, 1.35);
      var drainRate = (holding ? 0.036 : 0.058) * depthFactor;
      st.oxygenLevel = MATH.clamp01(st.oxygenLevel - drainRate * dt);
    } else if (st.submersionLevel <= 0.45) {
      st.oxygenLevel = MATH.clamp01(st.oxygenLevel + 0.15 * dt);
    }

    // 4. Involuntary choking bubbles when submerged & low oxygen (paused in peaceful Quiet Floor)
    if (st.submersionLevel > 0.48 && !qfActive) {
      chokeBubbleTimer -= dt;
      if (chokeBubbleTimer <= 0) {
        var lowOx = st.oxygenLevel < 0.35;
        chokeBubbleTimer = lowOx ? 0.45 : 1.35;
        spawnBreathBurst(lowOx ? 5 : 2, 0.48, 0.88, lowOx);
      }
    }

    // 5. Surface breach detection (crossing from >0.45 to <=0.45)
    if (surfaceBreachCooldown > 0) {
      surfaceBreachCooldown = Math.max(0, surfaceBreachCooldown - dt);
    }
    var earSubmerged = st.submersionLevel > 0.45;
    if (wasEarSubmerged && !earSubmerged && surfaceBreachCooldown <= 0) {
      st.surfaceDropletSurge = 1.0;
      surfaceBreachCooldown = 1.2;
      SOMNUS.emit(EVENTS.SURFACE_BREACH, {
        submersionLevel: st.submersionLevel,
        oxygenLevel: st.oxygenLevel,
        time: st.time
      });
    }
    wasEarSubmerged = earSubmerged;

    if (st.surfaceDropletSurge > 0) {
      st.surfaceDropletSurge = Math.max(0, st.surfaceDropletSurge - dt * 2.8);
    }

    if (hypoxiaWhisperCooldown > 0) {
      hypoxiaWhisperCooldown = Math.max(0, hypoxiaWhisperCooldown - dt);
    }
    if (!openingActive && !(fa && fa.active) && !qfActive && (st.quietFloorProgress || 0) < 0.08 &&
        st.submersionLevel > 0.76 && st.oxygenLevel < 0.36 && hypoxiaWhisperCooldown <= 0) {
      hypoxiaWhisperCooldown = 16.0;
      var chars = HYPOXIA_WHISPERS[hypoxiaWhisperIdx % HYPOXIA_WHISPERS.length];
      hypoxiaWhisperIdx += 1;
      SOMNUS.emit(EVENTS.GLYPH_WHISPER, {
        source: 'hypoxia',
        chars: chars,
        x: 0.50,
        y: 0.62,
        duration: 3.6
      });
    }
  }

  function updateBreathBursts(st, dt) {
    var bursts = st.breathBursts;
    if (!bursts || bursts.length === 0) {
      return;
    }
    var waterTopY = 1.0 - (st.submersionLevel || 0);
    for (var i = bursts.length - 1; i >= 0; i--) {
      var b = bursts[i];
      b.life += dt;
      var wobble = Math.sin(st.time * 4.5 + b.wobblePhase) * 0.018;
      b.x = MATH.clamp(b.x + (b.vx + wobble) * dt, 0.02, 0.98);
      b.y += b.vy * dt;
      b.vy *= Math.exp(-0.25 * dt);

      if (b.life >= b.maxLife || b.y <= waterTopY - 0.01) {
        var lastIdx = bursts.length - 1;
        if (i !== lastIdx) {
          bursts[i] = bursts[lastIdx];
        }
        bursts.pop();
        if (bubbleFreePool.length < MAX_BURST_BUBBLES) {
          bubbleFreePool.push(b);
        }
      }
    }
  }

  function init() {
    if (initialized) {
      return;
    }
    initialized = true;
    buildFogWeightMask();
    var st = SOMNUS.state;
    st.condensationAvg = 0;
    st.wipeActivity = 0;
    st.submersionLevel = 0.18;
    st.oxygenLevel = 1.0;
    st.holdingBreath = false;
    st.breathBursts = [];
    st.surfaceDropletSurge = 0;
    st.localFogAtPointer = 0;

    SOMNUS.on(EVENTS.MEMORY_RESET, function () {
      fogGrid.fill(0);
      waterOffset = 0;
      waterReboundVel = 0;
      debugBaselineSubmersion = -1;
      holdDuration = 0;
      wasHoldingBreath = false;
      wasEarSubmerged = false;
      st.submersionLevel = 0.18;
      st.oxygenLevel = 1.0;
      st.holdingBreath = false;
      st.breathBursts.length = 0;
      st.condensationAvg = 0;
      st.wipeActivity = 0;
    });
  }

  function update(dt) {
    if (!initialized) {
      init();
    }
    var safeDt = MATH.clamp(dt, 0, 0.05);
    var st = SOMNUS.state;
    updateFogMirror(st, safeDt);
    updateSubmersionAndOxygen(st, safeDt);
    updateBreathBursts(st, safeDt);
  }

  SOMNUS.somaticDrowning = {
    isStub: false,
    stage: 8,
    init: init,
    update: update,
    sampleLocalFog: sampleLocalFog,
    getThickestFogPoint: getThickestFogPoint,
    spawnBreathBurst: spawnBreathBurst,
    dragUpLift: dragUpLift,
    injectSqueezeSurge: injectSqueezeSurge,
    setSubmersionTarget: function (v) {
      debugBaselineSubmersion = MATH.clamp01(v);
      waterOffset = 0;
      waterReboundVel = 0;
    },
    getHoldDuration: function () {
      return holdDuration;
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);

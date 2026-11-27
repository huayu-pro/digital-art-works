(function (global) {
  'use strict';

  var SOMNUS = global.SOMNUS;
  if (!SOMNUS) {
    return;
  }

  var MATH = SOMNUS.MATH;
  var PALETTE = SOMNUS.PALETTE;
  var TWO_PI = Math.PI * 2;

  var FILAMENT_COUNT = 2500;
  var MAX_PEARLS = 140;
  var MAX_DUST = 320;
  var QUIET_SNOW_COUNT = 380;
  var EMPTY_OBJ = Object.freeze({});

  var canvas = null;
  var ctx = null;
  var viewW = 1;
  var viewH = 1;
  var viewDpr = 1;
  var initialized = false;

  // Deterministic PRNG for organic filament & pearl seeding
  var rngState = 0x50a9c317;
  function rand() {
    rngState = (rngState * 1664525 + 1013904223) >>> 0;
    return rngState / 4294967296;
  }

  // SoA flat typed arrays for 2,500 underwater black-silk filaments (zero GC per frame)
  var fX = new Float32Array(FILAMENT_COUNT);
  var fY = new Float32Array(FILAMENT_COUNT);
  var fPrevX = new Float32Array(FILAMENT_COUNT);
  var fPrevY = new Float32Array(FILAMENT_COUNT);
  var fVx = new Float32Array(FILAMENT_COUNT);
  var fVy = new Float32Array(FILAMENT_COUNT);
  var fLife = new Float32Array(FILAMENT_COUNT);
  var fMaxLife = new Float32Array(FILAMENT_COUNT);
  var fTone = new Uint8Array(FILAMENT_COUNT);
  var fSpin = new Float32Array(FILAMENT_COUNT);
  var fEdgeCharge = new Float32Array(FILAMENT_COUNT);

  // SoA flat typed arrays for anti-gravity ascending black-pearl rain
  var pX = new Float32Array(MAX_PEARLS);
  var pY = new Float32Array(MAX_PEARLS);
  var pVx = new Float32Array(MAX_PEARLS);
  var pVy = new Float32Array(MAX_PEARLS);
  var pRadius = new Float32Array(MAX_PEARLS);
  var pSpeed = new Float32Array(MAX_PEARLS);
  var pPhase = new Float32Array(MAX_PEARLS);
  var pAlpha = new Float32Array(MAX_PEARLS);
  var pTail = new Float32Array(MAX_PEARLS);

  // SoA flat typed arrays for stillness-dissolve black dust & aphasia bubbles
  var dX = new Float32Array(MAX_DUST);
  var dY = new Float32Array(MAX_DUST);
  var dVx = new Float32Array(MAX_DUST);
  var dVy = new Float32Array(MAX_DUST);
  var dLife = new Float32Array(MAX_DUST);
  var dMaxLife = new Float32Array(MAX_DUST);
  var dSize = new Float32Array(MAX_DUST);
  var dKind = new Uint8Array(MAX_DUST);
  var dustCursor = 0;

  // Stage 11 The Quiet Floor: 380 zero-GC ascending out-of-focus bone-silver snow motes
  var qsX = new Float32Array(QUIET_SNOW_COUNT);
  var qsY = new Float32Array(QUIET_SNOW_COUNT);
  var qsSpeed = new Float32Array(QUIET_SNOW_COUNT);
  var qsRadius = new Float32Array(QUIET_SNOW_COUNT);
  var qsAlpha = new Float32Array(QUIET_SNOW_COUNT);
  var qsPhase = new Float32Array(QUIET_SNOW_COUNT);
  var filamentStyleCache = [
    { stroke: '', width: 1 },
    { stroke: '', width: 1 },
    { stroke: '', width: 1 },
    { stroke: '', width: 1 }
  ];

  // Reusable gradient scratch object (zero allocation in 2,500-filament loop)
  var gradScratch = { gx: 0, gy: 0, density: 0, mag: 0 };

  // Cursor viscous tail & lunar gauge smoothed state
  var cursorTailX = 0.5;
  var cursorTailY = 0.5;
  var cursorAlpha = 0;
  var cursorStretch = 1.0;
  var gaugeSubmersion = 0.12;
  var activePearlSmooth = 24;

  // Stage 6 Doppelganger mirrored ghost cursor tail & 3-second pale mercury trail (zero GC)
  var DOP_TRAIL_MAX = 180;
  var DOP_TRAIL_TTL = 3.0;
  var dopTrailX = new Float32Array(DOP_TRAIL_MAX);
  var dopTrailY = new Float32Array(DOP_TRAIL_MAX);
  var dopTrailBirth = new Float64Array(DOP_TRAIL_MAX);
  var dopTrailHead = 0;
  var dopTrailCount = 0;
  var dopTailX = 0.72;
  var dopTailY = 0.50;
  var dopStretch = 1.0;
  var dopTrailAccum = 0;
  var spiralSmokeAccum = 0;

  // Pre-allocated zero-GC AnalyserNode time-domain buffer for bottom-right 34px mute filament
  var audioWaveBuf = new Uint8Array(64);
  var audioWireAmp = 0;

  // Stage 13: Francesca Woodman 1/4-second (0.24s) slow-shutter ghost trail ring buffers (zero GC)
  var SHUTTER_GHOST_SLOTS = 4;
  var SHUTTER_SAMPLE_DT = 0.055;
  var SHUTTER_TTL = 0.25;
  var shutterAccum = 0;

  // 4-frame ghost ring for moving sunken relics (2 slots x 4 ghost samples)
  var relicGhostX = [new Float32Array(SHUTTER_GHOST_SLOTS), new Float32Array(SHUTTER_GHOST_SLOTS)];
  var relicGhostY = [new Float32Array(SHUTTER_GHOST_SLOTS), new Float32Array(SHUTTER_GHOST_SLOTS)];
  var relicGhostTilt = [new Float32Array(SHUTTER_GHOST_SLOTS), new Float32Array(SHUTTER_GHOST_SLOTS)];
  var relicGhostSwing = [new Float32Array(SHUTTER_GHOST_SLOTS), new Float32Array(SHUTTER_GHOST_SLOTS)];
  var relicGhostBirth = [new Float64Array(SHUTTER_GHOST_SLOTS), new Float64Array(SHUTTER_GHOST_SLOTS)];
  var relicGhostType = [['', '', '', ''], ['', '', '', '']];
  var relicGhostHead = [0, 0];

  // 4-frame ghost ring for falling blind-moon liquid-silver tear
  var tearGhostX = new Float32Array(SHUTTER_GHOST_SLOTS);
  var tearGhostY = new Float32Array(SHUTTER_GHOST_SLOTS);
  var tearGhostAlpha = new Float32Array(SHUTTER_GHOST_SLOTS);
  var tearGhostBirth = new Float64Array(SHUTTER_GHOST_SLOTS);
  var tearGhostHead = 0;

  // 4-frame ghost ring for fast cursor sweeps
  var ptrGhostX = new Float32Array(SHUTTER_GHOST_SLOTS);
  var ptrGhostY = new Float32Array(SHUTTER_GHOST_SLOTS);
  var ptrGhostAng = new Float32Array(SHUTTER_GHOST_SLOTS);
  var ptrGhostStretch = new Float32Array(SHUTTER_GHOST_SLOTS);
  var ptrGhostBirth = new Float64Array(SHUTTER_GHOST_SLOTS);
  var ptrGhostHead = 0;

  function sampleCurlFlow(nx, ny, t, outVel) {
    // Divergence-free analytical 2D stream function curl
    var x1 = nx * 5.2 + t * 0.14;
    var y1 = ny * 4.4 - t * 0.11;
    var x2 = nx * 10.6 - t * 0.21 + Math.sin(y1) * 0.65;
    var y2 = ny * 9.2 + t * 0.17 + Math.cos(x1) * 0.65;

    // dPsi/dy and -dPsi/dx
    var dPsiDy = 0.55 * Math.cos(x1) * Math.cos(y1) * 4.4 + 0.22 * Math.cos(x2) * Math.cos(y2) * 9.2;
    var dPsiDx = -0.55 * Math.sin(x1) * Math.sin(y1) * 5.2 - 0.22 * Math.sin(x2) * Math.sin(y2) * 10.6;

    outVel.vx = dPsiDy * 0.0072;
    outVel.vy = -dPsiDx * 0.0072;
  }

  var curlScratch = { vx: 0, vy: 0 };

  function seedFilament(i, preferGlyphEdge) {
    var sculptor = SOMNUS.glyphSculptor;
    var anchors = sculptor && typeof sculptor.getEdgeAnchors === 'function'
      ? sculptor.getEdgeAnchors()
      : null;

    var x;
    var y;
    if (preferGlyphEdge && anchors && anchors.count > 0) {
      var pick = Math.floor(rand() * anchors.count);
      var ax = anchors.data[pick * 2];
      var ay = anchors.data[pick * 2 + 1];
      x = MATH.clamp01(ax + (rand() - 0.5) * 0.048);
      y = MATH.clamp01(ay + (rand() - 0.5) * 0.056);
    } else {
      x = 0.06 + rand() * 0.90;
      y = 0.04 + rand() * 0.92;
    }

    fX[i] = x;
    fY[i] = y;
    fPrevX[i] = x;
    fPrevY[i] = y;
    fVx[i] = (rand() - 0.5) * 0.012;
    fVy[i] = (rand() - 0.5) * 0.012;
    fMaxLife[i] = 2.6 + rand() * 5.2;
    fLife[i] = fMaxLife[i] * (0.45 + rand() * 0.55);
    fSpin[i] = rand() < 0.5 ? 1.0 : -1.0;
    fEdgeCharge[i] = 0;

    var roll = rand();
    if (roll < 0.34) {
      fTone[i] = 0; // indigoMist dark ink silk
    } else if (roll < 0.68) {
      fTone[i] = 1; // slateVeil submerged smoke
    } else if (roll < 0.88) {
      fTone[i] = 2; // mercuryFog lunar edge silk
    } else {
      fTone[i] = 3; // boneParchment / arterialVein accent
    }
  }

  function seedPearl(i, randomY) {
    pX[i] = 0.08 + rand() * 0.88;
    pY[i] = randomY ? (0.08 + rand() * 0.94) : (0.56 + rand() * 0.48);
    pVx[i] = 0;
    pVy[i] = -0.02;
    pRadius[i] = 1.45 + Math.pow(rand(), 1.8) * 3.85;
    pSpeed[i] = 0.014 + (1.0 - (pRadius[i] - 1.45) / 3.85) * 0.032 + rand() * 0.010;
    pPhase[i] = rand() * TWO_PI;
    pAlpha[i] = 0.24 + rand() * 0.40;
    pTail[i] = 2.2 + rand() * 3.4;
  }

  function spawnDustParticle(nx, ny, vx, vy, maxLife, size, kind) {
    var idx = dustCursor;
    dustCursor = (dustCursor + 1) % MAX_DUST;
    dX[idx] = nx;
    dY[idx] = ny;
    dVx[idx] = vx;
    dVy[idx] = vy;
    dMaxLife[idx] = maxLife;
    dLife[idx] = maxLife;
    dSize[idx] = size;
    dKind[idx] = kind;
  }

  function burstDissolveDust() {
    for (var i = 0; i < 240; i++) {
      var ang = rand() * TWO_PI;
      var rad = 0.06 + Math.pow(rand(), 0.7) * 0.36;
      var nx = MATH.clamp01(0.5 + Math.cos(ang) * rad * 0.85);
      var ny = MATH.clamp01(0.5 + Math.sin(ang) * rad);
      var vx = Math.cos(ang) * (0.04 + rand() * 0.14) + (rand() - 0.5) * 0.05;
      var vy = -(0.10 + rand() * 0.24);
      spawnDustParticle(nx, ny, vx, vy, 1.3 + rand() * 1.6, 1.1 + rand() * 2.4, 0);
    }
  }

  function burstAphasiaBubbles(nx, ny) {
    for (var i = 0; i < 28; i++) {
      var ang = rand() * TWO_PI;
      var spd = 0.03 + rand() * 0.14;
      spawnDustParticle(
        MATH.clamp01(nx + (rand() - 0.5) * 0.035),
        MATH.clamp01(ny + (rand() - 0.5) * 0.035),
        Math.cos(ang) * spd,
        Math.sin(ang) * spd - 0.08,
        0.75 + rand() * 0.95,
        1.5 + rand() * 3.1,
        1
      );
    }
  }

  function evalEyelidEdgeNormY(nx, eyelidOpen, isUpper) {
    var cx = nx - 0.5;
    var x2 = cx * cx;
    var x4 = x2 * x2;
    var openClamped = MATH.clamp01(eyelidOpen);
    var upperPeak = MATH.lerp(-0.105, 0.615, openClamped);
    var lowerPeak = MATH.lerp(-0.120, 0.565, openClamped);
    if (isUpper) {
      var upperCurve = upperPeak - (0.215 * x2 + 0.14 * x4) + 0.018 * cx * (1.0 - 2.2 * x2);
      return MATH.clamp(0.5 - upperCurve, 0.02, 0.98);
    }
    var lowerCurve = -(lowerPeak - (0.195 * x2 + 0.11 * x4) - 0.014 * cx * (1.0 - 2.2 * x2));
    return MATH.clamp(0.5 - lowerCurve, 0.02, 0.98);
  }

  function burstEyelidFilamentDust(nx, ny, eyelidOpen) {
    var open = MATH.clamp01(eyelidOpen);
    for (var s = 0; s < 6; s++) {
      var isUpper = s < 3;
      var lane = (s % 3) - 1;
      var anchorX = MATH.clamp(nx + lane * 0.036, 0.08, 0.92);
      var anchorY = evalEyelidEdgeNormY(anchorX, open, isUpper);
      for (var k = 0; k < 4; k++) {
        var u = (k + 0.5) / 4;
        var px = MATH.lerp(nx, anchorX, u) + (rand() - 0.5) * 0.008;
        var py = MATH.lerp(ny, anchorY, u) + (rand() - 0.5) * 0.008;
        spawnDustParticle(
          MATH.clamp01(px),
          MATH.clamp01(py),
          (rand() - 0.5) * 0.032,
          (isUpper ? -0.015 : 0.022) + (rand() - 0.5) * 0.018,
          0.55 + rand() * 0.75,
          0.9 + rand() * 1.4,
          2
        );
      }
    }
  }

  function init() {
    if (!global.document) {
      return;
    }
    canvas = global.document.getElementById('overlay-canvas');
    if (canvas && typeof canvas.getContext === 'function') {
      ctx = canvas.getContext('2d', { alpha: true });
    }
    if (!initialized) {
      initialized = true;
      for (var i = 0; i < FILAMENT_COUNT; i++) {
        seedFilament(i, i % 2 === 0);
      }
      for (var j = 0; j < MAX_PEARLS; j++) {
        seedPearl(j, true);
      }
      for (var q = 0; q < QUIET_SNOW_COUNT; q++) {
        qsX[q] = rand();
        qsY[q] = rand();
        qsSpeed[q] = 0.008 + rand() * 0.022;
        qsRadius[q] = 0.8 + Math.pow(rand(), 1.6) * 2.6;
        qsAlpha[q] = 0.16 + rand() * 0.42;
        qsPhase[q] = rand() * TWO_PI;
      }
      if (SOMNUS.on && SOMNUS.EVENTS && SOMNUS.EVENTS.MOON_TEAR) {
        SOMNUS.on(SOMNUS.EVENTS.MOON_TEAR, function (payload) {
          if (!payload || payload.phase !== 'splash') {
            return;
          }
          for (var k = 0; k < 22; k++) {
            var ang = (k / 22) * TWO_PI + rand() * 0.25;
            var spd = 0.012 + rand() * 0.028;
            spawnDustParticle(
              MATH.clamp01(0.50 + Math.cos(ang) * 0.016),
              MATH.clamp01(0.72 + Math.sin(ang) * 0.008),
              Math.cos(ang) * spd,
              -0.014 - rand() * 0.024,
              2.6 + rand() * 1.8,
              1.1 + rand() * 1.7,
              2
            );
          }
        });
      }
    }
  }

  function resize(width, height, dpr) {
    if (!canvas) {
      init();
    }
    viewW = Math.max(1, width || 1);
    viewH = Math.max(1, height || 1);
    viewDpr = Math.max(1, dpr || 1);
    if (canvas && (canvas.width !== viewW || canvas.height !== viewH)) {
      canvas.width = viewW;
      canvas.height = viewH;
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
    var t = st.time;
    var sculptor = SOMNUS.glyphSculptor;
    var hasGrad = !!(sculptor && typeof sculptor.sampleGradient === 'function');
    var reveal = MATH.clamp01(st.glyph.reveal);
    var madness = MATH.clamp01(st.madness);

    var ptrX = st.pointer.x;
    var ptrY = st.pointer.y;
    var ptrVx = st.pointer.vx;
    var ptrVy = st.pointer.vy;
    var ptrSpeed = st.pointer.speed;
    var vortexStr = st.vortex.strength;
    var vortexX = st.vortex.centerX;
    var vortexY = st.vortex.centerY;
    var vortexDir = st.vortex.direction || 1;

    var dragFactor = Math.exp(-3.1 * safeDt);
    var glyphPullStrength = (0.65 + 1.35 * reveal) * (1.0 + 0.35 * st.breathValue);
    var edgeRespawnProb = 0.56 * MATH.clamp01(reveal * 1.15);

    // 1. Update 2,500 underwater black-silk filaments
    for (var i = 0; i < FILAMENT_COUNT; i++) {
      var life = fLife[i] - safeDt;
      var x = fX[i];
      var y = fY[i];

      if (life <= 0 || x < 0.01 || x > 0.99 || y < 0.01 || y > 0.99) {
        seedFilament(i, rand() < edgeRespawnProb);
        continue;
      }

      fLife[i] = life;
      fPrevX[i] = x;
      fPrevY[i] = y;

      sampleCurlFlow(x, y, t, curlScratch);
      var ax = curlScratch.vx * (1.0 + 0.65 * madness);
      var ay = curlScratch.vy * (1.0 + 0.65 * madness) - 0.0035 * st.breathValue;

      var charge = 0;
      if (hasGrad && reveal > 0.02) {
        sculptor.sampleGradient(x, y, gradScratch);
        var gx = gradScratch.gx;
        var gy = gradScratch.gy;
        var mag = gradScratch.mag;
        var dens = gradScratch.density;

        if (mag > 0.0005 || dens > 0.04) {
          // Pull filaments to hug stroke boundary contour (~0.34 density) and orbit tangentially
          var contourErr = 0.34 - dens;
          var invMag = mag > 0.0008 ? (1.0 / mag) : 0;
          var nxG = gx * invMag;
          var nyG = gy * invMag;
          var pullScale = Math.min(mag * 42.0, 1.35) * glyphPullStrength;

          ax += nxG * contourErr * 0.24 * pullScale;
          ay += nyG * contourErr * 0.24 * pullScale;

          var spin = fSpin[i];
          ax += (-nyG * spin) * 0.125 * pullScale;
          ay += (nxG * spin) * 0.125 * pullScale;

          charge = MATH.clamp01(mag * 18.0 + (dens > 0.12 && dens < 0.68 ? 0.35 : 0));
        }
      }
      fEdgeCharge[i] = MATH.damp(fEdgeCharge[i], charge, 4.5, safeDt);

      // Viscous cursor parting & drag
      var dxP = x - ptrX;
      var dyP = y - ptrY;
      var dP2 = dxP * dxP + dyP * dyP;
      if (dP2 < 0.026 && dP2 > 0.00001) {
        var infP = Math.exp(-dP2 * 95.0);
        ax += ptrVx * infP * 0.08 + dxP * infP * (0.04 + 0.06 * ptrSpeed);
        ay += ptrVy * infP * 0.08 + dyP * infP * (0.04 + 0.06 * ptrSpeed);
      }

      // Sea-stirring vortex swirl
      if (vortexStr > 0.01) {
        var dxV = x - vortexX;
        var dyV = y - vortexY;
        var dV2 = dxV * dxV + dyV * dyV;
        var rV = Math.sqrt(dV2) + 0.025;
        var infV = Math.exp(-dV2 * 6.5) * vortexStr;
        ax += ((-dyV / rV) * vortexDir - (dxV / rV) * 0.22) * infV * 0.36;
        ay += ((dxV / rV) * vortexDir - (dyV / rV) * 0.22) * infV * 0.36;
      }

      var vx = (fVx[i] + ax * safeDt * 18.0) * dragFactor;
      var vy = (fVy[i] + ay * safeDt * 18.0) * dragFactor;

      // Clamp velocity to preserve silk continuity
      var spd2 = vx * vx + vy * vy;
      if (spd2 > 0.032) {
        var invS = Math.sqrt(0.032 / spd2);
        vx *= invS;
        vy *= invS;
      }

      fVx[i] = vx;
      fVy[i] = vy;
      fX[i] = x + vx * safeDt;
      fY[i] = y + vy * safeDt;
    }

    // 2. Update anti-gravity ascending black-pearl rain (Layer 3+ public high-speed reverse rain + vortex spiral orbit)
    var effLayer = Math.max(1, st.dreamLayer || 1);
    var layerMetric = Math.max(0, effLayer - 1) + Math.max(0, st.dreamDepth) * 0.55;
    var targetPearlCount = effLayer >= 3
      ? MATH.clamp(84 + (effLayer - 3) * 24, 84, MAX_PEARLS)
      : MATH.clamp(18 + layerMetric * 24, 18, MAX_PEARLS);
    activePearlSmooth = MATH.damp(activePearlSmooth, targetPearlCount, 1.4, safeDt);
    var activePearls = Math.ceil(activePearlSmooth);
    var reverseBoost = effLayer >= 3 ? 2.15 : (effLayer === 2 ? 1.25 : 0.72);

    for (var j = 0; j < activePearls; j++) {
      var riseBoost = (1.0 + 0.22 * st.breathValue + 0.18 * madness) * reverseBoost;
      var baseVx = Math.sin(t * 0.55 + pPhase[j] + pY[j] * 5.0) * 0.0085;
      var baseVy = -pSpeed[j] * riseBoost;

      if (vortexStr > 0.01) {
        var dxPv = pX[j] - vortexX;
        var dyPv = pY[j] - vortexY;
        var dPv2 = dxPv * dxPv + dyPv * dyPv;
        var rPv = Math.sqrt(dPv2) + 0.025;
        var vPull = Math.exp(-dPv2 * 3.2) * vortexStr;
        baseVx += ((-dyPv / rPv) * vortexDir - (dxPv / rPv) * 0.34) * vPull * 0.46;
        baseVy += ((dxPv / rPv) * vortexDir - (dyPv / rPv) * 0.34) * vPull * 0.46;
      }

      pVx[j] = MATH.damp(pVx[j], baseVx, 5.5, safeDt);
      pVy[j] = MATH.damp(pVy[j], baseVy, 5.5, safeDt);
      pX[j] += pVx[j] * safeDt;
      pY[j] += pVy[j] * safeDt;

      if (pY[j] < -0.06 || pY[j] > 1.08 || pX[j] < -0.06 || pX[j] > 1.06) {
        seedPearl(j, false);
      }
    }

    // 2b. Update stillness-dissolve dust & aphasia bubbles with underwater viscous drag
    var dustDrag = Math.exp(-2.4 * safeDt);
    for (var d = 0; d < MAX_DUST; d++) {
      if (dLife[d] <= 0) {
        continue;
      }
      dLife[d] -= safeDt;
      if (dLife[d] <= 0) {
        continue;
      }
      dVx[d] = (dVx[d] + Math.sin(t * 2.4 + d * 0.37) * 0.03 * safeDt) * dustDrag;
      dVy[d] = (dVy[d] - 0.042 * safeDt) * dustDrag;
      dX[d] += dVx[d] * safeDt;
      dY[d] += dVy[d] * safeDt;
    }

    // 3. Viscous cursor tail (doubled lag at Layer 4+) & lunar submersion meniscus smoothing
    var cursorLambda = 2.1 / Math.max(1.0, st.viscosityMultiplier || 1.0);
    cursorTailX = MATH.damp(cursorTailX, st.pointer.x, cursorLambda, safeDt);
    cursorTailY = MATH.damp(cursorTailY, st.pointer.y, cursorLambda, safeDt);
    cursorAlpha = MATH.damp(cursorAlpha, st.pointer.active ? 1.0 : 0.0, 3.2, safeDt);
    var targetStretch = 1.0 + Math.min(st.pointer.speed * 0.22, 0.42);
    cursorStretch = MATH.damp(cursorStretch, targetStretch, 5.5, safeDt);

    var targetSub = MATH.clamp01(((effLayer - 1) + 0.35 + st.dreamDepth * 0.35) / 4.8);
    gaugeSubmersion = MATH.damp(gaugeSubmersion, targetSub, 1.3, safeDt);

    var wireActive = !!(st.audio && st.audio.unlocked && !st.audio.muted);
    audioWireAmp = MATH.damp(audioWireAmp, wireActive ? 1.0 : 0.0, 4.6, safeDt);

    // 4b. Stage 11 Quiet Floor ascending polar bone-silver motes
    var qfProg = MATH.clamp01(st.quietFloorProgress || 0);
    var qfShatter = (st.quietFloor && st.quietFloor.shatterFlash) || 0;
    if (qfProg > 0.005 || qfShatter > 0.01) {
      var upMul = 1.0 + 0.25 * st.breathValue;
      for (var q = 0; q < QUIET_SNOW_COUNT; q++) {
        var swayX = Math.sin(t * 0.42 + qsPhase[q]) * 0.0045;
        if (qfShatter > 0.02) {
          var sx = qsX[q] - 0.5;
          var sy = qsY[q] - 0.5;
          qsX[q] += sx * qfShatter * safeDt * 1.4;
          qsY[q] += sy * qfShatter * safeDt * 1.4;
        } else {
          qsX[q] = MATH.fract(qsX[q] + swayX * safeDt + 1.0);
          qsY[q] -= qsSpeed[q] * upMul * safeDt;
          if (qsY[q] < -0.04) {
            qsY[q] = 1.04;
            qsX[q] = rand();
          }
        }
      }
    }

    // 4. Stage 6 Doppelganger tail, 3-second pale mercury trail & receding spiral silver wisps
    var dop = st.doppelganger;
    if (dop) {
      dopTailX = MATH.damp(dopTailX, dop.x, 2.3, safeDt);
      dopTailY = MATH.damp(dopTailY, dop.y, 2.3, safeDt);
      var dopSpeed = Math.sqrt(dop.vx * dop.vx + dop.vy * dop.vy);
      dopStretch = MATH.damp(dopStretch, 1.0 + Math.min(dopSpeed * 0.24, 0.38), 4.5, safeDt);

      var leaveTrail = dop.active && (
        (dop.autonomy > 0.50 && st.pointer.speed < 0.08 && dopSpeed > 0.008) ||
        dop.behaviorMode === 'recede' ||
        dop.touchBurst > 0.05
      );
      if (leaveTrail) {
        dopTrailAccum += safeDt;
        if (dopTrailAccum >= 0.022) {
          dopTrailAccum = 0;
          dopTrailX[dopTrailHead] = dop.x;
          dopTrailY[dopTrailHead] = dop.y;
          dopTrailBirth[dopTrailHead] = t;
          dopTrailHead = (dopTrailHead + 1) % DOP_TRAIL_MAX;
          if (dopTrailCount < DOP_TRAIL_MAX) {
            dopTrailCount += 1;
          }
        }
      }

      if (dop.behaviorMode === 'recede' || (dop.touchBurst > 0.08 && dop.touchBurst < 0.72)) {
        spiralSmokeAccum += safeDt;
        if (spiralSmokeAccum >= 0.055) {
          spiralSmokeAccum = 0;
          var sAng = t * 3.8 + rand() * 1.2;
          spawnDustParticle(
            MATH.clamp01(dop.x + Math.cos(sAng) * 0.006),
            MATH.clamp01(dop.y + Math.sin(sAng) * 0.006),
            Math.cos(sAng) * 0.018 + dop.vx * 0.12,
            Math.sin(sAng) * 0.018 - 0.022,
            2.2 + rand() * 1.4,
            1.15 + rand() * 1.8,
            2
          );
        }
      }
    }

    // 5. Stage 13: Woodman 1/4s slow-shutter snapshot sampling (~18Hz -> 4 frames = 0.22s)
    shutterAccum += safeDt;
    if (shutterAccum >= SHUTTER_SAMPLE_DT) {
      shutterAccum -= SHUTTER_SAMPLE_DT;
      if (SOMNUS.tactileAbyss && typeof SOMNUS.tactileAbyss.getRelics === 'function') {
        var relList = SOMNUS.tactileAbyss.getRelics();
        for (var ri = 0; ri < 2 && ri < relList.length; ri++) {
          var rel = relList[ri];
          if (rel && rel.active && rel.alpha > 0.12) {
            var relSpeed = Math.sqrt(rel.vx * rel.vx + rel.vy * rel.vy) + (rel.type === 'pendulum' ? Math.abs(rel.swingAmp || 0) * 0.25 : 0);
            if (relSpeed > 0.018 || rel.grabbed) {
              var rh = relicGhostHead[ri];
              relicGhostX[ri][rh] = rel.x;
              relicGhostY[ri][rh] = rel.y;
              relicGhostTilt[ri][rh] = rel.tilt || 0;
              relicGhostSwing[ri][rh] = rel.swingAngle || 0;
              relicGhostBirth[ri][rh] = t;
              relicGhostType[ri][rh] = rel.type;
              relicGhostHead[ri] = (rh + 1) % SHUTTER_GHOST_SLOTS;
            }
          }
        }
      }

      if (st.moonTear && st.moonTear.active && st.moonTear.alpha > 0.06) {
        var th = tearGhostHead;
        var yawShift = -(st.cameraYaw || 0) * 0.42;
        var pitchShift = (st.cameraPitch || 0) * 0.45;
        tearGhostX[th] = MATH.clamp01(0.50 + yawShift);
        tearGhostY[th] = MATH.clamp01(MATH.lerp(0.32, 0.72, MATH.clamp01(st.moonTear.y || 0)) + pitchShift);
        tearGhostAlpha[th] = st.moonTear.alpha;
        tearGhostBirth[th] = t;
        tearGhostHead = (tearGhostHead + 1) % SHUTTER_GHOST_SLOTS;
      }

      if (st.pointer && st.pointer.active && st.pointer.speed > 0.18) {
        var ph = ptrGhostHead;
        ptrGhostX[ph] = st.pointer.x;
        ptrGhostY[ph] = st.pointer.y;
        ptrGhostAng[ph] = Math.atan2(st.pointer.y - cursorTailY, st.pointer.x - cursorTailX);
        ptrGhostStretch[ph] = cursorStretch;
        ptrGhostBirth[ph] = t;
        ptrGhostHead = (ptrGhostHead + 1) % SHUTTER_GHOST_SLOTS;
      }
    }
  }

  function renderFilaments(eyelidVis, madness, warningBlend) {
    if (eyelidVis <= 0.02) {
      return;
    }
    var w = viewW;
    var h = viewH;
    var dpr = viewDpr;
    var baseWidth = 0.78 * dpr;

    ctx.save();
    ctx.lineCap = 'round';

    filamentStyleCache[0].stroke = PALETTE.rgba('abyss', 0.34 * eyelidVis);
    filamentStyleCache[0].width = baseWidth * 1.18;
    filamentStyleCache[1].stroke = PALETTE.rgba('drownedTeal', 0.23 * eyelidVis);
    filamentStyleCache[1].width = baseWidth * 1.00;
    filamentStyleCache[2].stroke = PALETTE.rgba('mercuryFog', (0.19 + 0.16 * SOMNUS.state.glyph.reveal) * eyelidVis);
    filamentStyleCache[2].width = baseWidth * 0.86;
    filamentStyleCache[3].stroke = (warningBlend > 0.28)
      ? PALETTE.rgba('arterialVein', (0.28 + 0.22 * warningBlend) * eyelidVis)
      : ((madness > 0.34 || (SOMNUS.state.eyelidBloodshot || 0) > 0.56)
        ? PALETTE.rgba('clotCrimson', (0.24 + 0.18 * madness) * eyelidVis)
        : PALETTE.rgba('boneParchment', 0.17 * eyelidVis));
    filamentStyleCache[3].width = baseWidth * 0.88;
    var styles = filamentStyleCache;

    // Four batched stroke passes for all 2,500 silk filaments with 65% central breathing negative space
    for (var bucket = 0; bucket < 4; bucket++) {
      ctx.beginPath();
      ctx.strokeStyle = styles[bucket].stroke;
      ctx.lineWidth = styles[bucket].width;

      for (var i = 0; i < FILAMENT_COUNT; i++) {
        var charge = fEdgeCharge[i];
        var bIdx = fTone[i];
        if (charge > 0.34) {
          bIdx = (i & 3) === 0 ? 3 : ((i & 1) === 0 ? 2 : 0);
        }
        if (bIdx !== bucket) {
          continue;
        }

        var x0 = fPrevX[i];
        var y0 = fPrevY[i];
        var x1 = fX[i];
        var y1 = fY[i];
        // Thin out uncharged filaments crossing the upper-central sanctuary negative space
        if ((i & 1) === 1 && charge < 0.22 && x1 > 0.26 && x1 < 0.74 && y1 > 0.16 && y1 < 0.60) {
          continue;
        }
        var dx = x1 - x0;
        var dy = y1 - y0;
        var d2 = dx * dx + dy * dy;
        if (d2 > 0.0036) {
          continue;
        }

        var vxPx = fVx[i] * w;
        var vyPx = fVy[i] * h;
        var speedPx = Math.sqrt(vxPx * vxPx + vyPx * vyPx);
        if (speedPx < 0.001) {
          continue;
        }
        var ux = vxPx / speedPx;
        var uy = vyPx / speedPx;

        // Silky underwater hair strand length: 5.5 to 17 CSS px scaled by velocity & glyph edge tension
        var strandLen = MATH.clamp((5.5 + speedPx * 0.095 + charge * 7.5) * dpr, 5.0 * dpr, 17.5 * dpr);
        var cx = x1 * w;
        var cy = y1 * h;
        var sx0 = cx - ux * strandLen * 0.72;
        var sy0 = cy - uy * strandLen * 0.72;
        var sx1 = cx + ux * strandLen * 0.28;
        var sy1 = cy + uy * strandLen * 0.28;

        ctx.moveTo(sx0, sy0);
        ctx.lineTo(sx1, sy1);
      }

      ctx.stroke();
    }

    ctx.restore();
  }

  function renderBlackPearlRain(eyelidVis, madness) {
    if (eyelidVis <= 0.03) {
      return;
    }
    var count = Math.min(MAX_PEARLS, Math.floor(activePearlSmooth));
    var w = viewW;
    var h = viewH;
    var dpr = viewDpr;

    ctx.save();
    for (var i = 0; i < count; i++) {
      var ny = pY[i];
      if (ny < -0.04 || ny > 1.04) {
        continue;
      }
      var fadeEdge = MATH.smoothstep(-0.04, 0.12, ny) * (1.0 - MATH.smoothstep(0.88, 1.04, ny));
      var alpha = pAlpha[i] * fadeEdge * eyelidVis;
      if (alpha <= 0.01) {
        continue;
      }

      var cx = pX[i] * w;
      var cy = ny * h;
      var r = pRadius[i] * dpr;
      var tailLen = r * pTail[i];
      var moveAng = Math.atan2(pVy[i], pVx[i]) + Math.PI * 0.5;

      // Inverted teardrop silhouette aligned to instantaneous velocity / spiral orbit
      var cosA = Math.cos(moveAng);
      var sinA = Math.sin(moveAng);
      ctx.setTransform(cosA, sinA, -sinA, cosA, cx, cy);
      ctx.beginPath();
      ctx.moveTo(0, tailLen);
      ctx.quadraticCurveTo(-r * 1.08, r * 0.65, -r, 0);
      ctx.arc(0, 0, r, Math.PI, 0, false);
      ctx.quadraticCurveTo(r * 1.08, r * 0.65, 0, tailLen);
      ctx.closePath();

      ctx.fillStyle = PALETTE.rgba('abyss', 0.72 * alpha);
      ctx.fill();

      ctx.lineWidth = 0.65 * dpr;
      ctx.strokeStyle = PALETTE.rgba(madness > 0.55 ? 'rustOchre' : 'drownedTeal', 0.48 * alpha);
      ctx.stroke();

      // Delicate upper-left lunar crescent specular on dark pearl
      ctx.beginPath();
      ctx.arc(-r * 0.26, -r * 0.24, Math.max(0.75 * dpr, r * 0.34), Math.PI * 0.95, Math.PI * 1.65);
      ctx.strokeStyle = PALETTE.rgba('boneParchment', 0.78 * alpha);
      ctx.lineWidth = Math.max(0.75 * dpr, r * 0.24);
      ctx.stroke();
    }
    ctx.restore();
  }

  function renderLunarSubmersionGauge(st, eyelidVis) {
    // Strictly zero Arabic numerals, zero font characters, zero UI cards
    var vis = (0.28 + 0.72 * eyelidVis) * (0.86 + 0.14 * st.breathValue);
    var dpr = viewDpr;
    var x = Math.round(34 * dpr);
    var topY = viewH * 0.30;
    var botY = viewH * 0.70;
    var span = botY - topY;
    var madness = MATH.clamp01(st.madness);
    var pulse = st.heartbeatPulse;

    ctx.save();

    // Vertical abyssal meridian hairline
    ctx.beginPath();
    ctx.moveTo(x, topY);
    ctx.lineTo(x, botY);
    ctx.strokeStyle = PALETTE.rgba('mercuryFog', 0.18 * vis);
    ctx.lineWidth = 0.85 * dpr;
    ctx.stroke();

    // Stage 6 Layer 4+ ultra-faint outermost vertical consciousness split tick
    var schismGate = Math.max(
      MATH.smoothstep(3.2, 4.0, st.dreamLayer || 1),
      MATH.smoothstep(0.24, 0.72, st.schismIntensity || 0)
    );
    if (schismGate > 0.01) {
      var splitX = x - 9.5 * dpr;
      var splitAlpha = (0.14 + 0.18 * (st.schismIntensity || 0)) * schismGate * vis;
      var gapHalf = (5.5 + 3.5 * (st.doppelganger ? (st.doppelganger.touchBurst || 0) : 0)) * dpr;
      var splitMidY = botY - MATH.clamp01(gaugeSubmersion) * span;

      ctx.beginPath();
      ctx.moveTo(splitX, topY + 6 * dpr);
      ctx.lineTo(splitX, Math.max(topY + 6 * dpr, splitMidY - gapHalf));
      ctx.moveTo(splitX, Math.min(botY - 6 * dpr, splitMidY + gapHalf));
      ctx.lineTo(splitX, botY - 6 * dpr);
      ctx.strokeStyle = PALETTE.rgba('mercuryFog', splitAlpha);
      ctx.lineWidth = 0.72 * dpr;
      ctx.stroke();

      // Tiny twin horizontal cleavage ticks flanking the split meridian
      ctx.beginPath();
      ctx.moveTo(splitX - 2.4 * dpr, splitMidY - gapHalf);
      ctx.lineTo(splitX + 2.4 * dpr, splitMidY - gapHalf);
      ctx.moveTo(splitX - 2.4 * dpr, splitMidY + gapHalf);
      ctx.lineTo(splitX + 2.4 * dpr, splitMidY + gapHalf);
      ctx.strokeStyle = PALETTE.rgba('boneParchment', splitAlpha * 0.85);
      ctx.lineWidth = 0.65 * dpr;
      ctx.stroke();
    }

    // 6 silent depth strata notches (pure geometry, zero digits)
    var strata = 6;
    for (var s = 0; s < strata; s++) {
      var frac = s / (strata - 1);
      var ty = botY - frac * span;
      var reached = frac <= gaugeSubmersion + 0.02;
      var tickHalf = (s === 0 || s === strata - 1 ? 6.5 : 4.0) * dpr;

      ctx.beginPath();
      ctx.moveTo(x - tickHalf * 0.45, ty);
      ctx.lineTo(x + tickHalf, ty);
      ctx.strokeStyle = PALETTE.rgba(reached ? 'mercuryFog' : 'slateVeil', (reached ? 0.36 : 0.18) * vis);
      ctx.lineWidth = (reached ? 0.95 : 0.7) * dpr;
      ctx.stroke();

      // Tiny silent phase pip beside each deeper stratum
      if (s > 0 && s < strata - 1) {
        ctx.beginPath();
        ctx.arc(x + tickHalf + 4.5 * dpr, ty, 1.35 * dpr, 0, TWO_PI);
        ctx.fillStyle = PALETTE.rgba(reached ? 'boneParchment' : 'slateVeil', (reached ? 0.38 : 0.14) * vis);
        ctx.fill();
      }
    }

    // Rising liquid-mercury submersion column with subtle breathing tide
    var levelFrac = MATH.clamp01(gaugeSubmersion + (st.breathValue - 0.5) * 0.045);
    var moonY = botY - levelFrac * span;

    ctx.beginPath();
    ctx.moveTo(x, botY);
    ctx.lineTo(x, moonY);
    ctx.strokeStyle = PALETTE.rgba('mercuryFog', 0.42 * vis);
    ctx.lineWidth = 1.45 * dpr;
    ctx.stroke();

    // Curved liquid meniscus arc at current depth
    ctx.beginPath();
    ctx.arc(x, moonY, 10.5 * dpr, Math.PI * 0.18, Math.PI * 0.82, false);
    ctx.strokeStyle = PALETTE.rgba('drownedTeal', 0.45 * vis);
    ctx.lineWidth = 0.9 * dpr;
    ctx.stroke();

    // Heartbeat pulse halo around ritual moon orb
    if (pulse > 0.04) {
      var haloR = (8.0 + (1.0 - pulse) * 9.5) * dpr;
      ctx.beginPath();
      ctx.arc(x, moonY, haloR, 0, TWO_PI);
      ctx.strokeStyle = PALETTE.rgba(madness > 0.45 ? 'arterialVein' : 'mercuryFog', 0.28 * pulse * vis);
      ctx.lineWidth = 0.85 * dpr;
      ctx.stroke();
    }

    // Procedural waxing/waning eclipse lunar phase orb
    var moonR = 6.2 * dpr;
    ctx.beginPath();
    ctx.arc(x, moonY, moonR, 0, TWO_PI);
    ctx.fillStyle = PALETTE.rgba('boneParchment', 0.56 * vis);
    ctx.fill();

    // Shadow occlusion shifting phase smoothly with breath & dreamLayer
    var phaseShift = Math.cos(st.breathPhase * TWO_PI + st.dreamLayer * 0.85) * moonR * 0.92;
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, moonY, moonR + 0.4 * dpr, 0, TWO_PI);
    ctx.clip();

    ctx.beginPath();
    ctx.arc(x + phaseShift, moonY - 0.4 * dpr, moonR * 0.96, 0, TWO_PI);
    ctx.fillStyle = PALETTE.rgba('abyss', 0.88 * vis);
    ctx.fill();

    // High-madness arterial vertical eye-slit opening across the lunar orb
    if (madness > 0.45) {
      var slitVis = MATH.smoothstep(0.45, 0.82, madness) * vis;
      ctx.beginPath();
      ctx.ellipse(x, moonY, Math.max(0.7 * dpr, moonR * 0.16 * slitVis), moonR * 0.72, 0, 0, TWO_PI);
      ctx.fillStyle = PALETTE.rgba('arterialVein', 0.72 * slitVis);
      ctx.fill();
    }
    ctx.restore();

    // Outer hairline ring of ritual lunar orb
    ctx.beginPath();
    ctx.arc(x, moonY, moonR, 0, TWO_PI);
    ctx.strokeStyle = PALETTE.rgba('mercuryFog', 0.48 * vis);
    ctx.lineWidth = 0.85 * dpr;
    ctx.stroke();

    // Stage 12: Silent 10px (5px CSS radius) 4-arc Darkroom Aperture Mark at top of lunar gauge
    if (st.archiveAperture) {
      var ap = st.archiveAperture;
      var apY = topY - 26 * dpr;
      ap.cssX = x / dpr;
      ap.cssY = apY / dpr;
      ap.x = ap.cssX / Math.max(1, viewW / dpr);
      ap.y = ap.cssY / Math.max(1, viewH / dpr);
      ap.radiusPx = 5;

      if (st.archiveUnlocked) {
        var apActive = !!(ap.hover || ap.holding || ap.progress > 0.01);
        var apR = (5.0 - 0.9 * (ap.progress || 0)) * dpr;
        var apAlpha = (apActive ? 0.84 : 0.30) * vis;
        var apRot = st.time * 0.14 + (ap.progress || 0) * Math.PI * 0.5;
        var gap = 0.24;

        ctx.strokeStyle = PALETTE.rgba(apActive ? 'boneParchment' : 'mercuryFog', apAlpha);
        ctx.lineWidth = (ap.holding ? 1.15 : 0.82) * dpr;
        for (var q = 0; q < 4; q++) {
          var a0 = apRot + q * (Math.PI * 0.5) + gap;
          var a1 = apRot + (q + 1) * (Math.PI * 0.5) - gap;
          ctx.beginPath();
          ctx.arc(x, apY, apR, a0, a1);
          ctx.stroke();
        }

        if (ap.progress > 0.005) {
          ctx.beginPath();
          ctx.arc(x, apY, (8.2 - 1.4 * ap.progress) * dpr, -Math.PI * 0.5, -Math.PI * 0.5 + TWO_PI * ap.progress);
          ctx.strokeStyle = PALETTE.rgba('boneParchment', 0.82 * vis);
          ctx.lineWidth = 1.05 * dpr;
          ctx.stroke();
        }
      }
    }

    // Hidden 12px (6px CSS radius) fate-memory reset ring at bottom of lunar gauge
    var ringY = botY + 26 * dpr;
    var ringR = 6.0 * dpr;
    var ring = st.resetRing;
    ring.cssX = x / dpr;
    ring.cssY = ringY / dpr;
    ring.x = ring.cssX / Math.max(1, viewW / dpr);
    ring.y = ring.cssY / Math.max(1, viewH / dpr);
    ring.radiusPx = 6;

    var ringVis = (ring.hover || ring.holding || ring.progress > 0.01) ? 0.82 : 0.24;
    ctx.beginPath();
    ctx.arc(x, ringY, ringR, 0, TWO_PI);
    ctx.fillStyle = PALETTE.rgba('abyss', 0.42 * vis);
    ctx.fill();
    ctx.lineWidth = (ring.holding ? 1.35 : 0.8) * dpr;
    ctx.strokeStyle = PALETTE.rgba(ring.holding ? 'arterialVein' : 'slateVeil', ringVis * vis);
    ctx.stroke();

    if (ring.progress > 0.005) {
      ctx.beginPath();
      ctx.arc(x, ringY, ringR + 3.0 * dpr, -Math.PI * 0.5, -Math.PI * 0.5 + TWO_PI * ring.progress);
      ctx.strokeStyle = PALETTE.rgba('mercuryFog', 0.78 * vis);
      ctx.lineWidth = 1.15 * dpr;
      ctx.stroke();
    }

    ctx.restore();
  }

  function renderExplorationConstellation(st, eyelidVis) {
    var guid = st.guidance;
    if (!guid || !guid.constellation || guid.constellation.length === 0) {
      return;
    }
    var list = guid.constellation;
    var dpr = viewDpr;
    var vis = (0.30 + 0.70 * eyelidVis) * (0.86 + 0.14 * st.breathValue);
    var x = Math.round(15 * dpr);
    var midY = viewH * 0.50;
    var spacing = 16 * dpr;
    var startY = midY - ((list.length - 1) * 0.5) * spacing;
    var dotR = 1.6 * dpr; // 3.2px CSS diameter

    ctx.save();
    for (var i = 0; i < list.length; i++) {
      var slot = list[i];
      var y = startY + i * spacing;

      if (slot.ripple > 0.01) {
        var prog = 1.0 - slot.ripple;
        var ripR = (2.5 + prog * 9.5) * dpr; // expands up to ~12px radius
        var ripAlpha = Math.sin(prog * Math.PI) * 0.55 * vis;
        ctx.beginPath();
        ctx.arc(x, y, ripR, 0, TWO_PI);
        ctx.strokeStyle = PALETTE.rgba('mercuryFog', ripAlpha);
        ctx.lineWidth = 0.85 * dpr;
        ctx.stroke();
      }

      if (slot.unlocked) {
        // Soft warm pale silver glow + solid core point
        var haloGrad = ctx.createRadialGradient(x, y, 0.2 * dpr, x, y, 5.2 * dpr);
        haloGrad.addColorStop(0.0, PALETTE.rgba('boneParchment', 0.48 * vis));
        haloGrad.addColorStop(0.55, PALETTE.rgba('mercuryFog', 0.18 * vis));
        haloGrad.addColorStop(1.0, PALETTE.rgba('abyss', 0));
        ctx.fillStyle = haloGrad;
        ctx.beginPath();
        ctx.arc(x, y, 5.2 * dpr, 0, TWO_PI);
        ctx.fill();

        ctx.beginPath();
        ctx.arc(x, y, dotR, 0, TWO_PI);
        ctx.fillStyle = PALETTE.rgba('boneParchment', 0.84 * vis);
        ctx.fill();
      } else {
        // Restrained pale hollow micro-ring (alpha 0.18)
        ctx.beginPath();
        ctx.arc(x, y, dotR, 0, TWO_PI);
        ctx.strokeStyle = PALETTE.rgba('boneParchment', 0.18 * vis);
        ctx.lineWidth = 0.75 * dpr;
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function renderPhospheneMandala(st, phos) {
    if (phos <= 0.01) {
      return;
    }
    var w = viewW;
    var h = viewH;
    var cx = w * 0.5;
    var cy = h * 0.5;
    var maxR = Math.min(w, h) * 0.44;
    var t = st.time;
    var pulse = 0.75 + 0.25 * st.heartbeatGlow;

    ctx.save();
    ctx.translate(cx, cy);

    // Concentric ocular pressure interference rings
    for (var r = 1; r <= 7; r++) {
      var frac = r / 7;
      var rad = maxR * frac * (0.94 + 0.06 * Math.sin(t * 0.85 - r));
      ctx.beginPath();
      ctx.arc(0, 0, rad, 0, TWO_PI);
      ctx.lineWidth = (1.1 + 0.5 * (1 - frac)) * viewDpr;
      ctx.strokeStyle = PALETTE.rgba(r % 2 === 0 ? 'arterialVein' : 'rustOchre', 0.20 * phos * pulse * (1.1 - frac * 0.6));
      ctx.stroke();
    }

    // Counter-rotating 8-petal and 12-petal phosphene lotus geometry
    for (var layer = 0; layer < 2; layer++) {
      var petals = layer === 0 ? 8 : 12;
      var rot = t * (layer === 0 ? 0.14 : -0.11);
      var petalR = maxR * (layer === 0 ? 0.64 : 0.42);
      ctx.save();
      ctx.rotate(rot);
      for (var p = 0; p < petals; p++) {
        var ang = (p / petals) * TWO_PI;
        ctx.save();
        ctx.rotate(ang);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(petalR * 0.36, -petalR * 0.26, petalR, 0);
        ctx.quadraticCurveTo(petalR * 0.36, petalR * 0.26, 0, 0);
        ctx.strokeStyle = PALETTE.rgba(layer === 0 ? 'clotCrimson' : 'boneParchment', (layer === 0 ? 0.34 : 0.14) * phos * pulse);
        ctx.lineWidth = 0.95 * viewDpr;
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  function renderJellyfishDreamVeil(st, veilAlpha) {
    if (veilAlpha <= 0.01) {
      return;
    }
    var w = viewW;
    var h = viewH;
    var dpr = viewDpr;
    var t = st.time;
    var breath = st.breathValue;

    // Slow drifting inverted dream-jellyfish silhouette
    var jx = w * (0.50 + 0.11 * Math.sin(t * 0.19));
    var jy = h * (0.44 + 0.07 * Math.cos(t * 0.23));
    var bellW = Math.min(w, h) * (0.24 + 0.035 * breath);
    var bellH = bellW * (0.58 - 0.08 * breath);

    ctx.save();
    ctx.translate(jx, jy);
    ctx.rotate(Math.sin(t * 0.17) * 0.14 + st.cameraRoll * 0.12);

    // Multi-layered translucent silk bell
    for (var s = 0; s < 3; s++) {
      var scale = 1.0 - s * 0.16;
      ctx.beginPath();
      ctx.moveTo(-bellW * scale, 0);
      ctx.bezierCurveTo(
        -bellW * 0.72 * scale, -bellH * 1.32 * scale,
        bellW * 0.72 * scale, -bellH * 1.32 * scale,
        bellW * scale, 0
      );
      ctx.quadraticCurveTo(0, bellH * 0.22 * scale, -bellW * scale, 0);
      ctx.fillStyle = PALETTE.rgba(s === 0 ? 'mercuryFog' : 'boneParchment', (0.065 - s * 0.012) * veilAlpha);
      ctx.fill();
      ctx.lineWidth = (1.1 - s * 0.22) * dpr;
      ctx.strokeStyle = PALETTE.rgba('boneParchment', (0.26 - s * 0.05) * veilAlpha);
      ctx.stroke();
    }

    // 16 long undulating silk veil tentacles
    for (var k = 0; k < 16; k++) {
      var u = (k / 15) * 2 - 1;
      var rootX = u * bellW * 0.84;
      var rootY = Math.abs(u) * bellH * 0.06;
      var len = bellH * (2.6 + 1.15 * Math.sin(k * 1.9 + 0.7));
      var swayA = Math.sin(t * 0.72 + k * 0.65) * bellW * 0.24;
      var swayB = Math.cos(t * 0.56 + k * 0.85) * bellW * 0.34;

      ctx.beginPath();
      ctx.moveTo(rootX, rootY);
      ctx.bezierCurveTo(
        rootX + swayA * 0.5, rootY + len * 0.34,
        rootX + swayB, rootY + len * 0.68,
        rootX + swayA * 1.15, rootY + len
      );
      ctx.strokeStyle = PALETTE.rgba(k % 3 === 0 ? 'mercuryFog' : 'boneParchment', (0.16 + 0.08 * (1 - Math.abs(u))) * veilAlpha);
      ctx.lineWidth = (0.85 + 0.4 * (1 - Math.abs(u))) * dpr;
      ctx.stroke();
    }

    ctx.restore();
  }

  function renderDustParticles(dustWeight) {
    var dw = dustWeight === undefined ? 1.0 : MATH.clamp01(dustWeight);
    if (dw <= 0.02) {
      return;
    }
    var w = viewW;
    var h = viewH;
    var dpr = viewDpr;
    ctx.save();
    for (var i = 0; i < MAX_DUST; i++) {
      var life = dLife[i];
      if (life <= 0) {
        continue;
      }
      var frac = MATH.clamp01(life / Math.max(0.01, dMaxLife[i])) * dw;
      var px = dX[i] * w;
      var py = dY[i] * h;
      var r = dSize[i] * dpr * (0.6 + 0.4 * frac);
      ctx.beginPath();
      ctx.arc(px, py, r, 0, TWO_PI);
      if (dKind[i] === 1) {
        ctx.fillStyle = PALETTE.rgba('drownedTeal', 0.48 * frac);
        ctx.fill();
        ctx.strokeStyle = PALETTE.rgba('mercuryFog', 0.55 * frac);
        ctx.lineWidth = 0.7 * dpr;
        ctx.stroke();
      } else if (dKind[i] === 2) {
        ctx.fillStyle = PALETTE.rgba('mercuryFog', 0.36 * frac);
        ctx.fill();
        ctx.strokeStyle = PALETTE.rgba('boneParchment', 0.24 * frac);
        ctx.lineWidth = 0.55 * dpr;
        ctx.stroke();
      } else {
        ctx.fillStyle = PALETTE.rgba(i % 3 === 0 ? 'slateVeil' : 'abyss', 0.68 * frac);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  function palmWarmAmberRgba(alpha, purkinje, bodyWarmth) {
    var warmLife = MATH.smoothstep(0.12, 0.42, MATH.clamp01(bodyWarmth));
    var purk = MATH.clamp01(purkinje) * 0.85;
    var desat = 1.0 - warmLife * (1.0 - purk * 0.78);
    // #9C7863 (156, 120, 99) -> Purkinje dead ash (112, 126, 136)
    var r = Math.round(MATH.lerp(156, 112, desat));
    var g = Math.round(MATH.lerp(120, 126, desat));
    var b = Math.round(MATH.lerp(99, 136, desat));
    return 'rgba(' + r + ',' + g + ',' + b + ',' + MATH.clamp(alpha, 0, 0.26) + ')';
  }

  function renderViscousPupilCursor(st, eyelidVis) {
    var alpha = cursorAlpha * (0.34 + 0.66 * eyelidVis);
    if (alpha <= 0.02) {
      return;
    }

    var dpr = viewDpr;
    var dop = st.doppelganger;
    var touchVib = (dop && dop.touchBurst > 0.02)
      ? Math.sin(st.time * 26.0) * (1.4 + 1.8 * st.heartbeatPulse) * dop.touchBurst * dpr
      : 0;
    var som = st.somaticCursor;
    var sxNorm = som ? som.x : st.pointer.x;
    var syNorm = som ? som.y : st.pointer.y;
    var x = sxNorm * viewW + touchVib * 0.4;
    var y = syNorm * viewH + touchVib;
    var psy = st.psyche || EMPTY_OBJ;
    var ix = (typeof psy.intentX === 'number' ? psy.intentX : st.pointer.rawX) * viewW;
    var iy = (typeof psy.intentY === 'number' ? psy.intentY : st.pointer.rawY) * viewH;
    var tx = cursorTailX * viewW;
    var ty = cursorTailY * viewH;

    var dx = x - tx;
    var dy = y - ty;
    var dist = Math.sqrt(dx * dx + dy * dy);
    var angle = Math.atan2(dy, dx);
    var stretch = cursorStretch;
    var squeeze = 1.0 / Math.sqrt(stretch);
    var press = st.pointer.down ? 1.0 : 0.0;
    var relicHover = st.hoverTarget === 'relic' || (st.tactile && st.tactile.relicDragActive);
    var relicTension = st.tactile ? (st.tactile.relicTension || 0) : 0;
    var madness = MATH.clamp01(st.madness);
    var baseR = (9.5 + 1.4 * st.heartbeatGlow - 1.6 * press + (relicHover ? 1.8 : 0)) * dpr;
    var curMorph = (st.guidance && st.guidance.cursor) ? st.guidance.cursor : null;
    var t = st.time || 0;
    var vTension = MATH.clamp01(st.volitionalTension || 0);
    var palmWarmInt = MATH.clamp01(st.palmWarmthIntensity || 0);
    var palmFrostInt = MATH.clamp01(psy.palmFrostIntensity || 0);
    var bodyWarmth = typeof st.bodyWarmth === 'number' ? st.bodyWarmth : 1.0;
    var purk = MATH.clamp01(st.purkinjeFactor || 0);

    ctx.save();

    // Stage 14: Phantom Palm Warmth (#9C7863 <= 0.26) or Hypothermia Cold Frost Halo around somatic palm
    if (palmWarmInt > 0.02) {
      var wAnchorX = (typeof psy.palmWarmthX === 'number' ? psy.palmWarmthX : sxNorm) * viewW;
      var wAnchorY = (typeof psy.palmWarmthY === 'number' ? psy.palmWarmthY : syNorm) * viewH;
      var wR = (28 + 16 * palmWarmInt) * dpr;
      var wGrad = ctx.createRadialGradient(wAnchorX, wAnchorY, wR * 0.28, wAnchorX, wAnchorY, wR);
      wGrad.addColorStop(0.0, palmWarmAmberRgba(0.11 * palmWarmInt * alpha, purk, bodyWarmth));
      wGrad.addColorStop(0.62, palmWarmAmberRgba(0.24 * palmWarmInt * alpha, purk, bodyWarmth));
      wGrad.addColorStop(1.0, PALETTE.rgba('abyss', 0));
      ctx.fillStyle = wGrad;
      ctx.beginPath();
      ctx.arc(wAnchorX, wAnchorY, wR, 0, TWO_PI);
      ctx.fill();
    } else if (palmFrostInt > 0.02) {
      var fAnchorX = (typeof psy.palmWarmthX === 'number' ? psy.palmWarmthX : sxNorm) * viewW;
      var fAnchorY = (typeof psy.palmWarmthY === 'number' ? psy.palmWarmthY : syNorm) * viewH;
      var fR = (24 + 12 * palmFrostInt) * dpr;
      ctx.strokeStyle = PALETTE.rgba('drownedTeal', 0.34 * palmFrostInt * alpha);
      ctx.lineWidth = 1.05 * dpr;
      for (var fr = 0; fr < 5; fr++) {
        var fAng = fr * (TWO_PI / 5) + Math.sin(t * 0.3 + fr) * 0.08;
        ctx.beginPath();
        ctx.arc(fAnchorX, fAnchorY, fR + (fr % 2) * 3.5 * dpr, fAng, fAng + 0.65);
        ctx.stroke();
      }
    }

    // Stage 14: Volitional Filament & Bloodless Intent Ring (Psychomotor Retardation Decoupling)
    var intentDx = ix - x;
    var intentDy = iy - y;
    var intentDist = Math.sqrt(intentDx * intentDx + intentDy * intentDy);
    if (intentDist > 3.5 * dpr) {
      var iNx = -intentDy / intentDist;
      var iNy = intentDx / intentDist;
      var filSegs = 16;
      var vibAmp = (0.35 + 2.55 * vTension * vTension) * dpr;
      var filWidth = MATH.lerp(1.05, 0.38, vTension) * dpr;
      var filAlpha = MATH.clamp01(0.22 + 0.56 * vTension) * alpha;

      ctx.beginPath();
      for (var fs = 0; fs <= filSegs; fs++) {
        var fu = fs / filSegs;
        var fWin = Math.sin(fu * Math.PI);
        var fTremor = (Math.sin(t * 34.0 + fu * 18.0) * 0.62 + Math.sin(t * 59.0 - fu * 27.0) * 0.38) * vibAmp * fWin;
        var fpx = x + intentDx * fu + iNx * fTremor;
        var fpy = y + intentDy * fu + iNy * fTremor;
        if (fs === 0) {
          ctx.moveTo(fpx, fpy);
        } else {
          ctx.lineTo(fpx, fpy);
        }
      }
      ctx.strokeStyle = PALETTE.rgba('boneParchment', filAlpha);
      ctx.lineWidth = filWidth;
      ctx.stroke();
    }

    // Intent Ring: 0.6px ultra-thin bloodless pale ring tracking raw mental will with zero lag
    var intentR = (5.4 + 0.6 * st.heartbeatPulse - 0.8 * press) * dpr;
    ctx.beginPath();
    ctx.arc(ix, iy, intentR, 0, TWO_PI);
    ctx.strokeStyle = PALETTE.rgba('boneParchment', (0.32 + 0.34 * vTension) * alpha);
    ctx.lineWidth = 0.6 * dpr;
    ctx.stroke();

    // Mechanism 1A: Fog-wipe defocused warm palm halo + wet silver trailing edge
    if (curMorph && curMorph.fogHalo > 0.02) {
      var fh = curMorph.fogHalo;
      var ft = curMorph.fogTrailGlow || 0;
      var haloR = (24 + 14 * fh + 6 * ft) * dpr;
      var palmGrad = ctx.createRadialGradient(x, y, baseR * 0.4, x, y, haloR);
      palmGrad.addColorStop(0.0, PALETTE.rgba('boneParchment', (0.14 + 0.10 * ft) * fh * alpha));
      palmGrad.addColorStop(0.55, PALETTE.rgba('mercuryFog', 0.09 * fh * alpha));
      palmGrad.addColorStop(1.0, PALETTE.rgba('abyss', 0));
      ctx.fillStyle = palmGrad;
      ctx.beginPath();
      ctx.arc(x, y, haloR, 0, TWO_PI);
      ctx.fill();

      if (ft > 0.04 && dist > 2.0 * dpr) {
        ctx.beginPath();
        ctx.arc(x, y, haloR * 0.74, angle - Math.PI * 0.45, angle + Math.PI * 0.45);
        ctx.strokeStyle = PALETTE.rgba('boneParchment', 0.34 * ft * alpha);
        ctx.lineWidth = 1.15 * dpr;
        ctx.stroke();
      }
    }

    // Mechanism 1B: Pre-grab magnetic silver tether to nearby sinking memory relic (< 0.14)
    if (curMorph && curMorph.relicTether > 0.02 && !(st.tactile && st.tactile.relicDragActive)) {
      var rt = curMorph.relicTether;
      var rtx = curMorph.relicTargetX * viewW;
      var rty = curMorph.relicTargetY * viewH;
      var breathe = 0.55 + 0.45 * Math.sin(t * 3.1);
      var rMidX = (x + rtx) * 0.5 + Math.sin(t * 2.4) * 5.0 * dpr;
      var rMidY = (y + rty) * 0.5 + 7.5 * dpr;

      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(rMidX, rMidY, rtx, rty);
      ctx.strokeStyle = PALETTE.rgba('mercuryFog', 0.42 * rt * breathe * alpha);
      ctx.lineWidth = 0.85 * dpr;
      ctx.stroke();

      var bU = MATH.fract(t * 0.45);
      var bInv = 1.0 - bU;
      var bx = bInv * bInv * x + 2 * bInv * bU * rMidX + bU * bU * rtx;
      var by = bInv * bInv * y + 2 * bInv * bU * rMidY + bU * bU * rty;
      ctx.beginPath();
      ctx.arc(bx, by, 1.3 * dpr, 0, TWO_PI);
      ctx.fillStyle = PALETTE.rgba('boneParchment', 0.62 * rt * breathe * alpha);
      ctx.fill();
    }

    // Mechanism 1C: Underwater string proximity water-attraction arcs (< 0.05)
    if (curMorph && curMorph.stringNear > 0.02) {
      var sn = curMorph.stringNear;
      var spx = curMorph.stringPointX * viewW;
      var spy = curMorph.stringPointY * viewH;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo((x + spx) * 0.5, (y + spy) * 0.5 + Math.sin(t * 7.0) * 2.5 * dpr, spx, spy);
      ctx.strokeStyle = PALETTE.rgba('boneParchment', 0.34 * sn * alpha);
      ctx.lineWidth = 0.8 * dpr;
      ctx.stroke();
    }

    // Mechanism 1D: Eyelid tension outward arcs (when eyelids low) + 6 trembling viscous filaments (when prying)
    if (curMorph && curMorph.eyelidHint > 0.02) {
      var eh = curMorph.eyelidHint;
      var hintR = baseR + (6.5 + 1.8 * Math.sin(t * 2.4)) * dpr;
      ctx.strokeStyle = PALETTE.rgba('boneParchment', 0.28 * eh * alpha);
      ctx.lineWidth = 0.85 * dpr;
      ctx.beginPath();
      ctx.arc(x, y, hintR, -Math.PI * 0.72, -Math.PI * 0.28);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, hintR, Math.PI * 0.28, Math.PI * 0.72);
      ctx.stroke();
    }

    if (curMorph && curMorph.eyelidPull > 0.02) {
      var ep = curMorph.eyelidPull;
      var ptrNx = x / Math.max(1, viewW);
      var ptrNy = y / Math.max(1, viewH);
      for (var fi = 0; fi < 6; fi++) {
        var isUp = fi < 3;
        var lane = (fi % 3) - 1;
        var anchorNx = MATH.clamp(ptrNx + lane * 0.036, 0.08, 0.92);
        var anchorNy = evalEyelidEdgeNormY(anchorNx, st.eyelidOpen, isUp);
        var ax = anchorNx * viewW;
        var ay = anchorNy * viewH;
        var midFx = (x + ax) * 0.5 + Math.sin(t * 22.0 + fi * 1.9) * 2.6 * dpr * ep;
        var midFy = (y + ay) * 0.5;

        ctx.beginPath();
        ctx.moveTo(x + lane * 2.5 * dpr, y);
        ctx.quadraticCurveTo(midFx, midFy, ax, ay);
        var bloodStrand = ep > 0.24 || (st.eyelidBloodshot || 0) > 0.54;
        ctx.strokeStyle = PALETTE.rgba(
          bloodStrand ? (fi % 2 === 0 ? 'arterialVein' : 'clotCrimson') : (fi % 2 === 0 ? 'boneParchment' : 'mercuryFog'),
          (0.36 + 0.42 * ep) * alpha
        );
        ctx.lineWidth = (0.78 + 0.34 * ep) * dpr;
        ctx.stroke();

        // Tiny glistening arterial blood-tinged droplet sliding along each trembling filament
        var dropU = MATH.fract(0.28 + fi * 0.23 + t * (isUp ? 0.28 : -0.28));
        var dInv = 1.0 - dropU;
        var dxF = dInv * dInv * (x + lane * 2.5 * dpr) + 2 * dInv * dropU * midFx + dropU * dropU * ax;
        var dyF = dInv * dInv * y + 2 * dInv * dropU * midFy + dropU * dropU * ay;
        ctx.beginPath();
        ctx.arc(dxF, dyF, (1.2 + 0.25 * ep) * dpr, 0, TWO_PI);
        ctx.fillStyle = PALETTE.rgba(bloodStrand ? 'arterialVein' : 'boneParchment', (0.64 + 0.22 * ep) * alpha);
        ctx.fill();
      }
    }

    // Subtle viscous liquid thread connecting trailing droplet to cursor membrane
    if (dist > 3.0 * dpr) {
      var clampedDist = Math.min(dist, 42 * dpr);
      var ux = dx / dist;
      var uy = dy / dist;
      var tailPx = x - ux * clampedDist;
      var tailPy = y - uy * clampedDist;

      ctx.beginPath();
      ctx.moveTo(tailPx, tailPy);
      ctx.lineTo(x, y);
      ctx.strokeStyle = PALETTE.rgba('mercuryFog', 0.22 * alpha);
      ctx.lineWidth = 1.0 * dpr;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(tailPx, tailPy, 2.0 * dpr, 0, TWO_PI);
      ctx.fillStyle = PALETTE.rgba('drownedTeal', 0.45 * alpha);
      ctx.fill();
    }

    // Outer translucent mercury-droplet membrane deformed along viscous drift or Layer 4 seam pull
    var seamPull = curMorph ? (curMorph.seamPull || 0) : 0;
    var finalAngle = seamPull > 0.05 ? MATH.lerp(angle, curMorph.seamAngle || 0, seamPull * 0.65) : angle;
    var finalStretch = stretch + seamPull * 0.24;
    var finalSqueeze = 1.0 / Math.sqrt(finalStretch);

    ctx.translate(x, y);
    ctx.rotate(finalAngle);
    ctx.scale(finalStretch, finalSqueeze);

    ctx.beginPath();
    ctx.arc(0, 0, baseR, 0, TWO_PI);
    ctx.fillStyle = PALETTE.rgba('abyss', 0.26 * alpha);
    ctx.fill();
    ctx.lineWidth = (relicHover ? 1.15 : 0.9) * dpr;
    ctx.strokeStyle = PALETTE.rgba(
      relicHover ? 'boneParchment' : (press > 0.5 ? 'arterialVein' : 'mercuryFog'),
      (0.36 + 0.22 * press + (relicHover ? 0.24 : 0) + 0.14 * relicTension) * alpha
    );
    ctx.stroke();

    // Inner blood-crimson ghost-iris ring
    ctx.beginPath();
    ctx.arc(0, 0, baseR * 0.56, 0, TWO_PI);
    ctx.lineWidth = 0.78 * dpr;
    ctx.strokeStyle = PALETTE.rgba(
      press > 0.42 ? 'arterialVein' : ((madness > 0.32 || (st.eyelidBloodshot || 0) > 0.56) ? 'clotCrimson' : 'slateVeil'),
      (0.48 + 0.30 * Math.max(madness, press)) * alpha
    );
    ctx.stroke();

    // Restrained blind-pupil pinprick core (or concentric knock-dwell micro-dot)
    var knockDwell = curMorph ? (curMorph.knockDwell || 0) : 0;
    if (knockDwell > 0.04) {
      var pulseDwell = MATH.fract(t * 0.72);
      ctx.beginPath();
      ctx.arc(0, 0, (2.2 + pulseDwell * 4.8) * dpr, 0, TWO_PI);
      ctx.strokeStyle = PALETTE.rgba('boneParchment', (1.0 - pulseDwell) * 0.45 * knockDwell * alpha);
      ctx.lineWidth = 0.75 * dpr;
      ctx.stroke();
    }
    var pupilR = (1.75 + 0.65 * st.heartbeatPulse + 0.55 * press + 0.4 * knockDwell) * dpr;
    ctx.beginPath();
    ctx.arc(0, 0, pupilR, 0, TWO_PI);
    ctx.fillStyle = PALETTE.rgba(press > 0.5 ? 'boneParchment' : 'mercuryFog', 0.68 * alpha);
    ctx.fill();

    ctx.restore();

    // Stage 12: Darkroom Ground-Glass Converging Focusing Crosshairs when hovering/holding Archive Aperture
    if (st.archiveUnlocked && st.archiveAperture && (st.archiveAperture.hover || st.archiveAperture.holding || st.archiveAperture.progress > 0.01)) {
      var apProg = MATH.clamp01(st.archiveAperture.progress || 0);
      var focusGap = MATH.lerp(9.5, 2.6, apProg) * dpr;
      var focusOuter = MATH.lerp(20.0, 10.5, apProg) * dpr;
      var focusAlpha = (0.52 + 0.42 * apProg) * alpha;
      ctx.save();
      ctx.strokeStyle = PALETTE.rgba('boneParchment', focusAlpha);
      ctx.lineWidth = 0.78 * dpr;
      ctx.beginPath();
      ctx.moveTo(x - focusOuter, y);
      ctx.lineTo(x - focusGap, y);
      ctx.moveTo(x + focusGap, y);
      ctx.lineTo(x + focusOuter, y);
      ctx.moveTo(x, y - focusOuter);
      ctx.lineTo(x, y - focusGap);
      ctx.moveTo(x, y + focusGap);
      ctx.lineTo(x, y + focusOuter);
      ctx.stroke();
      ctx.restore();
    }
  }

  function renderAudioMuteFilament(st, eyelidVis) {
    var aud = st.audio;
    if (!aud) {
      return;
    }
    var dpr = viewDpr;
    var cssW = Math.max(1, viewW / dpr);
    var cssH = Math.max(1, viewH / dpr);
    var wireLenCss = 34;
    var centerCssX = cssW - 36;
    var centerCssY = cssH - 28;

    aud.wireCssX = centerCssX;
    aud.wireCssY = centerCssY;
    aud.wireX = MATH.clamp01(centerCssX / cssW);
    aud.wireY = MATH.clamp01(centerCssY / cssH);
    aud.wireLengthPx = wireLenCss;

    var cx = centerCssX * dpr;
    var cy = centerCssY * dpr;
    var halfLen = (wireLenCss * 0.5) * dpr;
    var x0 = cx - halfLen;
    var amp = MATH.clamp01(audioWireAmp);
    var hoverBoost = aud.wireHover ? 1.0 : 0.0;
    var vis = (0.34 + 0.66 * eyelidVis) * (0.68 + 0.32 * hoverBoost);
    var madness = MATH.clamp01(st.madness || 0);
    var t = st.time || 0;

    if (amp > 0.004 && SOMNUS.audioEngine && typeof SOMNUS.audioEngine.getWaveformData === 'function') {
      SOMNUS.audioEngine.getWaveformData(audioWaveBuf);
    }

    var segments = 22;
    var bufLen = audioWaveBuf.length;
    var maxDisp = 8.5 * dpr;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Subtle secondary underwater harmonic echo filament when sounding
    if (amp > 0.02) {
      ctx.beginPath();
      for (var e = 0; e <= segments; e++) {
        var ue = e / segments;
        var winE = Math.sin(ue * Math.PI);
        var idxE = Math.min(bufLen - 1, Math.floor(ue * (bufLen - 1)));
        var rawE = (audioWaveBuf[idxE] - 128) / 128;
        var shimmerE = Math.sin(t * 3.4 - ue * 8.5) * 0.14;
        var dyE = MATH.clamp((rawE * 13.0 + shimmerE * 4.5) * winE * amp * dpr, -maxDisp, maxDisp);
        var pxE = x0 + ue * (halfLen * 2);
        var pyE = cy - dyE * 0.62;
        if (e === 0) {
          ctx.moveTo(pxE, pyE);
        } else {
          ctx.lineTo(pxE, pyE);
        }
      }
      ctx.strokeStyle = PALETTE.rgba(madness > 0.55 ? 'clotCrimson' : 'drownedTeal', 0.42 * amp * vis);
      ctx.lineWidth = 1.65 * dpr;
      ctx.stroke();
    }

    // Primary 34px underwater silk mute filament (vibrates with AnalyserNode, straightens smoothly on mute)
    ctx.beginPath();
    for (var k = 0; k <= segments; k++) {
      var u = k / segments;
      var win = Math.sin(u * Math.PI);
      var dy = 0;
      if (amp > 0.002) {
        var idx = Math.min(bufLen - 1, Math.floor(u * (bufLen - 1)));
        var waveDev = (audioWaveBuf[idx] - 128) / 128;
        var liveBreath = Math.sin(t * 4.4 + u * 9.4) * 0.12 + Math.sin(t * 7.6 - u * 13.2) * 0.07;
        dy = MATH.clamp((waveDev * 17.5 + liveBreath * 6.5) * win * amp * dpr, -maxDisp, maxDisp);
      }
      var px = x0 + u * (halfLen * 2);
      var py = cy + dy;
      if (k === 0) {
        ctx.moveTo(px, py);
      } else {
        ctx.lineTo(px, py);
      }
    }

    var strokeKey = 'slateVeil';
    if (amp > 0.15) {
      strokeKey = (st.falseAwakening && st.falseAwakening.active) || madness > 0.68 ? 'boneParchment' : 'mercuryFog';
    } else if (hoverBoost > 0.5) {
      strokeKey = 'mercuryFog';
    }
    ctx.strokeStyle = PALETTE.rgba(strokeKey, (amp > 0.15 ? 0.72 : (0.34 + 0.24 * hoverBoost)) * vis);
    ctx.lineWidth = (amp > 0.15 ? 1.15 : 0.90) * dpr;
    ctx.stroke();

    // Two tiny submerged dew-node anchors pinning the exact 34px thread
    var nodeR = (1.15 + 0.35 * hoverBoost) * dpr;
    var nodeKey = amp > 0.15 ? 'boneParchment' : (hoverBoost > 0.5 ? 'mercuryFog' : 'slateVeil');
    ctx.fillStyle = PALETTE.rgba(nodeKey, (amp > 0.15 ? 0.62 : 0.36) * vis);
    ctx.beginPath();
    ctx.arc(x0, cy, nodeR, 0, TWO_PI);
    ctx.arc(x0 + halfLen * 2, cy, nodeR, 0, TWO_PI);
    ctx.fill();

    ctx.restore();
  }

  function renderDoppelgangerEcho(st, eyelidVis) {
    var dop = st.doppelganger;
    if (!dop || eyelidVis <= 0.03) {
      return;
    }

    var dpr = viewDpr;
    var t = st.time || 0;

    // 1. 3-second slowly dissolving pale mercury autonomous trail (when autonomy > 0.5 & user still, or receding)
    if (dopTrailCount > 1) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      var startIdx = (dopTrailHead - dopTrailCount + DOP_TRAIL_MAX) % DOP_TRAIL_MAX;
      var prevValid = false;
      var px0 = 0;
      var py0 = 0;

      for (var k = 0; k < dopTrailCount; k++) {
        var idx = (startIdx + k) % DOP_TRAIL_MAX;
        var age = t - dopTrailBirth[idx];
        if (age < 0 || age > DOP_TRAIL_TTL) {
          prevValid = false;
          continue;
        }
        var px1 = dopTrailX[idx] * viewW;
        var py1 = dopTrailY[idx] * viewH;
        if (prevValid) {
          var segDx = px1 - px0;
          var segDy = py1 - py0;
          var segDist2 = segDx * segDx + segDy * segDy;
          if (segDist2 < (90 * dpr) * (90 * dpr)) {
            var life = 1.0 - MATH.smootherstep(0, DOP_TRAIL_TTL, age);
            var segAlpha = life * life * 0.34 * eyelidVis;
            ctx.beginPath();
            ctx.moveTo(px0, py0);
            ctx.lineTo(px1, py1);
            ctx.strokeStyle = PALETTE.rgba('mercuryFog', segAlpha);
            ctx.lineWidth = (0.65 + 0.72 * life) * dpr;
            ctx.stroke();
          }
        }
        px0 = px1;
        py0 = py1;
        prevValid = true;
      }
      ctx.restore();
    }

    if (dop.opacity <= 0.015) {
      return;
    }

    var alpha = dop.opacity * (0.38 + 0.62 * eyelidVis);
    var burst = dop.touchBurst || 0;
    var charge = dop.touchCharge || 0;
    var vib = burst > 0.02 ? Math.sin(t * 26.0 + 0.6) * (1.4 + 1.8 * st.heartbeatPulse) * burst * dpr : 0;

    var gx = dop.x * viewW - vib * 0.4;
    var gy = dop.y * viewH + vib;
    var tx = dopTailX * viewW;
    var ty = dopTailY * viewH;

    var dx = gx - tx;
    var dy = gy - ty;
    var dist = Math.sqrt(dx * dx + dy * dy);
    var angle = Math.atan2(dy, dx);
    var stretch = dopStretch;
    var squeeze = 1.0 / Math.sqrt(stretch);
    var baseR = (9.5 + 1.4 * st.heartbeatGlow + 1.2 * burst) * dpr;

    ctx.save();

    // 2. Seam Touch magnetic meniscus thread during charging or burst
    if ((charge > 0.02 || burst > 0.02) && st.pointer.active) {
      var uxPx = st.pointer.x * viewW;
      var uyPx = st.pointer.y * viewH;
      var seamPx = (st.seamX || 0.5) * viewW;
      var midY = (uyPx + gy) * 0.5;
      var linkStrength = Math.max(charge, burst);

      ctx.beginPath();
      ctx.moveTo(uxPx, uyPx);
      ctx.quadraticCurveTo(seamPx, midY + Math.sin(t * 18.0) * 3.0 * dpr * linkStrength, gx, gy);
      ctx.strokeStyle = PALETTE.rgba('boneParchment', (0.18 + 0.46 * linkStrength) * eyelidVis);
      ctx.lineWidth = (0.75 + 0.85 * burst) * dpr;
      ctx.stroke();

      // Restrained cold pearlescent meniscus crescent bloom at contact point
      if (burst > 0.02) {
        var ringR = (10.0 + (1.0 - burst) * 26.0) * dpr;
        ctx.beginPath();
        ctx.arc(seamPx, midY, ringR, 0, TWO_PI);
        ctx.strokeStyle = PALETTE.rgba('mercuryFog', 0.36 * burst * eyelidVis);
        ctx.lineWidth = 0.95 * dpr;
        ctx.stroke();
      }
    }

    // 3. Mirrored bloodless mercury trailing droplet thread
    if (dist > 2.5 * dpr) {
      var clampedDist = Math.min(dist, 42 * dpr);
      var ux = dx / dist;
      var uy = dy / dist;
      var tailPx = gx - ux * clampedDist;
      var tailPy = gy - uy * clampedDist;

      ctx.beginPath();
      ctx.moveTo(tailPx, tailPy);
      ctx.lineTo(gx, gy);
      ctx.strokeStyle = PALETTE.rgba('mercuryFog', 0.24 * alpha);
      ctx.lineWidth = 0.92 * dpr;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(tailPx, tailPy, 1.9 * dpr, 0, TWO_PI);
      ctx.fillStyle = PALETTE.rgba('mercuryFog', 0.34 * alpha);
      ctx.fill();
    }

    // 4. Frosted-glass defocused ghost double-vision halo rings
    var wobbleX = Math.cos(t * 1.7) * 1.9 * dpr;
    var wobbleY = Math.sin(t * 1.3) * 1.6 * dpr;
    ctx.beginPath();
    ctx.arc(gx + wobbleX, gy + wobbleY, baseR * 1.38, 0, TWO_PI);
    ctx.strokeStyle = PALETTE.rgba('mercuryFog', (0.14 + 0.16 * burst) * alpha);
    ctx.lineWidth = 1.6 * dpr;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(gx - wobbleX * 0.8, gy - wobbleY * 0.8, baseR * 1.16, 0, TWO_PI);
    ctx.strokeStyle = PALETTE.rgba('drownedTeal', (0.22 + 0.14 * charge) * alpha);
    ctx.lineWidth = 1.2 * dpr;
    ctx.stroke();

    // 5. Horizontally mirrored bloodless pearl-silver viscous pupil membrane
    ctx.translate(gx, gy);
    ctx.scale(-1, 1);
    ctx.rotate(-angle);
    ctx.scale(stretch, squeeze);

    ctx.beginPath();
    ctx.arc(0, 0, baseR, 0, TWO_PI);
    ctx.fillStyle = PALETTE.rgba('drownedTeal', 0.24 * alpha);
    ctx.fill();
    ctx.lineWidth = 0.9 * dpr;
    ctx.strokeStyle = PALETTE.rgba('mercuryFog', (0.48 + 0.28 * Math.max(charge, burst)) * alpha);
    ctx.stroke();

    // Inner bloodless pale-silver ghost iris ring
    ctx.beginPath();
    ctx.arc(0, 0, baseR * 0.56, 0, TWO_PI);
    ctx.lineWidth = 0.72 * dpr;
    ctx.strokeStyle = PALETTE.rgba('boneParchment', (0.28 + 0.28 * burst) * alpha);
    ctx.stroke();

    // Hollow pale-silver blind-pupil pinprick core
    var pupilR = (1.65 + 0.55 * st.heartbeatPulse + 0.65 * burst) * dpr;
    ctx.beginPath();
    ctx.arc(0, 0, pupilR, 0, TWO_PI);
    ctx.fillStyle = PALETTE.rgba('boneParchment', (0.58 + 0.28 * burst) * alpha);
    ctx.fill();

    ctx.restore();
  }

  function renderBreathBurstBubbles(st, eyelidVis) {
    var bursts = st.breathBursts;
    if (!bursts || bursts.length === 0 || eyelidVis <= 0.04) {
      return;
    }
    var w = canvas.width;
    var h = canvas.height;
    var dpr = viewDpr;
    var submersion = st.submersionLevel || 0;
    if (submersion <= 0.04) {
      return;
    }

    ctx.save();
    for (var i = 0; i < bursts.length; i++) {
      var b = bursts[i];
      var lifeT = b.maxLife > 0 ? (b.life / b.maxLife) : 1;
      var fade = Math.sin(MATH.clamp01(lifeT) * Math.PI);
      var a = b.alpha * fade * eyelidVis;
      if (a <= 0.01) {
        continue;
      }
      var bx = b.x * w;
      var by = b.y * h;
      var br = b.radius * dpr * (0.85 + 0.30 * lifeT);

      // Out-of-focus translucent bubble body
      var grad = ctx.createRadialGradient(bx - br * 0.25, by - br * 0.25, br * 0.1, bx, by, br * 1.45);
      grad.addColorStop(0, PALETTE.rgba('boneParchment', a * 0.28));
      grad.addColorStop(0.55, PALETTE.rgba('mercuryFog', a * 0.20));
      grad.addColorStop(1, PALETTE.rgba('drownedTeal', 0));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(bx, by, br * 1.45, 0, TWO_PI);
      ctx.fill();

      // Delicate upper-left meniscus rim highlight
      ctx.beginPath();
      ctx.arc(bx, by, br * 0.92, Math.PI * 0.95, Math.PI * 1.65);
      ctx.strokeStyle = PALETTE.rgba('boneParchment', a * 0.55);
      ctx.lineWidth = Math.max(0.75, dpr * 0.7);
      ctx.stroke();
    }
    ctx.restore();
  }

  function renderQuietFloorSnow(st, eyelidVis) {
    var qfProg = MATH.clamp01(st.quietFloorProgress || 0);
    var qfShatter = (st.quietFloor && st.quietFloor.shatterFlash) || 0;
    var gate = Math.max(qfProg, qfShatter * 0.65) * Math.max(0.35, eyelidVis);
    if (gate <= 0.015) {
      return;
    }
    var w = viewW;
    var h = viewH;
    var dpr = viewDpr;

    ctx.save();
    for (var i = 0; i < QUIET_SNOW_COUNT; i++) {
      var ny = qsY[i];
      if (ny < -0.02 || ny > 1.02) {
        continue;
      }
      var edgeFade = MATH.smoothstep(-0.02, 0.10, ny) * (1.0 - MATH.smoothstep(0.88, 1.02, ny));
      var a = qsAlpha[i] * edgeFade * gate;
      if (a <= 0.008) {
        continue;
      }
      var px = qsX[i] * w;
      var py = ny * h;
      var r = qsRadius[i] * dpr;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, TWO_PI);
      ctx.fillStyle = PALETTE.rgba(i % 3 === 0 ? 'boneParchment' : 'mercuryFog', a);
      ctx.fill();
    }
    ctx.restore();
  }

  function renderWoodmanSlowShutterGhosts(st, eyelidVis) {
    if (eyelidVis <= 0.04) {
      return;
    }
    var t = st.time || 0;
    var w = viewW;
    var h = viewH;
    var dpr = viewDpr;

    ctx.save();
    ctx.lineCap = 'round';

    // 1. Sunken relics 1/4s slow-shutter ghost exposures (lantern, pendulum, letter)
    if (SOMNUS.tactileAbyss && typeof SOMNUS.tactileAbyss.getRelics === 'function') {
      var rels = SOMNUS.tactileAbyss.getRelics();
      for (var ri = 0; ri < 2 && ri < rels.length; ri++) {
        var rel = rels[ri];
        if (!rel || !rel.active) {
          continue;
        }
        for (var s = 0; s < SHUTTER_GHOST_SLOTS; s++) {
          var age = t - relicGhostBirth[ri][s];
          if (age <= 0.015 || age >= SHUTTER_TTL) {
            continue;
          }
          var gx = relicGhostX[ri][s] * w;
          var gy = relicGhostY[ri][s] * h;
          var distPx = Math.hypot(gx - rel.x * w, gy - rel.y * h);
          if (distPx < 1.8 * dpr) {
            continue;
          }
          var life = 1.0 - MATH.smootherstep(0, SHUTTER_TTL, age);
          var gAlpha = life * life * 0.14 * eyelidVis * MATH.clamp01(rel.alpha);
          var gType = relicGhostType[ri][s];

          ctx.save();
          ctx.translate(gx, gy);
          if (gType === 'lantern') {
            ctx.rotate(relicGhostTilt[ri][s] * 0.55);
            ctx.fillStyle = PALETTE.rgba('mercuryFog', gAlpha * 0.65);
            ctx.beginPath();
            ctx.ellipse(0, 0, 14 * dpr, 19.5 * dpr, 0, 0, TWO_PI);
            ctx.fill();
            ctx.strokeStyle = PALETTE.rgba('boneParchment', gAlpha * 0.55);
            ctx.lineWidth = 0.75 * dpr;
            ctx.beginPath();
            ctx.moveTo(0, -17 * dpr);
            ctx.lineTo(0, -78 * dpr);
            ctx.stroke();
          } else if (gType === 'pendulum') {
            var pAng = relicGhostSwing[ri][s];
            var pLen = 148 * dpr;
            ctx.strokeStyle = PALETTE.rgba('mercuryFog', gAlpha * 0.52);
            ctx.lineWidth = 0.85 * dpr;
            ctx.beginPath();
            ctx.moveTo(-Math.sin(pAng) * pLen, -Math.cos(pAng) * pLen);
            ctx.lineTo(0, 0);
            ctx.stroke();
            ctx.rotate(-pAng);
            ctx.fillStyle = PALETTE.rgba('boneParchment', gAlpha * 0.62);
            ctx.beginPath();
            ctx.ellipse(0, 2 * dpr, 8.5 * dpr, 14 * dpr, 0, 0, TWO_PI);
            ctx.fill();
          } else {
            ctx.rotate(relicGhostTilt[ri][s] * 0.72);
            ctx.fillStyle = PALETTE.rgba('boneParchment', gAlpha * 0.48);
            ctx.beginPath();
            ctx.ellipse(0, 0, 17 * dpr, 23 * dpr, 0, 0, TWO_PI);
            ctx.fill();
          }
          ctx.restore();
        }
      }
    }

    // 2. Falling Blind Moon liquid-silver tear slow-shutter ghosts
    for (var ts = 0; ts < SHUTTER_GHOST_SLOTS; ts++) {
      var tAge = t - tearGhostBirth[ts];
      if (tAge <= 0.015 || tAge >= SHUTTER_TTL) {
        continue;
      }
      var tLife = 1.0 - MATH.smootherstep(0, SHUTTER_TTL, tAge);
      var tA = tLife * tLife * 0.22 * tearGhostAlpha[ts] * eyelidVis;
      if (tA <= 0.008) {
        continue;
      }
      var tx = tearGhostX[ts] * w;
      var ty = tearGhostY[ts] * h;
      ctx.fillStyle = PALETTE.rgba('boneParchment', tA);
      ctx.beginPath();
      ctx.ellipse(tx, ty, 3.2 * dpr, 9.5 * dpr, 0, 0, TWO_PI);
      ctx.fill();
    }

    // 3. Fast cursor sweep 1/4s ghost membranes (vanish cleanly in <=0.25s when still)
    var curX = st.pointer ? st.pointer.x * w : 0;
    var curY = st.pointer ? st.pointer.y * h : 0;
    for (var ps = 0; ps < SHUTTER_GHOST_SLOTS; ps++) {
      var pAge = t - ptrGhostBirth[ps];
      if (pAge <= 0.015 || pAge >= SHUTTER_TTL) {
        continue;
      }
      var px = ptrGhostX[ps] * w;
      var py = ptrGhostY[ps] * h;
      if (Math.hypot(px - curX, py - curY) < 4.0 * dpr) {
        continue;
      }
      var pLife = 1.0 - MATH.smootherstep(0, SHUTTER_TTL, pAge);
      var pA = pLife * pLife * 0.16 * cursorAlpha * eyelidVis;
      if (pA <= 0.006) {
        continue;
      }
      var stVal = ptrGhostStretch[ps] || 1.0;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(ptrGhostAng[ps]);
      ctx.scale(stVal, 1.0 / Math.sqrt(stVal));
      ctx.strokeStyle = PALETTE.rgba('mercuryFog', pA);
      ctx.lineWidth = 0.85 * dpr;
      ctx.beginPath();
      ctx.arc(0, 0, 9.2 * dpr, 0, TWO_PI);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  function render() {
    if (!ctx || !canvas) {
      return;
    }
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    var st = SOMNUS.state;
    var vw = st.visualWeights || EMPTY_OBJ;
    var isCapturing = !!st.captureRequested;
    var faLight = st.falseAwakening.lightFlash || 0;
    var eyelidVis = MATH.smoothstep(0.14, 0.48, st.eyelidOpen) * (1.0 - faLight * 0.85);
    var madness = MATH.clamp01(st.madness);
    var warningBlend = st.glyph.warningBlend || 0;
    var dustPace = typeof vw.ambientDust === 'number'
      ? vw.ambientDust
      : ((st.pacing && typeof st.pacing.ambientDust === 'number') ? st.pacing.ambientDust : 1.0);
    var tier3Vis = typeof vw.tier3Somatic === 'number' ? vw.tier3Somatic : 1.0;
    var tier4Vis = typeof vw.tier4Detail === 'number' ? vw.tier4Detail : 1.0;
    var instrumentVis = Math.max(0.18, eyelidVis) * MATH.lerp(0.28, 1.0, tier4Vis);

    renderFilaments(eyelidVis * dustPace, madness, warningBlend);
    renderBlackPearlRain(eyelidVis * dustPace * 0.86, madness);
    renderQuietFloorSnow(st, eyelidVis);
    if (SOMNUS.realityBleed && typeof SOMNUS.realityBleed.renderFossils === 'function') {
      SOMNUS.realityBleed.renderFossils(ctx, canvas.width, canvas.height, viewDpr, eyelidVis);
    }
    if (SOMNUS.tactileAbyss && typeof SOMNUS.tactileAbyss.render === 'function') {
      SOMNUS.tactileAbyss.render(ctx, canvas.width, canvas.height, viewDpr, eyelidVis);
    }
    renderWoodmanSlowShutterGhosts(st, eyelidVis * MATH.lerp(0.45, 1.0, tier4Vis));
    renderBreathBurstBubbles(st, Math.max(0.22, eyelidVis) * MATH.lerp(0.55, 1.0, tier3Vis));
    renderPhospheneMandala(st, st.inversion.phosphene || 0);
    renderJellyfishDreamVeil(st, st.inversion.veilAlpha || 0);
    renderDustParticles(dustPace);
    if (!isCapturing && SOMNUS.glyphSculptor && typeof SOMNUS.glyphSculptor.renderLocalizedCue === 'function') {
      SOMNUS.glyphSculptor.renderLocalizedCue(ctx, canvas.width, canvas.height, viewDpr, st.time, Math.max(0.25, eyelidVis));
    }
    renderDoppelgangerEcho(st, eyelidVis);
    renderLunarSubmersionGauge(st, instrumentVis);
    renderExplorationConstellation(st, instrumentVis);
    renderAudioMuteFilament(st, Math.max(0.20, eyelidVis) * MATH.lerp(0.32, 1.0, tier4Vis));
    if (!isCapturing) {
      renderViscousPupilCursor(st, Math.max(0.25, eyelidVis) * MATH.lerp(0.50, 1.0, tier3Vis));
    }
  }

  SOMNUS.overlayCanvas = {
    isStub: false,
    stage: 6,
    FILAMENT_COUNT: FILAMENT_COUNT,
    MAX_PEARLS: MAX_PEARLS,
    init: init,
    resize: resize,
    update: update,
    render: render,
    burstDissolveDust: burstDissolveDust,
    burstAphasiaBubbles: burstAphasiaBubbles,
    burstEyelidFilamentDust: burstEyelidFilamentDust
  };
})(typeof window !== 'undefined' ? window : globalThis);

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

  var FAVICON_SIZE = 32;
  var FAVICON_INTERVAL = 0.20; // 5 fps throttled offscreen redraw
  var AWAY_STAGE1_MS = 2500;
  var AWAY_STAGE2_MS = 8000;
  var SHOCK_DURATION = 3.6;

  // Stage 13/16 Purkinje scotopic silver & inner-eyelid arterial blood crimson (#8A0C15)
  var LID_BRUISE_RGB = [138, 12, 21];
  var PURKINJE_SILVER_RGB = [118, 132, 142];
  var PURKINJE_SLATE_RGB = [76, 90, 102];

  var TITLE_BASE = '溺眠';
  var TITLE_NARROW = '勿 闭 眼';
  var TITLE_FALSE_AWAKENING = '你 并 未 醒';
  var TITLE_QUIET_FLOOR = '终 归 于 静';
  var TITLE_LAYER3_WHISPER = '水 下 无 风';
  var TITLE_AWAY_STAGE1 = '水 又 涨 了';
  var TITLE_AWAY_NORMAL = '无 人 唤 你';
  var TITLE_AWAY_DEEP = '别 醒 了 · 太 冷';

  var initialized = false;
  var favCanvas = null;
  var favCtx = null;
  var favLink = null;
  var favAccum = 0;

  var lastTitle = '';
  var wasHidden = false;
  var awayStartMs = 0;
  var awayTimerId = 0;
  var awayStage2TimerId = 0;

  var shockRemaining = 0;
  var shockPeak = 0;
  var lastTrackedShock = 0;

  var faTitleTimer = 0;
  var narrowLidHold = 0;
  var hasOpenedOnce = false;

  function rgbMixCss(keyA, keyB, t, alpha) {
    var a = (PALETTE[keyA] || PALETTE.abyss).rgb255;
    var b = (PALETTE[keyB] || PALETTE.abyss).rgb255;
    var u = MATH.clamp01(t);
    var r = Math.round(a[0] + (b[0] - a[0]) * u);
    var g = Math.round(a[1] + (b[1] - a[1]) * u);
    var bl = Math.round(a[2] + (b[2] - a[2]) * u);
    var al = alpha === undefined ? 1 : MATH.clamp01(alpha);
    return 'rgba(' + r + ',' + g + ',' + bl + ',' + al + ')';
  }

  function rgbTriMixCss(rgbA, rgbB, rgbC, tB, tC, alpha) {
    var ub = MATH.clamp01(tB);
    var uc = MATH.clamp01(tC);
    var r1 = rgbA[0] + (rgbB[0] - rgbA[0]) * ub;
    var g1 = rgbA[1] + (rgbB[1] - rgbA[1]) * ub;
    var b1 = rgbA[2] + (rgbB[2] - rgbA[2]) * ub;
    var r = Math.round(r1 + (rgbC[0] - r1) * uc);
    var g = Math.round(g1 + (rgbC[1] - g1) * uc);
    var bl = Math.round(b1 + (rgbC[2] - b1) * uc);
    var al = alpha === undefined ? 1 : MATH.clamp01(alpha);
    return 'rgba(' + r + ',' + g + ',' + bl + ',' + al + ')';
  }

  function ensureFaviconNode() {
    if (!global.document || !global.document.head) {
      return null;
    }
    if (!favLink) {
      favLink = global.document.querySelector('link[rel~="icon"]');
      if (!favLink) {
        favLink = global.document.createElement('link');
        favLink.rel = 'icon';
        favLink.type = 'image/png';
        global.document.head.appendChild(favLink);
      }
    }
    if (!favCanvas) {
      favCanvas = global.document.createElement('canvas');
      favCanvas.width = FAVICON_SIZE;
      favCanvas.height = FAVICON_SIZE;
      if (typeof favCanvas.getContext === 'function') {
        favCtx = favCanvas.getContext('2d', { alpha: true });
      }
    }
    return favLink;
  }

  function setDocTitle(nextTitle) {
    if (!global.document || typeof nextTitle !== 'string') {
      return;
    }
    if (nextTitle !== lastTitle || global.document.title !== nextTitle) {
      lastTitle = nextTitle;
      global.document.title = nextTitle;
    }
  }

  function drawFavicon(forcedSpy) {
    ensureFaviconNode();
    if (!favCtx || !favCanvas || !favLink) {
      return;
    }

    var st = SOMNUS.state;
    var ctx = favCtx;
    var cx = 16;
    var cy = 16;

    var shock = MATH.clamp01(st.tabReturnShock || 0);
    var faActive = !!(st.falseAwakening && st.falseAwakening.active);
    var faLinger = MATH.clamp01(faTitleTimer / 14.0);
    var madness = MATH.clamp01(st.madness || 0);
    var layer = Math.max(1, st.dreamLayer || 1);
    var pulse = MATH.clamp01(Math.max(st.heartbeatPulse || 0, st.heartbeatGlow || 0));

    // Stage 13/16 Purkinje scotopic cold-shift, hypothermia & Quiet Floor rest coupling
    var purkinjeFactor = MATH.clamp01(st.purkinjeFactor || 0);
    var bodyWarmth = typeof st.bodyWarmth === 'number' ? MATH.clamp01(st.bodyWarmth) : 1.0;
    var hypothermia = 1.0 - bodyWarmth;
    var grief = MATH.clamp01(st.griefEntropy || 0);
    var qfProg = MATH.clamp01(st.quietFloorProgress || 0);
    var coldShift = MATH.clamp01(purkinjeFactor * 0.65 + hypothermia * 0.35 + qfProg * 0.45);
    var restCalm = forcedSpy ? 0.0 : MATH.clamp01(qfProg * 0.85 + hypothermia * 0.22 + grief * 0.16) * (1.0 - shock);

    var rawOpen = MATH.clamp01(st.eyelidOpen);
    var restedOpen = rawOpen * (1.0 - qfProg * 0.68 - hypothermia * 0.10);
    var open = forcedSpy
      ? 0.96
      : MATH.clamp01(Math.max(restedOpen, shock * 0.96));

    // Stage 16 visceral arterial blood-red tint (preserved under Purkinje shift; rests peacefully during Quiet Floor)
    var crimsonAmt = MATH.clamp01(
      0.18 +
      (faActive ? 0.65 : 0) +
      faLinger * 0.34 +
      MATH.smoothstep(0.32, 0.88, madness) * 0.44 +
      (layer >= 2 ? 0.14 : 0) +
      (layer >= 3 ? 0.18 : 0) +
      shock * 0.32 +
      (forcedSpy ? 0.42 : 0) +
      (st.eyelidBloodshot > 0.50 ? (st.eyelidBloodshot - 0.50) * 0.75 : 0)
    ) * (1.0 - qfProg * 0.88);

    ctx.clearRect(0, 0, FAVICON_SIZE, FAVICON_SIZE);

    // 1. Abyssal circular backing shifted to Purkinje indigo-slate
    var bgGrad = ctx.createRadialGradient(cx, cy, 2, cx, cy, 16);
    bgGrad.addColorStop(
      0,
      crimsonAmt > 0.52
        ? rgbTriMixCss(PALETTE.indigoMist.rgb255, LID_BRUISE_RGB, PURKINJE_SLATE_RGB, crimsonAmt * 0.85, coldShift * 0.35, 0.95)
        : rgbTriMixCss(PALETTE.indigoMist.rgb255, PALETTE.drownedTeal.rgb255, PURKINJE_SLATE_RGB, coldShift * 0.45, qfProg * 0.35, 0.95)
    );
    bgGrad.addColorStop(0.72, PALETTE.rgba('abyss', 0.98));
    bgGrad.addColorStop(1, PALETTE.rgba('abyss', 1.0));
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, FAVICON_SIZE, FAVICON_SIZE);

    var halfW = 13.5;
    var halfH = 0.85 + open * 10.6;
    var leftX = cx - halfW;
    var rightX = cx + halfW;

    // 2. Eye slit aperture path
    if (open > 0.045) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(leftX, cy);
      ctx.quadraticCurveTo(cx, cy - halfH * 1.32, rightX, cy);
      ctx.quadraticCurveTo(cx, cy + halfH * 1.32, leftX, cy);
      ctx.closePath();
      ctx.clip();

      // Sclera gradient: bone-mercury desaturated toward Stage 13 Purkinje scotopic silver & bruised #3A1820
      var scleraCenter = rgbTriMixCss(PALETTE.boneParchment.rgb255, PURKINJE_SILVER_RGB, LID_BRUISE_RGB, coldShift * 0.72, crimsonAmt * 0.68, 0.96);
      var scleraMid = rgbTriMixCss(PALETTE.mercuryFog.rgb255, PURKINJE_SLATE_RGB, LID_BRUISE_RGB, coldShift * 0.78, crimsonAmt * 0.80, 0.96);
      var scleraEdge = rgbTriMixCss(PALETTE.drownedTeal.rgb255, PALETTE.slateVeil.rgb255, LID_BRUISE_RGB, coldShift * 0.45, 0.28 + crimsonAmt * 0.62, 1.0);

      var sclGrad = ctx.createRadialGradient(cx, cy, 1.5, cx, cy, 14.5);
      sclGrad.addColorStop(0, scleraCenter);
      sclGrad.addColorStop(0.62, scleraMid);
      sclGrad.addColorStop(1, scleraEdge);
      ctx.fillStyle = sclGrad;
      ctx.fillRect(0, 0, FAVICON_SIZE, FAVICON_SIZE);

      // Capillary blood veins encroaching vividly from eye corners
      if (crimsonAmt > 0.12) {
        var veinAlpha = MATH.clamp01((crimsonAmt - 0.06) * 0.95) * (0.76 + 0.24 * pulse * (1.0 - restCalm * 0.5));
        ctx.strokeStyle = rgbTriMixCss(PALETTE.arterialVein.rgb255, LID_BRUISE_RGB, PALETTE.arterialVein.rgb255, coldShift * 0.35, 0.25, veinAlpha);
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.moveTo(leftX + 1, cy - 1);
        ctx.quadraticCurveTo(leftX + 5.5, cy - 3.2, leftX + 8.5, cy - 1.5);
        ctx.moveTo(leftX + 1, cy + 1.4);
        ctx.quadraticCurveTo(leftX + 5.0, cy + 3.4, leftX + 8.2, cy + 1.8);
        ctx.moveTo(rightX - 1, cy - 1.2);
        ctx.quadraticCurveTo(rightX - 5.2, cy - 3.0, rightX - 8.4, cy - 1.2);
        ctx.moveTo(rightX - 1, cy + 1.2);
        ctx.quadraticCurveTo(rightX - 5.4, cy + 3.6, rightX - 8.2, cy + 1.5);
        ctx.stroke();
      }

      // Pupil direction follows pointer, calming toward serene center rest during hypothermia & Quiet Floor
      var lockCenter = forcedSpy ? 1.0 : shock;
      var gazeMobility = (1.0 - lockCenter) * (1.0 - restCalm * 0.80);
      var rawLookX = ((st.pointer ? st.pointer.x : 0.5) - 0.5) * 2.0;
      var rawLookY = ((st.pointer ? st.pointer.y : 0.5) - 0.5) * 2.0;
      var lookX = MATH.clamp(rawLookX * gazeMobility, -1, 1);
      var lookY = MATH.clamp(rawLookY * gazeMobility, -1, 1);

      var calmPulse = pulse * (1.0 - restCalm * 0.65);
      var pupilX = cx + lookX * 5.2;
      var pupilY = cy + lookY * (2.6 + 2.0 * open);
      var irisR = 5.4 + 0.42 * calmPulse + 0.85 * lockCenter;
      var pupilR = 2.75 + 0.50 * calmPulse + 1.05 * lockCenter - qfProg * 0.35;

      // Iris body: warm rust drains away under Purkinje cold-shift into quiet scotopic slate-teal
      var irisGrad = ctx.createRadialGradient(pupilX, pupilY, pupilR * 0.65, pupilX, pupilY, irisR);
      irisGrad.addColorStop(0, PALETTE.rgba('abyss', 0.98));
      irisGrad.addColorStop(
        0.58,
        rgbTriMixCss(PALETTE.slateVeil.rgb255, PALETTE.rustOchre.rgb255, PURKINJE_SLATE_RGB, (0.35 + 0.45 * madness) * (1.0 - coldShift * 0.85), coldShift * 0.65, 0.94)
      );
      irisGrad.addColorStop(1, rgbTriMixCss(PALETTE.drownedTeal.rgb255, LID_BRUISE_RGB, PALETTE.slateVeil.rgb255, crimsonAmt * 0.82, coldShift * 0.32, 0.96));
      ctx.beginPath();
      ctx.arc(pupilX, pupilY, irisR, 0, TWO_PI);
      ctx.fillStyle = irisGrad;
      ctx.fill();

      // Abyssal blind pupil core
      ctx.beginPath();
      ctx.arc(pupilX, pupilY, Math.max(1.8, pupilR), 0, TWO_PI);
      ctx.fillStyle = PALETTE.rgba('abyss', 0.98);
      ctx.fill();

      // Subtle cold corneal pinpoint (dims gently as eye enters Quiet Floor sleep)
      ctx.beginPath();
      ctx.arc(pupilX - 1.35, pupilY - 1.35, 1.02, 0, TWO_PI);
      ctx.fillStyle = rgbTriMixCss(PALETTE.mercuryFog.rgb255, PALETTE.boneParchment.rgb255, PURKINJE_SILVER_RGB, crimsonAmt > 0.64 ? 0.85 : 0.25, coldShift * 0.72, 0.72 * (1.0 - qfProg * 0.45));
      ctx.fill();

      // Upper eyelid inner drop shadow & Stage 13 inner bruised #3A1820 tint
      var lidShadow = ctx.createLinearGradient(0, cy - halfH, 0, cy + halfH);
      lidShadow.addColorStop(0, PALETTE.rgba('abyss', 0.74));
      lidShadow.addColorStop(0.32, PALETTE.rgba('abyss', 0.08));
      lidShadow.addColorStop(1, 'rgba(' + LID_BRUISE_RGB[0] + ',' + LID_BRUISE_RGB[1] + ',' + LID_BRUISE_RGB[2] + ',' + (0.34 + 0.14 * (1.0 - qfProg)) + ')');
      ctx.fillStyle = lidShadow;
      ctx.fillRect(0, 0, FAVICON_SIZE, FAVICON_SIZE);

      ctx.restore();
    }

    // 3. Fleshy eyelid rim & lash contour (shifts toward Purkinje cold lead-silver as hypothermia & Quiet Floor settle)
    ctx.beginPath();
    ctx.moveTo(leftX, cy);
    ctx.quadraticCurveTo(cx, cy - halfH * 1.32, rightX, cy);
    ctx.quadraticCurveTo(cx, cy + halfH * 1.32, leftX, cy);
    ctx.closePath();
    ctx.lineWidth = open < 0.14 ? 1.8 : 1.3;
    ctx.strokeStyle = rgbTriMixCss(PALETTE.mercuryFog.rgb255, LID_BRUISE_RGB, PURKINJE_SLATE_RGB, 0.22 + crimsonAmt * 0.72, coldShift * 0.65, 0.90);
    ctx.stroke();

    // Narrow closed-eye bruised crease highlight (#3A1820 softened into Purkinje slate in Quiet Floor)
    if (open <= 0.18) {
      ctx.beginPath();
      ctx.moveTo(leftX + 1.5, cy);
      ctx.quadraticCurveTo(cx, cy + 1.0, rightX - 1.5, cy);
      ctx.lineWidth = 1.05;
      ctx.strokeStyle = rgbTriMixCss(LID_BRUISE_RGB, PURKINJE_SLATE_RGB, PALETTE.slateVeil.rgb255, qfProg * 0.55, coldShift * 0.25, 0.86);
      ctx.stroke();
    }

    try {
      favLink.href = favCanvas.toDataURL('image/png');
    } catch (_err) {
      // Ignore rare restricted canvas environments
    }
  }

  function updateVisibleTitle(st, force) {
    if (st.paranoia.tabHidden && st.paranoia.titleCorrupted) {
      return;
    }

    var fa = st.falseAwakening;
    var nextTitle = TITLE_BASE;

    if ((fa && fa.active && fa.phase >= 2) || faTitleTimer > 0) {
      nextTitle = TITLE_FALSE_AWAKENING;
    } else if ((st.quietFloorProgress || 0) > 0.45) {
      nextTitle = TITLE_QUIET_FLOOR;
    } else if (hasOpenedOnce && st.eyelidOpen < 0.24 && !(fa && fa.active && fa.phase === 1) && (narrowLidHold >= 0.16 || st.eyelidOpen < 0.17 || force)) {
      nextTitle = TITLE_NARROW;
    } else if ((st.dreamLayer || 1) >= 3) {
      // Subtle occasional whisper at Layer 3+ (~4.5s window every 24s)
      var cycle = (st.time || 0) % 24.0;
      if (cycle >= 16.0 && cycle <= 20.5) {
        nextTitle = TITLE_LAYER3_WHISPER;
      }
    }

    setDocTitle(nextTitle);
  }

  function clearAwayTimer() {
    if (awayTimerId) {
      global.clearTimeout(awayTimerId);
      awayTimerId = 0;
    }
    if (awayStage2TimerId) {
      global.clearTimeout(awayStage2TimerId);
      awayStage2TimerId = 0;
    }
  }

  function onAwayStage1Reached() {
    awayTimerId = 0;
    var isStillHidden = !!(SOMNUS.state.paranoia.tabHidden || (global.document && global.document.hidden));
    if (!isStillHidden) {
      return;
    }
    SOMNUS.state.paranoia.titleCorrupted = true;
    setDocTitle(TITLE_AWAY_STAGE1);
    drawFavicon(true);
  }

  function onAwayThresholdReached() {
    awayStage2TimerId = 0;
    var isStillHidden = !!(SOMNUS.state.paranoia.tabHidden || (global.document && global.document.hidden));
    if (!isStillHidden) {
      return;
    }
    var st = SOMNUS.state;
    st.paranoia.titleCorrupted = true;
    var deep = (st.dreamLayer || 1) >= 3;
    setDocTitle(deep ? TITLE_AWAY_DEEP : TITLE_AWAY_NORMAL);
    drawFavicon(true);
  }

  function triggerTabReturnShock(strength, meta) {
    var st = SOMNUS.state;
    var peak = MATH.clamp01(strength === undefined ? 1.0 : strength);
    if (peak <= 0) {
      return;
    }
    shockPeak = peak;
    shockRemaining = SHOCK_DURATION;
    st.tabReturnShock = peak;
    st.paranoia.caughtPulse = peak;
    lastTrackedShock = peak;

    drawFavicon(false);
    SOMNUS.emit(EVENTS.TAB_CAUGHT, {
      shock: peak,
      awaySeconds: meta && typeof meta.awaySeconds === 'number' ? meta.awaySeconds : st.paranoia.awaySeconds,
      corrupted: !!(meta && meta.corrupted),
      spyCount: st.paranoia.spyCount,
      dreamLayer: st.dreamLayer || 1
    });
  }

  function handleHiddenTransition(hidden) {
    var st = SOMNUS.state;
    st.paranoia.tabHidden = !!hidden;

    if (hidden) {
      if (wasHidden) {
        return;
      }
      wasHidden = true;
      awayStartMs = Date.now();
      clearAwayTimer();
      awayTimerId = global.setTimeout(onAwayStage1Reached, AWAY_STAGE1_MS);
      awayStage2TimerId = global.setTimeout(onAwayThresholdReached, AWAY_STAGE2_MS);
    } else {
      if (!wasHidden) {
        return;
      }
      wasHidden = false;
      clearAwayTimer();

      var awaySec = awayStartMs > 0 ? Math.max(0, (Date.now() - awayStartMs) * 0.001) : 0;
      var wasCorrupted = !!st.paranoia.titleCorrupted;

      st.paranoia.awaySeconds = awaySec;
      st.paranoia.spyCount = (st.paranoia.spyCount || 0) + 1;
      st.paranoia.titleCorrupted = false;

      // Instantly snap title back to restrained visible state while triggering 3D blind-sun recoil
      updateVisibleTitle(st, true);
      triggerTabReturnShock(1.0, {
        awaySeconds: awaySec,
        corrupted: wasCorrupted
      });
    }
  }

  function init() {
    if (initialized) {
      return;
    }
    initialized = true;

    ensureFaviconNode();

    SOMNUS.on(EVENTS.VISIBILITY, function (payload) {
      if (payload && typeof payload.hidden === 'boolean') {
        handleHiddenTransition(payload.hidden);
      }
    });

    SOMNUS.on(EVENTS.FALSE_AWAKENING, function (payload) {
      if (payload && payload.phase >= 2) {
        faTitleTimer = 14.0;
        updateVisibleTitle(SOMNUS.state, true);
        drawFavicon(false);
      }
    });

    // Fallback visibility listener in case webglEngine has not bound yet
    if (global.document && typeof global.document.addEventListener === 'function') {
      global.document.addEventListener('visibilitychange', function () {
        handleHiddenTransition(!!global.document.hidden);
      });
    }

    updateVisibleTitle(SOMNUS.state, true);
    drawFavicon(false);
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

    // Track false-awakening lingering title window
    if (st.falseAwakening && st.falseAwakening.active && st.falseAwakening.phase >= 2) {
      faTitleTimer = 14.0;
    } else if (faTitleTimer > 0) {
      faTitleTimer = Math.max(0, faTitleTimer - safeDt);
    }

    // Track narrow eyelid hold after initial 6-second wake-up ritual
    if ((!st.opening || !st.opening.active) && (st.eyelidOpen >= 0.34 || (st.time || 0) >= 6.4)) {
      hasOpenedOnce = true;
    }
    if (hasOpenedOnce && st.eyelidOpen < 0.24) {
      narrowLidHold += safeDt;
    } else {
      narrowLidHold = 0;
    }

    // Detect external console/script writes to window.SOMNUS.state.tabReturnShock
    var externalShock = typeof st.tabReturnShock === 'number' ? MATH.clamp01(st.tabReturnShock) : 0;
    if (externalShock > lastTrackedShock + 0.01) {
      shockPeak = externalShock;
      shockRemaining = SHOCK_DURATION;
    }

    // Viscous 3.6s silent retreat decay from 1.0 to exact 0.0 (zero spring/bounce)
    if (shockRemaining > 0) {
      shockRemaining = Math.max(0, shockRemaining - safeDt);
      if (shockRemaining <= 0) {
        st.tabReturnShock = 0;
        shockPeak = 0;
      } else {
        var norm = shockRemaining / SHOCK_DURATION;
        st.tabReturnShock = shockPeak * Math.pow(norm, 1.85);
      }
      st.paranoia.caughtPulse = st.tabReturnShock;
      lastTrackedShock = st.tabReturnShock;
    } else {
      st.tabReturnShock = 0;
      st.paranoia.caughtPulse = 0;
      lastTrackedShock = 0;
    }

    updateVisibleTitle(st, false);

    // Throttled 5fps live 32x32 Favicon redraw
    favAccum += safeDt;
    if (favAccum >= FAVICON_INTERVAL) {
      favAccum = favAccum % FAVICON_INTERVAL;
      drawFavicon(false);
    }
  }

  SOMNUS.metaParanoia = {
    isStub: false,
    stage: 16,
    init: init,
    update: update,
    render: function () {},
    triggerTabReturnShock: triggerTabReturnShock,
    simulateAwayTimeout: onAwayThresholdReached,
    getStatus: function () {
      var st = SOMNUS.state;
      return {
        title: global.document ? global.document.title : lastTitle,
        tabReturnShock: st.tabReturnShock,
        tabHidden: st.paranoia.tabHidden,
        titleCorrupted: st.paranoia.titleCorrupted,
        spyCount: st.paranoia.spyCount,
        awaySeconds: st.paranoia.awaySeconds,
        hasFavicon: !!(favLink && favLink.href && favLink.href.indexOf('data:image/png') === 0)
      };
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);

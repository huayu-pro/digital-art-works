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

  var PLATE_W = 1600;
  var BORDER_PX = 64;
  var BOTTOM_MARGIN_PX = 256;
  var RITUAL_DURATION = 1.4;
  var SHUTTER_CLOSE_END = 0.34;

  // Strictly closed within the 64-glyph sculpted dictionary
  var ARCHIVE_WHISPERS = [
    ['影', '留', '于', '水'],
    ['光', '留', '影', '散']
  ];

  var PLATE_INSCRIPTIONS = {
    warmth: {
      upper: ['余', '温', '已', '尽'],
      lower: ['深', '眠', '无', '尽']
    },
    quiet: {
      upper: ['影', '留', '于', '水'],
      lower: ['终', '归', '于', '静']
    },
    exhausted: {
      upper: ['空', '挽', '余', '温'],
      lower: ['孤', '叩', '无', '声']
    },
    schism: {
      upper: ['倒', '影', '是', '我'],
      lower: ['他', '未', '闭', '眼']
    },
    awakening: {
      upper: ['你', '并', '未', '醒'],
      lower: ['醒', '已', '无', '岸']
    },
    water: {
      upper: ['旧', '梦', '已', '冷'],
      lower: ['归', '岸', '已', '远']
    },
    seal: ['溺', '眠']
  };

  var initialized = false;
  var ritualActive = false;
  var ritualElapsed = 0;
  var ritualWhisperFired = false;
  var whisperIdx = 0;
  var captureCount = 0;

  // Deterministic plate texture PRNG
  function makeRng(seed) {
    var s = (seed >>> 0) || 0x2f6e2b1;
    return function () {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function symbolToDensity(ch) {
    if (ch === '#') {
      return 1.0;
    }
    if (ch === '+') {
      return 0.72;
    }
    if (ch === ':') {
      return 0.35;
    }
    return 0.0;
  }

  function parseSculptedGrid(rows) {
    var h = rows.length;
    var w = rows[0] ? rows[0].length : 17;
    var buf = new Float32Array(h * w);
    for (var r = 0; r < h; r++) {
      var line = rows[r] || '';
      for (var c = 0; c < w; c++) {
        buf[r * w + c] = symbolToDensity(line.charAt(c));
      }
    }
    return { data: buf, rows: h, cols: w };
  }

  function buildSeparableBlur(src, w, h, radius) {
    var tmp = new Float32Array(w * h);
    var dst = new Float32Array(w * h);
    var sigma = Math.max(0.65, radius * 0.6);
    var kLen = radius * 2 + 1;
    var kernel = new Float32Array(kLen);
    var sum = 0;
    for (var k = -radius; k <= radius; k++) {
      var kw = Math.exp(-(k * k) / (2 * sigma * sigma));
      kernel[k + radius] = kw;
      sum += kw;
    }
    for (var j = 0; j < kLen; j++) {
      kernel[j] /= sum;
    }

    for (var y = 0; y < h; y++) {
      var row = y * w;
      for (var x = 0; x < w; x++) {
        var acc = 0;
        for (var i = -radius; i <= radius; i++) {
          var sx = x + i;
          if (sx < 0) { sx = 0; } else if (sx >= w) { sx = w - 1; }
          acc += src[row + sx] * kernel[i + radius];
        }
        tmp[row + x] = acc;
      }
    }

    for (var y2 = 0; y2 < h; y2++) {
      var row2 = y2 * w;
      for (var x2 = 0; x2 < w; x2++) {
        var acc2 = 0;
        for (var i2 = -radius; i2 <= radius; i2++) {
          var sy = y2 + i2;
          if (sy < 0) { sy = 0; } else if (sy >= h) { sy = h - 1; }
          acc2 += tmp[sy * w + x2] * kernel[i2 + radius];
        }
        dst[row2 + x2] = acc2;
      }
    }
    return dst;
  }

  // Pure pixel-level silver-halide relief rubbing from 19x17 sculpted matrices (zero existing fonts)
  function stampSculptedInscription(targetCtx, chars, rightEdgeX, centerY, cellW, cellH, gapPx, alphaScale) {
    var sculptor = SOMNUS.glyphSculptor;
    if (!sculptor || typeof sculptor.getGlyph !== 'function' || !chars || chars.length === 0) {
      return;
    }

    var count = chars.length;
    var pad = 10;
    var totalW = Math.round(count * cellW + Math.max(0, count - 1) * gapPx + pad * 2);
    var totalH = Math.round(cellH + pad * 2);
    var field = new Float32Array(totalW * totalH);

    for (var idx = 0; idx < count; idx++) {
      var rawRows = sculptor.getGlyph(chars[idx]);
      if (!rawRows || rawRows.length === 0) {
        continue;
      }
      var grid = parseSculptedGrid(rawRows);
      var ox = pad + idx * (cellW + gapPx);
      var oy = pad;

      for (var py = 0; py < cellH; py++) {
        var gy = (py / Math.max(1, cellH - 1)) * (grid.rows - 1);
        var r0 = Math.floor(gy);
        var r1 = Math.min(grid.rows - 1, r0 + 1);
        var fy = gy - r0;
        var row0 = r0 * grid.cols;
        var row1 = r1 * grid.cols;
        var dstY = Math.round(oy + py);
        if (dstY < 0 || dstY >= totalH) {
          continue;
        }
        var dstRow = dstY * totalW;

        for (var px = 0; px < cellW; px++) {
          var gx = (px / Math.max(1, cellW - 1)) * (grid.cols - 1);
          var c0 = Math.floor(gx);
          var c1 = Math.min(grid.cols - 1, c0 + 1);
          var fx = gx - c0;

          var v00 = grid.data[row0 + c0];
          var v10 = grid.data[row0 + c1];
          var v01 = grid.data[row1 + c0];
          var v11 = grid.data[row1 + c1];
          var top = v00 + (v10 - v00) * fx;
          var bot = v01 + (v11 - v01) * fx;
          var val = top + (bot - top) * fy;

          var dstX = Math.round(ox + px);
          if (dstX >= 0 && dstX < totalW && val > field[dstRow + dstX]) {
            field[dstRow + dstX] = val;
          }
        }
      }
    }

    var core = buildSeparableBlur(field, totalW, totalH, 1);
    var smooth = buildSeparableBlur(core, totalW, totalH, 2);

    var tmpCanvas = global.document.createElement('canvas');
    tmpCanvas.width = totalW;
    tmpCanvas.height = totalH;
    var tmpCtx = tmpCanvas.getContext('2d', { alpha: true });
    if (!tmpCtx) {
      return;
    }
    var imgData = tmpCtx.createImageData(totalW, totalH);
    var pixels = imgData.data;

    var bone = PALETTE.boneParchment.rgb255;
    var merc = PALETTE.mercuryFog.rgb255;
    var teal = PALETTE.drownedTeal.rgb255;
    var rust = PALETTE.rustOchre.rgb255;
    var aGain = alphaScale === undefined ? 0.92 : MATH.clamp01(alphaScale);

    for (var y = 1; y < totalH - 1; y++) {
      var rOff = y * totalW;
      for (var x = 1; x < totalW - 1; x++) {
        var i = rOff + x;
        var sm = smooth[i];
        var cr = core[i];
        if (sm < 0.015 && cr < 0.015) {
          continue;
        }
        // Directional upper-left silver-halide museum rubbing emboss lighting
        var gx = (smooth[i + 1] - smooth[i - 1]) * 0.5;
        var gy = (smooth[i + totalW] - smooth[i - totalW]) * 0.5;
        var relief = MATH.clamp((-gx * 0.65 - gy * 0.76) * 2.8, -0.45, 0.85);
        var edge = MATH.clamp01(Math.sqrt(gx * gx + gy * gy) * 3.2);
        var grain = (Math.sin(x * 12.9898 + y * 78.233) * 43758.5453);
        grain = (grain - Math.floor(grain) - 0.5) * 0.08;

        var bodyA = MATH.clamp01((cr * 0.88 + sm * 0.42 + edge * 0.32) * aGain);
        var hi = MATH.clamp01(0.45 + relief * 0.75 + grain);
        var rCol = teal[0] * (1 - hi) * 0.35 + merc[0] * (0.42 + edge * 0.28) + bone[0] * (0.48 * hi + cr * 0.35) + rust[0] * Math.max(0, -relief) * 0.18;
        var gCol = teal[1] * (1 - hi) * 0.35 + merc[1] * (0.42 + edge * 0.28) + bone[1] * (0.48 * hi + cr * 0.35) + rust[1] * Math.max(0, -relief) * 0.18;
        var bCol = teal[2] * (1 - hi) * 0.35 + merc[2] * (0.42 + edge * 0.28) + bone[2] * (0.48 * hi + cr * 0.35) + rust[2] * Math.max(0, -relief) * 0.18;
        var norm = Math.max(0.65, (1 - hi) * 0.35 + (0.42 + edge * 0.28) + (0.48 * hi + cr * 0.35) + Math.max(0, -relief) * 0.18);

        var p = i * 4;
        pixels[p] = Math.min(255, Math.max(0, Math.round(rCol / norm)));
        pixels[p + 1] = Math.min(255, Math.max(0, Math.round(gCol / norm)));
        pixels[p + 2] = Math.min(255, Math.max(0, Math.round(bCol / norm)));
        pixels[p + 3] = Math.min(255, Math.max(0, Math.round(bodyA * 255)));
      }
    }

    tmpCtx.putImageData(imgData, 0, 0);
    targetCtx.save();
    targetCtx.imageSmoothingEnabled = true;
    targetCtx.drawImage(tmpCanvas, Math.round(rightEdgeX - totalW), Math.round(centerY - totalH * 0.5));
    targetCtx.restore();

    tmpCanvas.width = 1;
    tmpCanvas.height = 1;
  }

  // Wet-plate collodion vignette, corner glass-pour oxidation & fine hand-etched scratches
  function drawCollodionOverlay(ctx, x, y, w, h, rng) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();

    // Irregular darkroom radial vignette
    var cx = x + w * 0.5;
    var cy = y + h * 0.5;
    var outerR = Math.sqrt(w * w + h * h) * 0.54;
    var vig = ctx.createRadialGradient(cx, cy, outerR * 0.42, cx, cy, outerR);
    vig.addColorStop(0.0, 'rgba(9,11,15,0)');
    vig.addColorStop(0.72, 'rgba(9,11,15,0.22)');
    vig.addColorStop(0.92, 'rgba(9,11,15,0.58)');
    vig.addColorStop(1.0, 'rgba(5,7,11,0.82)');
    ctx.fillStyle = vig;
    ctx.fillRect(x, y, w, h);

    // Subtle collodion corner oxidation smudges
    var corners = [
      [x, y],
      [x + w, y],
      [x, y + h],
      [x + w, y + h]
    ];
    for (var c = 0; c < corners.length; c++) {
      var cr = 95 + rng() * 110;
      var cg = ctx.createRadialGradient(corners[c][0], corners[c][1], 4, corners[c][0], corners[c][1], cr);
      cg.addColorStop(0.0, PALETTE.rgba(c % 2 === 0 ? 'rustOchre' : 'drownedTeal', 0.14));
      cg.addColorStop(0.55, PALETTE.rgba('abyss', 0.24));
      cg.addColorStop(1.0, 'rgba(5,7,11,0)');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.arc(corners[c][0], corners[c][1], cr, 0, TWO_PI);
      ctx.fill();
    }

    // Ultra-fine vertical darkroom emulsion micro-scratches & silver dust specks
    ctx.lineCap = 'round';
    for (var s = 0; s < 38; s++) {
      var sx = x + rng() * w;
      var sy = y + rng() * h;
      var slen = 18 + rng() * 140;
      var tilt = (rng() - 0.5) * 4.0;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + tilt, sy + slen);
      ctx.strokeStyle = PALETTE.rgba(s % 3 === 0 ? 'boneParchment' : 'mercuryFog', 0.025 + rng() * 0.045);
      ctx.lineWidth = 0.55 + rng() * 0.5;
      ctx.stroke();
    }

    for (var d = 0; d < 120; d++) {
      var dx = x + rng() * w;
      var dy = y + rng() * h;
      var dr = 0.5 + rng() * 1.4;
      ctx.beginPath();
      ctx.arc(dx, dy, dr, 0, TWO_PI);
      ctx.fillStyle = PALETTE.rgba(d % 4 === 0 ? 'boneParchment' : 'mercuryFog', 0.04 + rng() * 0.07);
      ctx.fill();
    }

    ctx.restore();

    // Crisp silver-plate inner bevel hairline + darkroom contact-print registration ticks
    ctx.save();
    ctx.strokeStyle = PALETTE.rgba('boneParchment', 0.20);
    ctx.lineWidth = 1.0;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    ctx.strokeStyle = PALETTE.rgba('slateVeil', 0.24);
    ctx.strokeRect(x - 7.5, y - 7.5, w + 15, h + 15);

    var tickGap = 13;
    var tickLen = 9;
    ctx.strokeStyle = PALETTE.rgba('mercuryFog', 0.28);
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    // Top-left
    ctx.moveTo(x - tickGap - tickLen, y);
    ctx.lineTo(x - tickGap, y);
    ctx.moveTo(x, y - tickGap - tickLen);
    ctx.lineTo(x, y - tickGap);
    // Top-right
    ctx.moveTo(x + w + tickGap, y);
    ctx.lineTo(x + w + tickGap + tickLen, y);
    ctx.moveTo(x + w, y - tickGap - tickLen);
    ctx.lineTo(x + w, y - tickGap);
    // Bottom-left
    ctx.moveTo(x - tickGap - tickLen, y + h);
    ctx.lineTo(x - tickGap, y + h);
    ctx.moveTo(x, y + h + tickGap);
    ctx.lineTo(x, y + h + tickGap + tickLen);
    // Bottom-right
    ctx.moveTo(x + w + tickGap, y + h);
    ctx.lineTo(x + w + tickGap + tickLen, y + h);
    ctx.moveTo(x + w, y + h + tickGap);
    ctx.lineTo(x + w, y + h + tickGap + tickLen);
    ctx.stroke();
    ctx.restore();
  }

  // Procedural archival cotton-rag silver paper fiber texture & gallery column rules
  function drawArchivalMatTexture(ctx, plateW, plateH, borderPx, imgW, imgH, rng) {
    ctx.save();
    var footerTop = borderPx + imgH;

    // Ultra-subtle mineral rag-paper fibers along the exhibition passe-partout mat
    for (var f = 0; f < 160; f++) {
      var fx = rng() * plateW;
      var fy = rng() * plateH;
      if (fx > borderPx && fx < borderPx + imgW && fy > borderPx && fy < footerTop) {
        continue;
      }
      var flen = 3 + rng() * 14;
      var fang = (rng() - 0.5) * 0.45;
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(fx + Math.cos(fang) * flen, fy + Math.sin(fang) * flen);
      ctx.strokeStyle = PALETTE.rgba(f % 5 === 0 ? 'boneParchment' : 'slateVeil', 0.018 + rng() * 0.028);
      ctx.lineWidth = 0.6;
      ctx.stroke();
    }

    // Fine outer archival border hairline
    ctx.strokeStyle = PALETTE.rgba('slateVeil', 0.16);
    ctx.lineWidth = 1.0;
    ctx.strokeRect(18.5, 18.5, plateW - 37, plateH - 37);

    // Delicate vertical gallery footer dividers separating Astronomy | Telemetry | Broken Couplet
    var divY0 = footerTop + 44;
    var divY1 = plateH - 42;
    ctx.strokeStyle = PALETTE.rgba('slateVeil', 0.20);
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(borderPx + 392, divY0);
    ctx.lineTo(borderPx + 392, divY1);
    ctx.moveTo(plateW - borderPx - 368, divY0);
    ctx.lineTo(plateW - borderPx - 368, divY1);
    ctx.stroke();
    ctx.restore();
  }

  // Bottom-Left: Exact Real Earth Lunar Phase Etching + DreamLayer Eclipse Rings + 7 Stardust Marks
  function drawBottomLeftAstronomyEtching(ctx, st, leftX, centerY) {
    var phase = typeof st.realMoonPhase === 'number' ? MATH.clamp01(st.realMoonPhase) : 0.5;
    var moonCx = leftX + 42;
    var moonR = 26;

    ctx.save();

    // Outer astrolabe degree tick ring (pure geometric ticks, zero digits)
    var tickR = moonR + 10;
    ctx.beginPath();
    ctx.arc(moonCx, centerY, tickR, 0, TWO_PI);
    ctx.strokeStyle = PALETTE.rgba('slateVeil', 0.34);
    ctx.lineWidth = 0.8;
    ctx.stroke();

    for (var tk = 0; tk < 24; tk++) {
      var a = (tk / 24) * TWO_PI;
      var len = tk % 6 === 0 ? 5.5 : 2.5;
      ctx.beginPath();
      ctx.moveTo(moonCx + Math.cos(a) * (tickR - 1), centerY + Math.sin(a) * (tickR - 1));
      ctx.lineTo(moonCx + Math.cos(a) * (tickR + len), centerY + Math.sin(a) * (tickR + len));
      ctx.strokeStyle = PALETTE.rgba(tk % 6 === 0 ? 'mercuryFog' : 'slateVeil', tk % 6 === 0 ? 0.52 : 0.28);
      ctx.lineWidth = tk % 6 === 0 ? 1.0 : 0.7;
      ctx.stroke();
    }

    // Moon disc base (dark shadowed earthshine hemisphere)
    ctx.save();
    ctx.beginPath();
    ctx.arc(moonCx, centerY, moonR, 0, TWO_PI);
    ctx.fillStyle = PALETTE.rgba('indigoMist', 0.92);
    ctx.fill();
    ctx.clip();

    // Fine diagonal copperplate hatching across shadowed lunar hemisphere
    ctx.strokeStyle = PALETTE.rgba('slateVeil', 0.26);
    ctx.lineWidth = 0.7;
    for (var h = -moonR * 2; h <= moonR * 2; h += 4.5) {
      ctx.beginPath();
      ctx.moveTo(moonCx + h - moonR, centerY - moonR);
      ctx.lineTo(moonCx + h + moonR, centerY + moonR);
      ctx.stroke();
    }

    // Illuminated lunar limb using exact orthographic terminator from realMoonPhase (0=New, 0.5=Full)
    var litAngle = phase * TWO_PI;
    var cosP = Math.cos(litAngle); // +1 at New Moon, -1 at Full Moon
    var termRx = Math.abs(cosP) * moonR;
    var waxing = phase <= 0.5;

    if (phase > 0.015 && phase < 0.985) {
      ctx.beginPath();
      if (waxing) {
        // Right limb lit (Northern Hemisphere waxing)
        ctx.arc(moonCx, centerY, moonR, -Math.PI * 0.5, Math.PI * 0.5, false);
        ctx.ellipse(moonCx, centerY, Math.max(0.2, termRx), moonR, 0, Math.PI * 0.5, -Math.PI * 0.5, cosP < 0);
      } else {
        // Left limb lit (waning)
        ctx.arc(moonCx, centerY, moonR, Math.PI * 0.5, -Math.PI * 0.5, false);
        ctx.ellipse(moonCx, centerY, Math.max(0.2, termRx), moonR, 0, -Math.PI * 0.5, Math.PI * 0.5, cosP < 0);
      }
      ctx.closePath();

      var moonGrad = ctx.createRadialGradient(moonCx - moonR * 0.22, centerY - moonR * 0.22, 2, moonCx, centerY, moonR * 1.15);
      moonGrad.addColorStop(0.0, PALETTE.rgba('boneParchment', 0.92));
      moonGrad.addColorStop(0.65, PALETTE.rgba('mercuryFog', 0.78));
      moonGrad.addColorStop(1.0, PALETTE.rgba('slateVeil', 0.62));
      ctx.fillStyle = moonGrad;
      ctx.fill();
    }
    ctx.restore();

    // Crisp outer lunar rim
    ctx.beginPath();
    ctx.arc(moonCx, centerY, moonR, 0, TWO_PI);
    ctx.strokeStyle = PALETTE.rgba('boneParchment', 0.62);
    ctx.lineWidth = 1.05;
    ctx.stroke();

    // DreamLayer concentric eclipse rings right beside the moon etching
    var ringsCx = moonCx + 96;
    var layerCount = Math.max(1, Math.min(7, Math.floor(st.dreamLayer || 1)));
    var schismActive = (st.schismIntensity || 0) > 0.35;

    for (var l = 0; l < layerCount; l++) {
      var rr = 7 + l * 4.4;
      ctx.beginPath();
      if (schismActive && l === layerCount - 1) {
        ctx.arc(ringsCx, centerY, rr, 0.14, Math.PI - 0.14);
        ctx.strokeStyle = PALETTE.rgba('mercuryFog', 0.55);
        ctx.lineWidth = 0.95;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(ringsCx, centerY, rr, Math.PI + 0.14, TWO_PI - 0.14);
      } else {
        ctx.arc(ringsCx, centerY, rr, 0, TWO_PI);
      }
      ctx.strokeStyle = PALETTE.rgba(l === layerCount - 1 ? 'boneParchment' : 'mercuryFog', 0.28 + (l / Math.max(1, layerCount)) * 0.42);
      ctx.lineWidth = l === layerCount - 1 ? 1.1 : 0.75;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(ringsCx, centerY, 2.2, 0, TWO_PI);
    ctx.fillStyle = PALETTE.rgba('boneParchment', 0.80);
    ctx.fill();

    // 7 Exploration Stardust Constellation Marks arranged along a delicate horizontal filament
    var starStartX = ringsCx + 58;
    var starSpacing = 22;
    var constel = (st.guidance && st.guidance.constellation) ? st.guidance.constellation : [];
    var starCount = Math.max(7, constel.length);

    ctx.beginPath();
    ctx.moveTo(starStartX - 6, centerY);
    ctx.lineTo(starStartX + (starCount - 1) * starSpacing + 6, centerY);
    ctx.strokeStyle = PALETTE.rgba('slateVeil', 0.28);
    ctx.lineWidth = 0.7;
    ctx.stroke();

    for (var s = 0; s < starCount; s++) {
      var sx = starStartX + s * starSpacing;
      var sy = centerY + Math.sin(s * 1.15) * 4.5;
      var unlocked = !!(constel[s] && constel[s].unlocked);
      if (unlocked) {
        var sg = ctx.createRadialGradient(sx, sy, 0.5, sx, sy, 8.5);
        sg.addColorStop(0.0, PALETTE.rgba('boneParchment', 0.62));
        sg.addColorStop(0.5, PALETTE.rgba('mercuryFog', 0.22));
        sg.addColorStop(1.0, 'rgba(5,7,11,0)');
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.arc(sx, sy, 8.5, 0, TWO_PI);
        ctx.fill();

        // Delicate 4-ray diffraction cross
        ctx.beginPath();
        ctx.moveTo(sx - 5.2, sy);
        ctx.lineTo(sx + 5.2, sy);
        ctx.moveTo(sx, sy - 5.2);
        ctx.lineTo(sx, sy + 5.2);
        ctx.strokeStyle = PALETTE.rgba('boneParchment', 0.68);
        ctx.lineWidth = 0.7;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(sx, sy, 2.2, 0, TWO_PI);
        ctx.fillStyle = PALETTE.rgba('boneParchment', 0.92);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(sx, sy, 2.1, 0, TWO_PI);
        ctx.strokeStyle = PALETTE.rgba('slateVeil', 0.52);
        ctx.lineWidth = 0.85;
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  // Bottom-Center: Drowning Struggle Seismograph / ECG Filament Waveform from gestureFossils
  function drawBottomCenterSeismograph(ctx, st, startX, endX, centerY) {
    var spanW = endX - startX;
    var samples = 160;
    var waveY = new Float32Array(samples);
    var fossils = st.gestureFossils || [];

    // Baseline physiological breath & heartbeat micro-tremor
    var bpmScale = (st.heartbeatBpm || 48) / 48.0;
    for (var i = 0; i < samples; i++) {
      var u = i / (samples - 1);
      var env = Math.sin(u * Math.PI);
      var hbPhase = (u * 3.5 * bpmScale + (st.heartbeatPhase || 0)) % 1.0;
      var beatSpike = Math.exp(-Math.pow((hbPhase - 0.14) / 0.025, 2)) * 12.0 - Math.exp(-Math.pow((hbPhase - 0.19) / 0.020, 2)) * 7.5;
      var breathDrift = Math.sin(u * Math.PI * 2.5 + (st.breathPhase || 0) * TWO_PI) * 3.2;
      waveY[i] = (beatSpike + breathDrift) * env;
    }

    // Superimpose recorded sunken gesture fossils as trembling seismograph struggle spikes
    if (fossils.length > 0) {
      for (var fIdx = 0; fIdx < fossils.length; fIdx++) {
        var f = fossils[fIdx];
        var pts = f && f.points ? f.points : null;
        if (!pts || pts.length < 4) {
          continue;
        }
        var weight = (0.55 + 0.45 * (f.tension || 0.6)) / Math.sqrt(fossils.length);
        for (var s = 0; s < samples; s++) {
          var su = s / (samples - 1);
          var fPos = su * (pts.length - 1);
          var p0 = Math.floor(fPos);
          var p1 = Math.min(pts.length - 1, p0 + 1);
          var pPrev = Math.max(0, p0 - 1);
          var dy = pts[p1].y - pts[p0].y;
          var dx = pts[p1].x - pts[p0].x;
          var d2y = (pts[p1].y - 2 * pts[p0].y + pts[pPrev].y);
          var displacement = ((pts[p0].y - 0.5) * 36.0 + (dy * 120.0) + (d2y * 185.0) + (dx * 48.0)) * weight;
          var win = Math.sin(su * Math.PI);
          waveY[s] += MATH.clamp(displacement, -42, 42) * win;
        }
      }
    }

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Subtle horizontal calibration hairline & end dew-nodes
    ctx.beginPath();
    ctx.moveTo(startX, centerY);
    ctx.lineTo(endX, centerY);
    ctx.strokeStyle = PALETTE.rgba('slateVeil', 0.25);
    ctx.lineWidth = 0.8;
    ctx.stroke();

    ctx.fillStyle = PALETTE.rgba('mercuryFog', 0.48);
    ctx.beginPath();
    ctx.arc(startX, centerY, 2.0, 0, TWO_PI);
    ctx.arc(endX, centerY, 2.0, 0, TWO_PI);
    ctx.fill();

    // Trace seismograph path (tightened vertical amplitude for dual-track gallery harmony)
    ctx.beginPath();
    for (var k = 0; k < samples; k++) {
      var px = startX + (k / (samples - 1)) * spanW;
      var py = centerY + MATH.clamp(waveY[k] * 0.72, -32, 32);
      if (k === 0) {
        ctx.moveTo(px, py);
      } else {
        ctx.lineTo(px, py);
      }
    }

    // Soft teal-silver glow under-trace
    ctx.strokeStyle = PALETTE.rgba('drownedTeal', 0.36);
    ctx.lineWidth = 4.0;
    ctx.stroke();

    ctx.strokeStyle = PALETTE.rgba('mercuryFog', 0.44);
    ctx.lineWidth = 1.65;
    ctx.stroke();

    // Razor-sharp trembling bone-parchment needle filament
    ctx.strokeStyle = PALETTE.rgba('boneParchment', 0.82);
    ctx.lineWidth = 0.85;
    ctx.stroke();

    ctx.restore();
  }

  // Bottom-Center Lower Track: Stage 14/16 Clinical Hypothermia & Grief Thermal-Loss Curve (zero digits)
  function drawHypothermiaCurve(ctx, st, startX, endX, baseY) {
    var spanW = Math.max(40, endX - startX);
    var curveH = 38;
    var topY = baseY - curveH;
    var samples = 96;

    var warmthNow = typeof st.bodyWarmth === 'number' ? MATH.clamp01(st.bodyWarmth) : 1.0;
    var maxWarmth = (st.psyche && typeof st.psyche.maxWarmth === 'number') ? MATH.clamp01(st.psyche.maxWarmth) : 1.0;
    var grief = MATH.clamp01(st.griefEntropy || 0);
    var purkinje = MATH.clamp01(st.purkinjeFactor || 0);
    var qfProg = MATH.clamp01(st.quietFloorProgress || 0);
    var knocks = Math.max(0, Math.min(7, Math.floor(st.knockCount || 0)));

    var startVal = Math.max(0.28, Math.max(maxWarmth, warmthNow));
    var endVal = MATH.clamp01(warmthNow * (1.0 - qfProg * 0.25));
    var decayExp = 1.15 + grief * 1.65 + purkinje * 0.55;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Thermal ceiling hairline (initial warmth reference, fragile #9C7863 amber-rose tint)
    ctx.beginPath();
    ctx.moveTo(startX, topY);
    ctx.lineTo(endX, topY);
    ctx.strokeStyle = 'rgba(156,120,99,0.16)';
    ctx.lineWidth = 0.7;
    ctx.stroke();

    // Scotopic thermal floor baseline datum
    ctx.beginPath();
    ctx.moveTo(startX, baseY);
    ctx.lineTo(endX, baseY);
    ctx.strokeStyle = PALETTE.rgba('slateVeil', 0.28);
    ctx.lineWidth = 0.85;
    ctx.stroke();

    // Subtle knock exhaustion notches along baseline (max 7 silent frost ticks, zero Arabic digits)
    if (knocks > 0) {
      for (var kn = 0; kn < knocks; kn++) {
        var ku = (kn + 1) / 8.0;
        var kx = startX + ku * spanW;
        ctx.beginPath();
        ctx.moveTo(kx, baseY - 2.2);
        ctx.lineTo(kx, baseY + 3.2);
        ctx.strokeStyle = PALETTE.rgba(kn >= 6 ? 'drownedTeal' : 'mercuryFog', kn >= 6 ? 0.52 : 0.34);
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
    }

    // Build descending hypothermia curve coordinates
    var xs = new Float32Array(samples);
    var ys = new Float32Array(samples);
    for (var i = 0; i < samples; i++) {
      var u = i / (samples - 1);
      var curveT = 1.0 - Math.pow(1.0 - u, decayExp);
      var thermal = startVal + (endVal - startVal) * curveT;
      // Micro physiological chill ripple near transition
      var shiver = Math.sin(u * Math.PI * 7.0 + grief * 5.0) * (0.018 + 0.024 * (1.0 - warmthNow)) * Math.sin(u * Math.PI);
      var val = MATH.clamp01(thermal + shiver);
      xs[i] = startX + u * spanW;
      ys[i] = baseY - val * curveH;
    }

    // Subtle frost-haze area fill underneath thermal-loss curve
    ctx.beginPath();
    ctx.moveTo(xs[0], baseY);
    for (var a = 0; a < samples; a++) {
      ctx.lineTo(xs[a], ys[a]);
    }
    ctx.lineTo(xs[samples - 1], baseY);
    ctx.closePath();
    var fillGrad = ctx.createLinearGradient(startX, topY, endX, baseY);
    fillGrad.addColorStop(0.0, 'rgba(156,120,99,0.08)');
    fillGrad.addColorStop(0.55, PALETTE.rgba('drownedTeal', 0.07));
    fillGrad.addColorStop(1.0, 'rgba(5,7,11,0)');
    ctx.fillStyle = fillGrad;
    ctx.fill();

    // Horizontal chromatic gradient along curve: fragile palm warmth (#9C7863) -> Purkinje slate -> drowned frost
    var strokeGrad = ctx.createLinearGradient(startX, baseY, endX, baseY);
    strokeGrad.addColorStop(0.0, 'rgba(156,120,99,' + (0.42 + 0.34 * startVal) + ')');
    strokeGrad.addColorStop(0.48, 'rgba(118,132,142,0.68)');
    strokeGrad.addColorStop(1.0, PALETTE.rgba(endVal < 0.25 ? 'mercuryFog' : 'boneParchment', 0.76));

    ctx.beginPath();
    for (var j = 0; j < samples; j++) {
      if (j === 0) {
        ctx.moveTo(xs[j], ys[j]);
      } else {
        ctx.lineTo(xs[j], ys[j]);
      }
    }
    ctx.strokeStyle = PALETTE.rgba('drownedTeal', 0.28);
    ctx.lineWidth = 3.2;
    ctx.stroke();

    ctx.strokeStyle = strokeGrad;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Initial warm ember dot (left) & terminal frost crystal diamond (right)
    ctx.beginPath();
    ctx.arc(xs[0], ys[0], 2.0, 0, TWO_PI);
    ctx.fillStyle = 'rgba(156,120,99,0.72)';
    ctx.fill();

    var ex = xs[samples - 1];
    var ey = ys[samples - 1];
    ctx.beginPath();
    ctx.moveTo(ex, ey - 3.6);
    ctx.lineTo(ex + 3.6, ey);
    ctx.lineTo(ex, ey + 3.6);
    ctx.lineTo(ex - 3.6, ey);
    ctx.closePath();
    ctx.fillStyle = PALETTE.rgba(endVal < 0.25 ? 'mercuryFog' : 'boneParchment', 0.86);
    ctx.fill();

    ctx.restore();
  }

  function extractValidGlyphLine(raw) {
    var sculptor = SOMNUS.glyphSculptor;
    if (!sculptor || typeof sculptor.getGlyph !== 'function' || !raw) {
      return null;
    }
    var chars = [];
    if (Array.isArray(raw)) {
      for (var i = 0; i < raw.length; i++) {
        var c = raw[i];
        if (typeof c === 'string' && c.length > 0 && c !== ' ') {
          chars.push(c);
        }
      }
    } else if (typeof raw === 'string') {
      for (var k = 0; k < raw.length; k++) {
        var ch = raw.charAt(k);
        if (ch && ch !== ' ' && ch !== '\t' && ch !== '/' && ch !== '·') {
          chars.push(ch);
        }
      }
    }
    if (chars.length < 2 || chars.length > 4) {
      return null;
    }
    for (var j = 0; j < chars.length; j++) {
      if (!sculptor.getGlyph(chars[j])) {
        return null;
      }
    }
    return chars;
  }

  function chooseInscriptionCouplet(st) {
    if ((st.quietFloorProgress || 0) > 0.35) {
      return PLATE_INSCRIPTIONS.quiet;
    }
    if ((st.echoExhaustion || 0) >= 0.95) {
      return PLATE_INSCRIPTIONS.exhausted;
    }
    // Prefer the exact live broken couplet witnessed at shutter release when complete
    if (st.glyph) {
      var liveUpper = extractValidGlyphLine(st.glyph.upperText);
      var liveLower = extractValidGlyphLine(st.glyph.lowerText);
      if (liveUpper && liveLower) {
        return {
          upper: liveUpper,
          lower: liveLower
        };
      }
    }
    if ((st.griefEntropy || 0) > 0.55 || (typeof st.bodyWarmth === 'number' && st.bodyWarmth < 0.25)) {
      return PLATE_INSCRIPTIONS.warmth;
    }
    if ((st.schismIntensity || 0) > 0.45) {
      return PLATE_INSCRIPTIONS.schism;
    }
    if (st.falseAwakening && st.falseAwakening.count > 0 && captureCount % 2 === 1) {
      return PLATE_INSCRIPTIONS.awakening;
    }
    return PLATE_INSCRIPTIONS.water;
  }

  function stampBrokenCoupletInscription(targetCtx, couplet, rightEdgeX, centerY) {
    if (!couplet || !couplet.upper || !couplet.lower) {
      return;
    }
    // Upper line slightly offset left & higher; lower line offset right & half-step lower
    stampSculptedInscription(targetCtx, couplet.upper, rightEdgeX - 46, centerY - 38, 36, 40, 11, 0.88);
    // Hairline silver-halide dividing filament
    targetCtx.save();
    targetCtx.beginPath();
    targetCtx.moveTo(rightEdgeX - 252, centerY + 2);
    targetCtx.lineTo(rightEdgeX - 16, centerY - 2);
    targetCtx.strokeStyle = PALETTE.rgba('slateVeil', 0.36);
    targetCtx.lineWidth = 0.75;
    targetCtx.stroke();
    targetCtx.restore();
    stampSculptedInscription(targetCtx, couplet.lower, rightEdgeX, centerY + 26, 36, 40, 11, 0.94);
  }

  function triggerDownloadFromCanvas(plateCanvas, dreamLayer) {
    var fileName = 'drowned-sleep-plate-L' + Math.max(1, Math.floor(dreamLayer || 1)) + '.png';

    function dispatchAnchor(href, isBlobUrl) {
      if (!global.document || !global.document.body) {
        return;
      }
      var link = global.document.createElement('a');
      link.download = fileName;
      link.href = href;
      link.style.display = 'none';
      global.document.body.appendChild(link);
      try {
        link.click();
      } catch (_clickErr) {
        // Ignore headless / restricted click errors
      }
      global.document.body.removeChild(link);
      if (isBlobUrl && global.URL && typeof global.URL.revokeObjectURL === 'function') {
        global.setTimeout(function () {
          try {
            global.URL.revokeObjectURL(href);
          } catch (_revErr) {
            // Ignore
          }
        }, 1800);
      }
    }

    function cleanupCanvas() {
      plateCanvas.width = 1;
      plateCanvas.height = 1;
    }

    if (typeof plateCanvas.toBlob === 'function') {
      try {
        plateCanvas.toBlob(function (blob) {
          if (blob && global.URL && typeof global.URL.createObjectURL === 'function') {
            var objUrl = global.URL.createObjectURL(blob);
            dispatchAnchor(objUrl, true);
          } else {
            try {
              dispatchAnchor(plateCanvas.toDataURL('image/png'), false);
            } catch (_urlErr) {
              // Ignore
            }
          }
          cleanupCanvas();
        }, 'image/png');
        return fileName;
      } catch (_blobErr) {
        // Fall through to toDataURL
      }
    }

    try {
      dispatchAnchor(plateCanvas.toDataURL('image/png'), false);
    } catch (_fallbackErr) {
      // Ignore
    }
    cleanupCanvas();
    return fileName;
  }

  // Called synchronously at the end of webglEngine.render() for guaranteed 0-black-screen capture
  function executeSyncCapture(glCanvas, overlayCanvas) {
    if (!global.document || !glCanvas) {
      return false;
    }
    var st = SOMNUS.state;
    var srcW = Math.max(1, glCanvas.width || 1600);
    var srcH = Math.max(1, glCanvas.height || 900);
    var aspect = MATH.clamp(srcW / srcH, 0.55, 2.45);

    var imgW = PLATE_W - BORDER_PX * 2;
    var imgH = Math.round(imgW / aspect);
    var plateH = BORDER_PX + imgH + BOTTOM_MARGIN_PX;

    var plateCanvas = global.document.createElement('canvas');
    plateCanvas.width = PLATE_W;
    plateCanvas.height = plateH;
    var pCtx = plateCanvas.getContext('2d', { alpha: false });
    if (!pCtx) {
      return false;
    }

    var rng = makeRng(Math.floor((st.time || 1) * 1000) + captureCount * 997);

    // 1. Deep wet-plate charcoal archival paper base (#090B0F)
    pCtx.fillStyle = '#090B0F';
    pCtx.fillRect(0, 0, PLATE_W, plateH);

    // Subtle darkroom archival paper tone gradient in bottom margin
    var paperGrad = pCtx.createLinearGradient(0, BORDER_PX + imgH, 0, plateH);
    paperGrad.addColorStop(0.0, '#090B0F');
    paperGrad.addColorStop(1.0, PALETTE.abyss.hex);
    pCtx.fillStyle = paperGrad;
    pCtx.fillRect(0, BORDER_PX + imgH, PLATE_W, BOTTOM_MARGIN_PX);

    // Procedural archival cotton-rag fibers & exhibition gallery column hairlines
    drawArchivalMatTexture(pCtx, PLATE_W, plateH, BORDER_PX, imgW, imgH, rng);

    // 2. Synchronously composite live WebGL 2 scene (full Stage 13 darkroomFrag optics) + clean 2D overlay
    pCtx.imageSmoothingEnabled = true;
    try {
      pCtx.drawImage(glCanvas, BORDER_PX, BORDER_PX, imgW, imgH);
      if (overlayCanvas && overlayCanvas.width > 0 && overlayCanvas.height > 0) {
        pCtx.drawImage(overlayCanvas, BORDER_PX, BORDER_PX, imgW, imgH);
      }
    } catch (_drawErr) {
      // Ignore rare tainted canvas
    }

    // 3. Collodion wet-plate vignette, corner oxidation, micro-scratches & darkroom easel marks
    drawCollodionOverlay(pCtx, BORDER_PX, BORDER_PX, imgW, imgH, rng);

    var footerCenterY = BORDER_PX + imgH + Math.round(BOTTOM_MARGIN_PX * 0.51);
    var telemetryStartX = BORDER_PX + 424;
    var telemetryEndX = PLATE_W - BORDER_PX - 400;

    // 4. Bottom-Left: Real Earth Moon Phase Etching + DreamLayer Eclipse Rings + 7 Stardust Marks
    drawBottomLeftAstronomyEtching(pCtx, st, BORDER_PX + 10, footerCenterY);

    // 5. Bottom-Center Dual-Track Telemetry: Struggle ECG Filament (upper) + Clinical Hypothermia Curve (lower)
    drawBottomCenterSeismograph(pCtx, st, telemetryStartX, telemetryEndX, footerCenterY - 26);
    drawHypothermiaCurve(pCtx, st, telemetryStartX, telemetryEndX, footerCenterY + 56);

    // 6. Bottom-Right: Zero-Font 19x17 Sculpted Silver-Halide Two-Line Broken Couplet Rubbing Inscription
    var mainCouplet = chooseInscriptionCouplet(st);
    stampBrokenCoupletInscription(pCtx, mainCouplet, PLATE_W - BORDER_PX - 10, footerCenterY - 12);
    stampSculptedInscription(pCtx, PLATE_INSCRIPTIONS.seal, PLATE_W - BORDER_PX - 246, footerCenterY + 58, 18, 20, 5, 0.56);

    captureCount += 1;
    var fileName = triggerDownloadFromCanvas(plateCanvas, st.dreamLayer);

    if (EVENTS.ARCHIVE_CAPTURED) {
      SOMNUS.emit(EVENTS.ARCHIVE_CAPTURED, {
        fileName: fileName,
        width: PLATE_W,
        height: plateH,
        dreamLayer: st.dreamLayer || 1,
        realMoonPhase: st.realMoonPhase,
        fossilCount: st.gestureFossils ? st.gestureFossils.length : 0,
        captureCount: captureCount,
        time: st.time
      });
    }
    return true;
  }

  function triggerCapture(source) {
    var st = SOMNUS.state;
    if (ritualActive) {
      return false;
    }
    ritualActive = true;
    ritualElapsed = 0;
    ritualWhisperFired = false;
    st.shutterFlash = 0;
    st.captureRequested = true;

    if (st.archiveAperture) {
      st.archiveAperture.holding = false;
      st.archiveAperture.holdSec = 0;
      st.archiveAperture.progress = 0;
    }

    if (EVENTS.ARCHIVE_SHUTTER) {
      SOMNUS.emit(EVENTS.ARCHIVE_SHUTTER, {
        source: source || 'aperture',
        dreamLayer: st.dreamLayer || 1,
        time: st.time
      });
    }
    return true;
  }

  function init() {
    if (initialized) {
      return;
    }
    initialized = true;
    if (EVENTS.MEMORY_RESET) {
      SOMNUS.on(EVENTS.MEMORY_RESET, function () {
        ritualActive = false;
        ritualElapsed = 0;
        ritualWhisperFired = false;
        SOMNUS.state.archiveUnlocked = false;
        SOMNUS.state.shutterFlash = 0;
        SOMNUS.state.captureRequested = false;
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

    // Silent unlock condition aligned with the 5-minute tragic arc
    if (!st.archiveUnlocked) {
      var discCount = (st.guidance && typeof st.guidance.discoveredCount === 'number') ? st.guidance.discoveredCount : 0;
      if (
        discCount >= 4 ||
        (st.dreamLayer || 1) >= 3 ||
        (st.quietFloorProgress || 0) > 0.45 ||
        (st.totalSubmergedSec || 0) >= 180 ||
        (st.griefEntropy || 0) >= 0.55
      ) {
        st.archiveUnlocked = true;
      }
    }

    // 1.4s Wet-Plate Darkroom Shutter Exposure Ritual
    if (ritualActive) {
      ritualElapsed += safeDt;
      if (ritualElapsed < SHUTTER_CLOSE_END) {
        var uClose = MATH.clamp01(ritualElapsed / SHUTTER_CLOSE_END);
        st.shutterFlash = MATH.smootherstep(0.0, 1.0, uClose);
      } else if (ritualElapsed < RITUAL_DURATION) {
        if (!ritualWhisperFired) {
          ritualWhisperFired = true;
          var chars = ARCHIVE_WHISPERS[whisperIdx % ARCHIVE_WHISPERS.length];
          whisperIdx += 1;
          SOMNUS.emit(EVENTS.GLYPH_WHISPER, {
            source: 'archive-plate',
            chars: chars,
            x: 0.50,
            y: 0.58,
            duration: 3.8
          });
        }
        var uOpen = MATH.clamp01((ritualElapsed - SHUTTER_CLOSE_END) / (RITUAL_DURATION - SHUTTER_CLOSE_END));
        // Slow darkroom tray re-emergence
        st.shutterFlash = 1.0 - MATH.viscousSettle(uOpen, 2.2);
      } else {
        ritualActive = false;
        ritualElapsed = 0;
        st.shutterFlash = 0;
      }
    } else if (st.shutterFlash > 0.001) {
      st.shutterFlash = MATH.expDecay(st.shutterFlash, 4.0, safeDt);
    }
  }

  SOMNUS.dreamArchive = {
    isStub: false,
    stage: 16,
    PLATE_W: PLATE_W,
    BORDER_PX: BORDER_PX,
    BOTTOM_MARGIN_PX: BOTTOM_MARGIN_PX,
    init: init,
    update: update,
    triggerCapture: triggerCapture,
    executeSyncCapture: executeSyncCapture,
    getStatus: function () {
      var st = SOMNUS.state;
      return {
        unlocked: !!st.archiveUnlocked,
        ritualActive: ritualActive,
        shutterFlash: st.shutterFlash || 0,
        captureCount: captureCount
      };
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);

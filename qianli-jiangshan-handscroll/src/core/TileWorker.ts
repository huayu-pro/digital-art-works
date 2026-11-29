import * as Comlink from 'comlink';

export interface SynthesizedTileResult {
  sectionIndex: number;
  lod: number;
  bitmap: ImageBitmap;
  width: number;
  height: number;
  byteSize: number;
}

export interface SlicedCustomScroll {
  totalWidth: number;
  totalHeight: number;
  tiles: Array<{
    index: number;
    bitmap: ImageBitmap;
    width: number;
    height: number;
  }>;
}

const activeControllers = new Map<string, AbortController>();

// Deterministic seeded pseudo-random helper for faithful reproducible Song brushwork
function hash1(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

function noise1D(x: number, seed: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return hash1(i + seed * 57.0) * (1 - u) + hash1(i + 1 + seed * 57.0) * u;
}

function fbm1D(x: number, seed: number): number {
  let v = 0;
  let a = 0.52;
  let freq = 1;
  for (let o = 0; o < 4; o++) {
    v += a * noise1D(x * freq, seed + o * 19.3);
    freq *= 2.07;
    a *= 0.48;
  }
  return v;
}

/**
 * Evaluates the authentic 6-section macro silhouette of Wang Ximeng's
 * "A Thousand Li of Rivers and Mountains" along global normalized u (0=left end .. 1=right start).
 */
function evaluateScrollRidge(u: number, layer: 'far' | 'mid' | 'main' | 'near'): number {
  // Authentic compositional envelope across the 6 sections (from right u=1 to left u=0):
  // Start (0.83..1.0): Rising opening mountain cluster + village
  // 1e (0.67..0.83): Deep misty valley + high cliff waterfall around u=0.762
  // Bridge (0.50..0.67): Expansive river basin spanned by the Cross-Pavilion Long Bridge (u=0.628..0.576)
  // 1c (0.33..0.50): Grandest central towering peak massif (u=0.45..0.38) + mountain temple
  // River1 (0.17..0.33): Wide serene Song estuary with lone fishing boats & distant shoals
  // End (0.00..0.17): Final sculpted coastal cliff and lone coda peak (u=0.062)
  const startCluster = Math.exp(-Math.pow((u - 0.91) / 0.065, 2)) * 0.62;
  const valleyCliff = Math.exp(-Math.pow((u - 0.765) / 0.058, 2)) * 0.78;
  const bridgeHeadlandR = Math.exp(-Math.pow((u - 0.665) / 0.032, 2)) * 0.46;
  const bridgeHeadlandL = Math.exp(-Math.pow((u - 0.545) / 0.034, 2)) * 0.52;
  const centralMassif = Math.exp(-Math.pow((u - 0.435) / 0.075, 2)) * 0.94
    + Math.exp(-Math.pow((u - 0.372) / 0.045, 2)) * 0.72;
  const riverIsland = Math.exp(-Math.pow((u - 0.22) / 0.048, 2)) * 0.34;
  const endPeak = Math.exp(-Math.pow((u - 0.068) / 0.046, 2)) * 0.72;

  const macro = Math.min(
    1.0,
    startCluster + valleyCliff + bridgeHeadlandR + bridgeHeadlandL + centralMassif + riverIsland + endPeak
  );

  if (layer === 'far') {
    return 0.44 + macro * 0.34 + (fbm1D(u * 26.0, 11) - 0.45) * 0.14;
  }
  if (layer === 'mid') {
    return 0.36 + macro * 0.38 + (fbm1D(u * 38.0, 29) - 0.48) * 0.16;
  }
  if (layer === 'main') {
    return 0.25 + macro * 0.44 + (fbm1D(u * 54.0, 47) - 0.5) * 0.15;
  }
  // Near foreground rocky banks & pine knolls (only along shoreline pockets)
  const nearPockets =
    Math.exp(-Math.pow((u - 0.95) / 0.035, 2)) * 0.24
    + Math.exp(-Math.pow((u - 0.81) / 0.030, 2)) * 0.22
    + Math.exp(-Math.pow((u - 0.67) / 0.025, 2)) * 0.20
    + Math.exp(-Math.pow((u - 0.48) / 0.038, 2)) * 0.25
    + Math.exp(-Math.pow((u - 0.19) / 0.032, 2)) * 0.21
    + Math.exp(-Math.pow((u - 0.05) / 0.030, 2)) * 0.22;
  return 0.07 + nearPockets + (fbm1D(u * 70.0, 83) - 0.5) * 0.07;
}

function drawSongPineTree(
  ctx: OffscreenCanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  seed: number,
  isAutumn: boolean
): void {
  const trunkH = (12 + hash1(seed * 3.7) * 14) * scale;
  const lean = (hash1(seed * 7.1) - 0.5) * 6 * scale;

  // Gnarled ink-ochre trunk & branches
  ctx.strokeStyle = 'rgba(46, 35, 24, 0.85)';
  ctx.lineWidth = Math.max(0.9, 1.35 * scale);
  ctx.beginPath();
  ctx.moveTo(x, y + 2 * scale);
  ctx.quadraticCurveTo(x + lean * 0.4, y - trunkH * 0.5, x + lean, y - trunkH);
  ctx.stroke();

  // Song layered foliage fans (crisp brush dabs + pine needle strokes, never blobby ovals)
  const tiers = 3 + Math.floor(hash1(seed * 11.3) * 2);
  for (let tier = 0; tier < tiers; tier++) {
    const ty = y - trunkH * (0.58 + (tier / Math.max(1, tiers)) * 0.52);
    const tx = x + lean * (0.5 + tier * 0.16) + (hash1(seed + tier * 5.3) - 0.5) * 7 * scale;
    const fanW = (7.5 - tier * 1.1 + hash1(seed + tier * 2.1) * 3.5) * scale;

    // Fine ink branchlet
    ctx.strokeStyle = 'rgba(42, 34, 24, 0.65)';
    ctx.lineWidth = Math.max(0.6, 0.8 * scale);
    ctx.beginPath();
    ctx.moveTo(x + lean * (0.4 + tier * 0.15), ty + 1.5 * scale);
    ctx.lineTo(tx, ty);
    ctx.stroke();

    // Fine radiating Song foliage needles / cinnabar-ochre autumn leaf clusters
    const needles = 9;
    for (let n = 0; n < needles; n++) {
      const frac = n / (needles - 1) - 0.5;
      const angle = -Math.PI * 0.5 + frac * 2.05;
      const len = fanW * (0.62 + 0.38 * (1 - Math.abs(frac) * 1.5));
      const nx = tx + Math.cos(angle) * len;
      const ny = ty + Math.sin(angle) * len * 0.58;
      if (isAutumn) {
        ctx.fillStyle = n % 2 === 0 ? 'rgba(164, 72, 42, 0.82)' : 'rgba(186, 118, 52, 0.78)';
        ctx.beginPath();
        ctx.arc(nx, ny, Math.max(1.1, 1.7 * scale), 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.strokeStyle = n % 3 === 0 ? 'rgba(22, 58, 44, 0.90)' : 'rgba(38, 86, 62, 0.84)';
        ctx.lineWidth = Math.max(0.85, 1.25 * scale);
        ctx.beginPath();
        ctx.moveTo(tx, ty + 0.8 * scale);
        ctx.lineTo(nx, ny);
        ctx.stroke();
      }
    }
  }
}

function drawJiehuaPavilion(
  ctx: OffscreenCanvasRenderingContext2D,
  cx: number,
  baseY: number,
  w: number,
  h: number,
  doubleEave: boolean
): void {
  // Stone foundation plinth
  ctx.fillStyle = '#b9a583';
  ctx.fillRect(cx - w * 0.44, baseY - h * 0.14, w * 0.88, h * 0.16);

  // Warm plaster & timber walls with Song cinnabar-ochre columns
  ctx.fillStyle = '#e2d4b7';
  ctx.fillRect(cx - w * 0.36, baseY - h * 0.58, w * 0.72, h * 0.44);

  ctx.strokeStyle = '#6c3825';
  ctx.lineWidth = Math.max(0.85, w * 0.045);
  for (let p = -1; p <= 1; p++) {
    const px = cx + p * w * 0.24;
    ctx.beginPath();
    ctx.moveTo(px, baseY - h * 0.14);
    ctx.lineTo(px, baseY - h * 0.58);
    ctx.stroke();
  }

  // Lower upturned Song tiled eave
  const drawEave = (ey: number, ew: number, eh: number) => {
    ctx.fillStyle = '#334241';
    ctx.beginPath();
    ctx.moveTo(cx - ew * 0.62, ey);
    ctx.quadraticCurveTo(cx - ew * 0.28, ey - eh * 0.25, cx, ey - eh);
    ctx.quadraticCurveTo(cx + ew * 0.28, ey - eh * 0.25, cx + ew * 0.62, ey);
    ctx.quadraticCurveTo(cx, ey + eh * 0.14, cx - ew * 0.62, ey);
    ctx.closePath();
    ctx.fill();

    // Crisp roof ridge line
    ctx.strokeStyle = '#1f2827';
    ctx.lineWidth = Math.max(0.7, w * 0.03);
    ctx.beginPath();
    ctx.moveTo(cx - ew * 0.22, ey - eh * 0.82);
    ctx.lineTo(cx + ew * 0.22, ey - eh * 0.82);
    ctx.stroke();
  };

  drawEave(baseY - h * 0.56, w, h * 0.46);
  if (doubleEave) {
    ctx.fillStyle = '#dfd0b2';
    ctx.fillRect(cx - w * 0.24, baseY - h * 0.94, w * 0.48, h * 0.22);
    drawEave(baseY - h * 0.92, w * 0.76, h * 0.36);
  }
}

/**
 * Renders one seamless authentic Northern Song blue-green landscape tile on an OffscreenCanvas
 * (zero main-thread jank, crisp mineral pigments, pima-cun ridges, river basins, cross-bridge, waterfalls, villages & boats).
 */
function renderAuthenticSectionTile(
  sectionIndex: number,
  width: number,
  height: number
): OffscreenCanvas {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const uRight = 1.0 - sectionIndex / 6.0;
  const uLeft = 1.0 - (sectionIndex + 1) / 6.0;
  const uSpan = uRight - uLeft;

  // 1. Aged Palace Museum Song Silk Ground (#d4c4a2 with organic warp/weft patina)
  const silkGrad = ctx.createLinearGradient(0, 0, 0, height);
  silkGrad.addColorStop(0.0, '#d8c9a8');
  silkGrad.addColorStop(0.32, '#d4c4a2');
  silkGrad.addColorStop(0.68, '#cfbd97');
  silkGrad.addColorStop(1.0, '#cab68d');
  ctx.fillStyle = silkGrad;
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = 'rgba(136, 112, 76, 0.04)';
  for (let y = 0; y < height; y += 3) {
    ctx.fillRect(0, y, width, 1);
  }

  const toX = (u: number) => ((u - uLeft) / uSpan) * width;
  const toY = (v: number) => (1.0 - v) * height;
  const stepPx = Math.max(2, Math.floor(width / 220));

  // 2. Far Distant Celadon-Azurite Peaks (Z1 mist-veiled horizon ranges)
  ctx.beginPath();
  ctx.moveTo(0, height * 0.75);
  for (let x = 0; x <= width + stepPx; x += stepPx) {
    const u = uLeft + (x / width) * uSpan;
    ctx.lineTo(x, toY(evaluateScrollRidge(u, 'far')));
  }
  ctx.lineTo(width, height * 0.75);
  ctx.closePath();
  const farGrad = ctx.createLinearGradient(0, height * 0.14, 0, height * 0.68);
  farGrad.addColorStop(0.0, 'rgba(62, 108, 114, 0.68)');
  farGrad.addColorStop(0.42, 'rgba(104, 132, 116, 0.44)');
  farGrad.addColorStop(0.84, 'rgba(208, 192, 158, 0.10)');
  farGrad.addColorStop(1.0, 'rgba(208, 192, 158, 0.0)');
  ctx.fillStyle = farGrad;
  ctx.fill();

  // 3. Mid-Range Ochre & Malachite Ridges (Layered Song mineral washes + inner ridge folds)
  const midXs: number[] = [];
  const midYs: number[] = [];
  ctx.beginPath();
  ctx.moveTo(0, height * 0.76);
  for (let x = 0; x <= width + stepPx; x += stepPx) {
    const u = uLeft + (x / width) * uSpan;
    const y = toY(evaluateScrollRidge(u, 'mid'));
    midXs.push(x);
    midYs.push(y);
    ctx.lineTo(x, y);
  }
  ctx.lineTo(width, height * 0.76);
  ctx.closePath();
  const midGrad = ctx.createLinearGradient(0, height * 0.14, 0, height * 0.78);
  midGrad.addColorStop(0.0, '#1f546b');   // Mineral azurite summit
  midGrad.addColorStop(0.24, '#2d7158');  // Malachite stone-green
  midGrad.addColorStop(0.56, '#79814c');  // Olive-malachite blend
  midGrad.addColorStop(0.76, '#b0864d');  // Warm ochre base
  midGrad.addColorStop(1.0, 'rgba(208, 190, 153, 0.0)');
  ctx.fillStyle = midGrad;
  ctx.fill();

  // Mid-ridge crisp ink contour
  ctx.strokeStyle = 'rgba(28, 34, 32, 0.42)';
  ctx.lineWidth = Math.max(0.8, height / 520);
  ctx.beginPath();
  for (let i = 0; i < midXs.length; i++) {
    if (i === 0) ctx.moveTo(midXs[i], midYs[i]);
    else ctx.lineTo(midXs[i], midYs[i]);
  }
  ctx.stroke();

  // 4. Primary Hero Massif with Wang Ximeng Pima-Cun & Layered Azurite/Malachite/Ochre Facets
  const ridgeXs: number[] = [];
  const ridgeYs: number[] = [];
  ctx.beginPath();
  ctx.moveTo(0, height * 0.74);
  for (let x = 0; x <= width + stepPx; x += stepPx) {
    const u = uLeft + (x / width) * uSpan;
    const y = toY(evaluateScrollRidge(u, 'main'));
    ridgeXs.push(x);
    ridgeYs.push(y);
    ctx.lineTo(x, y);
  }
  ctx.lineTo(width, height * 0.74);
  ctx.closePath();

  const mainGrad = ctx.createLinearGradient(0, height * 0.12, 0, height * 0.74);
  mainGrad.addColorStop(0.0, '#1a4a64');  // Deep Palace azurite peak
  mainGrad.addColorStop(0.22, '#246654'); // Luminous malachite facet
  mainGrad.addColorStop(0.46, '#487954'); // Soft green mineral wash
  mainGrad.addColorStop(0.68, '#a67f48'); // Raw ochre foothill
  mainGrad.addColorStop(0.92, '#c5a673'); // Sunlit sandy rock toe
  mainGrad.addColorStop(1.0, 'rgba(210, 192, 156, 0.0)');
  ctx.fillStyle = mainGrad;
  ctx.fill();

  // Layered mineral azurite summit caps + sunlit ochre cliff shoulders (authentic Song "青绿重彩")
  for (let i = 4; i < ridgeXs.length - 4; i += 6) {
    const x = ridgeXs[i];
    const y = ridgeYs[i];
    const u = uLeft + (x / width) * uSpan;
    const isPeak = y < ridgeYs[i - 3] && y < ridgeYs[i + 3];
    if (isPeak || i % 18 === 0) {
      const capW = (18 + hash1(u * 419.0) * 28) * (height / 512);
      const capH = (26 + hash1(u * 613.0) * 44) * (height / 512);
      const capGrad = ctx.createLinearGradient(x, y, x, y + capH);
      capGrad.addColorStop(0.0, 'rgba(20, 74, 102, 0.72)');
      capGrad.addColorStop(0.45, 'rgba(34, 108, 82, 0.56)');
      capGrad.addColorStop(1.0, 'rgba(176, 134, 77, 0.0)');
      ctx.fillStyle = capGrad;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x - capW * 0.65, y + capH * 0.45, x - capW, y + capH);
      ctx.lineTo(x + capW * 0.9, y + capH * 0.92);
      ctx.quadraticCurveTo(x + capW * 0.5, y + capH * 0.35, x, y);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Fine crisp ink-bone ridge contour (铁线描 / 披麻皴轮廓)
  ctx.strokeStyle = 'rgba(28, 26, 22, 0.72)';
  ctx.lineWidth = Math.max(1.0, height / 420);
  ctx.beginPath();
  for (let i = 0; i < ridgeXs.length; i++) {
    if (i === 0) ctx.moveTo(ridgeXs[i], ridgeYs[i]);
    else ctx.lineTo(ridgeXs[i], ridgeYs[i]);
  }
  ctx.stroke();

  // Dense multi-pass Pima-cun (hemp-fiber) & Fupi-cun rock striations following slope tangents
  for (let i = 2; i < ridgeXs.length - 2; i++) {
    const x = ridgeXs[i];
    const y = ridgeYs[i];
    const slope = (ridgeYs[i + 1] - ridgeYs[i - 1]) / Math.max(1, ridgeXs[i + 1] - ridgeXs[i - 1]);
    const u = uLeft + (x / width) * uSpan;
    const len = (0.055 + hash1(u * 317.0 + i) * 0.16) * height;
    const drift = Math.max(-1.6, Math.min(1.6, slope)) * 22 * (height / 512);

    ctx.strokeStyle =
      i % 5 === 0
        ? 'rgba(20, 44, 54, 0.36)'
        : i % 3 === 0
        ? 'rgba(34, 52, 38, 0.28)'
        : 'rgba(84, 62, 36, 0.24)';
    ctx.lineWidth = Math.max(0.65, (0.7 + hash1(i * 17.3) * 0.6) * (height / 512));
    ctx.beginPath();
    ctx.moveTo(x, y + 1.5);
    ctx.quadraticCurveTo(x + drift * 0.55, y + len * 0.5, x + drift, y + len);
    ctx.stroke();
  }

  // 5. Authentic Serene River Basin (clean aged silk water band)
  const waterGrad = ctx.createLinearGradient(0, height * 0.58, 0, height * 0.94);
  waterGrad.addColorStop(0.0, 'rgba(214, 200, 168, 0.0)');
  waterGrad.addColorStop(0.2, 'rgba(215, 201, 169, 0.88)');
  waterGrad.addColorStop(0.75, 'rgba(210, 195, 162, 0.93)');
  waterGrad.addColorStop(1.0, 'rgba(205, 189, 154, 0.70)');
  ctx.fillStyle = waterGrad;
  ctx.fillRect(0, height * 0.58, width, height * 0.36);

  // Delicate Song river-wave hairline ink strokes
  ctx.strokeStyle = 'rgba(116, 102, 78, 0.19)';
  ctx.lineWidth = Math.max(0.65, height / 640);
  for (let r = 0; r < 26; r++) {
    const rx = hash1(sectionIndex * 41 + r * 7.1) * width;
    const ry = height * (0.63 + hash1(sectionIndex * 19 + r * 11.3) * 0.24);
    const rw = width * (0.035 + hash1(r * 5.7) * 0.07);
    ctx.beginPath();
    ctx.moveTo(rx, ry);
    ctx.quadraticCurveTo(rx + rw * 0.5, ry - 1.6, rx + rw, ry);
    ctx.stroke();
  }

  // 6. Iconic Section 2 & 4 Authentic Cliff Waterfalls (fine multi-strand silk cascades)
  const waterfalls = [
    { u: 0.762, vTop: 0.68, vBot: 0.40 },
    { u: 0.448, vTop: 0.72, vBot: 0.43 },
  ];
  for (const wf of waterfalls) {
    if (wf.u >= uLeft - 0.02 && wf.u <= uRight + 0.02) {
      const wx = toX(wf.u);
      const y1 = toY(wf.vTop);
      const y2 = toY(wf.vBot);
      for (let strand = -1; strand <= 1; strand++) {
        const sx = wx + strand * Math.max(1.5, width * 0.0025);
        const wfGrad = ctx.createLinearGradient(sx, y1, sx, y2);
        wfGrad.addColorStop(0.0, 'rgba(238, 231, 212, 0.90)');
        wfGrad.addColorStop(0.7, 'rgba(229, 221, 198, 0.78)');
        wfGrad.addColorStop(1.0, 'rgba(218, 208, 182, 0.10)');
        ctx.strokeStyle = wfGrad;
        ctx.lineWidth = Math.max(1.2, width * (strand === 0 ? 0.0042 : 0.0022));
        ctx.beginPath();
        ctx.moveTo(sx, y1);
        ctx.bezierCurveTo(sx - 3, (y1 + y2) * 0.4, sx + 4, (y1 + y2) * 0.72, sx - 1.5, y2);
        ctx.stroke();
      }
    }
  }

  // 7. Iconic Section 3 Cross-Pavilion Long Bridge (十字亭长桥 u=0.562..0.648, v=0.315)
  if (uLeft <= 0.66 && uRight >= 0.55) {
    const bx1 = toX(0.648);
    const bx2 = toX(0.562);
    const by = toY(0.315);
    const bSpan = bx1 - bx2;
    const sc = height / 512;

    // Wooden piers with cross-bracing
    ctx.strokeStyle = '#3f2d1c';
    ctx.lineWidth = Math.max(1.1, 1.5 * sc);
    const pierCount = 14;
    for (let p = 0; p <= pierCount; p++) {
      const px = bx2 + (bSpan * p) / pierCount;
      ctx.beginPath();
      ctx.moveTo(px - 1.2 * sc, by);
      ctx.lineTo(px - 2.0 * sc, by + 26 * sc);
      ctx.moveTo(px + 1.2 * sc, by);
      ctx.lineTo(px + 2.0 * sc, by + 26 * sc);
      ctx.stroke();
    }

    // Bridge deck & Song cinnabar timber balustrade
    ctx.fillStyle = '#c4a87e';
    ctx.fillRect(bx2, by - 3 * sc, bSpan, 4.5 * sc);
    ctx.strokeStyle = '#5c3c24';
    ctx.lineWidth = Math.max(1.2, 1.6 * sc);
    ctx.beginPath();
    ctx.moveTo(bx2, by - 6.5 * sc);
    ctx.lineTo(bx1, by - 6.5 * sc);
    ctx.moveTo(bx2, by + 1.5 * sc);
    ctx.lineTo(bx1, by + 1.5 * sc);
    ctx.stroke();

    // Central Cross-Pavilion (十字亭) with double Song eaves at u = 0.624
    drawJiehuaPavilion(ctx, toX(0.624), by + 1 * sc, Math.max(24, width * 0.052), Math.max(24, height * 0.088), true);
  }

  // 8. Authentic Valley Cottages, Mountain Temple & Pavilions (crisp Jiehua architecture)
  const villages = [
    { u: 0.945, v: 0.34, grand: false },
    { u: 0.812, v: 0.42, grand: true },
    { u: 0.514, v: 0.44, grand: false },
    { u: 0.462, v: 0.52, grand: true },
    { u: 0.415, v: 0.37, grand: false },
    { u: 0.188, v: 0.36, grand: false },
  ];
  for (const vil of villages) {
    if (vil.u >= uLeft - 0.03 && vil.u <= uRight + 0.03) {
      const vx = toX(vil.u);
      const vy = toY(vil.v);
      const sc = height / 512;
      drawJiehuaPavilion(ctx, vx, vy, 22 * sc, 20 * sc, vil.grand);
      drawJiehuaPavilion(ctx, vx - 20 * sc, vy + 5 * sc, 16 * sc, 14 * sc, false);
      drawJiehuaPavilion(ctx, vx + 19 * sc, vy + 4 * sc, 15 * sc, 13 * sc, false);
    }
  }

  // 9. Authentic Lone Fishing Boats on the River (delicate Song timber skiffs)
  const boats = [
    { u: 0.878, v: 0.28 },
    { u: 0.592, v: 0.24 },
    { u: 0.305, v: 0.25 },
    { u: 0.242, v: 0.28 },
    { u: 0.125, v: 0.30 },
  ];
  for (const bt of boats) {
    if (bt.u >= uLeft - 0.02 && bt.u <= uRight + 0.02) {
      const bx = toX(bt.u);
      const by = toY(bt.v);
      const s = height / 460;
      ctx.fillStyle = '#483420';
      ctx.beginPath();
      ctx.moveTo(bx - 12 * s, by);
      ctx.quadraticCurveTo(bx, by + 3.8 * s, bx + 12 * s, by - 0.6 * s);
      ctx.lineTo(bx + 8.5 * s, by - 2.4 * s);
      ctx.lineTo(bx - 8.5 * s, by - 2.2 * s);
      ctx.closePath();
      ctx.fill();

      // Woven bamboo awning & standing boatman silhouette
      ctx.fillStyle = '#ba9d71';
      ctx.beginPath();
      ctx.arc(bx - 1.5 * s, by - 2.4 * s, 3.6 * s, Math.PI, 0);
      ctx.fill();
      ctx.strokeStyle = '#33261a';
      ctx.lineWidth = Math.max(0.7, 0.9 * s);
      ctx.beginPath();
      ctx.moveTo(bx + 5.5 * s, by - 2 * s);
      ctx.lineTo(bx + 5.5 * s, by - 6.2 * s);
      ctx.moveTo(bx + 5.5 * s, by - 5.2 * s);
      ctx.lineTo(bx + 10.5 * s, by + 1.8 * s); // bamboo punt pole
      ctx.stroke();
    }
  }

  // 10. Foreground Near-Bank Slopes & Authentic Song Pine Clusters (Z4 foreground knolls)
  const nearXs: number[] = [];
  const nearYs: number[] = [];
  ctx.beginPath();
  ctx.moveTo(0, height);
  for (let x = 0; x <= width + stepPx; x += stepPx) {
    const u = uLeft + (x / width) * uSpan;
    const y = toY(evaluateScrollRidge(u, 'near'));
    nearXs.push(x);
    nearYs.push(y);
    ctx.lineTo(x, y);
  }
  ctx.lineTo(width, height);
  ctx.closePath();
  const nearGrad = ctx.createLinearGradient(0, height * 0.68, 0, height);
  nearGrad.addColorStop(0.0, '#2c6148');
  nearGrad.addColorStop(0.36, '#7e683f');
  nearGrad.addColorStop(0.78, '#b59460');
  nearGrad.addColorStop(1.0, 'rgba(205, 189, 154, 0.35)');
  ctx.fillStyle = nearGrad;
  ctx.fill();

  // Crisp rocky shoreline contour on near banks
  ctx.strokeStyle = 'rgba(34, 30, 22, 0.55)';
  ctx.lineWidth = Math.max(0.9, height / 480);
  ctx.beginPath();
  for (let i = 0; i < nearXs.length; i++) {
    if (i === 0) ctx.moveTo(nearXs[i], nearYs[i]);
    else ctx.lineTo(nearXs[i], nearYs[i]);
  }
  ctx.stroke();

  // Crisp Northern Song pine-needle clusters & vermilion-ochre autumn trees along ridges & banks
  const treeScale = height / 512;
  for (let t = 0; t < 56; t++) {
    const tu = uLeft + hash1(sectionIndex * 97 + t * 13.7) * uSpan;
    const tx = toX(tu);
    const isNear = t % 2 === 0;
    const baseV = isNear ? evaluateScrollRidge(tu, 'near') : evaluateScrollRidge(tu, 'main') * 0.80;
    if (!isNear && baseV < 0.38) continue; // Keep open river surface clean
    const ty = toY(baseV);
    const sc = (isNear ? 0.92 : 0.64) * (0.78 + hash1(t * 23.1) * 0.55) * treeScale;
    const isAutumn = t % 7 === 0;
    drawSongPineTree(ctx, tx, ty, sc, sectionIndex * 100 + t, isAutumn);
  }

  return canvas;
}

const tileWorkerApi = {
  async synthesizeSectionTile(
    sectionIndex: number,
    lod: number,
    width: number,
    height: number
  ): Promise<SynthesizedTileResult> {
    const canvas = renderAuthenticSectionTile(sectionIndex, width, height);
    const bitmap = await createImageBitmap(canvas, {
      imageOrientation: 'flipY',
      premultiplyAlpha: 'none',
    });
    const result: SynthesizedTileResult = {
      sectionIndex,
      lod,
      bitmap,
      width,
      height,
      byteSize: width * height * 4,
    };
    return Comlink.transfer(result, [bitmap]);
  },

  async fetchAndDecodeTile(key: string, url: string): Promise<ImageBitmap | null> {
    const prev = activeControllers.get(key);
    if (prev) prev.abort();
    const controller = new AbortController();
    activeControllers.set(key, controller);
    try {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) return null;
      const blob = await response.blob();
      const bitmap = await createImageBitmap(blob, {
        imageOrientation: 'flipY',
        premultiplyAlpha: 'none',
      });
      activeControllers.delete(key);
      return Comlink.transfer(bitmap, [bitmap]);
    } catch {
      activeControllers.delete(key);
      return null;
    }
  },

  abortTile(key: string): void {
    const ctrl = activeControllers.get(key);
    if (ctrl) {
      ctrl.abort();
      activeControllers.delete(key);
    }
  },

  async sliceCustomScrollFile(blob: Blob, maxTileDim = 2048): Promise<SlicedCustomScroll> {
    const fullBitmap = await createImageBitmap(blob);
    const totalWidth = fullBitmap.width;
    const totalHeight = fullBitmap.height;
    const sliceCount = Math.max(1, Math.min(6, Math.ceil(totalWidth / maxTileDim)));
    const sliceW = Math.ceil(totalWidth / sliceCount);
    const targetH = Math.min(totalHeight, maxTileDim);
    const targetW = Math.min(sliceW, maxTileDim);

    const tiles: SlicedCustomScroll['tiles'] = [];
    const transferables: Transferable[] = [];

    for (let i = 0; i < sliceCount; i++) {
      const sx = i * sliceW;
      const sw = Math.min(sliceW, totalWidth - sx);
      const off = new OffscreenCanvas(targetW, targetH);
      const ctx = off.getContext('2d');
      if (ctx) {
        ctx.drawImage(fullBitmap, sx, 0, sw, totalHeight, 0, 0, targetW, targetH);
      }
      const bmp = await createImageBitmap(off, {
        imageOrientation: 'flipY',
        premultiplyAlpha: 'none',
      });
      tiles.push({ index: i, bitmap: bmp, width: targetW, height: targetH });
      transferables.push(bmp);
    }

    fullBitmap.close();
    return Comlink.transfer({ totalWidth, totalHeight, tiles }, transferables);
  },
};

export type TileWorkerAPI = typeof tileWorkerApi;

Comlink.expose(tileWorkerApi);

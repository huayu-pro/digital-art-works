import type { PlateImageBlendConfig, PlateStyleVariant } from '@/data/exhibition';
import { clamp } from '@/lib/math';

export interface LoadedPlateImage {
  image: HTMLImageElement;
  /** true 表示支持像素级 getImageData 明暗轮廓提取；false 表示无 CORS 头远端图，自动走滤镜安全兜底 */
  corsSafe: boolean;
}

/** 确定性伪随机生成器，确保每幅程序化画作与光学纹理在任意分辨率下保持策展级构图 */
function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp255(v: number): number {
  return Math.max(0, Math.min(255, v));
}

const grainCache = new Map<string, HTMLCanvasElement>();

/** 生成并缓存可平铺的银盐 / CCD 胶片颗粒离屏纹理 */
export function getGrainTile(monochrome: boolean, seed: number): HTMLCanvasElement {
  const key = `${monochrome ? 'mono' : 'ccd'}-${seed}`;
  const cached = grainCache.get(key);
  if (cached) return cached;

  const size = 140;
  const tile = document.createElement('canvas');
  tile.width = size;
  tile.height = size;
  const ctx = tile.getContext('2d');
  if (!ctx) return tile;

  const img = ctx.createImageData(size, size);
  const data = img.data;
  const rand = createRng(seed);

  for (let i = 0; i < data.length; i += 4) {
    // 双随机平均趋近自然胶片银盐高斯颗粒分布
    const n = (rand() + rand() - 1) * 0.5 + 0.5;
    if (monochrome) {
      const v = Math.round(n * 255);
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = Math.min(255, v + 4);
      data[i + 3] = 255;
    } else {
      // 老式 CCD 轻微青绿/暖黄三色微噪点
      const r = Math.round(clamp255((n + (rand() - 0.5) * 0.22) * 255));
      const g = Math.round(clamp255((n + (rand() - 0.5) * 0.18 + 0.03) * 255));
      const b = Math.round(clamp255((n + (rand() - 0.5) * 0.24 + 0.02) * 255));
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  grainCache.set(key, tile);
  return tile;
}

/** 获取各切片专属的暗房显影前沿光晕 RGB */
export function getVariantAccentRgb(variant: PlateStyleVariant): string {
  switch (variant) {
    case 'brookelynn':
      return '237, 235, 228';
    case 'lopez-yao':
      return '255, 118, 66';
    case 'tran-hinami':
      return '242, 198, 146';
    case 'is0film-digi':
      return '242, 184, 114';
  }
}

/* ============================================================================
   一、离线纯程序化策展艺术画作（imageUrl 留空或加载失败时的零依赖呈现）
   ============================================================================ */

function paintBrookelynnBase(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const rand = createRng(10101);

  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#070709');
  bg.addColorStop(0.32, '#131720');
  bg.addColorStop(0.54, '#242934');
  bg.addColorStop(0.74, '#101319');
  bg.addColorStop(1, '#050507');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const mist = ctx.createRadialGradient(w * 0.47, h * 0.43, w * 0.03, w * 0.47, h * 0.43, w * 0.62);
  mist.addColorStop(0, 'rgba(237, 235, 228, 0.72)');
  mist.addColorStop(0.28, 'rgba(186, 190, 199, 0.36)');
  mist.addColorStop(0.62, 'rgba(105, 112, 126, 0.12)');
  mist.addColorStop(1, 'rgba(7, 7, 9, 0)');
  ctx.fillStyle = mist;
  ctx.fillRect(0, 0, w, h);

  const mist2 = ctx.createRadialGradient(w * 0.64, h * 0.36, 4, w * 0.64, h * 0.36, w * 0.42);
  mist2.addColorStop(0, 'rgba(237, 235, 228, 0.35)');
  mist2.addColorStop(0.55, 'rgba(155, 160, 171, 0.10)');
  mist2.addColorStop(1, 'rgba(7, 7, 9, 0)');
  ctx.fillStyle = mist2;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  for (let i = 0; i < 68; i++) {
    const sx = rand() * w;
    const sw = 1.5 + rand() * (w * 0.042);
    const sy = rand() * h * 0.45;
    const sh = h * (0.28 + rand() * 0.62);
    const bright = rand() > 0.42;
    const alpha = bright ? 0.03 + rand() * 0.11 : 0.05 + rand() * 0.18;

    const streak = ctx.createLinearGradient(0, sy, 0, sy + sh);
    if (bright) {
      streak.addColorStop(0, 'rgba(237, 235, 228, 0)');
      streak.addColorStop(0.28, `rgba(220, 222, 228, ${alpha.toFixed(3)})`);
      streak.addColorStop(0.66, `rgba(155, 160, 171, ${(alpha * 0.6).toFixed(3)})`);
      streak.addColorStop(1, 'rgba(7, 7, 9, 0)');
    } else {
      streak.addColorStop(0, 'rgba(7, 7, 9, 0)');
      streak.addColorStop(0.35, `rgba(7, 7, 9, ${alpha.toFixed(3)})`);
      streak.addColorStop(0.75, `rgba(12, 14, 19, ${(alpha * 0.8).toFixed(3)})`);
      streak.addColorStop(1, 'rgba(7, 7, 9, 0)');
    }
    ctx.fillStyle = streak;
    ctx.fillRect(sx - sw / 2, sy, sw, sh);
  }
  ctx.restore();

  ctx.save();
  ctx.fillStyle = 'rgba(10, 11, 15, 0.82)';
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, h * 0.71);
  const steps = 28;
  for (let i = 0; i <= steps; i++) {
    const x = (i / steps) * w;
    const spire = Math.sin(i * 1.9) * h * 0.045 + (rand() - 0.5) * h * 0.075;
    const y = h * 0.72 - Math.abs(spire) * (i > 9 && i < 19 ? 0.35 : 1.0);
    ctx.lineTo(x, y);
  }
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.filter = 'blur(3px)';
  ctx.fill();
  ctx.restore();

  const fx = w * 0.46;
  const headY = h * 0.52;
  const headR = Math.min(w, h) * 0.036;

  ctx.save();
  const blurPasses = [
    { blur: 16, alpha: 0.42, scale: 1.24 },
    { blur: 7, alpha: 0.62, scale: 1.08 },
    { blur: 2.5, alpha: 0.85, scale: 1.0 },
  ];
  for (const pass of blurPasses) {
    ctx.save();
    ctx.filter = `blur(${pass.blur}px)`;
    ctx.fillStyle = `rgba(7, 7, 9, ${pass.alpha})`;

    ctx.beginPath();
    ctx.arc(fx, headY, headR * pass.scale, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(fx - headR * 2.1 * pass.scale, headY + headR * 1.45);
    ctx.quadraticCurveTo(fx, headY + headR * 0.85, fx + headR * 2.1 * pass.scale, headY + headR * 1.45);
    ctx.lineTo(fx + headR * 2.65 * pass.scale, h * 0.88);
    ctx.lineTo(fx - headR * 2.55 * pass.scale, h * 0.88);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  const echo = ctx.createLinearGradient(0, h * 0.44, 0, h * 0.92);
  echo.addColorStop(0, 'rgba(237, 235, 228, 0.14)');
  echo.addColorStop(0.5, 'rgba(155, 160, 171, 0.06)');
  echo.addColorStop(1, 'rgba(7, 7, 9, 0.55)');
  ctx.fillStyle = echo;
  ctx.fillRect(fx - headR * 4.5, h * 0.44, headR * 9, h * 0.48);

  paintBrookelynnOpticalOverlay(ctx, w, h, 1.0);
}

function paintLopezYaoBase(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const rand = createRng(20202);

  const bg = ctx.createLinearGradient(0, 0, w * 0.22, h);
  bg.addColorStop(0, '#070E2D');
  bg.addColorStop(0.38, '#1238B5');
  bg.addColorStop(0.62, '#1A1328');
  bg.addColorStop(0.84, '#2A0D0B');
  bg.addColorStop(1, '#070709');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const cobaltWave = ctx.createRadialGradient(w * 0.22, h * 0.24, 10, w * 0.24, h * 0.28, w * 0.65);
  cobaltWave.addColorStop(0, 'rgba(28, 76, 224, 0.92)');
  cobaltWave.addColorStop(0.45, 'rgba(18, 56, 181, 0.68)');
  cobaltWave.addColorStop(1, 'rgba(18, 56, 181, 0)');
  ctx.fillStyle = cobaltWave;
  ctx.fillRect(0, 0, w, h);

  const flameSurge = ctx.createRadialGradient(w * 0.74, h * 0.56, 8, w * 0.72, h * 0.58, w * 0.56);
  flameSurge.addColorStop(0, 'rgba(255, 68, 26, 0.96)');
  flameSurge.addColorStop(0.32, 'rgba(242, 184, 114, 0.56)');
  flameSurge.addColorStop(0.66, 'rgba(255, 68, 26, 0.22)');
  flameSurge.addColorStop(1, 'rgba(7, 7, 9, 0)');
  ctx.fillStyle = flameSurge;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const horizonGlow = ctx.createLinearGradient(0, h * 0.56, w, h * 0.44);
  horizonGlow.addColorStop(0, 'rgba(18, 56, 181, 0.22)');
  horizonGlow.addColorStop(0.38, 'rgba(255, 68, 26, 0.66)');
  horizonGlow.addColorStop(0.64, 'rgba(242, 184, 114, 0.85)');
  horizonGlow.addColorStop(0.86, 'rgba(255, 68, 26, 0.52)');
  horizonGlow.addColorStop(1, 'rgba(18, 56, 181, 0.12)');
  ctx.filter = 'blur(18px)';
  ctx.fillStyle = horizonGlow;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.62);
  ctx.bezierCurveTo(w * 0.32, h * 0.5, w * 0.62, h * 0.64, w, h * 0.46);
  ctx.lineTo(w, h * 0.66);
  ctx.bezierCurveTo(w * 0.62, h * 0.74, w * 0.32, h * 0.64, 0, h * 0.72);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // 逆光旷野剪影与人物轮廓
  const sx = w * 0.36;
  const headY = h * 0.61;
  const r = Math.min(w, h) * 0.044;

  const rim = ctx.createRadialGradient(sx, headY + r * 1.2, r * 0.3, sx, headY + r * 1.2, r * 5.2);
  rim.addColorStop(0, 'rgba(242, 184, 114, 0.58)');
  rim.addColorStop(0.42, 'rgba(255, 68, 26, 0.28)');
  rim.addColorStop(1, 'rgba(7, 7, 9, 0)');
  ctx.fillStyle = rim;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.fillStyle = '#07070A';
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, h * 0.84);
  ctx.quadraticCurveTo(w * 0.35, h * 0.78, w * 0.68, h * 0.86);
  ctx.quadraticCurveTo(w * 0.86, h * 0.89, w, h * 0.82);
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.arc(sx, headY, r * 0.88, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(sx - r * 1.75, headY + r * 1.35);
  ctx.quadraticCurveTo(sx - r * 0.2, headY + r * 0.85, sx + r * 1.85, headY + r * 1.25);
  ctx.quadraticCurveTo(sx + r * 2.55, headY + r * 0.55, sx + r * 3.1, headY + r * 0.72);
  ctx.lineTo(sx + r * 2.25, headY + r * 2.4);
  ctx.lineTo(sx + r * 2.35, h);
  ctx.lineTo(sx - r * 2.2, h);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // 星云光斑与粒子纹理叠层
  void rand();
  paintLopezYaoOpticalOverlay(ctx, w, h, 1.0);
}

function paintMonetSunlightBase(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const rand = createRng(30303);

  const sky = ctx.createLinearGradient(0, 0, w * 0.35, h);
  sky.addColorStop(0, '#5A695E');
  sky.addColorStop(0.28, '#939D90');
  sky.addColorStop(0.55, '#C8BDAE');
  sky.addColorStop(0.78, '#4F6154');
  sky.addColorStop(1, '#1E2D25');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  const sunWash = ctx.createRadialGradient(w * 0.26, h * 0.24, 6, w * 0.32, h * 0.3, w * 0.78);
  sunWash.addColorStop(0, 'rgba(246, 236, 218, 0.88)');
  sunWash.addColorStop(0.32, 'rgba(242, 184, 114, 0.56)');
  sunWash.addColorStop(0.68, 'rgba(214, 158, 138, 0.22)');
  sunWash.addColorStop(1, 'rgba(44, 64, 53, 0)');
  ctx.fillStyle = sunWash;
  ctx.fillRect(0, 0, w, h);

  const impressionistPalette = [
    [244, 238, 226],
    [242, 192, 132],
    [229, 186, 174],
    [214, 206, 189],
    [152, 172, 155],
    [94, 118, 102],
    [62, 84, 71],
    [194, 180, 172],
  ];

  ctx.save();
  ctx.filter = 'blur(8px)';
  for (let i = 0; i < 65; i++) {
    const cx = rand() * w;
    const cy = rand() * h;
    const verticalBias = cy / h;
    const colorIdx = verticalBias < 0.48 ? Math.floor(rand() * 4) : 3 + Math.floor(rand() * 5);
    const [r, g, b] = impressionistPalette[colorIdx];
    const rx = (0.045 + rand() * 0.085) * w;
    const ry = rx * (0.36 + rand() * 0.42);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((rand() - 0.5) * 0.5);
    ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${(0.14 + rand() * 0.22).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  ctx.save();
  ctx.filter = 'blur(1.4px)';
  for (let i = 0; i < 420; i++) {
    const cx = rand() * w;
    const cy = rand() * h;
    const verticalBias = cy / h;
    let colorIdx = Math.floor(rand() * impressionistPalette.length);
    if (verticalBias < 0.45 && rand() < 0.72) {
      colorIdx = Math.floor(rand() * 4);
    } else if (verticalBias > 0.68 && rand() < 0.68) {
      colorIdx = 4 + Math.floor(rand() * 3);
    }

    const [r, g, b] = impressionistPalette[colorIdx];
    const rx = (0.008 + rand() * 0.022) * w;
    const ry = rx * (0.24 + rand() * 0.38);
    const angle = (verticalBias > 0.68 ? 0 : -0.24) + (rand() - 0.5) * 0.55;
    const alpha = 0.14 + rand() * 0.26;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  const blossomClusters = [
    { x: w * 0.24, y: h * 0.54, scale: 1.0, tint: '237, 232, 222' },
    { x: w * 0.66, y: h * 0.46, scale: 1.18, tint: '245, 224, 206' },
    { x: w * 0.78, y: h * 0.66, scale: 0.92, tint: '242, 198, 168' },
    { x: w * 0.44, y: h * 0.72, scale: 0.82, tint: '237, 235, 228' },
  ];

  ctx.save();
  for (const cluster of blossomClusters) {
    ctx.strokeStyle = 'rgba(34, 52, 42, 0.38)';
    ctx.lineWidth = 1.6 * cluster.scale;
    ctx.beginPath();
    ctx.moveTo(cluster.x + (rand() - 0.5) * 18, h);
    ctx.quadraticCurveTo(
      cluster.x + (rand() - 0.5) * 28,
      cluster.y + h * 0.22,
      cluster.x,
      cluster.y,
    );
    ctx.stroke();

    const petals = 6;
    const baseR = Math.min(w, h) * 0.048 * cluster.scale;
    ctx.save();
    ctx.filter = 'blur(3px)';
    for (let p = 0; p < petals; p++) {
      const a = (p / petals) * Math.PI * 2 + rand() * 0.4;
      const px = cluster.x + Math.cos(a) * baseR * 0.75;
      const py = cluster.y + Math.sin(a) * baseR * 0.65;
      const grad = ctx.createRadialGradient(px, py, 0, px, py, baseR);
      grad.addColorStop(0, `rgba(${cluster.tint}, 0.62)`);
      grad.addColorStop(0.55, 'rgba(242, 184, 114, 0.24)');
      grad.addColorStop(1, `rgba(${cluster.tint}, 0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(px, py, baseR, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
  ctx.restore();

  paintMonetOpticalOverlay(ctx, w, h, 1.0);
}

function paintForestCcdBase(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const rand = createRng(40404);

  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#14221F');
  bg.addColorStop(0.38, '#213630');
  bg.addColorStop(0.62, '#1C2C2A');
  bg.addColorStop(0.84, '#132022');
  bg.addColorStop(1, '#0C1416');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const clearing = ctx.createRadialGradient(w * 0.64, h * 0.24, 6, w * 0.62, h * 0.3, w * 0.68);
  clearing.addColorStop(0, 'rgba(237, 235, 228, 0.86)');
  clearing.addColorStop(0.24, 'rgba(242, 206, 152, 0.48)');
  clearing.addColorStop(0.56, 'rgba(66, 102, 88, 0.22)');
  clearing.addColorStop(1, 'rgba(18, 30, 28, 0)');
  ctx.fillStyle = clearing;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.filter = 'blur(2px)';
  for (let i = 0; i < 14; i++) {
    const tx = (i / 13) * w + (rand() - 0.5) * (w * 0.06);
    const tw = w * (0.012 + rand() * 0.026);
    const alpha = 0.22 + rand() * 0.42;
    ctx.fillStyle = `rgba(14, 24, 21, ${alpha.toFixed(2)})`;
    ctx.fillRect(tx - tw / 2, 0, tw, h * 0.68);
  }
  ctx.restore();

  const waterTop = h * 0.64;
  const waterGrad = ctx.createLinearGradient(0, waterTop, 0, h);
  waterGrad.addColorStop(0, 'rgba(26, 46, 44, 0.72)');
  waterGrad.addColorStop(0.45, 'rgba(18, 35, 36, 0.88)');
  waterGrad.addColorStop(1, 'rgba(10, 18, 20, 0.96)');
  ctx.fillStyle = waterGrad;
  ctx.fillRect(0, waterTop, w, h - waterTop);

  ctx.save();
  ctx.strokeStyle = 'rgba(13, 24, 20, 0.72)';
  for (let b = 0; b < 7; b++) {
    const startX = b < 4 ? rand() * w * 0.45 : w * (0.68 + rand() * 0.34);
    const endX = startX + (b < 4 ? 1 : -1) * w * (0.18 + rand() * 0.24);
    const endY = h * (0.14 + rand() * 0.22);
    ctx.lineWidth = 1.2 + rand() * 1.6;
    ctx.beginPath();
    ctx.moveTo(startX, -4);
    ctx.quadraticCurveTo((startX + endX) * 0.5, endY * 0.55, endX, endY);
    ctx.stroke();
  }

  ctx.filter = 'blur(2.2px)';
  for (let i = 0; i < 220; i++) {
    const lx = rand() * w;
    const inLightGap = lx > w * 0.48 && lx < w * 0.72;
    const maxY = inLightGap ? h * 0.14 : h * 0.34;
    const ly = Math.pow(rand(), 1.35) * maxY;
    const lr = (0.008 + rand() * 0.022) * Math.min(w, h);
    const alpha = 0.38 + rand() * 0.46;
    ctx.fillStyle =
      rand() > 0.3
        ? `rgba(14, 26, 22, ${alpha.toFixed(2)})`
        : `rgba(28, 48, 40, ${(alpha * 0.85).toFixed(2)})`;
    ctx.beginPath();
    ctx.ellipse(lx, ly, lr * 1.6, lr * 0.62, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  paintForestCcdOpticalOverlay(ctx, w, h, 1.0);
}

/* ============================================================================
   二、可叠加的脉络专属程序化光学纹理层（同时服务纯程序化画作与真图混合显影）
   ============================================================================ */

function paintBrookelynnOpticalOverlay(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  strength: number,
): void {
  const s = clamp(strength, 0.15, 1);
  const rand = createRng(10188);

  // 真图混合模式下叠加柔和竖向快门拖影轻丝
  if (s < 0.99) {
    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    for (let i = 0; i < 24; i++) {
      const sx = rand() * w;
      const sw = 1.5 + rand() * (w * 0.032);
      const sy = rand() * h * 0.4;
      const sh = h * (0.32 + rand() * 0.56);
      const alpha = (0.06 + rand() * 0.12) * s;
      const grad = ctx.createLinearGradient(0, sy, 0, sy + sh);
      grad.addColorStop(0, 'rgba(237, 235, 228, 0)');
      grad.addColorStop(0.42, `rgba(220, 222, 228, ${alpha.toFixed(3)})`);
      grad.addColorStop(1, 'rgba(7, 7, 9, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(sx - sw / 2, sy, sw, sh);
    }
    ctx.restore();
  }

  // 胶片暗房细微竖向划痕
  ctx.save();
  ctx.strokeStyle = `rgba(237, 235, 228, ${(0.11 * s).toFixed(3)})`;
  ctx.lineWidth = 0.7;
  for (let i = 0; i < 6; i++) {
    const lx = w * (0.12 + rand() * 0.76);
    ctx.beginPath();
    ctx.moveTo(lx, h * rand() * 0.25);
    ctx.lineTo(lx + (rand() - 0.5) * 2, h * (0.65 + rand() * 0.35));
    ctx.stroke();
  }
  ctx.restore();

  // 粗粝高感光度黑白银盐颗粒 + 强暗角
  const grainTile = getGrainTile(true, 10199);
  const pattern = ctx.createPattern(grainTile, 'repeat');
  if (pattern) {
    ctx.save();
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = 0.44 * s;
    ctx.fillStyle = pattern;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  const vig = ctx.createRadialGradient(
    w * 0.48,
    h * 0.48,
    w * 0.18,
    w * 0.5,
    h * 0.5,
    Math.max(w, h) * 0.72,
  );
  vig.addColorStop(0, 'rgba(7, 7, 9, 0)');
  vig.addColorStop(0.68, `rgba(7, 7, 9, ${(0.34 * s).toFixed(3)})`);
  vig.addColorStop(1, `rgba(5, 5, 7, ${(0.86 * s).toFixed(3)})`);
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);
}

function paintLopezYaoOpticalOverlay(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  strength: number,
): void {
  const s = clamp(strength, 0.15, 1);
  const rand = createRng(20244);

  // 真图模式下增加边缘钴蓝 × 炽焰漏光气旋
  if (s < 0.99) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const cobaltLeak = ctx.createRadialGradient(w * 0.15, h * 0.2, 4, w * 0.18, h * 0.24, w * 0.62);
    cobaltLeak.addColorStop(0, `rgba(18, 56, 181, ${(0.52 * s).toFixed(3)})`);
    cobaltLeak.addColorStop(1, 'rgba(18, 56, 181, 0)');
    ctx.fillStyle = cobaltLeak;
    ctx.fillRect(0, 0, w, h);

    const flameLeak = ctx.createRadialGradient(w * 0.84, h * 0.72, 4, w * 0.8, h * 0.7, w * 0.58);
    flameLeak.addColorStop(0, `rgba(255, 68, 26, ${(0.56 * s).toFixed(3)})`);
    flameLeak.addColorStop(0.45, `rgba(242, 184, 114, ${(0.24 * s).toFixed(3)})`);
    flameLeak.addColorStop(1, 'rgba(255, 68, 26, 0)');
    ctx.fillStyle = flameLeak;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  // 流动半透明色散光斑
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  for (let i = 0; i < 22; i++) {
    const bx = rand() * w;
    const by = h * (0.1 + rand() * 0.72);
    const br = (0.018 + rand() * 0.075) * Math.min(w, h);
    const pick = rand();
    const g = ctx.createRadialGradient(bx, by, 0, bx, by, br);
    if (pick < 0.42) {
      g.addColorStop(0, `rgba(242, 184, 114, ${(0.55 * s).toFixed(3)})`);
      g.addColorStop(0.5, `rgba(255, 68, 26, ${(0.22 * s).toFixed(3)})`);
      g.addColorStop(1, 'rgba(255, 68, 26, 0)');
    } else if (pick < 0.75) {
      g.addColorStop(0, `rgba(237, 235, 228, ${(0.48 * s).toFixed(3)})`);
      g.addColorStop(0.45, `rgba(92, 134, 255, ${(0.24 * s).toFixed(3)})`);
      g.addColorStop(1, 'rgba(18, 56, 181, 0)');
    } else {
      g.addColorStop(0, `rgba(255, 68, 26, ${(0.62 * s).toFixed(3)})`);
      g.addColorStop(0.5, `rgba(242, 184, 114, ${(0.18 * s).toFixed(3)})`);
      g.addColorStop(1, 'rgba(7, 7, 9, 0)');
    }
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Darren Yao 星尘微粒与斜向彗星流光
  ctx.save();
  const starCount = s < 0.99 ? 54 : 82;
  for (let i = 0; i < starCount; i++) {
    const sx = rand() * w;
    const sy = rand() * h * 0.82;
    const sr = 0.6 + Math.pow(rand(), 2.2) * 2.4;
    const alpha = (0.25 + rand() * 0.72) * s;
    ctx.fillStyle =
      i % 3 === 0
        ? `rgba(242, 184, 114, ${alpha.toFixed(2)})`
        : i % 5 === 0
          ? `rgba(145, 178, 255, ${alpha.toFixed(2)})`
          : `rgba(237, 235, 228, ${alpha.toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }

  for (let i = 0; i < 4; i++) {
    const x1 = w * (0.28 + rand() * 0.42);
    const y1 = h * (0.22 + rand() * 0.34);
    const len = w * (0.14 + rand() * 0.16);
    const grad = ctx.createLinearGradient(x1, y1, x1 + len, y1 - len * 0.46);
    grad.addColorStop(0, 'rgba(242, 184, 114, 0)');
    grad.addColorStop(0.5, `rgba(237, 235, 228, ${(0.58 * s).toFixed(3)})`);
    grad.addColorStop(1, 'rgba(255, 68, 26, 0)');
    ctx.strokeStyle = grad;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x1 + len, y1 - len * 0.46);
    ctx.stroke();
  }
  ctx.restore();

  const grainTile = getGrainTile(true, 20288);
  const pattern = ctx.createPattern(grainTile, 'repeat');
  if (pattern) {
    ctx.save();
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = 0.26 * s;
    ctx.fillStyle = pattern;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
}

function paintMonetOpticalOverlay(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  strength: number,
): void {
  const s = clamp(strength, 0.15, 1);
  const rand = createRng(30355);

  // 真图混合态下在画幅外缘晕染野玫瑰柔光与春日花影散点，保留中心影像主体的同时赋予莫奈画意
  if (s < 0.99) {
    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    const roseGlow = ctx.createRadialGradient(w * 0.22, h * 0.2, 4, w * 0.3, h * 0.28, w * 0.82);
    roseGlow.addColorStop(0, `rgba(246, 236, 218, ${(0.52 * s).toFixed(3)})`);
    roseGlow.addColorStop(0.45, `rgba(242, 184, 114, ${(0.34 * s).toFixed(3)})`);
    roseGlow.addColorStop(1, 'rgba(44, 64, 53, 0)');
    ctx.fillStyle = roseGlow;
    ctx.fillRect(0, 0, w, h);

    ctx.filter = 'blur(5px)';
    for (let i = 0; i < 28; i++) {
      const edgeAngle = rand() * Math.PI * 2;
      const edgeDist = 0.34 + rand() * 0.24;
      const cx = w * (0.5 + Math.cos(edgeAngle) * edgeDist);
      const cy = h * (0.5 + Math.sin(edgeAngle) * edgeDist);
      const rx = (0.025 + rand() * 0.05) * w;
      const ry = rx * 0.45;
      ctx.fillStyle =
        i % 2 === 0
          ? `rgba(245, 224, 206, ${(0.24 * s).toFixed(3)})`
          : `rgba(242, 192, 132, ${(0.22 * s).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, rand() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 斜穿画面的日光薄雾带
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  ctx.translate(w * 0.36, h * 0.42);
  ctx.rotate(0.42);
  const veil = ctx.createLinearGradient(-w * 0.35, 0, w * 0.35, 0);
  veil.addColorStop(0, 'rgba(242, 184, 114, 0)');
  veil.addColorStop(0.45, `rgba(237, 235, 228, ${(0.28 * s).toFixed(3)})`);
  veil.addColorStop(0.62, `rgba(242, 184, 114, ${(0.22 * s).toFixed(3)})`);
  veil.addColorStop(1, 'rgba(242, 184, 114, 0)');
  ctx.fillStyle = veil;
  ctx.fillRect(-w * 0.35, -h, w * 0.7, h * 2);
  ctx.restore();

  // 温柔细胶片纸纹
  const grainTile = getGrainTile(true, 30377);
  const pattern = ctx.createPattern(grainTile, 'repeat');
  if (pattern) {
    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    ctx.globalAlpha = 0.24 * s;
    ctx.fillStyle = pattern;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
}

function paintForestCcdOpticalOverlay(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  strength: number,
): void {
  const s = clamp(strength, 0.15, 1);
  const rand = createRng(40466);

  // 丁达尔斜射光束
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const beamSeeds = [
    { topX: 0.46, spread: 0.11, alpha: 0.22 },
    { topX: 0.58, spread: 0.16, alpha: 0.34 },
    { topX: 0.68, spread: 0.12, alpha: 0.28 },
    { topX: 0.77, spread: 0.09, alpha: 0.18 },
    { topX: 0.34, spread: 0.08, alpha: 0.14 },
  ];
  for (const beam of beamSeeds) {
    const xTop = w * beam.topX;
    const xBot = xTop - w * 0.34;
    const halfWTop = w * beam.spread * 0.36;
    const halfWBot = w * beam.spread * 1.15;

    const grad = ctx.createLinearGradient(xTop, 0, xBot, h * 0.88);
    grad.addColorStop(0, `rgba(237, 235, 228, ${(beam.alpha * 1.15 * s).toFixed(3)})`);
    grad.addColorStop(0.38, `rgba(242, 184, 114, ${(beam.alpha * s).toFixed(3)})`);
    grad.addColorStop(0.78, `rgba(210, 224, 206, ${(beam.alpha * 0.32 * s).toFixed(3)})`);
    grad.addColorStop(1, 'rgba(237, 235, 228, 0)');

    ctx.save();
    ctx.filter = 'blur(8px)';
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(xTop - halfWTop, 0);
    ctx.lineTo(xTop + halfWTop, 0);
    ctx.lineTo(xBot + halfWBot, h * 0.92);
    ctx.lineTo(xBot - halfWBot, h * 0.92);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  // 下部细微横向青绿 CCD 水波纹与暖光倒影碎片
  const waterTop = h * 0.64;
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const rippleCount = s < 0.99 ? 36 : 64;
  for (let i = 0; i < rippleCount; i++) {
    const ry = waterTop + Math.pow(rand(), 1.15) * (h - waterTop);
    const depth = (ry - waterTop) / (h - waterTop);
    const rx = rand() * w;
    const rw = (0.04 + rand() * 0.16) * w * (0.55 + depth * 0.8);
    const isSunlit = rx > w * 0.24 && rx < w * 0.76 && rand() > 0.38;

    ctx.strokeStyle = isSunlit
      ? `rgba(242, 212, 166, ${((0.14 + rand() * 0.34) * s).toFixed(2)})`
      : `rgba(140, 186, 174, ${((0.08 + rand() * 0.16) * s).toFixed(2)})`;
    ctx.lineWidth = 0.8 + depth * 1.3;
    ctx.beginPath();
    ctx.moveTo(rx - rw / 2, ry);
    ctx.quadraticCurveTo(rx, ry + (rand() - 0.5) * 3.5, rx + rw / 2, ry);
    ctx.stroke();
  }
  ctx.restore();

  // 叶隙漏出的柔和 CCD 过曝圆光斑
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  for (let i = 0; i < 10; i++) {
    const gx = w * (0.36 + rand() * 0.44);
    const gy = h * (0.12 + rand() * 0.32);
    const gr = (0.015 + rand() * 0.045) * Math.min(w, h);
    const halo = ctx.createRadialGradient(gx, gy, 0, gx, gy, gr);
    halo.addColorStop(0, `rgba(237, 235, 228, ${(0.76 * s).toFixed(3)})`);
    halo.addColorStop(0.45, `rgba(242, 184, 114, ${(0.3 * s).toFixed(3)})`);
    halo.addColorStop(1, 'rgba(242, 184, 114, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(gx, gy, gr, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // 温暖旧相纸微纤维泛黄底色 + 老式三色 CCD 噪点
  ctx.save();
  ctx.globalCompositeOperation = 'soft-light';
  ctx.fillStyle = `rgba(237, 224, 198, ${(0.24 * s).toFixed(3)})`;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();

  const ccdTile = getGrainTile(false, 40499);
  const pattern = ctx.createPattern(ccdTile, 'repeat');
  if (pattern) {
    ctx.save();
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = 0.28 * s;
    ctx.fillStyle = pattern;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
}

export function paintVariantBase(
  ctx: CanvasRenderingContext2D,
  variant: PlateStyleVariant,
  w: number,
  h: number,
): void {
  switch (variant) {
    case 'brookelynn':
      paintBrookelynnBase(ctx, w, h);
      break;
    case 'lopez-yao':
      paintLopezYaoBase(ctx, w, h);
      break;
    case 'tran-hinami':
      paintMonetSunlightBase(ctx, w, h);
      break;
    case 'is0film-digi':
      paintForestCcdBase(ctx, w, h);
      break;
  }
}

/* ============================================================================
   三、真实摄影素材 (imageUrl) 无报错异步加载与多层暗房混合显影
   ============================================================================ */

function loadSingleImage(url: string, withCors: boolean, signal?: AbortSignal): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('aborted'));
      return;
    }

    const img = new Image();
    img.decoding = 'async';
    if (withCors) {
      img.crossOrigin = 'anonymous';
    }

    const cleanup = () => {
      img.onload = null;
      img.onerror = null;
      signal?.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      cleanup();
      reject(new Error('aborted'));
    };

    signal?.addEventListener('abort', onAbort, { once: true });

    img.onload = () => {
      cleanup();
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        resolve(img);
      } else {
        reject(new Error('empty-image'));
      }
    };

    img.onerror = () => {
      cleanup();
      reject(new Error('load-failed'));
    };

    img.src = url;
  });
}

function isRemoteHttpUrl(url: string): boolean {
  if (!/^https?:\/\//i.test(url)) return false;
  if (typeof window === 'undefined') return true;
  try {
    return new URL(url, window.location.href).origin !== window.location.origin;
  } catch {
    return true;
  }
}

/**
 * 健壮真图加载器：
 * - 留空直接返回 null
 * - 跨域远程地址先以 anonymous 请求（确保明暗轮廓像素提取）；失败时静默降级无 CORS 重连
 * - 全部失败或超时时零抛错返回 null，上层无缝切换纯程序化艺术画布
 */
export async function loadPlateImage(
  url?: string,
  signal?: AbortSignal,
): Promise<LoadedPlateImage | null> {
  const trimmed = url?.trim();
  if (!trimmed) return null;

  const remote = isRemoteHttpUrl(trimmed);
  if (remote) {
    try {
      const image = await loadSingleImage(trimmed, true, signal);
      return { image, corsSafe: true };
    } catch {
      if (signal?.aborted) return null;
      try {
        const image = await loadSingleImage(trimmed, false, signal);
        return { image, corsSafe: false };
      } catch {
        return null;
      }
    }
  }

  try {
    const image = await loadSingleImage(trimmed, false, signal);
    return { image, corsSafe: true };
  } catch {
    return null;
  }
}

/** 无畸变 cover 裁切绘制真实摄影素材，支持 focalPoint 焦点偏移 */
function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  w: number,
  h: number,
  focalPoint?: { x: number; y: number },
): void {
  const imgW = img.naturalWidth || w;
  const imgH = img.naturalHeight || h;
  const targetRatio = w / Math.max(h, 1);
  const srcRatio = imgW / Math.max(imgH, 1);

  let sx = 0;
  let sy = 0;
  let sw = imgW;
  let sh = imgH;

  const fx = clamp(focalPoint?.x ?? 0.5, 0, 1);
  const fy = clamp(focalPoint?.y ?? 0.5, 0, 1);

  if (srcRatio > targetRatio) {
    sw = imgH * targetRatio;
    sx = (imgW - sw) * fx;
  } else {
    sh = imgW / targetRatio;
    sy = (imgH - sh) * fy;
  }

  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
}

/**
 * 真实摄影素材 + 程序化光学纹理多层混合显影：
 * 1. Cover 构图铺底真图
 * 2. 按切片暗房色调预设微调色温与影调
 * 3. 叠合对应脉络的程序化光学纹理（银盐颗粒/撞色星云/晨雾花影/青绿 CCD 水波）
 */
export function paintVariantPhotoBlend(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  variant: PlateStyleVariant,
  w: number,
  h: number,
  blendConfig?: PlateImageBlendConfig,
): void {
  const strength = clamp(blendConfig?.textureStrength ?? 0.62, 0.15, 1);
  const grade =
    blendConfig?.grade ??
    (variant === 'brookelynn'
      ? 'mono-silver'
      : variant === 'lopez-yao'
        ? 'cobalt-ember'
        : variant === 'tran-hinami'
          ? 'monet-warm'
          : 'ccd-pine');

  ctx.save();
  ctx.fillStyle = '#070709';
  ctx.fillRect(0, 0, w, h);

  // Step 1: 真图暗房基调滤镜（兼容不支持 ctx.filter 的环境）
  if (typeof ctx.filter === 'string') {
    switch (grade) {
      case 'mono-silver':
        ctx.filter = 'grayscale(0.92) contrast(1.12) brightness(0.94)';
        break;
      case 'cobalt-ember':
        ctx.filter = 'contrast(1.08) saturate(1.14) brightness(0.92)';
        break;
      case 'monet-warm':
        ctx.filter = 'saturate(0.88) brightness(1.02) contrast(0.96)';
        break;
      case 'ccd-pine':
        ctx.filter = 'saturate(0.94) contrast(1.02) brightness(0.96)';
        break;
    }
  }
  drawCoverImage(ctx, img, w, h, blendConfig?.focalPoint);
  ctx.restore();

  // Step 2: 暗房分离色调微浸染
  ctx.save();
  if (grade === 'mono-silver') {
    ctx.globalCompositeOperation = 'color';
    ctx.fillStyle = `rgba(20, 25, 35, ${(0.45 * strength).toFixed(3)})`;
    ctx.fillRect(0, 0, w, h);
  } else if (grade === 'cobalt-ember') {
    ctx.globalCompositeOperation = 'soft-light';
    const split = ctx.createLinearGradient(0, 0, w, h);
    split.addColorStop(0, `rgba(18, 56, 181, ${(0.42 * strength).toFixed(3)})`);
    split.addColorStop(1, `rgba(255, 68, 26, ${(0.36 * strength).toFixed(3)})`);
    ctx.fillStyle = split;
    ctx.fillRect(0, 0, w, h);
  } else if (grade === 'monet-warm') {
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle = `rgba(242, 206, 166, ${(0.24 * strength).toFixed(3)})`;
    ctx.fillRect(0, 0, w, h);
  } else if (grade === 'ccd-pine') {
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle = `rgba(34, 64, 53, ${(0.34 * strength).toFixed(3)})`;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.restore();

  // Step 3: 叠合脉络专属透明程序化光学纹理
  switch (variant) {
    case 'brookelynn':
      paintBrookelynnOpticalOverlay(ctx, w, h, strength * 0.88);
      break;
    case 'lopez-yao':
      paintLopezYaoOpticalOverlay(ctx, w, h, strength * 0.85);
      break;
    case 'tran-hinami':
      paintMonetOpticalOverlay(ctx, w, h, strength * 0.85);
      break;
    case 'is0film-digi':
      paintForestCcdOpticalOverlay(ctx, w, h, strength * 0.86);
      break;
  }
}

/* ============================================================================
   四、离屏预烘焙失焦雾层 & 一次性明暗轮廓微痕提取
   ============================================================================ */

/** 预烘焙默认失焦封存层（blur(16px) + 低饱和 + 暗房银盐噪点薄雾 + 暗角） */
export function buildFogBuffer(sharpCanvas: HTMLCanvasElement, cssW: number, cssH: number): HTMLCanvasElement {
  const fog = document.createElement('canvas');
  fog.width = Math.max(Math.round(cssW), 120);
  fog.height = Math.max(Math.round(cssH), 120);
  const ctx = fog.getContext('2d');
  if (!ctx) return fog;

  const w = fog.width;
  const h = fog.height;

  ctx.fillStyle = '#070709';
  ctx.fillRect(0, 0, w, h);

  // 轻微放大 1.08 避免模糊卷积在四边透出黑边
  const padX = w * 0.04;
  const padY = h * 0.04;
  ctx.save();
  if (typeof ctx.filter === 'string') {
    ctx.filter = 'blur(16px) saturate(0.24) brightness(0.68) contrast(0.94)';
    ctx.drawImage(sharpCanvas, -padX, -padY, w + padX * 2, h + padY * 2);
  } else {
    // 无 ctx.filter 老内核降采样柔焦兜底
    const tiny = document.createElement('canvas');
    tiny.width = Math.max(24, Math.round(w / 10));
    tiny.height = Math.max(24, Math.round(h / 10));
    const tCtx = tiny.getContext('2d');
    if (tCtx) {
      tCtx.drawImage(sharpCanvas, 0, 0, tiny.width, tiny.height);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(tiny, -padX, -padY, w + padX * 2, h + padY * 2);
    }
    ctx.fillStyle = 'rgba(11, 13, 18, 0.42)';
    ctx.fillRect(0, 0, w, h);
  }
  ctx.restore();

  // 封存态暗房银盐噪点薄雾
  const grainTile = getGrainTile(true, 9901);
  const pattern = ctx.createPattern(grainTile, 'repeat');
  if (pattern) {
    ctx.save();
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = pattern;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  // 暗房边缘收束暗角
  const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.14, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
  vig.addColorStop(0, 'rgba(7, 7, 9, 0.14)');
  vig.addColorStop(1, 'rgba(7, 7, 9, 0.68)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);

  return fog;
}

/**
 * 一次性 Sobel 明暗轮廓提取（用于多次凝视后的 0.08~0.14 不可逆记忆微痕）：
 * - 提取作品/照片中真实明暗边缘，亮侧着旧相纸暖银 #EDEBE4 / #F2B872，暗侧着深碳黑 #070709
 * - 自动兼容无 CORS 远端图的 tainted canvas 安全兜底（永不抛 SecurityError）
 */
export function buildEdgeImprintBuffer(
  sharpCanvas: HTMLCanvasElement,
  corsSafe: boolean,
): HTMLCanvasElement {
  const srcW = Math.max(sharpCanvas.width, 64);
  const srcH = Math.max(sharpCanvas.height, 64);
  const maxDim = 260;
  const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
  const w = Math.max(48, Math.round(srcW * scale));
  const h = Math.max(48, Math.round(srcH * scale));

  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const outCtx = out.getContext('2d');
  if (!outCtx) return out;

  const paintFallbackContour = () => {
    outCtx.clearRect(0, 0, w, h);
    outCtx.save();
    if (typeof outCtx.filter === 'string') {
      outCtx.filter = 'grayscale(1) contrast(1.85) brightness(0.92)';
    }
    outCtx.drawImage(sharpCanvas, 0, 0, w, h);
    outCtx.restore();
    // 强化边缘清晰保留感
    outCtx.save();
    outCtx.globalCompositeOperation = 'destination-in';
    const rim = outCtx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.12, w * 0.5, h * 0.5, Math.max(w, h) * 0.65);
    rim.addColorStop(0, 'rgba(255,255,255,0.48)');
    rim.addColorStop(0.62, 'rgba(255,255,255,0.78)');
    rim.addColorStop(1, 'rgba(255,255,255,1)');
    outCtx.fillStyle = rim;
    outCtx.fillRect(0, 0, w, h);
    outCtx.restore();
  };

  if (!corsSafe) {
    paintFallbackContour();
    return out;
  }

  try {
    const sample = document.createElement('canvas');
    sample.width = w;
    sample.height = h;
    const sCtx = sample.getContext('2d', { willReadFrequently: true });
    if (!sCtx) {
      paintFallbackContour();
      return out;
    }
    sCtx.drawImage(sharpCanvas, 0, 0, w, h);
    const srcData = sCtx.getImageData(0, 0, w, h).data;

    // 计算灰度明度场
    const luma = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) {
      const p = i * 4;
      luma[i] = (srcData[p] * 0.299 + srcData[p + 1] * 0.587 + srcData[p + 2] * 0.114) / 255;
    }

    const dst = outCtx.createImageData(w, h);
    const d = dst.data;

    for (let y = 1; y < h - 1; y++) {
      const ny = (y / h - 0.5) * 2;
      for (let x = 1; x < w - 1; x++) {
        const nx = (x / w - 0.5) * 2;
        const idx = y * w + x;

        const tl = luma[idx - w - 1];
        const tc = luma[idx - w];
        const tr = luma[idx - w + 1];
        const ml = luma[idx - 1];
        const mr = luma[idx + 1];
        const bl = luma[idx + w - 1];
        const bc = luma[idx + w];
        const br = luma[idx + w + 1];

        const gx = -tl - 2 * ml - bl + tr + 2 * mr + br;
        const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
        const mag = Math.hypot(gx, gy);

        // 强化轮廓边缘并给予画面外沿微倾加权（呼应“边缘保留极淡明暗轮廓”）
        const rimFactor = clamp(Math.hypot(nx, ny), 0, 1.35);
        const rimWeight = 0.62 + 0.45 * clamp(rimFactor / 1.15, 0, 1);

        // 高通轮廓 + 微弱暗房明暗浮雕（亮边暖银白 / 暗边深碳黑）
        const edge = clamp((mag - 0.055) * 2.65, 0, 1);
        const signedContrast = luma[idx] - (tl + tc + tr + ml + mr + bl + bc + br) / 8;
        const relief = clamp(Math.abs(signedContrast) * 4.2, 0, 1);
        const combinedAlpha = clamp((edge * 0.85 + relief * 0.32) * rimWeight, 0, 1);

        const p = idx * 4;
        if (combinedAlpha < 0.03) {
          d[p + 3] = 0;
          continue;
        }

        if (signedContrast >= -0.008) {
          // 亮侧轮廓：旧相纸暖银微带琥珀余温
          const warmMix = clamp(luma[idx] * 0.55, 0, 0.55);
          d[p] = Math.round(237 + (242 - 237) * warmMix);
          d[p + 1] = Math.round(235 + (194 - 235) * warmMix);
          d[p + 2] = Math.round(228 + (132 - 228) * warmMix);
          d[p + 3] = Math.round(combinedAlpha * 255);
        } else {
          // 暗侧轮廓：胶片碳黑深沟，形成真实“明暗轮廓”立体浮雕
          d[p] = 7;
          d[p + 1] = 7;
          d[p + 2] = 9;
          d[p + 3] = Math.round(combinedAlpha * 235);
        }
      }
    }

    outCtx.putImageData(dst, 0, 0);
  } catch {
    paintFallbackContour();
  }

  return out;
}

/* ============================================================================
   五、轻量活态光影呼吸层（仅在切片可见且处于显影/残像活跃期运行）
   ============================================================================ */

export function paintLivingShimmer(
  ctx: CanvasRenderingContext2D,
  variant: PlateStyleVariant,
  w: number,
  h: number,
  t: number,
): void {
  ctx.save();
  ctx.globalCompositeOperation = 'screen';

  switch (variant) {
    case 'brookelynn': {
      const driftY = Math.sin(t * 0.65) * h * 0.04;
      const glow = ctx.createRadialGradient(
        w * 0.48,
        h * 0.44 + driftY,
        4,
        w * 0.48,
        h * 0.44 + driftY,
        w * 0.36,
      );
      glow.addColorStop(0, `rgba(237, 235, 228, ${(0.08 + 0.04 * Math.sin(t * 1.1)).toFixed(3)})`);
      glow.addColorStop(1, 'rgba(237, 235, 228, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);
      break;
    }

    case 'lopez-yao': {
      for (let i = 0; i < 14; i++) {
        const seed = i * 1.73 + 0.5;
        const px = ((((seed * 0.37 + Math.sin(t * 0.42 + seed) * 0.04) % 1) + 1) % 1) * w;
        const py =
          ((((1.0 - ((seed * 0.29 + t * (0.025 + (i % 4) * 0.008)) % 1)) + 1) % 1) * h) * 0.85;
        const r = 3 + (i % 5) * 3.5;
        const pulse =
          0.32 + 0.48 * (0.5 + 0.5 * Math.sin(t * (1.4 + (i % 3) * 0.5) + seed * 3));
        const g = ctx.createRadialGradient(px, py, 0, px, py, r * 2.2);
        g.addColorStop(
          0,
          i % 2 === 0
            ? `rgba(242, 184, 114, ${pulse.toFixed(2)})`
            : `rgba(237, 235, 228, ${(pulse * 0.9).toFixed(2)})`,
        );
        g.addColorStop(1, 'rgba(255, 68, 26, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(px, py, r * 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'tran-hinami': {
      for (let i = 0; i < 12; i++) {
        const seed = i * 2.17;
        const px = ((0.15 + i * 0.071 + Math.sin(t * 0.35 + seed) * 0.03) % 1) * w;
        const py = ((0.2 + i * 0.063 + Math.cos(t * 0.28 + seed) * 0.03) % 1) * h;
        const r = 6 + (i % 4) * 5;
        const pulse = 0.14 + 0.16 * Math.sin(t * 0.9 + seed);
        const g = ctx.createRadialGradient(px, py, 0, px, py, r);
        g.addColorStop(0, `rgba(246, 232, 200, ${pulse.toFixed(3)})`);
        g.addColorStop(1, 'rgba(242, 184, 114, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'is0film-digi': {
      const waterTop = h * 0.65;
      for (let i = 0; i < 14; i++) {
        const ry = waterTop + ((i + 0.5) / 14) * (h - waterTop) * 0.88;
        const phase = t * (0.9 + (i % 4) * 0.25) + i * 1.4;
        const rx = w * (0.26 + ((i * 0.17) % 0.48)) + Math.sin(phase) * 10;
        const rw = 16 + (i % 5) * 12;
        const alpha = 0.12 + 0.22 * (0.5 + 0.5 * Math.sin(phase * 1.6));
        ctx.strokeStyle = `rgba(242, 218, 174, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(rx - rw * 0.5, ry);
        ctx.lineTo(rx + rw * 0.5, ry);
        ctx.stroke();
      }
      break;
    }
  }

  ctx.restore();
}

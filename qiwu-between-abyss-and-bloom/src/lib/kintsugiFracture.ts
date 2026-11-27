import { clamp, lerp, smoothstep } from '@/lib/math';

export type KintsugiFinishMode = 'kintsugi' | 'dissolved';

export interface CrackVertex {
  /** 归一化基础坐标 [0..1] */
  bx: number;
  by: number;
  /** 沿裂纹法向的单位震颤矢量 */
  nx: number;
  ny: number;
  /** 实时局部愈合进度 [0..1] */
  heal: number;
  /** 目标局部愈合进度 [0..1] */
  targetHeal: number;
  /** 鼠标靠近激发的张力微颤能量 [0..1] */
  tremor: number;
  /** 顶点固有震颤相位 */
  phase: number;
}

export interface CrackPath {
  tier: 'hero' | 'main' | 'fork';
  vertices: CrackVertex[];
  /** 流光金缮高光沿该主脉巡游的相位偏置 */
  shimmerOffset: number;
}

export interface ThornNeedle {
  bx: number;
  by: number;
  angle: number;
  /** 归一化长度（相对卡片对角线基准） */
  len: number;
  heal: number;
  targetHeal: number;
  tremor: number;
  phase: number;
}

export interface WatercolorBleed {
  nx: number;
  ny: number;
  maxRFrac: number;
  age: number;
  duration: number;
  color: string;
  angle: number;
  aspect: number;
  alpha: number;
  fromSeam: boolean;
}

export interface KintsugiNetwork {
  paths: CrackPath[];
  thorns: ThornNeedle[];
  blooms: WatercolorBleed[];
  /** 金缮微痕留存权重（1 = 流光金缮微痕，0 = 完全融为温润光斑） */
  kintsugiRetention: number;
  /** 金缮流光巡游相位 */
  flowPhase: number;
  /** 局部抚拭羽化软清印记（仅用于渐融表层冷玻璃霜） */
  frostClearPoints: Array<{ nx: number; ny: number; rFrac: number }>;
}

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const int = Number.parseInt(clean, 16);
  const r = (int >> 16) & 255;
  const g = (int >> 8) & 255;
  const b = int & 255;
  return `rgba(${r}, ${g}, ${b}, ${clamp(alpha, 0, 1).toFixed(3)})`;
}

/**
 * 为一组有序归一化点计算每个顶点的法向单位矢量，用于敏感靠近微颤
 */
function finalizeVertices(rawPts: Array<{ x: number; y: number }>, rand: () => number): CrackVertex[] {
  return rawPts.map((pt, idx) => {
    const prev = rawPts[Math.max(0, idx - 1)];
    const next = rawPts[Math.min(rawPts.length - 1, idx + 1)];
    const tx = next.x - prev.x;
    const ty = next.y - prev.y;
    const mag = Math.hypot(tx, ty) || 1;
    return {
      bx: pt.x,
      by: pt.y,
      nx: -ty / mag,
      ny: tx / mag,
      heal: 0,
      targetHeal: 0,
      tremor: 0,
      phase: rand() * Math.PI * 2,
    };
  });
}

/**
 * 确定性构建单张卡片的可变形玻璃微裂纹、刺痛针芒与核心金缮主脉网络
 */
export function buildKintsugiNetwork(seed: number): KintsugiNetwork {
  const rand = createRng(seed);
  const paths: CrackPath[] = [];
  const thorns: ThornNeedle[] = [];

  // 1. 构造 1 条贯穿画面的优雅核心金缮主脉（斜贯卡片，诠释“光从裂缝里长出来”）
  const heroStartLeft = seed % 2 === 0;
  const heroPts: Array<{ x: number; y: number }> = [];
  const heroSteps = 9;
  for (let s = 0; s <= heroSteps; s++) {
    const u = s / heroSteps;
    const x = heroStartLeft ? lerp(-0.02, 1.02, u) : lerp(1.02, -0.02, u);
    const baseY = heroStartLeft
      ? lerp(0.18 + rand() * 0.08, 0.78 + rand() * 0.08, u)
      : lerp(0.2 + rand() * 0.08, 0.8 + rand() * 0.08, u);
    const zigzag = s === 0 || s === heroSteps ? 0 : (rand() - 0.5) * 0.13;
    heroPts.push({
      x: clamp(x + (rand() - 0.5) * 0.035, -0.02, 1.02),
      y: clamp(baseY + zigzag, 0.06, 0.94),
    });
  }
  paths.push({
    tier: 'hero',
    vertices: finalizeVertices(heroPts, rand),
    shimmerOffset: rand() * Math.PI * 2,
  });

  // 从核心主脉中段衍伸 1 条克制的金缮副支，形成东方金缮器物的自然分支感
  const branchRoot = heroPts[Math.floor(heroSteps * 0.45)];
  const heroBranchPts: Array<{ x: number; y: number }> = [{ x: branchRoot.x, y: branchRoot.y }];
  let hbx = branchRoot.x;
  let hby = branchRoot.y;
  let hbAngle = heroStartLeft ? -0.58 + (rand() - 0.5) * 0.35 : Math.PI + 0.58 + (rand() - 0.5) * 0.35;
  for (let s = 0; s < 4; s++) {
    const segLen = 0.095 + rand() * 0.055;
    hbAngle += (rand() - 0.5) * 0.42;
    hbx = clamp(hbx + Math.cos(hbAngle) * segLen, 0.02, 0.98);
    hby = clamp(hby + Math.sin(hbAngle) * segLen, 0.04, 0.96);
    heroBranchPts.push({ x: hbx, y: hby });
  }
  paths.push({
    tier: 'hero',
    vertices: finalizeVertices(heroBranchPts, rand),
    shimmerOffset: rand() * Math.PI * 2,
  });

  // 2. 3 处情绪张力裂心辐射出的玻璃次级微裂纹与分叉（抚拭后完全软化消融）
  const centers = [
    { x: 0.2 + rand() * 0.14, y: 0.28 + rand() * 0.22 },
    { x: 0.52 + rand() * 0.14, y: 0.46 + rand() * 0.22 },
    { x: 0.76 + rand() * 0.12, y: 0.22 + rand() * 0.28 },
  ];

  for (const center of centers) {
    const rays = 4 + Math.floor(rand() * 3);
    for (let r = 0; r < rays; r++) {
      let cx = center.x;
      let cy = center.y;
      let angle = (r / rays) * Math.PI * 2 + (rand() - 0.5) * 0.48;
      const steps = 3 + Math.floor(rand() * 3);
      const pts: Array<{ x: number; y: number }> = [{ x: cx, y: cy }];

      for (let s = 0; s < steps; s++) {
        const len = 0.06 + rand() * 0.09;
        angle += (rand() - 0.5) * 0.54;
        const nx = clamp(cx + Math.cos(angle) * len, -0.02, 1.02);
        const ny = clamp(cy + Math.sin(angle) * len, -0.02, 1.02);
        pts.push({ x: nx, y: ny });

        // 细碎尖锐分叉
        if (s > 0 && rand() > 0.42) {
          const forkAngle = angle + (rand() > 0.5 ? 1 : -1) * (0.36 + rand() * 0.52);
          const fLen1 = 0.035 + rand() * 0.06;
          const fx = clamp(nx + Math.cos(forkAngle) * fLen1, 0, 1);
          const fy = clamp(ny + Math.sin(forkAngle) * fLen1, 0, 1);
          const fLen2 = 0.02 + rand() * 0.04;
          const fx2 = clamp(fx + Math.cos(forkAngle + (rand() - 0.5) * 0.45) * fLen2, 0, 1);
          const fy2 = clamp(fy + Math.sin(forkAngle + (rand() - 0.5) * 0.45) * fLen2, 0, 1);
          paths.push({
            tier: 'fork',
            vertices: finalizeVertices(
              [
                { x: nx, y: ny },
                { x: fx, y: fy },
                { x: fx2, y: fy2 },
              ],
              rand,
            ),
            shimmerOffset: rand() * Math.PI * 2,
          });
        }

        cx = nx;
        cy = ny;
      }

      paths.push({
        tier: 'main',
        vertices: finalizeVertices(pts, rand),
        shimmerOffset: rand() * Math.PI * 2,
      });
    }
  }

  // 3. 42 根细密敏感刺痛斜针
  for (let i = 0; i < 42; i++) {
    thorns.push({
      bx: 0.04 + rand() * 0.92,
      by: 0.06 + rand() * 0.88,
      angle: -Math.PI * 0.35 + (rand() - 0.5) * 1.45,
      len: 0.018 + rand() * 0.032,
      heal: 0,
      targetHeal: 0,
      tremor: 0,
      phase: rand() * Math.PI * 2,
    });
  }

  return {
    paths,
    thorns,
    blooms: [],
    kintsugiRetention: 1,
    flowPhase: rand() * Math.PI * 2,
    frostClearPoints: [],
  };
}

/**
 * 鼠标靠近敏感张力激振：在指针掠近未愈合裂纹与刺痛针时注入克制微颤
 */
export function exciteProximityTremor(
  net: KintsugiNetwork,
  normX: number,
  normY: number,
  width: number,
  height: number,
  impulseScale = 1,
): boolean {
  const px = normX * width;
  const py = normY * height;
  const radius = Math.max(125, Math.min(width, height) * 0.36);
  let excited = false;

  for (let p = 0; p < net.paths.length; p++) {
    const verts = net.paths[p].vertices;
    for (let v = 0; v < verts.length; v++) {
      const vt = verts[v];
      if (vt.heal > 0.82) continue;
      const dist = Math.hypot(vt.bx * width - px, vt.by * height - py);
      if (dist < radius) {
        const proximity = Math.pow(1 - dist / radius, 1.55) * (1 - vt.heal * 0.88);
        const nextTremor = clamp(proximity * impulseScale, 0, 1);
        if (nextTremor > vt.tremor) {
          vt.tremor = nextTremor;
          excited = true;
        }
      }
    }
  }

  for (let i = 0; i < net.thorns.length; i++) {
    const th = net.thorns[i];
    if (th.heal > 0.82) continue;
    const dist = Math.hypot(th.bx * width - px, th.by * height - py);
    if (dist < radius) {
      const proximity = Math.pow(1 - dist / radius, 1.45) * (1 - th.heal * 0.9);
      const nextTremor = clamp(proximity * 1.15 * impulseScale, 0, 1);
      if (nextTremor > th.tremor) {
        th.tremor = nextTremor;
        excited = true;
      }
    }
  }

  return excited;
}

/**
 * 鼠标抚拭裂纹：沿抚拭轨迹软化裂纹折角，并从裂隙内部渗出温暖琥珀/水彩光晕
 */
export function applyWipeToKintsugi(
  net: KintsugiNetwork,
  normX: number,
  normY: number,
  width: number,
  height: number,
  watercolorStops: readonly [string, string, string],
  brushScale = 1,
): void {
  const nx = clamp(normX, 0, 1);
  const ny = clamp(normY, 0, 1);
  const px = nx * width;
  const py = ny * height;
  const wipeRadius = Math.max(82, Math.min(width, height) * 0.28) * brushScale;

  // 记录表层冷霜消融轨迹点
  net.frostClearPoints.push({
    nx,
    ny,
    rFrac: 0.22 * brushScale,
  });
  if (net.frostClearPoints.length > 52) {
    net.frostClearPoints.shift();
  }

  // 1. 抚拭落点处的主体水彩晕染
  const colorIdx = net.blooms.length % watercolorStops.length;
  const color = watercolorStops[colorIdx];
  net.blooms.push({
    nx,
    ny,
    maxRFrac: (0.25 + (net.blooms.length % 3) * 0.065) * brushScale,
    age: 0,
    duration: 1.05,
    color,
    angle: (net.blooms.length * 0.87) % Math.PI,
    aspect: 0.72 + (net.blooms.length % 4) * 0.09,
    alpha: color === '#1238B5' ? 0.13 : 0.155,
    fromSeam: false,
  });

  // 2. 沿轨迹内被拂过的裂纹顶点抬升愈合度，并从裂隙内部渗出温暖琥珀光晕
  let seamBloomsSpawned = 0;
  for (let p = 0; p < net.paths.length; p++) {
    const path = net.paths[p];
    const verts = path.vertices;
    for (let v = 0; v < verts.length; v++) {
      const vt = verts[v];
      const dist = Math.hypot(vt.bx * width - px, vt.by * height - py);
      if (dist < wipeRadius) {
        const gain = (1 - dist / wipeRadius) * (0.62 + 0.38 * brushScale);
        const prevTarget = vt.targetHeal;
        vt.targetHeal = clamp(Math.max(vt.targetHeal, vt.targetHeal + gain), 0, 1);
        vt.tremor = Math.max(vt.tremor, (1 - vt.heal) * 0.45);

        // 从首次渗光的裂隙处向外晕开温暖琥珀金缮光晕
        if (prevTarget < 0.35 && vt.targetHeal >= 0.35 && seamBloomsSpawned < 2) {
          seamBloomsSpawned += 1;
          net.blooms.push({
            nx: vt.bx,
            ny: vt.by,
            maxRFrac: path.tier === 'hero' ? 0.22 : 0.16,
            age: 0,
            duration: 1.15,
            color: path.tier === 'hero' ? '#F2B872' : watercolorStops[0],
            angle: (vt.phase + p) % Math.PI,
            aspect: 0.82,
            alpha: path.tier === 'hero' ? 0.175 : 0.125,
            fromSeam: true,
          });
        }
      }
    }
  }

  for (let i = 0; i < net.thorns.length; i++) {
    const th = net.thorns[i];
    const dist = Math.hypot(th.bx * width - px, th.by * height - py);
    if (dist < wipeRadius * 1.05) {
      const gain = (1 - dist / (wipeRadius * 1.05)) * (0.75 + 0.3 * brushScale);
      th.targetHeal = clamp(th.targetHeal + gain, 0, 1);
    }
  }

  if (net.blooms.length > 34) {
    net.blooms.splice(0, net.blooms.length - 34);
  }
}

/**
 * 复位所有裂纹与水彩至初始未抚拭状态
 */
export function resetKintsugiNetwork(net: KintsugiNetwork): void {
  for (let p = 0; p < net.paths.length; p++) {
    const verts = net.paths[p].vertices;
    for (let v = 0; v < verts.length; v++) {
      verts[v].heal = 0;
      verts[v].targetHeal = 0;
      verts[v].tremor = 0;
    }
  }
  for (let i = 0; i < net.thorns.length; i++) {
    net.thorns[i].heal = 0;
    net.thorns[i].targetHeal = 0;
    net.thorns[i].tremor = 0;
  }
  net.blooms = [];
  net.frostClearPoints = [];
}

/**
 * 步进金缮物理网络，返回是否仍需要下一帧动画（静止时返回 false 主动休眠降耗）
 */
export function stepKintsugiNetwork(
  net: KintsugiNetwork,
  dtSec: number,
  finishMode: KintsugiFinishMode,
  reconciled: boolean,
  reducedMotion: boolean,
): boolean {
  let active = false;
  const healLerp = 1 - Math.exp(-4.6 * dtSec);
  const tremorDecay = Math.exp(-5.4 * dtSec);
  const targetRetention = finishMode === 'kintsugi' ? 1 : 0;

  if (Math.abs(net.kintsugiRetention - targetRetention) > 0.002) {
    net.kintsugiRetention +=
      (targetRetention - net.kintsugiRetention) * (1 - Math.exp(-5.4 * dtSec));
    active = true;
  } else {
    net.kintsugiRetention = targetRetention;
  }

  let hasVisibleKintsugiSeam = false;

  for (let p = 0; p < net.paths.length; p++) {
    const path = net.paths[p];
    const verts = path.vertices;
    for (let v = 0; v < verts.length; v++) {
      const vt = verts[v];
      if (reconciled && vt.targetHeal < 1) {
        vt.targetHeal = 1;
      }
      if (Math.abs(vt.targetHeal - vt.heal) > 0.003) {
        vt.heal += (vt.targetHeal - vt.heal) * healLerp;
        active = true;
      } else {
        vt.heal = vt.targetHeal;
      }

      if (vt.tremor > 0.004) {
        vt.tremor *= tremorDecay;
        active = true;
      } else {
        vt.tremor = 0;
      }

      if (path.tier === 'hero' && vt.heal > 0.25 && net.kintsugiRetention > 0.02) {
        hasVisibleKintsugiSeam = true;
      }
    }
  }

  for (let i = 0; i < net.thorns.length; i++) {
    const th = net.thorns[i];
    if (reconciled && th.targetHeal < 1) {
      th.targetHeal = 1;
    }
    if (Math.abs(th.targetHeal - th.heal) > 0.003) {
      th.heal += (th.targetHeal - th.heal) * healLerp;
      active = true;
    } else {
      th.heal = th.targetHeal;
    }
    if (th.tremor > 0.004) {
      th.tremor *= tremorDecay;
      active = true;
    } else {
      th.tremor = 0;
    }
  }

  for (let i = 0; i < net.blooms.length; i++) {
    const b = net.blooms[i];
    if (b.age < b.duration) {
      b.age = Math.min(b.duration, b.age + dtSec);
      active = true;
    }
  }

  if (hasVisibleKintsugiSeam && !reducedMotion) {
    net.flowPhase = (net.flowPhase + dtSec * 0.45) % (Math.PI * 200);
    active = true;
  }

  return active;
}

/**
 * 计算单条裂纹经 Chaikin 折角软化 + 敏感张力微颤后的实时像素点序列
 */
function resolveDeformedPoints(
  verts: readonly CrackVertex[],
  width: number,
  height: number,
  elapsed: number,
  reducedMotion: boolean,
): Array<{ x: number; y: number; heal: number; tremor: number }> {
  const n = verts.length;
  const rawX = new Float32Array(n);
  const rawY = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    rawX[i] = verts[i].bx * width;
    rawY[i] = verts[i].by * height;
  }

  const out: Array<{ x: number; y: number; heal: number; tremor: number }> = [];
  for (let i = 0; i < n; i++) {
    const vt = verts[i];
    let x = rawX[i];
    let y = rawY[i];

    // 棱角软化融化：内部折点随 heal 平滑向相邻中点收拢，尖锐玻璃折角化为温润柔弧
    if (i > 0 && i < n - 1 && vt.heal > 0.04) {
      const melt = smoothstep(0.06, 0.92, vt.heal) * 0.88;
      const smoothX = 0.25 * rawX[i - 1] + 0.5 * rawX[i] + 0.25 * rawX[i + 1];
      const smoothY = 0.25 * rawY[i - 1] + 0.5 * rawY[i] + 0.25 * rawY[i + 1];
      x = lerp(x, smoothX, melt);
      y = lerp(y, smoothY, melt);
    }

    // 鼠标靠近引发的“感知天线低频谐振波”（柔和正弦微澜而非惊惧高频刺颤）
    if (!reducedMotion && vt.tremor > 0.005) {
      const amp = vt.tremor * (1 - vt.heal * 0.85) * 1.35;
      const vib = Math.sin(elapsed * 14.5 + vt.phase) * amp;
      x += vt.nx * vib;
      y += vt.ny * vib;
    }

    out.push({ x, y, heal: vt.heal, tremor: vt.tremor });
  }

  return out;
}

/**
 * 绘制平滑或锐角折线段（随 heal 程度自动从硬折线过渡到温润二次贝塞尔曲线）
 */
function traceSofteningPath(
  ctx: CanvasRenderingContext2D,
  pts: ReadonlyArray<{ x: number; y: number; heal: number }>,
  avgHeal: number,
): void {
  if (pts.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);

  if (avgHeal < 0.16 || pts.length === 2) {
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
    return;
  }

  const curveMix = smoothstep(0.16, 0.72, avgHeal);
  for (let i = 1; i < pts.length - 1; i++) {
    const midX = (pts[i].x + pts[i + 1].x) * 0.5;
    const midY = (pts[i].y + pts[i + 1].y) * 0.5;
    const ctrlX = lerp(midX, pts[i].x, 0.35 + 0.65 * (1 - curveMix * 0.55));
    const ctrlY = lerp(midY, pts[i].y, 0.35 + 0.65 * (1 - curveMix * 0.55));
    ctx.quadraticCurveTo(ctrlX, ctrlY, midX, midY);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last.x, last.y);
}

/**
 * Layer 1 (z-0，位于正文下方)：渲染 Yangyang 温润水彩晕染 + 裂隙内部渗出的柔和琥珀底晕
 * 将暖光扩散放在正文下方，既呈现“光从裂缝里长出来”，又严格守住明朝中文 WCAG 清晰度
 */
export function renderKintsugiUnderlay(
  ctx: CanvasRenderingContext2D,
  net: KintsugiNetwork,
  width: number,
  height: number,
  dpr: number,
  elapsed: number,
  reducedMotion: boolean,
): void {
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const minDim = Math.min(width, height);
  ctx.globalCompositeOperation = 'screen';

  // 1. Yangyang 式湿纸水彩光斑 + 裂隙渗出暖晕
  for (let i = 0; i < net.blooms.length; i++) {
    const b = net.blooms[i];
    const p = clamp(b.age / b.duration, 0, 1);
    const eased = 1 - Math.pow(1 - p, 2.5);
    const r = Math.max(8, minDim * b.maxRFrac * (0.28 + 0.72 * eased));

    ctx.save();
    ctx.translate(b.nx * width, b.ny * height);
    ctx.rotate(b.angle);
    ctx.scale(1, b.aspect);

    const grad = ctx.createRadialGradient(0, 0, r * 0.08, 0, 0, r);
    grad.addColorStop(0, hexToRgba(b.color, b.alpha * 0.86));
    grad.addColorStop(0.46, hexToRgba(b.color, b.alpha * 0.42));
    grad.addColorStop(0.82, hexToRgba(b.color, b.alpha * 0.11));
    grad.addColorStop(1, hexToRgba(b.color, 0));

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 2. 沿被抚拭裂隙渗出的宽幅柔和琥珀内发光背晕（金缮模式下在核心主脉轻缓呼吸）
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (let p = 0; p < net.paths.length; p++) {
    const path = net.paths[p];
    const pts = resolveDeformedPoints(path.vertices, width, height, elapsed, reducedMotion);
    let sumHeal = 0;
    for (let i = 0; i < pts.length; i++) sumHeal += pts[i].heal;
    const avgHeal = sumHeal / Math.max(pts.length, 1);
    if (avgHeal < 0.06) continue;

    // 抚拭过程渗光峰值（愈合中段渗光最丰盈） + 核心金缮脉络常驻柔光
    const bleedBell = Math.sin(clamp(avgHeal, 0, 1) * Math.PI);
    const heroSustain =
      path.tier === 'hero'
        ? smoothstep(0.25, 0.9, avgHeal) * net.kintsugiRetention * 0.72
        : 0;
    const haloStrength = Math.max(bleedBell * (path.tier === 'fork' ? 0.45 : 0.78), heroSustain);
    if (haloStrength < 0.02) continue;

    traceSofteningPath(ctx, pts, avgHeal);
    ctx.strokeStyle = `rgba(242, 184, 114, ${(0.16 * haloStrength).toFixed(3)})`;
    ctx.lineWidth = path.tier === 'hero' ? 14 : 9;
    ctx.stroke();

    ctx.strokeStyle = `rgba(255, 198, 132, ${(0.14 * haloStrength).toFixed(3)})`;
    ctx.lineWidth = path.tier === 'hero' ? 5.5 : 3.5;
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Layer 3 (z-20，位于卡片表层)：
 * - 初始冷调玻璃微裂纹 + 细密刺痛斜针（随光标靠近产生轻微张力颤动）
 * - 抚拭过程中折角软化、缝隙亮起暖琥珀内光、刺痛针收缩溶散
 * - 和解后依 finishMode 平滑呈现“一道流光金缮微痕”或“完全融为温润光斑”
 */
export function renderKintsugiOverlay(
  ctx: CanvasRenderingContext2D,
  net: KintsugiNetwork,
  width: number,
  height: number,
  dpr: number,
  elapsed: number,
  overallHealRatio: number,
  reducedMotion: boolean,
): void {
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const frostOpacity = clamp((1 - smoothstep(0.05, 0.96, overallHealRatio)) * 0.42, 0, 0.42);

  // 1. 初始冷调敏感薄霜底膜（在抚拭处温柔羽化融开）
  if (frostOpacity > 0.01) {
    ctx.save();
    ctx.fillStyle = `rgba(10, 13, 20, ${frostOpacity.toFixed(3)})`;
    ctx.fillRect(0, 0, width, height);

    if (net.frostClearPoints.length > 0) {
      ctx.globalCompositeOperation = 'destination-out';
      const minDim = Math.min(width, height);
      for (let i = 0; i < net.frostClearPoints.length; i++) {
        const cp = net.frostClearPoints[i];
        const cx = cp.nx * width;
        const cy = cp.ny * height;
        const r = Math.max(48, minDim * cp.rFrac);
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
        g.addColorStop(0, 'rgba(0,0,0,0.95)');
        g.addColorStop(0.55, 'rgba(0,0,0,0.68)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // 2. 逐节点渲染可变形玻璃微裂纹 + 渗光融化态 + C1 连续流光金缮微痕（零重叠、零接缝）
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (let p = 0; p < net.paths.length; p++) {
    const path = net.paths[p];
    const pts = resolveDeformedPoints(path.vertices, width, height, elapsed, reducedMotion);
    const n = pts.length;
    if (n < 2) continue;

    // 预计算相邻中点 M[0..n-2]，将整条裂纹无重叠拆分为 n 段：
    // k=0: P0->M0；k=1..n-2: M[k-1]--(ctrl: Pk)-->M[k]；k=n-1: M[n-2]->P[n-1]
    for (let k = 0; k < n; k++) {
      const vt = pts[k];
      const segHeal = vt.heal;
      const segTremor = vt.tremor;
      const isCorner = k > 0 && k < n - 1;
      const smoothCorner = isCorner && segHeal >= 0.14;

      const startX = k === 0 ? pts[0].x : (pts[k - 1].x + vt.x) * 0.5;
      const startY = k === 0 ? pts[0].y : (pts[k - 1].y + vt.y) * 0.5;
      const endX = k === n - 1 ? pts[n - 1].x : (vt.x + pts[k + 1].x) * 0.5;
      const endY = k === n - 1 ? pts[n - 1].y : (vt.y + pts[k + 1].y) * 0.5;

      const tracePiece = (dx = 0, dy = 0) => {
        ctx.beginPath();
        ctx.moveTo(startX + dx, startY + dy);
        if (isCorner) {
          if (smoothCorner) {
            ctx.quadraticCurveTo(vt.x + dx, vt.y + dy, endX + dx, endY + dy);
          } else {
            ctx.lineTo(vt.x + dx, vt.y + dy);
            ctx.lineTo(endX + dx, endY + dy);
          }
        } else {
          ctx.lineTo(endX + dx, endY + dy);
        }
      };

      // (A) 冰冷锐利玻璃微裂纹阶段（随抚拭渐隐）
      const coldWeight = 1 - smoothstep(0.18, 0.84, segHeal);
      if (coldWeight > 0.02) {
        const baseAlpha =
          (path.tier === 'fork' ? 0.34 : 0.46) * coldWeight + segTremor * 0.26 * coldWeight;
        ctx.strokeStyle = `rgba(155, 160, 171, ${clamp(baseAlpha, 0, 0.82).toFixed(3)})`;
        ctx.lineWidth = path.tier === 'fork' ? 0.72 : 1.02;
        tracePiece(0, 0);
        ctx.stroke();

        // 玻璃断面冷银微高光偏线（靠近震颤时更显锋利折射）
        if (path.tier !== 'fork') {
          ctx.strokeStyle = `rgba(237, 235, 228, ${clamp((0.2 + segTremor * 0.34) * coldWeight, 0, 0.72).toFixed(3)})`;
          ctx.lineWidth = 0.58;
          tracePiece(1.0, 0.65);
          ctx.stroke();
        }
      }

      // (B) 抚拭渗光融合期 + 通透器皿阶段：
      // 即使在「澄明 · VESSEL」模式下（kintsugiRetention -> 0），核心主脉亦保留 0.22 的半透明冰裂微光暗纹，
      // 诠释“敏感无需被彻底抹除，裂痕、微光与静默在同一具通透器皿中共存”
      const meltGlow = Math.sin(clamp(segHeal, 0, 1) * Math.PI);
      const isHero = path.tier === 'hero';
      const translucentFloor = 0.22;
      const effectiveRetention = lerp(translucentFloor, 1.0, net.kintsugiRetention);
      const kintsugiWeight = isHero
        ? smoothstep(0.24, 0.88, segHeal) * effectiveRetention
        : 0;
      const goldStrength = Math.max(meltGlow * (path.tier === 'fork' ? 0.52 : 0.86), kintsugiWeight);

      if (goldStrength > 0.02) {
        // 在正文核心密集阅读区对常驻金缮线做轻度温柔衰减，绝对护持中文明朝对比度
        const midNormX = vt.x / Math.max(width, 1);
        const midNormY = vt.y / Math.max(height, 1);
        const inTextCore =
          smoothstep(0.08, 0.2, midNormX) *
          (1 - smoothstep(0.8, 0.92, midNormX)) *
          smoothstep(0.24, 0.38, midNormY) *
          (1 - smoothstep(0.76, 0.9, midNormY));
        const legibilityAtten = isHero ? lerp(1, 0.62, inTextCore * kintsugiWeight) : 1;

        // 沿主脉缓缓巡游的流光脉冲高光
        const segFrac = k / Math.max(n - 1, 1);
        const pulseWave = reducedMotion
          ? 0.45
          : Math.pow(
              0.5 + 0.5 * Math.sin(segFrac * 7.5 - net.flowPhase * 2.8 + path.shimmerOffset),
              4,
            );

        // 琥珀金缮外丝（克制柔光）
        ctx.strokeStyle = `rgba(242, 184, 114, ${clamp((0.38 + pulseWave * 0.34) * goldStrength * legibilityAtten, 0, 0.78).toFixed(3)})`;
        ctx.lineWidth = isHero ? 1.55 : 1.15;
        tracePiece(0, 0);
        ctx.stroke();

        // 0.75px 旧相纸暖白流光金芯
        ctx.strokeStyle = `rgba(237, 235, 228, ${clamp((0.26 + pulseWave * 0.52) * goldStrength * legibilityAtten, 0, 0.82).toFixed(3)})`;
        ctx.lineWidth = isHero ? 0.75 : 0.55;
        tracePiece(0, 0);
        ctx.stroke();
      }
    }
  }

  // 3. 细密敏感刺痛斜针（靠近轻颤 -> 抚拭中收缩化作琥珀微尘消散）
  const diag = Math.hypot(width, height);
  for (let i = 0; i < net.thorns.length; i++) {
    const th = net.thorns[i];
    const remain = 1 - smoothstep(0.1, 0.84, th.heal);
    if (remain <= 0.02) continue;

    const jitterAngle = reducedMotion
      ? 0
      : Math.sin(elapsed * 38 + th.phase) * th.tremor * 0.24;
    const jitterShift = reducedMotion
      ? 0
      : Math.cos(elapsed * 31 + th.phase) * th.tremor * 1.45;
    const cx = th.bx * width + jitterShift;
    const cy = th.by * height - jitterShift * 0.6;
    const halfLen = th.len * diag * 0.5 * remain;
    const ang = th.angle + jitterAngle;

    const x1 = cx - Math.cos(ang) * halfLen;
    const y1 = cy - Math.sin(ang) * halfLen;
    const x2 = cx + Math.cos(ang) * halfLen;
    const y2 = cy + Math.sin(ang) * halfLen;

    // 愈合过半时刺针短暂染暖琥珀后溶散
    const warming = smoothstep(0.15, 0.7, th.heal);
    const alpha = (0.28 + th.tremor * 0.35) * remain;
    ctx.strokeStyle =
      warming > 0.35
        ? `rgba(242, 184, 114, ${(alpha * 1.15).toFixed(3)})`
        : `rgba(237, 235, 228, ${alpha.toFixed(3)})`;
    ctx.lineWidth = 0.68;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  ctx.restore();
}

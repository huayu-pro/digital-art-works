import { clamp, lerp, smoothstep } from '@/lib/math';

export interface SkeletalBranch {
  id: number;
  parentIdx: number;
  /** 附着于父枝二次贝塞尔曲线上的归一化位置 [0..1] */
  attachT: number;
  /** 相对父枝实时切向的局部偏角（弧度） */
  relAngle: number;
  /** 满成长时相对画幅最大树高的归一化长度 */
  baseLength: number;
  /** 东方水墨自然弓曲度 */
  bend: number;
  /** 根部基准粗细 */
  baseThickness: number;
  /** 枝桠层级：0 主干 -> 4 末梢细枝 */
  depth: number;
  /** 开始萌发的年份 */
  birthYear: number;
  /** 非线性伸展成熟跨越的年数 */
  matureSpan: number;
  /** 随风摆动柔韧度 */
  flexibility: number;
  /** 局部风颤相位 */
  phaseOffset: number;
  isTip: boolean;
}

export interface FractalTreeBlueprint {
  index: number;
  xRatio: number;
  scale: number;
  lean: number;
  depthLayer: number; // 0.56 远景 -> 0.84 中景 -> 1.0 前景
  maturityOffset: number; // 个体生长相位微差（-1.2 ~ +1.2 年）
  phase: number;
  branches: SkeletalBranch[];
}

export interface FloatingMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  phase: number;
  rot: number;
  rotSpeed: number;
  tintIdx: number;
}

interface SeasonWeights {
  winter: number;
  spring: number;
  summer: number;
  autumn: number;
}

interface SolvedSegment {
  x0: number;
  y0: number;
  cx: number;
  cy: number;
  x1: number;
  y1: number;
  progress: number;
  tipAngle: number;
  visible: boolean;
}

export interface FifteenTreesDrawParams {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  dpr: number;
  elapsed: number;
  dt: number;
  yearValue: number;
  tension: number;
  scrubWind: number;
  trees: readonly FractalTreeBlueprint[];
  motes: FloatingMote[];
  /** 设计六：当前停驻或掠过的隐秘年轮节点对应的古树编号 (0..14) */
  highlightedTreeIndex?: number | null;
  /** 设计六：掠过隐秘年轮节点时的微光闪烁强度 [0..1] */
  ringGlintStrength?: number;
  /** 低帧率或减弱动态下的空气微粒密度比例 (0.25 ~ 1.0) */
  moteRatio?: number;
  /** 是否开启减弱动态偏好 */
  reducedMotion?: boolean;
  /** 先锋跃迁二：康德式“本体剖面视界” 0.45s 光学扫描过渡 [0..1] */
  noumenalFactor?: number;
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

/**
 * 计算任意空间局部年份对应的四季连续权重（支持空间非均质前锋推移）
 */
export function sampleSeasonWeights(localYear: number): SeasonWeights {
  const winter = 1 - smoothstep(5.1, 8.4, localYear);
  const spring =
    smoothstep(5.1, 8.4, localYear) * (1 - smoothstep(11.1, 14.4, localYear));
  const summer =
    smoothstep(11.1, 14.4, localYear) * (1 - smoothstep(17.1, 20.4, localYear));
  const autumn = smoothstep(17.1, 20.4, localYear);
  return { winter, spring, summer, autumn };
}

/**
 * 空间非均质局部年份映射：让四季光影与萌发如晨光/季风般自林间斜向漫过，杜绝整屏生硬变色
 */
function resolveLocalYear(globalYear: number, xRatio: number, depthLayer: number): number {
  return clamp(
    globalYear + (0.5 - xRatio) * 1.72 + (depthLayer - 0.82) * 0.78,
    0.5,
    25.5,
  );
}

/**
 * 非线性生物生长曲线（S 型缓启 + 缓慢次生木质成熟）
 */
function nonlinearBranchProgress(treeYear: number, birthYear: number, span: number): number {
  const u = clamp((treeYear - birthYear) / Math.max(span, 0.8), 0, 1);
  if (u <= 0) return 0;
  // 缓入快展缓收的生物 S 曲线，比线性插值更具生命脉搏感
  const s = u * u * (3 - 2 * u);
  return Math.pow(s, 0.88);
}

/**
 * 连续时空行波风场：主季风慢波 + 阵风二/三次谐波 + 拖动时间标尺产生的惯性微风
 */
function sampleWindField(
  xRatio: number,
  elapsed: number,
  tension: number,
  scrubWind: number,
): number {
  const amp = lerp(0.02, 0.054, clamp(tension, 0, 1));
  const wave =
    0.62 * Math.sin(elapsed * 0.58 - xRatio * 3.7) +
    0.27 * Math.sin(elapsed * 1.24 - xRatio * 6.2 + 1.15) +
    0.11 * Math.cos(elapsed * 2.18 + xRatio * 2.3);
  return wave * amp + scrubWind;
}

/**
 * 确定性构建 15 株东方写意层级骨骼分形树（按景深自远及近排序，零关节错位）
 */
export function buildFifteenTrees(): FractalTreeBlueprint[] {
  const rand = createRng(2515042);
  const trees: FractalTreeBlueprint[] = [];

  for (let i = 0; i < 15; i++) {
    const baseRatio = 0.062 + (i / 14) * 0.876;
    const jitter = (rand() - 0.5) * 0.022;
    const xRatio = clamp(baseRatio + jitter, 0.048, 0.952);
    const skylineWave = Math.sin(i * 0.74 + 0.45) * 0.14 + Math.cos(i * 1.48) * 0.08;
    const scale = clamp(0.76 + skylineWave + rand() * 0.24, 0.65, 1.17);
    const lean = (rand() - 0.5) * 0.17;
    const depthLayer = i % 3 === 1 ? 0.56 : i % 3 === 0 ? 0.84 : 1.0;
    const maturityOffset = (rand() - 0.5) * 2.3;

    const branches: SkeletalBranch[] = [];

    const addBranch = (
      parentIdx: number,
      attachT: number,
      relAngle: number,
      baseLength: number,
      baseThickness: number,
      depth: number,
      birthYear: number,
    ) => {
      const id = branches.length;
      const maxDepth = 4;
      const stopHere = depth >= maxDepth || (depth === 3 && rand() < 0.34);

      const bend = (rand() - 0.5) * (depth === 0 ? 0.16 : 0.28 + depth * 0.04);
      const matureSpan =
        depth === 0 ? 8.6 : depth === 1 ? 6.2 : depth === 2 ? 5.2 : 4.0 + rand() * 2.4;
      const flexibility =
        depth === 0 ? 0.16 : depth === 1 ? 0.58 : depth === 2 ? 1.05 : depth === 3 ? 1.55 : 2.05;

      branches.push({
        id,
        parentIdx,
        attachT,
        relAngle,
        baseLength,
        bend,
        baseThickness,
        depth,
        birthYear,
        matureSpan,
        flexibility,
        phaseOffset: rand() * Math.PI * 2,
        isTip: stopHere,
      });

      if (stopHere) return;

      const childCount = depth === 0 ? 3 : depth === 3 ? 1 + (rand() > 0.48 ? 1 : 0) : 2;
      for (let c = 0; c < childCount; c++) {
        let spread: number;
        let nextAttach: number;
        if (depth === 0) {
          spread = (c - 1) * (0.34 + rand() * 0.18) + (rand() - 0.5) * 0.12;
          nextAttach = c === 1 ? 0.96 : 0.6 + rand() * 0.28;
        } else if (childCount === 1) {
          spread = (rand() > 0.5 ? 1 : -1) * (0.22 + rand() * 0.24);
          nextAttach = 0.88 + rand() * 0.1;
        } else {
          spread = (c === 0 ? -1 : 1) * (0.27 + rand() * 0.26) + (rand() - 0.5) * 0.08;
          nextAttach = c === 0 ? 0.72 + rand() * 0.2 : 0.92 + rand() * 0.06;
        }

        const nextLen = baseLength * (depth === 0 ? 0.56 + rand() * 0.14 : 0.6 + rand() * 0.16);
        const nextThick = Math.max(0.42, baseThickness * 0.62);
        const nextBirth =
          depth === 0
            ? -1.6 + c * 0.75 + rand() * 0.9
            : depth === 1
              ? Math.max(1.8, birthYear + 3.4 + rand() * 2.6)
              : depth === 2
                ? birthYear + 3.4 + rand() * 3.8
                : birthYear + 3.8 + rand() * 4.0;

        addBranch(id, nextAttach, spread, nextLen, nextThick, depth + 1, nextBirth);
      }
    };

    // 主干从根部向上伸展（确保 YEAR 01 寒冬即具清晰挺拔的写意疏骨）
    addBranch(-1, 0, lean, 0.36 * scale, 3.4 * scale, 0, -5.5);

    trees.push({
      index: i,
      xRatio,
      scale,
      lean,
      depthLayer,
      maturityOffset,
      phase: rand() * Math.PI * 2,
      branches,
    });
  }

  // 远景树先绘，前景树后绘，形成东方山水墨韵景深层次
  return trees.sort((a, b) => a.depthLayer - b.depthLayer);
}

export function buildFloatingMotes(count: number): FloatingMote[] {
  const rand = createRng(992501);
  return Array.from({ length: count }, (_, i) => ({
    x: rand(),
    y: rand(),
    vx: (rand() - 0.32) * 0.024,
    vy: 0.017 + rand() * 0.034,
    size: 1.2 + rand() * 3.2,
    phase: rand() * Math.PI * 2,
    rot: rand() * Math.PI * 2,
    rotSpeed: (rand() - 0.5) * 1.6,
    tintIdx: i % 4,
  }));
}

/**
 * 沿二次贝塞尔曲线求值位置与切向角（确保子枝 100% 紧扣父枝，绝不脱节）
 */
function sampleQuadBezier(
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number,
  t: number,
): { x: number; y: number; angle: number } {
  const u = clamp(t, 0, 1);
  const inv = 1 - u;
  const x = inv * inv * x0 + 2 * inv * u * cx + u * u * x1;
  const y = inv * inv * y0 + 2 * inv * u * cy + u * u * y1;
  const tx = 2 * inv * (cx - x0) + 2 * u * (x1 - cx);
  const ty = 2 * inv * (cy - y0) + 2 * u * (y1 - cy);
  return { x, y, angle: Math.atan2(ty, tx) };
}

/**
 * 为主干与一级主枝绘制根粗梢细的东方水墨写意锥形枝干
 */
function drawTaperedInkBranch(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number,
  rootHalfW: number,
  tipHalfW: number,
  fillStyle: string,
): void {
  const steps = 6;
  const leftX: number[] = [];
  const leftY: number[] = [];
  const rightX: number[] = [];
  const rightY: number[] = [];

  for (let s = 0; s <= steps; s++) {
    const u = s / steps;
    const pt = sampleQuadBezier(x0, y0, cx, cy, x1, y1, u);
    const nx = -Math.sin(pt.angle);
    const ny = Math.cos(pt.angle);
    const hw = lerp(rootHalfW, tipHalfW, Math.pow(u, 0.85));
    leftX.push(pt.x + nx * hw);
    leftY.push(pt.y + ny * hw);
    rightX.push(pt.x - nx * hw);
    rightY.push(pt.y - ny * hw);
  }

  ctx.fillStyle = fillStyle;
  ctx.beginPath();
  ctx.moveTo(leftX[0], leftY[0]);
  for (let s = 1; s <= steps; s++) {
    ctx.lineTo(leftX[s], leftY[s]);
  }
  for (let s = steps; s >= 0; s--) {
    ctx.lineTo(rightX[s], rightY[s]);
  }
  ctx.closePath();
  ctx.fill();
}

/**
 * 绘制完整的 15 棵树 × 25 年非均质四季光影与风动分形画布
 */
export function renderFifteenTreesScene(params: FifteenTreesDrawParams): void {
  const {
    ctx,
    width,
    height,
    dpr,
    elapsed,
    dt,
    yearValue,
    tension,
    scrubWind,
    trees,
    motes,
    highlightedTreeIndex = null,
    ringGlintStrength = 0,
  } = params;

  const yVal = clamp(yearValue, 1, 25);
  const globalMaturity = (yVal - 1) / 24;
  const horizonY = height * 0.77;

  // 采样左 / 中 / 右三个空间锚点的非均质四季权重，构建水平斜向漫过的天幕气氛
  const wLeft = sampleSeasonWeights(resolveLocalYear(yVal, 0.14, 0.85));
  const wMid = sampleSeasonWeights(resolveLocalYear(yVal, 0.5, 0.85));
  const wRight = sampleSeasonWeights(resolveLocalYear(yVal, 0.86, 0.85));

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  // =========================================================================
  // 1. 非均质天幕基底（深炭基底 + 三区斜向季节气团漫移，避免整屏平板变色）
  // =========================================================================
  const baseSky = ctx.createLinearGradient(0, 0, 0, height);
  baseSky.addColorStop(0, 'rgba(9, 11, 16, 0.82)');
  baseSky.addColorStop(0.68, 'rgba(14, 18, 26, 0.54)');
  baseSky.addColorStop(0.79, 'rgba(7, 7, 9, 0.78)');
  baseSky.addColorStop(1, 'rgba(7, 7, 9, 0.94)');
  ctx.fillStyle = baseSky;
  ctx.fillRect(0, 0, width, height);

  const zoneSpecs = [
    { x: width * 0.2, y: height * 0.3, r: width * 0.48, w: wLeft },
    { x: width * 0.52, y: height * 0.36, r: width * 0.52, w: wMid },
    { x: width * 0.84, y: height * 0.28, r: width * 0.48, w: wRight },
  ];

  for (let z = 0; z < zoneSpecs.length; z++) {
    const zone = zoneSpecs[z];
    const sw = zone.w;
    const r = Math.round(sw.winter * 24 + sw.spring * 86 + sw.summer * 42 + sw.autumn * 118);
    const g = Math.round(sw.winter * 29 + sw.spring * 102 + sw.summer * 68 + sw.autumn * 64);
    const b = Math.round(sw.winter * 40 + sw.spring * 88 + sw.summer * 58 + sw.autumn * 36);
    const driftX = Math.sin(elapsed * 0.18 + z * 1.9) * width * 0.03;
    const driftY = Math.cos(elapsed * 0.22 + z * 1.4) * height * 0.025;
    const cloud = ctx.createRadialGradient(
      zone.x + driftX,
      zone.y + driftY,
      8,
      zone.x + driftX,
      zone.y + driftY,
      zone.r,
    );
    cloud.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.34)`);
    cloud.addColorStop(0.58, `rgba(${r}, ${g}, ${b}, 0.12)`);
    cloud.addColorStop(1, 'rgba(7, 7, 9, 0)');
    ctx.fillStyle = cloud;
    ctx.fillRect(0, 0, width, horizonY * 1.06);
  }

  // 春季 Kimura Hinami 偏心异步漂移浅花雾（先自左林渗入，再渐次漫布）
  const springAnchors = [0.22, 0.54, 0.8];
  for (let k = 0; k < springAnchors.length; k++) {
    const ax = springAnchors[k];
    const localSpring = sampleSeasonWeights(resolveLocalYear(yVal, ax, 0.9)).spring;
    if (localSpring <= 0.02) continue;
    const cx = (ax + Math.sin(elapsed * 0.21 + k * 2.1) * 0.045) * width;
    const cy = (0.3 + (k % 2) * 0.14 + Math.cos(elapsed * 0.26 + k) * 0.025) * horizonY;
    const radius = width * (0.28 + (k % 2) * 0.08);
    const mist = ctx.createRadialGradient(cx, cy, 4, cx, cy, radius);
    mist.addColorStop(0, `rgba(237, 235, 228, ${(0.2 * localSpring).toFixed(3)})`);
    mist.addColorStop(0.48, `rgba(148, 174, 152, ${(0.15 * localSpring).toFixed(3)})`);
    mist.addColorStop(1, 'rgba(44, 64, 53, 0)');
    ctx.fillStyle = mist;
    ctx.fillRect(0, 0, width, horizonY * 1.05);
  }

  // 夏季 digidiaryarchive 随风摇曳的复古 CCD 林间散景光斑 + 溪流折光水波
  if (wLeft.summer > 0.02 || wMid.summer > 0.02 || wRight.summer > 0.02) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let b = 0; b < 16; b++) {
      const baseX = (b * 0.068 + 0.05) % 0.94;
      const localSummer = sampleSeasonWeights(resolveLocalYear(yVal, baseX, 0.85)).summer;
      if (localSummer <= 0.02) continue;
      const windPush = sampleWindField(baseX, elapsed, tension, scrubWind) * 95;
      const bx = baseX * width + windPush + Math.sin(elapsed * 0.32 + b * 1.3) * 10;
      const by = (0.14 + (b % 4) * 0.15 + Math.cos(elapsed * 0.36 + b) * 0.02) * horizonY;
      const br = 20 + (b % 4) * 16;
      const g = ctx.createRadialGradient(bx, by, 0, bx, by, br);
      g.addColorStop(0, `rgba(242, 214, 166, ${(0.17 * localSummer).toFixed(3)})`);
      g.addColorStop(0.52, `rgba(104, 148, 124, ${(0.1 * localSummer).toFixed(3)})`);
      g.addColorStop(1, 'rgba(44, 64, 53, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(bx, by, br * 1.18, br * 0.86, 0.15, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 地平线下随风波推进的溪流折光
    ctx.save();
    for (let r = 0; r < 26; r++) {
      const xFrac = ((r * 0.173 + elapsed * (0.014 + (r % 3) * 0.005) + scrubWind * 0.18) % 1 + 1) % 1;
      const localSummer = sampleSeasonWeights(resolveLocalYear(yVal, xFrac, 0.9)).summer;
      if (localSummer <= 0.02) continue;
      const ry = horizonY + 8 + ((r + 0.5) / 26) * (height - horizonY - 14);
      const rw = 24 + (r % 5) * 17;
      const shimmer = 0.45 + 0.55 * Math.sin(elapsed * 1.9 + r * 1.45);
      ctx.strokeStyle =
        r % 3 === 0
          ? `rgba(242, 184, 114, ${(0.24 * localSummer * shimmer).toFixed(3)})`
          : `rgba(148, 184, 168, ${(0.17 * localSummer * shimmer).toFixed(3)})`;
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.moveTo(xFrac * width - rw * 0.5, ry);
      ctx.lineTo(xFrac * width + rw * 0.5, ry);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 秋季 pessimysm 非均质逆光金橙丁达尔斜射光束（随局部秋权重逐束点亮与呼吸）
  if (wLeft.autumn > 0.02 || wMid.autumn > 0.02 || wRight.autumn > 0.02) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';

    const sunAutumn = Math.max(wRight.autumn, wMid.autumn);
    const sunX = width * (0.74 + Math.sin(elapsed * 0.16) * 0.02);
    const sunGlow = ctx.createRadialGradient(
      sunX,
      height * 0.14,
      8,
      sunX - width * 0.04,
      height * 0.24,
      width * 0.58,
    );
    sunGlow.addColorStop(0, `rgba(242, 184, 114, ${(0.4 * sunAutumn).toFixed(3)})`);
    sunGlow.addColorStop(0.36, `rgba(255, 68, 26, ${(0.19 * sunAutumn).toFixed(3)})`);
    sunGlow.addColorStop(1, 'rgba(7, 7, 9, 0)');
    ctx.fillStyle = sunGlow;
    ctx.fillRect(0, 0, width, height);

    const raySeeds = [0.18, 0.34, 0.5, 0.66, 0.81, 0.92];
    for (let r = 0; r < raySeeds.length; r++) {
      const rx = raySeeds[r];
      const localAutumn = sampleSeasonWeights(resolveLocalYear(yVal, rx, 0.92)).autumn;
      if (localAutumn <= 0.02) continue;
      const windTilt = sampleWindField(rx, elapsed, tension, scrubWind) * 260;
      const topX = width * rx + Math.sin(elapsed * 0.26 + r * 1.4) * 14;
      const botX = topX - width * 0.25 + windTilt;
      const halfW = width * (0.026 + (r % 2) * 0.017);
      const pulse = 0.78 + 0.22 * Math.sin(elapsed * 0.72 + r * 1.9);

      const rayGrad = ctx.createLinearGradient(topX, 0, botX, horizonY * 1.08);
      rayGrad.addColorStop(0, `rgba(242, 184, 114, ${(0.24 * localAutumn * pulse).toFixed(3)})`);
      rayGrad.addColorStop(0.55, `rgba(255, 68, 26, ${(0.11 * localAutumn * pulse).toFixed(3)})`);
      rayGrad.addColorStop(1, 'rgba(242, 184, 114, 0)');
      ctx.fillStyle = rayGrad;
      ctx.beginPath();
      ctx.moveTo(topX - halfW * 0.42, 0);
      ctx.lineTo(topX + halfW * 0.42, 0);
      ctx.lineTo(botX + halfW * 1.65, horizonY * 1.08);
      ctx.lineTo(botX - halfW * 1.65, horizonY * 1.08);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // 地平细线
  ctx.strokeStyle = 'rgba(237, 235, 228, 0.14)';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(20, horizonY);
  ctx.lineTo(width - 20, horizonY);
  ctx.stroke();

  // =========================================================================
  // 2. 15 棵树的廿五载年轮波纹（非闭合写意呼吸弧，诠释“未完成的年轮”）
  // =========================================================================
  for (let i = 0; i < trees.length; i++) {
    const tree = trees[i];
    const tx = tree.xRatio * width;
    const localYr = resolveLocalYear(yVal + tree.maturityOffset * 0.35, tree.xRatio, tree.depthLayer);
    const localSeason = sampleSeasonWeights(localYr);
    const localMat = clamp((localYr - 1) / 24, 0, 1);
    const ringCount = Math.max(1, Math.round(1 + Math.pow(localMat, 0.85) * 5.2));
    const pulseOffset = (elapsed * 0.24 + tree.phase) % 1;

    for (let ring = 0; ring < ringCount; ring++) {
      const ringNorm = (ring + pulseOffset * 0.35) / 6;
      const rx = (8 + ringNorm * 39) * tree.scale;
      const ry = rx * 0.24;
      const alpha = (1 - ringNorm) * 0.28 * tree.depthLayer;

      const rCol = Math.round(
        localSeason.winter * 155 +
          localSeason.spring * 237 +
          localSeason.summer * 128 +
          localSeason.autumn * 242,
      );
      const gCol = Math.round(
        localSeason.winter * 160 +
          localSeason.spring * 235 +
          localSeason.summer * 174 +
          localSeason.autumn * 184,
      );
      const bCol = Math.round(
        localSeason.winter * 171 +
          localSeason.spring * 228 +
          localSeason.summer * 152 +
          localSeason.autumn * 114,
      );

      // 每圈年轮保留约 28°~42° 的呼吸缺口，呼应“年轮不必闭合、岁月未竟”的东方留白
      const isWhisperNodeTree = highlightedTreeIndex === tree.index;
      const glintBoost = isWhisperNodeTree ? 0.35 + ringGlintStrength * 0.45 : 0;
      const gapCenter = tree.phase + ring * 1.15 + elapsed * 0.08;
      const halfGap = 0.26 + (ring % 3) * 0.08;
      ctx.strokeStyle = isWhisperNodeTree
        ? `rgba(242, 184, 114, ${clamp(alpha + glintBoost, 0.16, 0.85).toFixed(3)})`
        : `rgba(${rCol}, ${gCol}, ${bCol}, ${alpha.toFixed(3)})`;
      ctx.lineWidth = isWhisperNodeTree ? 1.05 : 0.72;
      ctx.beginPath();
      ctx.ellipse(tx, horizonY + 4, rx, ry, 0, gapCenter + halfGap, gapCenter + Math.PI * 2 - halfGap);
      ctx.stroke();
    }
  }

  // =========================================================================
  // 3. 15 株层级骨骼分形树（正向运动学零脱节 + 随风呼吸微摆 + 局部季节光雾）
  // =========================================================================
  const maxTreeH = horizonY * 0.86;
  const solved: SolvedSegment[] = [];

  for (let i = 0; i < trees.length; i++) {
    const tree = trees[i];
    const rootX = tree.xRatio * width;
    const rootY = horizonY;

    // 该株树的非均质年份与四季权重
    const treeGrowthYear = clamp(yVal + tree.maturityOffset, 0.6, 26);
    const localSeasonYear = resolveLocalYear(yVal, tree.xRatio, tree.depthLayer);
    const sw = sampleSeasonWeights(localSeasonYear);
    const treeMaturity = clamp((treeGrowthYear - 1) / 24, 0, 1);
    const trunkScale = lerp(0.64, 1.06, Math.pow(treeMaturity, 0.76));
    const localWind = sampleWindField(tree.xRatio, elapsed, tension, scrubWind);

    // 树干墨色按四季平滑连续混合（绝不出现硬切跳变）
    const inkAlpha = lerp(0.45, 0.94, tree.depthLayer);
    const inkR = Math.round(sw.winter * 204 + sw.spring * 20 + sw.summer * 14 + sw.autumn * 24);
    const inkG = Math.round(sw.winter * 210 + sw.spring * 29 + sw.summer * 23 + sw.autumn * 15);
    const inkB = Math.round(sw.winter * 222 + sw.spring * 26 + sw.summer * 20 + sw.autumn * 12);
    const inkAlphaFinal = inkAlpha * lerp(1.0, 0.78, sw.winter);
    const branchInk = `rgba(${inkR}, ${inkG}, ${inkB}, ${inkAlphaFinal.toFixed(3)})`;

    // 逆光轮廓边线（秋季向光面金橙透光 + 春夏柔白边 + 冬季冷霜微脊）
    const rimAlpha =
      (sw.autumn * 0.54 + sw.spring * 0.24 + sw.summer * 0.16 + sw.winter * 0.18) *
      tree.depthLayer;
    const rimColor =
      sw.autumn > 0.35
        ? `rgba(242, 184, 114, ${rimAlpha.toFixed(3)})`
        : sw.winter > 0.45
          ? `rgba(237, 235, 228, ${(rimAlpha * 0.75).toFixed(3)})`
          : `rgba(237, 235, 228, ${(rimAlpha * 0.82).toFixed(3)})`;

    solved.length = tree.branches.length;
    ctx.lineCap = 'round';

    for (let b = 0; b < tree.branches.length; b++) {
      const seg = tree.branches[b];
      const segProgress = nonlinearBranchProgress(treeGrowthYear, seg.birthYear, seg.matureSpan);

      if (segProgress <= 0.015) {
        solved[b] = {
          x0: rootX,
          y0: rootY,
          cx: rootX,
          cy: rootY,
          x1: rootX,
          y1: rootY,
          progress: 0,
          tipAngle: -Math.PI / 2,
          visible: false,
        };
        continue;
      }

      let x0 = rootX;
      let y0 = rootY;
      let baseAngle = -Math.PI / 2;

      if (seg.parentIdx >= 0) {
        const parent = solved[seg.parentIdx];
        if (!parent || !parent.visible || parent.progress < seg.attachT * 0.78) {
          solved[b] = {
            x0: rootX,
            y0: rootY,
            cx: rootX,
            cy: rootY,
            x1: rootX,
            y1: rootY,
            progress: 0,
            tipAngle: -Math.PI / 2,
            visible: false,
          };
          continue;
        }
        // 在父枝当前真实生长曲线上精确采样连接点与切向角
        const uOnParent = clamp(seg.attachT / Math.max(parent.progress, 0.01), 0, 1);
        const anchor = sampleQuadBezier(
          parent.x0,
          parent.y0,
          parent.cx,
          parent.cy,
          parent.x1,
          parent.y1,
          uOnParent,
        );
        x0 = anchor.x;
        y0 = anchor.y;
        baseAngle = anchor.angle;
      }

      // 层级柔韧风摆 + 末梢高频微颤
      const microFlutter =
        seg.depth >= 2
          ? Math.sin(elapsed * (1.85 + seg.depth * 0.55) + tree.phase + seg.phaseOffset) *
            0.014 *
            seg.depth
          : 0;
      const angle = baseAngle + seg.relAngle + localWind * seg.flexibility + microFlutter;
      const len = seg.baseLength * maxTreeH * trunkScale * segProgress;

      const x1 = x0 + Math.cos(angle) * len;
      const y1 = y0 + Math.sin(angle) * len;
      const bendWithWind = seg.bend + localWind * seg.flexibility * 0.35;
      const cx = (x0 + x1) * 0.5 + Math.cos(angle + Math.PI / 2) * len * bendWithWind;
      const cy = (y0 + y1) * 0.5 + Math.sin(angle + Math.PI / 2) * len * bendWithWind;

      const tipSample = sampleQuadBezier(x0, y0, cx, cy, x1, y1, 1);
      solved[b] = {
        x0,
        y0,
        cx,
        cy,
        x1,
        y1,
        progress: segProgress,
        tipAngle: tipSample.angle,
        visible: true,
      };

      const girthGrowth = lerp(0.72, 1.14, Math.pow(treeMaturity, 0.8));
      const lw = Math.max(0.45, seg.baseThickness * girthGrowth * (0.45 + 0.55 * segProgress));

      // 逆光透光边线（向右上太阳方向微偏 0.9px）
      if (rimAlpha > 0.05 && seg.depth <= 2) {
        ctx.strokeStyle = rimColor;
        ctx.lineWidth = lw + 1.05;
        ctx.beginPath();
        ctx.moveTo(x0 + 0.85, y0 - 0.45);
        ctx.quadraticCurveTo(cx + 1.0, cy - 0.6, x1 + 0.75, y1 - 0.4);
        ctx.stroke();
      }

      // 主干与一级主枝以东方毛笔锥度绘形，二~四级细枝以纤细圆润曲线描绘
      if (seg.depth <= 1 && lw >= 1.55) {
        drawTaperedInkBranch(
          ctx,
          x0,
          y0,
          cx,
          cy,
          x1,
          y1,
          lw * 0.6,
          lw * 0.34,
          branchInk,
        );
      } else {
        ctx.strokeStyle = branchInk;
        ctx.lineWidth = lw;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.quadraticCurveTo(cx, cy, x1, y1);
        ctx.stroke();
      }

      // 枝梢季节微光花雾 / 松烟青叶簇 / 逆光红金秋晕：
      // 践行“枝桠不必长满，季节不必走向圆满”——保留约 20% 朝向天幕的未竟疏枝（Unfinished Skyward Boughs），
      // 仅在枝端凝结一点微弱琥珀新芽，使树冠在 YEAR 25 依然保有通透的呼吸天空留白
      const isUnfinishedSkywardTip = seg.isTip && (b + i) % 5 === 0;
      if (isUnfinishedSkywardTip && segProgress > 0.35) {
        const budAlpha = (0.28 + 0.22 * Math.sin(elapsed * 1.4 + b)) * tree.depthLayer;
        ctx.fillStyle = `rgba(242, 184, 114, ${budAlpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x1, y1, 1.35 * tree.scale, 0, Math.PI * 2);
        ctx.fill();
      } else if (segProgress > 0.38 && (seg.depth >= 2 || seg.isTip)) {
        const foliageAlpha = segProgress * tree.depthLayer;

        if (sw.spring > 0.04) {
          const r = (5.2 + (b % 4) * 2.6) * tree.scale;
          const g = ctx.createRadialGradient(x1, y1, 0, x1, y1, r);
          g.addColorStop(
            0,
            b % 2 === 0
              ? `rgba(237, 235, 228, ${(0.44 * sw.spring * foliageAlpha).toFixed(3)})`
              : `rgba(176, 198, 178, ${(0.38 * sw.spring * foliageAlpha).toFixed(3)})`,
          );
          g.addColorStop(1, 'rgba(237, 235, 228, 0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(x1, y1, r, 0, Math.PI * 2);
          ctx.fill();
        }

        if (sw.summer > 0.04) {
          const r = (6.8 + (b % 4) * 3.1) * tree.scale;
          const g = ctx.createRadialGradient(x1, y1, 0, x1, y1, r);
          g.addColorStop(0, `rgba(68, 108, 88, ${(0.46 * sw.summer * foliageAlpha).toFixed(3)})`);
          g.addColorStop(0.6, `rgba(44, 64, 53, ${(0.22 * sw.summer * foliageAlpha).toFixed(3)})`);
          g.addColorStop(1, 'rgba(44, 64, 53, 0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(x1, y1, r, 0, Math.PI * 2);
          ctx.fill();
        }

        if (sw.autumn > 0.04) {
          const r = (6.5 + (b % 4) * 3.2) * tree.scale;
          const g = ctx.createRadialGradient(x1, y1, 0, x1, y1, r);
          g.addColorStop(
            0,
            b % 3 === 0
              ? `rgba(255, 68, 26, ${(0.46 * sw.autumn * foliageAlpha).toFixed(3)})`
              : `rgba(242, 184, 114, ${(0.52 * sw.autumn * foliageAlpha).toFixed(3)})`,
          );
          g.addColorStop(1, 'rgba(255, 68, 26, 0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(x1, y1, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  // =========================================================================
  // 4. 随空间风场与局部季节漂移的空气微粒：冬雪噪 / 春瓣雾 / 秋逆光落叶（受性能降级密度约束）
  // =========================================================================
  const activeMotesCount = Math.max(
    14,
    Math.round(motes.length * clamp(params.moteRatio ?? 1, 0.25, 1)),
  );
  const reducedMotion = Boolean(params.reducedMotion);

  for (let i = 0; i < activeMotesCount; i++) {
    const m = motes[i];
    const localSw = sampleSeasonWeights(resolveLocalYear(yVal, m.x, 0.9));
    const localW = reducedMotion ? 0 : sampleWindField(m.x, elapsed, tension, scrubWind);
    const baseSpeedMul = localSw.winter > 0.5 ? 0.85 : localSw.autumn > 0.45 ? 1.18 : 0.56;
    const speedMul = reducedMotion ? baseSpeedMul * 0.2 : baseSpeedMul;

    m.x =
      ((m.x + (m.vx + localW * 0.42 + Math.sin(elapsed * 0.72 + m.phase) * 0.01) * dt * speedMul) %
        1 +
        1) %
      1;
    m.y = (m.y + m.vy * dt * speedMul) % 1;
    m.rot += (m.rotSpeed + localW * 12) * dt * (reducedMotion ? 0.25 : 1);

    const px = m.x * width;
    const py = m.y * height;

    if (localSw.winter > 0.08) {
      ctx.fillStyle = `rgba(237, 235, 228, ${(0.48 * localSw.winter).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(px, py, m.size * 0.48, 0, Math.PI * 2);
      ctx.fill();
    }

    if (localSw.spring > 0.08 && i % 2 === 0) {
      ctx.fillStyle = `rgba(237, 235, 228, ${(0.36 * localSw.spring).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(px, py, m.size * 0.86, m.size * 0.44, m.rot, 0, Math.PI * 2);
      ctx.fill();
    }

    if (localSw.autumn > 0.08 && i < Math.round(44 * clamp(params.moteRatio ?? 1, 0.35, 1))) {
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(m.rot);
      ctx.fillStyle =
        m.tintIdx === 0
          ? `rgba(255, 68, 26, ${(0.64 * localSw.autumn).toFixed(3)})`
          : `rgba(242, 184, 114, ${(0.62 * localSw.autumn).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(0, 0, m.size * 1.45, m.size * 0.52, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // 冬季非均质胶片横纹雪噪肌理（减弱动态下静定不闪烁）
  const maxWinter = Math.max(wLeft.winter, wMid.winter, wRight.winter);
  if (maxWinter > 0.14) {
    const winterGrad = ctx.createLinearGradient(0, 0, width, 0);
    winterGrad.addColorStop(0, `rgba(155, 160, 171, ${(0.048 * wLeft.winter).toFixed(3)})`);
    winterGrad.addColorStop(0.5, `rgba(155, 160, 171, ${(0.048 * wMid.winter).toFixed(3)})`);
    winterGrad.addColorStop(1, `rgba(155, 160, 171, ${(0.048 * wRight.winter).toFixed(3)})`);
    ctx.fillStyle = winterGrad;
    const grainPhase = reducedMotion ? 0 : Math.floor(elapsed * 22) * 13;
    for (let g = 0; g < 18; g++) {
      const gy = (g * 47 + grainPhase) % Math.max(height, 1);
      ctx.fillRect(0, gy, width, 1);
    }
  }

  // 底部边缘年轮微光落锚（随全局成熟度轻微显影）
  if (globalMaturity > 0.1) {
    const groundAura = ctx.createLinearGradient(0, horizonY, 0, height);
    groundAura.addColorStop(0, `rgba(242, 184, 114, ${(0.035 * globalMaturity * wMid.autumn).toFixed(3)})`);
    groundAura.addColorStop(1, 'rgba(7, 7, 9, 0)');
    ctx.fillStyle = groundAura;
    ctx.fillRect(0, horizonY, width, height - horizonY);
  }

  // =========================================================================
  // 5. 先锋跃迁二：康德式“本体剖面视界” — 第四幕树木生长递归分形角度标尺与贝塞尔控制多边形
  // =========================================================================
  const noumenalFactor = clamp(params.noumenalFactor ?? 0, 0, 1);
  if (noumenalFactor > 0.01) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, width * noumenalFactor, height);
    ctx.clip();

    // 压暗表象层色彩以凸显 1px 黑/白/朱红分形几何测绘线稿
    ctx.fillStyle = 'rgba(7, 7, 9, 0.72)';
    ctx.fillRect(0, 0, width * noumenalFactor, height);

    // 水平地平基准线与分形递归高度标尺
    ctx.strokeStyle = 'rgba(237, 235, 228, 0.45)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(0, horizonY);
    ctx.lineTo(width, horizonY);
    ctx.stroke();
    ctx.setLineDash([]);

    const monoFont =
      (typeof window !== 'undefined'
        ? getComputedStyle(document.documentElement).getPropertyValue('--font-sans').trim()
        : '') || "'GenSekiGothic2', system-ui, sans-serif";
    ctx.font = `400 13px ${monoFont}`;

    const blueprintSolved: SolvedSegment[] = [];

    for (let i = 0; i < trees.length; i++) {
      const tree = trees[i];
      const rootX = tree.xRatio * width;
      const rootY = horizonY;
      const treeGrowthYear = clamp(yVal + tree.maturityOffset, 0.6, 26);
      const treeMaturity = clamp((treeGrowthYear - 1) / 24, 0, 1);
      const trunkScale = lerp(0.64, 1.06, Math.pow(treeMaturity, 0.76));
      const localWind = sampleWindField(tree.xRatio, elapsed, tension, scrubWind);
      const isFeaturedTree = i % 3 === 1 || highlightedTreeIndex === tree.index;

      blueprintSolved.length = tree.branches.length;

      for (let b = 0; b < tree.branches.length; b++) {
        const seg = tree.branches[b];
        const segProgress = nonlinearBranchProgress(treeGrowthYear, seg.birthYear, seg.matureSpan);
        if (segProgress <= 0.015) {
          blueprintSolved[b] = {
            x0: rootX,
            y0: rootY,
            cx: rootX,
            cy: rootY,
            x1: rootX,
            y1: rootY,
            progress: 0,
            tipAngle: -Math.PI / 2,
            visible: false,
          };
          continue;
        }

        let x0 = rootX;
        let y0 = rootY;
        let baseAngle = -Math.PI / 2;

        if (seg.parentIdx >= 0) {
          const parent = blueprintSolved[seg.parentIdx];
          if (!parent || !parent.visible || parent.progress < seg.attachT * 0.78) {
            blueprintSolved[b] = {
              x0: rootX,
              y0: rootY,
              cx: rootX,
              cy: rootY,
              x1: rootX,
              y1: rootY,
              progress: 0,
              tipAngle: -Math.PI / 2,
              visible: false,
            };
            continue;
          }
          const uOnParent = clamp(seg.attachT / Math.max(parent.progress, 0.01), 0, 1);
          const anchor = sampleQuadBezier(
            parent.x0,
            parent.y0,
            parent.cx,
            parent.cy,
            parent.x1,
            parent.y1,
            uOnParent,
          );
          x0 = anchor.x;
          y0 = anchor.y;
          baseAngle = anchor.angle;
        }

        const angle = baseAngle + seg.relAngle + localWind * seg.flexibility;
        const len = seg.baseLength * maxTreeH * trunkScale * segProgress;
        const x1 = x0 + Math.cos(angle) * len;
        const y1 = y0 + Math.sin(angle) * len;
        const bendWithWind = seg.bend + localWind * seg.flexibility * 0.35;
        const cx = (x0 + x1) * 0.5 + Math.cos(angle + Math.PI / 2) * len * bendWithWind;
        const cy = (y0 + y1) * 0.5 + Math.sin(angle + Math.PI / 2) * len * bendWithWind;
        const tipSample = sampleQuadBezier(x0, y0, cx, cy, x1, y1, 1);

        blueprintSolved[b] = {
          x0,
          y0,
          cx,
          cy,
          x1,
          y1,
          progress: segProgress,
          tipAngle: tipSample.angle,
          visible: true,
        };

        // 1px 骨骼主线（纸白 #EDEBE4）
        ctx.strokeStyle =
          seg.depth <= 1 ? 'rgba(237, 235, 228, 0.88)' : 'rgba(237, 235, 228, 0.52)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.quadraticCurveTo(cx, cy, x1, y1);
        ctx.stroke();

        // 代表性分形树：绘制二次贝塞尔控制多边形与递归分枝量角器圆弧标尺
        if (isFeaturedTree && seg.depth >= 1 && seg.depth <= 2) {
          // 贝塞尔控制切线 (x0,y0) -> (cx,cy) -> (x1,y1)
          ctx.strokeStyle = 'rgba(155, 160, 171, 0.34)';
          ctx.setLineDash([2, 3]);
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(cx, cy);
          ctx.lineTo(x1, y1);
          ctx.stroke();
          ctx.setLineDash([]);

          // 分叉节点 3x3 工程方标
          ctx.fillStyle = '#EDEBE4';
          ctx.fillRect(x0 - 1.5, y0 - 1.5, 3, 3);

          // 递归分形夹角量角器弧（朱红 #FF441A 1px 圆弧）
          const arcR = seg.depth === 1 ? 16 : 11;
          const startA = Math.min(baseAngle, angle);
          const endA = Math.max(baseAngle, angle);
          ctx.strokeStyle = '#FF441A';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(x0, y0, arcR, startA, endA);
          ctx.stroke();

          // 父枝切向基准延展虚线
          ctx.strokeStyle = 'rgba(255, 68, 26, 0.48)';
          ctx.setLineDash([2, 2]);
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x0 + Math.cos(baseAngle) * (arcR + 6), y0 + Math.sin(baseAngle) * (arcR + 6));
          ctx.stroke();
          ctx.setLineDash([]);

          if (seg.depth === 1 && b <= 2) {
            const deg = ((seg.relAngle * 180) / Math.PI).toFixed(1);
            ctx.fillStyle = '#FF441A';
            ctx.fillText(`Δθ=${deg}°`, x0 + 8, y0 - 6);
          }
        }
      }

      // 根部未闭合年轮缺口角度标尺
      if (isFeaturedTree) {
        ctx.fillStyle = 'rgba(237, 235, 228, 0.82)';
        ctx.fillText(
          `T.${String(tree.index + 1).padStart(2, '0')} // Δφ=34°`,
          rootX - 36,
          horizonY + 22,
        );
      }
    }

    ctx.restore();
  }

  ctx.restore();
}

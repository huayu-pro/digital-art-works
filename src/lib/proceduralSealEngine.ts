import { clamp, lerp } from '@/lib/math';
import type { ConstellationStarNode } from '@/lib/visitorConstellation';

export type SealCarvingPolarity = 'yin' | 'yang';

export interface SealStrokePath {
  id: string;
  /** SVG path d 字符串（基于 0..72 归一化印面坐标系） */
  d: string;
  /** 笔画刀锋宽度 */
  strokeWidth: number;
  /** 线段端点样式 */
  cap?: 'square' | 'butt' | 'round';
}

export interface SealErosionPolygon {
  id: string;
  /** 多边形顶点列表（0..72 坐标系） */
  points: Array<{ x: number; y: number }>;
  /** 作用层级：rim 边框击边残缺 | surface 印面飞白砂眼 */
  kind: 'rim' | 'surface';
}

export interface ProceduralSealSpec {
  /** 32-bit 漫游特征哈希种子 */
  seed: number;
  seedHex: string;
  /** 阴文 ('yin', 白文印, meanTension < 0.40) | 阳文 ('yang', 朱文印, meanTension >= 0.40) */
  polarity: SealCarvingPolarity;
  /** 中文印式与刀法铭文 */
  styleLabelZh: string;
  /** 英文印式铭文 */
  styleLabelEn: string;
  /** 古典印泥主色（八宝朱磦 #B83B28 或深渊冷绛朱砂 #A43524） */
  cinnabarHex: string;
  /** 初落印时的湿润朱砂色 */
  wetCinnabarHex: string;
  /** 阴文刻线/留白底色 */
  paperReliefHex: string;
  /** 印框外边界（0..72 空间） */
  frame: {
    x: number;
    y: number;
    w: number;
    h: number;
    borderWidth: number;
    cornerChamfer: number;
  };
  /** 秦汉非对称界格线 */
  partitionLines: SealStrokePath[];
  /** 「栖梧」篆意几何变体与观者星图融合笔画 */
  glyphStrokes: SealStrokePath[];
  /** 星图微金石节点（刀刻方点） */
  starNodes: Array<{ x: number; y: number; size: number }>;
  /** 击边残破与飞白砂眼多边形 */
  erosions: SealErosionPolygon[];
  /** SVG feTurbulence 随机种子 */
  turbulenceSeed: number;
}

/**
 * Mulberry32 确定性伪随机数生成器（Seeded PRNG）
 */
export function createSeededPRNG(seed: number): () => number {
  let a = seed >>> 0;
  if (a === 0) a = 0x6d2b79f5;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fmt(n: number): string {
  return n.toFixed(2);
}

/**
 * 构建带切刀微折角的金石线段路径
 */
function knifeLine(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  kinkOffset = 0,
): string {
  if (Math.abs(kinkOffset) < 0.05) {
    return `M ${fmt(x1)} ${fmt(y1)} L ${fmt(x2)} ${fmt(y2)}`;
  }
  const mx = (x1 + x2) * 0.5 + kinkOffset;
  const my = (y1 + y2) * 0.5 - kinkOffset * 0.45;
  return `M ${fmt(x1)} ${fmt(y1)} L ${fmt(mx)} ${fmt(my)} L ${fmt(x2)} ${fmt(y2)}`;
}

/**
 * 程序化金石篆刻生成算法（ProceduralSealCarver Engine）：
 * - 输入：本次漫游特征哈希 seed、平均张力 meanTension、漫游星图节点 stars
 * - 输出：72×72 归一化坐标系下的唯一金石印章几何描述（支持 SVG 与离屏高分 Canvas 双通道渲染）
 */
export function generateProceduralSeal(params: {
  seed: number;
  meanTension: number;
  stars?: ConstellationStarNode[];
}): ProceduralSealSpec {
  const { seed, meanTension, stars = [] } = params;
  const rand = createSeededPRNG(seed);

  // 1. 阴文（白文）与阳文（朱文）随心境自动择定：
  // 平均 tension < 0.40 -> 白文印（实心朱砂底 + 刀刻细白线）
  // 平均 tension >= 0.40 -> 朱文印（细劲朱砂边框 + 留白飞白）
  const polarity: SealCarvingPolarity = meanTension < 0.4 ? 'yin' : 'yang';

  const knifeStyleIdx = Math.floor(rand() * 3);
  const yinKnifeNames = ['白文 · 沉渊切刀', '白文 · 汉印方折', '白文 · 苍石冲刀'] as const;
  const yangKnifeNames = ['朱文 · 临界飞白', '朱文 · 细劲铁线', '朱文 · 破茧冲刀'] as const;

  const styleLabelZh =
    polarity === 'yin' ? yinKnifeNames[knifeStyleIdx] : yangKnifeNames[knifeStyleIdx];
  const styleLabelEn =
    polarity === 'yin' ? 'YIN INTAGLIO // ABYSS SEAL' : 'YANG RELIEF // LIMINAL SEAL';

  // 考究的古典八宝印泥朱砂色（严禁刺眼 #FF0000）
  const cinnabarHex =
    meanTension < 0.22
      ? '#A83625' // 深渊沉静冷绛朱砂
      : meanTension > 0.72
        ? '#C23E29' // 炽烈西泠朱磦
        : '#B83B28'; // 临界古典朱砂
  const wetCinnabarHex = '#D24A34';
  const paperReliefHex = '#EDEBE4';

  // 2. 印框比例与非对称界格切分（72×72 空间）
  // 随种子在经典汉方印与微修长方印之间细微变化
  const padX = Number(lerp(4.2, 6.2, rand()).toFixed(2));
  const padY = Number(lerp(4.0, 5.4, rand()).toFixed(2));
  const frameW = Number((72 - padX * 2).toFixed(2));
  const frameH = Number((72 - padY * 2).toFixed(2));
  const borderWidth = polarity === 'yin' ? Number(lerp(2.2, 3.0, rand()).toFixed(2)) : Number(lerp(2.1, 2.7, rand()).toFixed(2));
  const cornerChamfer = Number(lerp(0.8, 2.2, rand()).toFixed(2));

  // 非对称竖界格线：右室（「栖」篆字，传统印章右起）与左室（「梧」篆字 × 观者星图拓扑）
  const splitRatio = lerp(0.45, 0.55, rand());
  const splitX = Number((padX + frameW * splitRatio).toFixed(2));
  const hasCrossBar = rand() > 0.28;
  const leftSplitY = Number((padY + frameH * lerp(0.38, 0.56, rand())).toFixed(2));

  const partitionLines: SealStrokePath[] = [
    {
      id: 'part-vertical',
      d: knifeLine(splitX, padY + 1.2, splitX, padY + frameH - 1.2, (rand() - 0.5) * 0.6),
      strokeWidth: Number(lerp(1.45, 1.95, rand()).toFixed(2)),
      cap: 'square',
    },
  ];

  if (hasCrossBar) {
    partitionLines.push({
      id: 'part-horizontal-left',
      d: knifeLine(padX + 1.4, leftSplitY, splitX - 0.8, leftSplitY, (rand() - 0.5) * 0.4),
      strokeWidth: Number(lerp(1.25, 1.65, rand()).toFixed(2)),
      cap: 'square',
    });
  }

  const strokeW = Number(lerp(2.05, 2.55, rand()).toFixed(2));
  const subStrokeW = Number((strokeW * 0.86).toFixed(2));
  const glyphStrokes: SealStrokePath[] = [];

  // ============================================================================
  // 3A. 右室（splitX .. padX + frameW）：「栖」字小篆金石几何变体（木 + 西/栖鸟）
  // ============================================================================
  const rLeft = splitX + 3.2;
  const rRight = padX + frameW - 3.2;
  const rWidth = Math.max(12, rRight - rLeft);
  const rTop = padY + 4.4;
  const rBottom = padY + frameH - 4.4;
  const rHeight = rBottom - rTop;

  // 右室内部左右或上下排布（随种子生成变体）
  const qiVerticalLayout = rand() > 0.35;

  if (qiVerticalLayout) {
    // 上「西（栖巢）」下「木（梧桐枝）」小篆纵向结体
    const midY = rTop + rHeight * lerp(0.44, 0.52, rand());
    const cx = rLeft + rWidth * 0.5;

    // 顶部栖鸟飞羽冠线
    const crestY = rTop + 1.5;
    glyphStrokes.push({
      id: 'qi-crest',
      d: `M ${fmt(rLeft + 1.2)} ${fmt(crestY + 1.8)} L ${fmt(cx)} ${fmt(crestY)} L ${fmt(rRight - 1.2)} ${fmt(crestY + 1.8)}`,
      strokeWidth: subStrokeW,
      cap: 'square',
    });

    // 「西」篆格方廓与内十字界
    const boxTop = crestY + 3.8;
    const boxBottom = midY - 1.8;
    const boxL = rLeft + 1.4;
    const boxR = rRight - 1.4;
    glyphStrokes.push({
      id: 'qi-nest-box',
      d: `M ${fmt(boxL)} ${fmt(boxTop)} L ${fmt(boxR)} ${fmt(boxTop)} L ${fmt(boxR)} ${fmt(boxBottom)} L ${fmt(boxL)} ${fmt(boxBottom)} Z`,
      strokeWidth: subStrokeW,
      cap: 'square',
    });
    const innerX1 = lerp(boxL, boxR, 0.36);
    const innerX2 = lerp(boxL, boxR, 0.66);
    glyphStrokes.push({
      id: 'qi-nest-pillar-1',
      d: knifeLine(innerX1, boxTop - 2.0, innerX1, boxBottom),
      strokeWidth: subStrokeW * 0.9,
      cap: 'square',
    });
    glyphStrokes.push({
      id: 'qi-nest-pillar-2',
      d: knifeLine(innerX2, boxTop - 2.0, innerX2, boxBottom),
      strokeWidth: subStrokeW * 0.9,
      cap: 'square',
    });

    // 下部「木」篆体：中轴立干 + 上仰双枝 + 下垂双根
    const treeTop = midY + 1.2;
    const branchY = lerp(treeTop + 3.5, rBottom - 5.0, 0.42);
    const rootY = lerp(branchY + 2.5, rBottom - 2.5, 0.5);

    glyphStrokes.push({
      id: 'qi-tree-trunk',
      d: knifeLine(cx, treeTop, cx, rBottom, (rand() - 0.5) * 0.45),
      strokeWidth: strokeW,
      cap: 'square',
    });
    // 上仰弧枝（小篆木字向上抱合之势）
    glyphStrokes.push({
      id: 'qi-tree-bough',
      d: `M ${fmt(rLeft + 1.0)} ${fmt(treeTop + 1.8)} L ${fmt(rLeft + 1.0)} ${fmt(branchY)} L ${fmt(rRight - 1.0)} ${fmt(branchY)} L ${fmt(rRight - 1.0)} ${fmt(treeTop + 1.8)}`,
      strokeWidth: subStrokeW,
      cap: 'square',
    });
    // 下展根脉
    glyphStrokes.push({
      id: 'qi-tree-roots',
      d: `M ${fmt(rLeft + 1.6)} ${fmt(rBottom - 0.8)} L ${fmt(rLeft + 1.6)} ${fmt(rootY)} L ${fmt(rRight - 1.6)} ${fmt(rootY)} L ${fmt(rRight - 1.6)} ${fmt(rBottom - 0.8)}`,
      strokeWidth: subStrokeW,
      cap: 'square',
    });
  } else {
    // 左右窄长小篆结体：左「木」右「西」
    const woodX = rLeft + rWidth * 0.28;
    const nestL = rLeft + rWidth * 0.48;
    const nestR = rRight - 0.6;
    const nestCx = (nestL + nestR) * 0.5;

    glyphStrokes.push({
      id: 'qi-side-trunk',
      d: knifeLine(woodX, rTop + 1.0, woodX, rBottom - 1.0),
      strokeWidth: strokeW,
      cap: 'square',
    });
    const bY = rTop + rHeight * 0.34;
    const rtY = rTop + rHeight * 0.68;
    glyphStrokes.push({
      id: 'qi-side-bough',
      d: `M ${fmt(rLeft + 0.4)} ${fmt(bY - 4.2)} L ${fmt(rLeft + 0.4)} ${fmt(bY)} L ${fmt(woodX + 3.6)} ${fmt(bY)}`,
      strokeWidth: subStrokeW,
      cap: 'square',
    });
    glyphStrokes.push({
      id: 'qi-side-root',
      d: `M ${fmt(rLeft + 0.6)} ${fmt(rtY + 5.2)} L ${fmt(rLeft + 0.6)} ${fmt(rtY)} L ${fmt(woodX + 3.4)} ${fmt(rtY)}`,
      strokeWidth: subStrokeW,
      cap: 'square',
    });

    // 右侧「西」长篆廊
    const nTop = rTop + 3.2;
    const nBot = rBottom - 2.2;
    glyphStrokes.push({
      id: 'qi-side-nest-top',
      d: knifeLine(nestL, rTop + 1.2, nestR, rTop + 1.2),
      strokeWidth: subStrokeW,
      cap: 'square',
    });
    glyphStrokes.push({
      id: 'qi-side-nest-frame',
      d: `M ${fmt(nestL)} ${fmt(nTop)} L ${fmt(nestR)} ${fmt(nTop)} L ${fmt(nestR)} ${fmt(nBot)} L ${fmt(nestL)} ${fmt(nBot)} Z`,
      strokeWidth: subStrokeW,
      cap: 'square',
    });
    glyphStrokes.push({
      id: 'qi-side-nest-mid',
      d: knifeLine(nestCx, rTop + 1.2, nestCx, nBot),
      strokeWidth: subStrokeW * 0.88,
      cap: 'square',
    });
    const crossMidY = lerp(nTop, nBot, 0.52);
    glyphStrokes.push({
      id: 'qi-side-nest-rung',
      d: knifeLine(nestL, crossMidY, nestR, crossMidY),
      strokeWidth: subStrokeW * 0.88,
      cap: 'square',
    });
  }

  // ============================================================================
  // 3B. 左室（padX .. splitX）：「梧」篆意变体 × 观者漫游星图拓扑符号
  // ============================================================================
  const lLeft = padX + 3.2;
  const lRight = splitX - 3.2;
  const lWidth = Math.max(12, lRight - lLeft);
  const lTop = padY + 4.4;
  const lBottom = padY + frameH - 4.4;
  const lHeight = lBottom - lTop;
  const lCx = lLeft + lWidth * 0.5;

  if (hasCrossBar) {
    // 上格：「吾」之五字交叉金石回纹
    const uTop = lTop;
    const uBot = leftSplitY - 3.0;
    const uMidY = (uTop + uBot) * 0.5;

    glyphStrokes.push({
      id: 'wu-top-bar',
      d: knifeLine(lLeft + 0.8, uTop, lRight - 0.8, uTop),
      strokeWidth: strokeW,
      cap: 'square',
    });
    glyphStrokes.push({
      id: 'wu-mid-bar',
      d: knifeLine(lLeft + 1.6, uMidY, lRight - 1.6, uMidY),
      strokeWidth: subStrokeW,
      cap: 'square',
    });
    glyphStrokes.push({
      id: 'wu-bot-bar',
      d: knifeLine(lLeft + 0.8, uBot, lRight - 0.8, uBot),
      strokeWidth: strokeW,
      cap: 'square',
    });
    // 交叉斜刀（小篆「五」之 X 形或双折柱）
    const diagTilt = lerp(1.6, 3.4, rand()) * (rand() > 0.5 ? 1 : -1);
    glyphStrokes.push({
      id: 'wu-pillar-a',
      d: knifeLine(lCx - diagTilt, uTop, lCx + diagTilt, uBot),
      strokeWidth: subStrokeW,
      cap: 'square',
    });

    // 下格：「口」印室 + 观者漫游星图金石折线拓扑
    const dTop = leftSplitY + 3.0;
    const dBot = lBottom;
    const mouthTop = lerp(dTop + (dBot - dTop) * 0.52, dBot - 7.5, 0.5);

    // 漫游星图折线刻印于左室中部
    const starZoneTop = dTop + 0.6;
    const starZoneBot = Math.max(starZoneTop + 6, mouthTop - 2.6);
    const starNodes: Array<{ x: number; y: number; size: number }> = [];

    const activeStars =
      stars.length >= 3
        ? stars.slice(0, 5)
        : [
            { x: 18, y: 62 },
            { x: 38, y: 28 },
            { x: 66, y: 48 },
            { x: 85, y: 32 },
          ];

    const mappedPts = activeStars.map((st, idx) => {
      const nx = clamp((st.x - 10) / 80, 0, 1);
      const ny = clamp((st.y - 14) / 72, 0, 1);
      const px = lerp(lLeft + 1.4, lRight - 1.4, (nx * 0.75 + (idx / Math.max(1, activeStars.length - 1)) * 0.25));
      const py = lerp(starZoneTop + 1.0, starZoneBot - 1.0, ny);
      return { x: Number(px.toFixed(2)), y: Number(py.toFixed(2)) };
    });

    if (mappedPts.length >= 2) {
      const polyD = mappedPts
        .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${fmt(pt.x)} ${fmt(pt.y)}`)
        .join(' ');
      glyphStrokes.push({
        id: 'wu-constellation-spine',
        d: polyD,
        strokeWidth: subStrokeW * 0.92,
        cap: 'square',
      });
    }

    mappedPts.forEach((pt, idx) => {
      if (idx === 0 || idx === mappedPts.length - 1 || idx === 2) {
        starNodes.push({
          x: pt.x,
          y: pt.y,
          size: Number(lerp(2.2, 2.9, rand()).toFixed(2)),
        });
      }
    });

    // 底部「口」印框（镇印底座）
    glyphStrokes.push({
      id: 'wu-mouth-seal',
      d: `M ${fmt(lLeft + 1.6)} ${fmt(mouthTop)} L ${fmt(lRight - 1.6)} ${fmt(mouthTop)} L ${fmt(lRight - 1.6)} ${fmt(dBot)} L ${fmt(lLeft + 1.6)} ${fmt(dBot)} Z`,
      strokeWidth: strokeW * 0.94,
      cap: 'square',
    });

    return buildFinalSealSpec({
      seed,
      polarity,
      styleLabelZh,
      styleLabelEn,
      cinnabarHex,
      wetCinnabarHex,
      paperReliefHex,
      padX,
      padY,
      frameW,
      frameH,
      borderWidth,
      cornerChamfer,
      partitionLines,
      glyphStrokes,
      starNodes,
      rand,
    });
  }

  // 无横界格时的通栏左室（上「木/星轨」下「吾口」）
  const midY = lTop + lHeight * 0.56;
  glyphStrokes.push({
    id: 'wu-full-stem',
    d: knifeLine(lCx, lTop + 1.0, lCx, midY - 1.2),
    strokeWidth: strokeW,
    cap: 'square',
  });
  glyphStrokes.push({
    id: 'wu-full-arms',
    d: `M ${fmt(lLeft + 1.0)} ${fmt(lTop + 3.2)} L ${fmt(lRight - 1.0)} ${fmt(lTop + 3.2)} M ${fmt(lLeft + 1.8)} ${fmt(lTop + 9.4)} L ${fmt(lRight - 1.8)} ${fmt(lTop + 9.4)}`,
    strokeWidth: subStrokeW,
    cap: 'square',
  });
  glyphStrokes.push({
    id: 'wu-full-mouth',
    d: `M ${fmt(lLeft + 1.4)} ${fmt(midY + 2.0)} L ${fmt(lRight - 1.4)} ${fmt(midY + 2.0)} L ${fmt(lRight - 1.4)} ${fmt(lBottom)} L ${fmt(lLeft + 1.4)} ${fmt(lBottom)} Z`,
    strokeWidth: strokeW,
    cap: 'square',
  });

  const starNodes: Array<{ x: number; y: number; size: number }> = [
    { x: Number((lLeft + 2.5).toFixed(2)), y: Number((midY - 3.2).toFixed(2)), size: 2.5 },
    { x: Number((lRight - 2.5).toFixed(2)), y: Number((midY - 3.2).toFixed(2)), size: 2.5 },
  ];

  return buildFinalSealSpec({
    seed,
    polarity,
    styleLabelZh,
    styleLabelEn,
    cinnabarHex,
    wetCinnabarHex,
    paperReliefHex,
    padX,
    padY,
    frameW,
    frameH,
    borderWidth,
    cornerChamfer,
    partitionLines,
    glyphStrokes,
    starNodes,
    rand,
  });
}

function buildFinalSealSpec(input: {
  seed: number;
  polarity: SealCarvingPolarity;
  styleLabelZh: string;
  styleLabelEn: string;
  cinnabarHex: string;
  wetCinnabarHex: string;
  paperReliefHex: string;
  padX: number;
  padY: number;
  frameW: number;
  frameH: number;
  borderWidth: number;
  cornerChamfer: number;
  partitionLines: SealStrokePath[];
  glyphStrokes: SealStrokePath[];
  starNodes: Array<{ x: number; y: number; size: number }>;
  rand: () => number;
}): ProceduralSealSpec {
  const {
    seed,
    polarity,
    styleLabelZh,
    styleLabelEn,
    cinnabarHex,
    wetCinnabarHex,
    paperReliefHex,
    padX,
    padY,
    frameW,
    frameH,
    borderWidth,
    cornerChamfer,
    partitionLines,
    glyphStrokes,
    starNodes,
    rand,
  } = input;

  // 4. 模拟真实金石刀法残破美（Wabi-Sabi Stone Erosion）：
  // 4.1 边框击边残缺（Rim Erosion Notches：四角与四边随机崩缺）
  const erosions: SealErosionPolygon[] = [];
  const rimNotchCount = 5 + Math.floor(rand() * 4);

  for (let i = 0; i < rimNotchCount; i++) {
    const edgeIdx = i % 4;
    const along = lerp(0.08, 0.92, rand());
    let cx = padX;
    let cy = padY;
    if (edgeIdx === 0) {
      cx = padX + frameW * along;
      cy = padY;
    } else if (edgeIdx === 1) {
      cx = padX + frameW;
      cy = padY + frameH * along;
    } else if (edgeIdx === 2) {
      cx = padX + frameW * along;
      cy = padY + frameH;
    } else {
      cx = padX;
      cy = padY + frameH * along;
    }

    const rx = lerp(1.4, 3.4, rand());
    const ry = lerp(1.2, 3.0, rand());
    erosions.push({
      id: `rim-erosion-${i}`,
      kind: 'rim',
      points: [
        { x: Number((cx - rx).toFixed(2)), y: Number((cy - ry * 0.4).toFixed(2)) },
        { x: Number((cx + rx * 0.6).toFixed(2)), y: Number((cy - ry).toFixed(2)) },
        { x: Number((cx + rx).toFixed(2)), y: Number((cy + ry * 0.7).toFixed(2)) },
        { x: Number((cx - rx * 0.5).toFixed(2)), y: Number((cy + ry).toFixed(2)) },
      ],
    });
  }

  // 4.2 印面砂眼与刀痕飞白（Surface Feibai Stone Pits）
  const pitCount = polarity === 'yin' ? 9 + Math.floor(rand() * 5) : 6 + Math.floor(rand() * 4);
  for (let i = 0; i < pitCount; i++) {
    const px = lerp(padX + 4, padX + frameW - 4, rand());
    const py = lerp(padY + 4, padY + frameH - 4, rand());
    const w = lerp(0.9, 2.4, rand());
    const h = lerp(0.7, 1.9, rand());
    erosions.push({
      id: `pit-erosion-${i}`,
      kind: 'surface',
      points: [
        { x: Number((px - w).toFixed(2)), y: Number(py.toFixed(2)) },
        { x: Number(px.toFixed(2)), y: Number((py - h).toFixed(2)) },
        { x: Number((px + w * 0.9).toFixed(2)), y: Number((py + h * 0.3).toFixed(2)) },
        { x: Number((px - w * 0.3).toFixed(2)), y: Number((py + h).toFixed(2)) },
      ],
    });
  }

  const seedHex = (seed >>> 0).toString(16).toUpperCase().padStart(8, '0').slice(0, 6);

  return {
    seed,
    seedHex,
    polarity,
    styleLabelZh,
    styleLabelEn,
    cinnabarHex,
    wetCinnabarHex,
    paperReliefHex,
    frame: {
      x: padX,
      y: padY,
      w: frameW,
      h: frameH,
      borderWidth,
      cornerChamfer,
    },
    partitionLines,
    glyphStrokes,
    starNodes,
    erosions,
    turbulenceSeed: (seed % 900) + 17,
  };
}

/**
 * 构建印框切角八边形路径（0..72 空间）
 */
export function buildSealFrameOctagonPath(frame: ProceduralSealSpec['frame']): string {
  const { x, y, w, h, cornerChamfer: c } = frame;
  return [
    `M ${fmt(x + c)} ${fmt(y)}`,
    `L ${fmt(x + w - c)} ${fmt(y)}`,
    `L ${fmt(x + w)} ${fmt(y + c)}`,
    `L ${fmt(x + w)} ${fmt(y + h - c)}`,
    `L ${fmt(x + w - c)} ${fmt(y + h)}`,
    `L ${fmt(x + c)} ${fmt(y + h)}`,
    `L ${fmt(x)} ${fmt(y + h - c)}`,
    `L ${fmt(x)} ${fmt(y + c)}`,
    'Z',
  ].join(' ');
}

/**
 * 将程序化算法印章直接绘制到 Canvas 2D 上（供 1200×1800px 离屏高清藏书票与预览票面复用）
 * 包含真实金石飞白、残边缺口与宣纸朱砂纤维渗透效果
 */
export function drawProceduralSealToCanvas(
  ctx: CanvasRenderingContext2D,
  spec: ProceduralSealSpec,
  x: number,
  y: number,
  size: number,
  options?: {
    paperBgHex?: string;
    inkHex?: string;
    opacity?: number;
  },
): void {
  const scale = size / 72;
  const inkColor = options?.inkHex ?? spec.cinnabarHex;
  const carveOutColor = options?.paperBgHex ?? '#10131B';
  const alpha = options?.opacity ?? 0.94;

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.globalAlpha = alpha;

  const framePath = new Path2D(buildSealFrameOctagonPath(spec.frame));

  // 轻微宣纸纤维晕染阴影
  ctx.shadowColor = `${inkColor}66`;
  ctx.shadowBlur = 2.4;

  if (spec.polarity === 'yin') {
    // 1. 白文印（阴文）：实心朱砂底 + 内部刀刻细白（底纸色）阴线
    ctx.fillStyle = inkColor;
    ctx.fill(framePath);

    ctx.shadowBlur = 0;
    ctx.strokeStyle = carveOutColor;
    ctx.lineJoin = 'miter';
    ctx.lineCap = 'square';

    for (const part of spec.partitionLines) {
      ctx.lineWidth = part.strokeWidth * 0.92;
      ctx.stroke(new Path2D(part.d));
    }

    for (const stroke of spec.glyphStrokes) {
      ctx.lineWidth = stroke.strokeWidth * 1.05;
      ctx.lineCap = stroke.cap ?? 'square';
      ctx.stroke(new Path2D(stroke.d));
    }

    ctx.fillStyle = carveOutColor;
    for (const node of spec.starNodes) {
      ctx.fillRect(
        node.x - node.size * 0.5,
        node.y - node.size * 0.5,
        node.size,
        node.size,
      );
    }
  } else {
    // 2. 朱文印（阳文）：细劲朱砂边框 + 朱砂阳线 + 留白飞白
    ctx.strokeStyle = inkColor;
    ctx.lineJoin = 'miter';
    ctx.lineCap = 'square';
    ctx.lineWidth = spec.frame.borderWidth;
    ctx.stroke(framePath);

    ctx.shadowBlur = 0.8;
    for (const part of spec.partitionLines) {
      ctx.lineWidth = part.strokeWidth;
      ctx.stroke(new Path2D(part.d));
    }

    for (const stroke of spec.glyphStrokes) {
      ctx.lineWidth = stroke.strokeWidth;
      ctx.lineCap = stroke.cap ?? 'square';
      ctx.stroke(new Path2D(stroke.d));
    }

    ctx.fillStyle = inkColor;
    for (const node of spec.starNodes) {
      ctx.fillRect(
        node.x - node.size * 0.5,
        node.y - node.size * 0.5,
        node.size,
        node.size,
      );
    }
  }

  // 3. 叠加金石击边残破与砂眼飞白（用底纸色凿出残缺）
  ctx.shadowBlur = 0;
  ctx.fillStyle = carveOutColor;
  for (const er of spec.erosions) {
    if (er.points.length < 3) continue;
    ctx.beginPath();
    ctx.moveTo(er.points[0].x, er.points[0].y);
    for (let i = 1; i < er.points.length; i++) {
      ctx.lineTo(er.points[i].x, er.points[i].y);
    }
    ctx.closePath();
    ctx.fill();
  }

  // 4. 叠加随机石料微砂斑（模拟印泥未吃满宣纸纤维的飞白微孔）
  const speckRand = createSeededPRNG(spec.seed ^ 0x9e3779b9);
  for (let i = 0; i < 38; i++) {
    const sx = lerp(spec.frame.x + 1, spec.frame.x + spec.frame.w - 1, speckRand());
    const sy = lerp(spec.frame.y + 1, spec.frame.y + spec.frame.h - 1, speckRand());
    const sr = lerp(0.32, 0.85, speckRand());
    ctx.fillRect(sx, sy, sr, sr);
  }

  ctx.restore();
}

/**
 * 生成可嵌入独立 SVG 藏书票的纯矢量 <g> 字符串
 */
export function renderProceduralSealToSvgGroup(
  spec: ProceduralSealSpec,
  options?: {
    paperBgHex?: string;
    inkHex?: string;
  },
): string {
  const inkColor = options?.inkHex ?? spec.cinnabarHex;
  const carveOutColor = options?.paperBgHex ?? '#0D1017';
  const frameD = buildSealFrameOctagonPath(spec.frame);

  const partitionsSvg = spec.partitionLines
    .map(
      (p) =>
        `<path d="${p.d}" fill="none" stroke="${
          spec.polarity === 'yin' ? carveOutColor : inkColor
        }" stroke-width="${p.strokeWidth}" stroke-linecap="square" stroke-linejoin="miter" />`,
    )
    .join('\n');

  const strokesSvg = spec.glyphStrokes
    .map(
      (s) =>
        `<path d="${s.d}" fill="none" stroke="${
          spec.polarity === 'yin' ? carveOutColor : inkColor
        }" stroke-width="${
          spec.polarity === 'yin' ? (s.strokeWidth * 1.05).toFixed(2) : s.strokeWidth
        }" stroke-linecap="${s.cap ?? 'square'}" stroke-linejoin="miter" />`,
    )
    .join('\n');

  const nodesSvg = spec.starNodes
    .map(
      (n) =>
        `<rect x="${(n.x - n.size * 0.5).toFixed(2)}" y="${(n.y - n.size * 0.5).toFixed(
          2,
        )}" width="${n.size}" height="${n.size}" fill="${
          spec.polarity === 'yin' ? carveOutColor : inkColor
        }" />`,
    )
    .join('\n');

  const erosionsSvg = spec.erosions
    .map((er) => {
      const pts = er.points.map((pt) => `${pt.x},${pt.y}`).join(' ');
      return `<polygon points="${pts}" fill="${carveOutColor}" />`;
    })
    .join('\n');

  const baseLayer =
    spec.polarity === 'yin'
      ? `<path d="${frameD}" fill="${inkColor}" />`
      : `<path d="${frameD}" fill="none" stroke="${inkColor}" stroke-width="${spec.frame.borderWidth}" stroke-linejoin="miter" />`;

  return [
    baseLayer,
    partitionsSvg,
    strokesSvg,
    nodesSvg,
    erosionsSvg,
  ].join('\n');
}

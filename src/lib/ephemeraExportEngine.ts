import { getDictionary } from '@/i18n';
import type { I18nDictionary } from '@/i18n/types';
import { atmosphereBridge } from '@/lib/atmosphereBridge';
import { clamp, lerp } from '@/lib/math';
import {
  createSeededPRNG,
  drawProceduralSealToCanvas,
  renderProceduralSealToSvgGroup,
  type ProceduralSealSpec,
} from '@/lib/proceduralSealEngine';
import type {
  EphemeraBilingualVerse,
  VisitorConstellationSnapshot,
} from '@/lib/visitorConstellation';

export interface EphemeraExportPayload {
  snapshot: VisitorConstellationSnapshot;
  sealSpec: ProceduralSealSpec;
  activeVerse: EphemeraBilingualVerse;
  inkTone?: 'cinnabar' | 'cold-ink';
  dict?: I18nDictionary;
}

export interface EphemeraRenderResult {
  canvas: HTMLCanvasElement;
  dataUrl: string;
  filenamePng: string;
  filenameSvg: string;
}

const FONT_ZH = "'GenRyuMin2', 'GenWanMin2', Georgia, serif";
const FONT_EN = "'GenWanMin2', 'GenRyuMin2', Georgia, serif";
const FONT_MONO = "'GenSekiGothic2', system-ui, sans-serif";

/**
 * 辅助函数：将中文文本按指定每行字数或像素宽度折行
 */
function wrapChineseLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const lines: string[] = [];
  let current = '';
  for (const ch of text) {
    const test = current + ch;
    if (ctx.measureText(test).width > maxWidth && current.length > 0) {
      lines.push(current);
      current = ch;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * 辅助函数：将英文文本按单词与最大像素宽度折行
 */
function wrapEnglishLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current.length > 0) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * 绘制竖排中文字符列（支持标点居中微调）
 */
function drawVerticalTextColumn(
  ctx: CanvasRenderingContext2D,
  text: string,
  centerX: number,
  startY: number,
  stepY: number,
  options?: {
    accentChars?: Set<string>;
    defaultColor?: string;
    accentColor?: string;
  },
): number {
  const defaultColor = options?.defaultColor ?? '#EDEBE4';
  const accentColor = options?.accentColor ?? '#F2B872';
  const prevAlign = ctx.textAlign;
  const prevBaseline = ctx.textBaseline;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  let y = startY;
  for (const ch of text) {
    const isMiddleDot = ch === '·' || ch === '—';
    ctx.fillStyle =
      options?.accentChars?.has(ch) || isMiddleDot ? accentColor : defaultColor;
    ctx.fillText(ch, centerX, y);
    y += isMiddleDot ? stepY * 0.82 : stepY;
  }

  ctx.textAlign = prevAlign;
  ctx.textBaseline = prevBaseline;
  return y;
}

/**
 * 离屏绘制 1200×1800px 竖版美术馆藏书票 / 展览票根（Exhibition Ephemera & Ex-Libris）：
 * - 自带细腻手工棉质/宣纸植物纤维纹理底色
 * - 1. 竖排源流明体题签《栖梧 · 临界之境》与双行夹注
 * - 2. 本次生成的专属算法篆刻朱印（ProceduralSealCarver）与迷你漫游星图
 * - 3. 观者在本次漫游中触发或由“流变断章碑”定格的专属中英双语断章
 * - 4. 本次访问的精确日期、天文时刻、心境张力读数与唯一档案编号（如 ARCHIVE // QW-2026-042A）
 */
export async function renderEphemeraToCanvas(
  payload: EphemeraExportPayload,
): Promise<EphemeraRenderResult> {
  const { snapshot, sealSpec, activeVerse, inkTone = 'cinnabar' } = payload;
  const dict = payload.dict ?? getDictionary(atmosphereBridge.locale);
  const isEastAsian =
    dict.locale === 'zh-Hans' || dict.locale === 'zh-Hant' || dict.locale === 'ja';
  const stylePool =
    sealSpec.polarity === 'yin' ? dict.colophon.sealStyles.yin : dict.colophon.sealStyles.yang;
  const localizedSealStyle =
    stylePool[sealSpec.turbulenceSeed % stylePool.length] ?? sealSpec.styleLabelZh;

  // 确保字体已就绪
  if (typeof document !== 'undefined' && 'fonts' in document) {
    try {
      await Promise.race([
        document.fonts.ready,
        new Promise((resolve) => window.setTimeout(resolve, 350)),
      ]);
    } catch {
      // ignore font loading timeout
    }
  }

  const W = 1200;
  const H = 1800;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to acquire 2D context for offscreen ephemera canvas');
  }

  const rand = createSeededPRNG(snapshot.roamHash ^ 0x517cc1b7);
  const sealInkHex = inkTone === 'cold-ink' ? '#8C919C' : sealSpec.cinnabarHex;
  const poleAccentHex =
    snapshot.dominantPole === 'BLOOM'
      ? '#FF441A'
      : snapshot.dominantPole === 'ABYSS'
        ? '#9BA0AB'
        : '#F2B872';

  // ==========================================================================
  // 1. 细腻手工宣纸/暗房棉浆版画纸基底（Handmade Archival Rag Paper Texture）
  // ==========================================================================
  const bgGrad = ctx.createLinearGradient(0, 0, W, H);
  bgGrad.addColorStop(0, '#0B0D14');
  bgGrad.addColorStop(0.48, '#10141F');
  bgGrad.addColorStop(1, '#090B10');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  // 票心内页微暖手工纸涂层（X: 56..1144, Y: 56..1744）
  const paperX = 56;
  const paperY = 56;
  const paperW = W - paperX * 2;
  const paperH = H - paperY * 2;

  const folioGrad = ctx.createRadialGradient(
    W * 0.42,
    H * 0.38,
    80,
    W * 0.5,
    H * 0.5,
    1050,
  );
  folioGrad.addColorStop(0, '#161B28');
  folioGrad.addColorStop(0.58, '#111520');
  folioGrad.addColorStop(1, '#0C0E15');
  ctx.fillStyle = folioGrad;
  ctx.fillRect(paperX, paperY, paperW, paperH);

  // 程序化手工棉纸植物纤维丝（380 根微曲有机长短纤维）
  ctx.save();
  ctx.beginPath();
  ctx.rect(paperX, paperY, paperW, paperH);
  ctx.clip();

  for (let i = 0; i < 380; i++) {
    const fx = paperX + rand() * paperW;
    const fy = paperY + rand() * paperH;
    const len = lerp(18, 68, rand());
    const ang = rand() * Math.PI * 2;
    const bend = (rand() - 0.5) * 14;
    const ex = fx + Math.cos(ang) * len;
    const ey = fy + Math.sin(ang) * len;
    const cx = (fx + ex) * 0.5 - Math.sin(ang) * bend;
    const cy = (fy + ey) * 0.5 + Math.cos(ang) * bend;

    ctx.strokeStyle =
      i % 5 === 0
        ? `rgba(242, 184, 114, ${lerp(0.018, 0.045, rand()).toFixed(3)})`
        : `rgba(237, 235, 228, ${lerp(0.016, 0.042, rand()).toFixed(3)})`;
    ctx.lineWidth = lerp(0.55, 1.25, rand());
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.quadraticCurveTo(cx, cy, ex, ey);
    ctx.stroke();
  }

  // 细微纸浆颗粒噪点（2600 粒）
  for (let i = 0; i < 2600; i++) {
    const gx = paperX + rand() * paperW;
    const gy = paperY + rand() * paperH;
    const gs = lerp(0.7, 1.7, rand());
    ctx.fillStyle =
      i % 3 === 0
        ? 'rgba(237, 235, 228, 0.032)'
        : i % 7 === 0
          ? 'rgba(242, 184, 114, 0.028)'
          : 'rgba(7, 7, 9, 0.16)';
    ctx.fillRect(gx, gy, gs, gs);
  }
  ctx.restore();

  // ==========================================================================
  // 2. 杉浦康平式装帧基准线框、四角光学裁切准星与票根齿孔缺口
  // ==========================================================================
  const tearY = 1356;

  // 外层 1px 装帧细框
  ctx.strokeStyle = 'rgba(237, 235, 228, 0.24)';
  ctx.lineWidth = 1.2;
  ctx.strokeRect(paperX, paperY, paperW, paperH);

  // 内层 0.75px 藏书票留白框
  const innerPad = 82;
  ctx.strokeStyle = 'rgba(237, 235, 228, 0.12)';
  ctx.lineWidth = 0.9;
  ctx.strokeRect(innerPad, innerPad, W - innerPad * 2, H - innerPad * 2);

  // 票根左右两侧半圆打孔切口（Perforation Notches at y = tearY）
  ctx.fillStyle = '#090B10';
  ctx.beginPath();
  ctx.arc(paperX, tearY, 18, -Math.PI / 2, Math.PI / 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(237, 235, 228, 0.28)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(W - paperX, tearY, 18, Math.PI / 2, (Math.PI * 3) / 2);
  ctx.fill();
  ctx.stroke();

  // 票根撕裂虚线（Perforation Hairline）
  ctx.save();
  ctx.setLineDash([6, 8]);
  ctx.strokeStyle = 'rgba(237, 235, 228, 0.22)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(innerPad + 12, tearY);
  ctx.lineTo(W - innerPad - 12, tearY);
  ctx.stroke();
  ctx.restore();

  // 四角 L 形光学定位角标
  const corners = [
    [paperX, paperY, 1, 1],
    [W - paperX, paperY, -1, 1],
    [paperX, H - paperY, 1, -1],
    [W - paperX, H - paperY, -1, -1],
  ] as const;
  ctx.strokeStyle = '#F2B872';
  ctx.lineWidth = 2.0;
  for (const [cx, cy, dx, dy] of corners) {
    ctx.beginPath();
    ctx.moveTo(cx + dx * 22, cy);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx, cy + dy * 22);
    ctx.stroke();
  }

  // ==========================================================================
  // 3. 顶部展览牌记眉头（Archival Header & Solar Timestamp）
  // ==========================================================================
  const contentL = 114;
  const contentR = W - 114;

  ctx.font = `400 18px ${FONT_MONO}`;
  ctx.fillStyle = '#F2B872';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(dict.colophon.ephemera.headerTitle, contentL, 134);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#EDEBE4';
  ctx.fillText(snapshot.archiveCode, contentR, 134);

  ctx.font = `400 16px ${FONT_MONO}`;
  ctx.fillStyle = 'rgba(173, 178, 189, 0.88)';
  ctx.textAlign = 'left';
  ctx.fillText(
    `${dict.colophon.telemetryCodes.solar.split(' // ')[0]} // ${snapshot.localSolarReading} (${snapshot.localSolarZh})`,
    contentL,
    166,
  );

  ctx.textAlign = 'right';
  ctx.fillStyle = poleAccentHex;
  ctx.fillText(
    `${dict.colophon.telemetryCodes.equilibrium.split(' // ')[0]} // ${snapshot.equilibriumReading} · ${snapshot.equilibriumZh}`,
    contentR,
    166,
  );

  // 眉头分隔细线
  ctx.strokeStyle = 'rgba(237, 235, 228, 0.16)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(contentL, 190);
  ctx.lineTo(contentR, 190);
  ctx.stroke();

  // ==========================================================================
  // 4. 右翼立轴：题签、双行夹注与专属算法篆刻朱印（拉丁语境自动 90° 建筑竖脊旋转）
  // ==========================================================================
  const rightSpineX = 1026;
  const rightColLeftBorder = 824;

  ctx.strokeStyle = 'rgba(237, 235, 228, 0.14)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(rightColLeftBorder, 215);
  ctx.lineTo(rightColLeftBorder, tearY - 28);
  ctx.stroke();

  ctx.font = `400 15px ${FONT_MONO}`;
  ctx.fillStyle = 'rgba(242, 184, 114, 0.85)';
  ctx.textAlign = 'center';
  ctx.fillText(dict.colophon.ephemera.folioBadge, rightSpineX, 240);

  const gloss = dict.editorial.glosses['colophon-seal'];
  if (isEastAsian) {
    ctx.font = `300 54px ${FONT_ZH}`;
    drawVerticalTextColumn(ctx, dict.colophon.ephemera.verticalTitle, rightSpineX, 310, 84, {
      defaultColor: '#EDEBE4',
      accentColor: '#F2B872',
    });

    ctx.font = `300 19px ${FONT_ZH}`;
    drawVerticalTextColumn(ctx, gloss.rightLine, 926, 312, 32, {
      defaultColor: 'rgba(237, 235, 228, 0.72)',
    });
    drawVerticalTextColumn(ctx, gloss.leftLine, 888, 312, 32, {
      defaultColor: 'rgba(242, 184, 114, 0.76)',
    });

    ctx.font = `300 22px ${FONT_ZH}`;
    drawVerticalTextColumn(ctx, dict.colophon.ephemera.verticalSign, 848, 312, 40, {
      defaultColor: 'rgba(173, 178, 189, 0.75)',
    });
  } else {
    // EN / FR：90° 建筑书脊顺时针旋转排印，绝不逐字母竖堆
    ctx.save();
    ctx.translate(rightSpineX, 290);
    ctx.rotate(Math.PI * 0.5);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `300 36px ${FONT_ZH}`;
    ctx.fillStyle = '#EDEBE4';
    ctx.fillText(dict.colophon.ephemera.verticalTitle, 0, 0);
    ctx.restore();

    ctx.save();
    ctx.translate(932, 294);
    ctx.rotate(Math.PI * 0.5);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `300 18px ${FONT_EN}`;
    ctx.fillStyle = 'rgba(242, 184, 114, 0.8)';
    ctx.fillText(`${gloss.rightLine} — ${gloss.leftLine}`, 0, 0);
    ctx.restore();

    ctx.save();
    ctx.translate(874, 294);
    ctx.rotate(Math.PI * 0.5);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `300 19px ${FONT_EN}`;
    ctx.fillStyle = 'rgba(173, 178, 189, 0.78)';
    ctx.fillText(dict.colophon.ephemera.verticalSign, 0, 0);
    ctx.restore();
  }

  const sealDrawSize = 180;
  const sealDrawX = 876;
  const sealDrawY = 995;

  ctx.strokeStyle = 'rgba(237, 235, 228, 0.22)';
  ctx.lineWidth = 1;
  ctx.strokeRect(sealDrawX - 8, sealDrawY - 8, sealDrawSize + 16, sealDrawSize + 16);

  drawProceduralSealToCanvas(ctx, sealSpec, sealDrawX, sealDrawY, sealDrawSize, {
    paperBgHex: '#121622',
    inkHex: sealInkHex,
    opacity: 0.96,
  });

  ctx.font = `400 15px ${FONT_MONO}`;
  ctx.fillStyle = sealInkHex;
  ctx.textAlign = 'center';
  ctx.fillText(
    `SEAL // #${sealSpec.seedHex}`,
    sealDrawX + sealDrawSize * 0.5,
    sealDrawY + sealDrawSize + 36,
  );
  ctx.font = `300 17px ${FONT_ZH}`;
  ctx.fillStyle = 'rgba(237, 235, 228, 0.82)';
  ctx.fillText(
    localizedSealStyle,
    sealDrawX + sealDrawSize * 0.5,
    sealDrawY + sealDrawSize + 64,
  );

  const chartX = contentL;
  const chartY = 228;
  const chartW = 668;
  const chartH = 480;

  ctx.font = `400 16px ${FONT_MONO}`;
  ctx.fillStyle = '#F2B872';
  ctx.textAlign = 'left';
  ctx.fillText(
    dict.colophon.ephemera.constellationHeader(snapshot.stars.length),
    chartX,
    chartY - 8,
  );
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(237, 235, 228, 0.66)';
  ctx.fillText(
    `RANGE [${snapshot.minTensionVisited.toFixed(2)} — ${snapshot.maxTensionVisited.toFixed(2)}]`,
    chartX + chartW,
    chartY - 8,
  );

  // 星图暗房底板与天文赤纬网格
  ctx.fillStyle = 'rgba(7, 7, 9, 0.56)';
  ctx.fillRect(chartX, chartY + 8, chartW, chartH);
  ctx.strokeStyle = 'rgba(237, 235, 228, 0.16)';
  ctx.lineWidth = 1;
  ctx.strokeRect(chartX, chartY + 8, chartW, chartH);

  const mapStarPt = (sx: number, sy: number) => ({
    x: chartX + (sx / 100) * chartW,
    y: chartY + 8 + (sy / 100) * chartH,
  });

  // 天文十字基准虚线与黄金分割赤纬环
  ctx.save();
  ctx.setLineDash([4, 6]);
  ctx.strokeStyle = 'rgba(237, 235, 228, 0.11)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(chartX + 20, chartY + 8 + chartH * 0.5);
  ctx.lineTo(chartX + chartW - 20, chartY + 8 + chartH * 0.5);
  ctx.moveTo(chartX + chartW * 0.618, chartY + 24);
  ctx.lineTo(chartX + chartW * 0.618, chartY + chartH - 12);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(chartX + chartW * 0.5, chartY + 8 + chartH * 0.5, 148, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // 绘制星图贝塞尔轨迹连线
  for (const edge of snapshot.edges) {
    const s1 = snapshot.stars[edge.fromIdx];
    const s2 = snapshot.stars[edge.toIdx];
    if (!s1 || !s2) continue;
    const p1 = mapStarPt(s1.x, s1.y);
    const p2 = mapStarPt(s2.x, s2.y);
    const mx = (p1.x + p2.x) * 0.5;
    const my = clamp(
      (p1.y + p2.y) * 0.5 + edge.controlOffset * 2.4,
      chartY + 28,
      chartY + chartH - 16,
    );

    ctx.save();
    if (edge.dashed) {
      ctx.setLineDash([5, 7]);
      ctx.strokeStyle = 'rgba(155, 160, 171, 0.38)';
      ctx.lineWidth = 1.25;
    } else {
      ctx.strokeStyle = 'rgba(242, 184, 114, 0.68)';
      ctx.lineWidth = 1.85;
    }
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.quadraticCurveTo(mx, my, p2.x, p2.y);
    ctx.stroke();
    ctx.restore();
  }

  // 绘制每颗漫游星点与坐标代号
  for (const star of snapshot.stars) {
    const pt = mapStarPt(star.x, star.y);
    const r = star.radius * 2.4;

    // 星晕
    const halo = ctx.createRadialGradient(pt.x, pt.y, 1, pt.x, pt.y, r * 3.4);
    halo.addColorStop(0, `${star.color}88`);
    halo.addColorStop(1, 'rgba(7, 7, 9, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, r * 3.4, 0, Math.PI * 2);
    ctx.fill();

    // 星核
    ctx.fillStyle = star.color;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#EDEBE4';
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, Math.max(1.8, r * 0.38), 0, Math.PI * 2);
    ctx.fill();

    // 星点代号与中文名
    ctx.font = `400 14px ${FONT_MONO}`;
    ctx.fillStyle = '#F2B872';
    ctx.textAlign = 'center';
    ctx.fillText(star.code, pt.x, pt.y + r + 20);

    ctx.font = `300 15px ${FONT_ZH}`;
    ctx.fillStyle = 'rgba(237, 235, 228, 0.85)';
    ctx.fillText(star.zhTitle.split(' · ')[0] ?? star.zhTitle, pt.x, pt.y - r - 10);
  }

  // ==========================================================================
  // 6. 左下主诗碑区：本次漫游定格的专属中英双语断章（Bilingual Verse Stele）
  // ==========================================================================
  const verseTopY = 776;
  const verseMaxW = 660;

  ctx.font = `400 16px ${FONT_MONO}`;
  ctx.fillStyle = '#F2B872';
  ctx.textAlign = 'left';
  ctx.fillText(`${dict.colophon.ephemera.inscribedVersePrefix} // ${activeVerse.sourceBadge}`, contentL, verseTopY);

  ctx.strokeStyle = sealInkHex;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(contentL, verseTopY + 26);
  ctx.lineTo(contentL, tearY - 46);
  ctx.stroke();

  const textStartX = contentL + 28;
  ctx.font = `300 ${isEastAsian ? 32 : 28}px ${FONT_ZH}`;
  ctx.fillStyle = '#EDEBE4';
  const primaryQuoted = `${dict.common.quoteOpen}${activeVerse.zh}${dict.common.quoteClose}`;
  const zhLines = isEastAsian
    ? wrapChineseLines(ctx, primaryQuoted, verseMaxW - 32)
    : wrapEnglishLines(ctx, primaryQuoted, verseMaxW - 32);

  let cursorY = verseTopY + 64;
  for (const line of zhLines) {
    ctx.fillText(line, textStartX, cursorY);
    cursorY += isEastAsian ? 54 : 44;
  }

  cursorY += 16;
  ctx.font = `italic 400 28px ${FONT_EN}`;
  ctx.fillStyle = 'rgba(242, 184, 114, 0.9)';
  const enLines = /[\u3040-\u30ff\u3400-\u9fff]/.test(activeVerse.en)
    ? wrapChineseLines(ctx, activeVerse.en, verseMaxW - 32)
    : wrapEnglishLines(ctx, activeVerse.en, verseMaxW - 32);
  for (const line of enLines) {
    ctx.fillText(line, textStartX, cursorY);
    cursorY += 42;
  }

  ctx.font = `italic 400 21px ${FONT_EN}`;
  ctx.fillStyle = 'rgba(173, 178, 189, 0.76)';
  ctx.fillText(dict.colophon.ephemera.footerMotto, textStartX, tearY - 48);

  const stubTopY = tearY + 52;
  ctx.font = `400 16px ${FONT_MONO}`;
  ctx.fillStyle = 'rgba(242, 184, 114, 0.88)';
  ctx.textAlign = 'left';
  ctx.fillText(dict.colophon.ephemera.stubHeader, contentL, stubTopY);

  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(237, 235, 228, 0.68)';
  ctx.fillText(`HASH SEED // 0x${snapshot.roamHashHex}`, contentR, stubTopY);

  const telemetryCells = [
    {
      code: dict.colophon.telemetryCodes.duration,
      val: snapshot.durationFormatted,
      sub: dict.colophon.durationNote,
    },
    {
      code: dict.colophon.telemetryCodes.equilibrium,
      val: snapshot.equilibriumReading,
      sub: dict.colophon.equilibriumNote(
        snapshot.equilibriumZh,
        snapshot.minTensionVisited.toFixed(2),
        snapshot.maxTensionVisited.toFixed(2),
      ),
    },
    {
      code: dict.colophon.telemetryCodes.entropy,
      val: snapshot.entropyVerdict.codeLabel,
      sub: `H_e = ${snapshot.entropyVerdict.meanEntropy.toFixed(3)} · ${snapshot.entropyVerdict.zhName}`,
    },
    {
      code: dict.colophon.telemetryCodes.resonance,
      val: snapshot.resonanceReading,
      sub: dict.colophon.resonanceNote(
        snapshot.illuminatedPlates.length,
        snapshot.reconciledFolios.length,
        snapshot.visitedRingYears.length,
      ),
    },
    {
      code: dict.colophon.telemetryCodes.solar,
      val: snapshot.localSolarReading,
      sub: snapshot.localSolarZh,
    },
    {
      code: dict.colophon.ephemera.archiveNoCode,
      val: snapshot.archiveCode.replace('ARCHIVE // ', ''),
      sub: dict.colophon.ephemera.sealGlobalNote(localizedSealStyle),
    },
  ];

  const colW = (contentR - contentL) / 3;
  const rowH = 104;
  const gridStartY = stubTopY + 38;

  telemetryCells.forEach((cell, idx) => {
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const cx = contentL + col * colW;
    const cy = gridStartY + row * rowH;
    const cellMaxW = colW - 26;

    // 单元格顶边微刻线
    ctx.strokeStyle = 'rgba(237, 235, 228, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + cellMaxW, cy);
    ctx.stroke();

    ctx.font = `400 14px ${FONT_MONO}`;
    ctx.fillStyle = 'rgba(173, 178, 189, 0.82)';
    ctx.textAlign = 'left';
    ctx.fillText(cell.code, cx, cy + 24);

    // 自适应主值字号（20px 起步，若超宽则平滑缩至 16px，绝不越界相邻列）
    let valFontPx = 20;
    ctx.font = `400 ${valFontPx}px ${FONT_MONO}`;
    while (valFontPx > 15 && ctx.measureText(cell.val).width > cellMaxW) {
      valFontPx -= 1;
      ctx.font = `400 ${valFontPx}px ${FONT_MONO}`;
    }
    ctx.fillStyle = '#EDEBE4';
    ctx.fillText(cell.val, cx, cy + 54);

    let subFontPx = 15;
    ctx.font = `300 ${subFontPx}px ${FONT_ZH}`;
    while (subFontPx > 13 && ctx.measureText(cell.sub).width > cellMaxW) {
      subFontPx -= 0.5;
      ctx.font = `300 ${subFontPx}px ${FONT_ZH}`;
    }
    ctx.fillStyle = 'rgba(242, 184, 114, 0.78)';
    ctx.fillText(cell.sub, cx, cy + 80);
  });

  // 底部张力标尺（0.00 ABYSS ——— 0.42 THRESHOLD ——— 1.00 BLOOM）
  const scaleY = 1682;
  ctx.strokeStyle = 'rgba(237, 235, 228, 0.24)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(contentL, scaleY);
  ctx.lineTo(contentR, scaleY);
  ctx.stroke();

  const ticks = [
    { t: 0.05, label: dict.colophon.ephemera.scaleLabels.abyss },
    { t: 0.42, label: dict.colophon.ephemera.scaleLabels.threshold },
    { t: 0.96, label: dict.colophon.ephemera.scaleLabels.bloom },
  ];
  for (const tk of ticks) {
    const tx = lerp(contentL, contentR, tk.t);
    ctx.strokeStyle = tk.t === 0.42 ? '#F2B872' : 'rgba(237, 235, 228, 0.36)';
    ctx.beginPath();
    ctx.moveTo(tx, scaleY - 7);
    ctx.lineTo(tx, scaleY + 7);
    ctx.stroke();

    ctx.font = `400 13px ${FONT_MONO}`;
    ctx.fillStyle = tk.t === 0.42 ? '#F2B872' : 'rgba(173, 178, 189, 0.72)';
    ctx.textAlign = 'center';
    ctx.fillText(tk.label, tx, scaleY + 26);
  }

  // 当前观者平均张力游标三角针
  const markerX = lerp(contentL, contentR, clamp(snapshot.meanTension, 0.02, 0.98));
  ctx.fillStyle = sealInkHex;
  ctx.beginPath();
  ctx.moveTo(markerX, scaleY - 2);
  ctx.lineTo(markerX - 8, scaleY - 15);
  ctx.lineTo(markerX + 8, scaleY - 15);
  ctx.closePath();
  ctx.fill();

  const serialSlug = snapshot.archiveCode
    .replace('ARCHIVE // ', '')
    .replace(/[^A-Z0-9-]/gi, '-');
  const filenamePng = `qiwu-ephemera-${serialSlug}.png`;
  const filenameSvg = `qiwu-ephemera-${serialSlug}.svg`;
  const dataUrl = canvas.toDataURL('image/png');

  return {
    canvas,
    dataUrl,
    filenamePng,
    filenameSvg,
  };
}

/**
 * 触发浏览器下载 PNG 藏书票
 */
export async function downloadEphemeraPng(
  payload: EphemeraExportPayload,
): Promise<EphemeraRenderResult> {
  const result = await renderEphemeraToCanvas(payload);

  await new Promise<void>((resolve) => {
    result.canvas.toBlob((blob) => {
      const url = blob ? URL.createObjectURL(blob) : result.dataUrl;
      const link = document.createElement('a');
      link.href = url;
      link.download = result.filenamePng;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      if (blob) {
        window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      }
      resolve();
    }, 'image/png');
  });

  return result;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * 生成极轻量独立矢量 SVG 藏书票并触发下载
 */
export function generateEphemeraSvgString(payload: EphemeraExportPayload): string {
  const { snapshot, sealSpec, activeVerse, inkTone = 'cinnabar' } = payload;
  const dict = payload.dict ?? getDictionary(atmosphereBridge.locale);
  const isEastAsian =
    dict.locale === 'zh-Hans' || dict.locale === 'zh-Hant' || dict.locale === 'ja';
  const stylePool =
    sealSpec.polarity === 'yin' ? dict.colophon.sealStyles.yin : dict.colophon.sealStyles.yang;
  const localizedSealStyle =
    stylePool[sealSpec.turbulenceSeed % stylePool.length] ?? sealSpec.styleLabelZh;
  const sealInkHex = inkTone === 'cold-ink' ? '#8C919C' : sealSpec.cinnabarHex;
  const sealGroupSvg = renderProceduralSealToSvgGroup(sealSpec, {
    paperBgHex: '#111520',
    inkHex: sealInkHex,
  });

  const chartX = 114;
  const chartY = 236;
  const chartW = 668;
  const chartH = 480;
  const mapStar = (sx: number, sy: number) => ({
    x: Number((chartX + (sx / 100) * chartW).toFixed(1)),
    y: Number((chartY + (sy / 100) * chartH).toFixed(1)),
  });

  const edgesSvg = snapshot.edges
    .map((edge) => {
      const s1 = snapshot.stars[edge.fromIdx];
      const s2 = snapshot.stars[edge.toIdx];
      if (!s1 || !s2) return '';
      const p1 = mapStar(s1.x, s1.y);
      const p2 = mapStar(s2.x, s2.y);
      const mx = Number(((p1.x + p2.x) * 0.5).toFixed(1));
      const my = Number(
        clamp((p1.y + p2.y) * 0.5 + edge.controlOffset * 2.4, chartY + 20, chartY + chartH - 20).toFixed(1),
      );
      return `<path d="M ${p1.x} ${p1.y} Q ${mx} ${my} ${p2.x} ${p2.y}" fill="none" stroke="${
        edge.dashed ? 'rgba(155,160,171,0.38)' : 'rgba(242,184,114,0.68)'
      }" stroke-width="${edge.dashed ? '1.2' : '1.8'}" ${
        edge.dashed ? 'stroke-dasharray="5 7"' : ''
      } />`;
    })
    .join('\n');

  const starsSvg = snapshot.stars
    .map((star) => {
      const pt = mapStar(star.x, star.y);
      const r = (star.radius * 2.3).toFixed(1);
      return `<g>
        <circle cx="${pt.x}" cy="${pt.y}" r="${r}" fill="${star.color}" />
        <circle cx="${pt.x}" cy="${pt.y}" r="2.2" fill="#EDEBE4" />
        <text x="${pt.x}" y="${pt.y + 22}" fill="#F2B872" font-family="GenSekiGothic2, sans-serif" font-size="14" text-anchor="middle">${escapeXml(star.code)}</text>
      </g>`;
    })
    .join('\n');

  const verticalTitleSvg = isEastAsian
    ? Array.from(dict.colophon.ephemera.verticalTitle)
        .map(
          (ch, idx) =>
            `<text x="1026" y="${310 + idx * 82}" fill="${
              ch === '·' ? '#F2B872' : '#EDEBE4'
            }" font-family="GenRyuMin2, GenWanMin2, serif" font-size="52" font-weight="300" text-anchor="middle">${escapeXml(ch)}</text>`,
        )
        .join('\n')
    : `<text x="0" y="0" transform="translate(1026, 290) rotate(90)" fill="#EDEBE4" font-family="GenRyuMin2, GenWanMin2, serif" font-size="36" font-weight="300">${escapeXml(dict.colophon.ephemera.verticalTitle)}</text>`;

  const primaryFull = `${dict.common.quoteOpen}${activeVerse.zh}${dict.common.quoteClose}`;
  const zhSvgLines: string[] = [];
  if (isEastAsian) {
    for (let i = 0; i < primaryFull.length; i += 20) {
      zhSvgLines.push(primaryFull.slice(i, i + 20));
    }
  } else {
    const words = primaryFull.split(/\s+/);
    let buf = '';
    for (const w of words) {
      const cand = buf ? `${buf} ${w}` : w;
      if (cand.length > 40 && buf) {
        zhSvgLines.push(buf);
        buf = w;
      } else buf = cand;
    }
    if (buf) zhSvgLines.push(buf);
  }
  const zhSvgText = zhSvgLines
    .map(
      (line, idx) =>
        `<text x="142" y="${848 + idx * 48}" fill="#EDEBE4" font-family="GenRyuMin2, GenWanMin2, serif" font-size="${isEastAsian ? 29 : 26}" font-weight="300">${escapeXml(line)}</text>`,
    )
    .join('\n');

  const enWords = activeVerse.en.split(/\s+/);
  const enSvgLines: string[] = [];
  let enLineBuf = '';
  for (const w of enWords) {
    const candidate = enLineBuf ? `${enLineBuf} ${w}` : w;
    if (candidate.length > 42 && enLineBuf) {
      enSvgLines.push(enLineBuf);
      enLineBuf = w;
    } else {
      enLineBuf = candidate;
    }
  }
  if (enLineBuf) enSvgLines.push(enLineBuf);
  const enStartY = 848 + zhSvgLines.length * 48 + 24;
  const enSvgText = enSvgLines
    .map(
      (line, idx) =>
        `<text x="142" y="${enStartY + idx * 42}" fill="#F2B872" font-family="GenWanMin2, GenRyuMin2, serif" font-size="27" font-style="italic">${escapeXml(line)}</text>`,
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 1800" width="1200" height="1800">
  <defs>
    <radialGradient id="folioBg" cx="42%" cy="38%" r="75%">
      <stop offset="0%" stop-color="#161B28" />
      <stop offset="60%" stop-color="#111520" />
      <stop offset="100%" stop-color="#0A0C12" />
    </radialGradient>
  </defs>
  <rect width="1200" height="1800" fill="#090B10" />
  <rect x="56" y="56" width="1088" height="1688" fill="url(#folioBg)" stroke="rgba(237,235,228,0.24)" stroke-width="1.2" />
  <rect x="82" y="82" width="1036" height="1636" fill="none" stroke="rgba(237,235,228,0.12)" stroke-width="0.9" />
  <line x1="94" y1="1356" x2="1106" y2="1356" stroke="rgba(237,235,228,0.22)" stroke-width="1.1" stroke-dasharray="6 8" />

  <text x="114" y="134" fill="#F2B872" font-family="GenSekiGothic2, sans-serif" font-size="18">${escapeXml(dict.colophon.ephemera.headerTitle)}</text>
  <text x="1086" y="134" fill="#EDEBE4" font-family="GenSekiGothic2, sans-serif" font-size="18" text-anchor="end">${escapeXml(snapshot.archiveCode)}</text>
  <text x="114" y="166" fill="#ADB2BD" font-family="GenSekiGothic2, sans-serif" font-size="16">${escapeXml(snapshot.localSolarReading)} (${escapeXml(snapshot.localSolarZh)})</text>
  <text x="1086" y="166" fill="#F2B872" font-family="GenSekiGothic2, sans-serif" font-size="16" text-anchor="end">${escapeXml(snapshot.equilibriumReading)}</text>
  <line x1="114" y1="190" x2="1086" y2="190" stroke="rgba(237,235,228,0.16)" stroke-width="1" />

  <line x1="824" y1="215" x2="824" y2="1328" stroke="rgba(237,235,228,0.14)" stroke-width="1" />
  ${verticalTitleSvg}
  <g transform="translate(876, 995) scale(2.5)">
    ${sealGroupSvg}
  </g>
  <text x="966" y="1212" fill="${sealInkHex}" font-family="GenSekiGothic2, sans-serif" font-size="15" text-anchor="middle">SEAL // #${escapeXml(sealSpec.seedHex)}</text>
  <text x="966" y="1240" fill="#EDEBE4" font-family="GenRyuMin2, GenWanMin2, serif" font-size="17" text-anchor="middle">${escapeXml(localizedSealStyle)}</text>

  <text x="114" y="220" fill="#F2B872" font-family="GenSekiGothic2, sans-serif" font-size="16">${escapeXml(dict.colophon.ephemera.constellationHeader(snapshot.stars.length))}</text>
  <rect x="${chartX}" y="${chartY}" width="${chartW}" height="${chartH}" fill="rgba(7,7,9,0.56)" stroke="rgba(237,235,228,0.16)" stroke-width="1" />
  ${edgesSvg}
  ${starsSvg}

  <text x="114" y="776" fill="#F2B872" font-family="GenSekiGothic2, sans-serif" font-size="16">${escapeXml(dict.colophon.ephemera.inscribedVersePrefix)} // ${escapeXml(activeVerse.sourceBadge)}</text>
  <line x1="114" y1="802" x2="114" y2="1308" stroke="${sealInkHex}" stroke-width="2.4" />
  ${zhSvgText}
  ${enSvgText}
  <text x="142" y="1306" fill="#9BA0AB" font-family="GenWanMin2, Georgia, serif" font-size="21" font-style="italic">${escapeXml(dict.colophon.ephemera.footerMotto)}</text>

  <text x="114" y="1408" fill="#F2B872" font-family="GenSekiGothic2, sans-serif" font-size="16">${escapeXml(dict.colophon.ephemera.stubHeader)}</text>
  <text x="114" y="1475" fill="#9BA0AB" font-family="GenSekiGothic2, sans-serif" font-size="14">${escapeXml(dict.colophon.telemetryCodes.duration)}</text>
  <text x="114" y="1505" fill="#EDEBE4" font-family="GenSekiGothic2, sans-serif" font-size="20">${escapeXml(snapshot.durationFormatted)}</text>

  <text x="438" y="1475" fill="#9BA0AB" font-family="GenSekiGothic2, sans-serif" font-size="14">${escapeXml(dict.colophon.telemetryCodes.equilibrium)}</text>
  <text x="438" y="1505" fill="#EDEBE4" font-family="GenSekiGothic2, sans-serif" font-size="20">${escapeXml(snapshot.equilibriumReading)}</text>

  <text x="762" y="1475" fill="#9BA0AB" font-family="GenSekiGothic2, sans-serif" font-size="14">${escapeXml(dict.colophon.telemetryCodes.entropy)}</text>
  <text x="762" y="1505" fill="#EDEBE4" font-family="GenSekiGothic2, sans-serif" font-size="20">${escapeXml(snapshot.entropyVerdict.codeLabel)}</text>

  <text x="114" y="1580" fill="#9BA0AB" font-family="GenSekiGothic2, sans-serif" font-size="14">${escapeXml(dict.colophon.telemetryCodes.resonance)}</text>
  <text x="114" y="1610" fill="#EDEBE4" font-family="GenSekiGothic2, sans-serif" font-size="20">${escapeXml(snapshot.resonanceReading)}</text>

  <text x="438" y="1580" fill="#9BA0AB" font-family="GenSekiGothic2, sans-serif" font-size="14">${escapeXml(dict.colophon.telemetryCodes.solar)}</text>
  <text x="438" y="1610" fill="#EDEBE4" font-family="GenSekiGothic2, sans-serif" font-size="20">${escapeXml(snapshot.localSolarReading)}</text>

  <text x="762" y="1580" fill="#9BA0AB" font-family="GenSekiGothic2, sans-serif" font-size="14">${escapeXml(dict.colophon.ephemera.archiveNoCode)}</text>
  <text x="762" y="1610" fill="#EDEBE4" font-family="GenSekiGothic2, sans-serif" font-size="20">${escapeXml(snapshot.archiveCode.replace('ARCHIVE // ', ''))}</text>
</svg>`;
}

export function downloadEphemeraSvg(payload: EphemeraExportPayload): string {
  const svgString = generateEphemeraSvgString(payload);
  const serialSlug = payload.snapshot.archiveCode
    .replace('ARCHIVE // ', '')
    .replace(/[^A-Z0-9-]/gi, '-');
  const filenameSvg = `qiwu-ephemera-${serialSlug}.svg`;

  const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filenameSvg;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  return filenameSvg;
}

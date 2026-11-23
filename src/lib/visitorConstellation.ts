import { getFragmentById } from '@/data/fragments';
import { getDictionary } from '@/i18n';
import type { I18nDictionary, LocaleCode, SolarCutKey } from '@/i18n/types';
import { atmosphereBridge } from '@/lib/atmosphereBridge';
import { clamp } from '@/lib/math';
import type { MindscapeMode } from '@/store/useMindscapeStore';

export interface ConstellationStarNode {
  id: string;
  code: string;
  /** SVG 归一化坐标 X [12 .. 88] */
  x: number;
  /** SVG 归一化坐标 Y [16 .. 84] */
  y: number;
  /** 星点半径 */
  radius: number;
  /** 星点主色（严格遵循双极色板） */
  color: string;
  /** 节点中文标名 */
  zhTitle: string;
  /** 节点漫游轨迹描述 */
  detail: string;
  /** 悬停/点击该星点时显现的离场诗签（中英双语，无署名） */
  poemZh: string;
  poemEn: string;
}

export interface ConstellationEdge {
  fromIdx: number;
  toIdx: number;
  dashed: boolean;
  controlOffset: number;
}

export type EntropyPaceTier = 'STILL_WATER' | 'DRIFTING_DUSK' | 'RESTLESS_WIND';

export interface EntropyPaceVerdict {
  tier: EntropyPaceTier;
  /** 英文+中文并置标签，如 STILL WATER 静水 */
  codeLabel: string;
  zhName: string;
  enName: string;
  poeticNote: string;
  meanEntropy: number;
}

export interface EphemeraBilingualVerse {
  sourceType: 'oulipo-stele' | 'roam-fragment';
  sourceBadge: string;
  zh: string;
  en: string;
  combinationNo?: string;
}

export interface VisitorConstellationSnapshot {
  stars: ConstellationStarNode[];
  edges: ConstellationEdge[];
  dominantPole: MindscapeMode;
  meanTension: number;
  minTensionVisited: number;
  maxTensionVisited: number;
  abyssDwellSec: number;
  liminalDwellSec: number;
  bloomDwellSec: number;
  /** 本次漫游总滞留秒数（精确到秒） */
  totalDwellSec: number;
  /** 格式化滞留时长，如 00:02:18 // 138s */
  durationFormatted: string;
  /** 驻留最久的心境坐标，如 0.42 LIMINAL */
  equilibriumReading: string;
  /** 驻留最久的心境中文注记 */
  equilibriumZh: string;
  /** 漫游步履质地（依据 visitorEntropy 均值判定） */
  entropyVerdict: EntropyPaceVerdict;
  /** 唤醒记忆数（暗房显影切片 + 金缮器皿抚拭） */
  awakenedMemoriesCount: number;
  /** 概念碰撞次数 */
  collisionCount: number;
  /** RESONANCE 格式化读数 */
  resonanceReading: string;
  /** LOCAL SOLAR 访问时刻的天文切面，如 2026.11.23 // BEFORE DAWN */
  localSolarReading: string;
  /** 天文切面中文副标 */
  localSolarZh: string;
  /** 本次漫游特征 32-bit FNV-1a 哈希值（作为 ProceduralSealCarver 唯一确定性种子） */
  roamHash: number;
  /** 十六进制特征短码，如 7F3C9A */
  roamHashHex: string;
  /** 唯一档案编号，如 ARCHIVE // QW-2026-042A */
  archiveCode: string;
  /** 乌力波流变断章碑当前三轨索引 */
  oulipoIndices: [number, number, number];
  /** 访客是否主动拨动过流变断章碑 */
  hasCustomOulipo: boolean;
  /** 乌力波断章与漫游触发断章合流的专属中英双语断章 */
  oulipoVerse: EphemeraBilingualVerse;
  roamFragmentVerse: EphemeraBilingualVerse;
  /** 钤印计数 */
  sealImpressionCount: number;
  illuminatedPlates: string[];
  doubleExposedPlates: string[];
  entangledPairIds: string[];
  visitedRingYears: number[];
  reconciledFolios: string[];
  version: number;
}

interface RoamTrackerMutable {
  sessionStartMs: number;
  abyssDwellSec: number;
  liminalDwellSec: number;
  bloomDwellSec: number;
  tensionSampleSum: number;
  tensionSampleCount: number;
  entropySampleSum: number;
  entropySampleCount: number;
  minTensionVisited: number;
  maxTensionVisited: number;
  illuminatedPlates: Set<string>;
  doubleExposedPlates: Set<string>;
  collisionCount: number;
  entangledPairIds: Set<string>;
  visitedRingYears: Set<number>;
  reconciledFolios: Set<string>;
  oulipoIndices: [number, number, number];
  hasCustomOulipo: boolean;
  lastTriggeredFragmentId: string;
  sealImpressionCount: number;
  sessionSeed: number;
  version: number;
}

/**
 * 依据 visitorEntropy 均值给出五语诗意步履判定
 */
export function resolveEntropyPaceVerdict(
  meanEntropy: number,
  dict: I18nDictionary = getDictionary(atmosphereBridge.locale),
): EntropyPaceVerdict {
  const e = clamp(meanEntropy, 0, 1);
  const tier: EntropyPaceTier =
    e < 0.18 ? 'STILL_WATER' : e < 0.45 ? 'DRIFTING_DUSK' : 'RESTLESS_WIND';
  const copy = dict.colophon.entropyVerdicts[tier];
  return {
    tier,
    codeLabel: copy.codeLabel,
    zhName: copy.name,
    enName: copy.codeLabel,
    poeticNote: copy.poeticNote,
    meanEntropy: Number(e.toFixed(3)),
  };
}

/**
 * 解析访问时刻的天文切面（LOCAL SOLAR），按当前语种输出
 */
export function resolveLocalSolarCut(
  date: Date = new Date(),
  dict: I18nDictionary = getDictionary(atmosphereBridge.locale),
): {
  reading: string;
  dateDot: string;
  timeHHMM: string;
  solarCutEn: string;
  solarCutZh: string;
} {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  const dateDot = `${yyyy}.${mm}.${dd}`;
  const timeHHMM = `${hh}:${min}`;

  const decimalHour = date.getHours() + date.getMinutes() / 60;

  let key: SolarCutKey = 'LIMINAL_DUSK';
  if (decimalHour >= 0 && decimalHour < 5.0) key = 'BEFORE_DAWN';
  else if (decimalHour >= 5.0 && decimalHour < 8.5) key = 'FIRST_MIST';
  else if (decimalHour >= 8.5 && decimalHour < 11.5) key = 'MORNING_LIGHT';
  else if (decimalHour >= 11.5 && decimalHour < 14.5) key = 'SOLAR_ZENITH';
  else if (decimalHour >= 14.5 && decimalHour < 17.25) key = 'OBLIQUE_SUN';
  else if (decimalHour >= 17.25 && decimalHour < 21.0) key = 'LIMINAL_DUSK';
  else key = 'DEEP_NOCTURNE';

  const cut = dict.chronos.solarCuts[key];
  return {
    reading: `${dateDot} // ${cut.code}`,
    dateDot,
    timeHHMM,
    solarCutEn: cut.code,
    solarCutZh: cut.label,
  };
}

export function formatDurationSeconds(totalSec: number): string {
  const sec = Math.max(1, Math.floor(totalSec));
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const remSec = sec % 60;
  const mmStr = String(mins).padStart(2, '0');
  const ssStr = String(remSec).padStart(2, '0');
  if (hrs > 0) {
    const hhStr = String(hrs).padStart(2, '0');
    return `${hhStr}:${mmStr}:${ssStr} // ${sec}s`;
  }
  return `00:${mmStr}:${ssStr} // ${sec}s`;
}

function fnv1aHash32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function composeOulipoVerse(
  indices: [number, number, number],
  dict: I18nDictionary = getDictionary(atmosphereBridge.locale),
): EphemeraBilingualVerse {
  const i0 = clamp(Math.round(indices[0]), 0, 4);
  const i1 = clamp(Math.round(indices[1]), 0, 4);
  const i2 = clamp(Math.round(indices[2]), 0, 4);

  const m0 = dict.oulipo.tracks[0][i0];
  const m1 = dict.oulipo.tracks[1][i1];
  const m2 = dict.oulipo.tracks[2][i2];

  const comboNumber = i0 * 25 + i1 * 5 + i2 + 1;
  const comboStr = String(comboNumber).padStart(3, '0');

  return {
    sourceType: 'oulipo-stele',
    sourceBadge: `${dict.oulipo.combinationPrefix} ${comboStr} ${dict.oulipo.combinationOf}`,
    zh: dict.oulipo.joinPrimary(m0.primary, m1.primary, m2.primary),
    en: dict.oulipo.joinCompanion(m0.companion, m1.companion, m2.companion),
    combinationNo: comboStr,
  };
}

class VisitorConstellationTracker {
  private state: RoamTrackerMutable = {
    sessionStartMs: Date.now(),
    abyssDwellSec: 0,
    liminalDwellSec: 1.2,
    bloomDwellSec: 0,
    tensionSampleSum: 0.42 * 1.2,
    tensionSampleCount: 1.2,
    entropySampleSum: 0.08 * 1.2,
    entropySampleCount: 1.2,
    minTensionVisited: 0.42,
    maxTensionVisited: 0.42,
    illuminatedPlates: new Set<string>(),
    doubleExposedPlates: new Set<string>(),
    collisionCount: 0,
    entangledPairIds: new Set<string>(),
    visitedRingYears: new Set<number>([13]),
    reconciledFolios: new Set<string>(),
    oulipoIndices: [1, 2, 1],
    hasCustomOulipo: false,
    lastTriggeredFragmentId: 'qiwu-dusk-042',
    sealImpressionCount: 0,
    sessionSeed: (Date.now() % 8999) + 1001,
    version: 1,
  };

  private listeners = new Set<() => void>();
  private lastNotifyMs = 0;

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private bump(force = false): void {
    this.state.version += 1;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (!force && now - this.lastNotifyMs < 420) return;
    this.lastNotifyMs = now;
    this.listeners.forEach((fn) => fn());
  }

  /** 每帧或定时记录访客在三极张力区间的停留时长与心绪步履熵 */
  public recordTensionSample(
    tension: number,
    dtSec: number,
    visitorEntropy?: number,
  ): void {
    const t = clamp(tension, 0, 1);
    const dt = clamp(dtSec, 0, 0.25);
    if (t <= 0.28) {
      this.state.abyssDwellSec += dt;
    } else if (t <= 0.65) {
      this.state.liminalDwellSec += dt;
    } else {
      this.state.bloomDwellSec += dt;
    }
    this.state.tensionSampleSum += t * dt;
    this.state.tensionSampleCount += dt;

    if (visitorEntropy !== undefined) {
      const e = clamp(visitorEntropy, 0, 1);
      this.state.entropySampleSum += e * dt;
      this.state.entropySampleCount += dt;
    }

    if (t < this.state.minTensionVisited) this.state.minTensionVisited = t;
    if (t > this.state.maxTensionVisited) this.state.maxTensionVisited = t;
  }

  public recordPlateIllumination(plateId: string): void {
    if (!this.state.illuminatedPlates.has(plateId)) {
      this.state.illuminatedPlates.add(plateId);
      this.state.lastTriggeredFragmentId = 'curated-is0film-blur';
      this.bump(true);
    }
  }

  public recordPlateDoubleExposure(plateId: string): void {
    this.state.illuminatedPlates.add(plateId);
    if (!this.state.doubleExposedPlates.has(plateId)) {
      this.state.doubleExposedPlates.add(plateId);
      this.state.lastTriggeredFragmentId = 'qiwu-developer-blur';
      this.bump(true);
    }
  }

  public recordPhysicsCollision(entangledPairId?: string): void {
    this.state.collisionCount += 1;
    if (entangledPairId) {
      this.state.entangledPairIds.add(entangledPairId);
    }
    if (this.state.collisionCount <= 4 || this.state.collisionCount % 3 === 0) {
      this.bump(false);
    }
  }

  public recordEntangledResonance(pairId: string): void {
    if (!this.state.entangledPairIds.has(pairId)) {
      this.state.entangledPairIds.add(pairId);
      this.bump(false);
    }
  }

  public recordRingYearVisit(year: number): void {
    const rounded = Math.round(clamp(year, 1, 25));
    if (!this.state.visitedRingYears.has(rounded)) {
      this.state.visitedRingYears.add(rounded);
      this.bump(false);
    }
  }

  public recordFolioReconciled(folioId: string): void {
    if (!this.state.reconciledFolios.has(folioId)) {
      this.state.reconciledFolios.add(folioId);
      this.state.lastTriggeredFragmentId = 'qiwu-light-moves-in';
      this.bump(true);
    }
  }

  /** 记录访客在乌力波三轨流变断章碑上定格的组合 */
  public recordOulipoCombination(
    indices: [number, number, number],
    custom = true,
  ): void {
    this.state.oulipoIndices = [indices[0], indices[1], indices[2]];
    if (custom) {
      this.state.hasCustomOulipo = true;
    }
    this.bump(true);
  }

  /** 记录访客在漫游或落印中触发的特定哲思碎片 */
  public recordTriggeredFragment(fragmentId: string): void {
    this.state.lastTriggeredFragmentId = fragmentId;
    this.bump(true);
  }

  /** 推进一次金石钤印仪式计数并刷新特征种子微变体 */
  public recordSealImpression(fragmentId?: string): number {
    this.state.sealImpressionCount += 1;
    if (fragmentId) {
      this.state.lastTriggeredFragmentId = fragmentId;
    }
    this.bump(true);
    return this.state.sealImpressionCount;
  }

  /** 清零本次漫游星图足迹，回归初启临界 */
  public resetConstellation(): void {
    this.state = {
      sessionStartMs: Date.now(),
      abyssDwellSec: 0,
      liminalDwellSec: 0.8,
      bloomDwellSec: 0,
      tensionSampleSum: 0.42 * 0.8,
      tensionSampleCount: 0.8,
      entropySampleSum: 0.08 * 0.8,
      entropySampleCount: 0.8,
      minTensionVisited: 0.42,
      maxTensionVisited: 0.42,
      illuminatedPlates: new Set<string>(),
      doubleExposedPlates: new Set<string>(),
      collisionCount: 0,
      entangledPairIds: new Set<string>(),
      visitedRingYears: new Set<number>([13]),
      reconciledFolios: new Set<string>(),
      oulipoIndices: [1, 2, 1],
      hasCustomOulipo: false,
      lastTriggeredFragmentId: 'qiwu-dusk-042',
      sealImpressionCount: 0,
      sessionSeed: ((this.state.sessionSeed * 1664525 + 1013904223) >>> 0) % 8999 + 1001,
      version: this.state.version + 1,
    };
    this.bump(true);
  }

  public getSnapshot(locale?: LocaleCode): VisitorConstellationSnapshot {
    const s = this.state;
    const activeLocale: LocaleCode = locale ?? atmosphereBridge.locale;
    const dict = getDictionary(activeLocale);
    const starCopy = dict.colophon.stars;

    const meanTension = clamp(
      s.tensionSampleSum / Math.max(s.tensionSampleCount, 0.01),
      0.05,
      0.96,
    );
    const meanEntropy = clamp(
      s.entropySampleSum / Math.max(s.entropySampleCount, 0.01),
      0,
      1,
    );

    const dominantPole: MindscapeMode =
      s.bloomDwellSec > s.abyssDwellSec && s.bloomDwellSec > s.liminalDwellSec * 0.65
        ? 'BLOOM'
        : s.abyssDwellSec > s.liminalDwellSec * 0.65
          ? 'ABYSS'
          : 'LIMINAL';

    const seedOffset = (s.sessionSeed % 17) - 8;
    const stars: ConstellationStarNode[] = [];

    const fOrigin = dict.fragments['qiwu-dusk-aftermath'];
    // 星点 01：初启临界原点 (0.42 Threshold Origin)
    stars.push({
      id: 'star-origin',
      code: 'α // 0.42',
      x: clamp(15 + seedOffset * 0.35, 11, 22),
      y: clamp(56 - meanTension * 16, 36, 68),
      radius: 2.8,
      color: '#F2B872',
      zhTitle: starCopy.originTitle,
      detail: starCopy.originDetail(
        s.minTensionVisited.toFixed(2),
        s.maxTensionVisited.toFixed(2),
      ),
      poemZh: fOrigin.primary,
      poemEn: fOrigin.companion,
    });

    // 星点 02：主驻留张力极区星 (Dominant Tension Horizon)
    const poleY =
      dominantPole === 'BLOOM'
        ? 22
        : dominantPole === 'ABYSS'
          ? 74
          : 44;
    const poleColor =
      dominantPole === 'BLOOM'
        ? '#FF441A'
        : dominantPole === 'ABYSS'
          ? '#9BA0AB'
          : '#F2B872';
    const sampledDwellSec = Math.max(
      1,
      Math.round(s.abyssDwellSec + s.liminalDwellSec + s.bloomDwellSec),
    );
    const wallElapsedSec = Math.max(
      1,
      Math.round((Date.now() - s.sessionStartMs) / 1000),
    );
    const totalDwellSec = Math.max(sampledDwellSec, wallElapsedSec);

    const fHorizon =
      dominantPole === 'BLOOM'
        ? dict.fragments['qiwu-unclasp-gravity']
        : dominantPole === 'ABYSS'
          ? dict.fragments['qiwu-sink-weight']
          : dict.fragments['qiwu-dusk-042'];

    stars.push({
      id: 'star-horizon',
      code: `β // ${meanTension.toFixed(2)}`,
      x: clamp(30 + (meanTension - 0.42) * 14, 24, 38),
      y: clamp(poleY + (seedOffset % 5), 18, 78),
      radius: 3.4,
      color: poleColor,
      zhTitle: starCopy.horizonTitles[dominantPole],
      detail: starCopy.horizonDetail(meanTension.toFixed(2), totalDwellSec),
      poemZh: fHorizon.primary,
      poemEn: fHorizon.companion,
    });

    // 星点 03：第二幕暗房显影足迹星 (Latent Plates Node)
    const platesArr = Array.from(s.illuminatedPlates);
    const doubleArr = Array.from(s.doubleExposedPlates);
    const hasPlates = platesArr.length > 0;
    const primaryPlateName = hasPlates
      ? platesArr
          .map((id) => dict.act2.plates[id as keyof typeof dict.act2.plates]?.title ?? id)
          .join(' · ')
      : starCopy.platesFallbackName;
    const fPlates = dict.fragments['curated-is0film-blur'];
    stars.push({
      id: 'star-plates',
      code: doubleArr.length > 0 ? 'γ // 2×EXP' : `γ // 0${Math.max(1, platesArr.length)}`,
      x: clamp(46 + platesArr.length * 2.2, 42, 55),
      y: clamp(28 + (platesArr.length % 2 === 0 ? 6 : -5), 20, 46),
      radius: doubleArr.length > 0 ? 3.5 : 2.9,
      color: doubleArr.length > 0 ? '#FF441A' : hasPlates ? '#EDEBE4' : '#9BA0AB',
      zhTitle: doubleArr.length > 0 ? starCopy.platesDoubleTitle : starCopy.platesTitle,
      detail:
        doubleArr.length > 0
          ? starCopy.platesDoubleDetail(primaryPlateName)
          : hasPlates
            ? starCopy.platesLitDetail(platesArr.length, primaryPlateName)
            : starCopy.platesIdleDetail,
      poemZh: fPlates.primary,
      poemEn: fPlates.companion,
    });

    // 若访客触发了重曝或照亮 >= 2 幅切片，额外交织一颗伴星（使总星数在 5~7 颗之间动态生长）
    if (doubleArr.length > 0 || platesArr.length >= 2) {
      const fAfter = dict.fragments['qiwu-developer-blur'];
      stars.push({
        id: 'star-afterimage',
        code: 'δ // TRACE',
        x: clamp(54 + (seedOffset % 4), 50, 60),
        y: clamp(64 - platesArr.length * 3, 50, 72),
        radius: 2.5,
        color: '#F2B872',
        zhTitle: starCopy.afterimageTitle,
        detail: starCopy.afterimageDetail(platesArr.length),
        poemZh: fAfter.primary,
        poemEn: fAfter.companion,
      });
    }

    // 星点 04/05：第三幕二元重力与概念纠缠星 (Gravity & Entanglement Node)
    const pairsArr = Array.from(s.entangledPairIds);
    const defaultPairLabel = dict.act3.entangledPairs['pair-order-drift']?.title ?? 'Order × Drift';
    const pairLabel =
      pairsArr.length > 0
        ? pairsArr
            .map(
              (id) =>
                dict.act3.entangledPairs[id as keyof typeof dict.act3.entangledPairs]?.title ?? id,
            )
            .join(' / ')
        : defaultPairLabel;
    const fEntangle = dict.fragments['curated-wushan-symbolic-order'];
    stars.push({
      id: 'star-entangle',
      code: `ε // ${s.collisionCount > 0 ? `${s.collisionCount}×` : 'ORBIT'}`,
      x: clamp(67 + (s.collisionCount % 7), 63, 75),
      y: clamp(34 + (s.collisionCount % 3) * 7, 24, 54),
      radius: s.collisionCount > 0 ? 3.3 : 2.7,
      color: s.collisionCount > 2 ? '#1238B5' : '#F2B872',
      zhTitle: starCopy.entangleTitle,
      detail:
        s.collisionCount > 0
          ? starCopy.entangleHitDetail(s.collisionCount, pairLabel)
          : starCopy.entangleIdleDetail(pairLabel),
      poemZh: fEntangle.primary,
      poemEn: fEntangle.companion,
    });

    // 若触发了金缮器皿抚拭或多次碰撞，生长第 6 颗金缮通透之星
    if (s.reconciledFolios.size > 0 || s.collisionCount >= 3) {
      const fVessel = dict.fragments['qiwu-light-moves-in'];
      stars.push({
        id: 'star-vessel',
        code: 'ζ // SEAM',
        x: clamp(75 + (seedOffset % 3), 72, 80),
        y: clamp(68 - s.reconciledFolios.size * 4, 54, 76),
        radius: 2.8,
        color: '#F2B872',
        zhTitle: starCopy.vesselTitle,
        detail:
          s.reconciledFolios.size > 0
            ? starCopy.vesselLitDetail(s.reconciledFolios.size)
            : starCopy.vesselIdleDetail,
        poemZh: fVessel.primary,
        poemEn: fVessel.companion,
      });
    }

    // 终星（第 5~7 颗）：廿五载未竟年轮与离场印记 (Unfinished Rings & Colophon)
    const yearsArr = Array.from(s.visitedRingYears).sort((a, b) => a - b);
    const latestYear = yearsArr[yearsArr.length - 1] ?? 13;
    const fRings = dict.fragments['curated-pessimysm-trees'];
    stars.push({
      id: 'star-rings',
      code: `η // Y${String(latestYear).padStart(2, '0')}`,
      x: clamp(86 - (latestYear % 4), 81, 89),
      y: clamp(42 - (latestYear - 13) * 0.9, 26, 58),
      radius: 3.4,
      color: '#EDEBE4',
      zhTitle: starCopy.ringsTitle,
      detail: starCopy.ringsDetail(yearsArr.length, String(latestYear).padStart(2, '0')),
      poemZh: fRings.primary,
      poemEn: fRings.companion,
    });

    // 构建星图几何连线（主脊折线 + 跨星虚线共鸣弦）
    const edges: ConstellationEdge[] = [];
    for (let i = 0; i < stars.length - 1; i++) {
      edges.push({
        fromIdx: i,
        toIdx: i + 1,
        dashed: false,
        controlOffset: (i % 2 === 0 ? -1 : 1) * (8 + (i * 3) % 7),
      });
    }
    if (stars.length >= 5) {
      edges.push({
        fromIdx: 0,
        toIdx: 2,
        dashed: true,
        controlOffset: -14,
      });
      edges.push({
        fromIdx: 1,
        toIdx: stars.length - 1,
        dashed: true,
        controlOffset: 16,
      });
    }

    const roundedMean = Number(meanTension.toFixed(2));
    const equilibriumReading = `${roundedMean.toFixed(2)} ${dominantPole}`;
    const equilibriumZh = dict.colophon.equilibriumPoles[dominantPole];

    const entropyVerdict = resolveEntropyPaceVerdict(meanEntropy, dict);
    const awakenedMemoriesCount = platesArr.length + s.reconciledFolios.size;
    const resonanceReading = dict.colophon.resonanceValue(
      String(awakenedMemoriesCount).padStart(2, '0'),
      String(s.collisionCount).padStart(2, '0'),
    );

    const solarCut = resolveLocalSolarCut(new Date(), dict);

    // 计算确定性 32-bit FNV-1a 漫游特征哈希
    const featureString = [
      `T:${Math.round(roundedMean * 100)}`,
      `P:${dominantPole}`,
      `E:${entropyVerdict.tier}`,
      `M:${platesArr.sort().join(',')}`,
      `F:${Array.from(s.reconciledFolios).sort().join(',')}`,
      `C:${s.collisionCount}`,
      `Y:${yearsArr.join(',')}`,
      `O:${s.oulipoIndices.join('-')}`,
      `S:${s.sessionSeed}`,
      `I:${s.sealImpressionCount}`,
    ].join('|');

    const roamHash = fnv1aHash32(featureString);
    const roamHashHex = (roamHash >>> 0).toString(16).toUpperCase().padStart(8, '0').slice(0, 6);

    const tensionCode3 = String(Math.round(roundedMean * 100)).padStart(3, '0');
    const suffixLetters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    const suffixChar = suffixLetters[roamHash % suffixLetters.length] ?? 'A';
    const archiveCode = `ARCHIVE // QW-${new Date().getFullYear()}-${tensionCode3}${suffixChar}`;

    const oulipoVerse = composeOulipoVerse(s.oulipoIndices, dict);
    const frag = getFragmentById(s.lastTriggeredFragmentId);
    const localizedFrag = dict.fragments[frag.id];
    const roamFragmentVerse: EphemeraBilingualVerse = {
      sourceType: 'roam-fragment',
      sourceBadge: `${dict.colophon.verseTabConstellation} // ${frag.pole}`,
      zh: localizedFrag?.primary ?? frag.zh,
      en: localizedFrag?.companion ?? frag.en,
    };

    return {
      stars,
      edges,
      dominantPole,
      meanTension: roundedMean,
      minTensionVisited: Number(s.minTensionVisited.toFixed(2)),
      maxTensionVisited: Number(s.maxTensionVisited.toFixed(2)),
      abyssDwellSec: Number(s.abyssDwellSec.toFixed(1)),
      liminalDwellSec: Number(s.liminalDwellSec.toFixed(1)),
      bloomDwellSec: Number(s.bloomDwellSec.toFixed(1)),
      totalDwellSec,
      durationFormatted: formatDurationSeconds(totalDwellSec),
      equilibriumReading,
      equilibriumZh,
      entropyVerdict,
      awakenedMemoriesCount,
      collisionCount: s.collisionCount,
      resonanceReading,
      localSolarReading: solarCut.reading,
      localSolarZh: solarCut.solarCutZh,
      roamHash,
      roamHashHex,
      archiveCode,
      oulipoIndices: [...s.oulipoIndices] as [number, number, number],
      hasCustomOulipo: s.hasCustomOulipo,
      oulipoVerse,
      roamFragmentVerse,
      sealImpressionCount: s.sealImpressionCount,
      illuminatedPlates: platesArr,
      doubleExposedPlates: doubleArr,
      entangledPairIds: pairsArr,
      visitedRingYears: yearsArr,
      reconciledFolios: Array.from(s.reconciledFolios),
      version: s.version,
    };
  }
}

export const visitorConstellation = new VisitorConstellationTracker();

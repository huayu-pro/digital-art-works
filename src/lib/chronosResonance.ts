import { clamp, lerp } from '@/lib/math';

export type ChronosEpoch = 'NOCTURNE' | 'DAWN' | 'ZENITH' | 'DUSK';

export interface ChronosProfile {
  /** 时辰枚举 */
  epoch: ChronosEpoch;
  /** 顶部/HUD 天文刻度代号，如 SOLAR // DUSK */
  solarCode: string;
  /** 中文时辰意象，如 黄昏 · 临界 */
  zhEpoch: string;
  /** 英文时辰副题 */
  enEpoch: string;
  /** 格式化本地时间 HH:MM */
  localTimeStr: string;
  /** 虚拟太阳赤纬/高度角刻度，如 −14° ALT */
  solarAltitudeLabel: string;
  /** 对着色器初始与全局流场施加的微色温偏置 [-0.15 .. +0.16]（负偏冷银钴蓝，正偏琥珀暖纸） */
  thermalBias: number;
  /** 对星云粒子漂浮速度施加的微潮汐倍率 [0.86 .. 1.06] */
  particleTempo: number;
  /** 时辰专属环境哲思短句（中文，无署名） */
  whisperZh: string;
  /** 时辰专属环境哲思短句（英文，无署名） */
  whisperEn: string;
}

/**
 * 设计二：昼夜/现实时间微潮汐（Chronos Resonance）
 * - 依据访问者本地真实时刻（深夜、黎明、白昼、黄昏）生成环境微偏置与天文刻度坐标
 * - 绝不破坏 tension = 0.42 的核心初值，仅让每次推开美术馆大门时的光线色温与粒子呼吸随真实时辰有细微差别
 */
export function resolveChronosProfile(date: Date = new Date()): ChronosProfile {
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const decimalHour = hours + minutes / 60;

  const hh = String(hours).padStart(2, '0');
  const mm = String(minutes).padStart(2, '0');
  const localTimeStr = `${hh}:${mm}`;

  // 近似太阳高度角曲线：正午 12:30 达峰值 +62°，子夜 00:30 达谷值 -48°
  const solarPhase = ((decimalHour - 12.5) / 24) * Math.PI * 2;
  const altitudeDeg = Math.round(Math.cos(solarPhase) * 55 + 7);
  const altSign = altitudeDeg >= 0 ? `+${altitudeDeg}°` : `−${Math.abs(altitudeDeg)}°`;
  const solarAltitudeLabel = `${altSign} ALT`;

  // 1. 破晓黎明 (05:00 ~ 08:59)
  if (decimalHour >= 5.0 && decimalHour < 9.0) {
    const u = clamp((decimalHour - 5.0) / 4.0, 0, 1);
    return {
      epoch: 'DAWN',
      solarCode: 'SOLAR // DAWN',
      zhEpoch: '破晓 · 浅雾',
      enEpoch: 'First Mist & Pale Silver',
      localTimeStr,
      solarAltitudeLabel,
      thermalBias: Number(lerp(-0.02, 0.08, u).toFixed(3)),
      particleTempo: Number(lerp(0.92, 0.98, u).toFixed(3)),
      whisperZh: '晨雾尚未散尽，第一缕斜光已在临界处试探呼吸。',
      whisperEn: 'Before the morning mist lifts, the first oblique beam tests its breath at the threshold.',
    };
  }

  // 2. 白昼正午 (09:00 ~ 16:29)
  if (decimalHour >= 9.0 && decimalHour < 16.5) {
    const zenithFactor = 1 - Math.abs(decimalHour - 12.75) / 3.75;
    return {
      epoch: 'ZENITH',
      solarCode: 'SOLAR // ZENITH',
      zhEpoch: '白昼 · 澄明',
      enEpoch: 'Daylight Canvas & Clear Grain',
      localTimeStr,
      solarAltitudeLabel,
      thermalBias: Number(lerp(0.07, 0.11, clamp(zenithFactor, 0, 1)).toFixed(3)),
      particleTempo: Number(lerp(1.0, 1.05, clamp(zenithFactor, 0, 1)).toFixed(3)),
      whisperZh: '日光穿过高窗落入展厅，连空气里的微尘都拥有了清晰的纹理。',
      whisperEn: 'Daylight falls through the high gallery casement; even the drifting dust holds a quiet grain.',
    };
  }

  // 3. 黄昏临界 (16:30 ~ 21:29)
  if (decimalHour >= 16.5 && decimalHour < 21.5) {
    const duskPeak = 1 - Math.abs(decimalHour - 19.0) / 2.5;
    return {
      epoch: 'DUSK',
      solarCode: 'SOLAR // DUSK',
      zhEpoch: '黄昏 · 临界',
      enEpoch: 'Amber Tyndall & Twilight Seam',
      localTimeStr,
      solarAltitudeLabel,
      thermalBias: Number(lerp(0.1, 0.15, clamp(duskPeak, 0, 1)).toFixed(3)),
      particleTempo: 1.0,
      whisperZh: '白昼与长夜在此短兵相接，暮色把每一道影子拉成未竟的诗行。',
      whisperEn: 'Daylight and nightfall meet along the seam; dusk stretches every shadow into an unfinished verse.',
    };
  }

  // 4. 深夜子夜 (21:30 ~ 04:59)
  const nightDepth =
    decimalHour >= 21.5
      ? clamp((decimalHour - 21.5) / 3.5, 0, 1)
      : clamp(1 - decimalHour / 5.0, 0, 1);

  return {
    epoch: 'NOCTURNE',
    solarCode: 'SOLAR // NOCTURNE',
    zhEpoch: '子夜 · 沉银',
    enEpoch: 'Silver Halide & Deep Stillness',
    localTimeStr,
    solarAltitudeLabel,
    thermalBias: Number(lerp(-0.07, -0.13, nightDepth).toFixed(3)),
    particleTempo: Number(lerp(0.92, 0.87, nightDepth).toFixed(3)),
    whisperZh: '夜色替万物收拢轮廓，唯有未眠的银盐在暗室深处缓慢显影。',
    whisperEn: 'Night folds the contours of the world inward, while sleepless silver halide develops in the dark.',
  };
}

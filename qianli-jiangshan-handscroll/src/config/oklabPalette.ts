// 故宫博物院原藏《千里江山图》熟绢白点、四时十二时辰与烟雨 OKLab 色彩校准参数

export interface OklabCircadianStop {
  id: 'dawn' | 'noon' | 'dusk' | 'night';
  label: string;
  poeticName: string;
  timeOfDay: number;
  deltaL: number;
  deltaA: number;
  deltaB: number;
  sunElevationDeg: number;
  cloudShadowContrast: number;
  tyndallStrength: number;
  nightLampIntensity: number;
  /** 线性空间熟绢天光基准 RGB */
  skyLinear: readonly [number, number, number];
  /** 远山空气退晕散射色（线性） */
  aerialScatterLinear: readonly [number, number, number];
}

/** 故宫博物院真迹熟绢米赭基准白点（sRGB #d4c4a2 对应线性值） */
export const PALACE_SILK_WHITE = {
  hex: '#d4c4a2',
  srgb: [0.831, 0.769, 0.635] as const,
  linear: [0.658, 0.552, 0.361] as const,
  oklab: [0.818, 0.008, 0.046] as const,
} as const;

/** 北宋设色五阶物理矿物基准色（线性空间） */
export const SONG_MINERAL_PIGMENTS = {
  pineSootInk: [0.042, 0.040, 0.036] as const,
  rawOchre: [0.435, 0.285, 0.142] as const,
  malachiteGreen: [0.118, 0.312, 0.208] as const,
  azuriteBlue: [0.068, 0.175, 0.278] as const,
  cinnabarSeal: [0.332, 0.029, 0.018] as const,
} as const;

export const CIRCADIAN_OKLAB_STOPS: readonly OklabCircadianStop[] = [
  {
    id: 'dawn',
    label: '晓',
    poeticName: '晓色分烟',
    timeOfDay: 0.22,
    deltaL: 0.03,
    deltaA: -0.014,
    deltaB: -0.008,
    sunElevationDeg: 16,
    cloudShadowContrast: 0.11,
    tyndallStrength: 0.14,
    nightLampIntensity: 0.05,
    skyLinear: [0.685, 0.628, 0.486],
    aerialScatterLinear: [0.56, 0.59, 0.54],
  },
  {
    id: 'noon',
    label: '午',
    poeticName: '日午丹青',
    timeOfDay: 0.50,
    deltaL: 0.0,
    deltaA: 0.0,
    deltaB: 0.004,
    sunElevationDeg: 58,
    cloudShadowContrast: 0.09,
    tyndallStrength: 0.02,
    nightLampIntensity: 0.0,
    skyLinear: [0.658, 0.552, 0.361],
    aerialScatterLinear: [0.58, 0.54, 0.42],
  },
  {
    id: 'dusk',
    label: '暮',
    poeticName: '残阳浮赭',
    timeOfDay: 0.76,
    deltaL: -0.04,
    deltaA: 0.024,
    deltaB: 0.032,
    sunElevationDeg: 14,
    cloudShadowContrast: 0.17,
    tyndallStrength: 0.16,
    nightLampIntensity: 0.18,
    skyLinear: [0.585, 0.415, 0.242],
    aerialScatterLinear: [0.52, 0.37, 0.23],
  },
  {
    id: 'night',
    label: '夜',
    poeticName: '沧溟月白',
    timeOfDay: 0.98,
    deltaL: -0.26,
    deltaA: -0.012,
    deltaB: -0.038,
    sunElevationDeg: 24,
    cloudShadowContrast: 0.06,
    tyndallStrength: 0.0,
    nightLampIntensity: 1.0,
    skyLinear: [0.165, 0.192, 0.238],
    aerialScatterLinear: [0.13, 0.165, 0.22],
  },
] as const;

export const WEATHER_MODES = [
  { id: 'clear', label: '晴', moisture: 0.08 },
  { id: 'mist', label: '岚', moisture: 0.48 },
  { id: 'rain', label: '雨', moisture: 0.88 },
] as const;

export type WeatherModeId = (typeof WEATHER_MODES)[number]['id'];

export interface InterpolatedCircadianState {
  deltaL: number;
  deltaA: number;
  deltaB: number;
  sunElevationDeg: number;
  cloudShadowContrast: number;
  tyndallStrength: number;
  nightLampIntensity: number;
  sunDir: [number, number, number];
}

/** 依据本地真实时间计算初始天文相位 uTimeOfDay (0..1) */
export function computeLocalTimeOfDay(date: Date = new Date()): number {
  const hours = date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;
  // 将 0..24 时连续映射到 0..1（正午 12:00 -> 0.50，黎明 05:30 -> 0.23，黄昏 18:15 -> 0.76）
  const phase = (hours % 24) / 24;
  // 若初次打开处于深更半夜，略向晓月微托，保证初次展卷仍可见北宋青绿层次
  return phase < 0.05 || phase > 0.96 ? 0.96 : phase;
}

/** 在环形昼夜相位 [0, 1) 上无级插值 OKLab 光谱参数与太阳方向 */
export function evaluateCircadianState(timeOfDay: number): InterpolatedCircadianState {
  const t = ((timeOfDay % 1) + 1) % 1;
  const stops = CIRCADIAN_OKLAB_STOPS;
  let aIdx = stops.length - 1;
  let bIdx = 0;

  for (let i = 0; i < stops.length; i++) {
    if (t < stops[i].timeOfDay) {
      bIdx = i;
      aIdx = (i - 1 + stops.length) % stops.length;
      break;
    }
  }

  const a = stops[aIdx];
  const b = stops[bIdx];
  const span = b.timeOfDay > a.timeOfDay
    ? b.timeOfDay - a.timeOfDay
    : (1 - a.timeOfDay) + b.timeOfDay;
  const dist = t >= a.timeOfDay ? t - a.timeOfDay : (1 - a.timeOfDay) + t;
  const rawU = span > 1e-5 ? Math.max(0, Math.min(1, dist / span)) : 0;
  // 平滑五次 Hermite 过渡
  const u = rawU * rawU * rawU * (rawU * (rawU * 6 - 15) + 10);

  const lerp = (x: number, y: number) => x + (y - x) * u;
  const elevDeg = lerp(a.sunElevationDeg, b.sunElevationDeg);
  const elevRad = (elevDeg * Math.PI) / 180;
  const azimuthRad = (t - 0.5) * Math.PI * 1.45;
  const sx = Math.sin(azimuthRad) * Math.cos(elevRad);
  const sy = Math.sin(elevRad);
  const sz = Math.cos(azimuthRad) * Math.cos(elevRad) * 0.55 + 0.45;
  const invLen = 1 / Math.hypot(sx, sy, sz);

  return {
    deltaL: lerp(a.deltaL, b.deltaL),
    deltaA: lerp(a.deltaA, b.deltaA),
    deltaB: lerp(a.deltaB, b.deltaB),
    sunElevationDeg: elevDeg,
    cloudShadowContrast: lerp(a.cloudShadowContrast, b.cloudShadowContrast),
    tyndallStrength: lerp(a.tyndallStrength, b.tyndallStrength),
    nightLampIntensity: lerp(a.nightLampIntensity, b.nightLampIntensity),
    sunDir: [sx * invLen, sy * invLen, sz * invLen],
  };
}

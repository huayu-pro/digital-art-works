// 故宫博物院藏《千里江山图》六段真迹元数据、自右向左手卷坐标系、十六微景、三远曲线、宋元真跋与十二闲章谱

export type GuoXiMode = '望' | '行' | '游' | '居';

export interface ScrollSectionSpec {
  readonly id: 'Start' | '1e' | 'Bridge' | '1c' | 'River1' | 'End';
  readonly index: number; // 0=最右卷首 -> 5=最左卷尾
  readonly title: string;
  readonly uStart: number; // 纹理坐标右端 (1.0=卷首)
  readonly uEnd: number;   // 纹理坐标左端 (0.0=卷尾)
  readonly progressStart: number; // 0.0=卷首最右 -> 1.0=卷尾最左
  readonly progressEnd: number;
  readonly peakElevation: number;
  readonly riverRatio: number;
}

export interface ScrollRealmSpec {
  readonly id: string;
  readonly name: string;
  readonly subtitle: string;
  readonly mode: GuoXiMode;
  readonly progressCenter: number;
  readonly poemLines: readonly [string, string];
  readonly poemAuthor: string;
}

export interface RealmCameraKeyframe {
  readonly progress: number;
  readonly mode: GuoXiMode;
  readonly zDepth: number;
  readonly yOffset: number;
  readonly pitchRad: number;
  readonly fovDeg: number;
}

export interface AuthenticMicroLandmark {
  readonly id: string;
  readonly u: number; // 纹理归一化 X (0=最左卷尾, 1=最右卷首)
  readonly v: number; // 纹理归一化 Y (0=底, 1=顶)
  readonly title: string;
  readonly poem: string;
  readonly radius: number;
  readonly kind: 'village' | 'bridge' | 'boat' | 'waterfall' | 'temple' | 'peak';
}

export interface InSituLifeAnchor {
  readonly u: number;
  readonly v: number;
  readonly radius: number;
  readonly kind: 'waterfall' | 'boat' | 'hearth';
}

export interface SongSealEntry {
  readonly id: string;
  readonly chars: readonly [string, string, string, string];
  readonly inscription: string;
  readonly archetype: 'mist' | 'moon' | 'still' | 'wind' | 'travel' | 'dao' | 'pine' | 'water' | 'bone' | 'rain' | 'deep' | 'vast';
}

/** 北宋六段全景手卷物理尺寸与逻辑坐标系（匹配 6 段 16:9 博物馆级高清绢本无畸变比例） */
export const WORLD_LAYOUT = {
  scrollAspect: 10.0,
  planeHeight: 2.0,
  planeWidth: 20.0,
  /** 物理 Z 空间六重坐标（严守第二轮精确规格） */
  zLayers: {
    skyDome: -5.8,
    farMountains: -3.0,
    valleyMist: -1.5,
    mainRelief: 0.0,
    nearBank: 0.85,
    calligraphy3D: 1.35,
  },
  parallaxFactors: {
    skyDome: 0.15,
    farMountains: 0.48,
    valleyMist: 0.74,
    mainRelief: 1.0,
    nearBank: 1.28,
    calligraphy3D: 1.42,
  },
  baseFovDeg: 32.0,
  minFovDeg: 28.0,
  maxFovDeg: 36.0,
} as const;

/** 自右向左六段无缝原卷元数据（优先从最右卷首 Start 依次向左至 End） */
export const SCROLL_SECTIONS: readonly ScrollSectionSpec[] = [
  {
    id: 'Start',
    index: 0,
    title: '卷首初岚',
    uStart: 1.0,
    uEnd: 0.8333,
    progressStart: 0.0,
    progressEnd: 0.1667,
    peakElevation: 0.72,
    riverRatio: 0.34,
  },
  {
    id: '1e',
    index: 1,
    title: '幽谷飞瀑',
    uStart: 0.8333,
    uEnd: 0.6667,
    progressStart: 0.1667,
    progressEnd: 0.3333,
    peakElevation: 0.86,
    riverRatio: 0.28,
  },
  {
    id: 'Bridge',
    index: 2,
    title: '长虹卧波',
    uStart: 0.6667,
    uEnd: 0.5,
    progressStart: 0.3333,
    progressEnd: 0.5,
    peakElevation: 0.64,
    riverRatio: 0.52,
  },
  {
    id: '1c',
    index: 3,
    title: '千仞中峰',
    uStart: 0.5,
    uEnd: 0.3333,
    progressStart: 0.5,
    progressEnd: 0.6667,
    peakElevation: 0.98,
    riverRatio: 0.24,
  },
  {
    id: 'River1',
    index: 4,
    title: '烟波平远',
    uStart: 0.3333,
    uEnd: 0.1667,
    progressStart: 0.6667,
    progressEnd: 0.8333,
    peakElevation: 0.56,
    riverRatio: 0.62,
  },
  {
    id: 'End',
    index: 5,
    title: '沧溟收卷',
    uStart: 0.1667,
    uEnd: 0.0,
    progressStart: 0.8333,
    progressEnd: 1.0,
    peakElevation: 0.76,
    riverRatio: 0.42,
  },
] as const;

/** 六境意境与 Z5 三维穿行唐宋孤句 */
export const SCROLL_REALMS: readonly ScrollRealmSpec[] = [
  {
    id: 'realm-open',
    name: '初入青岚',
    subtitle: '可望',
    mode: '望',
    progressCenter: 0.08,
    poemLines: ['江流天地外', '山色有无中'],
    poemAuthor: '王维',
  },
  {
    id: 'realm-valley',
    name: '幽谷飞练',
    subtitle: '可行',
    mode: '行',
    progressCenter: 0.23,
    poemLines: ['松风吹解带', '山月照弹琴'],
    poemAuthor: '王维',
  },
  {
    id: 'realm-bridge',
    name: '长虹卧波',
    subtitle: '可游',
    mode: '游',
    progressCenter: 0.38,
    poemLines: ['水光潋滟晴方好', '山色空蒙雨亦奇'],
    poemAuthor: '苏轼',
  },
  {
    id: 'realm-peak',
    name: '千仞中峰',
    subtitle: '可居',
    mode: '居',
    progressCenter: 0.59,
    poemLines: ['行到水穷处', '坐看云起时'],
    poemAuthor: '王维',
  },
  {
    id: 'realm-river',
    name: '烟波阔水',
    subtitle: '可游',
    mode: '游',
    progressCenter: 0.76,
    poemLines: ['孤帆远影碧空尽', '唯见长江天际流'],
    poemAuthor: '李白',
  },
  {
    id: 'realm-coda',
    name: '沧溟余韵',
    subtitle: '可望',
    mode: '望',
    progressCenter: 0.91,
    poemLines: ['山气日夕佳', '飞鸟相与还'],
    poemAuthor: '陶潜',
  },
] as const;

/** 郭熙「可望·可行·可游·可居」6-DOF 三远样条关键帧（严格遵循第七轮规格） */
export const REALM_CAMERA_KEYFRAMES: readonly RealmCameraKeyframe[] = [
  { progress: 0.00, mode: '望', zDepth: 3.45, yOffset: 0.02, pitchRad: -0.010, fovDeg: 33.2 },
  { progress: 0.12, mode: '望', zDepth: 3.35, yOffset: 0.01, pitchRad: -0.008, fovDeg: 32.6 },
  { progress: 0.24, mode: '行', zDepth: 2.95, yOffset: -0.03, pitchRad: 0.014, fovDeg: 31.0 },
  { progress: 0.41, mode: '游', zDepth: 3.10, yOffset: -0.01, pitchRad: 0.004, fovDeg: 32.2 },
  { progress: 0.58, mode: '居', zDepth: 2.72, yOffset: 0.04, pitchRad: 0.024, fovDeg: 29.8 },
  { progress: 0.76, mode: '游', zDepth: 3.38, yOffset: 0.00, pitchRad: -0.012, fovDeg: 33.8 },
  { progress: 0.90, mode: '望', zDepth: 3.42, yOffset: 0.02, pitchRad: -0.010, fovDeg: 33.0 },
  { progress: 1.00, mode: '望', zDepth: 3.48, yOffset: 0.01, pitchRad: -0.006, fovDeg: 32.8 },
] as const;

/** 王希孟原画十六处经典真实微景锚点表（u=1.0 最右卷首 -> u=0.0 最左卷尾） */
export const AUTHENTIC_MICRO_LANDMARKS: readonly AuthenticMicroLandmark[] = [
  { id: 'lm-01', u: 0.945, v: 0.34, title: '初入茅茨', poem: '竹径通幽处', radius: 0.032, kind: 'village' },
  { id: 'lm-02', u: 0.878, v: 0.29, title: '沙洲泊舟', poem: '野渡无人舟自横', radius: 0.030, kind: 'boat' },
  { id: 'lm-03', u: 0.812, v: 0.42, title: '水碓舂米', poem: '溪声入屋凉', radius: 0.032, kind: 'village' },
  { id: 'lm-04', u: 0.762, v: 0.56, title: '峭壁飞练', poem: '飞流直下三千尺', radius: 0.034, kind: 'waterfall' },
  { id: 'lm-05', u: 0.708, v: 0.35, title: '负薪过桥', poem: '柴门闻犬吠', radius: 0.030, kind: 'bridge' },
  { id: 'lm-06', u: 0.628, v: 0.33, title: '十字亭桥', poem: '长桥卧波未云何龙', radius: 0.038, kind: 'bridge' },
  { id: 'lm-07', u: 0.576, v: 0.28, title: '长虹卧波', poem: '水天一色无纤尘', radius: 0.034, kind: 'bridge' },
  { id: 'lm-08', u: 0.514, v: 0.44, title: '松下清谈', poem: '明月松间照', radius: 0.030, kind: 'village' },
  { id: 'lm-09', u: 0.462, v: 0.52, title: '山阿古寺', poem: '禅房花木深', radius: 0.034, kind: 'temple' },
  { id: 'lm-10', u: 0.415, v: 0.37, title: '溪山行旅', poem: '青崖间放白鹿', radius: 0.032, kind: 'village' },
  { id: 'lm-11', u: 0.368, v: 0.48, title: '云深古道', poem: '只在此山中', radius: 0.032, kind: 'peak' },
  { id: 'lm-12', u: 0.305, v: 0.26, title: '独钓寒江', poem: '孤舟蓑笠翁', radius: 0.032, kind: 'boat' },
  { id: 'lm-13', u: 0.242, v: 0.29, title: '江天渔唱', poem: '渔舟唱晚', radius: 0.032, kind: 'boat' },
  { id: 'lm-14', u: 0.188, v: 0.36, title: '临水竹篱', poem: '江村事事幽', radius: 0.030, kind: 'village' },
  { id: 'lm-15', u: 0.125, v: 0.31, title: '远浦归帆', poem: '风正一帆悬', radius: 0.032, kind: 'boat' },
  { id: 'lm-16', u: 0.062, v: 0.54, title: '沧溟孤峰', poem: '天际识归舟', radius: 0.036, kind: 'peak' },
] as const;

/** 第五轮：原画原位活化精确锚点（飞瀑、孤舟、屋舍炊烟，严禁画外贴图） */
export const IN_SITU_ANCHORS: readonly InSituLifeAnchor[] = [
  // 第二、四段峭壁原画飞瀑
  { u: 0.762, v: 0.56, radius: 0.018, kind: 'waterfall' },
  { u: 0.448, v: 0.58, radius: 0.016, kind: 'waterfall' },
  // 原画江心孤舟
  { u: 0.878, v: 0.28, radius: 0.014, kind: 'boat' },
  { u: 0.592, v: 0.24, radius: 0.014, kind: 'boat' },
  { u: 0.305, v: 0.25, radius: 0.014, kind: 'boat' },
  { u: 0.242, v: 0.28, radius: 0.014, kind: 'boat' },
  { u: 0.125, v: 0.30, radius: 0.014, kind: 'boat' },
  // 原画幽谷屋舍瓦顶炊烟
  { u: 0.945, v: 0.36, radius: 0.015, kind: 'hearth' },
  { u: 0.812, v: 0.44, radius: 0.015, kind: 'hearth' },
  { u: 0.462, v: 0.53, radius: 0.015, kind: 'hearth' },
  { u: 0.415, v: 0.39, radius: 0.015, kind: 'hearth' },
  { u: 0.188, v: 0.38, radius: 0.015, kind: 'hearth' },
] as const;

/** 第九轮：北宋蔡京与元代溥光历史真跋（严格校勘，纯古典无西式标点） */
export const HISTORICAL_COLOPHONS = {
  caiJing: {
    title: '宋蔡京跋',
    seal: '政和',
    lines: [
      '政和三年闰四月八日赐',
      '希孟年十八岁昔在画学为生徒',
      '召入禁中文书库数以画献未甚工',
      '上知其性可教遂诲谕之亲授其法',
      '不逾半岁乃以此图进',
      '上嘉之因以赐臣京谓天下士在作之而已',
    ],
  },
  puGuang: {
    title: '元溥光跋',
    seal: '独步千载',
    lines: [
      '予自志学之岁获睹此卷迄今已近百过',
      '其间如李将军之着意丹青王右丞之清逸高雅',
      '莫不兼而有之',
      '在古今丹青小景中自可独步千载殆众星之孤月耳',
      '大德七年冬十月望日雪庵溥光敬题',
    ],
  },
  imperialSeals: ['宣和', '政和', '缉熙殿宝', '神品'] as const,
} as const;

/** 第九轮：十二枚高雅宋式闲章谱（「千人千印」行为诗性画像赐印） */
export const SONG_SEALS_CATALOG: readonly SongSealEntry[] = [
  { id: 'seal-01', chars: ['烟', '霞', '之', '癖'], inscription: '偏爱烟岚氤氲流连忘返', archetype: 'mist' },
  { id: 'seal-02', chars: ['孤', '月', '独', '明'], inscription: '独赏沧溟月白清夜渔火', archetype: 'moon' },
  { id: 'seal-03', chars: ['静', '观', '自', '得'], inscription: '无为坐忘静听空谷松风', archetype: 'still' },
  { id: 'seal-04', chars: ['御', '风', '万', '里'], inscription: '挥袖生风纵览千里长卷', archetype: 'wind' },
  { id: 'seal-05', chars: ['卧', '游', '神', '往'], inscription: '泛舟行旅尽览六境山河', archetype: 'travel' },
  { id: 'seal-06', chars: ['澄', '怀', '观', '道'], inscription: '心境澄明山色如初', archetype: 'dao' },
  { id: 'seal-07', chars: ['松', '风', '入', '怀'], inscription: '数叩青峰聆听古松清韵', archetype: 'pine' },
  { id: 'seal-08', chars: ['听', '泉', '忘', '机'], inscription: '屡点江波坐听水韵泛音', archetype: 'water' },
  { id: 'seal-09', chars: ['山', '骨', '清', '心'], inscription: '拂尘见骨洞悉北宋笔势', archetype: 'bone' },
  { id: 'seal-10', chars: ['雨', '润', '丹', '青'], inscription: '喜观烟雨湿绢翠色欲滴', archetype: 'rain' },
  { id: 'seal-11', chars: ['云', '深', '不', '知'], inscription: '深潜芥子窥见寸尺人间', archetype: 'deep' },
  { id: 'seal-12', chars: ['咫', '尺', '千', '里'], inscription: '兼得远瞻近察造化之心', archetype: 'vast' },
] as const;

/** 卷轴进度 (0=最右卷首 -> 1=最左卷尾) 转为纹理横坐标 u (1=最右 -> 0=最左) */
export function progressToScrollU(progress: number): number {
  return Math.max(0, Math.min(1, 1 - progress));
}

/** 纹理横坐标 u 转为卷轴进度 */
export function scrollUToProgress(u: number): number {
  return Math.max(0, Math.min(1, 1 - u));
}

/** 根据当前展卷进度返回所属画境 */
export function getRealmForProgress(progress: number): ScrollRealmSpec {
  const p = Math.max(0, Math.min(1, progress));
  let best = SCROLL_REALMS[0];
  let bestDist = Infinity;
  for (let i = 0; i < SCROLL_REALMS.length; i++) {
    const d = Math.abs(SCROLL_REALMS[i].progressCenter - p);
    if (d < bestDist) {
      bestDist = d;
      best = SCROLL_REALMS[i];
    }
  }
  return best;
}

/** 根据原画归一化 UV 检索最近真实微景 */
export function findNearestLandmark(u: number, v: number, scaleRadius = 1.0): AuthenticMicroLandmark | null {
  let closest: AuthenticMicroLandmark | null = null;
  let closestDist = Infinity;
  for (let i = 0; i < AUTHENTIC_MICRO_LANDMARKS.length; i++) {
    const lm = AUTHENTIC_MICRO_LANDMARKS[i];
    const du = (u - lm.u) * 2.4;
    const dv = v - lm.v;
    const d = Math.hypot(du, dv);
    if (d <= lm.radius * scaleRadius && d < closestDist) {
      closestDist = d;
      closest = lm;
    }
  }
  return closest;
}

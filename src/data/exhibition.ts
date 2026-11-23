import type { ActIndex, MindscapeMode } from '@/store/useMindscapeStore';

export interface ChapterDefinition {
  index: ActIndex;
  id: string;
  roman: string;
  zhTitle: string;
  enTitle: string;
  coordinate: string;
}

export const CHAPTERS: readonly ChapterDefinition[] = [
  {
    index: 0,
    id: 'act-threshold',
    roman: 'I',
    zhTitle: '临界',
    enTitle: 'The Threshold',
    coordinate: 'I // 0.42',
  },
  {
    index: 1,
    id: 'act-memory-plates',
    roman: 'II',
    zhTitle: '潜影',
    enTitle: 'Latent Plates',
    coordinate: 'II // SILVER BATH',
  },
  {
    index: 2,
    id: 'act-gravity-field',
    roman: 'III',
    zhTitle: '重力',
    enTitle: 'Gravity & Grace',
    coordinate: 'III // DUAL GRAVITY',
  },
  {
    index: 3,
    id: 'act-reconciliation',
    roman: 'IV',
    zhTitle: '年轮',
    enTitle: 'Unfinished Rings',
    coordinate: 'IV // 25 YEARS',
  },
] as const;

export type PlateStyleVariant = 'brookelynn' | 'lopez-yao' | 'tran-hinami' | 'is0film-digi';

export type PlateMountStyle =
  | 'film-strip'
  | 'broken-aperture'
  | 'deckle-archival'
  | 'ccd-viewfinder';

export interface PlateImageBlendConfig {
  /** 程序化光学纹理叠加权重 [0..1]（保留真图主体同时注入切片脉络质感） */
  textureStrength?: number;
  /** 真实照片 cover 裁切焦点（归一化 0~1，默认中心 { x: 0.5, y: 0.5 }） */
  focalPoint?: { x: number; y: number };
  /** 真图暗房色调映射预设 */
  grade?: 'mono-silver' | 'cobalt-ember' | 'monet-warm' | 'ccd-pine';
}

export interface MemoryPlateItem {
  id: string;
  code: string;
  zhTitle: string;
  enSubtitle: string;
  /** 纯粹暗房光学与媒介意象词（不标注外部摄影师/出处） */
  lineage: string;
  variant: PlateStyleVariant;
  /** 实验暗房装裱形态（打破千篇一律的圆角矩形） */
  mountStyle: PlateMountStyle;
  /** 暗房框边微刻标号（齿孔片幅 / 光学坐标 / 印样号 / CCD 曝光参数） */
  frameMark: string;
  /** 设计三：去功能化诗意档案编号 */
  archivalCode: string;
  /** 设计三：虚拟曝光时长与光圈标尺 */
  virtualExposure: string;
  /** 设计三：显影温度意象词 */
  developerTemp: string;
  /** 设计三 & 设计四：情绪共鸣与重曝叠影呼应的另一块切片 ID */
  pairedPlateId: string;
  /** 设计四：重曝叠影触发时浮现的跨年份互文潜句（中文） */
  doubleExposureZh: string;
  /** 设计四：重曝叠影触发时浮现的跨年份互文潜句（英文） */
  doubleExposureEn: string;
  /** 建议共振张力 */
  resonantTension: number;
  resonantPole: MindscapeMode;
  /** 比例样式类 */
  aspectClass: string;
  /** 非对称画卷位置布局类 */
  layoutClass: string;
  /** 绑定主引用金句 ID */
  primaryFragmentId: string;
  /** 绑定栖梧原创回响 ID */
  echoFragmentId: string;
  /** 暗房显影技术注解 */
  exposureMeta: string;
  /** 策展随笔 */
  curatorialNote: string;
  /** 预留个人原创摄影插槽（有效时与程序化光学纹理多层混合显影；留空或加载失败时零报错回退程序化艺术画布） */
  imageUrl?: string;
  /** 真图混合显影参数（仅配置 imageUrl 时生效，留空使用各脉络推荐默认值） */
  imageBlend?: PlateImageBlendConfig;
}

export const MEMORY_PLATES: readonly MemoryPlateItem[] = [
  {
    id: 'plate-01',
    code: '01 // 低保真静默',
    zhTitle: '低保真静默',
    enSubtitle: 'Lo-Fi Silver Silence',
    lineage: '银盐粗粒 · 慢门失焦潜影',
    variant: 'brookelynn',
    mountStyle: 'film-strip',
    frameMark: '36A // TRI-X 3200',
    archivalCode: 'ARCHIVE № 36A-SILENCE',
    virtualExposure: 'EXP // 4′12″ · F/2.8',
    developerTemp: '18.5°C · 冷银慢显 / COLD SILVER BATH',
    pairedPlateId: 'plate-04',
    doubleExposureZh: '深夜的银盐颗粒与多年后的林间斜光在同一张底片上重逢，沉默也有了年轮的余温。',
    doubleExposureEn: 'Nocturnal silver grain meets forest Tyndall across the years on a single latent frame.',
    resonantTension: 0.08,
    resonantPole: 'ABYSS',
    aspectClass: 'aspect-[4/5]',
    layoutClass: 'md:col-span-6 md:col-start-1 lg:-ml-[3.5vw]',
    primaryFragmentId: 'curated-yao-eyes',
    echoFragmentId: 'qiwu-dignity-of-blur',
    exposureMeta: 'ISO 3200 · MONO SILVER',
    curatorialNote:
      '有些轮廓一旦过于清晰，便失去了夜的庇护。粗粝银盐与失焦拖影替情绪滤去喧哗，只把最沉的重量留在暗处。',
  },
  {
    id: 'plate-02',
    code: '02 // 混沌与星云',
    zhTitle: '混沌与星云',
    enSubtitle: 'Cobalt & Ember Nebula',
    lineage: '深海钴蓝 · 炽焰星尘逆光',
    variant: 'lopez-yao',
    mountStyle: 'broken-aperture',
    frameMark: 'F/1.4 · NEBULA 02',
    archivalCode: 'ARCHIVE № 02B-NEBULA',
    virtualExposure: 'EXP // 1/15s × BULB',
    developerTemp: '24.2°C · 炽焰增感 / EMBER PUSH +2EV',
    pairedPlateId: 'plate-03',
    doubleExposureZh: '旷野里燃烧的星云渗入正午的花田，混沌的热望在柔光里找到了栖息的水面。',
    doubleExposureEn: 'Burning nebula bleeds into Monet daylight; chaos finds a quiet surface to rest.',
    resonantTension: 0.94,
    resonantPole: 'BLOOM',
    aspectClass: 'aspect-[15/10]',
    layoutClass: 'md:col-span-6 md:col-start-7 lg:-mr-[3.5vw] md:mt-20',
    primaryFragmentId: 'curated-lopez-chaos',
    echoFragmentId: 'qiwu-light-moves-in',
    exposureMeta: 'COBALT × EMBER · NEBULA',
    curatorialNote:
      '深海钴蓝与炽焰在夜的裂隙里对撞。人影退为宇宙的一粒微尘——不必等待秩序降临，热望本就在混沌中自燃。',
  },
  {
    id: 'plate-03',
    code: '03 // 日光莫奈',
    zhTitle: '日光莫奈',
    enSubtitle: 'Monet Daylight & Unfinished Bloom',
    lineage: '莫奈日光 · 春雾散景画布',
    variant: 'tran-hinami',
    mountStyle: 'deckle-archival',
    frameMark: 'EDITION 03 · 120MM',
    archivalCode: 'ARCHIVE № 120-ROSEWINE',
    virtualExposure: 'EXP // 1/60s · +0.7EV',
    developerTemp: '21.0°C · 晨露柔浴 / ROSEWINE WASH',
    pairedPlateId: 'plate-02',
    doubleExposureZh: '白昼的花影下潜藏着夜的钴蓝星尘，似与不似之间，两段盛放彼此映照。',
    doubleExposureEn: 'Beneath daylight blossoms lies nocturnal stardust; two blooms echo across time.',
    resonantTension: 0.62,
    resonantPole: 'LIMINAL',
    aspectClass: 'aspect-[11/10]',
    layoutClass: 'md:col-span-7 md:col-start-1 lg:-ml-[2vw] md:-mt-6',
    primaryFragmentId: 'curated-tran-rosewine',
    echoFragmentId: 'qiwu-vignette-tyndall',
    exposureMeta: 'SOFT FILM · BETWEEN LIKENESS',
    curatorialNote:
      '晨光在水面与花簇间碎成色斑，停在「似与不似」的边界。不必追问哪一瓣是真，那阵温柔的眩晕本身便是春天。',
  },
  {
    id: 'plate-04',
    code: '04 // 旧相纸与林间微光',
    zhTitle: '旧相纸与林间微光',
    enSubtitle: 'Forest Tyndall & Archival Grain',
    lineage: '林冠斜光 · 旧相纸与复古 CCD',
    variant: 'is0film-digi',
    mountStyle: 'ccd-viewfinder',
    frameMark: 'CCD 04 · EV -0.3',
    archivalCode: 'ARCHIVE № CCD-TYNDALL',
    virtualExposure: 'EXP // 1/125s · −0.3EV',
    developerTemp: '20.0°C · 松烟定影 / PINE ARCHIVAL FIX',
    pairedPlateId: 'plate-01',
    doubleExposureZh: '林冠筛下的暖阳与孤夜的黑白残像交叠，被模糊封存的往事终于在光斑里释怀。',
    doubleExposureEn: 'Dappled forest light overlaps with monochrome silence; blurred yesterdays find grace.',
    resonantTension: 0.42,
    resonantPole: 'LIMINAL',
    aspectClass: 'aspect-[5/6]',
    layoutClass: 'md:col-span-5 md:col-start-8 lg:-mr-[3vw] md:mt-14',
    primaryFragmentId: 'curated-is0film-blur',
    echoFragmentId: 'qiwu-developer-blur',
    exposureMeta: 'ARCHIVAL CCD · TYNDALL',
    curatorialNote:
      '穿过林冠的斜光把岁月晒成泛黄的旧相纸。锐利的往事在显影液里慢慢钝化，退成一帧无需拆解、却再难忘怀的余温。',
  },
] as const;

export type SandboxGroup = 'abyss' | 'bloom';
export type SandboxBodyKind = 'tablet' | 'obsidian-sphere' | 'prism-core';

export interface SandboxBodySpec {
  id: string;
  group: SandboxGroup;
  kind: SandboxBodyKind;
  zh?: string;
  en?: string;
  coord: string;
  /** 物理密度（A组重且高阻尼，B组极轻盈） */
  density: number;
  baseFrictionAir: number;
  /** tablet 尺寸或球/棱镜半径 */
  width?: number;
  height?: number;
  radius?: number;
  /** 棱镜折射主色（仅 prism-core 使用） */
  prismTint?: 'amber' | 'cobalt';
  /** 初始星散落点（相对画布宽高 0~1） */
  spawnX: number;
  spawnY: number;
  /** 碰撞时优先触发的哲思碎片 ID */
  fragmentId: string;
}

/**
 * 设计五：第三幕 3 组具有存在主义张力的哲学概念纠缠对（Entangled Concept Pairs）
 * 当二者距离进入阈值内，之间自动生长出一根随张力拉长、震颤或断裂的极细光丝
 */
export interface EntangledConceptPairSpec {
  id: string;
  abyssBodyId: string;
  bloomBodyId: string;
  zhPairTitle: string;
  enPairTitle: string;
  dialecticNote: string;
  fragmentId: string;
}

export const ENTANGLED_CONCEPT_PAIRS: readonly EntangledConceptPairSpec[] = [
  {
    id: 'pair-order-drift',
    abyssBodyId: 'abyss-order',
    bloomBodyId: 'bloom-drift',
    zhPairTitle: '秩序 ↔ 悬空',
    enPairTitle: 'ORDER × DRIFT',
    dialecticNote: '重力赋予边界，而悬空让灵魂越过藩篱。',
    fragmentId: 'qiwu-dusk-042',
  },
  {
    id: 'pair-edge-lumen',
    abyssBodyId: 'abyss-fragile',
    bloomBodyId: 'bloom-lumen',
    zhPairTitle: '棱角 ↔ 微光',
    enPairTitle: 'EDGE × LUMEN',
    dialecticNote: '未曾磨平的敏锐棱角，恰是微光渗入内心的窄门。',
    fragmentId: 'qiwu-silver-halide',
  },
  {
    id: 'pair-hush-ember',
    abyssBodyId: 'abyss-silence',
    bloomBodyId: 'bloom-bloom',
    zhPairTitle: '屏息 ↔ 炽烈',
    enPairTitle: 'HUSH × EMBER',
    dialecticNote: '最深沉的静默里，往往蓄积着即将破茧的火焰。',
    fragmentId: 'curated-yao-fire',
  },
] as const;

/**
 * 第三幕 14 枚临界概念刚体（重与轻的辩证）：
 * - A 组（7 枚沉渊之重）：5 枚无框铅印活字概念 + 2 颗黑色磨砂玻璃球
 * - B 组（7 枚微光之轻）：5 枚无框星云浮字概念 + 2 颗折射琥珀/钴蓝光的棱镜光核
 */
export const SANDBOX_BODIES: readonly SandboxBodySpec[] = [
  // A 组：沉渊之重（质量大、阻尼高、临界态缓缓沉向下半临界带）
  {
    id: 'abyss-order',
    group: 'abyss',
    kind: 'tablet',
    zh: '秩序',
    en: 'ORDER',
    coord: 'A.01',
    density: 0.0052,
    baseFrictionAir: 0.032,
    width: 128,
    height: 48,
    spawnX: 0.22,
    spawnY: 0.56,
    fragmentId: 'curated-wushan-symbolic-order',
  },
  {
    id: 'abyss-silence',
    group: 'abyss',
    kind: 'tablet',
    zh: '屏息',
    en: 'HUSH',
    coord: 'A.02',
    density: 0.0049,
    baseFrictionAir: 0.036,
    width: 128,
    height: 48,
    spawnX: 0.39,
    spawnY: 0.64,
    fragmentId: 'curated-wushan-fog',
  },
  {
    id: 'abyss-fragile',
    group: 'abyss',
    kind: 'tablet',
    zh: '棱角',
    en: 'EDGE',
    coord: 'A.03',
    density: 0.0039,
    baseFrictionAir: 0.028,
    width: 128,
    height: 48,
    spawnX: 0.56,
    spawnY: 0.54,
    fragmentId: 'curated-wushan-perception',
  },
  {
    id: 'abyss-gravity',
    group: 'abyss',
    kind: 'tablet',
    zh: '重荷',
    en: 'GRAVITY',
    coord: 'A.04',
    density: 0.0056,
    baseFrictionAir: 0.038,
    width: 134,
    height: 48,
    spawnX: 0.72,
    spawnY: 0.66,
    fragmentId: 'curated-wushan-mirror-thorn',
  },
  {
    id: 'abyss-blur',
    group: 'abyss',
    kind: 'tablet',
    zh: '潜影',
    en: 'BLUR',
    coord: 'A.05',
    density: 0.0043,
    baseFrictionAir: 0.033,
    width: 124,
    height: 48,
    spawnX: 0.32,
    spawnY: 0.74,
    fragmentId: 'curated-is0film-blur',
  },
  {
    id: 'abyss-obsidian-01',
    group: 'abyss',
    kind: 'obsidian-sphere',
    coord: 'Ø.01',
    density: 0.0062,
    baseFrictionAir: 0.035,
    radius: 21,
    spawnX: 0.16,
    spawnY: 0.68,
    fragmentId: 'curated-yao-eyes',
  },
  {
    id: 'abyss-obsidian-02',
    group: 'abyss',
    kind: 'obsidian-sphere',
    coord: 'Ø.02',
    density: 0.0058,
    baseFrictionAir: 0.034,
    radius: 15,
    spawnX: 0.82,
    spawnY: 0.58,
    fragmentId: 'curated-pessimysm-remember',
  },

  // B 组：微光之轻（密度极轻、临界态缓缓向上漂浮并在中带流转）
  {
    id: 'bloom-chaos',
    group: 'bloom',
    kind: 'tablet',
    zh: '混沌',
    en: 'CHAOS',
    coord: 'B.01',
    density: 0.0011,
    baseFrictionAir: 0.015,
    width: 128,
    height: 46,
    spawnX: 0.27,
    spawnY: 0.31,
    fragmentId: 'curated-lopez-chaos',
  },
  {
    id: 'bloom-bloom',
    group: 'bloom',
    kind: 'tablet',
    zh: '炽烈',
    en: 'EMBER',
    coord: 'B.02',
    density: 0.001,
    baseFrictionAir: 0.014,
    width: 128,
    height: 46,
    spawnX: 0.45,
    spawnY: 0.26,
    fragmentId: 'curated-yao-fire',
  },
  {
    id: 'bloom-drift',
    group: 'bloom',
    kind: 'tablet',
    zh: '悬空',
    en: 'DRIFT',
    coord: 'B.03',
    density: 0.00095,
    baseFrictionAir: 0.013,
    width: 126,
    height: 46,
    spawnX: 0.63,
    spawnY: 0.34,
    fragmentId: 'curated-yangyang-bluebird',
  },
  {
    id: 'bloom-lumen',
    group: 'bloom',
    kind: 'tablet',
    zh: '微光',
    en: 'LUMEN',
    coord: 'B.04',
    density: 0.0009,
    baseFrictionAir: 0.013,
    width: 128,
    height: 46,
    spawnX: 0.78,
    spawnY: 0.28,
    fragmentId: 'curated-yao-outlived',
  },
  {
    id: 'bloom-grace',
    group: 'bloom',
    kind: 'tablet',
    zh: '澄明',
    en: 'GRACE',
    coord: 'B.05',
    density: 0.00105,
    baseFrictionAir: 0.016,
    width: 128,
    height: 46,
    spawnX: 0.52,
    spawnY: 0.42,
    fragmentId: 'curated-wushan-divinity',
  },
  {
    id: 'bloom-prism-amber',
    group: 'bloom',
    kind: 'prism-core',
    coord: '✦.01',
    density: 0.00088,
    baseFrictionAir: 0.012,
    radius: 21,
    prismTint: 'amber',
    spawnX: 0.36,
    spawnY: 0.43,
    fragmentId: 'curated-tran-rosewine',
  },
  {
    id: 'bloom-prism-cobalt',
    group: 'bloom',
    kind: 'prism-core',
    coord: '✦.02',
    density: 0.00085,
    baseFrictionAir: 0.012,
    radius: 17,
    prismTint: 'cobalt',
    spawnX: 0.68,
    spawnY: 0.44,
    fragmentId: 'curated-digidiary-stillness',
  },
] as const;

export interface SeasonPulseItem {
  id: 'winter' | 'spring' | 'summer' | 'autumn';
  zh: string;
  en: string;
  lineage: string;
  yearsRange: string;
  /** 点击季节标签跳转的典型年份 */
  jumpYear: number;
  startYear: number;
  endYear: number;
  accentHex: string;
  /** 季节对应的节气与太阳赤纬倾角描述 */
  solarTermLabel: string;
  solarAngleDeg: number;
  poeticLine: string;
  enLine: string;
}

/**
 * 第四幕 25 年四季意境流转序列（未完成的年轮）：
 * 冬 · 疏骨 → 春 · 浅雾 → 夏 · 林涧 → 秋 · 逆光
 */
export const TREE_SEASONS: readonly SeasonPulseItem[] = [
  {
    id: 'winter',
    zh: '冬 · 疏骨',
    en: 'WINTER // BARE BOUGHS & SILVER GRAIN',
    lineage: '寒林疏骨 · 银盐余白',
    yearsRange: 'YEAR 01 — YEAR 06',
    jumpYear: 3,
    startYear: 1,
    endYear: 6,
    accentHex: '#9BA0AB',
    solarTermLabel: '冬至 · 大寒 // 23° N',
    solarAngleDeg: 23,
    poeticLine: '褪尽繁叶，在寒雾里辨认向上的骨骼——留白不是匮乏，是蓄势的静默。',
    enLine: 'Stripped to ink and bone; what is bare is not empty, only waiting.',
  },
  {
    id: 'spring',
    zh: '春 · 浅雾',
    en: 'SPRING // UNFOLDING IN MIST',
    lineage: '低饱和春雾 · 初叶微澜',
    yearsRange: 'YEAR 07 — YEAR 12',
    jumpYear: 9.5,
    startYear: 7,
    endYear: 12,
    accentHex: '#EDEBE4',
    solarTermLabel: '惊蛰 · 春分 // 48° N',
    solarAngleDeg: 48,
    poeticLine: '生长从不急于填满天空，只在低饱和的春雾里，试探第一簇新叶。',
    enLine: 'Growth never rushes to fill the sky; it only tests a first tender leaf in the mist.',
  },
  {
    id: 'summer',
    zh: '夏 · 林涧',
    en: 'SUMMER // CANOPY GAPS & QUIET STREAM',
    lineage: '林冠隙光 · 溪涧松烟',
    yearsRange: 'YEAR 13 — YEAR 18',
    jumpYear: 15.5,
    startYear: 13,
    endYear: 18,
    accentHex: '#6E9480',
    solarTermLabel: '芒种 · 夏至 // 74° N',
    solarAngleDeg: 74,
    poeticLine: '光斑穿过未合拢的林冠落入溪涧，风穿过枝桠的空隙，心才有了回声。',
    enLine: 'Light falls through branches that refuse to close; stillness lives in the gaps.',
  },
  {
    id: 'autumn',
    zh: '秋 · 逆光',
    en: 'AUTUMN // TYNDALL & UNFINISHED RINGS',
    lineage: '逆光丁达尔 · 未竟年轮',
    yearsRange: 'YEAR 19 — YEAR 25 · 未竟',
    jumpYear: 22.5,
    startYear: 19,
    endYear: 25,
    accentHex: '#F2B872',
    solarTermLabel: '白露 · 霜降 // 36° N',
    solarAngleDeg: 36,
    poeticLine: '十五棵树走过二十五年，依然留着未竟的枝梢，在晚照里替天空计数脉搏。',
    enLine: 'Fifteen trees across twenty-five years, keeping unfinished boughs as the pulse of the sky.',
  },
] as const;

/**
 * 设计六：第四幕 25 年时间轴中非均匀分布的 5 个“隐秘年轮注释（光影节点年份）”
 * 不加显眼标记，仅在滑过时微光一闪，停驻时在留白处浮现成长切片断章
 */
export interface HiddenRingWhisperSpec {
  year: number;
  solarTerm: string;
  treeIndex: number;
  zhWhisper: string;
  enWhisper: string;
}

export const HIDDEN_RING_WHISPERS: readonly HiddenRingWhisperSpec[] = [
  {
    year: 3,
    solarTerm: 'YEAR 03 // 小寒 · 疏枝',
    treeIndex: 2,
    zhWhisper: '第三年冬，学会在没有回声的雪里，替自己保留一根向上的枝。',
    enWhisper: 'In the third winter, learning to keep one skyward bough inside the voiceless snow.',
  },
  {
    year: 8,
    solarTerm: 'YEAR 08 // 雨水 · 初雾',
    treeIndex: 5,
    zhWhisper: '第八年春雾，有些迟疑不必急着命名，先让第一片新叶沾湿晨露。',
    enWhisper: 'Year eight in spring mist — some hesitations need no name before the first leaf tastes the dew.',
  },
  {
    year: 14,
    solarTerm: 'YEAR 14 // 夏至 · 隙光',
    treeIndex: 8,
    zhWhisper: '第十四年夏，林冠拒绝彻底合拢，好让正午的风与光斑落进心底。',
    enWhisper: 'Fourteen summers on, the canopy refuses to seal so noon wind and dappled light may enter.',
  },
  {
    year: 19,
    solarTerm: 'YEAR 19 // 秋分 · 逆光',
    treeIndex: 11,
    zhWhisper: '第十九年秋，走过半程大雾才明白，裂隙正是逆光进入年轮的门。',
    enWhisper: 'By the nineteenth autumn, emerging from the fog to find that every cleft is a door for backlight.',
  },
  {
    year: 24,
    solarTerm: 'YEAR 24 // 霜降 · 未竟',
    treeIndex: 13,
    zhWhisper: '第二十四年暮，不必把年轮画满圆周；留一道未竟的缺口，通向旷野。',
    enWhisper: 'At the twenty-fourth dusk, leave the ring unclosed — an unfinished opening toward the wild.',
  },
] as const;

export interface ReconciliationFolio {
  id: string;
  numeral: string;
  tag: string;
  zhHeading: string;
  enHeading: string;
  surfaceQuote: string;
  surfaceEn: string;
  unfoldedThesis: string;
  unfoldedCounterpoint: string;
  /** 纯粹器皿状态铭文（不标注任何书籍或作者出处） */
  vesselSeal: string;
  staggerClass: string;
  resonantTension: number;
  /** SVG 玻璃微裂纹生成种子 */
  crackSeed: number;
  /** 抚拭消融后的水彩光斑主副色（严守双极色板） */
  watercolorStops: readonly [string, string, string];
}

export const RECONCILIATION_FOLIOS: readonly ReconciliationFolio[] = [
  {
    id: 'folio-01',
    numeral: 'I',
    tag: 'VESSEL I // 感知的天线',
    zhHeading: '褪去执念，留住感知',
    enHeading: 'Antenna of the Unseen',
    surfaceQuote: '慧极必伤，聪明并非智慧；敏感而不动摇，才是感知力。',
    surfaceEn: 'Cleverness fractures where wisdom holds; sensitivity without trembling is perception.',
    unfoldedThesis:
      '钝感固然能隔绝寒霜，却也一并关停了接收晚霞与微风的天线。敏感从不是亟待填平的缺陷，而是对世界细微震颤的诚实。',
    unfoldedCounterpoint:
      '不必八面玲珑——留两面给自我，一面作澄澈的镜，映照万物；一面作守界的刺，护持孤立。',
    vesselSeal: '镜与刺的边界 · 感知长明',
    staggerClass: 'md:w-[64%] lg:w-[60%] md:ml-0',
    resonantTension: 0.24,
    crackSeed: 7103,
    watercolorStops: ['#F2B872', '#EDEBE4', '#1238B5'],
  },
  {
    id: 'folio-02',
    numeral: 'II',
    tag: 'VESSEL II // 通透的器皿',
    zhHeading: '从符号秩序里退场',
    enHeading: 'The Translucent Vessel',
    surfaceQuote: '当一切从符号秩序里退场，生命的真实才开始显影。',
    surfaceEn: 'Only when the symbols withdraw does the raw weight of living appear.',
    unfoldedThesis:
      '敏感不是易碎的玻璃，而是替世界显影微光的暗房银盐。不必急于抹平每一道裂隙，也不必向痛感索要痊愈的证明。',
    unfoldedCounterpoint:
      '光从不修补裂缝，它只是沿着裂痕住下来，让器皿变得通透。',
    vesselSeal: '银盐显影 · 裂隙生光',
    staggerClass: 'md:w-[66%] lg:w-[62%] md:ml-auto md:-mt-4',
    resonantTension: 0.42,
    crackSeed: 8219,
    watercolorStops: ['#EDEBE4', '#2C4035', '#F2B872'],
  },
  {
    id: 'folio-03',
    numeral: 'III',
    tag: 'VESSEL III // 盈亏的自足',
    zhHeading: '未竟之年，自有回响',
    enHeading: 'Unfinished & Self-Contained',
    surfaceQuote: '接纳阅历中的各有盈亏，便是凡人身上流出的神性。',
    surfaceEn: 'To hold both the waxing and the waning without haste is the quiet divinity of a mortal.',
    unfoldedThesis:
      '面对尚未落定的命题，无需向时间索要圆满的修辞。能容纳裂痕、微光与静默在同一具身体里共处，便是修得的自足。',
    unfoldedCounterpoint:
      '走出大雾的人不再畏惧天气——祝他者鼎沸，祝自己在沉渊与炽烈之间长青。',
    vesselSeal: '盈亏自足 · 破雾长青',
    staggerClass: 'md:w-[64%] lg:w-[60%] md:ml-[14%] md:-mt-2',
    resonantTension: 0.86,
    crackSeed: 9437,
    watercolorStops: ['#FF441A', '#F2B872', '#1238B5'],
  },
] as const;
